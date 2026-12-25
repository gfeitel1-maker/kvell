/**
 * An invented center as Kvell's REST door returns its records, and Kvell's REST door (KvellApi) over
 * the one in-memory door (core/door/memoryDoor.js), which saves a change's steps as Salesforce would
 * and answers as the door does. Every name here is invented. Monday 2026-12-07 is "today" (9:00 AM
 * in New York).
 */
import { memoryDoor } from 'kvell-door/memoryDoor';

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

/**
 * The door over REST as the connector sees it: get and post, with every call kept. `org.next` holds
 * answers given in place of the door's, in turn (null: the door answers as usual); `org.history`,
 * when set, is what a history read answers in place of the door's own history. `options` are the door's own.
 */
export function fakeOrg(records = centerRecords(), options = {}) {
    const door = memoryDoor(records, { start: NOW, me: 'u1', users: { u1: 'Dana', u2: 'Jordan' }, ...options });
    const org = { door, records: door.records, calls: [], history: null, next: [] };
    const strip = (r) => ({ ...r, absences: r.absences.map((a) => ({ ...a, Reason__c: null })), requests: r.requests.map((q) => ({ ...q, Text__c: null })) });
    const clone = (x) => JSON.parse(JSON.stringify(x));
    // As KvellApi.locationOf: the one named, or the only one; otherwise refused, listing them (API-26).
    const which = (named) => {
        const all = door.load().locations;
        const asked = String(named ?? '').trim().replace(/\s+/g, ' ');
        const found = asked ? all.filter((l) => l.id === asked || l.name.toLowerCase() === asked.toLowerCase()) : all;
        if (found.length === 1) return { id: found[0].id };
        const list = `The locations are: ${all.map((l) => l.name).join(', ')}. Nothing was done.`;
        return { refused: { ok: false, kind: 'refused', message: asked ? `No location is called "${asked}" in Kvell. ${list}` : `Which location? ${list}` } };
    };
    org.api = {
        async get(resource, params) {
            org.calls.push({ get: resource, params });
            const here = which(params?.location);
            if (here.refused) return here.refused;
            if (resource === 'center') {
                const read = door.load(params?.from, params?.to, here.id);
                return { ok: true, now: read.now, me: read.me, location: read.location, records: strip(read.records), ...(read.notHere ? { notHere: read.notHere } : {}), ...(read.redo ? { redo: clone(read.redo) } : {}) };
            }
            const entries = org.history ?? [...door.history].filter((e) => !here.id || e.location === here.id).reverse().map(({ id, label, area, action, at, byId, by }) => ({ id, label, area, action, at, byId, by }));
            const told = params?.since && (await door.file.look(here.id, params.since)).told;
            return { ok: true, entries, more: false, me: 'u1', ...(told ? { told } : {}) };
        },
        async post(resource, body) {
            org.calls.push({ post: resource, body: clone(body) });
            if (org.next.length) {
                const next = org.next.shift(); // null: the door answers as usual
                if (next !== null) return next;
            }
            const here = which(body.location);
            if (here.refused) return here.refused;
            if (body.action === 'send') {
                if (body.confirm !== CODE) return { ok: false, kind: 'ask', message: `Send ${body.ids.length} messages? This can't be undone.`, would: body.ids.map((id) => `to ${id}`), confirm: CODE, minutes: 5 };
                const { ok, results } = door.send(body.ids, `Sent ${body.ids.length} messages`, { deliver: () => ({ status: 'Sent', result: 'Sent by email.' }) });
                return { ok, results };
            }
            if (body.action === 'taken') return door.apply({ taken: clone(body.taken), seen: body.seen, location: here.id });
            const steps = body.change.steps ?? [];
            if (steps.length > 5 && !steps.every((s) => s.o === 'Kvell_Message__c') && body.confirm !== CODE) {
                return { ok: false, kind: 'ask', message: `This saves ${steps.length} records (${body.change.label}). Go ahead?`, would: ['5 absences recorded', '1 request changed'], confirm: CODE, minutes: 5 };
            }
            return door.apply({ ...body.change, location: here.id });
        }
    };
    org.posts = () => org.calls.filter((c) => c.post).map((c) => c.body);
    org.door = door;
    return org;
}
