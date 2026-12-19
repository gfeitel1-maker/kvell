import { createElement } from 'lwc';
import KvellSpecialDayEditor, { checkSpecialDay, openSpecial, finishSpecial, answerSpecial, followSpecial, sentDays, specialKey, clearsFor } from 'c/kvellSpecialDayEditor';
import { specialDayDraft, specialDayLine, specialDayRecord } from 'c/kvellCalendarRules';
import { typed } from 'c/kvellAutosave';
import { keep, edit, edited } from 'c/kvellDraft';
import { smallCenter, MONDAY } from 'kvell-test/testCenters';
import { flushTask as flush, resetPage } from 'kvell-test/testSupport';
import { typeInto, errorsOf } from 'kvell-test/fieldDriver';

// The one special-day editor Setup and the Calendar both show (D109). Every name is invented.

const FRIDAYS = { id: 's-fri', date: '2026-12-04', repeatUntil: '2027-01-29', skippedDates: [], label: 'Friday early close', closed: false, openTime: null, closeTime: '15:30', roomIds: [] };
const TRIP = { id: 's-trip', date: '2026-12-09', label: 'Pre-K trip', closed: true, roomIds: ['r-pre'] };

function center() {
    const data = smallCenter();
    data.center = { ...data.center, id: 'ctr', timeZone: 'America/New_York', specialDays: [FRIDAYS, TRIP] };
    return data;
}

/** The editor as a host shows it: the host keeps each draft and checks it on finish, as Setup and the Calendar do. */
function render(draft, props = {}) {
    const el = createElement('c-kvell-special-day-editor', { is: KvellSpecialDayEditor });
    Object.assign(el, { data: center(), today: MONDAY, draft, ...props });
    const events = [];
    for (const name of ['draftchange', 'finish', 'cancel', 'close']) {
        el.addEventListener(name, (e) => {
            events.push({ name, detail: e.detail });
            if (name === 'draftchange') el.draft = e.detail.draft;
            if (name === 'finish') el.errors = checkSpecialDay(el.draft, { data: el.data, words: undefined, sent: props.sentDays ?? [] }).errors;
        });
    }
    document.body.appendChild(el);
    return { el, events };
}

const $ = (el, s) => el.shadowRoot.querySelector(s);
const $$ = (el, s) => [...el.shadowRoot.querySelectorAll(s)];
// Typed and left: Kvell's date and time fields (U5) as a person does, a plain box the same.
const type = (input, value) => typeInto(input, value, { native: ['input', 'change'], settle: flush }); // a timer turn after, as this editor re-renders
async function tick(input, checked) {
    input.checked = checked;
    input.dispatchEvent(new CustomEvent('change'));
    await flush();
}
async function click(el, s) {
    $(el, s).click();
    await flush();
}
const errors = (el) => errorsOf($$(el, '.kv-error, c-kvell-time-field, c-kvell-date-field')).filter(Boolean);

afterEach(() => {
    resetPage(); // the page, and the drafts and saves kept for the tab
});

describe('SETUP-93 one special-day editor for Setup and the Calendar (D109)', () => {
    test('SETUP-93 with a date field (Setup) or the date in context (the Calendar), the same fields and words', async () => {
        const setup = render(specialDayDraft(null)).el;
        const calendar = render(specialDayDraft(null, '2026-12-08'), { dateFixed: true }).el;
        await flush();
        expect($(setup, '[data-special="date"]')).not.toBeNull();
        expect($(calendar, '[data-special="date"]')).toBeNull();
        const words = (el) => [$(el, '.editor').getAttribute('aria-label'), ...$$(el, 'legend').map((l) => l.textContent), ...$$(el, '.kv-check').map((c) => c.textContent)];
        expect(words(setup)).toEqual(['Add special day', 'What changes', 'Rooms', 'Closed all day', 'Opens late or closes early', 'No new time off', 'Repeats every week', 'Toddlers', 'Pre-K']);
        expect(words(calendar)).toEqual(['Add special day', 'What changes', 'Rooms', 'Closed all day', 'Opens late or closes early', 'No new time off', 'Repeats every Tuesday', 'Toddlers', 'Pre-K']);
        // SHOW-134: no Save to press; Close puts it away.
        expect([$(setup, '[data-save="special"]'), $(setup, '[data-action="close-special"]').textContent]).toEqual([null, 'Close']);
    });

    test('SETUP-93 SHOW-134 the host\'s errors are said by each field and in a summary; focusOn("error") takes the first', async () => {
        const { el } = render(specialDayDraft(null, '2026-12-12'), { dateFixed: true });
        el.errors = checkSpecialDay(el.draft, { data: center() }).errors;
        el.held = 'invalid';
        await flush();
        expect(errors(el)).toEqual(['2 things to fix before saving.', 'The center is already closed on Saturdays.', 'Give it a name, such as Staff training.']);
        expect($(el, '[data-special="label"]').getAttribute('aria-describedby')).toBe($(el, '[id^="special-label-error"]').id);
        expect([$(el, '.not-saved').textContent, Boolean($(el, '[data-action="cancel"]')), $(el, '[data-action="try-again"]')]).toEqual(['Not saved yet', true, null]);
        el.focusOn('error');
        expect(el.shadowRoot.activeElement).toBe($(el, '.focus-error'));
    });

    test('SHOW-134 a key typed is passed on, not finished; leaving the box, ticking or choosing finishes it; Enter asks for focus', async () => {
        const { el, events } = render({ ...specialDayDraft(null, TRIP.date), label: 'Trip again' });
        const input = $(el, '[data-special="label"]');
        input.value = 'Trip';
        input.dispatchEvent(new CustomEvent('input'));
        await flush();
        expect(events.map((e) => e.name)).toEqual(['draftchange']);
        expect(events[0].detail).toEqual({ draft: expect.objectContaining({ label: 'Trip' }), clears: ['label'] });
        input.dispatchEvent(new CustomEvent('change'));
        await flush();
        expect(events.map((e) => e.name)).toEqual(['draftchange', 'finish']);
        await tick($(el, '[data-id="r-pre"]'), true);
        expect(events.slice(-2)).toEqual([{ name: 'draftchange', detail: { draft: expect.objectContaining({ roomIds: ['r-pre'] }), clears: ['rooms', 'change', 'date'] } }, { name: 'finish', detail: { focus: false, byHand: false } }]);
        // Enter on a new day asks for focus but makes nothing: only Add special day makes it (SHOW-134).
        input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
        expect(events.at(-1)).toEqual({ name: 'finish', detail: { focus: true, byHand: false } });
        await click(el, '[data-action="add-special-day"]');
        expect(events.at(-1)).toEqual({ name: 'finish', detail: { focus: true, byHand: true } });
        // What changes (closed, or other hours) is kept as the choice moves, finished once it is left.
        const before = events.length;
        await tick($(el, 'input[value="hours"]'), true);
        expect(events.slice(before).map((e) => e.name)).toEqual(['draftchange']);
        $(el, 'input[value="hours"]').closest('fieldset').dispatchEvent(new CustomEvent('focusout'));
        expect(events.at(-1)).toEqual({ name: 'finish', detail: { focus: false, byHand: false } });
    });

    test('SETUP-93 SHOW-134 Escape and Close close it; Cancel and Try again show only while changes are held', async () => {
        const { el, events } = render(specialDayDraft(TRIP), { dateFixed: true });
        await flush();
        el.focusOn('first');
        expect(el.shadowRoot.activeElement).toBe($(el, '[data-special="label"]'));
        expect([$(el, '[data-action="cancel"]'), $(el, '[data-action="try-again"]')]).toEqual([null, null]);
        $(el, '[data-special="label"]').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        await click(el, '[data-action="close-special"]');
        expect(events.filter((e) => e.name === 'close')).toHaveLength(2);
        expect($(el, '[data-action="close-special"]').getAttribute('aria-label')).toBe('Close Pre-K trip');
        el.held = 'refused';
        await flush();
        await click(el, '[data-action="try-again"]');
        await click(el, '[data-action="cancel"]');
        expect(events.slice(-2).map((e) => e.name)).toEqual(['finish', 'cancel']);
        expect(events.at(-2).detail).toEqual({ focus: true, byHand: true });
        // A saved day has no Add: its edits save themselves.
        expect($(el, '[data-action="add-special-day"]')).toBeNull();
    });

    test('SETUP-93 SETUP-70 a repeat changed says it changes every day it repeats; a date or time read finishes the change', async () => {
        const { el, events } = render(specialDayDraft(FRIDAYS));
        await flush();
        expect($(el, '.repeat-note').textContent).toBe('Changes every repeat from Fri, Dec 4.');
        await tick($(el, '[data-special="repeats"]'), false);
        expect(events.slice(-2).map((e) => e.name)).toEqual(['draftchange', 'finish']);
        await type($(el, '[data-special="closeTime"]'), '2:00 PM');
        expect(events.at(-1).name).toBe('finish');
        expect(el.draft.closeTime).toBe('14:00');
    });
});

describe('SETUP-93 SHOW-134 the host\'s side, the same on both screens', () => {
    test('SETUP-6 checkSpecialDay says what is wrong, or gives the record to save', () => {
        const data = center();
        expect(checkSpecialDay(specialDayDraft(null, '2026-12-12'), { data }).record).toBeNull();
        expect(checkSpecialDay({ ...specialDayDraft(null, '2026-12-08'), label: 'Snow' }, { data })).toEqual({
            errors: {}, record: { date: '2026-12-08', label: 'Snow', closed: true, openTime: null, closeTime: null, roomIds: [] }
        });
        // SETUP-7: a day sent and not yet held counts.
        const snow = { date: '2026-12-08', label: 'Snow', closed: true, openTime: null, closeTime: null, roomIds: [], id: 'sent:x:0' };
        expect(Object.values(checkSpecialDay({ ...specialDayDraft(null, '2026-12-08'), label: 'Snow' }, { data, sent: [snow] }).errors)).toContain('Snow already closes the center that day.');
    });

    test.each([
        ['openTime', ['openTime', 'closeTime', 'change']],
        ['date', ['date', 'change', 'repeatUntil']],
        ['closed', ['openTime', 'closeTime', 'change']],
        ['repeats', ['repeatUntil']],
        ['roomIds', ['rooms', 'change', 'date']],
        ['label', ['label']]
    ])('clearsFor(%s)', (field, cleared) => {
        expect(clearsFor(field)).toEqual(cleared);
    });

    test('a new day is made the first time it can be, once; the day made is the one changed from then on', () => {
        const data = center();
        let st = openSpecial(null, '2026-12-08', '2026-12-08');
        expect(specialKey(st.ed.draft, '2026-12-08')).toBe('specialDay:new:2026-12-08');
        st = typed(st, 'label', 'Snow');
        // Made only by its press (byHand): a finished change alone sends nothing.
        expect(finishSpecial(st, { data, sent: [] }).change).toBeNull();
        const first = finishSpecial(st, { data, sent: [], byHand: true });
        expect(first.change).toMatchObject({ type: 'saveRecord', kind: 'specialDay', record: { date: '2026-12-08', label: 'Snow' } });
        // The day sent counts for any other editor's checks until the records hold it.
        expect(sentDays([first.st.saves], data)).toEqual([expect.objectContaining({ label: 'Snow', id: expect.stringMatching(/^sent:/) })]);
        // A change finished meanwhile waits for the answer.
        const second = finishSpecial(typed(first.st, 'roomIds', ['r-pre']), { data, sent: [] });
        expect(second.change).toBeNull();
        const after = { ...data, center: { ...data.center, specialDays: [...data.center.specialDays, { id: 's-new', date: '2026-12-08', label: 'Snow', closed: true, roomIds: [] }] } };
        expect(answerSpecial(second.st, { token: 'other-1', ok: true }, after).settled).toBeNull();
        const done = answerSpecial(second.st, { token: first.change.token, ok: true }, after);
        expect(done.settled).toMatchObject({ ok: true, again: true });
        expect(done.st.ed.draft).toMatchObject({ id: 's-new', original: 'Snow', roomIds: ['r-pre'] });
        expect(sentDays([done.st.saves], after)).toEqual([]);
        const third = finishSpecial(done.st, { data: after, sent: [] });
        expect(third.change.record).toMatchObject({ id: 's-new', roomIds: ['r-pre'] });
    });

    test('SETUP-93 only special days count as sent: a new program or placing waiting on the Calendar is not one', () => {
        const data = center();
        const snow = finishSpecial(typed(openSpecial(null, '2026-12-08', '2026-12-08'), 'label', 'Snow'), { data, sent: [], byHand: true });
        // The Calendar's own saves, as its program and placing editors leave them when closed while
        // the save still waits: new, with a draft, and no label.
        const calendar = {
            waiting: [
                { token: 'p-1', about: { key: 'calendar:program:new', isNew: true, known: new Set(), name: 'Art club', draft: { id: null, name: 'Art club', active: true } } },
                { token: 'd-1', about: { key: 'calendar:placing:new', isNew: true, known: new Set(), name: 'Art club', draft: { id: null, programId: 'p-art', date: '2026-12-08' } } }
            ]
        };
        expect(sentDays([calendar], data)).toEqual([]);
        expect(sentDays([calendar, snow.st.saves], data)).toEqual([expect.objectContaining({ label: 'Snow', date: '2026-12-08' })]);
    });

    test('SETUP-7 a yes the records don\'t hold is not saved; a refusal keeps what was typed and a day made in part is still the one changed', () => {
        const data = center();
        const st = typed(openSpecial(null, ''), 'date', '2026-12-08');
        const out = finishSpecial(typed(st, 'label', 'Snow'), { data, sent: [], byHand: true });
        const unconfirmed = answerSpecial(out.st, { token: out.change.token, ok: true }, data);
        expect([unconfirmed.settled.ok, unconfirmed.st.held, unconfirmed.st.ed.draft.label]).toEqual([false, 'refused', 'Snow']);
        const made = { ...data, center: { ...data.center, specialDays: [...data.center.specialDays, { id: 's-part', date: '2026-12-08', label: 'Snow', closed: true, roomIds: ['r-gone'] }] } };
        const part = answerSpecial(out.st, { token: out.change.token, ok: false, error: 'A room was refused.' }, made);
        expect([part.st.held, part.st.ed.draft.id, part.st.status]).toEqual(['refused', 's-part', "Snow wasn't saved."]);
    });

    test('a draft kept while the admin was away comes back; the records bring a change to fields not typed in', () => {
        const data = center();
        keep('specialDay:s-trip', edit(edited(specialDayDraft(TRIP)), 'label', ''));
        const back = openSpecial(TRIP, '');
        expect(back.ed.draft.label).toBe('');
        const moved = { ...data, center: { ...data.center, specialDays: [FRIDAYS, { ...TRIP, roomIds: ['r-pre', 'r-tod'] }] } };
        const followed = followSpecial(back, moved);
        expect(followed.ed.draft).toMatchObject({ label: '', roomIds: ['r-pre', 'r-tod'] });
        expect(followed.status).toBe('Pre-K trip was changed elsewhere. Please check it before saving.');
        expect(followSpecial(openSpecial(null, ''), data).ed.draft.id).toBeUndefined();
    });
});

describe('SETUP-186 R47 a day that takes no new time off', () => {
    test('SETUP-186 "No new time off" ticked offers "Open as usual"; such a day saves with no hours, and says so', async () => {
        const { el } = render(specialDayDraft(null, '2026-12-08'), { dateFixed: true });
        await flush();
        expect($(el, 'input[value="usual"]')).toBeNull();
        const tick = $(el, '[data-special="noNewTimeOff"]');
        tick.checked = true;
        tick.dispatchEvent(new CustomEvent('change'));
        await flush();
        const usual = $(el, 'input[value="usual"]');
        usual.checked = true;
        usual.dispatchEvent(new CustomEvent('change'));
        await flush();
        await type($(el, '[data-special="label"]'), 'Inspection');
        el.dispatchEvent(new CustomEvent('finish'));
        await flush();
        expect(el.draft).toMatchObject({ closed: false, usual: true, noNewTimeOff: true });
        const checked = checkSpecialDay(el.draft, { data: center(), sent: [] });
        expect(checked.errors).toEqual({});
        expect(checked.record).toMatchObject({ label: 'Inspection', closed: false, openTime: null, closeTime: null, noNewTimeOff: true });
        expect(specialDayLine({ label: 'Inspection', closed: false, noNewTimeOff: true })).toBe('Inspection · No new time off');
        expect(specialDayLine({ label: 'Early', closed: false, closeTime: '13:00', noNewTimeOff: true })).toBe('Early · Closes at 1:00 PM; no new time off');
        expect(specialDayLine({ label: 'Snow', closed: true, noNewTimeOff: true })).toBe('Snow · Closed day');
        expect(specialDayLine({ label: 'Painting', closed: true, noNewTimeOff: true }, undefined, ['Pre-K'])).toBe('Painting: Pre-K is closed; no new time off');
    });

    test('SETUP-186 open as usual without the tick is refused; a held day opens as it is, and unticking it sends false', async () => {
        const held = { id: 's-ins', date: '2026-12-08', label: 'Inspection', closed: false, openTime: null, closeTime: null, noNewTimeOff: true, roomIds: [] };
        const draft = specialDayDraft(held);
        expect(draft).toMatchObject({ usual: true, noNewTimeOff: true });
        expect(checkSpecialDay({ ...draft, noNewTimeOff: false }, { data: center(), sent: [] }).errors).toEqual({ change: 'Choose closed all day, or an opening or closing time.' });
        expect(specialDayRecord({ ...draft, noNewTimeOff: false, usual: false, closed: true }, held)).toMatchObject({ noNewTimeOff: false });
        expect('noNewTimeOff' in specialDayRecord(specialDayDraft({ ...held, noNewTimeOff: false, closed: true }), { ...held, noNewTimeOff: false })).toBe(false);
        const { el } = render(draft);
        await flush();
        expect([$(el, '[data-special="noNewTimeOff"]').checked, $(el, 'input[value="usual"]').checked]).toEqual([true, true]);
        expect(clearsFor('noNewTimeOff')).toEqual(['openTime', 'closeTime', 'change']);
    });
});
