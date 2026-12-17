/**
 * What memoryDoor keeps, written down (core/engine/door/tests/saved.json), so the record keeper in Rust is
 * held to keep exactly the same (core/engine/door/tests/saved.rs): the same records, history and state()
 * after the same calls, byte for byte, and a door kept by one going on in the other (step 4, D177). This
 * test holds the file to memoryDoor as it is; when memoryDoor's keeping changes on purpose, write it again
 * with KVELL_WRITE_SAVED=1 and the keeper in Rust must follow. Every name is invented.
 */
const fs = require('fs');
const path = require('path');
const { memoryDoor } = require('../core/door/memoryDoor');
const table = require('../core/door/cases/staticresources/KvellDoorCases.json');

const FILE = path.join(__dirname, '..', 'core', 'engine', 'door', 'tests', 'saved.json');
const clone = (x) => JSON.parse(JSON.stringify(x));
const ago = (door, ms) => new Date(Date.parse(door.now()) - ms).toISOString();

/** The calls, each played on the door as it is when its turn comes. */
const CALLS = [
    { call: 'apply', by: 'u1', change: (door) => ({ seen: door.now(), label: 'Added Rosa Example', area: 'Teachers', action: 'Added', steps: [{ op: 'create', o: 'Kvell_Teacher__c', ref: 't', name: 'Rosa Example', fields: { Name: 'Rosa Example', Role__c: 'Assistant', Active__c: true } }] }) },
    { call: 'apply', by: 'u2', change: (door) => ({ seen: door.now(), label: 'Changed Twos 2', area: 'Rooms', action: 'Changed', words: { location: 'site' }, steps: [{ op: 'update', o: 'Kvell_Room__c', id: 'r2', name: 'Twos 2', fields: { Child_Count__c: 10, Notes__c: 'Moved' } }, { op: 'links', kind: 'roomAgeGroups', parent: 'r2', name: 'Twos 2', wanted: ['g2', 'g1'] }] }) },
    // Refused part way, after a record was made: nothing is kept but the clock and the count of ids.
    { call: 'apply', by: 'u1', change: (door) => ({ seen: ago(door, 5000), label: 'Changed Twos 2 again', steps: [{ op: 'create', o: 'Kvell_Absence__c', fields: { Teacher__c: 't1', Date__c: '2026-12-08' } }, { op: 'update', o: 'Kvell_Room__c', id: 'r2', name: 'Twos 2', fields: { Child_Count__c: 9 } }] }) },
    { call: 'apply', by: 'u1', change: (door) => ({ seen: door.now(), label: 'Removed Field trip', area: 'Calendar', action: 'Removed', from: 'calendar.xlsx', steps: [{ op: 'delete', o: 'Kvell_Special_Day__c', id: 's1', name: 'Field trip', from: 'row 3' }] }) },
    { call: 'apply', by: 'u2', change: (door) => ({ seen: door.now(), label: 'Marked Toddlers 1 fine', area: 'Rooms', steps: [{ op: 'create', o: 'Kvell_Override__c', fields: { Room__c: 'r1', Date__c: '2026-12-08', Start_Time__c: '09:00:00.000Z', End_Time__c: '10:00:00.000Z' } }] }) },
    { call: 'apply', by: 'u1', change: (door) => JSON.stringify({ seen: door.now(), location: 'c1', label: 'Added Maple', area: 'Setup', action: 'Added', steps: [{ op: 'create', o: 'Kvell_Center__c', ref: 'center', fields: { Name: 'Maple', Time_Zone__c: 'America/Los_Angeles' } }, { op: 'create', o: 'Kvell_Age_Group__c', ref: 'g', fields: { Name: 'Infants', Children_Per_Teacher__c: 3 } }] }) },
    { call: 'apply', by: 'u2', change: (door) => ({ seen: door.now(), location: door.records.centers.at(-1).Id, label: 'Added a room', steps: [{ op: 'create', o: 'Kvell_Room__c', fields: { Name: 'Robins' } }] }) },
    { call: 'apply', by: 'u1', change: (door) => ({ seen: door.now(), location: 'c1', label: 'Changed Rosa', steps: [{ op: 'update', o: 'Kvell_Teacher__c', id: 'new-1', fields: { Role__c: 'Lead' } }] }) },
    { call: 'load', by: 'u1', args: () => ['2026-12-01', '2026-12-31', 'c1', '2026-12-28'] },
    { call: 'load', by: 'u2', args: (door) => [null, null, door.records.centers.at(-1).Id, null] }
];
/** After the door is opened again from what it kept. */
const AGAIN = [
    { call: 'apply', by: 'u2', change: (door) => ({ seen: door.now(), location: 'c1', label: 'Changed Toddlers 1', steps: [{ op: 'update', o: 'Kvell_Room__c', id: 'r1', name: 'Toddlers 1', fields: { Child_Count__c: 7 } }] }) },
    { call: 'apply', by: 'u1', change: (door) => ({ seen: ago(door, 3000), location: 'c1', label: 'Changed Toddlers 1 again', steps: [{ op: 'update', o: 'Kvell_Room__c', id: 'r1', name: 'Toddlers 1', fields: { Child_Count__c: 6 } }] }) }
];

function play(door, calls) {
    return calls.map(({ call, by, change, args }) => {
        if (call === 'load') {
            const sent = args(door);
            return { call, by, args: sent, answer: door.load(...sent, { by }) };
        }
        const sent = change(door);
        return { call, by, change: sent, answer: door.apply(sent, { by }) };
    });
}

const kept = (door) => clone({ records: door.records, history: door.history, state: door.state() });

function written() {
    const options = { me: null, users: table.users, overseers: ['u1', 'u2'] };
    const door = memoryDoor(clone(table.records), options);
    const calls = play(door, CALLS);
    const after = kept(door);
    const again = memoryDoor(clone(after.records), { ...options, saved: { ...after.state, history: clone(after.history) } });
    const callsAgain = play(again, AGAIN);
    return {
        about: 'What memoryDoor keeps after these calls, which the record keeper in Rust must keep byte for byte (written by scripts/doorSaved.test.js; checked by core/engine/door/tests/saved.rs). Every name is invented.',
        options,
        records: table.records,
        calls,
        after,
        again: { calls: callsAgain, after: kept(again) }
    };
}

describe('the keeper\'s saved state, written down for the keeper in Rust', () => {
    test('core/engine/door/tests/saved.json is what memoryDoor keeps after its calls', () => {
        const text = `${JSON.stringify(written(), null, 2)}\n`;
        if (process.env.KVELL_WRITE_SAVED) fs.writeFileSync(FILE, text);
        expect(fs.readFileSync(FILE, 'utf8')).toBe(text);
    });

    test('the calls reach what the keeper in Rust must match: refusals, a second location, and a door opened again', () => {
        const { calls, again } = JSON.parse(fs.readFileSync(FILE, 'utf8'));
        expect(calls.filter((c) => c.answer.ok === false).map((c) => c.answer.kind)).toEqual(['changed']);
        expect(calls.filter((c) => c.call === 'load').map((c) => c.answer.locations.length)).toEqual([2, 2]);
        expect(again.calls.map((c) => c.answer.ok)).toEqual([true, false]);
    });
});
