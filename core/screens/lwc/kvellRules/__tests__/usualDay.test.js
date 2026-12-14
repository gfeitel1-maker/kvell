import { planDay, usualDay } from 'kvell-test/testRules';
import { smallCenter, MONDAY, SATURDAY } from 'kvell-test/testCenters';

// usualDay: a day's hours and who its usual plan schedules, read without planning its coverage, for
// Today's Coming up (SHOW-148). Every name here is invented (core/preview/testCenters).
const scheduled = (data, date = MONDAY) => [...usualDay(data, date).scheduled].sort();
const withBlocks = (change) => {
    const data = smallCenter();
    data.usualBlocks = change(data.usualBlocks);
    return data;
};

describe('SHOW-148 usualDay: who the usual plan schedules on a day, as the plan does', () => {
    test('SHOW-148 an open day: the day\'s hours and every active teacher with a usual block that applies, a room block only in an active room', () => {
        expect([usualDay(smallCenter(), MONDAY).hours, scheduled(smallCenter())]).toEqual([{ open: '07:00', close: '18:00' }, ['t-ana', 't-ben', 't-cara', 't-dov']]);
        // Another weekday's blocks don't apply; nor an inactive teacher's, nor a block in an inactive room.
        const data = smallCenter();
        data.teachers = data.teachers.map((t) => (t.id === 't-ben' ? { ...t, active: false } : t));
        data.rooms = data.rooms.map((r) => (r.id === 'r-pre' ? { ...r, active: false } : r));
        expect([scheduled(data), [...usualDay(smallCenter(), '2026-12-08').scheduled]]).toEqual([['t-ana', 't-cara'], []]);
        // Worked out once per data set and date, and shared.
        expect(usualDay(data, MONDAY)).toBe(usualDay(data, MONDAY));
        const answer = usualDay(data, MONDAY);
        expect([Object.isFrozen(answer), Object.isFrozen(answer.hours), Object.isFrozen(answer.scheduled)]).toEqual([true, true, true]);
        expect(() => answer.scheduled.push('t-ben')).toThrow(TypeError);
        expect(scheduled(data)).toEqual(['t-ana', 't-cara']);
    });

    test('SHOW-148 a closed day is null: a weekday the center never opens, or a special day closing the whole center', () => {
        expect(usualDay(smallCenter(), SATURDAY)).toBeNull();
        const closed = smallCenter({ center: { ...smallCenter().center, specialDays: [{ id: 's', date: MONDAY, label: 'Closed', closed: true }] } });
        expect(usualDay(closed, MONDAY)).toBeNull();
    });

    test('SHOW-148 an early-close special day cuts the blocks as the plan does: an afternoon-only teacher isn\'t scheduled', () => {
        const data = withBlocks((blocks) => blocks.map((b) => (b.teacherId === 't-dov' ? { ...b, start: '13:00', end: '18:00' } : b)));
        data.center = { ...data.center, specialDays: [{ id: 's', date: MONDAY, label: 'Half day', closed: false, closeTime: '12:00' }] };
        expect([usualDay(data, MONDAY).hours, scheduled(data)]).toEqual([{ open: '07:00', close: '12:00' }, ['t-ana', 't-ben', 't-cara']]);
        // The plan agrees: Dov isn't scheduled that day.
        expect(planDay(data, MONDAY).teachers.filter((t) => t.scheduled).map((t) => t.teacherId).sort()).toEqual(scheduled(data));
    });

    test('SHOW-148 a block whose times can\'t be read, or whose room isn\'t there, schedules nobody, as in the plan', () => {
        const data = withBlocks((blocks) => blocks.map((b) => (b.teacherId === 't-ana' ? { ...b, start: 'soon' } : b.teacherId === 't-dov' ? { ...b, roomId: 'r-gone' } : b)));
        expect(scheduled(data)).toEqual(['t-ben', 't-cara']);
        expect(planDay(data, MONDAY).teachers.filter((t) => t.scheduled).map((t) => t.teacherId).sort()).toEqual(scheduled(data));
    });

    test('ACT-15 SHOW-148 reading days ahead works out none of their coverage and leaves the day\'s plan as it was', () => {
        const data = smallCenter({ absences: [{ id: 'a1', teacherId: 't-ben', date: MONDAY, start: '09:00', end: '11:00' }] });
        const alone = JSON.stringify(planDay(smallCenter({ absences: data.absences }), MONDAY));
        for (const date of ['2026-12-08', '2026-12-09', '2026-12-14']) usualDay(data, date);
        usualDay(data, MONDAY);
        expect(JSON.stringify(planDay(data, MONDAY))).toBe(alone);
        // Its answer holds no plan: no rooms, problems or covers, only hours and who is scheduled.
        expect(Object.keys(usualDay(data, MONDAY)).sort()).toEqual(['hours', 'scheduled']);
    });
});
