import { roundUp } from 'c/kvellRoundUp';
import { smallCenter, MONDAY } from 'kvell-test/testCenters';

// Ben is out 9 to 11 on Monday, so Toddlers is under then, unless the admin marked it fine (D92).
const benOut = { id: 'a1', teacherId: 't-ben', date: MONDAY, start: '09:00', end: '11:00' };
const mark = (end) => ({ id: 'o1', roomId: 'r-tod', date: MONDAY, start: '09:00', end, by: 'Dana' });
const today = (overrides) => roundUp({ data: smallCenter({ absences: [benOut], overrides }), today: MONDAY });
const coverage = (view) => view.groups.find((g) => g.key === 'coverage');

describe('SHOW-61 Today and Coverage\'s count beside the screens leave a room marked fine out', () => {
    test('SHOW-61 marked fine for the whole stretch: nothing to look at; marked for part: the rest is still listed', () => {
        const fine = today([mark('11:00')]);
        expect([fine.roomsShort, coverage(fine).rows.length, coverage(fine).count]).toEqual([0, 0, '· 0 rooms']);
        const part = today([mark('10:00')]);
        expect([part.roomsShort, coverage(part).rows.length]).toEqual([1, 1]);
        expect(coverage(part).rows[0].detail).toBe('1 of 2 (1 under), 10:00 AM to 11:00 AM');
        expect(today([]).roomsShort).toBe(1);
    });
});
