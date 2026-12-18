/**
 * An example center (in the rules' shape, as core/preview/centers builds it) as the Salesforce records
 * KvellController.loadCenter would answer with, so the preview can hold them in the in-memory door
 * (memoryDoor.js) and read them back through kvellRecords, as Kvell in Salesforce does. Field names
 * come from kvellRecords' own table (toRecordFields); who made or sent a record is written as
 * Salesforce holds it. Every name in the example centers is invented. The demo loader
 * (demoRecords.js) writes its import files from these records too, with `link` writing a link's
 * parent as the import names it.
 */
import { toRecordFields } from 'c/kvellRecords';

const LISTS = {
    ageGroups: 'ageGroup', teachers: 'teacher', usualBlocks: 'usualBlock', absences: 'absence', covers: 'cover',
    programs: 'program', programDays: 'programDay', requests: 'request', messages: 'message', overrides: 'override', messageTemplates: 'messageTemplate',
    calendarEvents: 'calendarEvent', dayChanges: 'dayChange', meetings: 'meeting'
};

const fieldsOf = (kind, record) => {
    const { fields } = toRecordFields(kind, record);
    return { Id: record.id, ...fields };
};

/** data: an example center in the rules' shape; link(id): how a link record names its parent (the id itself). */
export function recordsOf(data, { link = (id) => id } = {}) {
    const { specialDays = [], ...center } = data.center ?? {};
    const records = { centers: [], rooms: [], roomAgeGroups: [], specialDays: [], specialDayRooms: [] };
    // An empty center (a new Kvell, opening on the first setup, SETUP-170) has no center record at all.
    if (center.name || center.openTime || center.timeZone) {
        const words = data.words && Object.keys(data.words).length ? { words: data.words } : {};
        records.centers.push(fieldsOf('center', { ...center, ...words, id: center.id ?? 'center' }));
    }
    for (const { ageGroupIds = [], ...room } of data.rooms ?? []) {
        records.rooms.push(fieldsOf('room', room));
        for (const g of ageGroupIds) records.roomAgeGroups.push(fieldsOf('roomAgeGroup', { id: `rag-${room.id}-${g}`, roomId: link(room.id), ageGroupId: g }));
    }
    for (const { roomIds = [], ...day } of specialDays) {
        records.specialDays.push(fieldsOf('specialDay', day));
        for (const r of roomIds) records.specialDayRooms.push(fieldsOf('specialDayRoom', { id: `sdr-${day.id}-${r}`, specialDayId: link(day.id), roomId: r }));
    }
    for (const [list, kind] of Object.entries(LISTS)) {
        records[list] = (data[list] ?? []).map((r) => {
            const out = fieldsOf(kind, r);
            if (kind === 'request' && r.added) out.CreatedDate = r.added;
            if (kind === 'override') Object.assign(out, { CreatedDate: r.at ?? null, CreatedById: r.byId ?? null, CreatedBy: { FirstName: r.by || null } });
            if (kind === 'message') {
                if (r.sentAt) out.Sent_At__c = r.sentAt;
                if (r.sentBy) out.Sent_By__r = { Name: r.sentBy };
                if (r.editedByName) out.Edited_By__r = { FirstName: r.editedByName };
            }
            return out;
        });
    }
    return records;
}
