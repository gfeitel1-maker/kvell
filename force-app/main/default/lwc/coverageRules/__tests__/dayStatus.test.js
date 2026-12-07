import { planDay, openWeekdays, dayStatus, whyClosed, isOpenOn, nextOpenDay } from 'c/coverageRules';

import { smallCenter, programCenter, MONDAY, SATURDAY } from '../../../../../../preview/testCenters';

const SUNDAY = '2026-12-13';
const withCenter = (extra = {}) => smallCenter({ center: { openTime: '07:00', closeTime: '18:00', openWeekdays: [1, 2, 3, 4, 5], ...extra } });
const centerOf = (extra) => withCenter(extra).center;

describe('R34 the day\'s status, worked out in one place', () => {
    test('R34 open weekdays: Monday to Friday when none are set; text read as numbers; others left out; a list with none usable opens on none', () => {
        expect(openWeekdays(undefined)).toEqual([1, 2, 3, 4, 5]);
        expect(openWeekdays({})).toEqual([1, 2, 3, 4, 5]);
        expect(openWeekdays({ openWeekdays: ['6', 1, 1, 3, 9, 'x', 2.5] })).toEqual([1, 3, 6]);
        expect(openWeekdays({ openWeekdays: [] })).toEqual([]);
        expect(openWeekdays({ openWeekdays: ['Funday'] })).toEqual([]);
        // planDay reads them the same way: text weekdays open, a list with none usable closes every day.
        expect(planDay(withCenter({ openWeekdays: ['1', '2', '3', '4', '5'] }), MONDAY).closed).toBe(false);
        expect(planDay(withCenter({ openWeekdays: [] }), MONDAY).closed).toBe(true);
    });

    test('R34 R30 a day\'s status from its plan: open, closed, or programs only', () => {
        expect(dayStatus(planDay(withCenter(), MONDAY))).toBe('open');
        expect(dayStatus(planDay(withCenter(), SATURDAY))).toBe('closed');
        expect(dayStatus(planDay(programCenter(), SATURDAY))).toBe('programsOnly');
    });

    test('R34 why closed: the names of the special days closing the whole center (each once), and a weekday it never opens', () => {
        expect(whyClosed(centerOf(), MONDAY)).toBeNull();
        expect(whyClosed(centerOf(), SATURDAY)).toEqual({ specialDays: [], weekday: 6 });
        const holiday = (date, extra = {}) => ({ id: `s-${date}-${extra.label ?? ''}`, date, closed: true, ...extra });
        const labor = centerOf({ specialDays: [holiday(MONDAY, { label: ' Labor Day ' }), holiday(MONDAY, { label: 'Labor Day' }), holiday(MONDAY, { label: 'Trip', roomIds: ['r-pre'] })] });
        expect(whyClosed(labor, MONDAY)).toEqual({ specialDays: ['Labor Day'], weekday: null });
        // A special day with no name still closes the center, with no name to give.
        expect(whyClosed(centerOf({ specialDays: [holiday(MONDAY)] }), MONDAY)).toEqual({ specialDays: [], weekday: null });
        // On a weekday it never opens, a named special day is given too; screens say the name first.
        expect(whyClosed(centerOf({ specialDays: [holiday(SUNDAY, { label: 'Winter Break' })] }), SUNDAY)).toEqual({ specialDays: ['Winter Break'], weekday: 7 });
        // A special day closing only some rooms leaves the center open.
        expect(isOpenOn(centerOf({ specialDays: [holiday(MONDAY, { roomIds: ['r-pre'] })] }), MONDAY)).toBe(true);
        expect([isOpenOn(centerOf(), MONDAY), isOpenOn(labor, MONDAY), isOpenOn(centerOf(), SATURDAY)]).toEqual([true, false, false]);
        // Unset weekdays are Monday to Friday here too, and text weekdays are read.
        expect([isOpenOn({}, SATURDAY), isOpenOn({ openWeekdays: ['6'] }, SATURDAY)]).toEqual([false, true]);
    });

    test('R34 the next open day: the first the rules plan open within a year, whatever records are held; none is null', () => {
        expect(nextOpenDay(withCenter(), SATURDAY)).toBe('2026-12-14');
        expect(nextOpenDay(withCenter(), MONDAY)).toBe('2026-12-08');
        expect(nextOpenDay(withCenter({ specialDays: [{ id: 's1', date: '2026-12-14', closed: true }] }), SATURDAY)).toBe('2026-12-15');
        const allMondays = withCenter({ openWeekdays: [1], specialDays: [{ id: 's3', date: '2026-12-14', repeatUntil: '2027-12-31', closed: true }] });
        expect(nextOpenDay(allMondays, SATURDAY)).toBeNull();
        // A center open on Mondays, closed every Monday to February 22: the search goes past the records held.
        const longBreak = withCenter({ openWeekdays: [1], specialDays: [{ id: 's4', date: '2026-12-14', repeatUntil: '2027-02-22', closed: true }] });
        expect(nextOpenDay({ ...longBreak, range: { from: '2026-12-01', to: '2027-01-12' } }, SATURDAY)).toBe('2027-03-01');
        // A programs-only day is closed, so it is skipped.
        expect(nextOpenDay(programCenter(), '2026-12-11')).toBe('2026-12-14');
    });
});
