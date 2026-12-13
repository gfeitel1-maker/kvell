/**
 * The in-memory door (core/door/memoryDoor.js) answers as Kvell's door does, case by case from one
 * shared table (scripts/doorCases.json). Every name is invented.
 */
import { memoryDoor, runsOn } from '../core/door/memoryDoor';
import table from './doorCases.json';

const clone = (x) => JSON.parse(JSON.stringify(x));

/** The table's records at their own location, with the other location's beside them. */
function twoLocations() {
    const records = clone(table.records);
    for (const list of ['ageGroups', 'rooms', 'teachers', 'programs', 'programDays', 'specialDays']) for (const r of records[list]) r.Center__c = 'c1';
    for (const [list, more] of Object.entries(clone(table.also))) records[list] = [...(records[list] ?? []), ...more];
    return records;
}

function play(c) {
    const door = memoryDoor(c.also ? twoLocations() : clone(table.records), { me: 'u1', users: table.users });
    const startSeen = door.now();
    const made = [];
    for (const e of c.earlier ?? []) {
        const answer = door.apply({ seen: door.now(), ...e.change }, { by: e.by });
        expect(answer).toMatchObject({ ok: true });
        made.push(answer.entryId);
    }
    let change = c.change;
    if (change.undo) change = { ...change, undo: change.undo === '$last' ? made.at(-1) : made[0] };
    else change = { seen: c.seen === 'start' ? startSeen : door.now(), ...change };
    return { door, answer: door.apply(change) };
}

describe('ACT-7 ACT-68 ACT-75 ACT-76 ACT-77 ACT-78 ACT-79 R38 ROOMS-47 HIST-2 HIST-3 HIST-4 HIST-5 HIST-8 HIST-16 HIST-19 HIST-21 HIST-22 the in-memory door answers as Kvell\'s door does (scripts/doorCases.json)', () => {
    test.each(table.cases.map((c) => [c.name, c]))('%s', (name, c) => {
        const { door, answer } = play(c);
        expect(answer).toMatchObject(c.answer);
        for (const [list, count] of Object.entries(c.counts ?? {})) expect([list, door.records[list].length]).toEqual([list, count]);
        for (const [list, byId] of Object.entries(c.fields ?? {})) {
            for (const [id, fields] of Object.entries(byId)) {
                if (id === '$only') expect(door.records[list]).toEqual([expect.objectContaining(fields)]);
                else expect(door.records[list].find((r) => r.Id === id)).toMatchObject(fields);
            }
        }
        if (c.madeAt) {
            expect(door.history.at(-1).location).toBe(c.madeAt);
            expect(door.records.ageGroups.at(-1).Center__c).toBe(c.madeAt);
        }
        // A refusal leaves no history entry (HIST-6).
        if (!answer.ok) expect(door.history.filter((e) => !e.undoes)).toHaveLength((c.earlier ?? []).length);
    });
});

describe('HIST-3 HIST-6 MSG-12 ACT-75 ACT-78 ACT-79 the in-memory door, beyond the table', () => {
    test('ACT-78 a stand-in is refused when a block the absent teacher\'s day was worked out from was removed since', () => {
        const records = clone(table.records);
        records.absences.push({ Id: 'a1', Teacher__c: 't1', Date__c: '2026-12-07' });
        records.usualBlocks.push({ Id: 'b-ana', Teacher__c: 't1', Kind__c: 'Room', Room__c: 'r1', Weekday__c: 'Monday', Start_Time__c: '07:30:00.000Z', End_Time__c: '12:00:00.000Z' });
        const door = memoryDoor(records, { me: 'u1', users: table.users });
        const seen = door.now();
        expect(door.apply({ seen: door.now(), label: 'Removed a block', steps: [{ op: 'delete', o: 'Kvell_Usual_Block__c', id: 'b-ana' }] }, { by: 'u2' })).toMatchObject({ ok: true });
        const standIn = { label: 'Put Cara Float in for Ana Example on Mon, Dec 7', steps: [{ op: 'cover', teacherId: 't2', roomId: 'r1', date: '2026-12-07', start: '07:30', end: '12:00', standsInFor: 't1', standInBlocks: ['b-ana'] }] };
        expect(door.apply({ seen, ...standIn })).toEqual({ ok: false, kind: 'changed', message: 'Part of Ana Example\'s usual schedule for Mon, Dec 7 was removed or moved since you opened it. Nobody was put in their place. Nothing was saved.' });
        expect(door.apply({ seen: door.now(), ...standIn, steps: [{ ...standIn.steps[0], standInBlocks: [] }] })).toMatchObject({ ok: true });
    });

    test('ACT-75 ACT-79 a program\'s day removed takes a stand-in\'s other covers that day with its program piece; Undo brings them back', () => {
        const records = clone(table.records);
        records.covers.push(
            { Id: 's1', Teacher__c: 't2', Program__c: 'p1', Date__c: '2026-12-12', Start_Time__c: '09:00:00.000Z', End_Time__c: '12:00:00.000Z', Stands_In_For__c: 't1' },
            { Id: 's2', Teacher__c: 't2', Room__c: 'r1', Date__c: '2026-12-12', Start_Time__c: '13:00:00.000Z', End_Time__c: '15:00:00.000Z', Stands_In_For__c: 't1' },
            { Id: 's3', Teacher__c: 't2', Room__c: 'r1', Date__c: '2026-12-11', Start_Time__c: '13:00:00.000Z', End_Time__c: '15:00:00.000Z' }
        );
        const door = memoryDoor(records, { me: 'u1', users: table.users });
        const removed = door.apply({ seen: door.now(), label: 'Removed Saturday Family Gym', area: 'Setup', action: 'Removed', steps: [{ op: 'delete', o: 'Kvell_Program_Day__c', id: 'pd1' }] });
        expect(removed).toMatchObject({ ok: true });
        expect(door.records.covers.map((c) => c.Id)).toEqual(['s3']);
        expect(door.history.at(-1).records.map((r) => r.name)).toContain('Cara Float\'s cover in Ana Example\'s place on 12/12/2026');
        expect(door.apply({ undo: removed.entryId })).toMatchObject({ ok: true });
        expect(door.records.covers).toHaveLength(5);
        expect(door.records.covers.filter((c) => c.Stands_In_For__c === 't1')).toHaveLength(2);
    });

    test('ACT-78 a stand-in is refused when the absent teacher\'s usual schedule for that day changed since the screen read it', () => {
        const records = clone(table.records);
        records.absences.push({ Id: 'a1', Teacher__c: 't1', Date__c: '2026-12-07' });
        const door = memoryDoor(records, { me: 'u1', users: table.users });
        const seen = door.now();
        expect(door.apply({ seen: door.now(), label: 'Added a block', steps: [{ op: 'create', o: 'Kvell_Usual_Block__c', fields: { Teacher__c: 't1', Kind__c: 'Room', Room__c: 'r2', Weekday__c: 'Monday', Start_Time__c: '07:30:00.000Z', End_Time__c: '12:00:00.000Z' } }] }, { by: 'u2' })).toMatchObject({ ok: true });
        const standIn = { label: 'Put Cara Float in for Ana Example on Mon, Dec 7', steps: [{ op: 'cover', teacherId: 't2', roomId: 'r1', date: '2026-12-07', start: '07:30', end: '12:00', standsInFor: 't1' }] };
        expect(door.apply({ seen, ...standIn })).toEqual({ ok: false, kind: 'changed', message: 'Jordan changed Ana Example\'s usual schedule at 9:00 AM since you opened it. Nobody was put in their place. Nothing was saved.' });
        expect(door.apply({ seen: door.now(), ...standIn })).toMatchObject({ ok: true });
    });

    test('DATA-43 a read gives Salesforce\'s time with the records, dated ones only in the dates asked for, and a new school year\'s first month of covers', () => {
        const door = memoryDoor(clone(table.records));
        const read = door.load('2026-12-01', '2026-12-13');
        expect(read).toMatchObject({ now: '2026-12-07T14:00:00.000Z', me: 'u1' });
        expect(read.records.covers.map((c) => c.Id)).toEqual(['cv1']);
        expect(door.load('2026-12-01', '2026-12-13', null, '2026-12-19').records.covers.map((c) => c.Id)).toEqual(['cv1', 'cv2']);
        expect(door.load('2026-12-01', '2026-12-13', null, '2026-11-17').records.covers.map((c) => c.Id)).toEqual(['cv1']);
        expect(read.records.programDays).toHaveLength(2);
        read.records.rooms.length = 0; // a copy: the door's records are its own
        expect(door.records.rooms).toHaveLength(2);
    });

    test('every change is kept with who and when; a change it can\'t read is refused', () => {
        const door = memoryDoor(clone(table.records), { users: { u1: 'Dana' } });
        const answer = door.apply(JSON.stringify({ label: 'Changed Twos 2', area: 'Rooms', action: 'Changed', group: 'g1', seen: door.now(), steps: [{ op: 'update', o: 'Kvell_Room__c', id: 'r2', fields: { Child_Count__c: 14 } }] }));
        expect(door.history).toEqual([expect.objectContaining({ id: answer.entryId, label: 'Changed Twos 2', area: 'Rooms', byId: 'u1', by: 'Dana', at: '2026-12-07T14:00:01.000Z', records: [expect.objectContaining({ op: 'update', before: { Child_Count__c: 12 }, after: { Child_Count__c: 14 } })] })]);
        expect(door.apply('{not json')).toEqual({ ok: false, kind: 'refused', message: 'That didn\'t go through. Please reload the page and try again.' });
        expect(door.apply({ seen: door.now(), steps: [{ op: 'rename' }] })).toMatchObject({ kind: 'refused', message: 'That change couldn\'t be made. Nothing was saved.' });
        expect(door.apply({ seen: door.now(), steps: [] })).toMatchObject({ kind: 'refused', message: 'There was nothing to save.' });
    });

    test('sending marks each draft sent, failed in words, or copied, kept as one entry that Undo refuses', () => {
        const records = clone(table.records);
        records.teachers[0].Email__c = 'ana@center.test';
        records.messages = [
            { Id: 'm1', Teacher__c: 't1', Date__c: '2026-12-08', Status__c: 'Draft', Channel__c: 'Salesforce Email' },
            { Id: 'm2', Teacher__c: 't2', Date__c: '2026-12-08', Status__c: 'Draft', Channel__c: 'Salesforce Email' },
            { Id: 'm3', Teacher__c: 't2', Date__c: '2026-12-09', Status__c: 'Draft', Channel__c: 'Copy' },
            { Id: 'm4', Teacher__c: 't2', Date__c: '2026-12-01', Status__c: 'Sent', Channel__c: 'Copy' }
        ];
        const door = memoryDoor(records, { users: { u1: 'Dana' } });
        const answer = door.send(['m1', 'm2', 'm3', 'm4'], 'Sent 4 messages');
        expect(answer.results.map((r) => [r.teacher, r.status, r.result])).toEqual([
            ['Ana Example', 'Sent', 'Sent by email.'],
            ['Cara Float', 'Failed', 'This teacher has no email address.'],
            ['Cara Float', 'Sent', 'Copied and sent by the admin.']
        ]);
        expect(door.records.messages[0]).toMatchObject({ Status__c: 'Sent', Sent_At__c: '2026-12-07T14:00:01.000Z', Sent_By__r: { Name: 'Dana' } });
        expect(door.apply({ undo: answer.entryId })).toMatchObject({ kind: 'refused', message: 'Sent messages can\'t be taken back.' });
        const preview = door.send(['m2'], 'Sent 1 message', { deliver: () => ({ status: 'Sent', result: 'Preview only.' }) });
        expect(preview.results[0].result).toBe('Preview only.');
    });

    test('Undo once only, and never an undo itself', () => {
        const door = memoryDoor(clone(table.records));
        const done = door.apply({ seen: door.now(), label: 'Changed Twos 2', steps: [{ op: 'update', o: 'Kvell_Room__c', id: 'r2', fields: { Child_Count__c: 14 } }] });
        const undone = door.apply({ undo: done.entryId });
        expect(undone).toMatchObject({ ok: true, touched: [expect.objectContaining({ op: 'update', after: { Child_Count__c: 12 } })] });
        expect(door.apply({ undo: done.entryId })).toMatchObject({ message: 'That change was already undone.' });
        expect(door.apply({ undo: undone.entryId })).toMatchObject({ message: 'An undo can\'t be undone.' });
        expect(door.apply({ undo: 'e99' })).toMatchObject({ message: 'That change isn\'t in the history any more, so it can\'t be undone.' });
    });

    test('a placed day runs on its date and weekly to its last, except the days taken off', () => {
        const day = { Date__c: '2026-12-05', Repeat_Until__c: '2026-12-26', Skipped_Dates__c: '2026-12-19' };
        expect(['2026-12-05', '2026-12-12', '2026-12-19', '2026-12-13', '2027-01-02'].map((d) => runsOn(day, d))).toEqual([true, true, false, false, false]);
        expect(runsOn(null, '2026-12-05')).toBe(false);
    });
});
