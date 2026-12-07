import { createElement } from 'lwc';
import KvellSchoolYear, { specialDayProblems, usualHours, repeatWords, repeatChoice, repeatFields } from 'c/kvellSchoolYear';
import { smallCenter, MONDAY } from '../../../../../../preview/testCenters';

// Special days that repeat weekly (R23) on the Calendar, and rooms with their own hours (R24). Every name is invented.
const FRIDAYS = { id: 's-fri', date: '2026-12-04', repeatUntil: '2027-01-29', skippedDates: ['2026-12-25'], label: 'Friday early close', closed: false, openTime: null, closeTime: '15:30', roomIds: [] };

function center(days = [FRIDAYS], rooms = null) {
    const data = smallCenter();
    data.center = { ...data.center, id: 'ctr', timeZone: 'America/New_York', specialDays: days };
    if (rooms) data.rooms = rooms;
    return data;
}

const tokensOf = new WeakMap();
function render(data = center(), today = MONDAY) {
    const el = createElement('c-kvell-school-year', { is: KvellSchoolYear });
    el.data = data;
    el.today = today;
    tokensOf.set(el, []);
    el.addEventListener('save', (e) => tokensOf.get(el).push(e.detail.change.token));
    document.body.appendChild(el);
    return el;
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
const $ = (el, s) => el.shadowRoot.querySelector(s);
const $$ = (el, s) => [...el.shadowRoot.querySelectorAll(s)];
const day = (el, date) => $(el, `.day[data-date="${date}"]`);
const text = (el, s) => $(el, s)?.textContent;
async function click(el, s) {
    $(el, s).click();
    await flush();
}
// Kvell's time and date fields (U5) are typed into as a person does: the box, then leaving it.
async function type(input, value, kind = 'input') {
    const box = input.shadowRoot?.querySelector('input');
    if (box) {
        box.value = value;
        box.dispatchEvent(new CustomEvent('input'));
        box.dispatchEvent(new CustomEvent('change'));
    } else {
        input.value = value;
        input.dispatchEvent(new CustomEvent(kind));
    }
    await flush();
}
/** The repeat's errors, those inside Kvell's date field included. */
const repeatErrors = (el) => $$(el, '.repeat .kv-error, .repeat c-kvell-date-field').flatMap((e) => (e.shadowRoot ? [...e.shadowRoot.querySelectorAll('.kv-error')] : [e])).map((e) => e.textContent);
async function tick(input, checked) {
    input.checked = checked;
    input.dispatchEvent(new CustomEvent('change'));
    await flush();
}
function saves(el) {
    const handler = jest.fn();
    el.addEventListener('save', handler);
    return () => handler.mock.calls.map((c) => {
        const { token, ...change } = c[0].detail.change;
        expect(token).toBeTruthy();
        return change;
    });
}
async function answer(el, data, ok = true) {
    el.data = data;
    el.saved = { token: tokensOf.get(el).at(-1), ok, error: null };
    await flush();
}
const fakeFile = (name, content) => ({ name, size: content.length, text: jest.fn(() => Promise.resolve(content)) });
async function drop(el, file) {
    const event = new CustomEvent('drop', { cancelable: true });
    event.dataTransfer = { files: [file] };
    $(el, '.drop').dispatchEvent(event);
    await flush();
    await flush();
}
const ics = (...lines) => ['BEGIN:VCALENDAR', 'VERSION:2.0', ...lines.flat(), 'END:VCALENDAR'].join('\r\n');
const ev = (summary, start, ...more) => ['BEGIN:VEVENT', `SUMMARY:${summary}`, `DTSTART;VALUE=DATE:${start}`, ...more, 'END:VEVENT'];

afterEach(() => {
    while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
});

describe('SETUP-71 the Calendar shows each repeat on every day it applies', () => {
    test('each Friday is marked, a day taken off is not, and the month says the repeat once', async () => {
        const el = render();
        expect(day(el, '2026-12-11').className).toContain('day_early');
        expect(day(el, '2027-01-29').className).toContain('day_early');
        expect(day(el, '2026-12-25').className).not.toContain('day_early');
        expect(day(el, '2027-02-05').className).not.toContain('day_early');
        expect(day(el, '2026-12-10').className).not.toContain('day_early');
        expect(day(el, '2026-12-11').getAttribute('aria-label')).toBe('Friday, December 11, 2026: Friday early close · Closes at 3:30 PM, every Friday until Fri, Jan 29, 2027 (1 day taken off)');
        // Said once a month in the year's list of special days (U13).
        const notes = (node, prefix) => $$(node, 'aside .year-notes .note').map((n) => n.textContent).filter((n) => n.includes(prefix));
        expect(notes(el, 'Dec')).toEqual(['Fridays, Dec 4 to 18 Friday early close · Closes at 3:30 PM']);
        expect(notes(el, 'Jan')).toEqual(['Fridays, Jan 1 to 29 Friday early close · Closes at 3:30 PM']);
        // A repeat with one day in the month is said by its date.
        const one = render(center([{ ...FRIDAYS, date: '2027-02-26', repeatUntil: '2027-03-26', skippedDates: [] }]));
        expect(notes(one, 'Feb')).toEqual(['Feb 26 Friday early close · Closes at 3:30 PM']);
    });

    test('choosing a Friday lists the repeat, saying how it repeats', async () => {
        const el = render();
        await click(el, '.day[data-date="2026-12-18"]');
        expect(text(el, '.special-list .kv-row-what span')).toBe('Closes at 3:30 PM · every Friday until Fri, Jan 29, 2027 (1 day taken off)');
        expect(repeatWords({ ...FRIDAYS, skippedDates: ['2026-12-25', '2027-01-01', '2026-12-10'] })).toBe('every Friday until Fri, Jan 29, 2027 (2 days taken off)');
        expect(repeatWords({ ...FRIDAYS, repeatUntil: null })).toBe('');
    });
});

describe('SETUP-72 removing a repeat on one day asks: that day only, or every day', () => {
    test('only this day takes it off the repeat, the rest staying; every day removes the special day', async () => {
        const el = render();
        const sent = saves(el);
        await click(el, '.day[data-date="2026-12-18"]');
        await click(el, '[data-remove="s-fri"]');
        expect(text(el, '.row-actions .kv-label')).toBe('Remove it on this day only, or on every day it repeats?');
        expect(text(el, '[data-confirm="s-fri"]')).toBe('Only Fri, Dec 18');
        expect(text(el, '[data-confirm-all="s-fri"]')).toBe('Every Friday');
        expect($(el, '[data-confirm="s-fri"]').getAttribute('aria-label')).toBe('Remove Friday early close on Friday, December 18, 2026 only; the rest of the repeat stays');
        await click(el, '[data-confirm="s-fri"]');
        expect(sent()).toEqual([{ type: 'saveRecord', kind: 'specialDay', record: { id: 's-fri', skippedDates: ['2026-12-18', '2026-12-25'] } }]);
        await answer(el, center([{ ...FRIDAYS, skippedDates: ['2026-12-18', '2026-12-25'] }]));
        expect(text(el, '.kv-status')).toBe('Removed Friday early close on Fri, Dec 18 only; the rest of the repeat stays.');
        expect(day(el, '2026-12-18').className).not.toContain('day_early');
        // Refused: said, and nothing taken off.
        await click(el, '.day[data-date="2027-01-08"]');
        await click(el, '[data-remove="s-fri"]');
        await click(el, '[data-confirm="s-fri"]');
        await answer(el, center([{ ...FRIDAYS, skippedDates: ['2026-12-18', '2026-12-25'] }]), false);
        expect(text(el, '.kv-status')).toBe("Friday early close wasn't removed from Fri, Jan 8: Salesforce didn't confirm it.");
        // Every day: the whole special day goes.
        await click(el, '[data-remove="s-fri"]');
        await click(el, '[data-confirm-all="s-fri"]');
        expect(sent().at(-1)).toEqual({ type: 'removeRecord', kind: 'specialDay', id: 's-fri' });
    });

    test('a special day that doesn\'t repeat still asks only "Remove it?"', async () => {
        const el = render(center([{ id: 's1', date: '2026-12-18', label: 'Trip', closed: true, roomIds: [] }]));
        await click(el, '.day[data-date="2026-12-18"]');
        await click(el, '[data-remove="s1"]');
        expect(text(el, '.row-actions .kv-label')).toBe('Remove it?');
        expect($(el, '[data-confirm-all="s1"]')).toBeNull();
    });
});

describe('SETUP-70 a special day can repeat every week until a chosen day', () => {
    test('the Calendar\'s editor offers "Repeats every Friday", with its last day required and after the first', async () => {
        const el = render(center([]));
        const sent = saves(el);
        await click(el, '.day[data-date="2026-12-11"]');
        await click(el, '[data-action="add-special"]');
        await type($(el, '[data-special="label"]'), 'Friday early close');
        await tick($(el, 'input[value="hours"]'), true);
        await type($(el, '[data-special="closeTime"]'), '15:30');
        expect($(el, '[data-special="repeatUntil"]')).toBeNull();
        expect($(el, '.repeat .kv-check').textContent).toBe('Repeats every Friday');
        await tick($(el, '[data-special="repeats"]'), true);
        await click(el, '[data-save="special"]');
        expect(repeatErrors(el)).toEqual(['Choose the last day it repeats.']);
        expect(sent()).toEqual([]);
        await type($(el, '[data-special="repeatUntil"]'), '2026-12-11');
        expect(repeatErrors(el)).toEqual([]);
        await click(el, '[data-save="special"]');
        expect(repeatErrors(el)).toEqual(['Choose a day after Fri, Dec 11, 2026.']);
        await type($(el, '[data-special="repeatUntil"]'), '2027-06-18');
        await click(el, '[data-save="special"]');
        expect(sent()).toEqual([{ type: 'saveRecord', kind: 'specialDay', record: { date: '2026-12-11', label: 'Friday early close', closed: false, openTime: null, closeTime: '15:30', roomIds: [], repeatUntil: '2027-06-18' } }]);
        await answer(el, center([{ id: 'new', date: '2026-12-11', label: 'Friday early close', closed: false, openTime: null, closeTime: '15:30', roomIds: [], repeatUntil: '2027-06-18', skippedDates: [] }]));
        expect(text(el, '.kv-status')).toBe('Saved Friday early close.');
    });

    test('changing a repeat from a later day changes it everywhere; turning the repeat off clears its days taken off', async () => {
        const el = render();
        const sent = saves(el);
        await click(el, '.day[data-date="2027-01-15"]');
        await click(el, '[data-change="s-fri"]');
        expect($(el, '[data-special="repeats"]').checked).toBe(true);
        expect($(el, '[data-special="repeatUntil"]').value).toBe('2027-01-29');
        expect(text(el, '.repeat-note')).toBe('Changes it on every day it repeats, from Fri, Dec 4.');
        await tick($(el, '[data-special="repeats"]'), false);
        await click(el, '[data-save="special"]');
        expect(sent()[0].record).toMatchObject({ id: 's-fri', date: '2026-12-04', repeatUntil: null, skippedDates: [] });
    });

    test('the shared pieces: the choice\'s words, and what a save sends about repeating', () => {
        expect(repeatChoice('2026-12-08')).toBe('Repeats every Tuesday');
        expect(repeatChoice('')).toBe('Repeats every week');
        expect(repeatFields({ repeats: true, repeatUntil: '2027-01-01' }, null)).toEqual({ repeatUntil: '2027-01-01' });
        expect(repeatFields({ repeats: false }, { skippedDates: ['2026-12-18'] })).toEqual({ repeatUntil: null, skippedDates: [] });
        expect(repeatFields({ repeats: false }, { id: 'x' })).toEqual({});
        expect(repeatFields({ repeats: false }, undefined)).toEqual({});
    });

    test('a repeat counts on every day it applies when checking a new special day against the others (SETUP-6)', async () => {
        const el = render();
        await click(el, '.day[data-date="2027-01-15"]');
        await click(el, '[data-action="add-special"]');
        await type($(el, '[data-special="label"]'), 'Another early close');
        await tick($(el, 'input[value="hours"]'), true);
        await type($(el, '[data-special="closeTime"]'), '16:00');
        await click(el, '[data-save="special"]');
        expect($$(el, '.editor .kv-error').map((e) => e.textContent)).toContain("One thing to fix before saving.");
        expect(text(el, '#special-change-error') ?? $$(el, '.editor fieldset .kv-error')[0].textContent).toMatch(/^Friday early close already shortens the center's hours that day at least as much/);
    });
});

describe('SETUP-6 R25 a special day stays within the usual hours of what it applies to', () => {
    const rooms = smallCenter().rooms.map((r) => (r.id === 'r-tod' ? { ...r, openTime: '06:30', closeTime: '18:30' } : r));
    const base = { label: 'x', date: '2026-12-08', closed: false, roomIds: [], repeats: false };
    const check = (d) => specialDayProblems({ ...base, ...d }, { data: center([], rooms), words: {}, others: [] });

    test('a room\'s own hours widen what the whole center and that room may narrow; another room keeps the center\'s', () => {
        expect(usualHours(center([], rooms))).toEqual({ open: 390, close: 1110 });
        expect(usualHours(center([], rooms), ['r-pre'])).toEqual({ open: 420, close: 1080 });
        expect(usualHours(center([], rooms), ['r-tod'])).toEqual({ open: 390, close: 1110 });
        expect(check({ closeTime: '18:15', roomIds: ['r-tod'] })).toEqual({});
        expect(check({ closeTime: '18:15', roomIds: ['r-pre'] }).closeTime).toBe('That room usually closes at 6:00 PM. A special day can close earlier, not later.');
        expect(check({ openTime: '06:00' }).openTime).toBe('The center usually opens at 6:30 AM. A special day can open later, not earlier.');
        expect(check({ openTime: '06:00', roomIds: ['r-tod', 'r-pre'] }).openTime).toBe('Those rooms usually open at 6:30 AM. A special day can open later, not earlier.');
        expect(check({ closeTime: '19:00', roomIds: ['r-tod', 'r-pre'] }).closeTime).toBe('Those rooms usually close at 6:30 PM. A special day can close earlier, not later.');
        // A room whose own hours can't be used counts with the center's.
        const odd = smallCenter().rooms.map((r) => (r.id === 'r-tod' ? { ...r, openTime: '06:32' } : r));
        expect(usualHours(center([], odd))).toEqual({ open: 420, close: 1080 });
        expect(usualHours({})).toEqual({ open: 0, close: 1440 });
    });
});

describe('SETUP-73 a school calendar\'s weekly events become repeats', () => {
    test('an event every week is added as one repeat per weekday, the weeks left out kept as days taken off', async () => {
        const el = render(center([{ id: 's-dec', date: '2026-12-18', label: 'Holiday party', closed: true, roomIds: [] }]));
        const sent = saves(el);
        const file = ics(
            ev('Early release', '20261204', 'RRULE:FREQ=WEEKLY;UNTIL=20270129', 'EXDATE;VALUE=DATE:20270101'),
            ev('Late start', '20261207', 'RRULE:FREQ=WEEKLY;BYDAY=MO,WE;COUNT=4'),
            ev('Only once', '20261209', 'RRULE:FREQ=WEEKLY;COUNT=1'),
            ev('Every other week', '20261208', 'RRULE:FREQ=WEEKLY;INTERVAL=2;COUNT=2')
        );
        await drop(el, fakeFile('weekly.ics', file));
        await type($(el, 'tr[data-key="ev-0"] .guess-kind'), 'early', 'change');
        await type($(el, 'tr[data-key="ev-0"] .guess-time'), '13:00');
        await type($(el, 'tr[data-key="ev-1"] .guess-kind'), 'late', 'change');
        await type($(el, 'tr[data-key="ev-1"] .guess-time'), '09:00');
        await type($(el, 'tr[data-key="ev-2"] .guess-kind'), 'closed', 'change');
        await type($(el, 'tr[data-key="ev-3"] .guess-kind'), 'closed', 'change');
        const facts = $$(el, '.events .event .event-days').map((x) => x.textContent);
        expect(facts[0]).toBe('8 days · 1 already on the calendar · added as one weekly repeat');
        expect(facts[1]).toBe('4 days · added as 2 weekly repeats');
        expect(facts[2]).toBe('1 day');
        expect(facts[3]).toBe('2 days');
        await click(el, '[data-action="add-days"]');
        await click(el, '[data-action="add-yes"]');
        const records = sent()[0].changes.map((c) => c.record);
        const early = { label: 'Early release', closed: false, openTime: null, closeTime: '13:00', roomIds: [] };
        const late = { label: 'Late start', closed: false, openTime: '09:00', closeTime: null, roomIds: [] };
        const shut = { closed: true, openTime: null, closeTime: null, roomIds: [] };
        expect(records).toEqual([
            { ...early, date: '2026-12-04', repeatUntil: '2027-01-29', skippedDates: ['2026-12-18', '2027-01-01'] },
            { ...late, date: '2026-12-07', repeatUntil: '2026-12-14' },
            { ...late, date: '2026-12-09', repeatUntil: '2026-12-16' },
            { ...shut, label: 'Only once', date: '2026-12-09' },
            { ...shut, label: 'Every other week', date: '2026-12-08' },
            { ...shut, label: 'Every other week', date: '2026-12-22' }
        ]);
        expect(text(el, '.kv-status')).toBe('Adding 14 days…');
        const after = center([
            { id: 's-dec', date: '2026-12-18', label: 'Holiday party', closed: true, roomIds: [] },
            ...records.map((r, i) => ({ id: `n${i}`, skippedDates: [], ...r }))
        ]);
        await answer(el, after);
        expect(text(el, '.kv-status')).toBe('Added 14 days to the calendar.');
    });
});
