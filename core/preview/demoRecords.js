/**
 * The synthetic demo center as Salesforce records, for `sf data import tree` (salesforce/load-demo.mjs).
 * The records are the preview's (asRecords.recordsOf), whose object and field names come from
 * kvellRecords' own table, and a test reads them back through kvellRecords to prove they mean the
 * same center. What is the import's own stays here: reference ids, lookups written "@ref", files of
 * at most 200 records, and the demo day moved to the date asked for.
 *
 * Every name is invented (syntheticCenter.js). Nothing here talks to Salesforce. Node loads it with
 * the connector's hooks (salesforce/connect/hooks.mjs), which find `c/kvellRecords`.
 */
import { DEMO_DATE } from './syntheticCenter.js';
import { recordsOf } from './asRecords.js';
import { addDays } from '../screens/lwc/kvellDateTime/kvellDateTime.ts';
import { apiNameOf } from 'c/kvellRecords';

/** What the demo loads, parents first: recordsOf's list and kvellRecords' kind for each. */
const LOAD_ORDER = [
    ['centers', 'center'], ['ageGroups', 'ageGroup'], ['rooms', 'room'], ['roomAgeGroups', 'roomAgeGroup'], ['teachers', 'teacher'],
    ['usualBlocks', 'usualBlock'], ['absences', 'absence'], ['programs', 'program'], ['programDays', 'programDay'], ['covers', 'cover'],
    ['specialDays', 'specialDay'], ['specialDayRooms', 'specialDayRoom'], ['messageTemplates', 'messageTemplate']
];

const AT_A_LOCATION = ['ageGroups', 'rooms', 'teachers', 'programs', 'programDays', 'specialDays', 'messageTemplates'];

/** The import refuses more than 200 records in one file. */
export const RECORDS_PER_FILE = 200;

/** A record id as a reference the import accepts (letters and digits only). */
export function refOf(id) {
    return String(id).replace(/[^A-Za-z0-9]/g, '');
}

/** Every Kvell object the demo loads, so a loader can tell whether an org already has any Kvell records. */
export const KVELL_OBJECTS = LOAD_ORDER.map(([, kind]) => apiNameOf(kind));

/**
 * Why `date` can't be the demo day, or null if it can: it must be a real calendar date
 * (YYYY-MM-DD) on a weekday the center is open, or the day's absences and covers would be refused
 * by Salesforce halfway through a load, or land on a closed day.
 */
export function demoDayProblem(date, data) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(date));
    const d = match && new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
    if (!d || d.toISOString().slice(0, 10) !== date) return `Not a date: ${date} (use YYYY-MM-DD)`;
    const weekday = d.getUTCDay() || 7;
    const dayName = new Intl.DateTimeFormat('en-US', { weekday: 'long', timeZone: 'UTC' }).format(d);
    if (!data.center.openWeekdays.includes(weekday)) return `${date} is a ${dayName}, when the demo center is closed. Choose a weekday.`;
    return null;
}

/**
 * data: center data in the rules' shape (an example center). Dated records on DEMO_DATE move to `date`,
 * so the demo day can be any day.
 * Returns the import files in order, parents first: [{ sobject, name, records }], each at most
 * RECORDS_PER_FILE records. Lookups are written "@ref" and resolved by the import.
 */
export function demoTreeFiles(data, { date = DEMO_DATE, centerName = data.center.name ?? 'Demo Center (synthetic)', timeZone = data.center.timeZone ?? 'America/New_York' } = {}) {
    const on = (d) => (d === DEMO_DATE ? date : d);
    // A special program's days move with the demo day, whole weeks and all (the demo week's Saturday stays its Saturday).
    const shift = Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${DEMO_DATE}T00:00:00Z`)) / 86400000);
    const moved = (d) => (d ? addDays(d, shift) : null);
    const at = (id) => (id ? `@${refOf(id)}` : id);
    const c = data.center;
    // The center as the import loads it: ids as references, lookups as "@ref", the demo day moved.
    // Requests aren't loaded into an org, so the absences their Accept recorded stay out with them.
    const loading = {
        words: data.words,
        center: {
            ...c,
            id: 'center',
            name: centerName,
            timeZone,
            specialDays: c.specialDays.map((d) => ({ ...d, id: refOf(d.id), date: on(d.date), closed: Boolean(d.closed), roomIds: (d.roomIds ?? []).map(at) }))
        },
        ageGroups: data.ageGroups.map((g) => ({ ...g, id: refOf(g.id) })),
        rooms: data.rooms.map((r) => ({ ...r, id: refOf(r.id), ageGroupIds: (r.ageGroupIds ?? []).map(at) })),
        teachers: data.teachers.map((t) => ({ ...t, id: refOf(t.id) })),
        usualBlocks: data.usualBlocks.map((b) => ({ ...b, id: refOf(b.id), teacherId: at(b.teacherId), roomId: at(b.roomId), effectiveFrom: on(b.effectiveFrom), effectiveUntil: on(b.effectiveUntil), ...(b.dates ? { dates: b.dates.map(moved) } : {}) })),
        absences: data.absences.filter((a) => !a.requestId).map((a) => ({ ...a, id: refOf(a.id), teacherId: at(a.teacherId), date: on(a.date) })),
        // DATA-32: special programs and the days they are placed on, before the covers that staff them.
        programs: (data.programs ?? []).map((p) => ({ ...p, id: refOf(p.id), active: p.active !== false, roomId: at(p.roomId), ageGroupId: at(p.ageGroupId) })),
        programDays: (data.programDays ?? []).map((d) => ({
            ...d,
            id: refOf(d.id),
            programId: at(d.programId),
            date: moved(d.date),
            repeatUntil: moved(d.repeatUntil),
            skippedDates: (d.skippedDates ?? []).map(moved)
        })),
        covers: data.covers.map((v) => ({ ...v, id: refOf(v.id), teacherId: at(v.teacherId), roomId: at(v.roomId), programId: at(v.programId), ...(v.standsInFor ? { standsInFor: at(v.standsInFor) } : {}), date: on(v.date) })),
        // DATA-38: the center's ready-made messages (D116).
        messageTemplates: (data.messageTemplates ?? []).map((t) => ({ ...t, id: refOf(t.id) }))
    };
    const records = recordsOf(loading, { link: at });
    const files = [];
    for (const [list, kind] of LOAD_ORDER) {
        const sobject = apiNameOf(kind);
        // DATA-40: the record names its location itself, unless it hangs off a record that does.
        const at = AT_A_LOCATION.includes(list) && records.centers.length ? { Center__c: '@center' } : {};
        const tree = records[list].map(({ Id, ...fields }) => ({ attributes: { type: sobject, referenceId: refOf(Id) }, ...fields, ...at }));
        for (let i = 0; i < tree.length; i += RECORDS_PER_FILE) {
            files.push({ sobject, name: `${sobject}-${files.length + 1}.json`, records: tree.slice(i, i + RECORDS_PER_FILE) });
        }
    }
    return files;
}
