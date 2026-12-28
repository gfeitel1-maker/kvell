// R61: when a person can't be here, given to the rules beside the records, and the hours planned then (R60).
// Every name is invented.
import { planDay, coverOptions, groupCoverOptions, coverGroupOf, couldGoIn, standInOptions, standInPieces, dayHours, problemSubjects, requestChecks } from 'kvell-test/testRules';
import { smallCenter, MONDAY, TUESDAY } from 'kvell-test/testCenters';

const away = (teacherId, start = '00:00', end = '24:00', date = MONDAY) => ({ teacherId, date, start, end });
const cover = (id, teacherId, roomId, start, end) => ({ id, teacherId, roomId, date: MONDAY, start, end });
const block = (id, teacherId, kind, start, end, roomId) => ({ id, teacherId, kind, weekday: 1, start, end, ...(roomId ? { roomId } : {}) });
const placesOf = (plan, teacherId) => plan.teachers.find((t) => t.teacherId === teacherId).segments.map((s) => [s.place, s.start, s.end]);
const roomOf = (plan, roomId) => plan.rooms.find((r) => r.roomId === roomId);
const plannedThen = (plan) => plan.problems.filter((p) => p.kind === 'plannedNotHere');
const problem = (teacherId, roomIds, coverIds, start, end) => ({ rule: 'R61', kind: 'plannedNotHere', teacherId, roomIds, coverIds, start, end });
const of = (list, teacherId) => list.find((x) => x.teacherId === teacherId);

describe('R61 a time a person can\'t be here', () => {
    test('R61 planned in a room then, they count nowhere: the room is short, and it is a problem of its own', () => {
        // Toddlers needs two, and has Ana and Ben.
        const plan = planDay(smallCenter({ notHere: [away('t-ana', '09:00', '11:00')] }), MONDAY);
        expect(placesOf(plan, 't-ana')).toEqual([['room', '07:00', '09:00'], ['notHere', '09:00', '11:00'], ['room', '11:00', '18:00']]);
        expect(roomOf(plan, 'r-tod').under).toEqual([{ start: '09:00', end: '11:00', short: 1 }]);
        expect(plan.problems).toEqual([problem('t-ana', ['r-tod'], [], '09:00', '11:00')]);
        // The same day a week on is untouched.
        expect(planDay(smallCenter({ notHere: [away('t-ana', '09:00', '11:00')] }), '2026-12-14').problems).toEqual([]);
    });

    test('R61 not planned then, it is no problem', () => {
        const data = smallCenter({ teachers: [...smallCenter().teachers, { id: 't-sam', name: 'Sam Example', role: 'substitute', active: true }], notHere: [away('t-sam')] });
        const plan = planDay(data, MONDAY);
        expect(plan.problems).toEqual([]);
        expect(placesOf(plan, 't-sam')).toEqual([['notHere', '00:00', '24:00']]);
    });

    test('R61 a cover then fills nothing, and is named with the rooms; on shift, a meeting and a break then are planned time too', () => {
        // Cara, on shift, covers in Pre-K from 9:00 to 10:00, has a break at 12:00 and a meeting at 2:00.
        const small = smallCenter();
        const data = {
            ...small,
            usualBlocks: [...small.usualBlocks, block('br', 't-cara', 'break', '12:00', '12:30')],
            covers: [cover('c1', 't-cara', 'r-pre', '09:00', '10:00')],
            meetings: [{ id: 'm1', teacherId: 't-cara', name: 'Staff meeting', repeats: 'weekly', weekday: 1, start: '14:00', end: '15:00' }]
        };
        const all = planDay({ ...data, notHere: [away('t-cara')] }, MONDAY);
        expect(all.problems).toEqual([problem('t-cara', ['r-pre'], ['c1'], '07:00', '18:00')]);
        // One for each stretch of it.
        const parts = planDay({ ...data, notHere: [away('t-cara', '12:00', '12:30'), away('t-cara', '14:00', '15:00')] }, MONDAY);
        expect(plannedThen(parts)).toEqual([problem('t-cara', [], [], '12:00', '12:30'), problem('t-cara', [], [], '14:00', '15:00')]);
        expect(problemSubjects(all.problems[0], data)).toEqual({ teacherIds: ['t-cara'], roomIds: ['r-pre'] });
    });

    test('R61 a cover over their break or their meeting then isn\'t said as well', () => {
        const small = smallCenter();
        const data = {
            ...small,
            usualBlocks: [...small.usualBlocks, block('br', 't-dov', 'break', '12:00', '12:30')],
            covers: [cover('c1', 't-dov', 'r-tod', '12:00', '12:30')]
        };
        expect(planDay(data, MONDAY).problems.map((p) => p.kind)).toContain('coverOverBreak');
        const plan = planDay({ ...data, notHere: [away('t-dov', '12:00', '12:30')] }, MONDAY);
        expect(plan.problems).toEqual([problem('t-dov', ['r-tod'], ['c1'], '12:00', '12:30')]);
    });

    test('R61 in two rooms at once then, both rooms are named', () => {
        const small = smallCenter();
        const data = { ...small, usualBlocks: [...small.usualBlocks, block('two', 't-dov', 'room', '08:00', '09:00', 'r-tod')], notHere: [away('t-dov', '08:00', '09:00')] };
        expect(plannedThen(planDay(data, MONDAY))).toEqual([problem('t-dov', ['r-pre', 'r-tod'], [], '08:00', '09:00')]);
    });

    test('R61 time that is an absence too is the absence\'s', () => {
        const data = smallCenter({ absences: [{ id: 'ab', teacherId: 't-ana', date: MONDAY, start: '09:00', end: '11:00' }], notHere: [away('t-ana', '10:00', '12:00')] });
        const plan = planDay(data, MONDAY);
        expect(placesOf(plan, 't-ana')).toEqual([['room', '07:00', '09:00'], ['absent', '09:00', '11:00'], ['notHere', '11:00', '12:00'], ['room', '12:00', '18:00']]);
        expect(plannedThen(plan)).toEqual([problem('t-ana', ['r-tod'], [], '11:00', '12:00')]);
    });

    test('R61 it counts for nothing for an inactive teacher or someone not on the list, or on a day nobody is planned', () => {
        const small = smallCenter();
        const gone = { ...small, teachers: small.teachers.map((t) => (t.id === 't-cara' ? { ...t, active: false } : t)) };
        const not = [away('t-cara'), away('t-nobody')];
        expect(planDay({ ...gone, notHere: not }, MONDAY)).toEqual(planDay(gone, MONDAY));
        const closed = { ...small, center: { ...small.center, specialDays: [{ id: 's', date: MONDAY, closed: true }] } };
        expect(planDay({ ...closed, notHere: not }, MONDAY)).toEqual(planDay(closed, MONDAY));
    });

    test('R61 R30 on a closed day a special program\'s cover then fills nothing, and as a choice for the program the fact is said', () => {
        const small = smallCenter();
        const data = {
            ...small,
            center: { ...small.center, specialDays: [{ id: 's', date: MONDAY, closed: true }] },
            programs: [{ id: 'p', name: 'Swim', staffNeeded: 1, start: '10:00', end: '12:00' }],
            programDays: [{ id: 'pd', programId: 'p', date: MONDAY }],
            covers: [{ id: 'c1', teacherId: 't-ana', programId: 'p', date: MONDAY, start: '10:00', end: '12:00' }],
            notHere: [away('t-ana'), away('t-ben')]
        };
        const plan = planDay(data, MONDAY);
        expect(plan.problems).toEqual([problem('t-ana', [], ['c1'], '10:00', '12:00')]);
        expect(plan.rooms[0].under).toEqual([{ start: '10:00', end: '12:00', short: 1 }]);
        expect(of(coverOptions(data, MONDAY, 'p', '10:00', '12:00'), 't-ben').facts).toEqual([{ status: 'notHere', start: '10:00', end: '12:00' }]);
    });

    test('R61 R3 R30 on a closed day with a special program too, time that is an absence as well is the absence\'s', () => {
        const small = smallCenter();
        const closed = (absence, notHere) => ({
            ...small,
            center: { ...small.center, specialDays: [{ id: 's', date: MONDAY, closed: true }] },
            programs: [{ id: 'p', name: 'Swim', staffNeeded: 1, start: '10:00', end: '12:00' }],
            programDays: [{ id: 'pd', programId: 'p', date: MONDAY }],
            absences: [{ id: 'ab', teacherId: 't-ben', date: MONDAY, ...absence }],
            notHere
        });
        const facts = (data) => of(coverOptions(data, MONDAY, 'p', '10:00', '12:00'), 't-ben').facts;
        const all = closed({}, [away('t-ben')]);
        expect(facts(all)).toEqual([{ status: 'absent', start: '10:00', end: '12:00' }]);
        expect(of(couldGoIn(all, MONDAY, 'p', '10:00', '12:00'), 't-ben').fact).toEqual({ kind: 'absent' });
        expect(planDay(all, MONDAY).problems).toEqual([]);
        // Out to 11:00: the rest is time they can't be here.
        expect(facts(closed({ start: '09:00', end: '11:00' }, [away('t-ben')]))).toEqual([{ status: 'absent', start: '10:00', end: '11:00' }, { status: 'notHere', start: '11:00', end: '12:00' }]);
    });

    test('R61 R11 times that can\'t be used count for nothing and are said', () => {
        const bad = [away('t-ana', '11:00', '09:00'), away('t-ana', '09:02', '10:00'), away('t-ana', null, '10:00')];
        const plan = planDay(smallCenter({ notHere: bad }), MONDAY);
        expect(placesOf(plan, 't-ana')).toEqual([['room', '07:00', '18:00']]);
        const said = (kind) => ({ rule: 'R61', kind, teacherId: 't-ana', recordKind: 'notHere' });
        expect(plan.problems).toEqual(expect.arrayContaining([said('endNotAfterStart'), said('notOnFiveMinutes'), said('notATime')]));
        expect(plan.problems).toHaveLength(3);
    });

    test('R61 with none given, nothing changes', () => {
        expect(planDay(smallCenter({ notHere: [] }), MONDAY)).toEqual(planDay(smallCenter(), MONDAY));
    });
});

describe('R61 as a choice, the fact has a name of its own', () => {
    const data = smallCenter({ notHere: [away('t-cara'), away('t-dov', '09:00', '09:30')] });

    test('R61 R14 in the facts for a cover it is notHere, listed all the same, in a group of its own, last', () => {
        const options = coverOptions(data, MONDAY, 'r-tod', '09:00', '10:00');
        expect(options.map((o) => o.teacherId)).toEqual(['t-ana', 't-ben', 't-cara', 't-dov']);
        expect(of(options, 't-cara').facts).toEqual([{ status: 'notHere', start: '09:00', end: '10:00' }]);
        expect(of(options, 't-cara').effects).toEqual([]);
        // Part of the time: grouped by the rest of it.
        expect(of(options, 't-dov').facts).toEqual([{ status: 'notHere', start: '09:00', end: '09:30' }, { status: 'inRoom', start: '09:30', end: '10:00', roomId: 'r-pre' }]);
        const grouped = groupCoverOptions(options);
        expect(grouped.map((g) => [g.key, g.options.map((o) => [o.teacherId, o.partial])])).toEqual([
            ['elsewhere', [['t-dov', true]]],
            ['here', [['t-ana', false], ['t-ben', false]]],
            ['notHere', [['t-cara', false]]]
        ]);
        const fact = (status) => ({ status, start: '09:00', end: '10:00' });
        expect(coverGroupOf([fact('absent'), fact('notHere')])).toEqual({ group: 'absent', partial: true });
        expect(coverGroupOf([fact('onShift'), fact('notHere')])).toEqual({ group: 'free', partial: true });
    });

    test('R61 R37 it comes off when they are available', () => {
        const small = smallCenter();
        const sub = { ...small, teachers: [...small.teachers, { id: 't-sam', name: 'Sam Example', role: 'substitute', active: true }], usualBlocks: [...small.usualBlocks, block('av', 't-sam', 'available', '08:00', '16:00')], notHere: [away('t-sam', '10:00', '12:00')] };
        expect(of(coverOptions(sub, MONDAY, 'r-tod', '09:00', '10:00'), 't-sam').available).toEqual([{ start: '08:00', end: '10:00' }, { start: '12:00', end: '16:00' }]);
    });

    test('R61 R41 they can\'t go in to a gap then, and the fact says so', () => {
        const all = of(couldGoIn(data, MONDAY, 'r-tod', '09:00', '10:00'), 't-cara');
        expect([all.can, all.gives, all.fact]).toEqual([false, [], { kind: 'notHere' }]);
        // Here for the second half only: that half is what they can give.
        const part = smallCenter({ notHere: [away('t-cara', '09:00', '09:30')] });
        const half = of(couldGoIn(part, MONDAY, 'r-tod', '09:00', '10:00'), 't-cara');
        expect([half.can, half.whole, half.gives, half.fact]).toEqual([true, false, [{ start: '09:30', end: '10:00' }], { kind: 'free' }]);
        // Too little left to go in: the fact says why.
        expect(of(couldGoIn(part, MONDAY, 'r-tod', '09:00', '09:35'), 't-cara').fact).toEqual({ kind: 'notHere' });
    });

    test('R61 R38 a stand-in can\'t take a piece then: notHere, apart from absent and from the hours they gave', () => {
        const small = smallCenter();
        const center = {
            ...small,
            teachers: [...small.teachers, { id: 't-sam', name: 'Sam Example', role: 'substitute', active: true }],
            usualBlocks: [...small.usualBlocks, block('av', 't-sam', 'available', '08:00', '16:00')],
            absences: [{ id: 'ab', teacherId: 't-dov', date: MONDAY }, { id: 'ab2', teacherId: 't-sam', date: MONDAY, start: '09:00', end: '10:00' }],
            notHere: [away('t-sam', '09:30', '12:00'), away('t-cara')]
        };
        const { options } = standInOptions(center, MONDAY, 't-dov');
        const piece = (start, end) => ({ roomId: 'r-pre', start, end });
        expect(of(options, 't-sam').takes).toEqual([piece('08:00', '09:00'), piece('12:00', '16:00')]);
        expect(of(options, 't-sam').misses).toEqual([
            { ...piece('07:00', '08:00'), why: 'notAvailable' },
            { ...piece('09:00', '10:00'), why: 'absent' },
            { ...piece('10:00', '12:00'), why: 'notHere' },
            { ...piece('16:00', '18:00'), why: 'notAvailable' }
        ]);
        // Someone who can't be here all day is still listed, taking nothing.
        expect(of(options, 't-cara').takes).toEqual([]);
        expect(of(options, 't-cara').misses).toEqual([{ ...piece('07:00', '18:00'), why: 'notHere' }]);
    });

    test('R61 R38 the absent teacher\'s own day is read without it: it still needs someone', () => {
        const out = smallCenter({ absences: [{ id: 'ab', teacherId: 't-dov', date: MONDAY }] });
        expect(standInPieces({ ...out, notHere: [away('t-dov', '09:00', '12:00')] }, MONDAY, 't-dov')).toEqual(standInPieces(out, MONDAY, 't-dov'));
    });
});

describe('R61 R47 a time-off request', () => {
    test('R61 R47 only an absence counts as someone out of the room: time they can\'t be here isn\'t noted', () => {
        // Ana and Ben share Toddlers.
        const small = smallCenter();
        const center = (more) => ({ ...small, center: { ...small.center, noteRoomOut: true }, ...more });
        const request = { teacherId: 't-ana', startDate: MONDAY, endDate: null, start: null, end: null, sick: false };
        expect(requestChecks(center({ absences: [{ id: 'ab', teacherId: 't-ben', date: MONDAY }] }), request, null)).toEqual([{ check: 'roomOut', roomIds: ['r-tod'], refuses: false }]);
        expect(requestChecks(center({ notHere: [away('t-ben')] }), request, null)).toEqual([]);
    });
});

describe('R60 R61 hours planned while they can\'t be here', () => {
    // Ana in Toddlers 7:00 to 3:00 with a break at 11:00.
    const center = (more = {}) => smallCenter({ usualBlocks: [block('a1', 't-ana', 'room', '07:00', '15:00', 'r-tod'), block('a2', 't-ana', 'break', '11:00', '11:30')], ...more });
    const usual = { teacherId: 't-ana', worked: 450, break: 30, timeOut: [], usual: 450, beyond: 0, asNeeded: 0, breakLost: false, breakLostMinutes: 0, breakLostTo: [] };

    test('R60 R61 they are in a column of their own, not worked, and a break then is no break taken', () => {
        expect(dayHours(center({ notHere: [away('t-ana', '10:00', '12:00')] }), MONDAY)).toEqual([{ ...usual, worked: 360, break: 0, plannedNotHere: 90 }]);
        // A time they aren't planned adds nothing.
        expect(dayHours(center({ notHere: [away('t-ana', '15:00', '18:00')] }), MONDAY)).toEqual([usual]);
        expect(dayHours(center({ notHere: [away('t-ana', '11:00', '11:30')] }), MONDAY)).toEqual([{ ...usual, break: 0 }]);
    });

    test('R60 R61 a cover then counts there too, and takes no break; it is never worked beyond', () => {
        const covers = [cover('c1', 't-ana', 'r-pre', '11:00', '11:30'), cover('c2', 't-ana', 'r-pre', '15:00', '16:00')];
        expect(dayHours(center({ covers, notHere: [away('t-ana', '11:00', '16:00')] }), MONDAY)).toEqual([{ ...usual, worked: 240, break: 0, plannedNotHere: 300 }]);
    });

    test('R60 R61 time that is an absence too is time out', () => {
        const absences = [{ id: 'ab', teacherId: 't-ana', date: MONDAY, start: '07:00', end: '09:00' }];
        expect(dayHours(center({ absences, notHere: [away('t-ana', '08:00', '10:00')] }), MONDAY)).toEqual([{ ...usual, worked: 270, timeOut: [{ absenceId: 'ab', minutes: 120 }], plannedNotHere: 60 }]);
    });

    test('R60 R61 someone with only that is still listed', () => {
        const covers = [{ ...cover('c1', 't-cara', 'r-tod', '09:00', '10:00'), date: TUESDAY }];
        const nothing = { ...usual, teacherId: 't-cara', worked: 0, break: 0, usual: 0 };
        expect(dayHours(center({ covers, notHere: [away('t-cara', '00:00', '24:00', TUESDAY)] }), TUESDAY)).toEqual([{ ...nothing, plannedNotHere: 60 }]);
    });
});
