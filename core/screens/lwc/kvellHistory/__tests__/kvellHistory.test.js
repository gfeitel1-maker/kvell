import { createElement } from 'lwc';
import KvellHistory, { historyDates } from 'c/kvellHistory';
import { flush, clearPage } from 'kvell-test/testSupport';

const MONDAY = '2026-12-07';
const DATA = { center: { timeZone: 'America/New_York' }, words: {} };
const ENTRIES = [
    { id: 'h3', label: 'Undid: added a cover, Avery Elmstead in Infants 3', area: 'Covers', action: 'Undone', at: '2026-12-07T14:20:00.000Z', by: 'Dana', byId: 'u1', undone: false, isUndo: true },
    { id: 'h2', label: 'Recorded an absence, Blair Cedarline on Mon, Dec 7', area: 'Absences', action: 'Added', at: '2026-12-07T14:05:00.000Z', by: 'Jordan', byId: 'u2', undone: false },
    { id: 'h1', label: 'Added a cover, Avery Elmstead in Infants 3', area: 'Covers', action: 'Added', at: '2026-12-07T13:12:00.000Z', by: 'Dana', byId: 'u1', undone: true }
];

function render({ today = MONDAY, data = DATA } = {}) {
    const el = createElement('c-kvell-history', { is: KvellHistory });
    el.data = data;
    el.today = today;
    const asked = jest.fn();
    el.addEventListener('needhistory', asked);
    document.body.appendChild(el);
    return { el, asked };
}

const q = (el, s) => el.shadowRoot.querySelector(s);
const qa = (el, s) => [...el.shadowRoot.querySelectorAll(s)];
const answer = (el, extra = {}) => {
    el.history = { day: MONDAY, area: null, entries: ENTRIES, more: false, me: 'u1', loading: false, ...extra };
};

afterEach(() => {
    clearPage();
});

describe('R16 HIST-12 Setup\'s History', () => {
    test('IMPORT-15 an import says the file and rows it came from; nothing else does', async () => {
        const { el } = render();
        answer(el, { entries: [{ ...ENTRIES[1], label: 'Added 3 rooms', from: 'Rooms in Roster.xlsx, rows 2 to 4' }, { ...ENTRIES[2], from: null }] });
        await flush();
        expect(qa(el, '.from').map((n) => n.textContent)).toEqual(['From Rooms in Roster.xlsx, rows 2 to 4']);
    });

    test("asks for today's changes as it opens, says it is loading, then lists them newest first with time, who and what", async () => {
        const { el, asked } = render();
        expect(asked.mock.calls[0][0].detail).toEqual({ day: MONDAY, area: null });
        await flush();
        expect(q(el, '.kv-empty').textContent).toBe('Loading…');
        answer(el);
        await flush();
        // U10: the day and its count, read with a pause between them ("Mon, Dec 7, 3 changes").
        expect([q(el, 'h2').textContent, q(el, 'h2').getAttribute('aria-label')]).toEqual(['Mon, Dec 7 · 3 changes', 'Mon, Dec 7, 3 changes']);
        // Each change: a short bold line of what was done, its details quiet under it, the time and who at the left.
        const rows = qa(el, 'li.kv-row');
        expect(rows.map((r) => [r.querySelector('.time').textContent, r.querySelector('.who').textContent, r.querySelector('b').textContent, r.querySelector('.detail').textContent])).toEqual([
            ['9:20 AM', 'You', 'Undid: added a cover', 'Avery Elmstead in Infants 3'],
            ['9:05 AM', 'Jordan', 'Recorded an absence', 'Blair Cedarline on Mon, Dec 7'],
            ['8:12 AM', 'You', 'Added a cover', 'Avery Elmstead in Infants 3']
        ]);
        // An undone change is tagged; nothing in the list opens.
        expect(rows.map((r) => r.querySelector('.kv-tag')?.textContent ?? '')).toEqual(['', '', 'Undone']);
        expect(qa(el, 'li button')).toHaveLength(0);
        expect(q(el, '.more')).toBeNull();
    });

    test('SHOW-95 U10 a day is chosen as on Coverage, Previous day, Today and Next day, never after today; an answer for another day is not shown', async () => {
        const { el, asked } = render();
        answer(el);
        await flush();
        const today = () => q(el, '[data-nav="today"]');
        expect(qa(el, '.day-nav button').map((b) => b.textContent)).toEqual(['Previous day', 'Today']);
        expect(q(el, 'input[type="date"]')).toBeNull();
        // Today is chosen while today shows: the current date, never "pressed" (U11).
        expect([today().className, today().getAttribute('aria-current'), today().getAttribute('aria-pressed'), today().getAttribute('aria-label')]).toEqual(['kv-button kv-button_secondary kv-button_small kv-focus kv-selected', 'date', null, 'Go to today']);
        q(el, '[data-nav="previous"]').click();
        await flush();
        expect(asked.mock.calls[1][0].detail).toEqual({ day: '2026-12-06', area: null });
        expect([q(el, 'h2').textContent, q(el, 'h2').getAttribute('aria-label')]).toEqual(['Sun, Dec 6', 'Sun, Dec 6']);
        expect([today().className.includes('kv-selected'), today().getAttribute('aria-current')]).toEqual([false, null]);
        expect(q(el, '.kv-empty').textContent).toBe('Loading…');
        q(el, '[data-nav="next"]').click();
        expect(asked.mock.calls[2][0].detail.day).toBe(MONDAY);
        await flush();
        q(el, '[data-nav="previous"]').click();
        q(el, '[data-nav="previous"]').click();
        await flush();
        today().click();
        expect(asked.mock.calls.at(-1)[0].detail.day).toBe(MONDAY);
        // A day in another year says its year.
        el.today = '2027-01-01';
        await flush();
        today().click();
        q(el, '[data-nav="previous"]').click();
        await flush();
        expect(q(el, 'h2').textContent).toBe('Thu, Dec 31, 2026');
    });

    test('one area at a time, as a radio group of chips in the center\'s words; Show all when an area has none', async () => {
        const { el, asked } = render({ data: { ...DATA, words: { room: 'class', rooms: 'classes', cover: 'sub' } } });
        answer(el);
        await flush();
        const chips = qa(el, '[role="radio"]');
        expect(chips.map((c) => c.textContent)).toEqual(['All', 'Subs', 'Absences', 'Usual schedules', 'Classes', 'Teachers', 'Setup', 'Requests', 'Messages']);
        expect(chips.map((c) => c.getAttribute('aria-checked'))[0]).toBe('true');
        expect(chips.map((c) => c.getAttribute('tabindex'))).toEqual(['0', '-1', '-1', '-1', '-1', '-1', '-1', '-1', '-1']);
        chips[4].click();
        await flush();
        expect(asked.mock.calls.at(-1)[0].detail).toEqual({ day: MONDAY, area: 'Rooms' });
        el.history = { day: MONDAY, area: 'Rooms', entries: [], more: false, me: 'u1', loading: false };
        await flush();
        expect(q(el, '.kv-empty').textContent).toBe('No changes to classes on this day.');
        q(el, '[data-action="show-all"]').click();
        expect(asked.mock.calls.at(-1)[0].detail).toEqual({ day: MONDAY, area: null });
        el.history = { day: MONDAY, area: null, entries: [], more: false, me: 'u1', loading: false };
        await flush();
        expect(q(el, '.kv-empty').textContent).toBe('No changes on this day.');
        expect(q(el, '[data-action="show-all"]')).toBeNull();
    });

    test('SHOW-2 a chip\'s plural is made by spelling from the center\'s word, never an added "s"', () => {
        const { el } = render({ data: { ...DATA, words: { cover: 'switch', absence: 'leave day', usualSchedule: 'weekly rota', room: 'class', teacher: 'Educator' } } });
        expect(qa(el, '[role="radio"]').map((c) => c.textContent)).toEqual(['All', 'Switches', 'Leave days', 'Weekly rotas', 'Classes', 'Educators', 'Setup', 'Requests', 'Messages']);
    });

    test('arrow keys, Home and End move the area choice along the chips', async () => {
        const { el, asked } = render();
        await flush();
        const group = q(el, '[role="radiogroup"]');
        const chips = () => qa(el, '[role="radio"]');
        chips()[0].focus();
        chips()[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
        await flush();
        expect(asked.mock.calls.at(-1)[0].detail.area).toBe('Covers');
        chips()[1].dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }));
        expect(asked.mock.calls.at(-1)[0].detail.area).toBe('Messages');
        chips()[8].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
        expect(asked.mock.calls.at(-1)[0].detail.area).toBeNull();
        chips()[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }));
        const before = asked.mock.calls.length;
        group.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }));
        expect(asked).toHaveBeenCalledTimes(before);
    });
});

describe('R16 HIST-13 History\'s limits', () => {
    test('more than 200 that day: "Older entries not shown"; a failure is said; no record values are shown', async () => {
        const { el } = render();
        answer(el, { more: true, entries: ENTRIES.map((e) => ({ ...e, records: '[{"before":{"Reason__c":"Private"}}]' })) });
        await flush();
        expect(q(el, '.more').textContent).toBe('Older entries not shown');
        expect(q(el, 'h2 .kv-title-count').textContent).toBe(' · 3+ changes');
        expect(el.shadowRoot.textContent).not.toContain('Private');
        answer(el, { entries: [ENTRIES[1]] });
        await flush();
        expect(q(el, 'h2 .kv-title-count').textContent).toBe(' · 1 change');
        answer(el, { entries: [], error: "You don't have access to Kvell." });
        await flush();
        expect(q(el, '[role="alert"]').textContent).toBe("You don't have access to Kvell.");
        // SHOW-190: a day that couldn't load says so in the warning's look, never as quiet as an empty day.
        expect(q(el, '[role="alert"]').className).toBe('kv-empty kv-warning');
        expect(q(el, 'h2 .kv-title-count')).toBeNull();
    });

    test('an entry with no time, no label or nobody named still reads; a time zone that is not one falls back to the browser', async () => {
        const { el } = render({ data: { center: { timeZone: 'Eastern' } } });
        answer(el, { entries: [{ id: 'x', area: 'Elsewhere' }] });
        await flush();
        const row = q(el, 'li.kv-row');
        expect([row.querySelector('.time').textContent, row.querySelector('.who').textContent, row.querySelector('b').textContent, row.querySelector('.detail')]).toEqual(['', 'Someone', 'A change', null]);
    });

    test('a today that arrives late asks for that day; one that does not change the day shown asks nothing', async () => {
        const el = createElement('c-kvell-history', { is: KvellHistory });
        el.data = DATA;
        const asked = jest.fn();
        el.addEventListener('needhistory', asked);
        document.body.appendChild(el);
        expect(asked).not.toHaveBeenCalled();
        expect(q(el, 'h2').textContent).toBe('History');
        el.today = MONDAY;
        expect([asked.mock.calls[0][0].detail.day, el.today]).toEqual([MONDAY, MONDAY]);
        q(el, '[data-nav="previous"]').click();
        el.today = '2026-12-08';
        expect(asked).toHaveBeenCalledTimes(2);
        el.today = '2026-12-08';
        expect(asked).toHaveBeenCalledTimes(2);
    });
});

test('History under a department date bar filters once and follows the chosen day', async () => {
    const { el, asked } = render();
    el.historyDay = MONDAY;
    answer(el, { entries: [] });
    await flush();
    expect(qa(el, 'h2, .kv-title-count, [data-nav], [role="radio"]')).toHaveLength(0);
    expect(qa(el, '.kv-empty').map(p => p.textContent)).toEqual(['No changes on this day.']);
    const filter = q(el, 'select[aria-label="Show changes"]');
    expect(filter.options[0].textContent).toBe('All changes');
    filter.value = 'Absences';
    filter.dispatchEvent(new Event('change'));
    expect(asked.mock.calls.at(-1)[0].detail).toEqual({ day: MONDAY, area: 'Absences' });
    answer(el, { area: 'Absences', entries: [ENTRIES[1]] });
    await flush();
    expect(q(el, '.kv-row-what').textContent).toContain('Recorded an absence');
    el.historyDay = '2026-12-06';
    await flush();
    expect(asked.mock.calls.at(-1)[0].detail).toEqual({ day: '2026-12-06', area: 'Absences' });
    expect(q(el, '.kv-row-what')).toBeNull();
    expect(filter.value).toBe('Absences');
    answer(el, { day: '2026-12-06', area: 'Absences', entries: [] });
    await flush();
    q(el, '[data-action="show-all"]').click();
    await flush();
    expect(filter.value).toBe('all');
});

test('the department date bar steps across years and stops at today', () => {
    const today = '2027-01-01';
    const prior = historyDates(today, today, 'previous');
    expect(prior.day).toBe('2026-12-31');
    expect(prior.label).toBe('Thu, Dec 31, 2026');
    expect(prior.away).toBe(true);
    expect(prior.nextDisabled).toBe(false);
    const current = historyDates(prior.day, today, 'next');
    expect(current.day).toBe(today);
    expect(current.nextDisabled).toBe(true);
    expect(historyDates(today, today, 'next')).toEqual(current);
    expect(historyDates('2026-10-01', today, 'today')).toEqual(current);
});
