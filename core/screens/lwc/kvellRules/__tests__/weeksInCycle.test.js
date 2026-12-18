// R45 (D197): usual schedules that repeat over several weeks. Every name is invented.
import { planDay, blockAppliesOn, blocksMeet, repeatLanding, weekOfCycle, cycleWeeks, usualRoomBlocks } from 'kvell-test/testRules';
import { smallCenter, MONDAY, NEXT_MONDAY } from 'kvell-test/testCenters';

// A center on a cycle of 2 weeks, the week of Wed, Dec 9 numbered week 1 (so Mon, Dec 7 is in week 1).
const cycle = { cycleWeeks: 2, weekMarks: [{ date: '2026-12-09', week: 1 }] };
const center = (blocks, more = cycle) => {
    const data = smallCenter();
    return { ...data, center: { ...data.center, ...more }, usualBlocks: blocks ?? data.usualBlocks };
};
// Ana in Toddlers in week 1 and in Pre-K in week 2; everyone else every week.
const split = () => [
    ...smallCenter().usualBlocks.filter((b) => b.teacherId !== 't-ana'),
    { id: 'b1', teacherId: 't-ana', kind: 'room', roomId: 'r-tod', weekday: 1, start: '07:00', end: '18:00', weeks: [1] },
    { id: 'b1b', teacherId: 't-ana', kind: 'room', roomId: 'r-pre', weekday: 1, start: '07:00', end: '18:00', weeks: '2' }
];
const roomOf = (plan, teacherId) => plan.teachers.find((t) => t.teacherId === teacherId).segments.find((s) => s.start === '07:00')?.roomId;

describe('R45 weeks in a cycle', () => {
    test('R45 a date\'s week of the cycle counts on from the last week numbered, and back before the first', () => {
        expect(weekOfCycle(cycle, MONDAY)).toBe(1);
        expect(weekOfCycle(cycle, '2026-12-13')).toBe(1);
        expect(weekOfCycle(cycle, NEXT_MONDAY)).toBe(2);
        expect(weekOfCycle(cycle, '2026-12-21')).toBe(1);
        expect(weekOfCycle(cycle, '2026-12-06')).toBe(2);
        // After a holiday week the admin numbers a week again: Kvell counts on from that one.
        const reset = { ...cycle, weekMarks: [...cycle.weekMarks, { date: '2027-01-04', week: 1 }] };
        expect(weekOfCycle(reset, '2026-12-28')).toBe(2);
        expect(weekOfCycle(reset, '2027-01-04')).toBe(1);
        expect(weekOfCycle(reset, '2027-01-11')).toBe(2);
        // The marks as Salesforce holds them, in one text, read the same.
        expect(weekOfCycle({ cycleWeeks: 2, weekMarks: '2026-12-09:1,2027-01-04:1' }, '2027-01-04')).toBe(1);
        // A mark the cycle doesn't have, or that isn't a date, is skipped.
        expect(weekOfCycle({ cycleWeeks: 2, weekMarks: [{ date: '2026-12-09', week: 1 }, { date: '2026-12-14', week: 3 }, { date: 'soon', week: 2 }] }, NEXT_MONDAY)).toBe(2);
        // With none numbered, the week of Monday, January 1, 2024 is week 1.
        expect(weekOfCycle({ cycleWeeks: 4 }, '2024-01-07')).toBe(1);
        expect(weekOfCycle({ cycleWeeks: 4 }, '2024-01-08')).toBe(2);
        expect(weekOfCycle({ cycleWeeks: 4 }, '2023-12-31')).toBe(4);
    });

    test('R45 schedules repeat every week unless the center says 2 to 8 weeks', () => {
        expect([undefined, null, 1, 0, 9, 2.5, 'two'].map((n) => cycleWeeks({ cycleWeeks: n }))).toEqual([1, 1, 1, 1, 1, 1, 1]);
        expect([2, 4, 8, '3'].map((n) => cycleWeeks({ cycleWeeks: n }))).toEqual([2, 4, 8, 3]);
        expect(cycleWeeks(null)).toBe(1);
        expect(weekOfCycle({ cycleWeeks: 1 }, MONDAY)).toBeNull();
        expect(weekOfCycle(null, MONDAY)).toBeNull();
    });

    test('R45 R36 a block in certain weeks applies only in those weeks of its center\'s cycle; every week without the center', () => {
        const oddWeek = split().find((b) => b.id === 'b1');
        expect(blockAppliesOn(oddWeek, MONDAY, cycle)).toBe(true);
        expect(blockAppliesOn(oddWeek, NEXT_MONDAY, cycle)).toBe(false);
        expect(blockAppliesOn(oddWeek, '2026-12-21', cycle)).toBe(true);
        expect(blockAppliesOn(oddWeek, NEXT_MONDAY)).toBe(true);
        // A center that repeats every week reads no weeks.
        expect(blockAppliesOn(oddWeek, NEXT_MONDAY, { cycleWeeks: 1 })).toBe(true);
        // A week the cycle doesn't have: the block never applies.
        expect(blockAppliesOn({ ...oddWeek, weeks: [1, 3] }, MONDAY, cycle)).toBe(false);
        expect(blockAppliesOn({ ...oddWeek, weeks: ['x'] }, MONDAY, cycle)).toBe(false);
        // Only plain digits are a week, as every keeper reads them.
        expect(['1', ' 1 ', '01', '1.0', '+1', '1e0'].map((w) => blockAppliesOn({ ...oddWeek, weeks: w }, MONDAY, cycle))).toEqual([true, true, true, false, false, false]);
        // A block on chosen dates isn't read by its weeks.
        expect(blockAppliesOn({ ...oddWeek, weekday: null, repeats: 'dates', dates: [NEXT_MONDAY] }, NEXT_MONDAY, cycle)).toBe(true);
    });

    test('R45 R36 two weekly blocks in no week in common never meet', () => {
        const [a, b] = ['b1', 'b1b'].map((id) => split().find((x) => x.id === id));
        expect(blocksMeet(a, b, cycle)).toBe(false);
        expect(blocksMeet(a, { ...b, weeks: [1, 2] }, cycle)).toBe(true);
        expect(blocksMeet(a, { ...b, weeks: [] }, cycle)).toBe(true);
        // Without the center the weeks aren't read: they meet every week.
        expect(blocksMeet(a, b)).toBe(true);        // A block on chosen dates meets a weekly one only on a date in one of its weeks.
        const dated = { ...b, weekday: null, weeks: [], repeats: 'dates', dates: [NEXT_MONDAY] };
        expect(blocksMeet(a, dated, cycle)).toBe(false);
        expect(blocksMeet(a, { ...dated, dates: [NEXT_MONDAY, '2026-12-21'] }, cycle)).toBe(true);
        // Two blocks in week 1 that are both live only from a week-2 Monday still meet, a week on.
        expect(blocksMeet({ ...a, effectiveFrom: NEXT_MONDAY }, { ...b, weeks: [1], effectiveFrom: NEXT_MONDAY }, cycle)).toBe(true);
        // ... but not when one of them ends before the next week 1.
        expect(blocksMeet({ ...a, effectiveFrom: NEXT_MONDAY, effectiveUntil: '2026-12-18' }, { ...b, weeks: [1], effectiveFrom: NEXT_MONDAY }, cycle)).toBe(false);
    });

    test('R45 R36 a block\'s weeks are part of how it repeats, in order, each once', () => {
        expect(repeatLanding({ weekday: 1, weeks: [3, 1, 1] })).toBe('weeks:1,3');
        expect(repeatLanding({ weekday: 1, weeks: '3; 1' })).toBe('weeks:1,3');
        expect(repeatLanding({ weekday: 1, weeks: [] })).toBe('weekly');
        expect(repeatLanding({ weekday: 1 })).toBe('weekly');
    });

    test('R45 R1 the day\'s plan puts each teacher where their block for that week of the cycle says', () => {
        expect(roomOf(planDay(center(split()), MONDAY), 't-ana')).toBe('r-tod');
        expect(roomOf(planDay(center(split()), NEXT_MONDAY), 't-ana')).toBe('r-pre');
        expect(roomOf(planDay(center(split()), '2026-12-21'), 't-ana')).toBe('r-tod');
        expect(usualRoomBlocks(center(split()), NEXT_MONDAY).filter((b) => b.teacherId === 't-ana').map((b) => b.roomId)).toEqual(['r-pre']);
        expect(planDay(center(split()), MONDAY).problems.map((p) => p.kind)).toEqual([]);
    });

    test('R45 a block in a week the cycle doesn\'t have is flagged and applies on no day', () => {
        const blocks = split().map((b) => (b.id === 'b1b' ? { ...b, weeks: [2, 5] } : b));
        const plan = planDay(center(blocks), NEXT_MONDAY);
        expect(plan.problems).toEqual(expect.arrayContaining([expect.objectContaining({ rule: 'R45', kind: 'badWeeks', recordKind: 'usualBlock', recordId: 'b1b' })]));
        expect(roomOf(plan, 't-ana')).toBeUndefined();
        // While the center repeats every week, weeks aren't read, so nothing is flagged for them (both blocks then
        // apply every week, which is shown as Ana in two places at once).
        expect(planDay(center(blocks, { cycleWeeks: 1 }), NEXT_MONDAY).problems.map((p) => p.kind)).toEqual(['doubleBooked']);
    });
});
