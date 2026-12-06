import { createElement } from 'lwc';
import KvellHistory from 'c/kvellHistory';

const MONDAY = '2026-12-07';
const DATA = { center: { timeZone: 'America/New_York' }, words: {} };
const ENTRIES = [
    { id: 'h3', label: 'Undid: added a cover, Avery Elmstead in Infants 3', area: 'Covers', action: 'Undone', at: '2026-12-07T14:20:00.000Z', by: 'Dana', byId: 'u1', undone: false, isUndo: true },
    { id: 'h2', label: 'Recorded an absence, Blair Cedarline on Monday, December 7', area: 'Absences', action: 'Added', at: '2026-12-07T14:05:00.000Z', by: 'Jordan', byId: 'u2', undone: false },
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

const flush = () => Promise.resolve();
const q = (el, s) => el.shadowRoot.querySelector(s);
const qa = (el, s) => [...el.shadowRoot.querySelectorAll(s)];
const answer = (el, extra = {}) => {
    el.history = { day: MONDAY, area: null, entries: ENTRIES, more: false, me: 'u1', loading: false, ...extra };
};

afterEach(() => {
    while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
});

describe('R16 HIST-12 the History screen', () => {
    test("asks for today's changes as it opens, says it is loading, then lists them newest first with time, who and what", async () => {
        const { el, asked } = render();
        expect(asked.mock.calls[0][0].detail).toEqual({ day: MONDAY, area: null });
        await flush();
        expect(q(el, '.kv-empty').textContent).toBe('Loading the history…');
        answer(el);
        await flush();
        expect(q(el, 'h2').textContent).toBe('Today, Monday, December 7, 20263 changes');
        const rows = qa(el, 'li.kv-row');
        expect(rows.map((r) => [r.querySelector('.when').textContent, r.querySelector('b').textContent, r.querySelector('.kv-row-what span').textContent])).toEqual([
            ['9:20 AM', 'Undid: added a cover, Avery Elmstead in Infants 3', 'You · Covers'],
            ['9:05 AM', 'Recorded an absence, Blair Cedarline on Monday, December 7', 'Jordan · Absences'],
            ['8:12 AM', 'Added a cover, Avery Elmstead in Infants 3', 'You · Covers']
        ]);
        // An undone change is tagged; nothing in the list opens.
        expect(rows.map((r) => r.querySelector('.kv-tag')?.textContent ?? '')).toEqual(['', '', 'Undone']);
        expect(qa(el, 'li button')).toHaveLength(0);
        expect(q(el, '.more')).toBeNull();
    });

    test('a day is chosen with the day links or the date, never after today; an answer for another day is not shown', async () => {
        const { el, asked } = render();
        answer(el);
        await flush();
        expect(q(el, '[data-nav="next"]').getAttribute('aria-disabled')).toBe('true');
        q(el, '[data-nav="next"]').click();
        expect(asked).toHaveBeenCalledTimes(1);
        q(el, '[data-nav="previous"]').click();
        await flush();
        expect(asked.mock.calls[1][0].detail).toEqual({ day: '2026-12-06', area: null });
        expect(q(el, 'h2').textContent).toBe('Sunday, December 6, 2026');
        expect(q(el, '.kv-empty').textContent).toBe('Loading the history…');
        expect(q(el, '[data-nav="next"]').getAttribute('aria-disabled')).toBe('false');
        q(el, '[data-nav="next"]').click();
        expect(asked.mock.calls[2][0].detail.day).toBe(MONDAY);
        const input = q(el, 'input[type="date"]');
        expect(input.getAttribute('max')).toBe(MONDAY);
        input.value = '2026-11-30';
        input.dispatchEvent(new CustomEvent('change'));
        expect(asked.mock.calls[3][0].detail.day).toBe('2026-11-30');
        input.value = '';
        input.dispatchEvent(new CustomEvent('change'));
        expect(asked).toHaveBeenCalledTimes(4);
    });

    test('one area at a time, as a radio group of chips in the center\'s words; Show all when an area has none', async () => {
        const { el, asked } = render({ data: { ...DATA, words: { room: 'class', rooms: 'classes', cover: 'sub' } } });
        answer(el);
        await flush();
        const chips = qa(el, '[role="radio"]');
        expect(chips.map((c) => c.textContent)).toEqual(['All', 'Subs', 'Absences', 'Usual schedules', 'Classes', 'Teachers', 'Setup', 'Requests', 'Messages']);
        expect(chips.map((c) => c.getAttribute('aria-checked'))[0]).toBe('true');
        expect(chips.map((c) => c.getAttribute('tabindex'))).toEqual(['0', '-1', '-1', '-1', '-1', '-1', '-1', '-1', '-1']);
        expect(q(el, '.kv-row-what span').textContent).toBe('You · Subs');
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

describe('R16 HIST-13 the History screen\'s limits', () => {
    test('more than 200 that day: "Older entries not shown"; a failure is said; no record values are shown', async () => {
        const { el } = render();
        answer(el, { more: true, entries: ENTRIES.map((e) => ({ ...e, records: '[{"before":{"Reason__c":"Private"}}]' })) });
        await flush();
        expect(q(el, '.more').textContent).toBe('Older entries not shown');
        expect(q(el, 'h2 .count').textContent).toBe('3+ changes');
        expect(el.shadowRoot.textContent).not.toContain('Private');
        answer(el, { entries: [ENTRIES[1]] });
        await flush();
        expect(q(el, 'h2 .count').textContent).toBe('1 change');
        answer(el, { entries: [], error: "You don't have access to Kvell." });
        await flush();
        expect(q(el, '[role="alert"]').textContent).toBe("You don't have access to Kvell.");
        expect(q(el, 'h2 .count')).toBeNull();
    });

    test('an entry with no time, no label or nobody named still reads; a time zone that is not one falls back to the browser', async () => {
        const { el } = render({ data: { center: { timeZone: 'Eastern' } } });
        answer(el, { entries: [{ id: 'x', area: 'Elsewhere' }] });
        await flush();
        const row = q(el, 'li.kv-row');
        expect([row.querySelector('.when').textContent, row.querySelector('b').textContent, row.querySelector('.kv-row-what span').textContent]).toEqual(['', 'A change', 'Someone']);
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
        expect(asked.mock.calls[0][0].detail.day).toBe(MONDAY);
        q(el, '[data-nav="previous"]').click();
        el.today = '2026-12-08';
        expect(asked).toHaveBeenCalledTimes(2);
        el.today = '2026-12-08';
        expect(asked).toHaveBeenCalledTimes(2);
    });
});
