/**
 * When a person with several jobs is taken, at the door (docs/engineering/access-taken.md): what the shared cases
 * (core/door/cases/staticresources/KvellAccessDoorCases.json, played in scripts/accessDoor.test.js) don't show. The forms the rules
 * write are read as the rules read them, a change goes round from one department's save to what the other is told, and somebody who
 * opens one of the two finds nothing more of the other anywhere. Every name is invented.
 */
const fs = require('fs');
const path = require('path');
const { takenBetween, takenFrom } = require('kvell-test/testRules');
const { memoryDoor } = require('../core/door/memoryDoor');
const { kvellHost } = require('../core/door/host.ts');
const { TAKEN_VERSION, inZone, merged, opened, plusDays, putOn, readKept } = require('../core/door/takenTimes.ts');
const { toCenterData, toDoorSteps } = require('../core/screens/lwc/kvellRecords/kvellRecords.ts');
const table = require('../core/door/cases/staticresources/KvellAccessDoorCases.json');
const { base, cases } = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'core/engine/rules/tests/taken/cases.json'), 'utf8'));

const clone = (x) => JSON.parse(JSON.stringify(x));
const LEE = { by: 'lee' };
const PAT = { by: 'pat' };
/** Ana Example at Kids Place (t1), open to Lee and Pat, and at Summer Camp (t2), open to Pat. */
function holly(change = () => {}, name = 'Holly, Ana at both') {
    const b = clone(table.bases[name]);
    change(b);
    return memoryDoor(b.records, { me: null, users: b.users, overseers: b.overseers, left: b.left, saved: b.state });
}
const texts = (x) => (Array.isArray(x) ? x.flatMap(texts) : x && typeof x === 'object' ? Object.entries(x).flatMap(([k, v]) => [k, ...texts(v)]) : typeof x === 'string' ? [x] : []);
const apply = (door, as, location, steps, seen = door.now()) => door.apply({ label: 'Changed', area: 'Coverage', action: 'Changed', seen, location, steps }, as);
const out = (door, date) => apply(door, LEE, 'kids', [{ op: 'create', o: 'Kvell_Absence__c', ref: 'a', name: 'x', fields: { Teacher__c: 't1', Date__c: date, Reason__c: 'Sick' } }]);
const cover = (door, as, location, teacherId, roomId, date) => apply(door, as, location, [{ op: 'cover', ref: 'c', teacherId, roomId, date, start: '09:00', end: '10:00' }]);
const notHere = (door, as, location, from, to, firstDay = null) => door.load(from, to, location, firstDay, as).notHere;

describe('the kept form', () => {
    test('DATA-76 every form the rules write is read whole, carries the version the doors ask for, and opens out as the rules open it', () => {
        expect(cases.length).toBeGreaterThan(8);
        for (const c of cases) {
            const [made] = takenFrom({ ...base, ...c.with, center: { ...base.center, ...c.center } }, [c.teacher ?? 'noa'], c.from);
            const { teacherId, ...form } = clone(made); // eslint-disable-line no-unused-vars
            expect(form.version).toBe(TAKEN_VERSION);
            expect(readKept(made)).toEqual(form);
            const last = plusDays(c.from, 90);
            expect(merged(opened(form, c.from, last))).toEqual(takenBetween(form, c.from, last));
        }
    });

    const week = (...times) => [...Array(5).fill(times.map(([start, end]) => ({ start, end }))), [], []];
    const form = (from, ...weeks) => ({ version: 1, stretches: [{ from, to: null, weeks }], days: [] });

    test('DATA-78 worked out again from a day, what was kept of the days before it stays; the same again is one stretch, and two weeks go on in their turn', () => {
        const nine = week(['09:00', '12:00']);
        const eight = week(['08:00', '12:00']);
        const had = { ...form('2026-12-01', nine), days: [{ date: '2026-12-10', times: [] }, { date: '2026-12-24', times: [] }] };
        expect(putOn(had, form('2026-12-21', eight))).toEqual({ version: 1, stretches: [{ from: '2026-12-01', to: '2026-12-20', weeks: [nine] }, { from: '2026-12-21', to: null, weeks: [eight] }], days: [{ date: '2026-12-10', times: [] }] });
        expect(putOn(form('2026-12-01', nine), form('2026-12-21', nine))).toEqual(form('2026-12-01', nine));
        expect(putOn(form('2026-12-07', nine, eight), form('2026-12-14', eight, nine))).toEqual(form('2026-12-07', nine, eight));
        expect(putOn(form('2026-12-07', nine, eight), form('2026-12-14', nine, eight)).stretches).toHaveLength(2);
        expect(putOn(form('2026-12-21', nine), form('2026-12-01', eight))).toEqual(form('2026-12-01', eight));
    });

    test('DATA-75 a time in another zone is the same moment there, also on a day the clocks change', () => {
        const at = (date, start, end) => merged(inZone({ date, start: start * 60, end: end * 60 }, 'America/New_York', 'Asia/Tokyo'));
        expect(at('2027-01-04', 9, 12)).toEqual([{ date: '2027-01-04', start: '23:00', end: '24:00' }, { date: '2027-01-05', start: '00:00', end: '02:00' }]);
        expect(at('2027-03-15', 9, 12)).toEqual([{ date: '2027-03-15', start: '22:00', end: '24:00' }, { date: '2027-03-16', start: '00:00', end: '01:00' }]);
        expect(at('2027-03-14', 1, 4)).toEqual([{ date: '2027-03-14', start: '15:00', end: '17:00' }]); // two hours, as one was skipped
    });
});

describe('from one department to the other', () => {
    test('DATA-75 DATA-76 a cover saved in one marks the job; worked out by the rules and sent, it is what the other is given, joined with the work it meets', async () => {
        const door = holly((b) => {
            Object.assign(b.records.centers[0], { Open_Time__c: '07:00:00.000Z', Close_Time__c: '18:00:00.000Z', Open_Weekdays__c: 'Monday;Tuesday;Wednesday;Thursday;Friday' });
        });
        const lee = kvellHost(door, { me: 'lee' });
        const call = (name, params) => lee.call(`KvellController.${name}`, params);
        expect((await cover(door, LEE, 'kids', 't1', 'r1', '2026-12-29')).ok).toBe(true);
        const read = await call('loadCenter', { fromDate: '2026-12-21', toDate: '2027-01-08', locationId: 'kids' });
        expect(read.redo.jobs).toEqual([{ teacherId: 't1', from: '2026-12-29' }]);
        const taken = takenFrom(toCenterData(read.records), ['t1'], '2026-12-29');
        const lines = door.history.length;
        expect(await call('applyChange', { change: JSON.stringify({ taken, seen: read.now, location: 'kids' }) })).toEqual({ ok: true });
        expect(door.history).toHaveLength(lines);
        expect(door.load('2026-12-29', '2026-12-29', 'kids', null, LEE).redo).toBeUndefined();
        expect(notHere(door, PAT, 'camp', '2026-12-28', '2026-12-29')).toEqual([{ teacherId: 't2', date: '2026-12-28', start: '09:00', end: '12:00' }, { teacherId: 't2', date: '2026-12-29', start: '09:00', end: '10:00' }]);
    });

    test('DATA-75 a new school year\'s first month comes with the dates asked, each day once', () => {
        const door = holly();
        const days = notHere(door, PAT, 'camp', '2026-12-28', '2026-12-31', '2026-12-30').map((n) => n.date);
        expect(days).toEqual([...new Set(days)]);
        expect([days[0], days.at(-1)]).toEqual(['2026-12-28', '2027-01-29']);
        const later = notHere(door, PAT, 'camp', '2026-12-28', '2026-12-28', '2027-09-06').map((n) => n.date);
        expect([later[0], later[1], later.at(-1)]).toEqual(['2026-12-28', '2027-09-06', '2027-10-07']);
    });

    test('DATA-79 the check every 20 seconds says that something changed there, until it is asked from then on', async () => {
        const door = holly();
        const pat = kvellHost(door, { me: 'pat' });
        const ask = (since) => pat.call('KvellController.changesSince', { since, locationId: 'camp' });
        const before = door.now();
        expect(await ask(before)).toEqual({ now: before, me: 'pat', entries: [] });
        out(door, '2026-12-30');
        const answer = await ask(before);
        expect(answer).toEqual({ now: door.now(), me: 'pat', entries: [], told: door.now() });
        expect(await ask(answer.now)).toEqual({ now: answer.now, me: 'pat', entries: [] });
    });

    test('DATA-79 a job elsewhere that ends before a day out there, or another time zone there, tells the other department; a reason, a phone number or a name doesn\'t', () => {
        const told = (steps) => {
            const door = holly();
            expect(apply(door, LEE, 'kids', steps).ok).toBe(true);
            return door.state().joined[1].Told !== undefined;
        };
        const set = (o, id, fields) => [{ op: 'update', o, id, name: 'x', fields }];
        expect(told(set('Kvell_Teacher__c', 't1', { Inactive_From__c: '2026-12-24' }))).toBe(true);
        expect(told(set('Kvell_Center__c', 'kids', { Time_Zone__c: 'America/Chicago' }))).toBe(true);
        expect(told(set('Kvell_Absence__c', 'ab1', { Reason__c: 'Vacation' }))).toBe(false);
        expect(told(set('Kvell_Absence__c', 'ab1', { Teacher__c: 't1', Date__c: '2026-12-24', Start_Time__c: null, End_Time__c: null, Reason__c: 'Vacation' }))).toBe(false);
        // As the teacher's card and Setup send them: every field they hold, changed or not.
        const sent = (kind, record) => toDoorSteps({ type: 'saveRecord', kind, record }, null);
        expect(told(sent('teacher', { id: 't1', name: 'Ana Example', qualifiedLead: false, email: null, mobile: '555-0100', active: true, role: 'lead' }))).toBe(false);
        expect(told(sent('center', { id: 'kids', name: 'Kids Place Two', timeZone: 'America/New_York' }))).toBe(false);
    });

    test('DATA-75 DATA-79 the other department is told exactly when its own list isn\'t what it was, whichever kind of change it is', () => {
        const all = (door) => JSON.stringify(notHere(door, PAT, 'camp', '2026-12-01', '2028-03-01'));
        const absent = (date, start, end) => [{ op: 'create', o: 'Kvell_Absence__c', ref: 'a', name: 'x', fields: { Teacher__c: 't1', Date__c: date, Reason__c: 'Sick', Start_Time__c: start, End_Time__c: end } }];
        const set = (o, id, fields) => [{ op: 'update', o, id, name: 'x', fields }];
        const nine = Array(5).fill([{ start: '09:00', end: '12:00' }]);
        const one = [...nine, [], []];
        const two = [...nine.slice(1), [{ start: '09:00', end: '11:00' }], [], []];
        const taken = (weeks, days = []) => ({ taken: [{ teacherId: 't1', version: 1, stretches: [{ from: '2026-12-21', to: null, weeks }], days }] });
        const changes = [
            [absent('2026-12-29', '09:30', '10:00'), false], [absent('2026-12-29', '09:30', '12:30'), true], [absent('2026-12-29', '12:00', '12:30'), true], [absent('2026-12-24', '09:30', '10:00'), false], [absent('2026-11-24', null, null), false],
            [set('Kvell_Absence__c', 'ab1', { Date__c: '2027-10-05' }), true], [[{ op: 'delete', o: 'Kvell_Absence__c', id: 'ab1', name: 'x' }], true], [set('Kvell_Teacher__c', 't1', { First_Day__c: '2026-12-02' }), false], [set('Kvell_Teacher__c', 't1', { First_Day__c: '2026-12-25' }), true],
            [set('Kvell_Center__c', 'kids', { Time_Zone__c: 'America/Detroit' }), false], [set('Kvell_Center__c', 'kids', { Time_Zone__c: 'America/Phoenix' }), true],
            [taken([one, one]), false], [taken([one, one, one, one, one, one, one, two]), true], [taken([one], [{ date: '2026-12-24', times: [] }]), false], [taken([one], [{ date: '2027-12-06', times: [] }]), true]
        ];
        for (const [change, isTold] of changes) {
            const door = holly((b) => {
                if (change.taken) b.state.joined[0].Redo = '2026-12-21';
            });
            const before = all(door);
            const answer = change.taken ? door.apply({ ...change, seen: door.now(), location: 'kids' }, LEE) : apply(door, LEE, 'kids', change);
            expect([change, answer.ok, door.state().joined[1].Told !== undefined, all(door) !== before]).toEqual([change, true, isTold, isTold]);
        }
    });
});

describe('time out', () => {
    test('DATA-77 counts at the other job while the one it was recorded at lasts, and what another records of the same day stays when it is taken away', () => {
        const day = '2026-12-24'; // Ana is out at Kids Place all of it
        const whole = [{ teacherId: 't2', date: day, start: '00:00', end: '24:00' }];
        const work = [{ teacherId: 't2', date: day, start: '09:00', end: '12:00' }];
        const door = holly();
        expect(notHere(door, PAT, 'camp', day, day)).toEqual(whole);
        expect(apply(door, LEE, 'kids', [{ op: 'delete', o: 'Kvell_Absence__c', id: 'ab1', name: 'x' }]).ok).toBe(true);
        expect(notHere(door, PAT, 'camp', day, day)).toEqual(work);
        const first = notHere(holly(), LEE, 'kids', day, day);
        expect(first).toEqual([{ teacherId: 't1', date: day, start: '13:00', end: '15:00' }]); // its own time out is its own to know
        for (const fields of [{ Inactive_From__c: day }, { Active__c: false }, { First_Day__c: '2026-12-25' }]) {
            const ended = holly((b) => Object.assign(b.records.teachers[0], fields));
            expect(notHere(ended, PAT, 'camp', day, day)).toEqual(work); // what is kept stands until it is worked out again
        }
    });
});

describe('nothing more than today', () => {
    test('DATA-75 DATA-79 where nobody is joined, or a center isn\'t moved over, a load and a look answer the same, and the door is asked nothing more', async () => {
        for (const change of [(b) => delete b.state.joined, (b) => delete b.state.access]) {
            const door = holly(change);
            const by = door.state().access ? LEE : HANA_ALONE;
            const loaded = door.load('2026-12-21', '2027-01-08', 'kids', null, by);
            for (const more of ['notHere', 'mayHaveChanged', 'redo']) expect([more, more in loaded]).toEqual([more, false]);
            out(door, '2026-12-30');
            expect(Object.keys(await door.file.look('kids', '2026-12-01T00:00:00.000Z', by))).toEqual(['now', 'entries']);
        }
        const door = holly((b) => delete b.state.joined);
        const look = jest.spyOn(door.file, 'look');
        await kvellHost(door, { me: 'lee' }).call('KvellController.changesSince', { since: door.now(), locationId: 'kids' });
        expect(look.mock.calls).toEqual([[null, null]]);
    });

    test('a center not moved over takes no times sent to it', () => {
        const door = holly((b) => delete b.state.access);
        const before = clone([door.records, door.state().joined, door.history]);
        let answer;
        try {
            answer = door.apply({ taken: [{ teacherId: 't1' }], seen: door.now(), location: 'kids' }, HANA_ALONE);
        } catch {
            answer = { ok: false };
        }
        expect(answer.ok).toBe(false);
        expect(clone([door.records, door.state().joined, door.history])).toEqual(before);
    });
});
const HANA_ALONE = { by: 'hana' };

describe('DATA-80 someone who opens one of the two finds the times there and nothing else of the other', () => {
    test('DATA-80 in a load, a save, a cover, an Undo, the history, a Kvell file and the look for changes', async () => {
        const door = holly((b) => {
            b.records.absences.push({ Id: 'secret-out', Teacher__c: 't2', Date__c: '2026-12-29', Reason__c: 'Secret reason', Start_Time__c: null, End_Time__c: null });
        });
        const lee = kvellHost(door, { me: 'lee' });
        const call = (name, params) => lee.call(`KvellController.${name}`, params);
        const answers = [];
        const seen = door.now();
        apply(door, PAT, 'camp', [{ op: 'update', o: 'Kvell_Absence__c', id: 'secret-out', name: 'x', fields: { Date__c: '2026-12-30' } }]);
        answers.push(await cover(door, LEE, 'kids', 't1', 'r1', '2026-12-30'), apply(door, LEE, 'kids', [{ op: 'cover', ref: 'c', teacherId: 't1', roomId: 'r1', date: '2026-12-31', start: '09:00', end: '10:00' }], seen));
        expect(answers.map((a) => a.ok)).toEqual([true, false]);
        answers.push(door.apply({ undo: answers[0].entryId, location: 'kids' }, LEE));
        expect(answers.at(-1).ok).toBe(true);
        const loaded = await call('loadCenter', { fromDate: '2026-12-21', toDate: '2027-01-08', locationId: 'kids' });
        for (const n of loaded.notHere) expect(Object.keys(n)).toEqual(['teacherId', 'date', 'start', 'end']);
        expect(loaded.notHere).toContainEqual({ teacherId: 't1', date: '2026-12-30', start: '00:00', end: '24:00' });
        answers.push(loaded, await call('changesSince', { since: seen, locationId: 'kids' }), await call('loadHistory', { day: '2026-12-23', area: null, locationId: 'kids' }), await door.file.look('kids', seen, LEE));
        const file = [];
        for (const list of [...Object.keys(door.records), 'changes']) file.push(await door.file.part('kids', list, null, LEE));
        const said = new Set(texts([answers, file]));
        for (const word of ['t2', 'camp', 'Summer Camp', 'secret-out', 'Secret reason', 'new-90', 'Person', 'joined', 'Taken', 'mayHaveChanged']) expect([word, said.has(word)]).toEqual([word, false]);
        expect(new Set(texts(file)).has('notHere')).toBe(false);
        expect(texts(door.records).includes('Taken')).toBe(false);
    });

    test('DATA-80 a time-off request, from the form or an email, says nothing of the other job, and changes nothing there', async () => {
        const door = holly();
        const before = clone(door.state().joined);
        const answer = apply(door, LEE, 'kids', [{ op: 'create', o: 'Kvell_Request__c', ref: 'q', name: 'x', fields: { Teacher__c: 't1', Name__c: 'Ana Example', First_Day__c: '2026-12-29', Last_Day__c: '2026-12-29' } }]);
        expect(answer.message ?? answer.ok).toBe(true);
        expect(clone(door.state().joined)).toEqual(before);
        expect(door.load('2026-12-29', '2026-12-29', 'camp', null, PAT).notHere).toEqual([{ teacherId: 't2', date: '2026-12-29', start: '09:00', end: '12:00' }]);
    });
});
