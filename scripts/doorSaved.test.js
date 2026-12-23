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

const DIR = path.join(__dirname, '..', 'core', 'engine', 'door', 'tests');
const FILE = path.join(DIR, 'saved.json');
const clone = (x) => JSON.parse(JSON.stringify(x));
const ago = (door, ms) => new Date(Date.parse(door.now()) - ms).toISOString();

/** The calls, each played on the door as it is when its turn comes. */
const CALLS = [
    { call: 'apply', by: 'u1', change: (door) => ({ seen: door.now(), label: 'Added Rosa Example', area: 'Teachers', action: 'Added', steps: [{ op: 'create', o: 'Kvell_Teacher__c', ref: 't', name: 'Rosa Example', fields: { Name: 'Rosa Example', Role__c: 'Assistant', Active__c: true } }] }) },
    { call: 'apply', by: 'u2', change: (door) => ({ seen: door.now(), label: 'Changed Twos 2', area: 'Rooms', action: 'Changed', words: { location: 'site' }, steps: [{ op: 'update', o: 'Kvell_Room__c', id: 'r2', name: 'Twos 2', fields: { Child_Count__c: 10, Display_Order__c: 2 } }, { op: 'links', kind: 'roomAgeGroups', parent: 'r2', name: 'Twos 2', wanted: ['g2', 'g1'] }] }) },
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

/** Cloudflare's way to send (cloudflare/place.ts, CLOUD-5): no email yet; a copied message is sent. */
const DELIVER = {
    cloud: (m) => (m.Channel__c === 'Copy' ? { status: 'Sent', result: 'Copied and sent by the admin.' } : { status: 'Failed', result: "This Kvell can't send email yet." })
};
/** The door's calls other than apply, each given its arguments as a list. */
const CALL = {
    load: (door, args, by) => door.load(...args, { by }),
    whoCanOpen: (door, [location], by) => door.whoCanOpen(location, { by }),
    send: (door, [ids, label, deliver], by) => door.send(ids, label, { by, deliver: DELIVER[deliver] }),
    filePart: (door, [location, list], by) => door.file.part(location, list, null, { by }),
    fileLook: (door, [location, since]) => door.file.look(location, since),
    fileSoFar: (door, [group], by) => door.file.soFar(group, { by })
};

/** The calls played in turn; each is given the door and the answers so far. A call that throws is kept with its error. */
async function play(door, calls) {
    const out = [];
    for (const c of calls) {
        const got = out.map((x) => x.answer);
        if (c.call === 'apply') {
            const sent = c.change(door, got);
            try {
                out.push({ call: c.call, by: c.by, change: sent, answer: door.apply(sent, { by: c.by }) });
            } catch (e) {
                out.push({ call: c.call, by: c.by, change: sent, error: e.message });
            }
            continue;
        }
        const args = c.args(door, got);
        try {
            out.push({ call: c.call, by: c.by, args, answer: await CALL[c.call](door, args, c.by) });
        } catch (e) {
            out.push({ call: c.call, by: c.by, args, error: e.message });
        }
    }
    return out;
}

const kept = (door) => clone({ records: door.records, history: door.history, state: door.state() });

async function written() {
    const options = { me: null, users: table.users, accessManagers: ['u1', 'u2'] };
    const door = memoryDoor(clone(table.records), options);
    const calls = await play(door, CALLS);
    const after = kept(door);
    const again = memoryDoor(clone(after.records), { ...options, saved: { ...after.state, history: clone(after.history) } });
    const callsAgain = await play(again, AGAIN);
    return {
        about: 'What memoryDoor keeps after these calls, which the record keeper in Rust must keep byte for byte (written by scripts/doorSaved.test.js; checked by core/engine/door/tests/saved.rs). Every name is invented.',
        options,
        records: table.records,
        calls,
        after,
        again: { calls: callsAgain, after: kept(again) }
    };
}

/** Undo, who can open a location, removing one, a Kvell file opened and read, and sending (step 4's B2). */
const at = (door, name) => door.records.centers.find((c) => c.Name === name)?.Id ?? 'none';
const MORE = [
    { call: 'apply', by: 'u1', change: (door) => ({ seen: door.now(), label: 'Changed Toddlers 1', area: 'Rooms', steps: [{ op: 'update', o: 'Kvell_Room__c', id: 'r1', name: 'Toddlers 1', fields: { Child_Count__c: 9 } }] }) },
    { call: 'apply', by: 'u2', change: (door, got) => ({ undo: got[0].entryId }) },
    { call: 'apply', by: 'u1', change: (door, got) => ({ undo: got[0].entryId }) },
    { call: 'apply', by: 'u1', change: (door, got) => ({ undo: got[0].entryId }) },
    { call: 'apply', by: 'u1', change: (door, got) => ({ undo: got[2].entryId }) },
    { call: 'apply', by: 'u1', change: (door) => ({ seen: door.now(), label: 'Changed Toddlers 1\'s age groups', steps: [{ op: 'links', kind: 'roomAgeGroups', parent: 'r1', name: 'Toddlers 1', wanted: ['g2'] }] }) },
    { call: 'apply', by: 'u1', change: (door, got) => ({ undo: got[5].entryId }) },
    { call: 'apply', by: 'u1', change: (door) => ({ seen: door.now(), label: 'Removed Field trip', area: 'Calendar', steps: [{ op: 'delete', o: 'Kvell_Special_Day__c', id: 's1', name: 'Field trip' }] }) },
    { call: 'apply', by: 'u1', change: (door, got) => ({ undo: got[7].entryId, words: { messages: 'notes' } }) },
    { call: 'apply', by: 'u1', change: (door) => ({ seen: door.now(), location: 'c1', label: 'Added Maple', steps: [{ op: 'create', o: 'Kvell_Center__c', fields: { Name: 'Maple', Time_Zone__c: 'America/Los_Angeles' } }] }) },
    { call: 'whoCanOpen', by: 'u2', args: (door) => [at(door, 'Maple')] },
    { call: 'apply', by: 'u1', change: (door) => ({ seen: door.now(), location: at(door, 'Maple'), label: 'Let Jordan open Maple', steps: [{ op: 'whoOpens', id: at(door, 'Maple'), name: 'Maple', add: 'u2' }] }) },
    { call: 'apply', by: 'u1', change: (door) => ({ seen: door.now(), location: at(door, 'Maple'), label: 'Let Sam open Maple', steps: [{ op: 'whoOpens', id: at(door, 'Maple'), name: 'Maple', add: 'u3' }] }) },
    { call: 'whoCanOpen', by: 'u2', args: (door) => [at(door, 'Maple')] },
    { call: 'whoCanOpen', by: 'u1', args: (door) => [at(door, 'Maple')] },
    { call: 'apply', by: 'u2', change: (door) => ({ seen: door.now(), location: at(door, 'Maple'), label: 'Opened Maple to everyone', steps: [{ op: 'whoOpens', id: at(door, 'Maple'), name: 'Maple', everyone: true }] }) },
    { call: 'apply', by: 'u1', change: (door) => ({ seen: door.now(), location: at(door, 'Maple'), label: 'Took Dana off Maple', steps: [{ op: 'whoOpens', id: at(door, 'Maple'), name: 'Maple', remove: 'u1' }] }) },
    { call: 'apply', by: 'u1', change: (door, got) => ({ undo: got[16].entryId, location: at(door, 'Maple') }) },
    { call: 'apply', by: 'u1', change: (door) => ({ seen: door.now(), location: at(door, 'Maple'), label: 'Opened Maple to everyone', steps: [{ op: 'whoOpens', id: at(door, 'Maple'), name: 'Maple', everyone: true }] }) },
    { call: 'apply', by: 'u2', change: (door) => ({ seen: door.now(), location: 'c1', group: 'file:oak', label: 'Opened Oak', steps: [{ op: 'create', o: 'Kvell_Center__c', fields: { Name: 'Oak', Time_Zone__c: 'America/Chicago' } }] }) },
    { call: 'apply', by: 'u2', change: (door) => ({ seen: door.now(), location: at(door, 'Oak'), group: 'file:oak', label: 'Opened Oak: age groups', steps: [{ op: 'fill', o: 'Kvell_Age_Group__c', records: [{ ref: 'ag1', name: 'Infants', fields: { Id: 'x1', Name: 'Infants', Center__c: 'c1', Children_Per_Teacher__c: 3 } }, { ref: 'ag2', fields: { Name: 'Ones' } }] }] }) },
    { call: 'apply', by: 'u2', change: (door) => ({ seen: door.now(), location: at(door, 'Oak'), group: 'file:oak', label: 'Opened Oak: rooms', steps: [{ op: 'fill', o: 'Kvell_Room__c', from: 'oak.kvell', records: [{ ref: 'rm1', name: 'Robins', fields: { Name: 'Robins' } }] }] }) },
    { call: 'apply', by: 'u2', change: (door) => ({ seen: door.now(), location: at(door, 'Oak'), group: 'file:oak', label: 'Opened Oak: a change', steps: [{ op: 'update', o: 'Kvell_Center__c', id: at(door, 'Oak'), fields: { Name: 'Oak 2' } }] }) },
    { call: 'apply', by: 'u1', change: (door) => ({ seen: door.now(), location: at(door, 'Oak'), group: 'file:oak', label: 'Opened Oak: more', steps: [{ op: 'fill', o: 'Kvell_Teacher__c', records: [{ ref: 'te1', fields: { Name: 'Kim Example' } }] }] }) },
    { call: 'fileSoFar', by: 'u2', args: () => ['file:oak'] },
    { call: 'fileSoFar', by: 'u1', args: () => ['file:oak'] },
    { call: 'apply', by: 'u2', change: (door, got) => ({ undo: got[21].entryId, location: at(door, 'Oak') }) },
    { call: 'load', by: 'u2', args: (door) => [null, null, at(door, 'Oak'), null] },
    { call: 'filePart', by: 'u2', args: (door) => [at(door, 'Oak'), 'rooms'] },
    { call: 'filePart', by: 'u2', args: (door) => [at(door, 'Oak'), 'changes'] },
    { call: 'filePart', by: 'u1', args: () => ['c9', 'rooms'] },
    { call: 'fileLook', args: (door) => [at(door, 'Oak'), door.history.find((e) => e.label === 'Opened Oak').at] },
    { call: 'fileLook', args: () => ['c1', null] },
    { call: 'apply', by: 'u1', change: (door) => ({ seen: door.now(), location: 'c1', label: 'Removed Birch', steps: [{ op: 'removeLocation', id: 'c1', name: 'Birch Test Center' }] }) },
    { call: 'apply', by: 'u2', change: (door) => ({ seen: door.now(), location: at(door, 'Oak'), label: 'Removed Oak', steps: [{ op: 'removeLocation', id: at(door, 'Oak'), name: 'Oak' }] }) },
    { call: 'apply', by: 'u1', change: (door) => ({ seen: door.now(), location: 'c1', label: 'Wrote 3 messages', area: 'Messages', action: 'Wrote', steps: [
        { op: 'update', o: 'Kvell_Teacher__c', id: 't2', fields: { Email__c: 'cara@example.com' } },
        { op: 'create', o: 'Kvell_Message__c', ref: 'm1', fields: { Teacher__c: 't1', Date__c: '2026-12-08', Status__c: 'Draft', Channel__c: 'Salesforce Email' } },
        { op: 'create', o: 'Kvell_Message__c', ref: 'm2', fields: { Teacher__c: 't2', Date__c: '2026-12-08', Status__c: 'Draft', Channel__c: 'Salesforce Email' } },
        { op: 'create', o: 'Kvell_Message__c', ref: 'm3', fields: { Teacher__c: 't3', Date__c: '2026-12-08', Status__c: 'Draft', Channel__c: 'Copy' } }
    ] }) },
    { call: 'send', by: 'u1', args: (door, got) => [Object.values(got[35].ids), 'Sent 3 messages'] },
    { call: 'send', by: 'u1', args: (door, got) => [Object.values(got[35].ids), 'Sent 3 messages'] },
    { call: 'send', by: 'u2', args: (door, got) => [[got[35].ids.m1, 'nothing'], 'Sent 1 message', 'cloud'] },
    { call: 'send', by: 'u2', args: (door, got) => [[got[35].ids.m2, at(door, 'Maple')], 'Sent 1 message'] },
    { call: 'apply', by: 'u1', change: (door, got) => ({ undo: got[36].entryId, location: 'c1' }) }
];

async function writtenMore() {
    const options = { me: null, users: { u1: 'Dana', u2: 'Jordan', u3: 'Sam' }, accessManagers: ['u1'], left: ['u3'] };
    const door = memoryDoor(clone(table.records), options);
    const calls = await play(door, MORE);
    return {
        about: 'What memoryDoor answers and keeps after these calls (Undo, who can open a location, removing one, a Kvell file opened and read, sending), which the record keeper in Rust must match byte for byte (written by scripts/doorSaved.test.js; checked by core/engine/door/tests/saved.rs). Every name is invented.',
        options,
        records: table.records,
        calls,
        after: kept(door)
    };
}

/** Covers, stand-ins, and what a removal or a change takes with it (step 4's B3). */
const before = (door, label) => new Date(Date.parse(door.history.find((e) => e.label === label).at) - 1).toISOString();
const cover = (fields) => ({ op: 'cover', date: '2026-12-08', ...fields });
const COVERS = [
    { call: 'apply', by: 'u1', change: (door) => ({ seen: door.now(), label: 'Ana is out', area: 'Coverage', action: 'Added', steps: [{ op: 'create', o: 'Kvell_Absence__c', fields: { Teacher__c: 't1', Date__c: '2026-12-08' } }] }) },
    { call: 'apply', by: 'u1', change: (door) => ({ seen: door.now(), label: 'Put Lee in Ana\'s place', area: 'Coverage', action: 'Added', steps: [
        cover({ ref: 'am', teacherId: 't3', roomId: 'r1', start: '07:00', end: '12:00', standsInFor: 't1', standInBlocks: [] }),
        cover({ ref: 'pm', teacherId: 't3', roomId: 'r1', start: '12:00:00.000Z', end: '18:00', standsInFor: 't1', standInBlocks: [] })
    ] }) },
    { call: 'apply', by: 'u2', change: (door) => ({ seen: door.now(), label: 'Put Cara in Ana\'s place', steps: [cover({ teacherId: 't2', roomId: 'r1', start: '09:00', end: '10:00', standsInFor: 't1' })] }) },
    { call: 'apply', by: 'u1', change: (door, got) => ({ seen: door.now(), label: 'Took off a cover', steps: [{ op: 'delete', o: 'Kvell_Cover__c', id: got[1].ids.am }] }) },
    { call: 'apply', by: 'u1', change: (door, got) => ({ seen: door.now(), label: 'Took Lee out of Ana\'s place', area: 'Coverage', action: 'Removed', steps: [{ op: 'delete', o: 'Kvell_Cover__c', id: got[1].ids.am }, { op: 'delete', o: 'Kvell_Cover__c', id: got[1].ids.pm }] }) },
    { call: 'apply', by: 'u1', change: (door, got) => ({ undo: got[4].entryId }) },
    { call: 'apply', by: 'u1', change: (door, got) => ({ undo: got[4].entryId }) },
    { call: 'apply', by: 'u2', change: (door) => ({ seen: door.now(), label: 'Cara in Twos 2', area: 'Coverage', steps: [cover({ teacherId: 't2', roomId: 'r2', start: '13:00', end: '14:00', name: 'Cara Float in Twos 2' })] }) },
    { call: 'apply', by: 'u1', change: (door) => ({ seen: before(door, 'Cara in Twos 2'), label: 'Cara in Twos 2 again', steps: [cover({ teacherId: 't2', roomId: 'r2', start: '13:30', end: '15:00' })] }) },
    { call: 'apply', by: 'u1', change: (door) => ({ seen: door.now(), label: 'A time that isn\'t one', steps: [cover({ teacherId: 't2', roomId: 'r2', start: '9am', end: '10:00' })] }) },
    { call: 'apply', by: 'u1', change: (door) => ({ seen: door.now(), label: 'Saturday Family Gym stops repeating', area: 'Setup', steps: [{ op: 'update', o: 'Kvell_Program_Day__c', id: 'pd1', name: 'Saturday Family Gym', fields: { Repeat_Until__c: null } }] }) },
    { call: 'apply', by: 'u2', change: (door) => ({ seen: before(door, 'Saturday Family Gym stops repeating'), label: 'Cara at the gym', steps: [{ op: 'cover', teacherId: 't2', programId: 'p1', date: '2026-12-12', start: '10:00', end: '11:00' }] }) },
    { call: 'apply', by: 'u1', change: (door, got) => ({ undo: got[10].entryId }) },
    { call: 'apply', by: 'u1', change: (door) => ({ seen: door.now(), label: 'Removed Saturday Family Gym', area: 'Setup', steps: [{ op: 'delete', o: 'Kvell_Program__c', id: 'p1', name: 'Saturday Family Gym' }] }) },
    { call: 'apply', by: 'u1', change: (door) => ({ seen: door.now(), label: 'Removed Story Hour', area: 'Setup', steps: [{ op: 'delete', o: 'Kvell_Program__c', id: 'p2', name: 'Story Hour' }] }) },
    { call: 'apply', by: 'u2', change: (door) => ({ seen: door.now(), label: 'Removed Toddlers', area: 'Setup', steps: [{ op: 'delete', o: 'Kvell_Age_Group__c', id: 'g1', name: 'Toddlers' }] }) },
    { call: 'apply', by: 'u2', change: (door, got) => ({ undo: got[15].entryId }) },
    { call: 'apply', by: 'u1', change: (door) => ({ seen: door.now(), label: 'Took Lee out of Ana\'s place again', area: 'Coverage', steps: door.records.covers.filter((c) => c.Stands_In_For__c === 't1').map((c) => ({ op: 'delete', o: 'Kvell_Cover__c', id: c.Id })) }) },
    { call: 'apply', by: 'u2', change: (door) => ({ seen: door.now(), label: 'Put Cara in Ana\'s place', area: 'Coverage', steps: [cover({ teacherId: 't2', roomId: 'r1', start: '09:00', end: '10:00', standsInFor: 't1', standInBlocks: [] })] }) },
    { call: 'apply', by: 'u1', change: (door, got) => ({ undo: got[17].entryId }) },
    // A date the screen would never send, read as JavaScript reads it: past its range, or its parts read oddly.
    ...['1e300-01-01', '2026-1e300-01', '99999999999-01-01', '-2026-12-07', '0026-12-07', '2026-0x1-07'].map((date) => ({
        call: 'apply', by: 'u1', change: (door) => ({ seen: door.now(), label: 'Odd date', steps: [cover({ date, teacherId: 't2', roomId: 'r2', start: '09:00', end: '10:00', standsInFor: 't1' })] })
    })),
    { call: 'load', by: 'u1', args: () => ['2026-12-01', '2026-12-31', 'c1', null] }
];

async function writtenCovers() {
    const options = { me: null, users: { u1: 'Dana', u2: 'Jordan' }, accessManagers: ['u1', 'u2'] };
    const door = memoryDoor(clone(table.records), options);
    const calls = await play(door, COVERS);
    return {
        about: 'What memoryDoor answers and keeps after these calls (covers, stand-ins, and what a removal or a change takes with it), which the record keeper in Rust must match byte for byte (written by scripts/doorSaved.test.js; checked by core/engine/door/tests/saved.rs). Every name is invented.',
        options,
        records: table.records,
        calls,
        after: kept(door)
    };
}

describe('the keeper\'s saved state, written down for the keeper in Rust', () => {
    test.each([
        ['saved.json', written],
        ['saved-more.json', writtenMore],
        ['saved-covers.json', writtenCovers]
    ])('core/engine/door/tests/%s is what memoryDoor keeps after its calls', async (name, write) => {
        const file = path.join(DIR, name);
        const text = `${JSON.stringify(await write(), null, 2)}\n`;
        if (process.env.KVELL_WRITE_SAVED) fs.writeFileSync(file, text);
        expect(fs.readFileSync(file, 'utf8')).toBe(text);
    });

    test('the calls reach what the keeper in Rust must match: refusals, a second location, and a door opened again', () => {
        const { calls, again } = JSON.parse(fs.readFileSync(FILE, 'utf8'));
        expect(calls.filter((c) => c.answer.ok === false).map((c) => c.answer.kind)).toEqual(['changed']);
        expect(calls.filter((c) => c.call === 'load').map((c) => c.answer.locations.length)).toEqual([2, 2]);
        expect(again.calls.map((c) => c.answer.ok)).toEqual([true, false]);
    });
});
