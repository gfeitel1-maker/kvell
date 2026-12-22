// TEACH-671 (D282): two people whose details were erased stay two wherever they are shown. Every name is invented.
// Each was inactive from Dec 9, after the week shown, so their past days still count (R5).
import { createElement } from 'lwc';
import { hoursFor, hoursSheets, hoursCsv } from 'c/kvellHours';
import KvellPayrollHours from 'c/kvellPayrollHours';
import { daySheet } from 'c/kvellPrintDay';
import { smallCenter, MONDAY } from 'kvell-test/testCenters';
import { flush, resetPage } from 'kvell-test/testSupport';

const WEEK = { from: MONDAY, to: '2026-12-13' };
const former = (id) => ({ id, name: 'Former teacher', role: 'assistant', active: true, inactiveFrom: '2026-12-09', erased: true, employeeNumber: null });
const center = () => {
    const data = smallCenter();
    return {
        ...data,
        center: { ...data.center, timeZone: 'America/New_York', absenceReasons: ['Sick'], payrollHours: true, payPeriod: 'weekly', payPeriodFrom: '2026-11-30' },
        teachers: [...data.teachers, former('t-gone1'), former('t-gone2')],
        usualBlocks: [
            ...data.usualBlocks,
            { id: 'g1', teacherId: 't-gone1', kind: 'onShift', weekday: 1, start: '07:00', end: '12:00' },
            { id: 'g2', teacherId: 't-gone2', kind: 'onShift', weekday: 1, start: '12:00', end: '18:00' }
        ],
        covers: [
            { id: 'c1', teacherId: 't-gone1', roomId: 'r-pre', date: MONDAY, start: '09:00', end: '10:00' },
            { id: 'c2', teacherId: 't-gone2', roomId: 'r-pre', date: MONDAY, start: '13:00', end: '14:00' }
        ]
    };
};

afterEach(() => resetPage());

describe('TEACH-671 two people erased stay two, each "Former teacher" with a blank ID number', () => {
    test('TEACH-671 LEAVE-500 LEAVE-501 the hours keep a row each, in the totals, the days, the spreadsheet and the .csv', () => {
        const hours = hoursFor(center(), WEEK);
        const gone = hours.totals.filter((t) => t.name === 'Former teacher');
        expect(gone.map((t) => [t.teacherId, t.employeeNumber])).toEqual([['t-gone1', ''], ['t-gone2', '']]);
        const [days, totals] = hoursSheets(hours, 'now');
        expect(totals.rows.filter((r) => r[0] === 'Former teacher').map((r) => r[1])).toEqual(['', '']);
        expect(days.rows.filter((r) => r[0] === 'Former teacher' && r[2] === 'Mon, Dec 7, 2026')).toHaveLength(2);
        expect(hoursCsv(hours, 'now').split('\r\n').filter((l) => l.startsWith('Former teacher,,"Mon, Dec 7, 2026"'))).toHaveLength(2);
    });

    test('TEACH-671 LEAVE-500 the Hours tab shows a row each, never one for the name', async () => {
        const el = createElement('c-kvell-payroll-hours', { is: KvellPayrollHours });
        el.data = center();
        el.today = '2026-12-18';
        document.body.appendChild(el);
        await flush();
        const rows = [...el.shadowRoot.querySelectorAll('[data-table="totals"] tbody tr')].filter((r) => r.textContent.includes('Former teacher'));
        expect(rows.map((r) => r.dataset.id)).toEqual(['t-gone1', 't-gone2']);
    });

    test('TEACH-671 PRINT a printed day names each person covering, two people erased named twice', () => {
        const sheet = daySheet(center(), MONDAY);
        expect(sheet.rooms.find((r) => r.id === 'r-pre').today).toMatch(/; covering: Former teacher, Former teacher$/);
        expect(sheet.covers.map((c) => c.text)).toEqual(['Former teacher in Pre-K, 9:00 AM to 10:00 AM', 'Former teacher in Pre-K, 1:00 PM to 2:00 PM']);
    });
});
