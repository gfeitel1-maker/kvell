import { planDay, coverOptions, problemSubjects } from 'kvell-test/testRules';

// R64, R65: what a room needs, said in lines (docs/rules.md). Each answer here is worked out by hand from the
// rule's words. A made-up summer camp: July 6, 2026 is a Monday.
const [MON6, TUE, WED, THU, NEXT_WED] = ['2026-07-06', '2026-07-14', '2026-07-15', '2026-07-16', '2026-07-22'];

const camp = (room, more = {}) => ({
    center: { openTime: '08:00', closeTime: '16:00', openWeekdays: [1, 2, 3, 4, 5], specialDays: [] },
    ageGroups: [
        { id: 'six', name: 'Ages 6 to 8', childrenPerTeacher: 8 },
        { id: 'nine', name: 'Ages 9 to 11', childrenPerTeacher: 10 },
        { id: 'rests', name: 'Ages 4 and 5', childrenPerTeacher: 6, napChildrenPerTeacher: 12 },
        { id: 'broken', name: 'No ratio', childrenPerTeacher: 0 }
    ],
    rooms: [{ id: 'r', name: 'Red Maples', active: true, ageGroupIds: ['six'], childCount: 24, ...room }],
    teachers: [],
    usualBlocks: [],
    absences: [],
    covers: [],
    ...more
});
const day = (room, date, more) => {
    const plan = planDay(camp(room, more), date);
    return { ...plan.rooms.find((r) => r.roomId === 'r'), problems: plan.problems };
};
/** What it needs while it is open: "3" all day, or "3 to 10:00, 4 Swim to 10:45, 3". */
const said = (place) => {
    const open = place.required.filter((s) => s.end > place.hours.open && s.start < place.hours.close);
    return open
        .map((s) => `${s.need ?? '?'}${s.by === undefined ? '' : ` ${s.by}`}${s.end >= place.hours.close ? '' : ` to ${s.end}`}`)
        .join(', ');
};
const needs = (room, date, more) => said(day(room, date, more));

const TWO = { name: 'Always two', atLeast: 2 };
const SWIM = { name: 'Swim', weekdays: [2, 4], start: '10:00', end: '10:45', childrenPerPerson: 6 };
const SMALL = { name: 'Small week', from: MON6, until: '2026-07-10', children: 9 };
const TRIP = { name: 'Trip to the lake', from: WED, until: WED, childrenPerPerson: 5, atLeast: 3 };

describe('R64 what camp says, and what Kvell says it needs', () => {
    test('R64 a group by its age group\'s ratio, never fewer than two', () => {
        // 24 at 1 to 8 is 3. Five campers would be 1, but never fewer than 2.
        expect(needs({ needs: [TWO] }, WED)).toBe('3');
        expect(needs({ needs: [TWO], childCount: 5 }, WED)).toBe('2');
    });

    test('R64 a stricter ratio at swim, on its days and at its times', () => {
        // 24 at 1 to 6 is 4.
        expect(needs({ needs: [TWO, SWIM] }, TUE)).toBe('3 to 10:00, 4 Swim to 10:45, 3');
        expect(needs({ needs: [TWO, SWIM] }, THU)).toBe('3 to 10:00, 4 Swim to 10:45, 3');
        expect(needs({ needs: [TWO, SWIM] }, WED)).toBe('3');
    });

    test('R64 fewer campers one week', () => {
        // 9 at 1 to 8 is 2; at swim that week, 9 at 1 to 6 is 2 as well, so it is still the small week that makes it 2.
        expect(needs({ needs: [TWO, SWIM, SMALL] }, MON6)).toBe('2 Small week');
        expect(needs({ needs: [TWO, SWIM, SMALL] }, '2026-07-07')).toBe('2 Small week');
        expect(needs({ needs: [TWO, SWIM, SMALL] }, '2026-07-13')).toBe('3');
    });

    test('R64 a trip on one date, at its own ratio and its own least', () => {
        // 24 at 1 to 5 is 5. Nine campers would be 2, but at least 3 go.
        expect(needs({ needs: [TWO, SWIM, SMALL, TRIP] }, WED)).toBe('5 Trip to the lake');
        expect(needs({ needs: [TRIP], childCount: 9 }, WED)).toBe('3 Trip to the lake');
        expect(needs({ needs: [TWO, SWIM, SMALL, TRIP] }, NEXT_WED)).toBe('3');
    });

    test('R64 a group with a ratio of its own, whatever the age', () => {
        // 30 at 1 to 10 is 3, where its age group's 1 to 8 would be 4. It is always so, so no line is named.
        const own = [{ name: 'Blue Birches', childrenPerPerson: 10 }];
        expect(needs({ needs: own, childCount: 30 }, WED)).toBe('3');
        const alone = day({ needs: own, childCount: 30, ageGroupIds: [] }, WED);
        expect([said(alone), alone.needUnknown, alone.problems]).toEqual(['3', null, []]);
    });

    test('R64 a gate, two people at two times of day', () => {
        const gate = { ageGroupIds: [], childCount: null, needs: [{ name: 'Arrival', start: '08:00', end: '09:15', atLeast: 2 }, { name: 'Going home', start: '15:00', atLeast: 2 }] };
        const place = day(gate, WED);
        expect(said(place)).toBe('2 Arrival to 09:15, 0 to 15:00, 2 Going home');
        expect([place.children, place.needUnknown, place.problems]).toEqual([0, null, []]);
        // A child count of 0 says the same as none.
        expect(needs({ ...gate, childCount: 0 }, WED)).toBe('2 Arrival to 09:15, 0 to 15:00, 2 Going home');
    });

    test('R64 the pool, three people on two days', () => {
        const pool = { ageGroupIds: [], childCount: null, needs: [{ name: 'Pool', weekdays: [2, 4], start: '10:00', end: '12:00', atLeast: 3 }] };
        expect(needs(pool, TUE)).toBe('0 to 10:00, 3 Pool to 12:00, 0');
        const off = day(pool, WED);
        expect([said(off), off.needUnknown, off.problems]).toEqual(['0', null, []]);
    });

    test('R64 late care, fewer children after 5:00', () => {
        const care = { ageGroupIds: ['nine'], childCount: 30, openTime: '15:00', closeTime: '18:00', needs: [{ name: 'After 5:00', start: '17:00', children: 12 }] };
        const place = day(care, WED);
        expect(said(place)).toBe('3 to 17:00, 2 After 5:00');
        // One figure for the day: the most there at any time.
        expect(place.children).toBe(30);
    });
});

describe('R64 how lines add up', () => {
    const count = (name, children, when = {}) => ({ name, children, ...when });
    // At 1 child for each person the need is the children themselves.
    const each = (lines, date, room = {}) => needs({ needs: [{ childrenPerPerson: 1 }, ...lines], childCount: 24, ...room }, date);

    test('R64 the children: the line for the fewest dates, then the shortest hours, then the larger', () => {
        const always = count('Always', 20);
        const wednesdays = count('Wednesdays', 18, { weekdays: [3] });
        const week = count('That week', 15, { from: '2026-07-13', until: '2026-07-17' });
        const date = count('That day', 11, { from: WED, until: WED });
        for (const lines of [[always, wednesdays, week, date], [date, week, wednesdays, always]]) {
            expect(each(lines, WED)).toBe('11 That day');
            expect(each(lines, THU)).toBe('15 That week');
            expect(each(lines, NEXT_WED)).toBe('18 Wednesdays');
            expect(each(lines, '2026-07-23')).toBe('20');
        }
        // Four Tuesdays in July are fewer dates than one week of five days.
        const tuesdays = count('Tuesdays in July', 9, { weekdays: [2], from: '2026-07-01', until: '2026-07-31' });
        expect(each([week, tuesdays], TUE)).toBe('9 Tuesdays in July');
        // The same dates: the shorter hours; the same hours: the larger.
        const hour = count('One hour', 7, { weekdays: [3], start: '10:00', end: '11:00' });
        expect(each([wednesdays, hour], WED)).toBe('18 Wednesdays to 10:00, 7 One hour to 11:00, 18 Wednesdays');
        expect(each([wednesdays, count('More', 19, { weekdays: [3] })], WED)).toBe('19 More');
        // Hours typed past the place's own are no longer than all day.
        expect(each([wednesdays, count('All day', 19, { weekdays: [3], start: '08:00', end: '16:00' })], WED)).toBe('19 All day');
    });

    test('R64 a line\'s ratio replaces the usual one for its time, stricter or looser; the strictest where they overlap', () => {
        const from10 = (childrenPerPerson, name) => ({ name, start: '10:00', end: '12:00', childrenPerPerson });
        // 24 at 1 to 12 is 2; at 1 to 4 is 6.
        expect(needs({ needs: [from10(12, 'Movie')] }, WED)).toBe('3 to 10:00, 2 Movie to 12:00, 3');
        expect(needs({ needs: [from10(12, 'Movie'), from10(4, 'Climbing')] }, WED)).toBe('3 to 10:00, 6 Climbing to 12:00, 3');
        // In place of the group's own usual ratio too (1 to 6 is 4).
        expect(needs({ needs: [{ childrenPerPerson: 6 }, from10(12, 'Movie')] }, WED)).toBe('4 to 10:00, 2 Movie to 12:00, 4');
        // A ratio said with a number of people isn't the usual ratio only: it is one more ratio in force, so the strictest wins.
        expect(needs({ needs: [{ childrenPerPerson: 6, atLeast: 1 }, from10(12, 'Movie')] }, WED)).toBe('4');
        // The strictest age group's still wins where no line says otherwise (R9).
        expect(needs({ needs: [from10(12, 'Movie')], ageGroupIds: ['nine', 'six'] }, WED)).toBe('3 to 10:00, 2 Movie to 12:00, 3');
    });

    test('R64 R9 nap\'s ratio is one more ratio in force for its time', () => {
        const rests = { ageGroupIds: ['rests'], napStart: '12:00', napEnd: '14:00' };
        // 24 at 1 to 6 is 4, at nap 1 to 12 is 2.
        expect(needs(rests, WED)).toBe('4 to 12:00, 2 to 14:00, 4');
        const atNap = (childrenPerPerson) => ({ ...rests, needs: [{ name: 'Storm', start: '12:00', end: '13:00', childrenPerPerson }] });
        expect(needs(atNap(8), WED)).toBe('4 to 12:00, 3 Storm to 13:00, 2 to 14:00, 4');
        expect(needs(atNap(24), WED)).toBe('4 to 12:00, 2 to 14:00, 4');
        // The group's own usual ratio gives way to nap's, as an age group's does; one with no nap ratio keeps the usual.
        expect(needs({ ...rests, needs: [{ childrenPerPerson: 3 }] }, WED)).toBe('8 to 12:00, 2 to 14:00, 8');
        expect(needs({ ...rests, ageGroupIds: ['rests', 'six'], needs: [{ childrenPerPerson: 3 }] }, WED)).toBe('8');
    });

    test('R64 the least is the largest in force, and the ratio when that is more', () => {
        const least = (atLeast, name, when = {}) => ({ name, atLeast, ...when });
        expect(needs({ needs: [least(4, 'Four'), least(5, 'Five', { start: '12:00' }), least(1, 'One')] }, WED)).toBe('4 to 12:00, 5 Five');
        expect(needs({ needs: [least(2, 'Two', { start: '12:00' })] }, WED)).toBe('3');
    });

    test('R64 a group with no children needs nobody, whatever a line says is the least', () => {
        const away = { name: 'Not running', from: MON6, until: '2026-07-10', children: 0 };
        expect(needs({ needs: [TWO, away] }, MON6)).toBe('0 Not running');
        expect(needs({ needs: [TWO, away] }, WED)).toBe('3');
        expect(needs({ needs: [TWO], childCount: null }, WED)).toBe('0');
        // A place whose children are only in its lines needs nobody the rest of the day.
        const clinic = { name: 'Clinic', start: '10:00', end: '11:00', children: 12, childrenPerPerson: 6 };
        const place = day({ needs: [clinic], ageGroupIds: [], childCount: null }, WED);
        expect([said(place), place.children, place.problems]).toEqual(['0 to 10:00, 2 Clinic to 11:00, 0', 12, []]);
        // Nor on a day its children don't come: it is no gate, so its least is for them alone.
        expect(needs({ needs: [TWO, { ...clinic, weekdays: [2] }], ageGroupIds: [], childCount: null }, WED)).toBe('0');
    });

    test('R64 R12 a number of people never hides a missing ratio or a count that can\'t be judged', () => {
        const none = day({ needs: [TWO], ageGroupIds: [] }, WED);
        expect([said(none), none.needUnknown, none.problems.map((p) => p.kind)]).toEqual(['?', 'noAgeGroup', ['noAgeGroup']]);
        // A ratio for a time says what is needed then, and no more.
        const swim = day({ needs: [SWIM], ageGroupIds: [] }, TUE);
        expect([said(swim), swim.needUnknown]).toEqual(['? to 10:00, 4 Swim to 10:45, ?', 'noAgeGroup']);
        const broken = day({ needs: [TWO], ageGroupIds: ['broken'], childCount: 0 }, WED);
        expect([said(broken), broken.needUnknown]).toEqual(['?', 'invalidRatio']);
        const gone = day({ needs: [TWO], ageGroupIds: ['gone'] }, WED);
        expect([said(gone), gone.needUnknown]).toEqual(['?', 'missingAgeGroup']);
        const count_ = day({ needs: [TWO, { name: 'Morning', end: '12:00', children: 9 }], childCount: 'many' }, WED);
        expect([said(count_), count_.needUnknown, count_.children]).toEqual(['2 Morning to 12:00, ?', 'badCount', null]);
    });

    test('R64 a line is named only where its days, dates or hours change the need, the first in the list where several do', () => {
        const three = (name) => ({ name, start: '10:00', end: '12:00', atLeast: 5 });
        expect(needs({ needs: [three('First'), three('Second')] }, WED)).toBe('3 to 10:00, 5 First to 12:00, 3');
        expect(needs({ needs: [three('Second'), three('First')] }, WED)).toBe('3 to 10:00, 5 Second to 12:00, 3');
        // One that loses to another is never named: the trip's 11 children, not the week's 40.
        const week = { name: 'Big week', from: '2026-07-13', until: '2026-07-17', children: 40 };
        expect(needs({ needs: [week, { name: 'Trip', from: WED, until: WED, children: 11 }] }, WED)).toBe('2 Trip');
        // Two that only together change it (13 at 1 to 6 is 3; 13 at 1 to 8, or 9 at 1 to 6, is still 2).
        const together = [{ name: 'Swim', weekdays: [3], childrenPerPerson: 6 }, { name: 'Visitors', weekdays: [3], children: 13 }];
        expect(needs({ needs: together, childCount: 9 }, WED)).toBe('3 Swim');
        // The same need, one stretch by one line and one by another, stays two stretches.
        expect(needs({ needs: [{ ...three('A'), end: '11:00' }, { ...three('B'), start: '11:00' }] }, WED)).toBe('3 to 10:00, 5 A to 11:00, 5 B to 12:00, 3');
        // A name left out is said as none.
        expect(needs({ needs: [{ start: '12:00', atLeast: 4 }] }, WED)).toBe('3 to 12:00, 4 ');
    });

    test('R64 the line\'s number is judged like any other: under, and a cover it needs', () => {
        const teachers = ['ana', 'ben', 'cal', 'dee'].map((id) => ({ id, name: `${id} Example`, role: 'assistant', active: true }));
        const usualBlocks = ['ana', 'ben', 'cal'].map((id) => ({ id: `b-${id}`, teacherId: id, kind: 'room', roomId: 'r', weekday: 2, start: '08:00', end: '16:00' }));
        const place = day({ needs: [SWIM] }, TUE, { teachers, usualBlocks });
        expect(place.under).toEqual([{ short: 1, start: '10:00', end: '10:45' }]);
        const covers = [{ id: 'c', teacherId: 'dee', roomId: 'r', date: TUE, start: '10:00', end: '11:00' }];
        const covered = day({ needs: [SWIM] }, TUE, { teachers, usualBlocks, covers });
        expect(covered.under).toEqual([]);
        expect(covered.problems).toEqual([{ rule: 'R13', kind: 'coverNotNeeded', coverId: 'c', start: '10:45', end: '11:00' }]);
        // Taking someone out of it at swim leaves it one short.
        const other = { id: 'gate', name: 'Gate', active: true, childCount: null, ageGroupIds: [], needs: [{ atLeast: 1 }] };
        const data = camp({ needs: [SWIM] }, { teachers, usualBlocks, covers });
        data.rooms.push(other);
        const ana = coverOptions(data, TUE, 'gate', '10:00', '10:45').find((o) => o.teacherId === 'ana');
        expect(ana.effects).toEqual([expect.objectContaining({ kind: 'under', roomId: 'r', short: 1 })]);
    });
});

describe('R64 without lines, or with none for the day, nothing changes', () => {
    const rooms = [{}, { childCount: null }, { ageGroupIds: ['rests', 'nine'], napStart: '12:00', napEnd: '14:00' }, { ageGroupIds: ['broken'] }, { ageGroupIds: ['gone', 'six'] }, { childCount: 2.5 }];

    test('R64 no lines, an empty list and nothing typed all answer as a room with none', () => {
        for (const room of [...rooms, { ageGroupIds: [] }, { ageGroupIds: [], childCount: 0 }]) {
            for (const none of [[], null, undefined, '', '  ']) expect(planDay(camp({ ...room, needs: none }), TUE)).toEqual(planDay(camp(room), TUE));
        }
        const empty = day({ ageGroupIds: [], childCount: null }, WED);
        expect([said(empty), empty.needUnknown]).toEqual(['?', 'noAgeGroup']);
    });

    test('R64 a room with an age group whose lines are all for other days answers as today', () => {
        for (const room of rooms) expect(planDay(camp({ ...room, needs: [SWIM, SMALL, TRIP, { ...SWIM, childrenPerPerson: 0 }] }), '2026-07-20')).toEqual(planDay(camp(room), '2026-07-20'));
    });

    test('R64 a special program has no lines', () => {
        const programs = [{ id: 'p', name: 'Music', active: true, start: '10:00', end: '11:00', staffNeeded: 1 }];
        const programDays = [{ id: 'pd', programId: 'p', date: WED }];
        const plan = (p) => planDay(camp({}, { programs: [p], programDays }), WED);
        expect(plan({ ...programs[0], needs: [{ atLeast: 4 }] })).toEqual(plan(programs[0]));
    });
});

describe('R65 a line that can\'t be used', () => {
    const bad = (line, name = 'Broken') => ({ rule: 'R65', kind: 'badNeedLine', recordKind: 'room', recordId: 'r', line, name });

    test.each([
        ['asks for nothing', {}],
        ['a number of people that isn\'t whole', { atLeast: 1.5 }],
        ['a number of children below zero', { children: -1 }],
        ['a ratio below one', { childrenPerPerson: 0 }],
        ['a ratio that is text', { childrenPerPerson: 'six' }],
        ['one part unusable beside one that is fine', { atLeast: 2, childrenPerPerson: 0.5 }],
        ['a time that isn\'t one', { atLeast: 2, start: 'noon' }],
        ['a time off the 5-minute marks', { atLeast: 2, start: '10:03', end: '11:00' }],
        ['an end before its start', { atLeast: 2, start: '11:00', end: '10:00' }],
        ['a start at the day\'s very end', { atLeast: 2, start: '24:00' }]
    ])('R65 %s: "?" on its days, and named', (_, line) => {
        const room = { needs: [TWO, { name: 'Broken', weekdays: [2], ...line }] };
        const on = day(room, TUE);
        expect([said(on), on.needUnknown, on.problems]).toEqual(['?', 'badNeedLine', [bad(2)]]);
        const off = day(room, WED);
        expect([said(off), off.needUnknown, off.problems]).toEqual(['3', null, []]);
    });

    test.each([
        ['a weekday that isn\'t one', { weekdays: [2, 8] }],
        ['weekdays that aren\'t a list', { weekdays: 'Tuesday' }],
        ['a first date that isn\'t one', { from: '2026-02-30' }],
        ['a last date that isn\'t one', { until: 'August' }],
        ['a last date before its first', { from: WED, until: TUE }]
    ])('R65 %s: its days can\'t be read, so "?" on every day', (_, when) => {
        for (const date of [MON6, TUE, NEXT_WED]) {
            const place = day({ needs: [{ name: 'Broken', atLeast: 2, ...when }] }, date);
            expect([said(place), place.needUnknown, place.problems]).toEqual(['?', 'badNeedLine', [bad(1)]]);
        }
    });

    test('R65 a line that isn\'t a line, or lines that aren\'t a list, are "?" on every day', () => {
        const line = day({ needs: [null, 'two'] }, WED);
        expect([said(line), line.problems]).toEqual(['?', [bad(1, ''), bad(2, '')]]);
        for (const needs_ of ['at least 2', { atLeast: 2 }, 2, true]) {
            const all = day({ needs: needs_ }, WED);
            expect([said(all), all.needUnknown]).toEqual(['?', 'badNeedLine']);
            expect(all.problems).toEqual([{ rule: 'R65', kind: 'badNeedLine', recordKind: 'room', recordId: 'r' }]);
            expect(problemSubjects(all.problems[0], camp({}))).toEqual({ teacherIds: [], roomIds: ['r'] });
        }
        // On a day the room is closed nobody is needed, and nothing is said.
        const closed = planDay(camp({ needs: 'at least 2' }), '2026-07-18');
        expect([closed.closed, closed.problems]).toEqual([true, []]);
    });

    test('R65 a gate stays a gate on the days a broken line isn\'t for', () => {
        const gate = (line) => ({ ageGroupIds: [], childCount: null, needs: [TWO, { name: 'Broken', weekdays: [2], ...line }] });
        const broken = [
            { children: 'abc' },
            { atLeast: 3, childrenPerPerson: 0 },
            { children: 12, childrenPerPerson: 0 },
            { children: 12, childrenPerPerson: 6, start: 'noon' },
            { atLeast: 1.5 }
        ];
        for (const line of broken) {
            const on = day(gate(line), TUE);
            expect([said(on), on.needUnknown, on.problems]).toEqual(['?', 'badNeedLine', [bad(2)]]);
            const off = day(gate(line), WED);
            expect([said(off), off.needUnknown, off.problems]).toEqual(['2', null, []]);
        }
        // With no other line it needs nobody on those days, as the pool does.
        expect(needs({ ...gate({ children: 'abc' }), needs: [{ name: 'Broken', weekdays: [2], children: 'abc' }] }, WED)).toBe('0');
        // Once it can be read, the place has children on Tuesdays, so it is no gate (R64).
        expect(needs(gate({ children: 12, childrenPerPerson: 6 }), WED)).toBe('0');
    });

    test('R65 on a day with a broken line no other line is named, and the line is the reason, before a bad count', () => {
        const broken = { name: 'Broken', atLeast: 1.5 };
        const swim = day({ needs: [SWIM, broken] }, TUE);
        expect([said(swim), swim.needUnknown]).toEqual(['?', 'badNeedLine']);
        const count = day({ needs: [broken], childCount: 'many' }, TUE);
        expect([said(count), count.needUnknown, count.children]).toEqual(['?', 'badNeedLine', null]);
        expect(count.problems.map((p) => p.kind).sort()).toEqual(['badCount', 'badNeedLine']);
    });

    test('R65 numbers and weekdays sent as text are read, as elsewhere', () => {
        expect(needs({ needs: [{ name: 'Lunch', weekdays: ['3'], start: '12:00', atLeast: '4' }] }, WED)).toBe('3 to 12:00, 4 Lunch');
    });
});

describe('R11 R64 a line outside the place\'s hours', () => {
    const gate = (start, end) => ({ ageGroupIds: [], childCount: null, openTime: '09:00', closeTime: '15:00', needs: [{ name: 'Arrival', start, end, atLeast: 2 }] });
    const outside = [{ rule: 'R11', kind: 'outsideOpeningHours', recordKind: 'room', recordId: 'r', line: 1, name: 'Arrival' }];

    test.each([
        ['08:00', '09:15', '2 Arrival to 09:15, 0'],
        ['08:00', '09:00', '0'],
        ['14:00', '15:30', '0 to 14:00, 2 Arrival'],
        ['15:00', null, '0'],
        [null, '08:30', '0']
    ])('R11 R64 %s to %s counts only while it is open, and is flagged', (start, end, want) => {
        const place = day(gate(start, end), WED);
        expect([said(place), place.problems]).toEqual([want, outside]);
    });

    test('R11 R64 one inside its usual hours isn\'t flagged when a special day closes early', () => {
        const data = camp({ needs: [{ name: 'Going home', start: '15:00', end: '16:00', atLeast: 4 }] });
        data.center.specialDays = [{ id: 's', date: WED, closeTime: '15:30' }];
        const plan = planDay(data, WED);
        expect([said(plan.rooms[0]), plan.problems]).toEqual(['3 to 15:00, 4 Going home', []]);
    });
});
