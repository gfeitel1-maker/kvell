import { heldDay, isHeld, holdsAll, windowAround, centeredOn, neededForToday } from 'c/coverageHeld';
import { planDay } from 'c/coverageRules';
import { smallCenter, MONDAY, TUESDAY } from '../../../../../../preview/testCenters';

// Every name here is invented (preview/testCenters).
const RANGE = { from: '2026-12-01', to: '2026-12-31' };

describe('ACT-2 a day is planned only when its records are held', () => {
    test.each([
        ['inside the range', RANGE, '2026-12-15', true],
        ['its first day', RANGE, '2026-12-01', true],
        ['its last day', RANGE, '2026-12-31', true],
        ['the day before it', RANGE, '2026-11-30', false],
        ['the day after it', RANGE, '2027-01-01', false],
        ['no range: everything is held', undefined, '1999-01-01', true],
        ['a range missing its end: everything is held', { from: '2026-12-01' }, '2027-06-01', true]
    ])('ACT-2 isHeld: %s', (_, range, date, held) => {
        expect(isHeld(range, date)).toBe(held);
    });

    test.each([
        ['both ends inside', '2026-12-01', '2026-12-31', true],
        ['starting before', '2026-11-30', '2026-12-10', false],
        ['ending after', '2026-12-10', '2027-01-01', false]
    ])('ACT-2 holdsAll: %s', (_, from, to, held) => {
        expect(holdsAll(RANGE, from, to)).toBe(held);
    });

    test('ACT-2 ACT-15 heldDay: the shared plan when held; not loaded outside the range or with no records; unworkable when the rules can not plan it', () => {
        const data = { ...smallCenter(), range: { from: MONDAY, to: MONDAY } };
        const held = heldDay(data, MONDAY);
        expect(held.status).toBe('planned');
        // The one plan every screen shares, not a second one (ACT-15).
        expect(held.plan).toBe(planDay(data, MONDAY));
        expect(heldDay(data, TUESDAY)).toEqual({ status: 'notLoaded', plan: null });
        expect(heldDay(null, MONDAY)).toEqual({ status: 'notLoaded', plan: null });
        expect(heldDay(data, null)).toEqual({ status: 'notLoaded', plan: null });
        const badHours = { ...data, center: { ...data.center, openTime: '7am' } };
        expect(() => planDay(badHours, MONDAY)).toThrow();
        expect(heldDay(badHours, MONDAY)).toEqual({ status: 'unworkable', plan: null });
        // With no range every date is held, as a data set built whole.
        expect(heldDay(smallCenter(), TUESDAY).status).toBe('planned');
    });
});

describe('the dates read around a date, and the dates today needs (ACT-1, ACT-17, SHOW-22)', () => {
    test.each([
        // today, read around it, today's screens need
        ['a Monday early in the month', '2026-12-07', { from: '2026-11-30', to: '2027-01-07' }, { from: '2026-12-01', to: '2027-01-07' }],
        ['late in the month', '2026-12-20', { from: '2026-12-01', to: '2027-01-20' }, { from: '2026-12-01', to: '2027-01-20' }],
        ['the 1st, a Tuesday: its week began last month', '2026-12-01', { from: '2026-11-24', to: '2027-01-01' }, { from: '2026-11-30', to: '2027-01-01' }],
        ['a Sunday', '2026-12-13', { from: '2026-12-01', to: '2027-01-13' }, { from: '2026-12-01', to: '2027-01-13' }]
    ])('SHOW-22 ACT-17 %s', (_, today, around, needed) => {
        expect(windowAround(today)).toEqual(around);
        expect(neededForToday(today)).toEqual(needed);
        // A load around today always holds what today's screens need, and is read again around the same date.
        expect(holdsAll(windowAround(today), needed.from, needed.to)).toBe(true);
        expect(centeredOn(windowAround(today))).toBe(today);
    });
});
