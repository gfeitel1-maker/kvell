import { createElement } from 'lwc';
import KvellTimeOffForm, { checkForm, PROBLEMS } from 'c/kvellTimeOffForm';
import { flushTask as flush, clearPage } from 'kvell-test/testSupport';
import { isKvellField, labelOf, shownError } from 'kvell-test/fieldDriver';

// Every address here is invented. TODAY is a Monday.
const TODAY = '2026-12-07';

function render({ sendRequest = jest.fn().mockResolvedValue({ outcome: 'sent', errors: {} }), words } = {}) {
    const el = createElement('c-kvell-time-off-form', { is: KvellTimeOffForm });
    el.sendRequest = sendRequest;
    el.today = TODAY;
    if (words) el.words = words;
    document.body.appendChild(el);
    return el;
}

const $ = (el, sel) => el.shadowRoot.querySelector(sel);
const $$ = (el, sel) => [...el.shadowRoot.querySelectorAll(sel)];

function type(el, field, value) {
    const input = $(el, `[data-field="${field}"]`);
    if (input.type === 'checkbox') input.checked = value;
    else input.value = value;
    input.dispatchEvent(new CustomEvent('change'));
}

/** What a field's error says: beside it, or shown by Kvell's date and time fields (U5, SETUP-77). */
const errorOf = (el, key) => {
    const field = { firstDay: 'firstDay', lastDay: 'lastDay', times: 'end' }[key];
    const host = field && $(el, `[data-field="${field}"]`);
    return host ? shownError(host) : $(el, `[data-error=${key}]`)?.textContent;
};

function chooseKind(el, kind) {
    const radio = $(el, `input[name="kind"][value="${kind}"]`);
    radio.checked = true;
    radio.dispatchEvent(new CustomEvent('change'));
}

async function fillIn(el, { email = 'pat@example.invalid', kind = 'sick', firstDay = '2026-12-09' } = {}) {
    type(el, 'email', email);
    chooseKind(el, kind);
    type(el, 'firstDay', firstDay);
    await flush();
}

async function send(el) {
    $(el, 'form').dispatchEvent(new CustomEvent('submit', { cancelable: true }));
    await flush();
    await flush();
}

let now;
beforeEach(() => {
    now = 1_000_000;
    jest.spyOn(Date, 'now').mockImplementation(() => now);
});

afterEach(() => {
    clearPage();
    jest.restoreAllMocks();
});

describe('FORM-1 the form asks only what a request needs', () => {
    test('email, kind, first and last day, whole day or times, and a note: nothing else a person can fill', async () => {
        const el = render();
        await flush();
        expect($(el, 'h1').textContent).toBe('Ask for time off');
        const visible = $$(el, 'input, textarea, select, c-kvell-date-field, c-kvell-time-field').filter((i) => !i.closest('.trap')).map((i) => i.dataset.field ?? `kind:${i.value}`);
        expect(visible).toEqual(['email', 'kind:sick', 'kind:vacation', 'kind:other', 'firstDay', 'lastDay', 'wholeDay', 'note']);
        // The days are Kvell's own date fields, one box each (SETUP-77).
        expect(['firstDay', 'lastDay'].map((f) => $(el, `[data-field="${f}"]`).tagName)).toEqual(['C-KVELL-DATE-FIELD', 'C-KVELL-DATE-FIELD']);
        expect($(el, '[data-field="wholeDay"]').checked).toBe(true);
        type(el, 'wholeDay', false);
        await flush();
        expect([$(el, '[data-field="start"]').tagName, $(el, '[data-field="end"]').tagName]).toEqual(['C-KVELL-TIME-FIELD', 'C-KVELL-TIME-FIELD']);
        const labels = $$(el, '.kv-field > span:first-child, c-kvell-date-field, c-kvell-time-field').map((n) => (isKvellField(n) ? labelOf(n) : n.textContent));
        expect(labels).toEqual([
            'Your email (required)', 'First day (required)', 'Last day', 'From', 'To', 'Note for the office'
        ]);
        expect($(el, 'legend').textContent).toBe('What kind (required)');
        expect($(el, '[data-field="note"]').hasAttribute('maxlength')).toBe(false); // SHOW-178: checked on save
    });

    test('FORM-21 the kinds stay sick, vacation and other, never the center\'s reason list, and the page takes no center data', async () => {
        const el = render();
        await flush();
        expect($$(el, 'input[name="kind"]').map((r) => r.value)).toEqual(['sick', 'vacation', 'other']);
        // Its only inputs from a host are how to send, the center's words and today: nothing that holds reasons.
        const source = require('../../../../../scripts/lib/sourceFiles').readSource(require('path').join(__dirname, '..', 'kvellTimeOffForm.ts'));
        expect([...source.matchAll(/@api\s+(\w+)/g)].map((m) => m[1])).toEqual(['sendRequest', 'words', 'today']);
        expect(source).not.toMatch(/@salesforce\/apex|absenceReasons/);
    });

    test('a center\'s word for time off is used when a host has it', async () => {
        const el = render({ words: { timeOff: 'leave' } });
        await flush();
        expect($(el, 'h1').textContent).toBe('Ask for leave');
    });

    test('sends exactly the fields asked, the times only for part of a day, and how long the form was open', async () => {
        const sendRequest = jest.fn().mockResolvedValue({ outcome: 'sent' });
        const el = render({ sendRequest });
        await fillIn(el, { email: '  pat@example.invalid ', kind: 'vacation' });
        type(el, 'lastDay', '2026-12-11');
        type(el, 'wholeDay', false);
        await flush();
        type(el, 'start', '13:00');
        type(el, 'end', '15:30');
        type(el, 'note', '  Family trip  ');
        now += 12000;
        await send(el);
        expect(sendRequest).toHaveBeenCalledWith({
            email: 'pat@example.invalid', kind: 'vacation', firstDay: '2026-12-09', lastDay: '2026-12-11', wholeDay: false,
            startTime: '13:00', endTime: '15:30', note: 'Family trip', extra: '', elapsedMs: 12000
        });
    });
});

describe('FORM-2 the form shows no staff or center data', () => {
    test('it takes no data from its host and its page loads nothing', async () => {
        const el = render();
        await flush();
        expect(Object.keys(KvellTimeOffForm.prototype)).not.toContain('data');
        expect(el.data).toBeUndefined();
        const text = el.shadowRoot.textContent;
        expect(text).not.toMatch(/room|schedule|teacher/i);
        expect($$(el, 'select, [role=listbox], [role=combobox], datalist')).toHaveLength(0);
    });
});

describe('FORM-4 the page checks each field and shows what to fix', () => {
    test('nothing is sent while a field is wrong; errors sit under their fields with a summary at the top', async () => {
        const sendRequest = jest.fn();
        const el = render({ sendRequest });
        await flush();
        await send(el);
        expect(sendRequest).not.toHaveBeenCalled();
        expect($(el, 'p.kv-error[role=alert]').textContent).toBe('Check the fields marked below.');
        expect($(el, '[data-error=email]').textContent).toBe('Enter your email address.');
        expect($(el, '[data-error=kind]').textContent).toBe('Choose sick, vacation or other.');
        expect(errorOf(el, 'firstDay')).toBe('Enter the first day off.');
        expect($(el, '[data-field="email"]').getAttribute('aria-invalid')).toBe('true');
        await flush();
        expect(el.shadowRoot.activeElement).toBe($(el, '[data-field="email"]'));
        type(el, 'email', 'pat@example.invalid');
        await flush();
        expect($(el, '[data-error=email]')).toBeNull();
        expect($(el, '[data-error=kind]')).not.toBeNull();
        chooseKind(el, 'other');
        await flush();
        expect($(el, '[data-error=kind]')).toBeNull();
    });

    test('FORM-4 sent with no kind chosen, focus lands on the first kind, which the screen reader reads with the error', async () => {
        const sendRequest = jest.fn();
        const el = render({ sendRequest });
        await flush();
        type(el, 'email', 'pat@example.invalid');
        type(el, 'firstDay', '2026-12-09');
        await flush();
        await send(el);
        await flush();
        expect(sendRequest).not.toHaveBeenCalled();
        const first = $(el, 'input[name="kind"]');
        expect(first.value).toBe('sick');
        expect(el.shadowRoot.activeElement === first).toBe(true);
        // Inside the group whose legend names it and whose error it is described by.
        const group = first.closest('fieldset');
        const error = $(el, '[data-error=kind]');
        expect([group.querySelector('legend').textContent, group.getAttribute('aria-describedby') === error.id, error.textContent, group.getAttribute('aria-invalid')])
            .toEqual(['What kind (required)', true, 'Choose sick, vacation or other.', 'true']);
        // SETUP-11: every radio of the group marked too, all of them, each described by the error.
        expect($$(el, 'input[name="kind"]').map((r) => [r.value, r.getAttribute('aria-invalid'), r.getAttribute('aria-describedby') === error.id]))
            .toEqual([['sick', 'true', true], ['vacation', 'true', true], ['other', 'true', true]]);
        chooseKind(el, 'other');
        await flush();
        expect($$(el, 'input[name="kind"]').map((r) => r.getAttribute('aria-invalid'))).toEqual(['false', 'false', 'false']);
    });

    const NO_KIND = 'no kind';
    const NO_KIND_NO_DAY = 'no kind, no first day';
    // Where focus lands for each single error, in the form's order, and for the kind and first day both missing.
    test.each([
        ['the email', (el) => type(el, 'email', ''), 'email'],
        ['the kind', NO_KIND, 'kind:sick'],
        ['the first day', (el) => type(el, 'firstDay', ''), 'firstDay'],
        ['the last day', (el) => type(el, 'lastDay', 'soon'), 'lastDay'],
        ['the times', async (el) => {
            type(el, 'wholeDay', false);
            await flush();
            type(el, 'start', '13:02');
            type(el, 'end', '15:00');
        }, 'start'],
        ['the note', (el) => type(el, 'note', 'x'.repeat(1001)), 'note'],
        ['the kind and the first day both', NO_KIND_NO_DAY, 'kind:sick']
    ])('FORM-4 sent with only %s to fix, focus lands on it', async (_, spoil, landed) => {
        const sendRequest = jest.fn();
        const el = render({ sendRequest });
        if (spoil === NO_KIND || spoil === NO_KIND_NO_DAY) {
            // No kind is ever unchosen: a form sent without one never had one.
            type(el, 'email', 'pat@example.invalid');
            if (spoil === NO_KIND) type(el, 'firstDay', '2026-12-09');
        } else {
            await fillIn(el);
            await spoil(el);
        }
        await flush();
        now += 5000;
        await send(el);
        await flush();
        expect(sendRequest).not.toHaveBeenCalled();
        const at = el.shadowRoot.activeElement;
        expect(at ? (at.name === 'kind' ? `kind:${at.value}` : at.dataset.field) : 'nothing').toBe(landed);
    });

    test('FORM-4 a kind the server refuses, with one chosen, puts focus on the chosen one', async () => {
        const sendRequest = jest.fn().mockResolvedValue({ outcome: 'check', errors: { kind: 'Choose sick, vacation or other.' } });
        const el = render({ sendRequest });
        await fillIn(el, { kind: 'vacation' });
        now += 5000;
        await send(el);
        await flush();
        expect(el.shadowRoot.activeElement?.value ?? 'nothing').toBe('vacation');
    });

    test('the server\'s own check is shown the same way', async () => {
        const sendRequest = jest.fn().mockResolvedValue({ outcome: 'check', errors: { lastDay: 'Ask for up to 60 days at a time.' } });
        const el = render({ sendRequest });
        await fillIn(el);
        now += 5000;
        await send(el);
        expect(errorOf(el, 'lastDay')).toBe('Ask for up to 60 days at a time.');
        expect($(el, 'h1').textContent).toBe('Ask for time off');
    });

    test.each([
        [{ email: 'pat@example' }, 'email', 'Enter an email address like name@example.org.'],
        [{ email: `${'x'.repeat(250)}@example.invalid` }, 'email', 'Enter an email address like name@example.org.'],
        [{ kind: 'holiday' }, 'kind', 'Choose sick, vacation or other.'],
        [{ firstDay: '2026-02-30' }, 'firstDay', 'Enter the first day off.'],
        [{ firstDay: '2026-11-29' }, 'firstDay', 'Enter a first day from a week ago to a year from now.'],
        [{ firstDay: '2027-12-09' }, 'firstDay', 'Enter a first day from a week ago to a year from now.'],
        [{ lastDay: '2026-12-08' }, 'lastDay', "The last day can't be before the first day."],
        [{ lastDay: 'soon' }, 'lastDay', 'Enter the last day as a date, or leave it empty.'],
        [{ lastDay: '2027-02-08' }, 'lastDay', 'Ask for up to 60 days at a time.'],
        [{ wholeDay: false, start: '09:00', end: '' }, 'times', 'Enter both times, on a 5-minute mark, or choose whole day.'],
        [{ wholeDay: false, start: '09:02', end: '10:00' }, 'times', 'Enter both times, on a 5-minute mark, or choose whole day.'],
        [{ wholeDay: false, start: '10:00', end: '10:00' }, 'times', 'The end time must be after the start time.'],
        [{ note: 'n'.repeat(1001) }, 'note', 'Use 1000 characters or fewer.']
    ])('checkForm %j', (change, field, message) => {
        const ok = { email: 'pat@example.invalid', kind: 'sick', firstDay: '2026-12-09', lastDay: '', wholeDay: true, start: '', end: '', note: '' };
        expect(checkForm(ok, TODAY)).toEqual({});
        expect(checkForm({ ...ok, ...change }, TODAY)).toEqual({ [field]: message });
    });

    test('the edges are allowed', () => {
        const edge = { email: 'p@example.invalid', kind: 'other', firstDay: '2026-11-30', lastDay: '2027-01-29', wholeDay: false, start: '07:05', end: '07:10', note: 'n'.repeat(1000) };
        expect(checkForm(edge, TODAY)).toEqual({});
        expect(checkForm({ ...edge, firstDay: '2027-12-08', lastDay: '' }, TODAY)).toEqual({});
    });
});

describe('FORM-5 FORM-7 FORM-8 every request that goes hears the same thanks', () => {
    test('after sending, the page says only "Thanks, your request was sent." and can start again', async () => {
        const el = render();
        await fillIn(el);
        now += 4000;
        await send(el);
        expect($(el, 'h1').textContent).toBe('Thanks, your request was sent.');
        expect(el.shadowRoot.activeElement).toBe($(el, 'h1'));
        expect($(el, 'form')).toBeNull();
        $(el, 'button').click();
        await flush();
        expect($(el, 'h1').textContent).toBe('Ask for time off');
        expect($(el, '[data-field="email"]').value).toBe('');
        expect($(el, 'button').textContent).toBe('Send request');
        expect($(el, 'h1')).toBe(el.shadowRoot.activeElement);
    });

    test('the field against bots is out of sight, out of the Tab order and hidden from screen readers, and is sent as typed', async () => {
        const sendRequest = jest.fn().mockResolvedValue({ outcome: 'sent' });
        const el = render({ sendRequest });
        await fillIn(el);
        const trap = $(el, '.trap');
        expect(trap.getAttribute('aria-hidden')).toBe('true');
        expect(trap.querySelector('input').tabIndex).toBe(-1);
        expect(trap.querySelector('input').getAttribute('autocomplete')).toBe('off');
        type(el, 'extra', 'http://spam.example.invalid');
        await send(el);
        expect(sendRequest.mock.calls[0][0]).toMatchObject({ extra: 'http://spam.example.invalid', elapsedMs: 0 });
        expect($(el, 'h1').textContent).toBe('Thanks, your request was sent.');
    });
});

describe('FORM-9 FORM-10 FORM-12 a request not taken is said plainly beside Send', () => {
    test.each([
        ['tooMany', PROBLEMS.tooMany],
        ['full', PROBLEMS.full],
        ['closed', PROBLEMS.closed],
        ['something new', PROBLEMS.failed]
    ])('%s', async (outcome, message) => {
        const el = render({ sendRequest: jest.fn().mockResolvedValue({ outcome }) });
        await fillIn(el);
        await send(el);
        expect($(el, '.kv-warning[role=alert]').textContent).toBe(message);
        expect($(el, '[data-field="email"]').value).toBe('pat@example.invalid');
    });

    test('no connection: it says it didn\'t send and keeps what was typed; a second press while sending does nothing', async () => {
        let fail;
        const sendRequest = jest.fn(() => new Promise((resolve, reject) => { fail = reject; }));
        const el = render({ sendRequest });
        await fillIn(el);
        await send(el);
        expect($(el, '.kv-status').textContent).toBe('Sending your request…');
        expect($(el, 'button[type=submit]').getAttribute('aria-disabled')).toBe('true');
        await send(el);
        expect(sendRequest).toHaveBeenCalledTimes(1);
        fail(new Error('offline'));
        await flush();
        await flush();
        expect($(el, '.kv-warning').textContent).toBe(PROBLEMS.failed);
        expect($(el, '.kv-status').textContent).toBe('');
        expect(PROBLEMS.tooMany).toBe('We already have 3 requests from this email today. Please contact the office.');
    });

    test('FORM-23 FORM-5 a refusal on the dates says the server\'s words beside Send and keeps what was typed; with none, it didn\'t send', async () => {
        const el = render({ sendRequest: jest.fn().mockResolvedValue({ outcome: 'refused', message: " That's less notice than we need. Please call Robin. " }) });
        await fillIn(el);
        await send(el);
        expect($(el, '.kv-warning[role=alert]').textContent).toBe("That's less notice than we need. Please call Robin.");
        expect([$(el, '[data-field="email"]').value, $(el, 'h1').textContent]).toEqual(['pat@example.invalid', 'Ask for time off']);
        const bare = render({ sendRequest: jest.fn().mockResolvedValue({ outcome: 'refused' }) });
        await fillIn(bare);
        await send(bare);
        expect($(bare, '.kv-warning').textContent).toBe(PROBLEMS.failed);
    });

    test('FORM-5 once sent, it thanks the teacher and says it isn\'t approved until the office confirms', async () => {
        const el = render();
        await fillIn(el);
        await send(el);
        expect([$(el, 'h1').textContent, $(el, '.lead').textContent]).toEqual(['Thanks, your request was sent.', "It isn't approved until the office confirms."]);
    });

    test('a "check" with no fields named is treated as not sent', async () => {
        const el = render({ sendRequest: jest.fn().mockResolvedValue({ outcome: 'check', errors: {} }) });
        await fillIn(el);
        await send(el);
        expect($(el, '.kv-warning').textContent).toBe(PROBLEMS.failed);
    });

    test('without a given today, the browser\'s own day is used', async () => {
        const sendRequest = jest.fn().mockResolvedValue({ outcome: 'sent' });
        const el = createElement('c-kvell-time-off-form', { is: KvellTimeOffForm });
        el.sendRequest = sendRequest;
        document.body.appendChild(el);
        await flush();
        const d = new Date();
        const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        await fillIn(el, { firstDay: iso });
        await send(el);
        expect(sendRequest).toHaveBeenCalledWith(expect.objectContaining({ firstDay: iso }));
    });
});
