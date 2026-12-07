import { createElement } from 'lwc';
import KvellSpecialDayEditor from 'c/kvellSpecialDayEditor';
import { specialDayDraft } from 'c/kvellCalendarRules';
import { smallCenter, MONDAY } from '../../../../../../preview/testCenters';

// The one special-day editor Setup and the Calendar both show (D109). Every name is invented.

const FRIDAYS = { id: 's-fri', date: '2026-12-04', repeatUntil: '2027-01-29', skippedDates: [], label: 'Friday early close', closed: false, openTime: null, closeTime: '15:30', roomIds: [] };
const TRIP = { id: 's-trip', date: '2026-12-09', label: 'Pre-K trip', closed: true, roomIds: ['r-pre'] };

function center() {
    const data = smallCenter();
    data.center = { ...data.center, id: 'ctr', timeZone: 'America/New_York', specialDays: [FRIDAYS, TRIP] };
    return data;
}

/** The editor as a host shows it: the host keeps each draft it is given back, as Setup and the Calendar do. */
function render(draft, props = {}) {
    const el = createElement('c-kvell-special-day-editor', { is: KvellSpecialDayEditor });
    Object.assign(el, { data: center(), today: MONDAY, draft: { ...draft, token: 1 }, ...props });
    const events = [];
    for (const name of ['draftchange', 'save', 'refused', 'cancel']) {
        el.addEventListener(name, (e) => {
            events.push({ name, detail: e.detail });
            if (name === 'draftchange') el.draft = e.detail.draft;
        });
    }
    document.body.appendChild(el);
    return { el, events };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
const $ = (el, s) => el.shadowRoot.querySelector(s);
const $$ = (el, s) => [...el.shadowRoot.querySelectorAll(s)];
async function type(input, value) {
    const box = input.shadowRoot?.querySelector('input');
    const target = box ?? input;
    target.value = value;
    target.dispatchEvent(new CustomEvent('input'));
    target.dispatchEvent(new CustomEvent('change'));
    await flush();
}
async function tick(input, checked) {
    input.checked = checked;
    input.dispatchEvent(new CustomEvent('change'));
    await flush();
}
async function click(el, s) {
    $(el, s).click();
    await flush();
}
const errors = (el) => $$(el, '.kv-error, c-kvell-time-field, c-kvell-date-field')
    .flatMap((e) => (e.shadowRoot ? [...e.shadowRoot.querySelectorAll('.kv-error')] : [e])).map((e) => e.textContent).filter(Boolean);

afterEach(() => {
    while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
});

describe('SETUP-93 one special-day editor for Setup and the Calendar (D109)', () => {
    test('SETUP-93 with a date field (Setup) or the date in context (the Calendar), the same fields and words', async () => {
        const setup = render(specialDayDraft(null)).el;
        const calendar = render(specialDayDraft(null, '2026-12-08'), { dateFixed: true }).el;
        await flush();
        expect($(setup, '[data-special="date"]')).not.toBeNull();
        expect($(calendar, '[data-special="date"]')).toBeNull();
        const words = (el) => [$(el, '.editor').getAttribute('aria-label'), ...$$(el, 'legend').map((l) => l.textContent), ...$$(el, '.kv-check').map((c) => c.textContent)];
        expect(words(setup)).toEqual(['Add special day', 'What changes', 'Rooms', 'Closed all day', 'Opens late or closes early', 'Repeats every week', 'Toddlers', 'Pre-K']);
        expect(words(calendar)).toEqual(['Add special day', 'What changes', 'Rooms', 'Closed all day', 'Opens late or closes early', 'Repeats every Tuesday', 'Toddlers', 'Pre-K']);
    });

    test('SETUP-93 Save checks it (SETUP-6): what is wrong is said by each field and in a summary, the first takes focus, and nothing is passed on', async () => {
        const { el, events } = render(specialDayDraft(null, '2026-12-12'), { dateFixed: true });
        await click(el, '[data-save="special"]');
        expect(errors(el)).toEqual(['2 things to fix before saving.', 'The center is closed on Saturdays already: a special day must change something.', 'Give it a name, such as Staff training.']);
        expect(el.shadowRoot.activeElement).toBe($(el, '.focus-error'));
        expect(events.map((e) => e.name)).toEqual(['refused']);
    });

    test('SETUP-93 a room ticked clears what it may have fixed: the rooms, what changes and the date', async () => {
        const { el, events } = render({ ...specialDayDraft(null, TRIP.date), label: 'Trip again' });
        await tick($(el, '[data-id="r-pre"]'), true);
        await click(el, '[data-save="special"]');
        expect(errors(el)).toContain('Pre-K trip already closes those rooms that day: a special day must change something.');
        await tick($(el, '[data-id="r-tod"]'), true);
        expect(errors(el)).toEqual([]);
        await click(el, '[data-save="special"]');
        expect(events.at(-1)).toEqual({ name: 'save', detail: { draft: expect.objectContaining({ roomIds: ['r-pre', 'r-tod'] }), record: { date: TRIP.date, label: 'Trip again', closed: true, openTime: null, closeTime: null, roomIds: ['r-pre', 'r-tod'] } } });
    });

    test('SETUP-93 SETUP-7 a day sent from elsewhere and not yet saved counts, so the same day again is refused', async () => {
        const snow = { date: '2026-12-08', label: 'Snow', closed: true, openTime: null, closeTime: null, roomIds: [] };
        const { el, events } = render({ ...specialDayDraft(null, snow.date), label: 'Snow' }, { sent: [{ ...snow, id: 'sent:x:0' }] });
        await click(el, '[data-save="special"]');
        expect(errors(el)).toContain('Snow already closes the center that day: a special day must change something.');
        expect(events.map((e) => e.name)).toEqual(['refused']);
    });

    test('SETUP-93 SETUP-70 changing a repeat says it changes every day it repeats; turning it off sends no last day', async () => {
        const { el, events } = render(specialDayDraft(FRIDAYS));
        await flush();
        expect($(el, '.repeat-note').textContent).toBe('Changes it on every day it repeats, from Fri, Dec 4.');
        await tick($(el, '[data-special="repeats"]'), false);
        await click(el, '[data-save="special"]');
        expect(events.at(-1).detail.record).toMatchObject({ id: 's-fri', repeatUntil: null, skippedDates: [] });
    });

    test('SETUP-93 Escape closes it only unchanged; Cancel always; a new token starts it afresh', async () => {
        const { el, events } = render(specialDayDraft(null, '2026-12-08'), { dateFixed: true });
        await flush();
        el.focusOn('first');
        expect(el.shadowRoot.activeElement).toBe($(el, '[data-special="label"]'));
        expect(el.changed).toBe(false);
        await type($(el, '[data-special="label"]'), 'Snow');
        expect(el.changed).toBe(true);
        $(el, '[data-special="label"]').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        expect(events.filter((e) => e.name === 'cancel')).toHaveLength(0);
        await click(el, '[data-save="special"]');
        el.draft = { ...specialDayDraft(null, '2026-12-08'), token: 2 };
        await flush();
        expect([el.changed, errors(el)]).toEqual([false, []]);
        $(el, '[data-special="label"]').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        await click(el, '[data-action="cancel"]');
        expect(events.filter((e) => e.name === 'cancel')).toHaveLength(2);
        el.saving = 'true';
        await flush();
        expect($(el, '[data-save="special"]').getAttribute('aria-disabled')).toBe('true');
        el.focusOn('save');
        expect(el.shadowRoot.activeElement).toBe($(el, '[data-save="special"]'));
    });
});
