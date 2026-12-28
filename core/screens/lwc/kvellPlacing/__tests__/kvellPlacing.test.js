import {
    NOT_PLACED, boardOf, cardDays, cardLine, daysWords, countDay, roomCounts, weekCounts, shortWords, moveCounts, moveLine, countWords, dotsOf,
    planPlacing, keptChanges, firstDayOf, holdsDay, found, roleWord, wouldBe
} from 'c/kvellPlacing';
import { describeChange } from 'c/kvellChangeWords';
import { touchedBy } from 'c/kvellMessages';
import { plain } from 'c/kvellSearch';
import { smallCenter, MONDAY } from 'kvell-test/testCenters';

const WEEK = [1, 2, 3, 4, 5];
const block = (id, teacherId, roomId, weekday, start = '07:00', end = '18:00', more = {}) => ({ id, teacherId, kind: roomId ? 'room' : 'onShift', roomId, weekday, start, end, ...more });

/** smallCenter with whole weeks: Ana and Ben in Toddlers, Dov in Pre-K, Cara on shift, Eli with no hours, Kim split across two rooms. */
function center(overrides = {}) {
    const data = smallCenter();
    const blocks = [];
    for (const d of WEEK) {
        blocks.push(block(`ana-${d}`, 't-ana', 'r-tod', d), block(`ben-${d}`, 't-ben', 'r-tod', d), block(`dov-${d}`, 't-dov', 'r-pre', d), block(`cara-${d}`, 't-cara', null, d));
        blocks.push(block(`ana-br-${d}`, 't-ana', null, d, '12:00', '12:30', { kind: 'break' }));
    }
    blocks.push(block('kim-am', 't-kim', 'r-tod', 1, '07:00', '12:00'), block('kim-pm', 't-kim', 'r-pre', 1, '13:00', '18:00'), block('kim-am2', 't-kim', 'r-tod', 3, '07:00', '12:00'));
    return {
        ...data,
        teachers: [...data.teachers, { id: 't-eli', name: 'Eli Spare', role: 'substitute', active: true }, { id: 't-kim', name: 'Kim Twice', role: 'assistant', active: true },
            { id: 't-old', name: 'Old Gone', role: 'lead', active: false }],
        usualBlocks: [...blocks, block('old-1', 't-old', 'r-pre', 1)],
        ...overrides
    };
}

const cardOf = (board, teacherId, roomId = undefined) => [...board.cards.values()].find((c) => c.teacherId === teacherId && (roomId === undefined || c.roomId === roomId));

describe('ROOMS-700 ROOMS-701 the board: a column per room by age group, a card per piece, and Not placed', () => {
    test('columns by age group youngest first, each with its usual teachers as cards', () => {
        const board = boardOf(center(), MONDAY);
        expect(board.groups.map((g) => [g.name, g.rooms.map((r) => [r.name, r.cards.map((c) => c.name)])])).toEqual([
            ['Toddlers', [['Toddlers', ['Ana Example', 'Ben Sample', 'Kim Twice']]]],
            ['Pre-K', [['Pre-K', ['Dov Test', 'Kim Twice']]]]
        ]);
    });

    test('Not placed holds each piece on shift in no room and each teacher with no hours at all, never an inactive one', () => {
        const board = boardOf(center(), MONDAY);
        expect(board.notPlaced.map((c) => [c.name, c.kind, c.weekdays])).toEqual([['Cara Float', 'onShift', WEEK], ['Eli Spare', 'none', []]]);
        expect([...board.cards.values()].some((c) => c.teacherId === 't-old')).toBe(false);
        expect(NOT_PLACED).toBe('');
    });

    test('a teacher in two rooms or on a split shift has one card per piece, with its days and, having more than one, its hours', () => {
        const board = boardOf(center(), MONDAY);
        const kim = [...board.cards.values()].filter((c) => c.teacherId === 't-kim');
        expect(kim.map((c) => [c.roomId, c.weekdays, c.start, c.end, c.blockIds])).toEqual([
            ['r-tod', [1, 3], '07:00', '12:00', ['kim-am', 'kim-am2']],
            ['r-pre', [1], '13:00', '18:00', ['kim-pm']]
        ]);
        expect(cardLine(kim[0], MONDAY)).toBe('Assistant · 7:00 AM to 12:00 PM');
        // One piece: no hours.
        expect(cardLine(cardOf(board, 't-ana'), MONDAY)).toBe('Lead');
        expect(cardDays(kim[0], center()).marks.map((m) => `${m.letter}${m.on ? '+' : ''}`).join(' ')).toBe('M+ T W+ T F');
        expect(cardDays(kim[0], center()).words).toBe('Mondays and Wednesdays');
    });

    test('a piece starting or ending ahead is its own card, saying so; blocks on chosen dates, ended or unreadable stay off the board', () => {
        const data = center({
            usualBlocks: [
                block('a1', 't-ana', 'r-tod', 1, '07:00', '18:00', { effectiveUntil: '2027-01-01' }),
                block('a2', 't-ana', 'r-pre', 1, '07:00', '18:00', { effectiveFrom: '2027-01-04' }),
                block('a3', 't-ana', 'r-tod', null, '07:00', '18:00', { repeats: 'dates', dates: ['2026-12-09'] }),
                block('a4', 't-ana', 'r-tod', 2, '07:00', '18:00', { effectiveUntil: '2026-12-01' }),
                block('a5', 't-ana', 'r-tod', 3, '9am', '18:00')
            ]
        });
        const board = boardOf(data, MONDAY);
        const ana = [...board.cards.values()].filter((c) => c.teacherId === 't-ana');
        expect(ana.map((c) => [c.roomId, c.blockIds, cardLine(c, MONDAY)])).toEqual([
            ['r-tod', ['a1'], 'Lead · 7:00 AM to 6:00 PM · until Fri, Jan 1, 2027'],
            ['r-pre', ['a2'], 'Lead · 7:00 AM to 6:00 PM · from Mon, Jan 4, 2027']
        ]);
    });

    test('ROOMS-701 DATA-68 a card of someone whose first day is still to come says the day; once they start, or on another\'s card, nothing', () => {
        const starting = (firstDay, more = {}) => {
            const data = center(more);
            return { ...data, teachers: data.teachers.map((t) => (['t-ben', 't-eli'].includes(t.id) ? { ...t, firstDay } : t)) };
        };
        const lineOf = (data, id) => cardLine(cardOf(boardOf(data, MONDAY), id), MONDAY);
        expect([lineOf(starting('2027-01-04'), 't-ben'), lineOf(starting('2027-01-04'), 't-eli'), lineOf(starting('2027-01-04'), 't-ana')])
            .toEqual(['Assistant · starts Mon, Jan 4, 2027', 'Substitute · starts Mon, Jan 4, 2027', 'Lead']);
        expect(lineOf(starting(MONDAY), 't-ben')).toBe('Assistant');
        // A piece starting by then says only the day they start; one starting after it says both.
        const from = (effectiveFrom) => ({ usualBlocks: [block('b', 't-ben', 'r-tod', 1, '07:00', '18:00', { effectiveFrom })] });
        expect(lineOf(starting('2027-01-04', from('2027-01-04')), 't-ben')).toBe('Assistant · starts Mon, Jan 4, 2027');
        expect(lineOf(starting('2027-01-04', from('2027-01-11')), 't-ben')).toBe('Assistant · starts Mon, Jan 4, 2027 · from Mon, Jan 11, 2027');
    });

    test('a room no longer there is no room: its piece is Not placed; an inactive room is drawn only while someone works in it', () => {
        const data = center();
        data.rooms = [...data.rooms, { id: 'r-shut', name: 'Shut', displayOrder: 3, active: false, ageGroupIds: ['pre'] }, { id: 'r-shut2', name: 'Shut too', displayOrder: 4, active: false, ageGroupIds: ['pre'] }];
        data.usualBlocks = [...data.usualBlocks, block('gone', 't-eli', 'r-missing', 2), block('shut', 't-dov', 'r-shut', 6, '08:00', '09:00')];
        const board = boardOf(data, MONDAY);
        expect(cardOf(board, 't-eli').kind).toBe('onShift');
        const pre = board.groups.find((g) => g.name === 'Pre-K').rooms;
        expect(pre.map((r) => [r.name, r.inactive])).toEqual([['Pre-K', false], ['Shut', true]]);
        expect(boardOf(null, MONDAY)).toEqual({ groups: [], notPlaced: [], cards: new Map() });
    });

    test('roles and days in words', () => {
        expect(roleWord('float', { float: 'floater' })).toBe('Floater');
        expect(roleWord('', undefined)).toBe('No role');
        expect(roleWord('Cook', undefined)).toBe('Cook');
        expect(daysWords([1, 2, 3, 4, 5])).toBe('Mondays to Fridays');
        expect(daysWords([3, 1])).toBe('Mondays and Wednesdays');
        expect(daysWords([1, 2, 4])).toBe('Mondays, Tuesdays and Thursdays');
        expect(daysWords([5])).toBe('Fridays');
        expect(daysWords([])).toBe('No days yet');
    });
});

describe('ROOMS-703 the counts come from the rules, on a usual day', () => {
    test('each room: how many usually there, how many it needs, and whether it is short at any time', () => {
        const data = center();
        const date = countDay(data, MONDAY, 1);
        expect(date).toBe(MONDAY);
        const counts = roomCounts(data, date);
        // Toddlers: 8 children at 1 to 4 needs 2; Ana, Ben and Kim usually there, short over Ana's break
        // (Kim gone by then). Pre-K: 10 at 1 to 10 needs 1.
        expect(counts.get('r-tod')).toEqual({ have: 3, need: 2, short: true });
        expect(counts.get('r-pre')).toEqual({ have: 2, need: 1, short: false });
        expect(countWords(counts.get('r-tod'))).toBe('3 of 2');
        expect(dotsOf(counts.get('r-pre'), 'k').map((d) => d.className)).toEqual(['kv-dot kv-dot_there']);
        expect(dotsOf({ have: 0, need: null, short: false }, 'k')).toEqual([]);
        expect(countWords({ have: 1, need: null, short: false })).toBe('1 of ?');
        expect(countWords(null)).toBe('');
    });

    test('an absence, a cover or a one-day change of the day never moves the usual count', () => {
        const data = center({ absences: [{ id: 'ab', teacherId: 't-ana', date: MONDAY }], covers: [{ id: 'c1', teacherId: 't-cara', roomId: 'r-tod', date: MONDAY, start: '07:00', end: '18:00' }] });
        expect(roomCounts(data, MONDAY).get('r-tod')).toEqual({ have: 3, need: 2, short: true });
    });

    test('the counted day skips a day a special day closes, and a weekday it never opens finds none', () => {
        const data = center();
        data.center = { ...data.center, specialDays: [{ id: 'sd', date: MONDAY, closed: true, label: 'Closed' }] };
        expect(countDay(data, MONDAY, 1)).toBe('2026-12-14');
        expect(countDay(data, MONDAY, 6)).toBe(null);
        expect(moveCounts(data, MONDAY, cardOf(boardOf(data, MONDAY), 't-ben'), 'r-pre', 6)).toEqual({ date: '2026-12-14', weekday: 1, rooms: expect.any(Array) });
    });

    test('before letting go: both rooms as they would be, in one line, on the card\'s day', () => {
        const data = center();
        const board = boardOf(data, MONDAY);
        const ben = cardOf(board, 't-ben');
        const counts = moveCounts(data, MONDAY, ben, 'r-pre', 1);
        expect(counts.rooms).toEqual([
            { id: 'r-tod', now: { have: 3, need: 2, short: true }, then: { have: 2, need: 2, short: true } },
            { id: 'r-pre', now: { have: 2, need: 1, short: false }, then: { have: 3, need: 1, short: false } }
        ]);
        expect(moveLine(data, counts)).toBe('On Mondays: Toddlers would be 2 of 2, short at times · Pre-K would be 3 of 1');
        // Kim's Toddlers piece covers Monday and Wednesday: shown on Wednesday when Wednesday is the day shown, else its first.
        const kim = cardOf(board, 't-kim', 'r-tod');
        expect(moveCounts(data, MONDAY, kim, 'r-pre', 3).weekday).toBe(3);
        expect(moveCounts(data, MONDAY, kim, 'r-pre', 2).weekday).toBe(1);
        // Out of a room a short room says so.
        const both = moveCounts(data, MONDAY, cardOf(board, 't-ana'), null, 1);
        const lessBen = moveCounts({ ...data, usualBlocks: data.usualBlocks.filter((b) => !b.id.startsWith('kim') && b.teacherId !== 't-ben') }, MONDAY, cardOf(board, 't-ana'), null, 1);
        expect(both.rooms.map((r) => r.id)).toEqual(['r-tod']);
        expect(moveLine(data, lessBen)).toBe('On Mondays: Toddlers would be 0 of 2, short at times');
        expect(moveLine(data, { date: null, weekday: 1, rooms: [] })).toBe('');
    });

    test('a card with no days is counted with the center\'s hours', () => {
        const data = center();
        const eli = cardOf(boardOf(data, MONDAY), 't-eli');
        const then = wouldBe(data, eli, 'r-pre', [1]);
        expect(then.usualBlocks.at(-1)).toEqual({ id: 'would-t-eli-1', teacherId: 't-eli', kind: 'room', roomId: 'r-pre', weekday: 1, start: '07:00', end: '18:00' });
        expect(moveCounts(data, MONDAY, eli, 'r-pre', 1).rooms).toEqual([{ id: 'r-pre', now: { have: 2, need: 1, short: false }, then: { have: 3, need: 1, short: false } }]);
        // On every day, the center's hours on every day it opens.
        expect(wouldBe(data, eli, 'r-pre', WEEK).usualBlocks.filter((b) => b.teacherId === 't-eli').map((b) => b.weekday)).toEqual(WEEK);
    });
});

describe('ROOMS-715 ROOMS-716 the week\'s counts, on every day', () => {
    test('each room on the day it is furthest from its need, and the days it is short', () => {
        const data = center();
        const week = weekCounts(data, MONDAY, WEEK);
        // Toddlers: 3 on Mondays (Kim), 2 on Tuesdays; short every day over Ana's break. Pre-K: 2 on Mondays (Kim), 1 the other days.
        expect(week.get('r-tod')).toEqual({ have: 2, need: 2, short: true, shortDays: WEEK, days: 5 });
        expect(week.get('r-pre')).toEqual({ have: 1, need: 1, short: false, shortDays: [], days: 5 });
        expect(shortWords(week.get('r-tod'))).toBe(', short every day');
        expect(shortWords(week.get('r-pre'))).toBe('');
        expect(shortWords({ have: 1, need: 2, short: true, shortDays: [2, 4], days: 5 })).toBe(', short on Tue, Thu');
        expect(shortWords({ have: 1, need: 2, short: true, shortDays: [1], days: 1 })).toBe(', short on Mon');
        expect(shortWords({ have: 1, need: 2, short: true })).toBe(', short at times');
        expect(shortWords(null)).toBe('');
        // A day closed by a special day is read on the next week's; a weekday never open is not counted.
        expect(weekCounts(data, MONDAY, [1, 6]).get('r-tod')?.days).toBe(1);
        expect(weekCounts(data, MONDAY, []).size).toBe(0);
    });

    test('a need unknown on any day is unknown for the week, the count the fewest there', () => {
        const data = center();
        data.ageGroups = data.ageGroups.map((g) => ({ ...g, ratio: null, roomRatio: null, childrenPerTeacher: null }));
        const week = weekCounts(data, MONDAY, WEEK);
        expect(countWords(week.get('r-tod') ?? null)).toBe('2 of ?');
    });

    test('a move across the week, only the days that move moving', () => {
        const data = center();
        const ben = cardOf(boardOf(data, MONDAY), 't-ben');
        const every = moveCounts(data, MONDAY, ben, 'r-pre', null);
        expect(every.weekday).toBe(null);
        expect(moveLine(data, every)).toBe('Every day: Toddlers would be 1 of 2, short every day · Pre-K would be 2 of 1');
        // Only Mondays move: Toddlers keeps Ben the other days.
        const mondays = moveCounts(data, MONDAY, ben, 'r-pre', null, [1]);
        expect(mondays.rooms.find((r) => r.id === 'r-tod')?.then).toMatchObject({ have: 2, need: 2 });
        // Shown on a day that doesn't move, the counts are read on the first day that does, so they never read as if nothing moved.
        const tuesday = moveCounts(data, MONDAY, ben, 'r-pre', 2, [1, 3]);
        expect(tuesday.weekday).toBe(1);
        expect(tuesday.rooms.find((r) => r.id === 'r-pre')).toMatchObject({ now: { have: 2 }, then: { have: 3 } });
        expect(moveCounts(data, MONDAY, ben, 'r-pre', 3, [1, 3]).weekday).toBe(3);
        // A center with no day it opens counts nothing.
        expect(moveCounts({ ...data, center: { ...data.center, specialDays: WEEK.flatMap((d) => Array.from({ length: 10 }, (_, w) => ({ id: `sd${d}${w}`, date: new Date(Date.UTC(2026, 11, 7 + d - 1 + 7 * w)).toISOString().slice(0, 10), closed: true }))) } }, MONDAY, ben, 'r-pre', null))
            .toEqual({ date: null, weekday: null, rooms: [] });
    });
});

describe('ROOMS-704 ROOMS-705 a move: from the day picked, by the usual schedule\'s own save', () => {
    const data = center();
    const board = boardOf(data, MONDAY);
    const ben = cardOf(board, 't-ben');

    test('nothing is sent until a day is picked, today or later, with a day filled', () => {
        expect(planPlacing(data, MONDAY, { card: ben, to: 'r-pre', from: '' })).toEqual({ ok: false, why: 'Pick the day it starts.', field: 'from' });
        expect(planPlacing(data, MONDAY, { card: ben, to: 'r-pre', from: '2026-12-04' })).toEqual({ ok: false, why: 'Pick today or a later day.', field: 'from' });
        expect(planPlacing(data, MONDAY, { card: ben, to: 'r-pre', from: '2026-12-14', weekdays: [6] })).toEqual({ ok: false, why: 'Keep at least one day filled.', field: 'weekdays' });
        expect(planPlacing(data, MONDAY, { card: ben, to: 'r-tod', from: '2026-12-14' })).toEqual({ ok: true, change: null, said: 'Nothing changed.' });
    });

    test('an inactive room, or a piece ending before the day, is refused in words', () => {
        const shut = { ...data, rooms: [...data.rooms, { id: 'r-shut', name: 'Shut', active: false, ageGroupIds: [] }] };
        expect(planPlacing(shut, MONDAY, { card: ben, to: 'r-shut', from: '2026-12-14' })).toEqual({ ok: false, why: 'Choose an active room.', field: 'to' });
        expect(planPlacing(shut, MONDAY, { card: { ...ben, until: '2026-12-10' }, to: 'r-pre', from: '2026-12-14' })).toEqual({ ok: false, why: 'This piece ends Thu, Dec 10, before that day.', field: 'from' });
    });

    test('blocks in use end the day before and new ones start that day, keeping hours: one change, the old room keeps the days before', () => {
        const plan = planPlacing(data, MONDAY, { card: ben, to: 'r-pre', from: '2026-12-14' });
        expect(plan.ok).toBe(true);
        expect(plan.change).toMatchObject({ type: 'saveRecords', how: 'usualRoom', teacherId: 't-ben', roomId: 'r-pre', startDate: '2026-12-14', firstDay: '2026-12-14', weekdays: WEEK, days: '' });
        const saves = plan.change.changes;
        expect(saves).toHaveLength(10);
        expect(saves.slice(0, 2)).toEqual([
            { type: 'saveRecord', kind: 'usualBlock', record: { teacherId: 't-ben', kind: 'room', roomId: 'r-pre', weekday: 1, start: '07:00', end: '18:00', effectiveFrom: '2026-12-14' } },
            { type: 'saveRecord', kind: 'usualBlock', record: { id: 'ben-1', effectiveUntil: '2026-12-13' } }
        ]);
        expect(plan.said).toBe('Moving Ben Sample to Pre-K from Mon, Dec 14.');
        expect(plan.kept).toBe(0);
    });

    test('a block that only starts on or after the day is changed in place; weeks of the cycle are kept', () => {
        const later = center({ usualBlocks: [block('n1', 't-ben', 'r-tod', 1, '08:00', '16:00', { effectiveFrom: '2026-12-21', weeks: [1] })] });
        const card = cardOf(boardOf(later, MONDAY), 't-ben');
        const plan = planPlacing({ ...later, center: { ...later.center, cycleWeeks: 2 } }, MONDAY, { card, to: 'r-pre', from: '2026-12-21' });
        expect(plan.change.changes).toEqual([{ type: 'saveRecord', kind: 'usualBlock', record: { id: 'n1', kind: 'room', roomId: 'r-pre', weekday: 1, start: '08:00', end: '16:00', weeks: [1] } }]);
    });

    test('only some days: only those blocks move, and the history names them', () => {
        const plan = planPlacing(data, MONDAY, { card: ben, to: 'r-pre', from: '2026-12-14', weekdays: [1, 3] });
        expect(plan.change.weekdays).toEqual([1, 3]);
        expect(plan.change.changes.filter((c) => c.record.id).map((c) => c.record.id)).toEqual(['ben-1', 'ben-3']);
        expect(plan.change.days).toBe('Mondays and Wednesdays');
    });

    test('to Not placed the hours stay, on shift in no room; breaks and planning time are never touched', () => {
        const ana = cardOf(board, 't-ana');
        const plan = planPlacing(data, MONDAY, { card: ana, to: null, from: MONDAY });
        expect(plan.change.changes[0].record).toEqual({ teacherId: 't-ana', kind: 'onShift', roomId: null, weekday: 1, start: '07:00', end: '18:00', effectiveFrom: MONDAY });
        expect(plan.change.changes.some((c) => String(c.record?.id).startsWith('ana-br'))).toBe(false);
        expect(plan.said).toBe('Moving Ana Example to Not placed from Mon, Dec 7.');
    });

    test('a card with no days is given the center\'s hours on the days the center opens', () => {
        const eli = cardOf(board, 't-eli');
        const plan = planPlacing(data, MONDAY, { card: eli, to: 'r-tod', from: '2026-12-14', weekdays: WEEK });
        expect(plan.change.changes).toHaveLength(5);
        expect(plan.change.changes[0]).toEqual({ type: 'saveRecord', kind: 'usualBlock', record: { teacherId: 't-eli', kind: 'room', roomId: 'r-tod', weekday: 1, start: '07:00', end: '18:00', effectiveFrom: '2026-12-14' } });
        const noHours = { ...data, center: { ...data.center, openTime: null } };
        expect(planPlacing(noHours, MONDAY, { card: eli, to: 'r-tod', from: '2026-12-14', weekdays: [1] })).toMatchObject({ ok: false, field: 'to' });
    });
});

describe('ROOMS-706 ROOMS-707 the changes kept, and the first day\'s records', () => {
    test('the teacher\'s covers and one-day changes on the days moved, from the day on, are counted and never changed', () => {
        const data = center({
            covers: [
                { id: 'c1', teacherId: 't-ben', roomId: 'r-pre', date: '2026-12-15', start: '09:00', end: '10:00' },
                { id: 'c2', teacherId: 't-ben', roomId: 'r-pre', date: '2026-12-08', start: '09:00', end: '10:00' },
                { id: 'c3', teacherId: 't-dov', roomId: 'r-tod', date: '2026-12-15', start: '09:00', end: '10:00' }
            ],
            dayChanges: [{ id: 'd1', teacherId: 't-ben', date: '2026-12-16', kind: 'break', start: null, end: null }]
        });
        const ben = cardOf(boardOf(data, MONDAY), 't-ben');
        expect(keptChanges(data, 't-ben', '2026-12-14', WEEK)).toBe(2);
        expect(keptChanges(data, 't-ben', '2026-12-14', [2])).toBe(1);
        const plan = planPlacing(data, MONDAY, { card: ben, to: 'r-pre', from: '2026-12-14' });
        expect(plan.kept).toBe(2);
        expect(plan.change.changes.every((c) => c.kind === 'usualBlock')).toBe(true);
    });

    test('the first day it applies: an open day on one of its days; held or not', () => {
        const data = center();
        data.center = { ...data.center, specialDays: [{ id: 'sd', date: '2026-12-14', closed: true }] };
        expect(firstDayOf(data, '2026-12-12', [1, 3])).toBe('2026-12-16');
        expect(firstDayOf(data, '2026-12-12', [6])).toBe(null);
        expect(holdsDay({ range: { from: '2026-12-01', to: '2027-01-07' } }, '2027-01-07')).toBe(true);
        expect(holdsDay({ range: { from: '2026-12-01', to: '2027-01-07' } }, '2027-02-01')).toBe(false);
        expect(holdsDay({}, '2027-02-01')).toBe(true);
        expect(holdsDay({ range: { from: '2026-12-01', to: '2027-01-07' } }, null)).toBe(true);
    });
});

describe('ROOMS-708 a move in the history', () => {
    const data = center();
    const ben = cardOf(boardOf(data, MONDAY), 't-ben');
    test('"Moved Ben Sample to Pre-K from Mon, Dec 14", with the days when only some moved', () => {
        const all = planPlacing(data, MONDAY, { card: ben, to: 'r-pre', from: '2026-12-14' }).change;
        expect(describeChange(all, data)).toEqual({ label: 'Moved Ben Sample to Pre-K from Mon, Dec 14', area: 'Schedules', action: 'Changed' });
        const some = planPlacing(data, MONDAY, { card: ben, to: null, from: '2026-12-14', weekdays: [1, 3] }).change;
        expect(describeChange(some, data).label).toBe('Moved Ben Sample to Not placed from Mon, Dec 14, Mondays and Wednesdays');
    });
});

describe('MSG-700 a move is told on its first day too', () => {
    test('past the coming week, the first day it applies is touched; within it, the usual week is', () => {
        const data = center();
        const ben = cardOf(boardOf(data, MONDAY), 't-ben');
        const far = planPlacing(data, MONDAY, { card: ben, to: 'r-pre', from: '2027-01-04' }).change;
        // The old blocks touch the coming week (nothing changes there, so nothing is drafted for it, MSG-1).
        expect(touchedBy(far, data, MONDAY).filter((t) => t.date > '2026-12-13')).toEqual([{ teacherId: 't-ben', date: '2027-01-04' }]);
        const near = planPlacing(data, MONDAY, { card: ben, to: 'r-pre', from: '2026-12-09' }).change;
        const dates = touchedBy(near, data, MONDAY).map((t) => t.date);
        expect(dates).toContain('2026-12-09');
        expect(dates).toContain('2026-12-11');
        // Another saveRecords names no first day.
        expect(touchedBy({ type: 'saveRecords', changes: [], how: 'usualRoom', teacherId: 't-ben', firstDay: '2026-12-01' }, data, MONDAY)).toEqual([]);
    });
});

describe('ROOMS-709 the search jumps to a person or a room', () => {
    test('the rooms and cards it names, and the first column to jump to', () => {
        const board = boardOf(center(), MONDAY);
        const kim = found(board, 'kim', plain);
        expect([...kim.cards].length).toBe(2);
        expect(kim.first).toBe('r-tod');
        expect(found(board, 'pre-k', plain)).toMatchObject({ first: 'r-pre', rooms: new Set(['r-pre']) });
        expect(found(board, 'eli', plain).first).toBe(NOT_PLACED);
        expect(found(board, '  ', plain)).toEqual({ rooms: new Set(), cards: new Set(), first: null });
        expect(found(board, 'zzz', plain).first).toBe(null);
    });
});

describe('ROOMS-703 ROOMS-704 the edges of counting and planning', () => {
    test('no rooms to name, no line', () => {
        expect(moveLine(center(), { date: MONDAY, weekday: 1, rooms: [] })).toBe('');
    });

    test('a special program\'s need is not a room\'s', () => {
        const data = center();
        data.programs = [{ id: 'p1', name: 'Music', date: MONDAY, start: '09:00', end: '10:00', ageGroupId: 'tod', childCount: 4 }];
        expect(roomCounts(data, MONDAY).has('p1')).toBe(false);
    });

    test('a move the usual schedule refuses is refused in its words', () => {
        const data = center();
        const card = cardOf(boardOf(data, MONDAY), 't-ben');
        const ben = data.usualBlocks.find((b) => b.id === card.blockIds[0]);
        ben.end = '06:00';
        expect(planPlacing(data, MONDAY, { card, to: 'r-pre', from: '2026-12-14' })).toMatchObject({ ok: false, field: 'to' });
    });
});

describe('ROOMS-701 ROOMS-704 ROOMS-708 weeks that take turns, and a piece that starts later', () => {
    test('a teacher in both weeks of a two-week cycle has a card for each, saying its week; a move names its week', () => {
        const data = center();
        data.center = { ...data.center, cycleWeeks: 2, weekMarks: [{ date: MONDAY, week: 1 }] };
        data.usualBlocks = data.usualBlocks.filter((b) => b.teacherId !== 't-dov');
        data.usualBlocks.push(block('dov-w1', 't-dov', 'r-pre', 1, '07:00', '18:00', { weeks: [1] }), block('dov-w2', 't-dov', 'r-pre', 1, '07:00', '18:00', { weeks: [2] }));
        const board = boardOf(data, MONDAY);
        const dov = [...board.cards.values()].filter((c) => c.teacherId === 't-dov');
        expect(dov.map((c) => cardLine(c, MONDAY)).sort()).toEqual(['Lead · Week 1 · 7:00 AM to 6:00 PM', 'Lead · Week 2 · 7:00 AM to 6:00 PM']);
        const week2 = dov.find((c) => c.cycle === 'Week 2');
        const plan = planPlacing(data, MONDAY, { card: week2, to: 'r-tod', from: '2026-12-14' });
        expect(plan.change.changes.map((c) => c.record?.id ?? c.id).filter(Boolean)).not.toContain('dov-w1');
        expect(describeChange(plan.change, data).label).toBe('Moved Dov Test to Toddlers from Mon, Dec 14, Week 2');
        expect(cardLine(cardOf(board, 't-ana'), MONDAY)).toBe('Lead');
    });

    test('a day before a piece starts is refused in words', () => {
        const data = center();
        data.usualBlocks = data.usualBlocks.map((b) => (b.teacherId === 't-dov' ? { ...b, effectiveFrom: '2027-01-04' } : b));
        const dov = cardOf(boardOf(data, MONDAY), 't-dov');
        expect(planPlacing(data, MONDAY, { card: dov, to: 'r-tod', from: '2026-12-14' })).toEqual({ ok: false, why: 'This piece starts Mon, Jan 4, 2027. Pick that day or a later one.', field: 'from' });
        expect(planPlacing(data, MONDAY, { card: dov, to: 'r-tod', from: '2027-01-04' }).ok).toBe(true);
    });
});

describe('ROOMS-750 the usual counts leave out what a room needs on some dates only', () => {
    // MONDAY is the date the counts are read on for Mondays, so a line dated for it would pass for the usual.
    const trip = { name: 'Trip', from: MONDAY, until: MONDAY, atLeast: 5 };
    const withNeeds = (needs, more = {}) => {
        const data = center();
        return { ...data, rooms: data.rooms.map((r) => (r.id === 'r-tod' ? { ...r, ...more, needs } : r)) };
    };
    const tod = (data) => roomCounts(data, MONDAY).get('r-tod');
    const usual = tod(center()).need;

    test('ROOMS-750 a line with a first or a last date is left out; one with neither counts', () => {
        expect(tod(withNeeds([trip])).need).toBe(usual);
        expect(tod(withNeeds([{ ...trip, until: null }])).need).toBe(usual);
        expect(tod(withNeeds([{ ...trip, from: '' }])).need).toBe(usual);
        expect(tod(withNeeds([{ atLeast: 5 }])).need).toBe(5);
        expect(tod(withNeeds([{ atLeast: 5, weekdays: [1] }])).need).toBe(5);
        expect(weekCounts(withNeeds([trip]), MONDAY, WEEK).get('r-tod')).toEqual(weekCounts(center(), MONDAY, WEEK).get('r-tod'));
    });

    test('ROOMS-750 a place with only numbers, all of them dated, needs nobody and is never "?"', () => {
        expect(tod(withNeeds([trip], { ageGroupIds: [], childCount: null })).need).toBe(0);
    });

    test('ROOMS-750 a line whose dates can\'t be read is for every day, so the count still says "?" (R65)', () => {
        expect(tod(withNeeds([{ ...trip, until: 'soon' }])).need).toBeNull();
        expect(tod(withNeeds([{ ...trip, from: '2027-01-05', until: '2027-01-04' }])).need).toBeNull();
    });

    test('ROOMS-750 the records held are left as they are', () => {
        const data = withNeeds([trip]);
        tod(data);
        expect(data.rooms.find((r) => r.id === 'r-tod').needs).toEqual([trip]);
    });
});
