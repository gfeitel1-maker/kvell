import { createElement } from 'lwc';
import KvellApp from 'c/kvellApp';
import { smallCenter, MONDAY } from 'kvell-test/testCenters';
import { flush, clearPage, pressEscape } from 'kvell-test/testSupport';

// Every name here is invented (core/preview/testCenters). Ben is out 9 to 11, so Toddlers is 1 of 2;
// Dana marked it fine 9:00 to 10:15 (D92).
const benOut = { id: 'a1', teacherId: 't-ben', date: MONDAY, start: '09:00', end: '11:00' };
const mark = { id: 'o1', roomId: 'r-tod', date: MONDAY, start: '09:00', end: '10:15', by: 'Dana', note: 'Field trip' };
// The whole of Ben's absence, 9 to 11, marked fine by Dana.
const whole = { ...mark, id: 'o2', end: '11:00' };
const caraIn = { id: 'c1', teacherId: 't-cara', roomId: 'r-tod', date: MONDAY, start: '10:15', end: '11:00' };

async function render(data) {
    const el = createElement('c-kvell-app', { is: KvellApp });
    el.data = data;
    el.today = MONDAY;
    document.body.appendChild(el);
    // Kvell opens on Today (SHOW-638); these choose it again, as from the list of screens.
    el.shadowRoot.querySelector('c-kvell-nav')?.dispatchEvent(new CustomEvent('navigate', { detail: { screen: 'home' } }));
    await Promise.resolve();
    el.shadowRoot.activeElement?.blur(); // as Kvell opens, focus on the page itself
    return el;
}

async function onTheGrid(data) {
    const el = await render(data);
    el.shadowRoot.querySelector('c-kvell-nav').dispatchEvent(new CustomEvent('navigate', { detail: { screen: 'day' } }));
    await flush();
    return el;
}

const view = (el) => el.shadowRoot.querySelector('c-kvell-daily-view');
const panel = (el) => el.shadowRoot.querySelector('c-kvell-room-popup');
const inPanel = (el, selector) => panel(el)?.shadowRoot.querySelector(selector) ?? null;
/** What the room's pop-up says of the mark: its words, "It's fine" offered, or neither. */
const markShown = (el) => (inPanel(el, '[data-fine]') ? inPanel(el, '.fine-words').textContent.trim() : inPanel(el, '[data-action="mark-fine"]') ? 'offers It\'s fine' : 'neither');
const escape = () => pressEscape();

afterEach(() => {
    clearPage();
});

describe('ACT-60 ACT-61 the room\'s pop-up shows the mark as the records have it now', () => {
    test('ACT-61 a mark removed elsewhere is gone from the room\'s pop-up on the reload, and "It\'s fine" is offered again', async () => {
        const el = await onTheGrid(smallCenter({ absences: [benOut], overrides: [mark] }));
        view(el).shadowRoot.querySelector('button.seg[data-room-id="r-tod"][data-start="09:00"]').click();
        await flush();
        expect(markShown(el)).toBe('Marked fine by Dana until 10:15 AM: fewer children.');
        el.data = smallCenter({ absences: [benOut], overrides: [] });
        await flush();
        expect(markShown(el)).toBe('offers It\'s fine');
    });

    test('ACT-60 a mark made elsewhere shows in the room\'s pop-up on the reload, and "It\'s fine" is no longer offered', async () => {
        const el = await onTheGrid(smallCenter({ absences: [benOut] }));
        view(el).shadowRoot.querySelector('button.seg[data-room-id="r-tod"][data-start="09:00"]').click();
        await flush();
        expect(markShown(el)).toBe('offers It\'s fine');
        el.data = smallCenter({ absences: [benOut], overrides: [whole] });
        await flush();
        expect(markShown(el)).toBe('Marked fine by Dana until 11:00 AM: fewer children.');
    });

    test('ACT-60 ACT-61 opened by another screen asking to open the day at a stretch marked fine (the home\'s request), the room\'s pop-up shows the mark, never "It\'s fine" again', async () => {
        const el = await render(smallCenter({ absences: [benOut], overrides: [mark] }));
        el.shadowRoot.querySelector('c-kvell-home').dispatchEvent(new CustomEvent('openday', { detail: { date: MONDAY, roomId: 'r-tod', start: '09:00', end: '10:15' } }));
        await flush();
        expect(markShown(el)).toBe('Marked fine by Dana until 10:15 AM: fewer children.');
    });
});

describe('ACT-60 SHOW-26 marks made elsewhere while the stretch is open', () => {
    test('ACT-60 "It\'s fine" open with times typed, the stretch marked elsewhere: the form is gone on the reload, Escape closes the room\'s pop-up, and the times typed never come back', async () => {
        const el = await onTheGrid(smallCenter({ absences: [benOut] }));
        view(el).shadowRoot.querySelector('button.seg[data-room-id="r-tod"][data-start="09:00"]').click();
        await flush();
        inPanel(el, '[data-action="mark-fine"]').click();
        await flush();
        const from = inPanel(el, '[data-fine-field="start"]');
        from.value = '09:30';
        from.dispatchEvent(new CustomEvent('input'));
        el.data = smallCenter({ absences: [benOut], overrides: [whole] });
        await flush();
        expect([markShown(el), inPanel(el, '[data-fine-form]') === null]).toEqual(['Marked fine by Dana until 11:00 AM: fewer children.', true]);
        // The mark removed again elsewhere: "It's fine" is offered, not the form with 9:30 in it.
        el.data = smallCenter({ absences: [benOut] });
        await flush();
        expect([markShown(el), inPanel(el, '[data-fine-form]') === null]).toEqual(['offers It\'s fine', true]);
        el.data = smallCenter({ absences: [benOut], overrides: [whole] });
        await flush();
        escape(el);
        await flush();
        expect(panel(el) === null).toBe(true);
    });

    test('SHOW-26 a mark made elsewhere over only part of the open stretch: the room\'s pop-up closes and focus goes to the title, as when its room is gone', async () => {
        const el = await onTheGrid(smallCenter({ absences: [benOut] }));
        view(el).shadowRoot.querySelector('button.seg[data-room-id="r-tod"][data-start="09:00"]').click();
        await flush();
        expect(inPanel(el, '[data-action="mark-fine"]') !== null).toBe(true);
        el.data = smallCenter({ absences: [benOut], overrides: [mark] });
        await flush();
        expect([panel(el) === null, el.shadowRoot.activeElement === el.shadowRoot.querySelector('.title')]).toEqual([true, true]);
    });
});

describe('SHOW-26 a marked stretch split by a cover made elsewhere', () => {
    test('SHOW-26 a cover made elsewhere over part of an open marked stretch splits it between marked and unmarked times: the room\'s pop-up closes and focus goes to the title', async () => {
        const el = await onTheGrid(smallCenter({ absences: [benOut], overrides: [whole] }));
        view(el).shadowRoot.querySelector('button.seg[data-room-id="r-tod"][data-start="09:00"]').click();
        await flush();
        expect(markShown(el)).toBe('Marked fine by Dana until 11:00 AM: fewer children.');
        el.data = smallCenter({ absences: [benOut], overrides: [whole], covers: [{ ...caraIn, start: '10:00' }] });
        await flush();
        expect([panel(el) === null, el.shadowRoot.activeElement === el.shadowRoot.querySelector('.title')]).toEqual([true, true]);
    });
});

describe('ACT-18 ACT-61 a Remove question left open after what it asks about is gone elsewhere', () => {
    test('ACT-18 the cover removed elsewhere: Escape closes the room\'s pop-up at once', async () => {
        const el = await onTheGrid(smallCenter({ absences: [benOut], covers: [caraIn] }));
        view(el).dispatchEvent(new CustomEvent('assigncover', { detail: { roomId: 'r-tod', start: '09:00', end: '11:00' } }));
        await flush();
        inPanel(el, '[data-action="ask-remove"][data-cover-id="c1"]').click();
        await flush();
        expect(inPanel(el, '[data-action="remove"][data-cover-id="c1"]') !== null).toBe(true);
        el.data = smallCenter({ absences: [benOut], covers: [] });
        await flush();
        escape(el);
        await flush();
        expect(panel(el) === null).toBe(true);
    });

    test('ACT-61 the mark removed elsewhere: Escape closes the room\'s pop-up at once', async () => {
        const el = await onTheGrid(smallCenter({ absences: [benOut], overrides: [mark] }));
        view(el).shadowRoot.querySelector('button.seg[data-room-id="r-tod"][data-start="09:00"]').click();
        await flush();
        inPanel(el, '[data-action="ask-remove-fine"]').click();
        await flush();
        expect(inPanel(el, '[data-action="remove-fine"]') !== null).toBe(true);
        el.data = smallCenter({ absences: [benOut], overrides: [] });
        await flush();
        escape(el);
        await flush();
        expect(panel(el) === null).toBe(true);
    });

    test('ACT-18 ACT-61 still there, the question is answered Keep by Escape, as before', async () => {
        const el = await onTheGrid(smallCenter({ absences: [benOut], covers: [caraIn] }));
        view(el).dispatchEvent(new CustomEvent('assigncover', { detail: { roomId: 'r-tod', start: '09:00', end: '11:00' } }));
        await flush();
        inPanel(el, '[data-action="ask-remove"][data-cover-id="c1"]').click();
        await flush();
        el.data = smallCenter({ absences: [benOut], covers: [caraIn] });
        await flush();
        escape(el);
        await flush();
        expect([panel(el) !== null, inPanel(el, '[data-action="remove"][data-cover-id="c1"]') === null, inPanel(el, '[data-action="ask-remove"][data-cover-id="c1"]') !== null]).toEqual([true, true, true]);
    });
});
