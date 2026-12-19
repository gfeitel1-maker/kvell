import { createElement } from 'lwc';
import KvellSetup from 'c/kvellSetup';
import { describeChange } from 'c/kvellChangeWords';
import { smallCenter, MONDAY } from 'kvell-test/testCenters';
import { flush, saves, resetPage } from 'kvell-test/testSupport';

// D199: hours for payroll in Setup, The center (SETUP-500). Every name is invented.
function center(extra = {}) {
    const data = smallCenter();
    data.center = { ...data.center, id: 'ctr', name: 'Maple Street', timeZone: 'America/New_York', absenceReasons: [], specialDays: [], ...extra };
    return data;
}

function render(data = center()) {
    const el = createElement('c-kvell-setup', { is: KvellSetup });
    el.data = data;
    el.today = MONDAY;
    document.body.appendChild(el);
    return el;
}

const $ = (el, selector) => el.shadowRoot.querySelector(selector);
const tick = async (el, field, checked) => {
    const box = $(el, `input[data-field="${field}"]`);
    box.checked = checked;
    box.dispatchEvent(new CustomEvent('change'));
    await flush();
};
const choose = async (el, selector, value) => {
    const box = $(el, selector);
    box.value = value;
    box.dispatchEvent(new CustomEvent('change'));
    await flush();
};

afterEach(() => {
    resetPage();
});

describe('SETUP-500 hours for payroll, set in The center', () => {
    test('SETUP-500 off by default: only the tick and what it does show', () => {
        const el = render();
        expect($(el, 'input[data-field="payrollHours"]').checked).toBe(false);
        expect($(el, '.payroll legend').textContent).toBe('Hours for payroll');
        expect($(el, '[id^="payroll-hint"]').textContent).toBe("Turned on, Time off shows each person's hours for a pay period, worked out from the schedule, covers and time off, and downloads them as a spreadsheet. Kvell never works out pay.");
        expect([$(el, 'select[data-field="payPeriod"]'), $(el, 'input[data-field="breaksInTotals"]')]).toEqual([null, null]);
    });

    test('SETUP-500 turned on: weekly asks the first day of a pay period before it saves; then all of it saves with the center', async () => {
        const el = render();
        const saved = saves(el);
        await tick(el, 'payrollHours', true);
        expect(saved()).toEqual([]);
        const list = $(el, 'select[data-field="payPeriod"]');
        expect([...list.options].map((o) => [o.value, o.textContent])).toEqual([
            ['weekly', 'Weekly'],
            ['twoWeeks', 'Every two weeks'],
            ['twiceMonthly', 'Twice a month (the 1st to the 15th, the 16th to the end)'],
            ['monthly', 'Monthly']
        ]);
        expect(list.value).toBe('weekly');
        expect($(el, '[id^="payPeriodFrom-error"]').textContent).toBe('Choose the first day of any one pay period.');
        await choose(el, 'input[data-field="payPeriodFrom"]', '2026-11-30');
        const [change] = saved();
        expect(change.record).toMatchObject({ id: 'ctr', payrollHours: true, payPeriodFrom: '2026-11-30' });
        expect('payPeriod' in change.record).toBe(false);
        expect(describeChange(change, center()).label).toBe('Turned on hours for payroll');
    });

    test('SETUP-500 twice a month and monthly need no first day; breaks added to the totals is its own tick', async () => {
        const el = render(center({ payrollHours: true, payPeriod: 'weekly', payPeriodFrom: '2026-11-30' }));
        const saved = saves(el);
        await choose(el, 'select[data-field="payPeriod"]', 'twiceMonthly');
        expect($(el, 'input[data-field="payPeriodFrom"]')).toBeNull();
        expect(saved()[0].record).toMatchObject({ payPeriod: 'twiceMonthly' });
        expect(describeChange(saved()[0], center({ payrollHours: true })).label).toBe('Changed the pay period for hours for payroll');
        const again = render(center({ payrollHours: true, payPeriod: 'monthly' }));
        const savedAgain = saves(again);
        await tick(again, 'breaksInTotals', true);
        expect(savedAgain()[0].record).toMatchObject({ breaksInTotals: true });
        expect(describeChange(savedAgain()[0], center({ payrollHours: true })).label).toBe('Added breaks to the hours for payroll totals');
    });

    test('SETUP-500 a center that never turned it on sends none of it when the rest of the center is saved', async () => {
        const el = render();
        const saved = saves(el);
        const name = $(el, 'input[data-field="name"]');
        name.value = 'Maple Street East';
        name.dispatchEvent(new CustomEvent('input'));
        name.dispatchEvent(new CustomEvent('change'));
        await flush();
        const [change] = saved();
        expect(['payrollHours', 'payPeriod', 'payPeriodFrom', 'breaksInTotals'].filter((k) => k in change.record)).toEqual([]);
        expect(describeChange({ type: 'saveRecord', kind: 'center', record: { id: 'ctr', payrollHours: false } }, center({ payrollHours: true })).label).toBe('Turned off hours for payroll');
        expect(describeChange({ type: 'saveRecord', kind: 'center', record: { id: 'ctr', breaksInTotals: false } }, center({ payrollHours: true, breaksInTotals: true })).label).toBe('Took breaks out of the hours for payroll totals');
    });
});
