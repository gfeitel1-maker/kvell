import { createElement } from 'lwc';
import KvellMonthDays from 'c/kvellMonthDays';

const flush = () => Promise.resolve();
const $ = (el, s) => el.shadowRoot.querySelector(s);

function render(props) {
    const el = createElement('c-kvell-month-days', { is: KvellMonthDays });
    Object.assign(el, props);
    document.body.appendChild(el);
    return el;
}

afterEach(() => {
    while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
});

describe('SHOW-290 the one month of days, for Coverage\'s date and every date field (A5)', () => {
    test('Monday first, today a bold blue number said as today, the chosen day pressed; `start` and min and max shape it', async () => {
        const el = render({ today: '2026-12-07', value: '2026-12-08', min: '2026-12-03', max: '2027-01-10' });
        await flush();
        expect([...el.shadowRoot.querySelectorAll('th')].map((t) => t.textContent).join('')).toBe('MTWTFSS');
        expect($(el, '.month').textContent).toBe('December 2026');
        expect([$(el, '.day.kv-selected').dataset.value, $(el, '.day.kv-selected').getAttribute('aria-pressed'), $(el, '.day.kv-selected').getAttribute('tabindex')]).toEqual(['2026-12-08', 'true', '0']);
        expect([$(el, '.day.kv-today-number').getAttribute('aria-current'), $(el, '.day.kv-today-number').getAttribute('aria-label')]).toEqual(['date', 'Mon, Dec 7, 2026, today']);
        expect([$(el, '[data-value="2026-12-02"]').disabled, $(el, '[data-value="2026-12-03"]').disabled]).toEqual([true, false]);
        $(el, '.step[data-by="1"]').click();
        await flush();
        expect($(el, '.month').textContent).toBe('January 2027');
        expect($(el, '[data-value="2027-01-11"]').disabled).toBe(true);
        // `start` is the day to open on, kept when the chosen day is handed in again.
        const opened = render({ today: '2026-12-07', start: '2027-03-15', value: '' });
        await flush();
        expect([$(opened, '.month').textContent, $(opened, '[tabindex="0"]').dataset.value]).toEqual(['March 2027', '2027-03-15']);
    });

    test('the keys move a day, a week, a month (kept inside it) and to the week\'s ends; a click says the day picked; it holds no Escape of its own', async () => {
        const el = render({ today: '2026-12-07', value: '2027-01-31' });
        await flush();
        el.focusDay();
        await flush();
        const key = async (k) => {
            el.shadowRoot.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));
            await flush();
            await flush();
            return el.shadowRoot.activeElement.dataset.value;
        };
        expect(el.shadowRoot.activeElement.dataset.value).toBe('2027-01-31');
        expect(await key('PageUp')).toBe('2026-12-31');
        expect(await key('ArrowUp')).toBe('2026-12-24');
        expect(await key('Home')).toBe('2026-12-21');
        expect(await key('End')).toBe('2026-12-27');
        expect(await key('ArrowLeft')).toBe('2026-12-26');
        expect(await key('PageDown')).toBe('2027-01-26');
        const escape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
        el.shadowRoot.activeElement.dispatchEvent(escape);
        expect(escape.defaultPrevented).toBe(false);
        const picked = jest.fn();
        el.addEventListener('pick', picked);
        $(el, '[data-value="2027-01-09"]').click();
        expect(picked.mock.calls[0][0].detail).toEqual({ value: '2027-01-09' });
    });
});
