// D199: the Hours tab itself (LEAVE-500, LEAVE-501), its edges. Every name is invented.
import { createElement } from 'lwc';
import KvellPayrollHours from 'c/kvellPayrollHours';
import { smallCenter } from 'kvell-test/testCenters';
import { flush, resetPage } from 'kvell-test/testSupport';

const FRIDAY = '2026-12-18';

// Ana works Toddlers 7:00 to 3:00 with a break at 11:00 every weekday.
function center(more = {}, centerMore = {}) {
    const data = smallCenter();
    return {
        ...data,
        center: { ...data.center, timeZone: 'America/New_York', absenceReasons: ['Sick'], payrollHours: true, payPeriod: 'weekly', payPeriodFrom: '2026-11-30', ...centerMore },
        teachers: [{ id: 't-ana', name: 'Ana Example', role: 'lead', active: true }],
        usualBlocks: [1, 2, 3, 4, 5].flatMap((weekday) => [
            { id: `a${weekday}`, teacherId: 't-ana', kind: 'room', roomId: 'r-tod', weekday, start: '07:00', end: '15:00' },
            { id: `b${weekday}`, teacherId: 't-ana', kind: 'break', weekday, start: '11:00', end: '11:30' }
        ]),
        absences: [],
        ...more
    };
}
function render(data, today = FRIDAY) {
    const el = createElement('c-kvell-payroll-hours', { is: KvellPayrollHours });
    el.data = data;
    el.today = today;
    document.body.appendChild(el);
    return el;
}
const $ = (el, sel) => el.shadowRoot.querySelector(sel);
const $$ = (el, sel) => [...el.shadowRoot.querySelectorAll(sel)];
const text = (node) => node.textContent.replace(/\s+/g, ' ').trim();

afterEach(() => {
    resetPage();
    jest.restoreAllMocks();
});

describe('LEAVE-500 the Hours tab', () => {
    test('LEAVE-500 with no day to count from, it offers no period and says nothing', async () => {
        const el = render(center(), null);
        await flush();
        expect($$(el, 'select[data-field="period"] option')).toHaveLength(0);
        expect(text($(el, '[role="status"]'))).toBe('');
        expect($(el, '[data-table="totals"]')).toBeNull();
    });

    test('LEAVE-500 nobody with hours says so; hours that can\'t be worked out say where to look', async () => {
        const el = render(center({ teachers: [], usualBlocks: [] }));
        await flush();
        expect(text($(el, '[role="status"]'))).toBe('Nobody has hours in this pay period.');
        el.data = center({}, { openTime: 'late' });
        await flush();
        expect(text($(el, '[role="status"]'))).toBe("The hours for these dates can't be worked out. Check the center's hours in Setup.");
    });

    test('LEAVE-500 R10 a person opens to their days, a lost break noted, and closes again', async () => {
        const el = render(center({ covers: [{ id: 'c1', teacherId: 't-ana', roomId: 'r-pre', date: '2026-12-07', start: '11:00', end: '11:30' }] }));
        await flush();
        const name = $(el, '[data-action="open"]');
        name.click();
        await flush();
        expect(name.getAttribute('aria-expanded')).toBe('true');
        expect(text($$(el, '[data-table="days"] tbody tr')[0])).toContain('Break lost (30 min) to a cover');
        name.click();
        await flush();
        expect($(el, '[data-table="days"]')).toBeNull();
        expect(name.getAttribute('aria-expanded')).toBe('false');
    });

    test('LEAVE-500 R44 a break lost to a meeting and a cover is noted with both (D230)', async () => {
        const el = render(center({
            meetings: [{ id: 'm1', teacherId: 't-ana', name: 'Staff meeting', repeats: 'dates', dates: ['2026-12-07'], start: '11:00', end: '11:10' }],
            covers: [{ id: 'c1', teacherId: 't-ana', roomId: 'r-pre', date: '2026-12-07', start: '11:20', end: '11:30' }]
        }));
        await flush();
        $(el, '[data-action="open"]').click();
        await flush();
        expect(text($$(el, '[data-table="days"] tbody tr')[0])).toContain('Break lost (20 min) to a cover and a meeting');
    });

    test('LEAVE-500 DATA-63 the ID number has its own column always, and two people with one name keep their own rows, with no warning (D235, D280)', async () => {
        const blocks = ['t-ana', 't-two'].flatMap((t) => [1, 2, 3, 4, 5].map((weekday) => ({ id: t + weekday, teacherId: t, kind: 'room', roomId: 'r-tod', weekday, start: '07:00', end: '15:00' })));
        const two = (a, b) => center({
            teachers: [
                { id: 't-ana', name: 'Jordan Lee', role: 'lead', active: true, employeeNumber: a },
                { id: 't-two', name: 'Jordan Lee', role: 'lead', active: true, employeeNumber: b }
            ],
            usualBlocks: blocks
        });
        const told = render(two('1042', '2210'));
        await flush();
        expect($$(told, '[data-table="totals"] thead th').map(text)).toContain('ID number');
        expect($$(told, '[data-table="totals"] thead th').map(text)).not.toContain('Employee number');
        expect($$(told, '[data-table="totals"] tbody tr').map((r) => text(r.querySelectorAll('td')[0])).sort()).toEqual(['1042', '2210']);
        expect($$(told, '[data-note="same-name"]')).toHaveLength(0);
        resetPage();
        // Even with no number held the column is there, and no warning is said.
        const untold = render(two(undefined, undefined));
        await flush();
        expect($$(untold, '[data-table="totals"] thead th').map(text)).toContain('ID number');
        expect($$(untold, '[data-table="totals"] tbody tr')).toHaveLength(2);
        expect($$(untold, '[data-note="same-name"]')).toHaveLength(0);
    });

    test('LEAVE-500 dates dropped by a later read are asked for again', async () => {
        const el = render(center());
        const asked = [];
        el.addEventListener('needdata', (e) => asked.push(e.detail));
        await flush();
        el.data = { ...center(), range: { from: '2026-12-14', to: '2027-01-18' } };
        await flush();
        el.data = { ...center(), range: { from: '2026-12-14', to: '2027-01-17' } };
        await flush();
        expect(asked).toEqual([{ date: '2026-12-07', to: '2026-12-13' }]);
        el.data = center();
        await flush();
        el.data = { ...center(), range: { from: '2026-12-14', to: '2027-01-18' } };
        await flush();
        expect(asked).toHaveLength(2);
    });
});

describe('LEAVE-501 the files', () => {
    test('LEAVE-501 a center with no time zone saved still downloads, pulled at this computer\'s time', async () => {
        const el = render(center({}, { timeZone: null }));
        await flush();
        const saved = [];
        jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function save() {
            saved.push(this.download);
        });
        $(el, '[data-action="download-csv"]').click();
        await flush();
        expect(saved).toEqual(['Hours 2026-12-07 to 2026-12-13.csv']);
    });
});
