import { createElement } from 'lwc';
import KvellTimeField from 'c/kvellTimeField';
import { readTime, clock as timeLabel } from 'c/kvellDateTime';
import { clearPage } from 'kvell-test/testSupport';

function make(props = {}) {
    const el = createElement('c-kvell-time-field', { is: KvellTimeField });
    Object.assign(el, { label: 'Opens at', ...props });
    document.body.appendChild(el);
    return el;
}
const input = (el) => el.shadowRoot.querySelector('input');
async function type(el, text, how = 'change') {
    const box = input(el);
    box.value = text;
    box.dispatchEvent(new CustomEvent('input', { bubbles: true, composed: true }));
    if (how === 'enter') box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    else box.dispatchEvent(new CustomEvent('change'));
    await Promise.resolve();
}

afterEach(() => {
    clearPage();
});

describe('SETUP-77 one time field: typed any way, shown the Kvell way', () => {
    test.each([
        ['7:30', '07:30'], ['730a', '07:30'], ['7:30 PM', '19:30'], ['7.30 p.m.', '19:30'], ['14:00', '14:00'], ['7', '07:00'],
        ['2', '14:00'], ['2:15', '14:15'], ['12', '12:00'], ['12am', '00:00'], ['12 pm', '12:00'], ['noon', '12:00'], ['midnight', '00:00'],
        ['1430', '14:30'], ['0530', '05:30'], ['0:30', '00:30'], ['6', '06:00'], ['5', '17:00'], ['', '']
    ])('reads "%s" as %s', (typed, read) => {
        expect(readTime(typed)).toBe(read);
    });

    test.each(['7:75', '13pm', '0am', '25', 'soon', '7:3', '7:30x'])('refuses "%s"', (typed) => {
        expect(readTime(typed)).toBeNull();
    });

    test('labels times as every screen writes them', () => {
        expect(timeLabel('07:30')).toBe('7:30 AM');
        expect(timeLabel('13:05')).toBe('1:05 PM');
        expect(timeLabel('00:00')).toBe('12:00 AM');
        expect(timeLabel('12:00')).toBe('12:00 PM');
        expect(timeLabel('')).toBe('');
        expect(timeLabel(undefined)).toBe('');
    });

    test('shows its value the Kvell way, one labelled box with its hint read with it', () => {
        const el = make({ value: '07:30:00.000', hint: 'Blank: the usual time', required: true });
        const box = input(el);
        expect(box.value).toBe('7:30 AM');
        expect(el.value).toBe('07:30');
        expect(el.shadowRoot.querySelector('label').getAttribute('for')).toBe(box.id);
        expect(box.getAttribute('aria-required')).toBe('true');
        expect(box.getAttribute('aria-invalid')).toBe('false');
        const hint = el.shadowRoot.querySelector('.kv-label');
        expect(box.getAttribute('aria-describedby')).toBe(hint.id);
        expect(el.shadowRoot.querySelectorAll('input, button')).toHaveLength(1);
    });

    test('a stored time it cannot read shows as it is, so it can be seen and fixed', () => {
        const el = make({ value: '7am' });
        expect([input(el).value, el.value]).toEqual(['7am', '7am']);
    });

    test('a blank value shows a blank box with nothing describing it', () => {
        const el = make({ value: null });
        expect(input(el).value).toBe('');
        expect(input(el).getAttribute('aria-required')).toBe('false');
        expect(input(el).hasAttribute('aria-describedby')).toBe(false);
    });

    test('leaving the box reads the time, shows it the Kvell way and tells the screen once', async () => {
        const el = make({ value: '' });
        el.dataset.field = 'openTime';
        const seen = [];
        el.addEventListener('change', (e) => seen.push([e.target.dataset.field, e.target.value]));
        const inputs = jest.fn();
        el.addEventListener('input', inputs);
        await type(el, '730a');
        expect(seen).toEqual([['openTime', '07:30']]);
        expect(input(el).value).toBe('7:30 AM');
        expect(inputs).not.toHaveBeenCalled();
        // The same time again is no change.
        await type(el, '7:30');
        expect(seen).toHaveLength(1);
    });

    test('Enter reads the time without leaving the box', async () => {
        const el = make({ value: '07:30' });
        const seen = [];
        el.addEventListener('change', (e) => seen.push(e.target.value));
        await type(el, '2', 'enter');
        expect(seen).toEqual(['14:00']);
        expect(input(el).value).toBe('2:00 PM');
    });

    test('SHOW-134 Escape while typing takes what is typed first, so a form closing on Escape keeps it', async () => {
        const el = make();
        const seen = [];
        el.addEventListener('change', (e) => seen.push(e.target.value));
        input(el).value = '8:15 AM';
        input(el).dispatchEvent(new CustomEvent('input'));
        input(el).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        await Promise.resolve();
        expect(seen).toEqual(['08:15']);
        // Escape with nothing typed changes nothing.
        input(el).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        expect(seen).toHaveLength(1);
    });

    test('text it cannot read is kept as typed, never blank, and says how to write a time, until the box changes', async () => {
        const el = make({ value: '07:30' });
        const seen = [];
        el.addEventListener('change', (e) => seen.push(e.target.value));
        await type(el, 'soon');
        // Never blank, which would wipe the saved value: the text as typed, marked unreadable.
        expect([seen, el.unreadable]).toEqual([['soon'], true]);
        const error = el.shadowRoot.querySelector('.kv-error');
        expect(error.textContent).toBe('Write a time such as 7:30 AM or 2:15 PM.');
        expect(input(el).getAttribute('aria-invalid')).toBe('true');
        expect(input(el).getAttribute('aria-describedby')).toBe(error.id);
        expect(input(el).value).toBe('soon');
        input(el).value = 'soo';
        input(el).dispatchEvent(new CustomEvent('input'));
        await Promise.resolve();
        expect(el.shadowRoot.querySelector('.kv-error')).toBeNull();
    });

    test('text it cannot read, handed back by the screen, stays in the box still saying how to write a time', async () => {
        const el = make({ value: '07:30' });
        el.addEventListener('change', (e) => {
            el.value = e.target.value; // as every screen does: the value goes back in
        });
        await type(el, 'soon');
        await Promise.resolve();
        expect([input(el).value, el.unreadable, el.shadowRoot.querySelector('.kv-error').textContent]).toEqual(['soon', true, 'Write a time such as 7:30 AM or 2:15 PM.']);
    });

    test('the pair\'s one error shown under the other box is read with this one too, not shown twice; its own words come first', async () => {
        const el = make({ label: 'From', invalid: true, sharedError: 'The end time must be after the start time.' });
        await Promise.resolve();
        const shared = el.shadowRoot.querySelector('.sr');
        expect([shared.textContent, input(el).getAttribute('aria-describedby'), input(el).getAttribute('aria-invalid'), el.shadowRoot.querySelector('.kv-error')]).toEqual([
            'The end time must be after the start time.',
            shared.id,
            'true',
            null
        ]);
        await type(el, 'soon');
        await Promise.resolve();
        expect([el.shadowRoot.querySelector('.sr'), input(el).getAttribute('aria-describedby')]).toEqual([null, el.shadowRoot.querySelector('.kv-error').id]);
    });

    test('the screen\'s own error is shown first; a value set from outside while typing keeps the typing', async () => {
        const el = make({ value: '07:30', error: 'Closing must be after opening.' });
        expect(el.shadowRoot.querySelector('.kv-error').textContent).toBe('Closing must be after opening.');
        input(el).value = '8';
        input(el).dispatchEvent(new CustomEvent('input'));
        el.value = '09:00';
        await Promise.resolve();
        expect(input(el).value).toBe('8');
    });

    test('the arrow keys move the time to the next 5-minute mark, round the clock', async () => {
        const el = make({ value: '07:32' });
        const box = input(el);
        box.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp' }));
        expect(el.value).toBe('07:35');
        box.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
        expect(el.value).toBe('07:30');
        box.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
        expect(el.value).toBe('07:25');
        el.value = '00:00';
        box.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
        expect(el.value).toBe('23:55');
        el.value = '';
        await Promise.resolve();
        box.value = '';
        box.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp' }));
        expect(el.value).toBe('07:05');
        box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab' }));
        expect(el.value).toBe('07:05');
    });

    test('marked wrong by the screen with its words elsewhere (one error for Start and End), the box says so', async () => {
        const el = make({ value: '07:30' });
        el.invalid = true;
        await Promise.resolve();
        expect(input(el).getAttribute('aria-invalid')).toBe('true');
        expect(el.shadowRoot.querySelector('.kv-error')).toBeNull();
    });

    test('focus() puts focus in the box', () => {
        const el = make({ value: '07:30' });
        el.focus();
        expect(el.shadowRoot.activeElement).toBe(input(el));
    });
});

describe('SHOW-142 what a blank time stands for', () => {
    test('SHOW-142 it shows faintly inside the box, is never taken as typed, and the arrow keys start from it', async () => {
        const el = make({ value: '', placeholder: '9:00 AM' });
        const heard = jest.fn();
        el.addEventListener('change', heard);
        expect([input(el).placeholder, input(el).value, el.value]).toEqual(['9:00 AM', '', '']);
        await type(el, '');
        expect([heard.mock.calls.length, el.value]).toEqual([0, '']);
        input(el).dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp' }));
        expect(el.value).toBe('09:05');
        const nap = make({ value: '', placeholder: 'No nap' });
        input(nap).dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp' }));
        expect(nap.value).toBe('07:05');
    });
});
