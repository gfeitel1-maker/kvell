import { createElement } from 'lwc';
import KvellPayrollHours from 'c/kvellPayrollHours';
import { hoursFor, hoursSheets, hoursCsv } from 'c/kvellHours';
import { smallCenter, MONDAY } from 'kvell-test/testCenters';
import { flush, resetPage } from 'kvell-test/testSupport';

// Hours planned while someone wasn't available (R60, R61). Ana works Toddlers 7:00 to 3:00 on weekdays; every name is invented.
const HEAD = 'Planned while not available';
const WEEK = { from: MONDAY, to: '2026-12-13' };
const center = (more = {}) => {
    const data = smallCenter();
    return {
        ...data,
        center: { ...data.center, timeZone: 'America/New_York', payrollHours: true, payPeriod: 'weekly', payPeriodFrom: '2026-11-30' },
        teachers: [{ id: 't-ana', name: 'Ana Example', role: 'lead', active: true }],
        usualBlocks: [1, 2, 3, 4, 5].map((weekday) => ({ id: `a${weekday}`, teacherId: 't-ana', kind: 'room', roomId: 'r-tod', weekday, start: '07:00', end: '15:00' })),
        absences: [],
        ...more
    };
};
const notHere = [{ teacherId: 't-ana', date: MONDAY, start: '13:00', end: '16:00' }];
const texts = (el, sel) => [...el.shadowRoot.querySelectorAll(sel)].map((n) => n.textContent.replace(/\s+/g, ' ').trim());

async function render(data) {
    const el = createElement('c-kvell-payroll-hours', { is: KvellPayrollHours });
    Object.assign(el, { data, today: '2026-12-18' });
    document.body.appendChild(el);
    await flush();
    return el;
}

afterEach(() => {
    resetPage();
});

test('LEAVE-820 the time isn\'t worked, and has a column of its own in the tables and the files', async () => {
    const hours = hoursFor(center({ notHere }), WEEK);
    expect([hours.anyAway, hours.totals[0].worked, hours.totals[0].plannedAway]).toEqual([true, 38 * 60, 120]);
    expect(JSON.stringify(hoursSheets(hours, {}))).toContain(HEAD);
    expect(hoursCsv(hours, {})).toContain(HEAD);
    const el = await render(center({ notHere }));
    const at = texts(el, '[data-table="totals"] thead th').indexOf(HEAD);
    expect(at).toBe(texts(el, '[data-table="totals"] thead th').indexOf('As needed') + 1);
    const cells = [...el.shadowRoot.querySelector('[data-table="totals"] tbody tr').children].map((c) => c.textContent.trim());
    expect(cells[at]).toBe('2 h');
    el.shadowRoot.querySelector('[data-action="open"]').click();
    await flush();
    expect(texts(el, 'thead th').filter((t) => t === HEAD)).toHaveLength(2);
});

test('LEAVE-820 with no such time there is no column anywhere, a person not planned then included', async () => {
    const saturday = [{ teacherId: 't-ana', date: '2026-12-12', start: '00:00', end: '24:00' }];
    for (const data of [center(), center({ notHere: saturday })]) {
        const hours = hoursFor(data, WEEK);
        expect(hours.anyAway).toBe(false);
        expect(JSON.stringify(hoursSheets(hours, {})) + hoursCsv(hours, {})).not.toContain(HEAD);
        expect(texts(await render(data), 'thead th')).not.toContain(HEAD);
        resetPage();
    }
});
