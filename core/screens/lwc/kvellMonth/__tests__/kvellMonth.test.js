import { createElement } from 'lwc';
import KvellMonth from 'c/kvellMonth';

const flush = () => Promise.resolve();
const $ = (el, s) => el.shadowRoot.querySelector(s);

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
        const active = () => el.shadowRoot.activeElement;
        expect([$(el, '[role="dialog"]').getAttribute('aria-label'), $(el, '.month').textContent, active().dataset.value, active().getAttribute('aria-pressed'), $(el, '.kv-today-number')])
            .toEqual(['Choose a day', 'January 2027', '2027-01-31', 'true', null]);
        const key = async (k) => {
            active().dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));
            await flush();
            await flush();
            return active().dataset.value;
        };
        // A month back from the 31st keeps inside the month.
        expect(await key('PageUp')).toBe('2026-12-31');
        expect([$(el, '.kv-today-number').dataset.value, $(el, '.kv-today-number').getAttribute('aria-current')]).toEqual(['2026-12-07', 'date']);
        expect(await key('ArrowUp')).toBe('2026-12-24');
        expect(await key('Home')).toBe('2026-12-21');
        expect(await key('End')).toBe('2026-12-27');
        expect(await key('ArrowLeft')).toBe('2026-12-26');
        expect(await key('PageDown')).toBe('2027-01-26');
        $(el, '[data-by="-1"]').click();
        await flush();
        expect($(el, '.month').textContent).toBe('December 2026');
        const picked = jest.fn();
        const closed = jest.fn();
        el.addEventListener('pick', picked);
        el.addEventListener('close', closed);
        $(el, '[data-value="2026-12-09"]').click();
        $(el, '[role="dialog"]').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        expect([picked.mock.calls[0][0].detail, closed.mock.calls.length]).toEqual([{ value: '2026-12-09' }, 1]);
    });
});
