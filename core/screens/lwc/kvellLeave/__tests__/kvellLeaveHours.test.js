// D199: hours for payroll on Time off (LEAVE-500 to LEAVE-502). Every name is invented.
import { smallCenter, MONDAY } from 'kvell-test/testCenters';
import { flush, resetPage } from 'kvell-test/testSupport';
import { render, $, $$, text, click } from './leaveKit';

const FRIDAY = '2026-12-18';

// Ana works Toddlers 7:00 to 3:00 with a break at 11:00 every weekday; out sick on Tuesday the 8th.
function center(more = {}) {
    const data = smallCenter();
    return {
        ...data,
        center: { ...data.center, timeZone: 'America/New_York', absenceReasons: ['Sick'], payrollHours: true, payPeriod: 'weekly', payPeriodFrom: '2026-11-30', ...more },
        teachers: [{ id: 't-ana', name: 'Ana Example', role: 'lead', active: true }],
        usualBlocks: [1, 2, 3, 4, 5].flatMap((weekday) => [
            { id: `a${weekday}`, teacherId: 't-ana', kind: 'room', roomId: 'r-tod', weekday, start: '07:00', end: '15:00' },
            { id: `b${weekday}`, teacherId: 't-ana', kind: 'break', weekday, start: '11:00', end: '11:30' }
        ]),
        absences: [{ id: 'ab1', teacherId: 't-ana', date: '2026-12-08', reason: 'Sick' }],
        requests: [],
        messages: []
    };
}
const hoursPart = (el) => $(el, 'c-kvell-payroll-hours');
const inHours = (el, sel) => hoursPart(el).shadowRoot.querySelector(sel);
const allInHours = (el, sel) => [...hoursPart(el).shadowRoot.querySelectorAll(sel)];

afterEach(() => {
    resetPage();
    jest.restoreAllMocks();
});

describe('LEAVE-500 hours for payroll on Time off', () => {
    test('LEAVE-500 SETUP-500 no Hours tab while the center has them off', () => {
        const el = render(center({ payrollHours: false }), FRIDAY);
        expect($$(el, '[role="tab"]').map((t) => t.dataset.tab)).toEqual(['new', 'setAside', 'done', 'absences']);
    });

    test('LEAVE-500 ACCESS-7 the last complete pay period first; each person\'s totals, time out by its reason; a person opens to their days', async () => {
        const el = render(center(), FRIDAY);
        const tab = $(el, '[role="tab"][data-tab="hours"]');
        expect([text(tab), tab.getAttribute('aria-label')]).toEqual(['Hours', 'Hours for payroll']);
        await click(el, '[data-tab="hours"]');
        expect($(el, '[role="tabpanel"]').getAttribute('aria-labelledby')).toBe($(el, '[role="tab"][data-tab="hours"]').id);
        const list = inHours(el, 'select[data-field="period"]');
        expect([...list.options].map((o) => o.textContent).slice(0, 3)).toEqual(['Dec 7 to 13, 2026', 'Dec 14 to 20, 2026 (so far)', 'Nov 30 to Dec 6, 2026']);
        expect(list.value).toBe(MONDAY);
        expect(allInHours(el, '[data-table="totals"] thead th').map(text)).toEqual(['Teacher', 'ID number', 'Worked', 'Break', 'Time out: Sick', 'Beyond usual', 'As needed', 'Days']);
        expect(allInHours(el, '[data-table="totals"] tbody th, [data-table="totals"] tbody td').map(text)).toEqual(['Ana Example', '', '30 h', '2 h', '7 h 30 min', '0', '0', '4']);
        inHours(el, '[data-action="open"]').click();
        await flush();
        expect(text(inHours(el, '[data-heading="days"]'))).toBe("Ana Example's days");
        expect(allInHours(el, '[data-table="days"] tbody tr').map((r) => text(r.querySelector('th')))).toEqual(['Mon, Dec 7', 'Tue, Dec 8', 'Wed, Dec 9', 'Thu, Dec 10', 'Fri, Dec 11']);
        // Another period chosen.
        list.value = '2026-11-30';
        list.dispatchEvent(new CustomEvent('change'));
        await flush();
        expect(allInHours(el, '[data-table="totals"] tbody th, [data-table="totals"] tbody td').map(text)).toEqual(['Ana Example', '', '37 h 30 min', '2 h 30 min', '0', '0', '5']);
    });

    test('LEAVE-500 the pay period under way runs to today only, and says so', async () => {
        const el = render(center(), '2026-12-16');
        await click(el, '[data-tab="hours"]');
        const list = inHours(el, 'select[data-field="period"]');
        list.value = '2026-12-14';
        list.dispatchEvent(new CustomEvent('change'));
        await flush();
        expect(text(inHours(el, '[data-note="what"]'))).toMatch(/^This pay period is under way: its hours run to today, Wed, Dec 16, as planned\./);
        expect(allInHours(el, '[data-table="totals"] tbody th, [data-table="totals"] tbody td').map(text)).toEqual(['Ana Example', '', '22 h 30 min', '1 h 30 min', '0', '0', '3']);
    });

    test('LEAVE-500 SETUP-500 turned off elsewhere while open: the tab goes and the requests show', async () => {
        const el = render(center(), FRIDAY);
        await click(el, '[data-tab="hours"]');
        el.data = center({ payrollHours: false });
        await flush();
        expect(hoursPart(el)).toBeNull();
        expect($(el, '[role="tab"][aria-selected="true"]').dataset.tab).toBe('new');
        expect($(el, '[data-section="requests"]')).not.toBeNull();
    });

    test('LEAVE-500 SETUP-500 breaks added to the totals: the worked column says so', async () => {
        const el = render(center({ breaksInTotals: true }), FRIDAY);
        await click(el, '[data-tab="hours"]');
        expect(allInHours(el, '[data-table="totals"] thead th').map(text)[2]).toBe('Worked, breaks added');
        expect(allInHours(el, '[data-table="totals"] tbody th, [data-table="totals"] tbody td').map(text)[2]).toBe('32 h');
    });

    test('LEAVE-500 dates not held are asked for, once, and the hours wait for them', async () => {
        const el = render({ ...center(), range: { from: '2026-12-14', to: '2027-01-18' } }, FRIDAY);
        const asked = [];
        el.addEventListener('needdata', (e) => asked.push(e.detail));
        await click(el, '[data-tab="hours"]');
        await flush();
        expect(asked).toEqual([{ date: MONDAY, to: '2026-12-13' }]);
        expect(text(inHours(el, '[role="status"]'))).toBe('Reading the records for these dates…');
        expect(inHours(el, '[data-action="download"]')).toBeNull();
    });
});

describe('LEAVE-501 the spreadsheet', () => {
    test('LEAVE-501 Download spreadsheet saves an .xlsx and Download .csv a .csv, named for the period', async () => {
        const el = render(center(), FRIDAY);
        await click(el, '[data-tab="hours"]');
        const saved = [];
        jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function save() {
            saved.push([this.download, this.href.slice(0, this.href.indexOf(','))]);
        });
        inHours(el, '[data-action="download"]').click();
        await flush();
        inHours(el, '[data-action="download-csv"]').click();
        await flush();
        expect(saved).toEqual([
            ['Hours 2026-12-07 to 2026-12-13.xlsx', 'data:application/vnd.openxmlformats-officedocument.spreadsheetml.sheet;base64'],
            ['Hours 2026-12-07 to 2026-12-13.csv', 'data:text/csv;charset=utf-8']
        ]);
        expect(text(inHours(el, '[role="status"]'))).toBe('The .csv is downloading.');
    });
});
