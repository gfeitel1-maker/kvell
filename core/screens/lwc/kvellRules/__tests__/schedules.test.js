import { planDay, coverOptions, groupCoverOptions, blockAppliesOn, blocksMeet, usualBlockRefusal, splitDates, repeatLanding, everyFewWeeks, REPEATS, PROBLEM_KINDS } from 'kvell-test/testRules';
import { smallCenter as center, MONDAY } from 'kvell-test/testCenters';

// D154: schedules the center defines (R36) and availability (R37), plain JavaScript for every part.
const room = (plan, id) => plan.rooms.find((r) => r.roomId === id);
const segments = (plan, id) => plan.teachers.find((t) => t.teacherId === id).segments;
const block = (fields) => ({ id: 'x', teacherId: 't-ana', kind: 'room', roomId: 'r-tod', weekday: 1, start: '07:00', end: '18:00', ...fields });

describe('R36 a usual block repeats as the center sets it', () => {
    test('R36 R1 every week is the default; a block with no repeat applies on its weekday as before', () => {
        expect(blockAppliesOn(block({}), MONDAY)).toBe(true);
        expect(blockAppliesOn(block({ repeats: 'weekly' }), '2026-12-14')).toBe(true);
        expect(blockAppliesOn(block({}), '2026-12-08')).toBe(false);
        expect(blockAppliesOn(block({ effectiveFrom: '2026-12-14' }), MONDAY)).toBe(false);
    });

    test('R36 DATA-46 TEACH-62 a block once set to every 2, 3 or 4 weeks (D163) applies on no day, is never made every week, and is flagged for the admin to change', () => {
        for (const [repeats, n] of [['every2', 2], ['every3', 3], ['every4', 4]]) {
            const old = block({ id: 'old', repeats, firstDate: MONDAY });
            expect(everyFewWeeks(old)).toBe(n);
            expect(['2026-11-30', '2026-12-07', '2026-12-14', '2026-12-21'].map((d) => blockAppliesOn(old, d))).toEqual([false, false, false, false]);
            expect(usualBlockRefusal(old)).toBe('badRepeat');
            const plan = planDay(center({ usualBlocks: [old] }), MONDAY);
            expect(plan.problems.map((p) => [p.kind, p.rule, p.recordId])).toEqual([['badRepeat', 'R36', 'old']]);
            expect(segments(plan, 't-ana')).toEqual([]);
        }
        expect([everyFewWeeks(block({})), everyFewWeeks(block({ repeats: 'biweekly' }))]).toEqual([null, null]);
        expect(REPEATS).toEqual(['weekly', 'dates']);
    });

    test('R36 on chosen dates applies on those dates only, whatever its weekday', () => {
        const chosen = block({ weekday: null, repeats: 'dates', dates: ['2026-12-08', '2026-12-16'] });
        expect(['2026-12-07', '2026-12-08', '2026-12-15', '2026-12-16'].map((d) => blockAppliesOn(chosen, d))).toEqual([false, true, false, true]);
        expect(blockAppliesOn(block({ weekday: null, repeats: 'dates', dates: '2026-12-08,2026-12-16' }), '2026-12-16')).toBe(true);
        expect(blockAppliesOn({ ...chosen, effectiveUntil: '2026-12-10' }, '2026-12-16')).toBe(false);
    });

    test('R36 a repeat that can\'t be used never applies and is flagged on the plan', () => {
        expect(PROBLEM_KINDS).toContain('badRepeat');
        expect(usualBlockRefusal(block({ repeats: 'biweekly' }))).toBe('badRepeat');
        expect(usualBlockRefusal(block({ repeats: 'every2' }))).toBe('badRepeat');
        expect(usualBlockRefusal(block({ weekday: null, repeats: 'dates', dates: [] }))).toBe('badRepeat');
        expect(usualBlockRefusal(block({ weekday: null, repeats: 'dates', dates: ['2026-02-30'] }))).toBe('notADate');
        expect(usualBlockRefusal(block({ weekday: null }))).toBe('badWeekday');
        expect(usualBlockRefusal(block({ weekday: null, repeats: 'dates', dates: [MONDAY] }))).toBe(null);
        const data = center({ usualBlocks: [block({ id: 'bad', repeats: 'every2' }), block({ id: 'date', weekday: null, repeats: 'dates', dates: ['nope'] })] });
        const plan = planDay(data, MONDAY);
        expect(plan.problems.filter((p) => p.recordKind === 'usualBlock' || p.recordId).map((p) => [p.kind, p.rule, p.recordId])).toEqual([
            ['badRepeat', 'R36', 'bad'],
            ['notADate', 'R36', 'date']
        ]);
        expect(segments(plan, 't-ana')).toEqual([]);
    });

    test('R36 a block on chosen dates places its teacher on those dates only, and the room is judged by who is there', () => {
        const chosen = center({ usualBlocks: [block({ id: 'c', weekday: null, repeats: 'dates', dates: ['2026-12-08'] })] });
        expect(segments(planDay(chosen, '2026-12-08'), 't-ana')).toEqual([{ place: 'room', roomId: 'r-tod', start: '07:00', end: '18:00' }]);
        expect(segments(planDay(chosen, '2026-12-15'), 't-ana')).toEqual([]);
    });

    test('R36 DATA-42 dates split the same way everywhere: commas, semicolons, spaces or line breaks; one entry that isn\'t a date keeps the block from ever applying', () => {
        expect(splitDates('2026-12-08, 2026-12-09;2026-12-10\n2026-12-11  2026-12-14')).toEqual(['2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-14']);
        expect([splitDates(''), splitDates(null), splitDates(['2026-12-08'])]).toEqual([[], [], ['2026-12-08']]);
        // Non-breaking and other Unicode spaces separate too (Apex's door makes them plain spaces first).
        expect(splitDates('\u00A02026-12-08\u00A02026-12-09\u2003,\u202F2026-12-10\uFEFF')).toEqual(['2026-12-08', '2026-12-09', '2026-12-10']);
        const chosen = (dates) => block({ weekday: null, repeats: 'dates', dates });
        expect(blockAppliesOn(chosen('2026-12-01;2026-12-07\n2026-12-14'), MONDAY)).toBe(true);
        expect(usualBlockRefusal(chosen('2026-12-07, soon'))).toBe('notADate');
        expect(blockAppliesOn(chosen('2026-12-07, soon'), MONDAY)).toBe(false);
    });

    test('R36 a block\'s repeat compares by the dates it lands on: every week, or its chosen dates sorted, each once; any other repeat as typed', () => {
        expect(repeatLanding(block({}))).toBe('weekly');
        expect(repeatLanding(block({ repeats: 'weekly' }))).toBe('weekly');
        expect(repeatLanding(block({ weekday: null, repeats: 'dates', dates: '2026-12-09,2026-12-08,2026-12-09' }))).toBe('dates:2026-12-08,2026-12-09');
        expect(repeatLanding(block({ repeats: 'every2', firstDate: MONDAY }))).toBe('every2');
    });

    test('R36 two blocks meet only on a date both apply: the same weekday, chosen dates by their dates; a block that never applies meets none', () => {
        const a = block({});
        expect(blocksMeet(a, block({}))).toBe(true);
        expect(blocksMeet(a, block({ weekday: 2 }))).toBe(false);
        expect(blocksMeet(a, block({ effectiveUntil: '2026-11-30' }))).toBe(true);
        expect(blocksMeet(block({ effectiveFrom: '2026-12-14' }), block({ effectiveUntil: '2026-12-13' }))).toBe(false);
        expect(blocksMeet(a, block({ weekday: null, repeats: 'dates', dates: ['2026-12-15'] }))).toBe(false);
        expect(blocksMeet(a, block({ weekday: null, repeats: 'dates', dates: ['2026-12-21'] }))).toBe(true);
        expect(blocksMeet(a, block({ repeats: 'every2', firstDate: MONDAY }))).toBe(false);
    });
});

describe('R37 availability places nobody and is shown as a fact', () => {
    const available = (fields) => block({ id: 'av', teacherId: 't-cara', kind: 'available', roomId: null, start: '08:00', end: '12:00', ...fields });

    test('R37 it is never in a room, never counts, never covers, never double-books', () => {
        const base = center();
        const without = planDay(base, MONDAY);
        // Ana's availability over her own room day: no double-booking, nothing changes.
        const data = center({ usualBlocks: [...base.usualBlocks.filter((b) => b.id !== 'b3'), available({}), available({ id: 'av2', teacherId: 't-ana', roomId: 'r-pre' })] });
        const plan = planDay(data, MONDAY);
        expect(segments(plan, 't-cara')).toEqual([]);
        expect(segments(plan, 't-ana')).toEqual(segments(without, 't-ana'));
        expect(room(plan, 'r-tod').staffing).toEqual(room(without, 'r-tod').staffing);
        expect(room(plan, 'r-pre').staffing).toEqual(room(without, 'r-pre').staffing);
        expect(plan.problems).toEqual([]);
    });

    test('R37 R14 Assign cover gives the times as a plain fact, joined where they overlap, and groups and orders as before (D23)', () => {
        const base = center();
        const data = center({
            usualBlocks: [...base.usualBlocks, available({}), available({ id: 'av2', start: '11:00', end: '13:00' }), available({ id: 'av3', start: '15:00', end: '16:00' }), available({ id: 'av4', teacherId: 't-dov', weekday: null, repeats: 'dates', dates: ['2026-12-14'] })]
        });
        const options = coverOptions(data, MONDAY, 'r-tod', '09:00', '10:00');
        const byId = Object.fromEntries(options.map((o) => [o.teacherId, o]));
        expect(byId['t-cara'].available).toEqual([
            { start: '08:00', end: '13:00' },
            { start: '15:00', end: '16:00' }
        ]);
        // Dov's availability is on another date: none today.
        expect(byId['t-dov'].available).toEqual([]);
        const before = coverOptions(base, MONDAY, 'r-tod', '09:00', '10:00');
        // eslint-disable-next-line no-unused-vars
        const strip = (list) => list.map(({ available, ...o }) => o);
        expect(strip(options)).toEqual(strip(before));
        expect(groupCoverOptions(options).map((g) => [g.key, g.options.map((o) => o.teacherId)])).toEqual(groupCoverOptions(before).map((g) => [g.key, g.options.map((o) => o.teacherId)]));
    });

    test('R37 R3 SHOW-159 availability is never shown for time the teacher is absent: the absent part is taken off, a whole-day absence leaves none', () => {
        const base = center();
        const blocks = [...base.usualBlocks, available({}), available({ id: 'av2', teacherId: 't-dov', start: '13:00', end: '16:00' })];
        const data = center({
            usualBlocks: blocks,
            absences: [
                { id: 'a1', teacherId: 't-cara', date: MONDAY, start: '09:00', end: '10:00' },
                { id: 'a2', teacherId: 't-dov', date: MONDAY, start: null, end: null }
            ]
        });
        const byId = Object.fromEntries(coverOptions(data, MONDAY, 'r-tod', '15:00', '16:00').map((o) => [o.teacherId, o]));
        expect(byId['t-cara'].available).toEqual([
            { start: '08:00', end: '09:00' },
            { start: '10:00', end: '12:00' }
        ]);
        expect(byId['t-dov'].available).toEqual([]);
        // Absent over all of it: nothing said.
        const gone = center({ usualBlocks: blocks, absences: [{ id: 'a3', teacherId: 't-cara', date: MONDAY, start: '07:00', end: '13:00' }] });
        expect(coverOptions(gone, MONDAY, 'r-tod', '15:00', '16:00').find((o) => o.teacherId === 't-cara').available).toEqual([]);
    });
});
