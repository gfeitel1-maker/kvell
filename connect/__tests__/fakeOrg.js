/**
 * An invented center as Kvell's REST door returns its records, and a stand-in for the door that
 * applies a change's steps to them as Salesforce would hold them after the save. Every name here is
 * invented. Monday 2026-12-07 is "today" (9:00 AM in New York).
 */
export const NOW = Date.UTC(2026, 11, 7, 14, 0);
export const SEEN = '2026-12-07T14:00:00.000Z';
export const CODE = 'K7QXMN';

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
const all = (teacher, kind, room) => WEEKDAYS.map((d, i) => ({
    Id: `b-${teacher}-${i}`, Teacher__c: teacher, Kind__c: kind, Room__c: room ?? null, Weekday__c: d, Start_Time__c: '07:00:00.000Z', End_Time__c: '18:00:00.000Z'
}));

export function centerRecords() {
    return {
        centers: [{
            Id: 'c1', Name: 'Maple Test Center', Open_Time__c: '07:00:00.000Z', Close_Time__c: '18:00:00.000Z', Open_Weekdays__c: WEEKDAYS.join(';'),
            Time_Zone__c: 'America/New_York', Channels__c: 'Salesforce Email;Copy', Default_Channel__c: 'Salesforce Email', Absence_Reasons__c: 'Sick\nPlanned leave'
        }],
        ageGroups: [{ Id: 'g1', Name: 'Toddlers', Children_Per_Teacher__c: 4 }],
        rooms: [
            { Id: 'r1', Name: 'Toddlers 1', Active__c: true, Child_Count__c: 8, Display_Order__c: 1 },
            { Id: 'r2', Name: 'Infants 3', Active__c: true, Child_Count__c: 4, Display_Order__c: 2 },
            { Id: 'r3', Name: 'Old Room', Active__c: false, Child_Count__c: 4, Display_Order__c: 3 }
        ],
        roomAgeGroups: [{ Id: 'l1', Room__c: 'r1', Age_Group__c: 'g1' }, { Id: 'l2', Room__c: 'r2', Age_Group__c: 'g1' }, { Id: 'l3', Room__c: 'r3', Age_Group__c: 'g1' }],
        teachers: [
            { Id: 't-ana', Name: 'Ana Example', Role__c: 'Lead', Active__c: true, Email__c: 'ana@center.test' },
            { Id: 't-ben', Name: 'Ben Sample', Role__c: 'Assistant', Active__c: true, Email__c: 'ben@center.test' },
            { Id: 't-cara', Name: 'Cara Float', Role__c: 'Float', Active__c: true, Email__c: 'cara@center.test' },
            { Id: 't-dov', Name: 'Dov Test', Role__c: 'Lead', Active__c: true },
            { Id: 't-eve', Name: 'Eve Gone', Role__c: 'Assistant', Active__c: false }
        ],
        usualBlocks: [...all('t-ana', 'Room', 'r1'), ...all('t-ben', 'Room', 'r1'), ...all('t-cara', 'On Shift'), ...all('t-dov', 'Room', 'r2')],
        dailyCounts: [],
        // The door never sends a reason (KvellApi); one here proves the connector wouldn't show it either.
        absences: [{ Id: 'a-1', Teacher__c: 't-ben', Date__c: '2026-12-07', Start_Time__c: '13:00:00.000Z', End_Time__c: '15:00:00.000Z', Reason__c: 'Private reason 7731' }],
        covers: [],
        specialDays: [],
        specialDayRooms: [],
        requests: [
            { Id: 'q-1', Teacher__c: 't-ana', Source__c: 'Paste', Kind__c: 'Sick', Status__c: 'New', Text__c: 'Private words 4410', Start_Date__c: '2026-12-09' },
            { Id: 'q-2', Teacher__c: 't-dov', Source__c: 'Form', Kind__c: 'Vacation', Status__c: 'New', Start_Date__c: '2026-12-14', End_Date__c: '2026-12-18' },
            { Id: 'q-3', Teacher__c: 't-cara', Source__c: 'Email', Kind__c: 'Other', Status__c: 'New', Start_Date__c: '2026-12-10', Replaces__c: 'q-9' },
            { Id: 'q-4', Teacher__c: 't-ben', Source__c: 'Upload', Kind__c: 'Other', Status__c: 'Set aside', Start_Date__c: '2026-12-11' }
        ],
        messages: []
    };
}

const LISTS = {
    Kvell_Cover__c: 'covers', Kvell_Absence__c: 'absences', Kvell_Request__c: 'requests', Kvell_Message__c: 'messages',
    Kvell_Teacher__c: 'teachers', Kvell_Room__c: 'rooms', Kvell_Usual_Block__c: 'usualBlocks'
};

/** A change's steps applied to the records, as the door saves them; returns the door's answer. */
export function applyDoor(records, change, ids) {
    const made = {};
    for (const step of change.steps ?? []) {
        if (step.op === 'cover') {
            const id = `new-${++ids.n}`;
            records.covers.push({ Id: id, Teacher__c: step.teacherId, ...(step.programId ? { Program__c: step.programId } : { Room__c: step.roomId }), Date__c: step.date, Start_Time__c: `${step.start}:00.000Z`, End_Time__c: `${step.end}:00.000Z` });
            made[step.ref] = id;
        } else if (step.op === 'create') {
            const id = `new-${++ids.n}`;
            records[LISTS[step.o]].push({ Id: id, ...step.fields });
            if (step.ref) made[step.ref] = id;
        } else if (step.op === 'update') {
            const list = records[LISTS[step.o]];
            const at = list.findIndex((r) => r.Id === step.id);
            list[at] = { ...list[at], ...step.fields };
        } else if (step.op === 'delete') {
            records[LISTS[step.o]] = records[LISTS[step.o]].filter((r) => r.Id !== step.id);
        }
    }
    return { ok: true, entryId: `e${++ids.n}`, ids: made };
}

/** The door over REST as the connector sees it: get and post, with every call kept. */
export function fakeOrg(records = centerRecords()) {
    const org = { records, calls: [], ids: { n: 0 }, history: [], next: [] };
    const clone = (x) => JSON.parse(JSON.stringify(x));
    const strip = (r) => ({ ...r, absences: r.absences.map((a) => ({ ...a, Reason__c: null })), requests: r.requests.map((q) => ({ ...q, Text__c: null })) });
    org.api = {
        async get(resource, params) {
            org.calls.push({ get: resource, params });
            if (resource === 'center') return { ok: true, now: SEEN, me: 'u1', records: strip(clone(org.records)) };
            return { ok: true, entries: org.history, more: false, me: 'u1' };
        },
        async post(resource, body) {
            org.calls.push({ post: resource, body: clone(body) });
            if (org.next.length) {
                const next = org.next.shift(); // null: the door answers as usual
                if (next !== null) return next;
            }
            if (body.action === 'send') {
                if (body.confirm !== CODE) return { ok: false, kind: 'ask', message: `Kvell asks first: send ${body.ids.length} messages? Sent messages can't be taken back.`, would: body.ids.map((id) => `to ${id}`), confirm: CODE, minutes: 5 };
                const results = body.ids.map((id) => {
                    const m = org.records.messages.find((x) => x.Id === id);
                    m.Status__c = 'Sent';
                    return { teacher: org.records.teachers.find((t) => t.Id === m.Teacher__c).Name, date: m.Date__c, status: 'Sent', result: 'Sent by email.' };
                });
                return { ok: true, results };
            }
            const steps = body.change.steps ?? [];
            if (steps.length > 5 && !steps.every((s) => s.o === 'Kvell_Message__c') && body.confirm !== CODE) {
                return { ok: false, kind: 'ask', message: `Kvell asks first: this saves ${steps.length} records (${body.change.label}). Go ahead?`, would: ['5 absences recorded', '1 request changed'], confirm: CODE, minutes: 5 };
            }
            return applyDoor(org.records, body.change, org.ids);
        }
    };
    org.posts = () => org.calls.filter((c) => c.post).map((c) => c.body);
    return org;
}
