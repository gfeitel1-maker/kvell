/**
 * The engineering pass's baseline (docs/engineering/tickets.md, T1): the outside review's findings
 * reproduced as they stand, before anything is changed. Each test pins today's behaviour so the
 * ticket that fixes it changes this file on purpose. Every name is invented.
 */
import { hoursFor, hoursSheets } from 'c/kvellHours';
import { smallCenter, MONDAY } from 'kvell-test/testCenters';
import { dayHours } from 'kvell-test/testRules';

const WEDNESDAY = '2026-12-09';
const WEEK = { from: MONDAY, to: '2026-12-13' };

/** Two teachers, both in Toddlers 7:00 to 3:00 with a break at 11:00, weekdays. */
function twoTeachers(teachers, more = {}) {
    const data = smallCenter();
    const days = [1, 2, 3, 4, 5];
    return {
        ...data,
        teachers,
        usualBlocks: teachers.flatMap((t, i) =>
            days.flatMap((weekday) => [
                { id: `r${i}${weekday}`, teacherId: t.id, kind: 'room', roomId: 'r-tod', weekday, start: '07:00', end: t.end ?? '15:00' },
                { id: `b${i}${weekday}`, teacherId: t.id, kind: 'break', weekday, start: '11:00', end: '11:30' }
            ])
        ),
        ...more
    };
}

describe('T1 baseline: the review\'s payroll findings, as they stand', () => {
    test('3.1 two people with the same name get rows nobody can tell apart', () => {
        const data = twoTeachers([
            { id: 't-a', name: 'Jordan Lee', role: 'lead', active: true },
            { id: 't-b', name: 'Jordan Lee', role: 'lead', active: true, end: '14:00' }
        ]);
        const [, totals] = hoursSheets(hoursFor(data, WEEK), 'today');
        const people = totals.rows.filter((r) => r[0] === 'Jordan Lee');
        expect(people).toHaveLength(2);
        // Nothing but the name says who a row is: no other column could tell them apart.
        expect(totals.columns.map((c) => c.header)).toEqual(['Teacher', 'Worked', 'Break', 'Beyond usual', 'As needed', 'Days worked', 'Breaks lost']);
    });

    test('3.2 7 h 05 m on three days: each day 7.08, the days add to 21.24, the total says 21.25', () => {
        // 7:00 to 14:35 with a 30-minute break is 7 h 05 m worked.
        const data = twoTeachers([{ id: 't-a', name: 'Ana Example', role: 'lead', active: true, end: '14:35' }]);
        const period = { from: MONDAY, to: WEDNESDAY };
        const [days, totals] = hoursSheets(hoursFor(data, period), 'today');
        const worked = days.rows.filter((r) => r[0] === 'Ana Example').map((r) => r[2]);
        expect(worked).toEqual([7.08, 7.08, 7.08]);
        expect(Math.round(worked.reduce((a, b) => a + b, 0) * 100) / 100).toBe(21.24);
        expect(totals.rows[0][1]).toBe(21.25);
    });

    test('3.3 a meeting over the break: worked goes up 30, break goes to 0, and the break is not marked lost', () => {
        const base = twoTeachers([{ id: 't-a', name: 'Ana Example', role: 'lead', active: true }]);
        const meeting = { id: 'm1', teacherId: 't-a', name: 'Staff meeting', repeats: 'dates', dates: [WEDNESDAY], start: '11:00', end: '11:30' };
        const [before] = dayHours(base, WEDNESDAY);
        const [after] = dayHours({ ...base, meetings: [meeting] }, WEDNESDAY);
        expect([before.worked, before.break, before.breakLost]).toEqual([450, 30, false]);
        expect([after.worked, after.break, after.breakLost]).toEqual([480, 0, false]);
    });
});
