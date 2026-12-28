import { createElement } from 'lwc';
import KvellDateField from 'c/kvellDateField';
import { readDate as read, shortDate as dateLabel } from 'c/kvellDateTime';
import { clearPage } from 'kvell-test/testSupport';

const readDate = (text, today) => read(text, { today });

const TODAY = '2026-12-07';

function make(props = {}) {
    const el = createElement('c-kvell-date-field', { is: KvellDateField });
    Object.assign(el, { label: 'First day (required)', today: TODAY, ...props });
    document.body.appendChild(el);
    return el;
}
const $ = (el, sel) => el.shadowRoot.querySelector(sel);
const input = (el) => $(el, 'input');
// Its own strength (two microtasks), not testSupport's flush: these tests wait for a re-render that follows the first.
const flush = () => Promise.resolve().then(() => Promise.resolve());
async function type(el, text, how = 'change') {
    const box = input(el);
    box.value = text;
    box.dispatchEvent(new CustomEvent('input', { bubbles: true, composed: true }));
    if (how === 'enter') box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    else box.dispatchEvent(new CustomEvent('change'));
    await flush();
}
const key = (node, k) => node.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, composed: true }));
// The calendar's days are the shared month (kvellMonthDays, A5): its own shadow root.
const month = (el) => $(el, 'c-kvell-month-days');
const $d = (el, sel) => month(el).shadowRoot.querySelector(sel);
const focused = (el) => month(el).shadowRoot.activeElement;

afterEach(() => {
    clearPage();
});

describe('SETUP-77 one date field: typed any way, shown the Kvell way, picked from a calendar', () => {
    test.each([
        ['2026-12-08', '2026-12-08'], ['12/8', '2026-12-08'], ['12/8/26', '2026-12-08'], ['12-8-2027', '2027-12-08'], ['Dec 8', '2026-12-08'],
        ['Tue, Dec 8, 2026', '2026-12-08'], ['8 December', '2026-12-08'], ['December 8th', '2026-12-08'], ['today', TODAY], ['tomorrow', '2026-12-08'],
        ['Jun 11', '2027-06-11'], ['Nov 30', '2026-11-30'], ['Sept. 7 2027', '2027-09-07'], ['2/29', '2028-02-29'], ['', '']
    ])('reads "%s" as %s', (typed, read) => {
        expect(readDate(typed, TODAY)).toBe(read);
    });

    test.each(['13/1', '2/30', '2/30/2026', 'Dec', 'Dec 8 26', 'soon', '2026-02-30', 'Dec 8 2026 9am'])('refuses "%s"', (typed) => {
        expect(readDate(typed, TODAY)).toBeNull();
    });

    test('with no today given, "today" is this computer\'s today', async () => {
        const now = new Date();
        const local = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
        const el = make({ today: '' });
        await type(el, 'today');
        expect(el.value).toBe(local);
    });

    test('labels days as Kvell writes them, with the year only when it is not this year', () => {
        expect(dateLabel('2026-12-08', TODAY)).toBe('Tue, Dec 8');
        expect(dateLabel('2027-06-11', TODAY)).toBe('Fri, Jun 11, 2027');
        expect(dateLabel('', TODAY)).toBe('');
        expect(dateLabel(undefined, TODAY)).toBe('');
    });

    test('one labelled box, one Tab stop: the calendar button is out of the Tab order', () => {
        const el = make({ value: '2026-12-08', hint: 'The first day off', required: true });
        expect(input(el).value).toBe('Tue, Dec 8');
        expect($(el, 'label').getAttribute('for')).toBe(input(el).id);
        expect(input(el).getAttribute('aria-required')).toBe('true');
        expect(input(el).getAttribute('aria-describedby')).toBe($(el, '.kv-label').id);
        expect(input(el).getAttribute('aria-haspopup')).toBe('dialog');
        expect(input(el).getAttribute('aria-expanded')).toBe('false');
        const open = $(el, 'button.open');
        expect(open.getAttribute('tabindex')).toBe('-1');
        expect(open.getAttribute('aria-label')).toBe('Choose first day from a calendar');
    });

    test('a blank value shows a blank box', async () => {
        const el = make({ value: '', label: '' });
        expect([input(el).value, el.value, el.unreadable]).toEqual(['', '', false]);
        expect(input(el).getAttribute('aria-required')).toBe('false');
        expect(input(el).hasAttribute('aria-describedby')).toBe(false);
        expect($(el, 'button.open').getAttribute('aria-label')).toBe('Choose a date from a calendar');
        el.label = 'Last day (optional)';
        await flush();
        expect($(el, 'button.open').title).toBe('Choose last day from a calendar');
        Object.assign(el, { label: 'From', calendarName: 'the first day' });
        await flush();
        expect($(el, 'button.open').title).toBe('Choose the first day from a calendar');
        expect($(el, 'label').textContent).toBe('From');
    });

    test('a value that isn\'t a date shows as it is, marked unreadable; emptying the box is a change to no date', async () => {
        const el = make({ value: 'soon' });
        await flush();
        const error = $(el, '.kv-error');
        expect([input(el).value, el.value, el.unreadable, error.textContent, input(el).getAttribute('aria-invalid'), input(el).getAttribute('aria-describedby')]).toEqual([
            'soon',
            'soon',
            true,
            'Write a date such as 12/8 or Dec 8.',
            'true',
            error.id
        ]);
        const seen = [];
        el.addEventListener('change', (e) => seen.push(e.target.value));
        await type(el, '');
        expect([seen, el.value, el.unreadable, $(el, '.kv-error')]).toEqual([[''], '', false, null]);
        // A date handed in afterwards shows the Kvell way, nothing marked.
        el.value = 'later';
        await flush();
        el.value = '2026-12-10';
        await flush();
        expect([input(el).value, el.unreadable]).toEqual(['Thu, Dec 10', false]);
    });

    test('leaving the box reads the date and tells the screen once; Enter does the same', async () => {
        const el = make({ value: '' });
        el.dataset.field = 'firstDay';
        const seen = [];
        el.addEventListener('change', (e) => seen.push([e.target.dataset.field, e.target.value]));
        const inputs = jest.fn();
        el.addEventListener('input', inputs);
        await type(el, '12/8');
        expect(seen).toEqual([['firstDay', '2026-12-08']]);
        expect(input(el).value).toBe('Tue, Dec 8');
        await type(el, 'Dec 8');
        expect(seen).toHaveLength(1);
        await type(el, 'Dec 9', 'enter');
        expect(seen[1]).toEqual(['firstDay', '2026-12-09']);
        expect(inputs).not.toHaveBeenCalled();
    });

    test('SHOW-134 Escape while typing takes what is typed first, so a form closing on Escape keeps it', async () => {
        const el = make();
        const seen = [];
        el.addEventListener('change', (e) => seen.push(e.target.value));
        input(el).value = '12/10';
        input(el).dispatchEvent(new CustomEvent('input'));
        input(el).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        await Promise.resolve();
        expect(seen).toEqual(['2026-12-10']);
        // Escape with nothing typed changes nothing.
        input(el).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        expect(seen).toHaveLength(1);
    });

    test('text it cannot read is kept as typed, never blank, and says how to write a date; the screen\'s error comes first', async () => {
        const el = make({ value: '2026-12-08' });
        const seen = [];
        el.addEventListener('change', (e) => seen.push(e.target.value));
        await type(el, 'soon');
        // Never blank, which would wipe the saved value: the text as typed, marked unreadable.
        expect([seen, el.unreadable]).toEqual([['soon'], true]);
        expect($(el, '.kv-error').textContent).toBe('Write a date such as 12/8 or Dec 8.');
        expect(input(el).getAttribute('aria-invalid')).toBe('true');
        el.error = 'Choose the first day.';
        await flush();
        expect($(el, '.kv-error').textContent).toBe('Choose the first day.');
        // A value set from outside while typing keeps the typing.
        input(el).value = 'Dec';
        input(el).dispatchEvent(new CustomEvent('input'));
        el.value = '2026-12-10';
        await flush();
        expect(input(el).value).toBe('Dec');
    });

    test('text it cannot read stays in the box when the screen hands it back, still saying how to write a date; the calendar still opens', async () => {
        const el = make({ value: '2026-12-08' });
        el.addEventListener('change', (e) => {
            el.value = e.target.value; // as every screen does: the value goes back in
        });
        await type(el, 'soon');
        await flush();
        expect([input(el).value, el.value, el.unreadable, $(el, '.kv-error').textContent]).toEqual(['soon', 'soon', true, 'Write a date such as 12/8 or Dec 8.']);
        // A real date handed in afterwards shows the Kvell way again.
        el.value = '2026-12-10';
        await flush();
        expect([input(el).value, $(el, '.kv-error')]).toEqual(['Thu, Dec 10', null]);
        // Typed again and handed back, the calendar still opens (on today, the box holding no date).
        await type(el, 'soon');
        await flush();
        expect(input(el).value).toBe('soon');
        input(el).dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
        await flush();
        expect($d(el, '.month').textContent).toBe('December 2026');
    });

    test('the calendar opens on the date, marks today and the chosen day, and a click picks a day', async () => {
        const el = make({ value: '2026-12-08' });
        const seen = [];
        el.addEventListener('change', (e) => seen.push(e.target.value));
        input(el).click();
        await flush();
        const dialog = $(el, '[role="dialog"]');
        expect(dialog).not.toBeNull();
        expect(input(el).getAttribute('aria-expanded')).toBe('true');
        expect(dialog.getAttribute('style')).toMatch(/top: \d+px; left: \d+px;/);
        expect($d(el, '.month').textContent).toBe('December 2026');
        expect([...month(el).shadowRoot.querySelectorAll('th')].map((t) => t.textContent).join('')).toBe('MTWTFSS');
        const chosen = $d(el, '.day.kv-selected');
        expect(chosen.dataset.value).toBe('2026-12-08');
        expect(chosen.getAttribute('aria-pressed')).toBe('true');
        expect(chosen.getAttribute('tabindex')).toBe('0');
        const today = $d(el, '.day.kv-today-number');
        expect(today.getAttribute('aria-current')).toBe('date');
        expect(today.getAttribute('aria-label')).toBe('Mon, Dec 7, 2026, today');
        // A click inside keeps focus where it was.
        const down = new CustomEvent('mousedown', { cancelable: true });
        dialog.dispatchEvent(down);
        expect(down.defaultPrevented).toBe(true);
        // Clicking the box again while open leaves it open.
        input(el).click();
        await flush();
        $d(el, '.day[data-value="2026-12-24"]').click();
        await flush();
        expect(seen).toEqual(['2026-12-24']);
        expect(input(el).value).toBe('Thu, Dec 24');
        expect($(el, '[role="dialog"]')).toBeNull();
        expect(el.shadowRoot.activeElement).toBe(input(el));
    });

    test('Down arrow opens it with focus on the day; arrows, Page and Home/End move; Escape returns to the box', async () => {
        const el = make({ value: '' });
        key(input(el), 'ArrowDown');
        await flush();
        let active = focused(el);
        expect(active.dataset.value).toBe(TODAY);
        const moves = [['ArrowRight', '2026-12-08'], ['ArrowDown', '2026-12-15'], ['ArrowLeft', '2026-12-14'], ['ArrowUp', '2026-12-07'],
            ['End', '2026-12-13'], ['Home', '2026-12-07'], ['PageDown', '2027-01-07'], ['PageUp', '2026-12-07']];
        for (const [k, to] of moves) {
            key(focused(el), k);
            await flush();
            active = focused(el);
            expect([k, active.dataset.value]).toEqual([k, to]);
        }
        key(active, 'x');
        await flush();
        key(focused(el), 'Escape');
        await flush();
        expect($(el, '[role="dialog"]')).toBeNull();
        expect(el.shadowRoot.activeElement).toBe(input(el));
    });

    test('the month buttons move the month; days outside min and max cannot be picked', async () => {
        const el = make({ value: '2026-12-08', min: '2026-12-03', max: '2027-01-10' });
        $(el, 'button.open').click();
        await flush();
        expect($d(el, '.day[data-value="2026-12-02"]').disabled).toBe(true);
        expect($d(el, '.day[data-value="2026-12-03"]').disabled).toBe(false);
        $d(el, '.step[data-by="1"]').click();
        await flush();
        expect($d(el, '.month').textContent).toBe('January 2027');
        expect($d(el, '.day[data-value="2027-01-11"]').disabled).toBe(true);
        $d(el, '.step[data-by="-1"]').click();
        await flush();
        expect($d(el, '.month').textContent).toBe('December 2026');
        // The button again closes it, back to the box.
        $(el, 'button.open').click();
        await flush();
        expect($(el, '[role="dialog"]')).toBeNull();
        expect(el.shadowRoot.activeElement).toBe(input(el));
    });

    test('Escape on the box or in the calendar closes it; typing, scrolling and focus leaving close it too', async () => {
        const el = make({ value: '2026-12-08' });
        const open = async () => {
            input(el).click();
            await flush();
            expect($(el, '[role="dialog"]')).not.toBeNull();
        };
        await open();
        key(input(el), 'Escape');
        await flush();
        expect($(el, '[role="dialog"]')).toBeNull();
        key(input(el), 'Escape');
        await open();
        key($d(el, '.step'), 'Escape');
        await flush();
        expect($(el, '[role="dialog"]')).toBeNull();
        await open();
        key($d(el, '.step'), 'a');
        input(el).value = 'Dec 1';
        input(el).dispatchEvent(new CustomEvent('input'));
        await flush();
        expect($(el, '[role="dialog"]')).toBeNull();
        await open();
        // A resized window keeps it open, placed again under the box; a scroll closes it.
        window.dispatchEvent(new CustomEvent('resize'));
        await flush();
        expect($(el, '[role="dialog"]')).not.toBeNull();
        window.dispatchEvent(new CustomEvent('scroll'));
        await flush();
        expect($(el, '[role="dialog"]')).toBeNull();
        await open();
        $(el, '.date').dispatchEvent(new FocusEvent('focusout', { relatedTarget: month(el) }));
        await flush();
        expect($(el, '[role="dialog"]')).not.toBeNull();
        $(el, '.date').dispatchEvent(new FocusEvent('focusout', { relatedTarget: null }));
        await flush();
        expect($(el, '[role="dialog"]')).toBeNull();
        $(el, '.date').dispatchEvent(new FocusEvent('focusout', { relatedTarget: null }));
        // Enter with it open closes it and reads the box.
        await open();
        await type(el, 'Dec 2', 'enter');
        expect($(el, '[role="dialog"]')).toBeNull();
        expect(el.value).toBe('2026-12-02');
    });

    test('opens above the box when there is no room below; never while disabled; taken down cleanly', async () => {
        const el = make({ value: '2026-12-08' });
        $(el, '.field-box').getBoundingClientRect = () => ({ top: window.innerHeight - 30, bottom: window.innerHeight - 4, left: 2000 });
        input(el).click();
        await flush();
        const style = $(el, '[role="dialog"]').getAttribute('style');
        expect(Number(/top: (\d+)px/.exec(style)[1])).toBe(window.innerHeight - 30 - 344);
        expect(Number(/left: (\d+)px/.exec(style)[1])).toBe(Math.max(8, window.innerWidth - 300));
        document.body.removeChild(el);
        const off = make({ value: '', disabled: true });
        $(off, 'button.open').click();
        await flush();
        expect($(off, '[role="dialog"]')).toBeNull();
    });

    test('focus() puts focus in the box', () => {
        const el = make({ value: '' });
        el.focus();
        expect(el.shadowRoot.activeElement).toBe(input(el));
    });
});
