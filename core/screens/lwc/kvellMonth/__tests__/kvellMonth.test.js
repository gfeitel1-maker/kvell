import { createElement } from 'lwc';
import KvellMonth from 'c/kvellMonth';

const flush = () => Promise.resolve();
const $ = (el, s) => el.shadowRoot.querySelector(s);
// The days are the shared month (kvellMonthDays, A5), in its own shadow root.
const days = (el) => $(el, 'c-kvell-month-days');
const $d = (el, s) => days(el).shadowRoot.querySelector(s);

function render(props) {
    const el = createElement('c-kvell-month', { is: KvellMonth });
    Object.assign(el, props);
    document.body.appendChild(el);
    return el;
}

afterEach(() => {
    while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
});

describe('SHOW-290 the month Coverage\'s date opens', () => {
    test('the day shown chosen and focused, today marked; the keys move a day, a week, a month and to the week\'s ends; a day picked or Escape is said', async () => {
        const el = render({ today: '2026-12-07', value: '2027-01-31', label: 'Choose a day' });
        await flush();
        el.focusDay();
        await flush();
        const active = () => days(el).shadowRoot.activeElement;
        expect([$(el, '[role="dialog"]').getAttribute('aria-label'), $d(el, '.month').textContent, active().dataset.value, active().getAttribute('aria-pressed'), $d(el, '.kv-today-number')])
            .toEqual(['Choose a day', 'January 2027', '2027-01-31', 'true', null]);
        const key = async (k) => {
            active().dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, composed: true }));
            await flush();
            await flush();
            return active().dataset.value;
        };
        // A month back from the 31st keeps inside the month.
        expect(await key('PageUp')).toBe('2026-12-31');
        expect([$d(el, '.kv-today-number').dataset.value, $d(el, '.kv-today-number').getAttribute('aria-current')]).toEqual(['2026-12-07', 'date']);
        expect(await key('ArrowUp')).toBe('2026-12-24');
        expect(await key('Home')).toBe('2026-12-21');
        expect(await key('End')).toBe('2026-12-27');
        expect(await key('ArrowLeft')).toBe('2026-12-26');
        expect(await key('PageDown')).toBe('2027-01-26');
        $d(el, '[data-by="-1"]').click();
        await flush();
        expect($d(el, '.month').textContent).toBe('December 2026');
        const picked = jest.fn();
        const closed = jest.fn();
        el.addEventListener('pick', picked);
        el.addEventListener('close', closed);
        $d(el, '[data-value="2026-12-09"]').click();
        $(el, '[role="dialog"]').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        expect([picked.mock.calls[0][0].detail, closed.mock.calls.length]).toEqual([{ value: '2026-12-09' }, 1]);
    });
});

// T30: this screen is written in TypeScript (kvellMonth.ts), its types erased by the build step. What erasing
// must leave alone: the `@api` fields and their defaults, the `@api` method, and `this.template` in a method.
describe('T30 the screen written in TypeScript behaves as the one written in JavaScript', () => {
    test('the three @api fields keep their defaults, take what is set, and can be set again', async () => {
        const el = render({});
        await flush();
        expect([el.label, el.today, el.value]).toEqual(['Choose a day', '', '']);
        expect($(el, '[role="dialog"]').getAttribute('aria-label')).toBe('Choose a day');
        el.label = 'Pick the day off';
        el.value = '2026-12-09';
        await flush();
        expect([$(el, '[role="dialog"]').getAttribute('aria-label'), days(el).value]).toEqual(['Pick the day off', '2026-12-09']);
    });

    test('focusDay (an @api method that reaches the template through this.template) puts focus on the day shown', async () => {
        const el = render({ today: '2026-12-07', value: '2026-12-09' });
        await flush();
        el.focusDay();
        await flush();
        expect(days(el).shadowRoot.activeElement.dataset.value).toBe('2026-12-09');
    });

    test('a key that is not Escape is not said, and the month\'s pick is passed on once', async () => {
        const el = render({ today: '2026-12-07', value: '2026-12-09' });
        await flush();
        const closed = jest.fn();
        const picked = jest.fn();
        el.addEventListener('close', closed);
        el.addEventListener('pick', picked);
        $(el, '[role="dialog"]').dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }));
        $d(el, '[data-value="2026-12-10"]').click();
        expect([closed.mock.calls.length, picked.mock.calls.map((c) => c[0].detail)]).toEqual([0, [{ value: '2026-12-10' }]]);
    });
});
