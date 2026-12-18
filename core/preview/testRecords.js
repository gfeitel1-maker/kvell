/**
 * Records as the Apex loader would return them once Salesforce saved an import tree (demoRecords'
 * files), and a center with its ids written the way those files write references: for the tests
 * that check an example center loads by the same path a real org does. Every name is invented.
 */
import { refOf } from './demoRecords';

const LISTS = {
    Kvell_Center__c: 'centers', Kvell_Age_Group__c: 'ageGroups', Kvell_Room__c: 'rooms', Kvell_Room_Age_Group__c: 'roomAgeGroups',
    Kvell_Teacher__c: 'teachers', Kvell_Usual_Block__c: 'usualBlocks', Kvell_Daily_Count__c: 'dailyCounts', Kvell_Absence__c: 'absences',
    Kvell_Cover__c: 'covers', Kvell_Special_Day__c: 'specialDays', Kvell_Special_Day_Room__c: 'specialDayRooms',
    Kvell_Program__c: 'programs', Kvell_Program_Day__c: 'programDays'
};

/** What the Apex loader would return once Salesforce saved these records: the reference is the Id. */
export function asLoaded(files) {
    const raw = {};
    for (const f of files) {
        for (const { attributes, ...fields } of f.records) {
            const record = { Id: attributes.referenceId };
            for (const [k, v] of Object.entries(fields)) {
                if (v !== null) record[k] = typeof v === 'string' && v.startsWith('@') ? v.slice(1) : v;
            }
            (raw[LISTS[f.sobject]] ??= []).push(record);
        }
    }
    return raw;
}

/** A center with its ids written the way the import writes references. */
export function withRefIds(data) {
    const ids = (list, keys) => list.map((x) => {
        const out = { ...x };
        for (const k of keys) if (out[k] !== undefined && out[k] !== null) out[k] = Array.isArray(out[k]) ? out[k].map(refOf) : refOf(out[k]);
        return out;
    });
    return {
        ...data,
        center: { ...data.center, specialDays: ids(data.center.specialDays, ['id', 'roomIds']) },
        ageGroups: ids(data.ageGroups, ['id']),
        rooms: ids(data.rooms, ['id', 'ageGroupIds']),
        teachers: ids(data.teachers, ['id']),
        usualBlocks: ids(data.usualBlocks, ['id', 'teacherId', 'roomId']),
        absences: ids(data.absences.filter((a) => !a.requestId), ['id', 'teacherId']),
        covers: ids(data.covers, ['id', 'teacherId', 'roomId', 'programId']),
        programs: ids(data.programs ?? [], ['id', 'roomId', 'ageGroupId']),
        programDays: ids(data.programDays ?? [], ['id', 'programId']),
        meetings: ids(data.meetings ?? [], ['id', 'teacherId'])
    };
}
