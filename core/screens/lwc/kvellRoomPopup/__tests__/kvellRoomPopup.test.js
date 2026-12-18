import KvellRoomPopup from 'c/kvellRoomPopup';
import { factText, timesFor } from 'c/kvellRoomPopup';
import { planDay } from 'kvell-test/testRules';
import { placesById } from 'c/coveragePlaces';
import { smallCenter, MONDAY } from 'kvell-test/testCenters';
import { flushTask as flush, clearPage, mount } from 'kvell-test/testSupport';

// The Coverage board's pop-up for one room (D184, D187). Every name is invented.

// Dov, Pre-K's only teacher, out 9:00 to 10:00 and again 12:30 to 13:30: Pre-K is under both times.
const center = (more = {}) =>
    smallCenter({
        absences: [
            { id: 'ab1', teacherId: 't-dov', date: MONDAY, start: '09:00', end: '10:00', reason: 'Dentist' },
            { id: 'ab2', teacherId: 't-dov', date: MONDAY, start: '12:30', end: '13:30', reason: 'Dentist' }
        ],
        ...more
    });

function render(data = center(), request = { roomId: 'r-pre', start: '09:00', end: '10:00' }, extra = {}) {
    return mount('c-kvell-room-popup', KvellRoomPopup, { data, date: MONDAY, plan: planDay(data, MONDAY), request, rooms: [...placesById(data).values()], teachers: data.teachers, ...extra });
}

const $ = (el, selector) => el.shadowRoot.querySelector(selector);
const all = (el, selector) => [...el.shadowRoot.querySelectorAll(selector)];
const texts = (nodes) => nodes.map((n) => n.textContent.trim().replace(/\s+/g, ' '));

async function type(el, text) {
    const box = $(el, 'input.search');
    box.value = text;
    box.dispatchEvent(new CustomEvent('input'));
    await flush();
}

/** A pointer event jsdom can dispatch: PointerEvent's fields on a MouseEvent. */
function pointer(type, target, { x, y, id = 1, kind = 'mouse' }) {
    const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0 });
    Object.assign(event, { pointerId: id, pointerType: kind });
    target.dispatchEvent(event);
}

/** Gives an element a place on the page (jsdom lays nothing out). */
function at(el, left, top, width, height) {
    el.getBoundingClientRect = () => ({ left, top, right: left + width, bottom: top + height, width, height, x: left, y: top });
}

afterEach(() => {
    clearPage();
});

describe('SHOW-203 the pop-up: one room, Close back to the board', () => {
    test('SHOW-203 it is a dialog headed by the room, saying where the gap chosen stands, and Close or Escape closes it', async () => {
        const el = render();
        await flush();
        const dialog = $(el, '[role="dialog"]');
        expect(dialog.getAttribute('aria-modal')).toBe('true');
        expect($(el, '.popup-title').textContent).toBe('Pre-K');
        expect($(el, '.popup-sub').textContent).toBe('0 of 1 teacher, 9:00 AM to 10:00 AM');
        const closed = jest.fn();
        el.addEventListener('close', closed);
        [...el.shadowRoot.querySelectorAll('button')].find((b) => b.textContent === 'Close').click();
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        expect(closed).toHaveBeenCalledTimes(2);
    });
});

describe('SHOW-204 the room\'s day: its people across one clock', () => {
    test('SHOW-204 its own teachers are rows by name, with their time away said', async () => {
        const el = render();
        await flush();
        expect(texts(all(el, '.person-name'))).toEqual(['Dov Test']);
        const bars = all(el, '.row .bar');
        expect(bars.map((b) => b.title)).toContain('Dov Test, 9:00 AM to 10:00 AM: absent');
    });

    test('SHOW-204 someone covering the room is a row of their own, after its own teachers', async () => {
        const data = center({ covers: [{ id: 'c1', teacherId: 't-cara', roomId: 'r-pre', date: MONDAY, start: '09:00', end: '10:00' }] });
        const el = render(data);
        await flush();
        expect(texts(all(el, '.person-name'))).toEqual(['Dov Test', 'Cara Float']);
        expect(all(el, '.row_guest .bar_cover').length).toBe(1);
    });
});

describe('SHOW-207 the gaps: one empty row for each person missing, striped where they are needed', () => {
    test('SHOW-207 each gap is a striped button over its own times, the one asked about chosen', async () => {
        const el = render();
        await flush();
        const gaps = all(el, 'button.gap');
        expect(gaps.map((g) => g.textContent.trim())).toEqual(['9:00 AM to 10:00 AM', '12:30 PM to 1:30 PM']);
        expect(gaps.every((g) => g.className.includes('kv-mark-under'))).toBe(true);
        expect(gaps.map((g) => g.getAttribute('aria-pressed'))).toEqual(['true', 'false']);
        // 9:00 is two hours after a 7:00 open, at 72px an hour.
        expect(gaps[0].style.left).toBe('144px');
    });

    test('SHOW-207 choosing another gap makes the list about it', async () => {
        const el = render();
        await flush();
        all(el, 'button.gap')[1].click();
        await flush();
        await type(el, 'ana');
        expect(texts(all(el, '.card-fact'))).toEqual([`In Toddlers, one to spare during nap`]);
    });
});

describe('SHOW-205 SHOW-206 who to put in: one Search box, every match A to Z with one fact', () => {
    test('SHOW-205 the box says only "Search", takes focus, and shows nobody until something is typed', async () => {
        const el = render();
        await flush();
        const box = $(el, 'input.search');
        expect(box.placeholder).toBe('Search');
        expect(box.getAttribute('aria-label')).toBe('Search');
        expect(el.shadowRoot.activeElement).toBe(box);
        expect(all(el, '.card').length).toBe(0);
    });

    test('SHOW-206 typing shows every active person whose name matches, A to Z, each with one plain fact; nobody ranked', async () => {
        const el = render();
        await flush();
        await type(el, 'a');
        expect(texts(all(el, '.card-name'))).toEqual(['Ana Example', 'Ben Sample', 'Cara Float']);
        expect(texts(all(el, '.card-fact'))).toEqual(['Toddlers would be 1 short', 'Toddlers would be 1 short', 'Free']);
        expect(el.shadowRoot.textContent).not.toMatch(/best|recommend|suggest/i);
        await type(el, 'zz');
        expect($(el, '.no-match').textContent).toBe('No teachers match.');
    });

    test('SHOW-206 a room\'s spare is said once, on the first of its teachers', () => {
        const said = new Set();
        const name = () => 'Toddlers';
        const spare = { fact: { kind: 'spare', roomId: 'r-tod', spare: 1, nap: true }, can: true, whole: true, gives: [] };
        expect(factText(spare, name, undefined, said)).toBe('In Toddlers, one to spare during nap');
        expect(factText(spare, name, undefined, said)).toBe('In Toddlers');
    });

    test('SHOW-206 someone able to give part of the gap says when, not "Free then"', () => {
        const part = { fact: { kind: 'free' }, can: true, whole: false, gives: [{ start: '09:00', end: '09:30' }] };
        expect(factText(part, () => '', undefined, new Set())).toBe('Free · 9:00 AM to 9:30 AM');
    });

    test('SHOW-206 a substitute not scheduled says so, with their phone', async () => {
        const data = center({ teachers: [...smallCenter().teachers, { id: 't-eve', name: 'Eve Sub', role: 'substitute', active: true, mobile: '555-0100' }] });
        const el = render(data);
        await flush();
        await type(el, 'eve');
        expect(texts(all(el, '.card-fact'))).toEqual(['Not scheduled · 555-0100']);
    });
});

describe('SHOW-208 SHOW-209 placing someone: by a tap then a gap, and what it does shown first', () => {
    test('SHOW-209 a card chosen then a gap chosen places them for the times they can give', async () => {
        const el = render();
        await flush();
        await type(el, 'cara');
        const placed = jest.fn();
        el.addEventListener('place', placed);
        $(el, 'button.card').click();
        await flush();
        expect($(el, 'button.card').getAttribute('aria-pressed')).toBe('true');
        // Picked: what placing does is said, and that a message is drafted to them.
        expect(texts(all(el, '.preview-line'))).toEqual(['Cara Float covers Pre-K 9:00 AM to 10:00 AM']);
        expect($(el, '.preview-message').textContent).toBe('Drafts a message to Cara Float');
        expect(all(el, 'button.gap')[0].getAttribute('aria-label')).toBe('Put Cara Float here: 9:00 AM to 10:00 AM');
        all(el, 'button.gap')[0].click();
        expect(placed.mock.calls[0][0].detail).toEqual({ teacherId: 't-cara', times: [{ start: '09:00', end: '10:00' }] });
    });

    test('SHOW-208 someone who would leave a room short says what it does to it before they are placed', async () => {
        const el = render();
        await flush();
        await type(el, 'ana');
        $(el, 'button.card').click();
        await flush();
        expect(texts(all(el, '.preview-line'))).toEqual(['Ana Example covers Pre-K 9:00 AM to 10:00 AM', 'Toddlers goes 1 short 9:00 AM to 10:00 AM']);
    });

    test('SHOW-209 a card chosen again, or Escape, lets it go', async () => {
        const el = render();
        await flush();
        await type(el, 'cara');
        $(el, 'button.card').click();
        await flush();
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        await flush();
        expect($(el, 'button.card').getAttribute('aria-pressed')).toBe('false');
        $(el, 'button.card').click();
        $(el, 'button.card').click();
        await flush();
        expect($(el, 'button.card').getAttribute('aria-pressed')).toBe('false');
    });

    test('SHOW-209 only what they can give is placed; the whole gap when they can give none of it', () => {
        const gap = { start: '09:00', end: '10:00' };
        expect(timesFor({ can: true, gives: [{ start: '08:30', end: '09:30' }] }, gap)).toEqual([{ start: '09:00', end: '09:30' }]);
        expect(timesFor({ can: false, gives: [] }, gap)).toEqual([gap]);
        expect(timesFor(undefined, gap)).toEqual([gap]);
    });
});

describe('SHOW-210 dragging a card onto a gap, with a mouse or a finger', () => {
    for (const kind of ['mouse', 'touch']) {
        test(`SHOW-210 by ${kind}: the gap under the card shows who before letting go, and letting go places them`, async () => {
            const el = render();
            await flush();
            await type(el, 'cara');
            const card = $(el, 'button.card');
            const [gap, later] = all(el, 'button.gap');
            at(card, 20, 400, 150, 48);
            at(gap, 276, 100, 72, 36);
            at(later, 600, 100, 72, 36);
            const placed = jest.fn();
            el.addEventListener('place', placed);
            pointer('pointerdown', card, { x: 30, y: 410, kind });
            pointer('pointermove', card, { x: 31, y: 411, kind }); // a nudge is not a drag
            expect($(el, '.card_ghost')).toBeNull();
            pointer('pointermove', card, { x: 300, y: 110, kind });
            await flush();
            expect($(el, '.card_ghost')).not.toBeNull();
            expect(all(el, 'button.gap')[0].className).toContain('gap_over');
            expect($(el, '.gap-name').textContent).toBe('Cara Float');
            expect($(el, '.preview-message').textContent).toBe('Drafts a message to Cara Float');
            pointer('pointerup', card, { x: 300, y: 110, kind });
            await flush();
            expect(placed.mock.calls[0][0].detail).toEqual({ teacherId: 't-cara', times: [{ start: '09:00', end: '10:00' }] });
            expect($(el, '.card_ghost')).toBeNull();
            // The click a browser sends after the drag doesn't pick the card.
            card.click();
            await flush();
            expect(card.getAttribute('aria-pressed')).toBe('false');
        });
    }

    test('SHOW-210 let go away from every gap places nobody; Escape mid-drag lets go', async () => {
        const el = render();
        await flush();
        await type(el, 'cara');
        const card = $(el, 'button.card');
        at(card, 20, 400, 150, 48);
        all(el, 'button.gap').forEach((g, i) => at(g, 276 + i * 300, 100, 72, 36));
        const placed = jest.fn();
        el.addEventListener('place', placed);
        pointer('pointerdown', card, { x: 30, y: 410 });
        pointer('pointermove', card, { x: 200, y: 300 });
        pointer('pointerup', card, { x: 200, y: 300 });
        pointer('pointerdown', card, { x: 30, y: 410 });
        pointer('pointermove', card, { x: 300, y: 110 });
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        pointer('pointerup', card, { x: 300, y: 110 });
        await flush();
        expect(placed).not.toHaveBeenCalled();
        expect($(el, '.card_ghost')).toBeNull();
    });
});
