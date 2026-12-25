/**
 * The in-memory door (core/door/memoryDoor.js) answers as Kvell's door does, case by case from one
 * shared table (core/door/cases/staticresources/KvellDoorCases.json, which Salesforce's door answers too, in KvellDoorCasesTest). Every name is invented.
 */
import fs from 'fs';
import path from 'path';
import { memoryDoor, runsOn, blockAppliesOn, ruleBlock, ruleCenter, SALESFORCE_REFUSES, salesforceRefuses, notRemoved, sayer } from '../core/door/memoryDoor';
import { blockAppliesOn as rulesBlockAppliesOn } from 'c/kvellRules';
import table from '../core/door/cases/staticresources/KvellDoorCases.json';

const clone = (x) => JSON.parse(JSON.stringify(x));

/** The table's records at their own location, with the other location's beside them. */
function twoLocations() {
    const records = clone(table.records);
    for (const list of ['ageGroups', 'rooms', 'teachers', 'programs', 'programDays', 'specialDays']) for (const r of records[list]) r.Center__c = 'c1';
    for (const [list, more] of Object.entries(clone(table.also))) records[list] = [...(records[list] ?? []), ...more];
    return records;
}

/**
 * The case's `gone` records removed outside Kvell, as Salesforce's recycle bin keeps them: each is one
 * of the table's records, and nothing in the table points at it (KvellDoorCasesTest holds the same).
 */
function removeGone(records, gone) {
    const removed = [];
    for (const id of gone) {
        const [list, r] = Object.entries(records).flatMap(([l, rs]) => rs.filter((x) => x.Id === id).map((x) => [l, x]))[0] ?? [];
        if (!r) throw new Error(`'gone' names ${id}, which isn't one of the table's records.`);
        const pointing = Object.values(records).flat().filter((x) => x.Id !== id && Object.values(x).includes(id));
        if (pointing.length) throw new Error(`'gone' names ${id}, which ${pointing.map((x) => x.Id).join(', ')} point at.`);
        records[list] = records[list].filter((x) => x !== r);
        removed.push([id, r.Center__c ?? null]);
    }
    return removed;
}

/** What this keeper must answer: the case's own, or what it names for this keeper on purpose (`keepers`). */
const wanted = (c) => ({ ...c, ...(c.keepers?.memoryDoor ?? {}) });

function play(c) {
    const records = c.empty ? {} : c.also ? twoLocations() : clone(table.records);
    // `set`: fields of the table's records changed before the case (null takes the field away): list, then id.
    for (const [list, byId] of Object.entries(c.set ?? {})) {
        for (const [id, fields] of Object.entries(byId)) {
            const r = records[list].find((x) => x.Id === id);
            for (const [field, value] of Object.entries(fields)) {
                if (value === null) delete r[field];
                else r[field] = value;
            }
        }
    }
    const removed = removeGone(records, c.gone ?? []);
    // The center's last ID number: the table's, the second location's with `also`, or the case's own (DATA-64).
    const idLast = c.startLast ?? (c.empty ? 0 : c.also ? table.alsoLast : table.last);
    const door = memoryDoor(records, { me: 'u1', users: table.users, overseers: c.overseers ?? [], saved: { idLast, ...(removed.length ? { removed } : {}) } });
    const startSeen = door.now();
    const made = [];
    const refs = {}; // an earlier step's ref -> the record it made ('$made.<ref>' in a change)
    const resolve = (x) => JSON.parse(JSON.stringify(x), (k, v) => {
        if (typeof v !== 'string' || !v.startsWith('$made.')) return v;
        if (!(v.slice(6) in refs)) throw new Error(`${c.name}: no earlier change made ${v}.`);
        return refs[v.slice(6)];
    });
    // '$last', '$first', '$<n>': the history entry an earlier change made.
    const entry = (n) => (n === '$last' ? made.at(-1) : n === '$first' ? made[0] : made[Number(n.slice(1)) - 1]);
    // An Undo, a Send (as KvellController.sendMessages) or a change with when its records were read.
    const send = (change, seen, by) => {
        if (change.send) return door.send(change.send, change.label, { by });
        if (change.undo) return door.apply({ ...change, undo: entry(change.undo) }, { by });
        return door.apply({ seen, ...change }, { by });
    };
    for (const e of c.earlier ?? []) {
        const answer = send(resolve(e.change), door.now(), e.by);
        expect(answer).toMatchObject({ ok: true });
        made.push(answer.entryId);
        Object.assign(refs, answer.ids);
    }
    // 'same': the second the last earlier change was saved in.
    const seen = c.seen === 'start' ? startSeen : c.seen === 'same' ? door.history.at(-1).at : door.now();
    const history = (want) => want.map((e) => ('undoes' in e && e.undoes !== null ? { ...e, undoes: entry(e.undoes) } : e));
    const answer = send(resolve(c.change), seen, 'u1');
    Object.assign(refs, answer.ids ?? {}); // what this change made too, for the fields it is checked by
    return { door, answer, history, refs };
}

describe('ACCESS-52 HIST-25 HIST-26 HIST-27 HIST-28 HIST-29 HIST-30 HIST-32 HIST-33 HIST-34 HIST-35 DATA-67 DATA-64 DATA-65 DATA-66 FILE-21 ACT-7 ACT-68 ACT-75 ACT-76 ACT-77 ACT-78 ACT-79 ACT-81 ACT-82 R38 ROOMS-47 HIST-2 HIST-3 HIST-4 HIST-5 HIST-8 HIST-16 HIST-19 HIST-21 HIST-22 the in-memory door answers as Kvell\'s door does (KvellDoorCases.json)', () => {
    test.each(table.cases.map((c) => [c.name, c]))('%s', (name, c) => {
        const { door, answer, history, refs } = play(c);
        const want = wanted(c);
        expect(answer).toMatchObject(want.answer);
        for (const [list, count] of Object.entries(want.counts ?? {})) expect([list, door.records[list].length]).toEqual([list, count]);
        for (const [list, byId] of Object.entries(want.fields ?? {})) {
            for (const [named, fields] of Object.entries(byId)) {
                const id = named.startsWith('$made.') ? refs[named.slice(6)] : named; // a record an earlier change or this one made
                if (id === '$only') expect(door.records[list]).toEqual([expect.objectContaining(fields)]);
                else expect(door.records[list].find((r) => r.Id === id)).toMatchObject(fields);
            }
        }
        if ('last' in want) expect(door.state().idLast).toBe(want.last);
        // HIST-27: after an erasure, nothing the keeper holds, in any record or history entry, still says what was erased.
        const kept = JSON.stringify([door.records, door.history]).toLowerCase();
        for (const text of want.absent ?? []) expect([text, kept.includes(text.toLowerCase())]).toEqual([text, false]);
        if (want.history) expect(door.history).toMatchObject(history(want.history));
        if (c.madeAt) {
            expect(door.history.at(-1).location).toBe(c.madeAt);
            expect(door.records.ageGroups.at(-1).Center__c).toBe(c.madeAt);
        }
        // A refusal leaves no history entry (HIST-6).
        if (!answer.ok) expect(door.history.filter((e) => !e.undoes)).toHaveLength((c.earlier ?? []).filter((e) => !e.change.undo).length);
    });
});

describe('HIST-3 HIST-6 MSG-12 ACT-75 ACT-78 ACT-79 the in-memory door, beyond the table', () => {
    // Greg found it in the preview, which starts the door's clock part way through a second: unticking
    // Active and ticking it again refused the second as "You changed Ana Example … since you opened it".
    test('D93 TEACH-4 TEACH-59 HIST-3 a clock started part way through a second keeps whole seconds: the admin\'s own save, read again, never refuses their next', () => {
        const door = memoryDoor(clone(table.records), { me: 'u1', users: table.users, start: Date.UTC(2026, 11, 7, 14, 0, 0, 456) });
        expect(door.now()).toBe('2026-12-07T14:00:00.000Z');
        const active = (on) => ({ label: 'Changed Ana Example', steps: [{ op: 'update', o: 'Kvell_Teacher__c', id: 't1', name: 'Ana Example', fields: { Active__c: on } }] });
        for (const on of [false, true, false, true]) {
            const { now } = door.load(null, null, null);
            expect(door.apply({ seen: now, ...active(on) })).toMatchObject({ ok: true });
        }
        expect(door.records.teachers.find((t) => t.Id === 't1').Active__c).toBe(true);
        // Another admin's change since the read is still refused, in their name.
        const { now: seen } = door.load(null, null, null);
        expect(door.apply({ seen: door.now(), label: 'Changed Ana Example', steps: [{ op: 'update', o: 'Kvell_Teacher__c', id: 't1', name: 'Ana Example', fields: { Mobile__c: '555-0100' } }] }, { by: 'u2' })).toMatchObject({ ok: true });
        expect(door.apply({ seen, ...active(false) })).toEqual({ ok: false, kind: 'changed', message: 'Jordan changed Ana Example at 9:00 AM since you opened it. Nothing was saved.' });
        expect(door.records.teachers.find((t) => t.Id === 't1').Active__c).toBe(true);
    });

    // Rust-plan follow-up 14 (D174, R39): an absence with one time counts as the shift it falls in, which
    // the screen works out from the rules; the door only knows it was recorded since, so it says that.
    test.each([
        ['a start alone', { Start_Time__c: '09:00:00.000Z' }, '09:30', '10:00'],
        ['an end alone', { End_Time__c: '10:00:00.000Z' }, '14:00', '15:00']
    ])('HIST-4 R39 a cover after an absence with %s was recorded since is refused as changed, never said to be at that time', (name, times, start, end) => {
        const records = clone(table.records);
        records.absences = records.absences.filter((a) => !(a.Teacher__c === 't2' && a.Date__c === '2026-12-07'));
        const door = memoryDoor(records, { me: 'u1', users: table.users });
        const seen = door.now();
        expect(door.apply({ seen: door.now(), label: 'Recorded an absence', steps: [{ op: 'create', o: 'Kvell_Absence__c', ref: 'r0', fields: { Teacher__c: 't2', Date__c: '2026-12-07', ...times } }] }, { by: 'u2' })).toMatchObject({ ok: true });
        const cover = { label: 'Added a cover', steps: [{ op: 'cover', teacherId: 't2', roomId: 'r1', date: '2026-12-07', start, end }] };
        expect(door.apply({ seen, ...cover })).toEqual({ ok: false, kind: 'changed', message: 'Jordan changed when Cara Float is absent on Mon, Dec 7 at 9:00 AM since you opened it. Nothing was saved.' });
        // Read again, the screen decides by the rules; the door lets it through.
        expect(door.apply({ seen: door.now(), ...cover })).toMatchObject({ ok: true });
    });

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
        records.absences.push({ Id: 'a12', Teacher__c: 't1', Date__c: '2026-12-12' }); // Ana is out that day (ACT-78)
        const door = memoryDoor(records, { me: 'u1', users: table.users });
        const removed = door.apply({ seen: door.now(), label: 'Removed Saturday Family Gym', area: 'Setup', action: 'Removed', steps: [{ op: 'delete', o: 'Kvell_Program_Day__c', id: 'pd1' }] });
        expect(removed).toMatchObject({ ok: true });
        expect(door.records.covers.map((c) => c.Id)).toEqual(['s3']);
        expect(door.history.at(-1).records.map((r) => r.name)).toContain('Cara Float\'s cover in Ana Example\'s place on 12/12/2026');
        expect(door.apply({ undo: removed.entryId })).toMatchObject({ ok: true });
        expect(door.records.covers).toHaveLength(5);
        expect(door.records.covers.filter((c) => c.Stands_In_For__c === 't1')).toHaveLength(2);
    });

    test('ACT-81 HIST-2 one person in for each shift: each is its own change, taken out or undone without the other', () => {
        const records = clone(table.records);
        records.absences.push({ Id: 'a1', Teacher__c: 't1', Date__c: '2026-12-07' });
        const door = memoryDoor(records, { me: 'u1', users: table.users });
        const put = (teacherId, start, end, label) => door.apply({ seen: door.now(), label, area: 'Covers', action: 'Added', steps: [{ op: 'cover', ref: 'cover0', teacherId, roomId: 'r1', date: '2026-12-07', start, end, standsInFor: 't1' }] });
        const cara = put('t2', '07:30', '12:00', 'Put Cara Float in for Ana Example on Mon, Dec 7, 7:30 AM to 12:00 PM');
        const lee = put('t3', '15:00', '17:30', 'Put Lee Example in for Ana Example on Mon, Dec 7, 3:00 PM to 5:30 PM');
        expect([cara.ok, lee.ok]).toEqual([true, true]);
        const standIns = () => door.records.covers.filter((c) => c.Stands_In_For__c === 't1').map((c) => c.Teacher__c);
        expect(standIns()).toEqual(['t2', 't3']);
        expect(door.history.at(-1).label).toBe('Put Lee Example in for Ana Example on Mon, Dec 7, 3:00 PM to 5:30 PM');
        expect(door.apply({ undo: lee.entryId })).toMatchObject({ ok: true });
        expect(standIns()).toEqual(['t2']);
        const caraCover = door.records.covers.find((c) => c.Teacher__c === 't2' && c.Stands_In_For__c === 't1');
        expect(door.apply({ seen: door.now(), label: 'Took Cara Float out of Ana Example\'s place on Mon, Dec 7', steps: [{ op: 'delete', o: 'Kvell_Cover__c', id: caraCover.Id }] })).toMatchObject({ ok: true });
        expect(standIns()).toEqual([]);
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

    test('MSG-12 a Send whose messages were all sent or set aside meanwhile sends nothing and says so', () => {
        const records = clone(table.records);
        records.messages = [
            { Id: 'm1', Teacher__c: 't1', Date__c: '2026-12-08', Status__c: 'Draft', Channel__c: 'Copy' },
            { Id: 'm2', Teacher__c: 't2', Date__c: '2026-12-08', Status__c: 'Discarded', Channel__c: 'Copy' }
        ];
        const door = memoryDoor(records, { users: table.users });
        expect(door.send(['m1'], 'Sent 1 message', { by: 'u2' })).toMatchObject({ ok: true });
        const entries = door.history.length;
        expect(door.send(['m1'], 'Sent 1 message')).toEqual({ ok: false, kind: 'refused', message: 'Nothing was sent: that message was already sent or set aside. Please reload the page.' });
        expect(door.send(['m1', 'm2'], 'Sent 2 messages')).toEqual({ ok: false, kind: 'refused', message: 'Nothing was sent: those messages were already sent or set aside. Please reload the page.' });
        expect(door.history).toHaveLength(entries);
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

describe('FILE-5 FILE-22 DATA-67 ACCESS-43 HIST-1 the in-memory door makes and undoes as Salesforce does', () => {
    test('FILE-5 every record a file brings in gets an Id of its own, whatever its fields say, as Salesforce gives it', () => {
        const door = memoryDoor(clone(table.records), { me: 'u1', users: table.users });
        const opened = door.apply({ seen: door.now(), label: 'Opened a Kvell file', group: 'file:f1', location: 'c1', steps: [{ op: 'create', o: 'Kvell_Center__c', fields: { Name: 'Cedar Test Center' } }] });
        expect(opened).toMatchObject({ ok: true });
        const cedar = door.records.centers.find((c) => c.Name === 'Cedar Test Center').Id;
        const filled = door.apply({
            seen: door.now(), label: 'Opened a Kvell file', group: 'file:f1', location: cedar,
            steps: [{ op: 'fill', o: 'Kvell_Room__c', records: [
                { ref: 'x1', name: 'Pre-K 8', fields: { Id: 'dup', Name: 'Pre-K 8', Active__c: true } },
                { ref: 'x2', name: 'Pre-K 9', fields: { Id: 'dup', Name: 'Pre-K 9', Active__c: true } }
            ] }]
        });
        expect(filled).toMatchObject({ ok: true });
        const made = door.records.rooms.filter((r) => r.Center__c === cedar);
        expect(made.map((r) => r.Name)).toEqual(['Pre-K 8', 'Pre-K 9']);
        expect(new Set(made.map((r) => r.Id)).size).toBe(2);
        expect(made.map((r) => r.Id)).not.toContain('dup');
        expect(filled.ids).toEqual({ x1: made[0].Id, x2: made[1].Id });
    });

    test('FILE-22 DATA-67 an erased person comes in with a file for any admin, erased and with no number; a plain add can\'t say so', () => {
        const door = memoryDoor(clone(table.records), { me: 'u1', users: table.users, overseers: [] });
        expect(door.apply({ seen: door.now(), label: 'Opened a Kvell file', group: 'file:f2', location: 'c1', steps: [{ op: 'create', o: 'Kvell_Center__c', fields: { Name: 'Cedar Test Center' } }] })).toMatchObject({ ok: true });
        const cedar = door.records.centers.find((c) => c.Name === 'Cedar Test Center').Id;
        const filled = door.apply({ seen: door.now(), label: 'Opened a Kvell file', group: 'file:f2', location: cedar, steps: [{ op: 'fill', o: 'Kvell_Teacher__c', records: [
            { ref: 'x1', name: 'Former teacher', fields: { Name: 'Former teacher', Role__c: 'Lead', Active__c: false, Erased__c: true } },
            { ref: 'x2', name: 'Former teacher', fields: { Name: 'Former teacher', Role__c: 'Lead', Active__c: false, Erased__c: true } },
            { ref: 'x3', name: 'Ben Test', fields: { Name: 'Ben Test', Role__c: 'Lead', Active__c: true, Erased__c: true } }
        ] }] });
        expect(filled.message).toBeUndefined();
        expect(filled).toMatchObject({ ok: true });
        const made = door.records.teachers.filter((t) => t.Center__c === cedar);
        expect(made.map((t) => [t.Name, t.Erased__c, t.Employee_Number__c])).toEqual([['Former teacher', true, null], ['Former teacher', true, null], ['Former teacher', true, null]]);
        expect(new Set(made.map((t) => t.Id)).size).toBe(3);
        expect(door.apply({ seen: door.now(), label: 'Added a teacher', location: 'c1', steps: [{ op: 'create', o: 'Kvell_Teacher__c', fields: { Name: 'Pat Test', Role__c: 'Lead', Erased__c: true } }] })).toMatchObject({ ok: false, kind: 'refused' });
    });

    test('CLOUD-3 every call says which admin it is from, and the door keeps nothing of it for the next call', async () => {
        const door = memoryDoor(clone(table.records), { me: 'u1', users: table.users, overseers: ['u1'] });
        expect(door.apply({ seen: door.now(), label: 'Only the people chosen', steps: [{ op: 'whoOpens', id: 'c1', name: 'Birch Test Center', everyone: false }] })).toMatchObject({ ok: true });
        const jordan = { by: 'u2' };
        for (let round = 0; round < 2; round++) {
            expect(door.load(null, null, null, null, jordan)).toMatchObject({ me: 'u2', locations: [], noneToOpen: true });
            expect(door.load()).toMatchObject({ me: 'u1', location: 'c1' });
            expect(() => door.whoCanOpen('c1', jordan)).toThrow("isn't available");
            expect(door.whoCanOpen('c1')).toMatchObject({ canChange: true });
            await expect(door.file.part('c1', 'teachers', null, jordan)).rejects.toThrow("isn't available");
            await expect(door.file.part('c1', 'teachers')).resolves.toMatchObject({ more: false });
            expect(door.apply({ seen: door.now(), label: 'Renamed a room', steps: [{ op: 'update', o: 'Kvell_Room__c', id: 'r1', name: 'Toddlers 1', fields: { Child_Count__c: 7 } }] }, jordan)).toMatchObject({ ok: false, kind: 'refused' });
        }
        // What a file brought in so far is the bringer's own.
        const empty = memoryDoor({}, { me: 'u1', users: table.users });
        expect(empty.apply({ seen: empty.now(), label: 'Opened a Kvell file', group: 'file:g', steps: [{ op: 'create', o: 'Kvell_Center__c', fields: { Name: 'Cedar Example' }, from: 'center' }] })).toMatchObject({ ok: true });
        await expect(empty.file.soFar('file:g', jordan)).resolves.toBeNull();
        await expect(empty.file.soFar('file:g')).resolves.toMatchObject({ refs: { center: expect.any(String) } });
    });

    test('CLOUD-3 a door shared by several admins (built with no `me`) refuses a call that doesn\'t say who it is from', async () => {
        const door = memoryDoor(clone(table.records), { me: null, users: table.users, overseers: ['u1'] });
        const asked = /which admin/;
        expect(() => door.load()).toThrow(asked);
        expect(() => door.whoCanOpen('c1')).toThrow(asked);
        expect(() => door.apply({ seen: door.now(), label: 'Renamed a room', steps: [{ op: 'update', o: 'Kvell_Room__c', id: 'r1', name: 'Toddlers 1', fields: { Child_Count__c: 7 } }] })).toThrow(asked);
        expect(() => door.send([], 'Sent nothing')).toThrow(asked);
        await expect(door.file.part('c1', 'teachers')).rejects.toThrow(asked);
        await expect(door.file.soFar('file:g')).rejects.toThrow(asked);
        expect(door.load(null, null, null, null, { by: 'u1' })).toMatchObject({ me: 'u1', location: 'c1' });
        expect(door.history).toEqual([]);
    });

    test('ACCESS-43 HIST-1 a change refused after choosing who can open the location leaves who can open it as it was', () => {
        // A room removed since (HIST-21: a removed record is known where it was, so its step answers).
        const door = memoryDoor(clone(table.records), { me: 'u1', users: table.users, overseers: ['u1'], saved: { removed: [['r-gone', 'c1']] } });
        const limited = door.apply({ seen: door.now(), label: 'Only the people chosen', steps: [{ op: 'whoOpens', id: 'c1', name: 'Birch Test Center', everyone: false }] });
        expect(limited).toMatchObject({ ok: true });
        const answer = door.apply({
            seen: door.now(), label: 'Chose Jordan, and changed a room',
            steps: [
                { op: 'whoOpens', id: 'c1', name: 'Birch Test Center', add: 'u2' },
                { op: 'update', o: 'Kvell_Room__c', id: 'r-gone', name: 'Pre-K 9', fields: { Child_Count__c: 3 } }
            ]
        });
        expect(answer).toMatchObject({ ok: false, kind: 'changed' });
        expect(door.state().chosen).toEqual([]);
        expect(door.load(null, null, null, null, { by: 'u2' }).locations).toEqual([]);
    });
});

describe('HIST-21 HIST-3 the in-memory door tells a record removed since from one that is nowhere, as Salesforce does', () => {
    const ELSEWHERE = 'That belongs to another location. Nothing was saved.';
    const removeDay = (door) => door.apply({ seen: door.now(), label: 'Removed Field trip', steps: [{ op: 'delete', o: 'Kvell_Special_Day__c', id: 's1', name: 'Field trip' }] }, { by: 'u2' });
    const changeDay = (door) => door.apply({ seen: door.now(), label: 'Changed Field trip', steps: [{ op: 'update', o: 'Kvell_Special_Day__c', id: 's1', name: 'Field trip', fields: { Closed__c: true } }] });

    test('a record removed is still known where it was when the door is kept and opened again', () => {
        const records = clone(table.records);
        const first = memoryDoor(records, { me: 'u1', users: table.users });
        expect(removeDay(first)).toMatchObject({ ok: true });
        const again = memoryDoor(records, { me: 'u1', users: table.users, saved: { ...first.state(), history: first.history } });
        expect(changeDay(again)).toMatchObject({ ok: false, kind: 'changed', message: 'Field trip was removed by someone else. Nothing was saved.' });
    });

    test('a record removed while there was one location still belongs to it once a second is added', () => {
        const addCedar = (door) => door.apply({ seen: door.now(), label: 'Added Cedar', location: 'c1', steps: [{ op: 'create', o: 'Kvell_Center__c', fields: { Name: 'Cedar Test Center' } }] });
        const atBirch = (door) => door.apply({ seen: door.now(), label: 'Changed Field trip', location: 'c1', steps: [{ op: 'update', o: 'Kvell_Special_Day__c', id: 's1', name: 'Field trip', fields: { Closed__c: true } }] });
        const removedSince = { ok: false, kind: 'changed', message: 'Field trip was removed by someone else. Nothing was saved.' };
        const door = memoryDoor(clone(table.records), { me: 'u1', users: table.users });
        expect(removeDay(door)).toMatchObject({ ok: true });
        expect(addCedar(door)).toMatchObject({ ok: true });
        expect(atBirch(door)).toMatchObject(removedSince);
        // One kept before the removal said where: noted with no location, as this door once did.
        const records = clone(table.records);
        records.specialDays = [];
        records.specialDayRooms = [];
        const kept = memoryDoor(records, { me: 'u1', users: table.users, saved: { removed: [['s1', null]] } });
        expect(addCedar(kept)).toMatchObject({ ok: true });
        expect(atBirch(kept)).toMatchObject(removedSince);
    });

    test('a door kept before removals were kept learns them from its history', () => {
        const records = clone(table.records);
        const first = memoryDoor(records, { me: 'u1', users: table.users });
        expect(removeDay(first)).toMatchObject({ ok: true });
        const { removed, ...before } = first.state(); // eslint-disable-line no-unused-vars
        const again = memoryDoor(records, { me: 'u1', users: table.users, saved: { ...before, history: first.history } });
        expect(changeDay(again)).toMatchObject({ ok: false, kind: 'changed' });
    });

    test('a change refused puts back what it removed: the record is there again, not removed', () => {
        const door = memoryDoor(clone(table.records), { me: 'u1', users: table.users });
        const refusedChange = door.apply({
            seen: door.now(), label: 'Removed Field trip, and a cover of nobody',
            steps: [{ op: 'delete', o: 'Kvell_Special_Day__c', id: 's1', name: 'Field trip' }, { op: 'cover', teacherId: '', roomId: 'r1', date: '2026-12-07', start: '09:00', end: '10:00' }]
        });
        expect(refusedChange).toMatchObject({ ok: false });
        expect(door.state().removed).toEqual([]);
        expect(changeDay(door)).toMatchObject({ ok: true });
    });

    test('a room no record has, named anywhere a step names a record, is refused in the location words, with one location or two', () => {
        const door = memoryDoor(clone(table.records), { me: 'u1', users: table.users });
        const links = { seen: door.now(), label: 'Changed Field trip', steps: [{ op: 'links', kind: 'specialDayRooms', parent: 's1', name: 'Field trip', wanted: ['r1', 'r9'] }] };
        expect(door.apply(links)).toMatchObject({ ok: false, kind: 'refused', message: ELSEWHERE });
        const two = memoryDoor(twoLocations(), { me: 'u1', users: table.users });
        expect(two.apply({ ...links, seen: two.now(), location: 'c1' })).toMatchObject({ ok: false, kind: 'refused', message: ELSEWHERE });
        expect(door.apply({ ...links, steps: [{ ...links.steps[0], wanted: ['r1', 'r2'] }] })).toMatchObject({ ok: true });
    });
});

describe('R36 R45: the keeper\'s own test of whether a usual block repeats onto a date answers as the rules\' blockAppliesOn', () => {
    // Every blockAppliesOn the rules' cases ask (core/engine/rules/cases), every usual block in the door's
    // table and some odd ones, as Salesforce holds them, on every day of three weeks and a few that aren't dates,
    // asked of the rules themselves (in Rust, through their doorway) and of the keeper's own copy.
    const dir = path.join(__dirname, '../core/engine/rules/cases');
    const asked = fs.readdirSync(dir).filter((f) => f.endsWith('.json'))
        .flatMap((f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')).cases.filter((c) => c.ask === 'blockAppliesOn').map((c) => c.with));
    const odd = [
        {}, { Weekday__c: 'Funday' }, { Weekday__c: 'Monday', Repeats__c: 'Every 2 Weeks' }, { Weekday__c: 'Monday', Repeats__c: 'Every Fortnight' },
        { Repeats__c: 'On Chosen Dates', Dates__c: '2026-12-08, 2026-12-10' }, { Repeats__c: 'On Chosen Dates', Dates__c: '2026-12-08;2026-02-30' },
        { Repeats__c: 'On Chosen Dates', Dates__c: '' }, { Repeats__c: 'On Chosen Dates' }, { Weekday__c: 'Tuesday', Effective_From__c: '2026-12-09' },
        { Weekday__c: 'Tuesday', Effective_Until__c: '2026-12-08' }, { Weekday__c: 'Tuesday', Effective_From__c: '2026-12-20', Effective_Until__c: '2026-12-01' },
        { Weekday__c: 'Tuesday', Effective_From__c: '12/1/2026' }, { Weekday__c: 'Sunday' }, { Weekday__c: 'Tuesday', Repeats__c: '' }
    ];
    const days = [...Array.from({ length: 21 }, (_, i) => new Date(Date.UTC(2026, 11, 1 + i)).toISOString().slice(0, 10)), '2026-02-30', '', null, undefined, '12/8/2026'];
    const blocks = [...table.records.usualBlocks, ...odd].map(ruleBlock);
    // R45 (D197): blocks in certain weeks, with their center's cycle as Salesforce holds it.
    const weekBlocks = [
        { Weekday__c: 'Tuesday', Weeks__c: '1' }, { Weekday__c: 'Tuesday', Weeks__c: '2, 3' }, { Weekday__c: 'Tuesday', Weeks__c: 'x' },
        { Weekday__c: 'Tuesday', Weeks__c: '' }, { Weekday__c: 'Tuesday', Weeks__c: '1.0' }, { Weekday__c: 'Tuesday', Weeks__c: ' 01, +2' }, { Repeats__c: 'On Chosen Dates', Dates__c: '2026-12-15', Weeks__c: '1' }
    ].map(ruleBlock);
    const centers = [null, { Cycle_Weeks__c: 2, Week_Marks__c: '2026-12-09:1' }, { Cycle_Weeks__c: 3 }, { Cycle_Weeks__c: '2', Week_Marks__c: '2026-12-14:2, bad, 2026-12-21:4' }, { Cycle_Weeks__c: 2.5 }].map(ruleCenter);
    const cycled = weekBlocks.flatMap((b) => centers.flatMap((c) => days.map((d) => [b, d, c])));
    test.each([...asked, ...blocks.flatMap((b) => days.map((d) => [b, d])), [null, '2026-12-08'], [undefined, '2026-12-08']])('%j on %p', (block, date) => {
        expect(blockAppliesOn(block, date)).toBe(rulesBlockAppliesOn(block, date));
    });
    // One test for them all, saying the first that differs (one title each would be hundreds more tests).
    test('R45 a block in certain weeks, against its center\'s cycle, on every day', () => {
        const differ = cycled.filter(([block, date, center]) => blockAppliesOn(block, date, center) !== rulesBlockAppliesOn(block, date, center));
        expect(differ).toEqual([]);
    });
});

describe('DATA-62 D234 the in-memory door refuses what Salesforce\'s validation rules refuse of times and ratios, in their words', () => {
    const OBJECTS = path.join(__dirname, '../salesforce/force-app/main/default/objects');
    // The rules of times and ratios: those on 5-minute marks, an end after its start, a ratio of at least 1;
    // and a teacher's first day before the day they are inactive from (DATA-68).
    const HELD = /^(On_Five_Minutes|Open_On_Five_Minutes|Hours_On_Five_Minutes|Nap_On_Five_Minutes|End_After_Start|Close_After_Open|Nap_End_After_Start|Ratio_At_Least_One|First_Day_Before_Inactive)$/;
    const salesforce = fs.readdirSync(OBJECTS).flatMap((o) => {
        const folder = path.join(OBJECTS, o, 'validationRules');
        if (!fs.existsSync(folder)) return [];
        return fs.readdirSync(folder).map((f) => [f.replace('.validationRule-meta.xml', ''), fs.readFileSync(path.join(folder, f), 'utf8')])
            .filter(([rule]) => HELD.test(rule))
            .map(([rule, xml]) => ({
                o,
                rule,
                message: /<errorMessage>([^<]*)<\/errorMessage>/.exec(xml)[1].replace(/&apos;/g, "'"),
                fields: [...new Set(/<errorConditionFormula>([^<]*)</.exec(xml)[1].match(/\b[A-Z][A-Za-z_]*__c\b/g))].sort()
            }));
    });
    const held = Object.entries(SALESFORCE_REFUSES).flatMap(([o, rules]) => rules.map((r) => ({
        o,
        rule: r.rule,
        message: r.message,
        fields: [...new Set([...(r.after ?? []), ...(r.also ?? []), ...(r.five ?? []), ...(r.atLeastOne ?? []), ...(r.later ?? [])])].sort()
    })));
    const byName = (a, b) => (a.o + a.rule < b.o + b.rule ? -1 : 1);

    test('DATA-62 every such rule of Salesforce\'s objects, and no other, with its own words and fields, in the order of its name', () => {
        expect(salesforce.length).toBeGreaterThan(20);
        expect([...held].sort(byName)).toEqual([...salesforce].sort(byName));
        for (const rules of Object.values(SALESFORCE_REFUSES)) expect(rules.map((r) => r.rule)).toEqual(rules.map((r) => r.rule).sort());
    });

    test('DATA-62 a record is held to them as it would be saved: a time, an order, a ratio; blanks and what isn\'t a time pass', () => {
        const cover = (start, end) => salesforceRefuses('Kvell_Cover__c', { Start_Time__c: start, End_Time__c: end });
        expect([cover('09:00:00.000Z', '10:00:00.000Z'), cover('10:00', '09:00'), cover('09:00', '09:00'), cover('09:00', '09:58'), cover('9am', '09:58:00.000Z')])
            .toEqual([null, 'End Time must be after Start Time.', 'End Time must be after Start Time.', 'Times must be on 5-minute marks.', 'Times must be on 5-minute marks.']);
        expect(salesforceRefuses('Kvell_Absence__c', { Start_Time__c: null, End_Time__c: null })).toBeNull();
        expect(salesforceRefuses('Kvell_Room__c', { Open_Time__c: '07:00', Close_Time__c: '18:00', Nap_Start__c: '13:00', Nap_End__c: '12:30' })).toBe('Nap End must be after Nap Start.');
        expect(salesforceRefuses('Kvell_Day_Change__c', { Usual_Start_Time__c: '10:00', Usual_End_Time__c: '09:00' })).toBe('End Time must be after Start Time.');
        const ratio = (n, nap) => salesforceRefuses('Kvell_Age_Group__c', { Children_Per_Teacher__c: n, Nap_Children_Per_Teacher__c: nap });
        expect([ratio(4, null), ratio(0, null), ratio('0', null), ratio(4, 0), ratio(0.5, ''), ratio('', '')]).toEqual([null, ...Array(4).fill('A ratio must be at least 1 child per teacher.'), null]);

        const days = (first, inactive) => salesforceRefuses('Kvell_Teacher__c', { First_Day__c: first, Inactive_From__c: inactive });
        const early = 'The first day must be before the day they are inactive from.';
        expect([days('2027-01-04', '2027-01-05'), days('2027-01-04', '2027-01-04'), days('2027-01-05', '2027-01-04'), days('2027-01-05', null), days('', '2027-01-04')]).toEqual([null, early, early, null, null]);

        // An update is held to them over what the record held: a special program's start moved after its end.
        const door = memoryDoor(clone(table.records), { me: 'u1', users: table.users });
        const moved = door.apply({ seen: door.now(), label: 'Changed Story Hour', steps: [{ op: 'update', o: 'Kvell_Program__c', id: 'p2', name: 'Story Hour', fields: { Start_Time__c: '11:30:00.000Z' } }] });
        expect(moved).toEqual({ ok: false, kind: 'refused', message: 'End Time must be after Start Time.' });
        expect([door.records.programs.find((p) => p.Id === 'p2').Start_Time__c, door.history.length]).toEqual(['10:00:00.000Z', 0]);
    });
});

describe('ACCESS-3 D232 the in-memory door never removes a teacher or a room, as Salesforce refuses it', () => {
    test('ACCESS-3 removing either, alone or after another step, is refused whole, naming no Salesforce (D288); making one inactive is the way', () => {
        const door = memoryDoor(clone(table.records), { me: 'u1', users: table.users });
        const both = door.apply({ seen: door.now(), label: 'Tidied up', steps: [{ op: 'update', o: 'Kvell_Room__c', id: 'r1', name: 'Toddlers 1', fields: { Active__c: false } }, { op: 'delete', o: 'Kvell_Room__c', id: 'r2', name: 'Twos 2' }] });
        expect(both).toEqual({ ok: false, kind: 'refused', message: notRemoved(sayer(() => null).word) });
        expect(door.records.rooms.map((r) => [r.Id, r.Active__c])).toEqual([['r1', true], ['r2', true]]);
        expect(door.apply({ seen: door.now(), label: 'Removed Lee Example', steps: [{ op: 'delete', o: 'Kvell_Teacher__c', id: 't3', name: 'Lee Example' }] })).toEqual({ ok: false, kind: 'refused', message: notRemoved(sayer(() => null).word) });
        expect([door.records.teachers.length, door.history.length]).toEqual([3, 0]);
        // Made inactive instead, as the screens do.
        expect(door.apply({ seen: door.now(), label: 'Made Lee Example inactive', steps: [{ op: 'update', o: 'Kvell_Teacher__c', id: 't3', name: 'Lee Example', fields: { Active__c: false } }] }).ok).toBe(true);
    });

    test('ACCESS-3 D288 the words of a removal name no Salesforce', () => {
        const said = notRemoved(sayer(() => null).word);
        expect(said).toBe("Teachers and rooms can't be removed. Make them inactive instead.");
        expect(said).not.toMatch(/Salesforce/);
    });

    test('HIST-8 D288 Undo of a change that added a teacher, a room, or both is refused in plain words, with nothing undone', () => {
        const door = memoryDoor(clone(table.records), { me: 'u1', users: table.users });
        const T = { op: 'create', o: 'Kvell_Teacher__c', name: 'Pat Test', fields: { Name: 'Pat Test', Active__c: true } };
        const R = { op: 'create', o: 'Kvell_Room__c', name: 'Threes 1', fields: { Name: 'Threes 1', Active__c: true, Child_Count__c: 8 } };
        const added = (label, steps) => door.apply({ seen: door.now(), label, area: 'Setup', action: 'Added', steps });
        const refusal = (message) => ({ ok: false, kind: 'refused', message });
        let made = added('Added Pat Test', [T]);
        expect(door.apply({ undo: made.entryId })).toEqual(refusal("Adding a teacher can't be undone. Make them inactive instead."));
        made = added('Added Threes 1', [R]);
        expect(door.apply({ undo: made.entryId })).toEqual(refusal("Adding a room can't be undone. Make it inactive instead."));
        made = added('Added both', [{ ...T, name: 'Quinn Test', fields: { Name: 'Quinn Test' } }, { ...R, name: 'Fours 1', fields: { Name: 'Fours 1', Child_Count__c: 8 } }]);
        expect(door.apply({ undo: made.entryId })).toEqual(refusal("Adding teachers or rooms can't be undone. Make them inactive instead."));
        expect([door.records.teachers.length, door.records.rooms.length, door.history.length]).toEqual([5, 4, 3]);
    });
});

describe('DATA-65 DATA-66 the in-memory door, ID numbers beyond the table', () => {
    const teacher = (id, name, number, center) => ({ Id: id, Name: name, Role__c: 'Lead', Active__c: true, Center__c: center, ...(number === undefined ? {} : { Employee_Number__c: number }) });
    const centers = [{ Id: 'c1', Name: 'Birch', Time_Zone__c: 'UTC', Only_People_Chosen__c: false }, { Id: 'c2', Name: 'Maple', Time_Zone__c: 'UTC', Only_People_Chosen__c: true, OwnerId: 'u2' }];
    const set = (door, id, number, by = 'u1') => door.apply({ seen: door.now(), label: 'Changed', location: 'c1', steps: [{ op: 'update', o: 'Kvell_Teacher__c', id, name: 'x', fields: { Employee_Number__c: number } }] }, { by });

    test('DATA-65 a number held at a location the admin can\'t open is refused without naming the teacher', () => {
        const door = memoryDoor({ centers: clone(centers), teachers: [teacher('a', 'Ana Example', '1', 'c1'), teacher('b', 'Lee Example', '2', 'c2')] }, { me: 'u1', users: { u1: 'Dana', u2: 'Jordan' }, overseers: [] });
        expect(set(door, 'a', '2')).toMatchObject({ ok: false, message: 'Another teacher already has ID number 2.' });
        const renamed = door.apply({ seen: door.now(), label: 'Changed', location: 'c1', words: { teacher: 'educator' }, steps: [{ op: 'update', o: 'Kvell_Teacher__c', id: 'a', name: 'x', fields: { Employee_Number__c: '2' } }] }, { by: 'u1' });
        expect(renamed).toMatchObject({ ok: false, message: 'Another educator already has ID number 2.' });
    });

    test('DATA-66 teachers with no number are numbered, oldest first, as the keeper opens, and the last is kept with the state', () => {
        const door = memoryDoor({ centers: clone(centers), teachers: [teacher('a', 'Ana Example', undefined, 'c1'), teacher('b', 'Lee Example', '1', 'c2'), teacher('c', 'Cara Float', '', 'c2'), teacher('d', 'Pat Test', 'x', 'c1')] }, { me: 'u1', overseers: ['u1'] });
        expect(door.records.teachers.map((t) => t.Employee_Number__c)).toEqual(['2', '1', '3', 'x']);
        expect(door.state().idLast).toBe(3);
        // Opened again from what was kept (its state too), nothing more is numbered and the last is the same.
        expect(memoryDoor(clone(door.records), { me: 'u1', overseers: ['u1'], saved: door.state() }).state().idLast).toBe(3);
        const again = memoryDoor(clone(door.records), { me: 'u1', overseers: ['u1'] });
        expect(again.records.teachers).toEqual(door.records.teachers);
    });

    test('DATA-64 a number is a number made again by nobody: two doors answering one after another never repeat', () => {
        const door = memoryDoor({ centers: [clone(centers[0])], teachers: [] }, { me: 'u1', overseers: ['u1'] });
        const add = () => door.apply({ seen: door.now(), label: 'Added', steps: [{ op: 'create', o: 'Kvell_Teacher__c', ref: 't', name: 'Pat', fields: { Name: 'Pat', Role__c: 'Lead' } }] });
        const made = [add(), add(), add()].map((a) => door.records.teachers.find((t) => t.Id === a.ids.t).Employee_Number__c);
        expect(made).toEqual(['1', '2', '3']);
    });
});

describe('KIND-13 the words the in-memory door says its sentences with', () => {
    const said = (words) => sayer(() => words);

    test('KIND-13 the center\'s own, else a plural made from its own singular, else what the sentence has', () => {
        const { word } = said({ teacher: '  educator ', room: 'class', rooms: 'spaces', program: '  ', location: 7 });
        expect(['teacher', 'teachers', 'room', 'rooms', 'program', 'location', 'locations'].map((k) => word(k, `Kvell's ${k}`))).toEqual(['educator', 'educators', 'class', 'spaces', "Kvell's program", "Kvell's location", "Kvell's locations"]);
        expect(said({ room: 'family', teacher: 'coach' }).word('rooms', 'rooms')).toBe('families');
        expect(said({ teacher: 'coach' }).word('teachers', 'teachers')).toBe('coaches');
        expect(said(null).word('rooms', 'rooms')).toBe('rooms');
    });

    test('KIND-13 "a" or "an" goes by how the word starts, and the word is only ever written out', () => {
        const { aWord } = said({ teacher: 'aide', room: 'unit', program: '$& (.*' });
        expect([aWord('teacher', 'teacher'), aWord('room', 'room'), aWord('program', 'special program'), aWord('ageGroup', 'age group')]).toEqual(['an aide', 'a unit', 'a $& (.*', 'an age group']);
        const door = memoryDoor(clone(table.records), { me: 'u1', users: table.users });
        const answer = door.apply({ seen: door.now(), label: 'Removed', words: { teacher: '$& (.*', room: 'studio' }, steps: [{ op: 'delete', o: 'Kvell_Room__c', id: 'r2', name: 'Twos 2' }] });
        expect(answer.message).toBe("$& (.*s and studios can't be removed. Make them inactive instead.");
    });
});
