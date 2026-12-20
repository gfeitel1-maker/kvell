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
    test('3.1 (fixed by T3) two people with the same name: each row carries their employee number, and with none the export says so', () => {
        const people = [
            { id: 't-a', name: 'Jordan Lee', role: 'lead', active: true, employeeNumber: '1042' },
            { id: 't-b', name: 'Jordan Lee', role: 'lead', active: true, end: '14:00', employeeNumber: '2210' }
        ];
        const [, totals] = hoursSheets(hoursFor(twoTeachers(people), WEEK), 'today');
        expect(totals.rows.filter((r) => r[0] === 'Jordan Lee').map((r) => r[1])).toEqual(['1042', '2210']);
        expect(totals.rows.flat()).not.toContain(expect.stringMatching(/^Two people are named/));
        const unnumbered = hoursSheets(hoursFor(twoTeachers(people.map((p) => ({ ...p, employeeNumber: undefined }))), WEEK), 'today')[1];
        expect(unnumbered.rows.flat()).toContain('Two people are named Jordan Lee: add an employee number on their teacher cards to tell them apart.');
    });

    test('3.2 (fixed by T2) 7 h 05 m on three days: each day 7:05 exactly, and the days add to the total', () => {
        // 7:00 to 14:35 with a 30-minute break is 7 h 05 m worked.
        const data = twoTeachers([{ id: 't-a', name: 'Ana Example', role: 'lead', active: true, end: '14:35' }]);
        const period = { from: MONDAY, to: WEDNESDAY };
        const [days, totals] = hoursSheets(hoursFor(data, period), 'today');
        const worked = days.rows.filter((r) => r[0] === 'Ana Example').map((r) => r[3]);
        expect(worked).toEqual([{ minutes: 425 }, { minutes: 425 }, { minutes: 425 }]);
        expect(totals.rows[0][2]).toEqual({ minutes: 3 * 425 });
    });

    test('3.3 (fixed by T4) a meeting over the break: worked goes up 30, break goes to 0, and the break is lost to the meeting', () => {
        const base = twoTeachers([{ id: 't-a', name: 'Ana Example', role: 'lead', active: true }]);
        const meeting = { id: 'm1', teacherId: 't-a', name: 'Staff meeting', repeats: 'dates', dates: [WEDNESDAY], start: '11:00', end: '11:30' };
        const [before] = dayHours(base, WEDNESDAY);
        const [after] = dayHours({ ...base, meetings: [meeting] }, WEDNESDAY);
        expect([before.worked, before.break, before.breakLost]).toEqual([450, 30, false]);
        expect([after.worked, after.break, after.breakLost, after.breakLostMinutes, after.breakLostTo]).toEqual([480, 0, true, 30, ['meeting']]);
    });
});
