// Rules whose own tests call helpers the rules' questions don't include (requiredTeachers,
// specialDayOccurs, usualBlockRefusal, splitDates), or questions no test naming a coverage rule asks
// (usualDay, standInBlockIds, isAvailability, repeatOf, datesOf, isUsableRatio, compareNames), asked
// as the screens ask them, through the doorway (standInBlockIds, which the doorway offers inside
// standInFor, by its name in the rules), so the rules' cases (core/engine/rules/cases, recorded from
// these) pin them too. Every name is invented.
import { planDay, specialDaysOn, specialDayDates, blockAppliesOn, usualDay, isAvailability, repeatOf, datesOf, isUsableRatio, compareNames } from 'c/kvellRules';
import { standInBlockIds } from 'kvell-test/testRules';
import { smallCenter as center, MONDAY } from 'kvell-test/testCenters';

const room = (plan, id) => plan.rooms.find((r) => r.roomId === id);
const withRoom = (id, fields) => center({ rooms: center().rooms.map((r) => (r.id === id ? { ...r, ...fields } : r)) });
const block = (fields) => ({ id: 'x', teacherId: 't-ana', kind: 'room', roomId: 'r-tod', weekday: 1, start: '07:00', end: '18:00', ...fields });
const FRIDAY = '2026-12-11';

describe('R6 a room needs its child count over children per teacher, rounded up, through the plan', () => {
    test('R6 toddlers at 1 to 4: 4 children need 1, 5 need 2, 9 need 3', () => {
        const need = (childCount) => room(planDay(withRoom('r-tod', { childCount }), MONDAY), 'r-tod').required;
        expect(need(4)).toEqual([
            { need: 0, start: '00:00', end: '07:00' },
            { need: 1, start: '07:00', end: '18:00' },
            { need: 0, start: '18:00', end: '24:00' }
        ]);
        expect(need(5)[1]).toEqual({ need: 2, start: '07:00', end: '12:30' });
        expect(need(9)[1]).toEqual({ need: 3, start: '07:00', end: '12:30' });
    });

    test('R6 the nap figure counts only inside the room\'s own nap window, ends included as the plan cuts them', () => {
        expect(room(planDay(center(), MONDAY), 'r-tod').required).toEqual([
            { need: 0, start: '00:00', end: '07:00' },
            { need: 2, start: '07:00', end: '12:30' },
            { need: 1, start: '12:30', end: '14:30' },
            { need: 2, start: '14:30', end: '18:00' },
            { need: 0, start: '18:00', end: '24:00' }
        ]);
    });

    test('R6 a blank nap figure means the normal one: Pre-K with a nap window and 11 children needs 2 all day', () => {
        expect(room(planDay(withRoom('r-pre', { childCount: 11, napStart: '12:00', napEnd: '14:00' }), MONDAY), 'r-pre').required).toEqual([
            { need: 0, start: '00:00', end: '07:00' },
            { need: 2, start: '07:00', end: '18:00' },
            { need: 0, start: '18:00', end: '24:00' }
        ]);
    });

    test('R6 no children need nobody; no usable age group leaves the need unknown', () => {
        expect(room(planDay(withRoom('r-tod', { childCount: 0 }), MONDAY), 'r-tod').required).toEqual([{ need: 0, start: '00:00', end: '24:00' }]);
        const none = room(planDay(withRoom('r-tod', { ageGroupIds: [] }), MONDAY), 'r-tod');
        expect([none.needUnknown, none.under]).toEqual(['noAgeGroup', []]);
        expect(none.required).toEqual([
            { need: 0, start: '00:00', end: '07:00' },
            { need: null, start: '07:00', end: '18:00' },
            { need: 0, start: '18:00', end: '24:00' }
        ]);
        expect(room(planDay(withRoom('r-tod', { ageGroupIds: ['missing'] }), MONDAY), 'r-tod').needUnknown).toBe('missingAgeGroup');
    });
});

describe('R23 a special day repeats weekly, through the doorway', () => {
    const repeat = { id: 's1', date: FRIDAY, label: 'Friday early close', closeTime: '15:30', repeatUntil: '2027-01-08' };
    const on = (days, date) => specialDaysOn(days, date).map((d) => d.id);

    test('R23 on its weekday from its date to its last date, both included; never another weekday or a non-date', () => {
        expect(['2026-12-11', '2026-12-18', '2027-01-08', '2027-01-15', '2026-12-04', '2026-12-17', 'not a date'].map((d) => on([repeat], d))).toEqual([
            ['s1'], ['s1'], ['s1'], [], [], [], []
        ]);
    });

    test('R23 a day taken off is skipped and the rest stays, the first day included', () => {
        expect(['2026-12-18', '2026-12-25'].map((d) => on([{ ...repeat, skippedDates: ['2026-12-18'] }], d))).toEqual([[], ['s1']]);
        expect(on([{ ...repeat, skippedDates: [FRIDAY] }], FRIDAY)).toEqual([]);
        expect(specialDayDates({ ...repeat, skippedDates: ['2026-12-18'] }, '2026-12-01', '2026-12-31')).toEqual(['2026-12-11', '2026-12-25']);
    });
});

describe('R36 R1 a usual block that can never apply, through the doorway', () => {
    test('R36 R1 a repeat Kvell doesn\'t know, chosen dates with none or one that isn\'t a date, or no weekday: it applies on no day and the plan flags it', () => {
        const blocks = [
            block({ id: 'biweekly', repeats: 'biweekly' }),
            block({ id: 'every2', repeats: 'every2' }),
            block({ id: 'none', weekday: null, repeats: 'dates', dates: [] }),
            block({ id: 'feb30', weekday: null, repeats: 'dates', dates: ['2026-02-30'] }),
            block({ id: 'noday', weekday: null }),
            block({ id: 'fine', weekday: null, repeats: 'dates', dates: [MONDAY] })
        ];
        expect(blocks.map((b) => blockAppliesOn(b, MONDAY))).toEqual([false, false, false, false, false, true]);
        const plan = planDay(center({ usualBlocks: blocks }), MONDAY);
        expect(plan.problems.map((p) => [p.kind, p.rule, p.recordId])).toEqual([
            ['badWeekday', 'R1', 'noday'],
            ['badRepeat', 'R36', 'biweekly'],
            ['badRepeat', 'R36', 'every2'],
            ['badRepeat', 'R36', 'none'],
            ['notADate', 'R36', 'feb30']
        ]);
    });

    test('R36 DATA-42 chosen dates written as one text split on commas, semicolons, spaces, line breaks and Unicode spaces', () => {
        const chosen = (dates) => block({ weekday: null, repeats: 'dates', dates });
        const text = '2026-12-08, 2026-12-09;2026-12-10\n2026-12-11  2026-12-14';
        expect(['2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-14', '2026-12-15'].map((d) => blockAppliesOn(chosen(text), d))).toEqual([true, true, true, true, true, false]);
        const unicode = ' 2026-12-08 2026-12-09 , 2026-12-10﻿';
        expect(['2026-12-08', '2026-12-09', '2026-12-10'].map((d) => blockAppliesOn(chosen(unicode), d))).toEqual([true, true, true]);
        expect([blockAppliesOn(chosen(''), MONDAY), blockAppliesOn(chosen(null), MONDAY), blockAppliesOn(chosen('2026-12-07, soon'), MONDAY)]).toEqual([false, false, false]);
    });
});

describe('the doorway\'s smaller rules, asked as a screen asks them', () => {
    test('R1 R2 the usual plan of a day: its hours and the teachers scheduled; none on a closed day', () => {
        expect(usualDay(center(), MONDAY)).toEqual({ hours: { open: '07:00', close: '18:00' }, scheduled: ['t-ana', 't-ben', 't-cara', 't-dov'] });
        expect(usualDay(center(), '2026-12-12')).toBeNull();
    });

    test('R36 R37 a block\'s repeat, its chosen dates, and whether it is availability', () => {
        expect([repeatOf(block({})), repeatOf(block({ repeats: '' })), repeatOf(block({ repeats: 'dates' })), repeatOf(null)]).toEqual(['weekly', 'weekly', 'dates', 'weekly']);
        expect([datesOf(block({ dates: '2026-12-08; 2026-12-09' })), datesOf(block({ dates: ['x'] })), datesOf(block({})), datesOf(null)]).toEqual([['2026-12-08', '2026-12-09'], ['x'], [], []]);
        expect([isAvailability(block({ kind: 'available' })), isAvailability(block({})), isAvailability(null)]).toEqual([true, false, false]);
    });

    test('R6 R12 a ratio can be used when it is a number of one or more', () => {
        expect([1, 4, 0.5, 0, -2, Infinity, NaN, '4', null].map((r) => isUsableRatio(r))).toEqual([true, true, false, false, false, false, false, false, false]);
    });

    test('R35 names in the order a person reads them', () => {
        expect(['Room 10', 'room 2', 'Room 2', 'Bees', null, ''].sort((a, b) => compareNames(a, b))).toEqual([null, '', 'Bees', 'room 2', 'Room 2', 'Room 10']);
    });

    test('R38 the blocks an absent teacher\'s day was worked out from', () => {
        const data = center({ usualBlocks: [...center().usualBlocks, { id: 'br', teacherId: 't-ana', kind: 'break', weekday: 1, start: '12:00', end: '12:30' }] });
        expect([standInBlockIds(data, MONDAY, 't-ana'), standInBlockIds(data, '2026-12-08', 't-ana'), standInBlockIds(undefined, MONDAY, 't-ana')]).toEqual([['b1', 'br'], [], []]);
    });
});
