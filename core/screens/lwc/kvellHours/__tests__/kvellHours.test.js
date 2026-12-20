// Hours for payroll (D199): pay periods, a period's hours, and the spreadsheet. Every name is invented.
import { periodOf, payPeriods, datesIn, hoursFor, hoursSheets, hoursCsv, hoursWords, payPeriodOf, NO_REASON, TIMES_NOTE, LOST_NOTE, lostTo, sameNameWarnings } from 'c/kvellHours';
import { smallCenter, MONDAY } from 'kvell-test/testCenters';

// Ana works Toddlers 7:00 to 3:00 with a break at 11:00, every weekday; Sam is a substitute with no usual week.
const center = (more = {}, centerMore = {}) => {
    const data = smallCenter();
    const days = [1, 2, 3, 4, 5];
    return {
        ...data,
        center: { ...data.center, absenceReasons: ['Sick', 'Vacation'], ...centerMore },
        teachers: [{ id: 't-ana', name: 'Ana Example', role: 'lead', active: true }, { id: 't-sam', name: 'Sam Example', role: 'substitute', active: true }],
        usualBlocks: days.flatMap((weekday) => [
            { id: `a${weekday}`, teacherId: 't-ana', kind: 'room', roomId: 'r-tod', weekday, start: '07:00', end: '15:00' },
            { id: `b${weekday}`, teacherId: 't-ana', kind: 'break', weekday, start: '11:00', end: '11:30' }
        ]),
        ...more
    };
};
const WEEK = { from: MONDAY, to: '2026-12-13' };
/** A time in the spreadsheet, exact to the minute. */
const m = (minutes) => ({ minutes });

describe('LEAVE-500 pay periods', () => {
    test('LEAVE-500 SETUP-500 a pay period is weekly unless the center says; each kind runs as Setup says', () => {
        expect(payPeriodOf({})).toBe('weekly');
        expect(payPeriodOf({ payPeriod: 'fortnight' })).toBe('weekly');
        expect(periodOf({ payPeriod: 'weekly', payPeriodFrom: '2026-11-30' }, '2026-12-09')).toEqual({ from: MONDAY, to: '2026-12-13' });
        expect(periodOf({ payPeriod: 'weekly', payPeriodFrom: '2027-01-03' }, '2026-12-09')).toEqual({ from: '2026-12-06', to: '2026-12-12' });
        expect(periodOf({ payPeriod: 'twoWeeks', payPeriodFrom: '2026-11-30' }, '2026-12-09')).toEqual({ from: '2026-11-30', to: '2026-12-13' });
        expect(periodOf({ payPeriod: 'twoWeeks', payPeriodFrom: '2026-11-30' }, '2026-12-14')).toEqual({ from: '2026-12-14', to: '2026-12-27' });
        expect(periodOf({ payPeriod: 'twiceMonthly' }, '2026-12-15')).toEqual({ from: '2026-12-01', to: '2026-12-15' });
        expect(periodOf({ payPeriod: 'twiceMonthly' }, '2027-02-16')).toEqual({ from: '2027-02-16', to: '2027-02-28' });
        expect(periodOf({ payPeriod: 'monthly' }, '2028-02-10')).toEqual({ from: '2028-02-01', to: '2028-02-29' });
        // With no first day, weeks run Monday to Sunday.
        expect(periodOf({ payPeriod: 'weekly' }, '2026-12-09')).toEqual({ from: MONDAY, to: '2026-12-13' });
    });

    test('LEAVE-500 the last complete period is offered first, then the one under way, then earlier ones', () => {
        const list = payPeriods({ payPeriod: 'twiceMonthly' }, '2026-12-18', 2);
        expect(list.map((p) => [p.from, p.to, p.label, p.current])).toEqual([
            ['2026-12-01', '2026-12-15', 'Dec 1 to 15, 2026', false],
            ['2026-12-16', '2026-12-31', 'Dec 16 to 31, 2026 (so far)', true],
            ['2026-11-16', '2026-11-30', 'Nov 16 to 30, 2026', false],
            ['2026-11-01', '2026-11-15', 'Nov 1 to 15, 2026', false]
        ]);
    });

    test('LEAVE-500 a pay period is at most 31 days', () => {
        expect(datesIn({ from: '2026-12-01', to: '2026-12-31' })).toHaveLength(31);
        expect(() => datesIn({ from: '2026-12-01', to: '2027-01-01' })).toThrow('A pay period is 1 to 31 days.');
        expect(() => datesIn({ from: '2026-12-02', to: '2026-12-01' })).toThrow('A pay period is 1 to 31 days.');
    });
});

describe('LEAVE-500 R60 a pay period\'s hours', () => {
    test('LEAVE-500 each person\'s days and totals, time out by its reason, people in name order', () => {
        const data = center({
            absences: [
                { id: 'ab1', teacherId: 't-ana', date: '2026-12-08', reason: 'Sick' },
                { id: 'ab2', teacherId: 't-ana', date: '2026-12-09', start: '07:00', end: '09:00', reason: '' }
            ],
            covers: [{ id: 'c1', teacherId: 't-sam', roomId: 'r-tod', date: '2026-12-08', start: '07:00', end: '15:00' }]
        });
        const hours = hoursFor(data, WEEK);
        expect(hours.reasons).toEqual(['Sick', NO_REASON]);
        expect(hours.totals).toEqual([
            { teacherId: 't-ana', name: 'Ana Example', employeeNumber: '', worked: 4 * 450 - 120, break: 4 * 30, timeOut: { Sick: 450, [NO_REASON]: 120 }, beyond: 0, asNeeded: 0, days: 4, breaksLost: 0, breakLostMinutes: 0 },
            { teacherId: 't-sam', name: 'Sam Example', employeeNumber: '', worked: 480, break: 0, timeOut: {}, beyond: 0, asNeeded: 480, days: 1, breaksLost: 0, breakLostMinutes: 0 }
        ]);
        expect(hours.days.filter((d) => d.teacherId === 't-ana').map((d) => [d.date, d.worked, d.timeOut])).toEqual([
            [MONDAY, 450, {}], ['2026-12-08', 0, { Sick: 450 }], ['2026-12-09', 330, { [NO_REASON]: 120 }], ['2026-12-10', 450, {}], ['2026-12-11', 450, {}]
        ]);
    });

    test('LEAVE-500 SETUP-500 breaks added to the totals add to worked only', () => {
        const hours = hoursFor(center({}, { breaksInTotals: true }), WEEK);
        expect(hours.totals[0]).toMatchObject({ worked: 5 * 480, break: 5 * 30 });
        expect(hours.days[0].worked).toBe(450);
    });

    test('LEAVE-500 R60 a break lost to a cover, a reason the center no longer lists, and records with parts missing', () => {
        const lost = hoursFor(center({ covers: [{ id: 'c1', teacherId: 't-ana', roomId: 'r-pre', date: MONDAY, start: '11:00', end: '11:30' }] }), WEEK);
        expect(lost.days[0]).toMatchObject({ date: MONDAY, breakLost: true, worked: 480, break: 0 });
        expect(lost.totals[0].breaksLost).toBe(1);
        const [days, totals] = hoursSheets(lost, 'now');
        expect(days.rows[0].slice(-2)).toEqual([m(30), 'Cover']);
        expect(totals.rows[0].slice(-2)).toEqual([1, m(30)]);
        // Ana out for a reason taken off the center's list; Sam out for none: each a column, and 0 for the other person.
        const both = center({
            absences: [
                { id: 'ab1', teacherId: 't-ana', date: '2026-12-08', reason: 'Jury duty' },
                { id: 'ab2', teacherId: 't-ana', date: '2026-12-09', reason: 'Sick' }
            ],
            usualBlocks: [
                { id: 'a2', teacherId: 't-ana', kind: 'room', roomId: 'r-tod', weekday: 2, start: '07:00', end: '15:00' },
                { id: 'a3', teacherId: 't-ana', kind: 'room', roomId: 'r-tod', weekday: 3, start: '07:00', end: '15:00' },
                { id: 's1', teacherId: 't-sam', kind: 'room', roomId: 'r-pre', weekday: 1, start: '09:00', end: '10:00' }
            ]
        }, { absenceReasons: undefined });
        const hours = hoursFor(both, WEEK);
        expect(hours.reasons).toEqual(['Jury duty', 'Sick']);
        expect(hours.totals.map((t) => [t.name, t.timeOut])).toEqual([['Ana Example', { 'Jury duty': 480, Sick: 480 }], ['Sam Example', {}]]);
        const [, sheet] = hoursSheets(hours, 'now');
        expect(sheet.rows[1]).toEqual(['Sam Example', '', m(60), m(0), m(0), m(0), m(0), m(0), 1, 0, m(0)]);
        // No absences held, and a person with no name.
        const bare = center({ absences: undefined, teachers: [{ id: 't-ana', role: 'lead', active: true }] });
        expect(hoursFor(bare, WEEK).totals.map((t) => [t.name, t.days])).toEqual([['', 5]]);
    });

    test('LEAVE-500 LEAVE-501 R60 a break lost to a meeting, part of one to a cover, said by what took it (D230)', () => {
        const lost = hoursFor(center({
            meetings: [{ id: 'm1', teacherId: 't-ana', name: 'Staff meeting', repeats: 'dates', dates: [MONDAY], start: '11:00', end: '11:30' }],
            covers: [{ id: 'c1', teacherId: 't-ana', roomId: 'r-pre', date: '2026-12-08', start: '11:20', end: '11:30' }]
        }), WEEK);
        expect(lost.days.slice(0, 2).map((d) => [d.date, d.breakLostMinutes, d.breakLostTo])).toEqual([[MONDAY, 30, ['meeting']], ['2026-12-08', 10, ['cover']]]);
        expect(lost.totals[0]).toMatchObject({ breaksLost: 2, breakLostMinutes: 40 });
        const [days, totals] = hoursSheets(lost, 'now');
        expect(days.rows.slice(0, 2).map((r) => r.slice(-2))).toEqual([[m(30), 'Meeting'], [m(10), 'Cover']]);
        expect(totals.rows[0].slice(-2)).toEqual([2, m(40)]);
        expect([lostTo([]), lostTo(['cover']), lostTo(['meeting']), lostTo(['cover', 'meeting'])]).toEqual(['', 'Cover', 'Meeting', 'Cover, meeting']);
    });

    test('LEAVE-500 LEAVE-501 TEACH-666 two people with the same name: their employee numbers tell them apart; without them Kvell says so (D230)', () => {
        const jordans = (a, b) => center({
            teachers: [
                { id: 't-ana', name: 'Jordan Lee', role: 'lead', active: true, employeeNumber: a },
                { id: 't-sam', name: ' Jordan Lee ', role: 'substitute', active: true, employeeNumber: b }
            ],
            covers: [{ id: 'c1', teacherId: 't-sam', roomId: 'r-pre', date: MONDAY, start: '09:00', end: '10:00' }]
        });
        const told = hoursFor(jordans(' 7 ', '12'), WEEK);
        expect(told.sameNames).toEqual([]);
        expect(told.totals.map((t) => t.employeeNumber).sort()).toEqual(['12', '7']);
        const [days, totals] = hoursSheets(told, 'now');
        expect(days.rows.filter((r) => r[1] === '7')).toHaveLength(5);
        expect(totals.rows.slice(0, 2).map((r) => r[1]).sort()).toEqual(['12', '7']);
        // One of them has no number: the sheets, the .csv and the warning words say so, by name.
        const untold = hoursFor(jordans('7', ''), WEEK);
        expect(untold.sameNames).toEqual([{ name: 'Jordan Lee', count: 2 }]);
        const warning = 'Two people are named Jordan Lee: add an employee number on their staff cards to tell them apart.';
        expect(sameNameWarnings(untold.sameNames, 'Staff')).toEqual([warning]);
        const [d2, t2] = hoursSheets(untold, 'now', 'Staff');
        expect(d2.rows.flat()).toContain(warning);
        expect(t2.rows.flat()).toContain(warning);
        expect(hoursCsv(untold, 'now', 'Staff').split('\r\n')).toContain(warning);
        // Different names, or nobody with hours sharing one: nothing to say.
        expect(hoursFor(center(), WEEK).sameNames).toEqual([]);
        // Three share it: said as three. Names left blank aren't a shared name.
        expect(sameNameWarnings([{ name: 'Jordan Lee', count: 3 }])[0]).toMatch(/^Three people are named Jordan Lee: add an employee number on their teacher cards/);
        const blank = center({ teachers: [{ id: 't-ana', name: '', role: 'lead', active: true }, { id: 't-sam', name: ' ', role: 'substitute', active: true }], covers: [{ id: 'c1', teacherId: 't-sam', roomId: 'r-pre', date: MONDAY, start: '09:00', end: '10:00' }] });
        expect(hoursFor(blank, WEEK).sameNames).toEqual([]);
    });

    test('LEAVE-500 minutes as a person reads them', () => {
        expect([hoursWords(0), hoursWords(45), hoursWords(60), hoursWords(450), hoursWords(425)]).toEqual(['0', '45 min', '1 h', '7 h 30 min', '7 h 5 min']);
    });
});

describe('LEAVE-501 the spreadsheet', () => {
    const data = center({ absences: [{ id: 'ab1', teacherId: 't-ana', date: '2026-12-08', start: '07:00', end: '11:00', reason: 'Sick' }] });

    test('LEAVE-501 a Days sheet and a Totals sheet, times exact to the minute, each saying when it was pulled', () => {
        const [days, totals] = hoursSheets(hoursFor(data, WEEK), 'Dec 14, 2026 at 9:00 AM');
        expect([days.name, totals.name]).toEqual(['Days', 'Totals']);
        expect(days.columns.map((c) => c.header)).toEqual(['Teacher', 'Employee number', 'Date', 'Worked', 'Break', 'Time out: Sick', 'Usual', 'Beyond usual', 'As needed', 'Break lost', 'Break lost to']);
        expect(days.rows[1]).toEqual(['Ana Example', '', 'Tue, Dec 8, 2026', m(210), m(30), m(240), m(450), m(0), m(0), m(0), '']);
        expect(days.rows.slice(-3, -1)).toEqual([[TIMES_NOTE], [LOST_NOTE]]);
        expect(days.rows.at(-1)?.[0]).toBe("Hours for Dec 7 to 13, 2026, pulled Dec 14, 2026 at 9:00 AM. Worked out from Kvell's records as they stood then; a later change to a day changes its hours.");
        expect(totals.columns.map((c) => c.header)).toEqual(['Teacher', 'Employee number', 'Worked', 'Break', 'Time out: Sick', 'Beyond usual', 'As needed', 'Days worked', 'Breaks lost', 'Break time lost']);
        expect(totals.rows[0]).toEqual(['Ana Example', '', m(2010), m(150), m(240), m(0), m(0), 5, 0, m(0)]);
        expect(totals.rows.slice(-3, -1)).toEqual([[TIMES_NOTE], [LOST_NOTE]]);
        expect(totals.rows.at(-1)?.[0]).toMatch(/^Hours for Dec 7 to 13, 2026, pulled Dec 14, 2026 at 9:00 AM\./);
        // In the center's word for a teacher.
        expect(hoursSheets(hoursFor(data, WEEK), 'now', 'Staff')[0].columns[0].header).toBe('Staff');
        // Breaks added: the Totals sheet says so.
        expect(hoursSheets(hoursFor(center({}, { breaksInTotals: true }), WEEK), 'now')[1].columns[2].header).toBe('Worked, breaks added');
    });

    test('LEAVE-501 the days add up to the totals exactly: 7 h 05 m on every day of a 31-day period, a break lost, time out', () => {
        // 7:00 to 2:35 with a 30-minute break is 7 h 05 m; on Dec 9 an absence takes 1 h 15 m, on Dec 10 a cover the break.
        const odd = center({
            usualBlocks: [1, 2, 3, 4, 5, 6, 7].flatMap((weekday) => [
                { id: `a${weekday}`, teacherId: 't-ana', kind: 'room', roomId: 'r-tod', weekday, start: '07:00', end: '14:35' },
                { id: `b${weekday}`, teacherId: 't-ana', kind: 'break', weekday, start: '11:00', end: '11:30' }
            ]),
            absences: [{ id: 'ab1', teacherId: 't-ana', date: '2026-12-09', start: '07:00', end: '08:15', reason: 'Sick' }],
            covers: [{ id: 'c1', teacherId: 't-ana', roomId: 'r-pre', date: '2026-12-10', start: '11:00', end: '11:30' }]
        }, { openWeekdays: [1, 2, 3, 4, 5, 6, 7] });
        const month = { from: '2026-12-01', to: '2026-12-31' };
        const [days, totals] = hoursSheets(hoursFor(odd, month), 'now');
        const ana = days.rows.filter((r) => r[0] === 'Ana Example');
        expect(ana).toHaveLength(31);
        for (const col of [3, 4, 5]) {
            const sum = ana.reduce((a, r) => a + /** @type {{ minutes: number }} */ (r[col]).minutes, 0);
            expect(m(sum)).toEqual(totals.rows[0][col - 1]);
        }
        expect(totals.rows[0].slice(2, 5)).toEqual([m(31 * 425 - 75 + 30), m(30 * 30), m(75)]);
        // The .csv's minutes add up to the same.
        const lines = hoursCsv(hoursFor(odd, month), 'now').split('\r\n');
        expect(lines[0]).toBe('Teacher,Employee number,Date,Worked (minutes),Break (minutes),Time out: Sick (minutes),Usual (minutes),Beyond usual (minutes),As needed (minutes),Break lost (minutes),Break lost to');
        // Each day's line ends with its cells after the quoted date (which holds a comma): worked is the first.
        const worked = lines.slice(1, 32).map((line) => Number(line.slice(line.lastIndexOf('"') + 2).split(',')[0]));
        expect(worked.reduce((a, b) => a + b, 0)).toBe(31 * 425 - 75 + 30);
        expect(lines.slice(32, 34)).toEqual(['', expect.stringMatching(/^"Hours for Dec 1 to 31, 2026, pulled now\./)]);
    });

    test('LEAVE-501 a .csv of the days, a cell that could be read as a formula kept as text (an apostrophe first)', () => {
        const odd = center({ teachers: [{ id: 't-ana', name: '=Ana, "the" Example', role: 'lead', active: true }] });
        const lines = hoursCsv(hoursFor(odd, WEEK), 'now').split('\r\n');
        expect(lines[0]).toBe('Teacher,Employee number,Date,Worked (minutes),Break (minutes),Usual (minutes),Beyond usual (minutes),As needed (minutes),Break lost (minutes),Break lost to');
        expect(lines[1]).toBe('"\'=Ana, ""the"" Example",,"Mon, Dec 7, 2026",450,30,450,0,0,0,');
        const tab = center({ teachers: [{ id: 't-ana', name: '\t=1+1', role: 'lead', active: true }] });
        expect(hoursCsv(hoursFor(tab, WEEK), 'now').split('\r\n')[1].startsWith("'\t=1+1,")).toBe(true);
        expect(lines.at(-1)).toMatch(/^"?Hours for Dec 7 to 13, 2026, pulled now\./);
    });
});
