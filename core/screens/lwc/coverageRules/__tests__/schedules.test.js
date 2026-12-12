import { planDay, coverOptions, groupCoverOptions, blockAppliesOn, blocksMeet, usualBlockRefusal, splitDates, repeatLanding, PROBLEM_KINDS } from 'c/coverageRules';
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

    test('R36 every 2, 3 or 4 weeks counts Monday-to-Sunday weeks from the first date\'s week, never on a date before its first date', () => {
        // The first date is a Thursday: the rhythm counts from its week (from Monday Dec 7), but that
        // Monday is before the first date, so the first Monday it applies is Dec 21.
        const every2 = block({ repeats: 'every2', firstDate: '2026-12-10' });
        expect(['2026-11-23', '2026-11-30', '2026-12-07', '2026-12-14', '2026-12-21', '2026-12-28', '2027-01-04'].map((d) => blockAppliesOn(every2, d))).toEqual([false, false, false, false, true, false, true]);
        expect(blockAppliesOn({ ...every2, weekday: 5 }, '2026-12-11')).toBe(true); // its Friday that week is after it
        const every3 = block({ repeats: 'every3', firstDate: MONDAY });
        expect(['2026-12-07', '2026-12-14', '2026-12-21', '2026-12-28'].map((d) => blockAppliesOn(every3, d))).toEqual([true, false, false, true]);
        const every4 = block({ repeats: 'every4', firstDate: MONDAY, effectiveUntil: '2027-01-03' });
        expect(['2026-12-07', '2027-01-04'].map((d) => blockAppliesOn(every4, d))).toEqual([true, false]);
        // Still on its weekday only.
        expect(blockAppliesOn(every2, '2026-12-08')).toBe(false);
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
        expect(usualBlockRefusal(block({ repeats: 'every2', firstDate: 'soon' }))).toBe('notADate');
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

    test('R36 a rotation places its teacher on its weeks, and the room is judged by who is there', () => {
        const data = center({ usualBlocks: [block({ id: 'a', repeats: 'every2', firstDate: MONDAY }), block({ id: 'b', teacherId: 't-ben', repeats: 'every2', firstDate: '2026-12-14' })] });
        expect(segments(planDay(data, MONDAY), 't-ana')).toEqual([{ place: 'room', roomId: 'r-tod', start: '07:00', end: '18:00' }]);
        expect(segments(planDay(data, MONDAY), 't-ben')).toEqual([]);
        expect(segments(planDay(data, '2026-12-14'), 't-ben')).toEqual([{ place: 'room', roomId: 'r-tod', start: '07:00', end: '18:00' }]);
        expect(segments(planDay(data, '2026-12-14'), 't-ana')).toEqual([]);
        const chosen = center({ usualBlocks: [block({ id: 'c', weekday: null, repeats: 'dates', dates: ['2026-12-08'] })] });
        expect(segments(planDay(chosen, '2026-12-08'), 't-ana')).toEqual([{ place: 'room', roomId: 'r-tod', start: '07:00', end: '18:00' }]);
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

    test('R36 a block\'s repeat compares by the dates it lands on: a rotation by its rhythm and the first date it applies on', () => {
        // Mondays every 2 weeks: a first date of Tuesday Dec 8 (its week's Monday is before it, so two weeks
        // on) and one of Monday Dec 21 both land on Dec 21, then every other week: the same.
        expect(repeatLanding(block({ repeats: 'every2', firstDate: '2026-12-08' }))).toBe('every2:2026-12-21');
        expect(repeatLanding(block({ repeats: 'every2', firstDate: '2026-12-21' }))).toBe('every2:2026-12-21');
        expect(repeatLanding(block({ repeats: 'every2', firstDate: '2026-12-14' }))).toBe('every2:2026-12-14');
        // The same rhythm but starting two weeks later is a real change.
        expect(repeatLanding(block({ repeats: 'every2', firstDate: '2027-01-04' }))).toBe('every2:2027-01-04');
        expect(repeatLanding(block({ repeats: 'every2', firstDate: MONDAY }))).toBe('every2:2026-12-07');
        expect(repeatLanding(block({}))).toBe('weekly');
        expect(repeatLanding(block({ weekday: null, repeats: 'dates', dates: '2026-12-09,2026-12-08,2026-12-09' }))).toBe('dates:2026-12-08,2026-12-09');
    });

    test('R36 two blocks meet only on a date both apply: rotations on other weeks never do, chosen dates by their dates', () => {
        const a = block({ repeats: 'every2', firstDate: MONDAY });
        expect(blocksMeet(a, block({ repeats: 'every2', firstDate: '2026-12-14' }))).toBe(false);
        expect(blocksMeet(a, block({ repeats: 'every2', firstDate: '2026-12-21' }))).toBe(true);
        expect(blocksMeet(a, block({}))).toBe(true);
        expect(blocksMeet(a, block({ weekday: 2 }))).toBe(false);
        expect(blocksMeet(a, block({ weekday: null, repeats: 'dates', dates: ['2026-12-14'] }))).toBe(false);
        expect(blocksMeet(a, block({ weekday: null, repeats: 'dates', dates: ['2026-12-21'] }))).toBe(true);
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
            usualBlocks: [...base.usualBlocks, available({}), available({ id: 'av2', start: '11:00', end: '13:00' }), available({ id: 'av3', start: '15:00', end: '16:00' }), available({ id: 'av4', teacherId: 't-dov', repeats: 'every2', firstDate: '2026-12-14' })]
        });
        const options = coverOptions(data, MONDAY, 'r-tod', '09:00', '10:00');
        const byId = Object.fromEntries(options.map((o) => [o.teacherId, o]));
        expect(byId['t-cara'].available).toEqual([
            { start: '08:00', end: '13:00' },
            { start: '15:00', end: '16:00' }
        ]);
        // Dov's availability is on the other weeks: none today.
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
