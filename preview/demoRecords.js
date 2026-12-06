/**
 * The synthetic demo center as Salesforce records, for `sf data import tree` (scripts/load-demo.mjs).
 * The reverse of kvellRecords: it writes the same object and field names that kvellRecords reads,
 * and a test reads these records back through kvellRecords to prove they mean the same center.
 *
 * Every name is invented (syntheticCenter.js). Nothing here talks to Salesforce.
 */
import { DEMO_DATE } from './syntheticCenter.js';

const WEEKDAYS = ['', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const KINDS = { room: 'Room', break: 'Break', planning: 'Planning', onShift: 'On Shift' };
const ROLES = { lead: 'Lead', assistant: 'Assistant', float: 'Float' };

/** The import refuses more than 200 records in one file. */
export const RECORDS_PER_FILE = 200;

/** A record id as a reference the import accepts (letters and digits only). */
export function refOf(id) {
    return String(id).replace(/[^A-Za-z0-9]/g, '');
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
export function demoTreeFiles(data, { date = DEMO_DATE, centerName = 'Demo Center (synthetic)', timeZone = 'America/New_York' } = {}) {
    const on = (d) => (d === DEMO_DATE ? date : d);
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
            Nap_End__c: time(r.napEnd)
        }))],
        ['Kvell_Room_Age_Group__c', data.rooms.flatMap((r) => r.ageGroupIds.map((g) =>
            rec('Kvell_Room_Age_Group__c', `rag-${r.id}-${g}`, { Room__c: at(r.id), Age_Group__c: at(g) })))],
        ['Kvell_Teacher__c', data.teachers.map((t) => rec('Kvell_Teacher__c', t.id, { Name: t.name, Role__c: ROLES[t.role], Active__c: t.active }))],
        ['Kvell_Usual_Block__c', data.usualBlocks.map((b) => rec('Kvell_Usual_Block__c', b.id, {
            Teacher__c: at(b.teacherId),
            Kind__c: KINDS[b.kind],
            ...(b.roomId ? { Room__c: at(b.roomId) } : {}),
            Weekday__c: WEEKDAYS[b.weekday],
            Start_Time__c: time(b.start),
            End_Time__c: time(b.end)
        }))],
        ['Kvell_Daily_Count__c', data.dailyCounts.map((d, i) => rec('Kvell_Daily_Count__c', `dc-${i + 1}`, {
            Room__c: at(d.roomId), Date__c: on(d.date), Count__c: d.count, Source__c: d.source
        }))],
        ['Kvell_Absence__c', data.absences.map((a) => rec('Kvell_Absence__c', a.id, {
            Teacher__c: at(a.teacherId), Date__c: on(a.date), Start_Time__c: time(a.start), End_Time__c: time(a.end), Reason__c: a.reason
        }))],
        ['Kvell_Cover__c', data.covers.map((v) => rec('Kvell_Cover__c', v.id, {
            Teacher__c: at(v.teacherId), Room__c: at(v.roomId), Date__c: on(v.date), Start_Time__c: time(v.start), End_Time__c: time(v.end)
        }))],
        ['Kvell_Special_Day__c', c.specialDays.map((d) => rec('Kvell_Special_Day__c', d.id, {
            Name: d.label, Date__c: on(d.date), Closed__c: Boolean(d.closed), Open_Time__c: time(d.openTime), Close_Time__c: time(d.closeTime)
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
