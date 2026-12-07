/**
 * The synthetic demo center as Salesforce records, for `sf data import tree` (scripts/load-demo.mjs).
 * The reverse of kvellRecords: it writes the same object and field names that kvellRecords reads,
 * and a test reads these records back through kvellRecords to prove they mean the same center.
 *
 * Every name is invented (syntheticCenter.js). Nothing here talks to Salesforce.
 */
import { DEMO_DATE } from './syntheticCenter.js';
import { addDays } from '../force-app/main/default/lwc/coverageRules/coverageRules.js';

const WEEKDAYS = ['', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const KINDS = { room: 'Room', break: 'Break', planning: 'Planning', onShift: 'On Shift' };
const ROLES = { lead: 'Lead', assistant: 'Assistant', float: 'Float', substitute: 'Substitute' };

/** The import refuses more than 200 records in one file. */
export const RECORDS_PER_FILE = 200;

/** A record id as a reference the import accepts (letters and digits only). */
export function refOf(id) {
    return String(id).replace(/[^A-Za-z0-9]/g, '');
}

/** Every Kvell object, so a loader can tell whether an org already has any Kvell records. */
export const KVELL_OBJECTS = [
    'Kvell_Center__c', 'Kvell_Age_Group__c', 'Kvell_Room__c', 'Kvell_Room_Age_Group__c', 'Kvell_Teacher__c',
    'Kvell_Usual_Block__c', 'Kvell_Absence__c', 'Kvell_Cover__c', 'Kvell_Special_Day__c',
    'Kvell_Special_Day_Room__c', 'Kvell_Program__c', 'Kvell_Program_Day__c'
];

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
    if (!data.center.openWeekdays.includes(weekday)) return `${date} is a ${WEEKDAYS[weekday]}, when the demo center is closed. Choose a weekday.`;
    return null;
}

/** "07:30" as a Salesforce Time value. */
function time(value) {
    return value ? `${value}:00.000Z` : null;
}

/**
 * data: center data in the rules' shape (demoCenter()). Dated records on DEMO_DATE move to `date`,
 * so the demo day can be any day.
 * Returns the import files in order, parents first: [{ sobject, name, records }], each at most
 * RECORDS_PER_FILE records. Lookups are written "@ref" and resolved by the import.
 */
export function demoTreeFiles(data, { date = DEMO_DATE, centerName = data.center.name ?? 'Demo Center (synthetic)', timeZone = data.center.timeZone ?? 'America/New_York' } = {}) {
    const on = (d) => (d === DEMO_DATE ? date : d);
    // A special program's days move with the demo day, whole weeks and all (the demo week's Saturday stays its Saturday).
    const shift = Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${DEMO_DATE}T00:00:00Z`)) / 86400000);
    const moved = (d) => (d ? addDays(d, shift) : null);
    const rec = (type, id, fields) => ({ attributes: { type, referenceId: refOf(id) }, ...fields });
    const at = (id) => `@${refOf(id)}`;
    const c = data.center;
    const groups = [
        ['Kvell_Center__c', [rec('Kvell_Center__c', 'center', {
            Name: centerName,
            Open_Time__c: time(c.openTime),
            Close_Time__c: time(c.closeTime),
            Open_Weekdays__c: c.openWeekdays.map((w) => WEEKDAYS[w]).join(';'),
            Time_Zone__c: timeZone
        })]],
        ['Kvell_Age_Group__c', data.ageGroups.map((g) => rec('Kvell_Age_Group__c', g.id, {
            Name: g.name,
            Children_Per_Teacher__c: g.childrenPerTeacher,
            Nap_Children_Per_Teacher__c: g.napChildrenPerTeacher
        }))],
        ['Kvell_Room__c', data.rooms.map((r) => rec('Kvell_Room__c', r.id, {
            Name: r.name,
            Display_Order__c: r.displayOrder,
            Active__c: r.active,
            Child_Count__c: r.childCount,
            Nap_Start__c: time(r.napStart),
            Nap_End__c: time(r.napEnd),
            // R24: a room's own hours; blank is the center's.
            Open_Time__c: time(r.openTime),
            Close_Time__c: time(r.closeTime)
        }))],
        ['Kvell_Room_Age_Group__c', data.rooms.flatMap((r) => r.ageGroupIds.map((g) =>
            rec('Kvell_Room_Age_Group__c', `rag-${r.id}-${g}`, { Room__c: at(r.id), Age_Group__c: at(g) })))],
        // An email, a qualified-as-lead flag or an effective date travels only when the center has one,
        // so a center with missing emails or a teacher leaving loads as it is (DATA-20).
        ['Kvell_Teacher__c', data.teachers.map((t) => rec('Kvell_Teacher__c', t.id, {
            Name: t.name,
            Role__c: ROLES[t.role],
            Active__c: t.active,
            ...(t.qualifiedLead ? { Qualified_As_Lead__c: true } : {}),
            ...(t.email ? { Email__c: t.email } : {})
        }))],
        ['Kvell_Usual_Block__c', data.usualBlocks.map((b) => rec('Kvell_Usual_Block__c', b.id, {
            Teacher__c: at(b.teacherId),
            Kind__c: KINDS[b.kind],
            ...(b.roomId ? { Room__c: at(b.roomId) } : {}),
            Weekday__c: WEEKDAYS[b.weekday],
            Start_Time__c: time(b.start),
            End_Time__c: time(b.end),
            ...(b.effectiveFrom ? { Effective_From__c: on(b.effectiveFrom) } : {}),
            ...(b.effectiveUntil ? { Effective_Until__c: on(b.effectiveUntil) } : {})
        }))],
        // Requests aren't loaded into an org, so the absences their Accept recorded stay out with them.
        ['Kvell_Absence__c', data.absences.filter((a) => !a.requestId).map((a) => rec('Kvell_Absence__c', a.id, {
            Teacher__c: at(a.teacherId), Date__c: on(a.date), Start_Time__c: time(a.start), End_Time__c: time(a.end), Reason__c: a.reason
        }))],
        // DATA-32: special programs and the days they are placed on, before the covers that staff them.
        ['Kvell_Program__c', (data.programs ?? []).map((p) => rec('Kvell_Program__c', p.id, {
            Name: p.name,
            Active__c: p.active !== false,
            ...(p.roomId ? { Room__c: at(p.roomId) } : { Place__c: p.place || null }),
            Start_Time__c: time(p.start),
            End_Time__c: time(p.end),
            ...(p.ageGroupId ? { Age_Group__c: at(p.ageGroupId), Child_Count__c: p.childCount } : { Staff_Needed__c: p.staffNeeded })
        }))],
        ['Kvell_Program_Day__c', (data.programDays ?? []).map((d) => rec('Kvell_Program_Day__c', d.id, {
            Program__c: at(d.programId),
            Date__c: moved(d.date),
            Repeat_Until__c: moved(d.repeatUntil),
            Skipped_Dates__c: (d.skippedDates ?? []).map(moved).join(',') || null,
            Start_Time__c: time(d.start),
            End_Time__c: time(d.end)
        }))],
        ['Kvell_Cover__c', data.covers.map((v) => rec('Kvell_Cover__c', v.id, {
            Teacher__c: at(v.teacherId), ...(v.programId ? { Program__c: at(v.programId) } : { Room__c: at(v.roomId) }),
            Date__c: on(v.date), Start_Time__c: time(v.start), End_Time__c: time(v.end)
        }))],
        ['Kvell_Special_Day__c', c.specialDays.map((d) => rec('Kvell_Special_Day__c', d.id, {
            Name: d.label, Date__c: on(d.date), Closed__c: Boolean(d.closed), Open_Time__c: time(d.openTime), Close_Time__c: time(d.closeTime),
            // R23: a weekly repeat, with the days taken off it.
            Repeat_Until__c: d.repeatUntil ?? null, Skipped_Dates__c: (d.skippedDates ?? []).join(',') || null
        }))],
        ['Kvell_Special_Day_Room__c', c.specialDays.flatMap((d) => (d.roomIds ?? []).map((r) =>
            rec('Kvell_Special_Day_Room__c', `sdr-${d.id}-${r}`, { Special_Day__c: at(d.id), Room__c: at(r) })))]
    ];
    const files = [];
    for (const [sobject, records] of groups) {
        for (let i = 0; i < records.length; i += RECORDS_PER_FILE) {
            files.push({ sobject, name: `${sobject}-${files.length + 1}.json`, records: records.slice(i, i + RECORDS_PER_FILE) });
        }
    }
    return files;
}
