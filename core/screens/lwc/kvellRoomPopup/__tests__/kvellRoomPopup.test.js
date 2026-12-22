import KvellRoomPopup from 'c/kvellRoomPopup';
import { factText, timesFor, shortTimes } from 'c/kvellRoomPopup';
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
        expect($(el, '.kv-panel-title').textContent).toBe('Pre-K');
        expect($(el, '.kv-dialog-sub').textContent).toBe('9:00 AM to 10:00 AM, 0 of 1 teacher');
        const closed = jest.fn();
        el.addEventListener('close', closed);
        [...el.shadowRoot.querySelectorAll('button')].find((b) => b.textContent === 'Close').click();
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        expect(closed).toHaveBeenCalledTimes(2);
    });
});

describe('SHOW-623 the room\'s pop-up keeps Tab inside it', () => {
    test('SHOW-623 Tab from its last control goes to Close, Shift+Tab from Close to its last; Escape still closes', async () => {
        const el = render();
        await flush();
        const dialog = $(el, '[role="dialog"]');
        const controls = [...dialog.querySelectorAll('button:not([disabled]), input:not([disabled])')];
        const close = $(el, '[data-action="close"]');
        expect(controls[0]).toBe(close);
        const last = controls[controls.length - 1];
        last.focus();
        let tab = new KeyboardEvent('keydown', { key: 'Tab', cancelable: true, bubbles: true });
        window.dispatchEvent(tab);
        expect([tab.defaultPrevented, el.shadowRoot.activeElement]).toEqual([true, close]);
        tab = new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, cancelable: true, bubbles: true });
        window.dispatchEvent(tab);
        expect([tab.defaultPrevented, el.shadowRoot.activeElement]).toEqual([true, last]);
        // In the middle (a gap on the clock), Tab moves as usual.
        expect(controls.length).toBeGreaterThan(2);
        controls[1].focus();
        tab = new KeyboardEvent('keydown', { key: 'Tab', cancelable: true, bubbles: true });
        window.dispatchEvent(tab);
        expect(tab.defaultPrevented).toBe(false);
        const closed = jest.fn();
        el.addEventListener('close', closed);
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        expect(closed).toHaveBeenCalledTimes(1);
    });

    test('SHOW-623 a Tab the browser takes out of the pop-up, behind the scrim, comes straight back to Close', async () => {
        const behind = document.createElement('button');
        document.body.appendChild(behind);
        const el = render();
        await flush();
        const dialog = $(el, '[role="dialog"]');
        const controls = [...dialog.querySelectorAll('button:not([disabled]), input:not([disabled])')];
        controls[1].focus();
        const tab = new KeyboardEvent('keydown', { key: 'Tab', cancelable: true, bubbles: true });
        window.dispatchEvent(tab);
        expect(tab.defaultPrevented).toBe(false);
        behind.focus();
        expect(el.shadowRoot.activeElement === $(el, '[data-action="close"]')).toBe(true);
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

    test('SHOW-204 SHOW-294 R44 a home teacher in a meeting is shown away on the clock, by the meeting\'s name', async () => {
        const data = center({ meetings: [{ id: 'mt1', teacherId: 't-dov', name: 'Staff meeting', key: 'k1', repeats: 'weekly', weekday: 1, start: '10:00', end: '11:00' }] });
        const el = render(data);
        await flush();
        expect(all(el, '.row .bar').map((b) => b.title)).toContain('Dov Test, 10:00 AM to 11:00 AM: Staff meeting');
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
        expect(gaps.map((g) => g.textContent.trim())).toEqual(['9:00–10:00', '12:30–1:30']);
        expect(gaps.every((g) => g.className.includes('kv-mark-under'))).toBe(true);
        expect(gaps.map((g) => g.getAttribute('aria-pressed'))).toEqual(['true', 'false']);
        // 9:00 is two hours after a 7:00 open, at 160px an hour, so a half hour's times fit their block.
        expect(gaps[0].style.left).toBe('320px');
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
            expect($(el, '.kv-drag-ghost')).toBeNull();
            pointer('pointermove', card, { x: 300, y: 110, kind });
            await flush();
            expect($(el, '.kv-drag-ghost')).not.toBeNull();
            expect(all(el, 'button.gap')[0].className).toContain('gap_over');
            expect($(el, '.gap-name').textContent).toBe('Cara Float');
            expect($(el, '.preview-message').textContent).toBe('Drafts a message to Cara Float');
            pointer('pointerup', card, { x: 300, y: 110, kind });
            await flush();
            expect(placed.mock.calls[0][0].detail).toEqual({ teacherId: 't-cara', times: [{ start: '09:00', end: '10:00' }] });
            expect($(el, '.kv-drag-ghost')).toBeNull();
            // Placed, Search is cleared, so the card is gone before the browser's click after the drag; the
            // next real tap on a card is a tap.
            expect($(el, 'button.card')).toBeNull();
            await type(el, 'cara');
            const next = $(el, 'button.card');
            pointer('pointerdown', next, { x: 30, y: 410, kind });
            pointer('pointerup', next, { x: 30, y: 410, kind });
            next.click();
            await flush();
            expect(next.getAttribute('aria-pressed')).toBe('true');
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
        // The click after letting go of a drag Escape ended doesn't pick the card.
        card.click();
        await flush();
        expect(placed).not.toHaveBeenCalled();
        expect([$(el, '.kv-drag-ghost'), card.getAttribute('aria-pressed')]).toEqual([null, 'false']);
        // The browser taking the pointer back over a gap places nobody either.
        pointer('pointerdown', card, { x: 30, y: 410 });
        pointer('pointermove', card, { x: 300, y: 110 });
        pointer('pointercancel', card, { x: 300, y: 110 });
        await flush();
        expect(placed).not.toHaveBeenCalled();
    });

    test('SHOW-210 only a gap in view counts: not one scrolled under the names or out of the day shown', async () => {
        const el = render();
        await flush();
        await type(el, 'cara');
        const card = $(el, 'button.card');
        at(card, 20, 400, 150, 48);
        at($(el, '.clock'), 0, 50, 700, 200);
        // The first gap scrolled sideways under the names (the first 140px), the second in view.
        const [hidden, shown] = all(el, 'button.gap');
        at(hidden, 60, 100, 72, 36);
        at(shown, 400, 100, 72, 36);
        const placed = jest.fn();
        el.addEventListener('place', placed);
        pointer('pointerdown', card, { x: 30, y: 410 });
        pointer('pointermove', card, { x: 80, y: 110 });
        pointer('pointerup', card, { x: 80, y: 110 });
        await flush();
        expect(placed).not.toHaveBeenCalled();
        pointer('pointerdown', card, { x: 30, y: 410 });
        pointer('pointermove', card, { x: 420, y: 110 });
        pointer('pointerup', card, { x: 420, y: 110 });
        // Placed on the 12:30 gap (for the times Cara can give of it).
        expect(placed).toHaveBeenCalledTimes(1);
        expect(placed.mock.calls[0][0].detail.times.every((x) => x.start >= '12:30' && x.end <= '13:30')).toBe(true);
    });
});

describe('D191 the pop-up on a computer: readable gaps, a line that keeps its place, and on to the next', () => {
    test('SHOW-207 each row of gaps is labelled Short, its times said short, whole on hover; rows end where the day does', async () => {
        const el = render();
        await flush();
        expect(texts(all(el, '.gap-label'))).toEqual(['Short']);
        const gap = $(el, 'button.gap');
        expect([gap.textContent.trim(), gap.title, gap.getAttribute('aria-label')]).toEqual(['9:00–10:00', '9:00 AM to 10:00 AM', 'Short 9:00 AM to 10:00 AM']);
        expect([shortTimes('10:45', '11:15'), shortTimes('11:30', '12:30'), shortTimes('13:00', '13:30')]).toEqual(['10:45–11:15', '11:30 AM–12:30 PM', '1:00–1:30']);
        const css = require('fs').readFileSync(require('path').join(__dirname, '..', 'kvellRoomPopup.css'), 'utf8');
        expect(css).toMatch(/\.track \{[^}]*overflow: hidden;/);
    });

    test('SHOW-203 SHOW-204 the gap\'s dots beside its times; someone absent then says so under their name; today\'s now line', async () => {
        const el = render(center(), undefined, { now: '09:30' });
        await flush();
        expect(all(el, '.kv-dialog-sub .kv-dot').map((d) => d.className)).toEqual(['kv-dot']);
        expect(texts(all(el, '.person-sub'))).toEqual(['Absent']);
        // 9:30 is two and a half hours after a 7:00 open, past the 140px names, at 160px an hour.
        expect($(el, '.now-line').style.left).toBe('540px');
        clearPage();
        const later = render(center(), undefined, { now: null });
        await flush();
        expect($(later, '.now-line')).toBeNull();
    });

    test('SHOW-208 a card chosen offers Put in for its times and Cancel; the line under the day is under the gaps', async () => {
        const el = render();
        await flush();
        expect($(el, '.preview-idle').textContent).toBe('Choose a striped time, then drag someone onto it or choose them.');
        await type(el, 'cara');
        $(el, 'button.card').click();
        await flush();
        const put = $(el, '[data-action="put-in"]');
        expect(put.textContent).toBe('Put in, 9:00 AM to 10:00 AM');
        $(el, '[data-action="unpick"]').click();
        await flush();
        expect([$(el, '[data-action="put-in"]'), $(el, 'button.card').getAttribute('aria-pressed')]).toEqual([null, 'false']);
        $(el, 'button.card').click();
        await flush();
        const placed = jest.fn();
        el.addEventListener('place', placed);
        $(el, '[data-action="put-in"]').click();
        expect(placed.mock.calls[0][0].detail).toEqual({ teacherId: 't-cara', times: [{ start: '09:00', end: '10:00' }] });
        const order = all(el, '.clock, .preview, input.search').map((n) => n.className.split(' ')[0]);
        expect(order).toEqual(['clock', 'preview', 'search']);
    });

    test('SHOW-209 once placed it stays open, says what was saved, offers the same person\'s other times, and moves on to the next short time', async () => {
        const el = render();
        await flush();
        await type(el, 'cara');
        $(el, 'button.card').click();
        await flush();
        $(el, '[data-action="put-in"]').click();
        await flush();
        // Until the save comes back the 9:00 gap is still short, so it stays on it; Search is cleared.
        expect([$(el, '.kv-dialog-sub span').textContent, $(el, 'input.search').value]).toEqual(['9:00 AM to 10:00 AM', '']);
        // Saved and reloaded: 9:00 is covered, so it moves on to 12:30.
        const data = center({ covers: [{ id: 'c1', teacherId: 't-cara', roomId: 'r-pre', date: MONDAY, start: '09:00', end: '10:00' }] });
        el.data = data;
        el.plan = planDay(data, MONDAY);
        await flush();
        expect([$(el, '.kv-dialog-sub span').textContent, $(el, 'input.search').value, all(el, 'button.gap').map((g) => g.getAttribute('aria-pressed'))]).toEqual(['12:30 PM to 1:30 PM', '', ['true']]);
        el.said = 'Cara Float is now covering Pre-K, 9:00 AM to 10:00 AM.';
        el.also = { label: 'Also cover Pre-K with Cara Float', rows: [{ key: '12:30', start: '12:30', end: '13:30', label: 'Also cover Pre-K 12:30 PM to 1:30 PM with Cara Float' }], allLabel: null };
        await flush();
        expect($(el, '.preview-idle').textContent).toBe('Cara Float is now covering Pre-K, 9:00 AM to 10:00 AM.');
        const also = jest.fn();
        el.addEventListener('also', also);
        $(el, '[data-action="also"]').click();
        expect(also.mock.calls[0][0].detail).toEqual({ start: '12:30', end: '13:30' });
    });

    test('SHOW-210 the dragged copy rides just above the pointer, so the gap under it and the line below stay in view', async () => {
        const el = render();
        await flush();
        await type(el, 'cara');
        const card = $(el, 'button.card');
        at(card, 20, 400, 160, 80);
        pointer('pointerdown', card, { x: 30, y: 410 });
        pointer('pointermove', card, { x: 300, y: 110 });
        const ghost = $(el, '.kv-drag-ghost');
        // Its bottom 12px above the pointer, its left 12px before it.
        expect(ghost.style.transform).toBe('translate(288px, 18px)');
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        expect($(el, '.kv-drag-ghost')).toBeNull();
    });
});

describe('D191 moving on, and what a stretch first chosen keeps', () => {
    test('SHOW-207 a stretch with no lead (R13a) is a gap in a "No lead" row, less any part of it already short', async () => {
        const data = center();
        const plan = planDay(data, MONDAY);
        const noLead = { ...plan, rooms: plan.rooms.map((r) => (r.roomId === 'r-pre' ? { ...r, under: [{ start: '09:00', end: '10:00', short: 1 }], noLead: [{ start: '09:00', end: '11:00' }] } : r)) };
        const el = render(data, { roomId: 'r-pre', start: '09:00', end: '10:00' }, { plan: noLead });
        await flush();
        expect(texts(all(el, '.gap-label'))).toEqual(['Short', 'No lead']);
        const gaps = all(el, 'button.gap');
        expect(gaps.map((g) => [g.title, g.getAttribute('aria-label')])).toEqual([
            ['9:00 AM to 10:00 AM', 'Short 9:00 AM to 10:00 AM'],
            ['10:00 AM to 11:00 AM', 'No lead 10:00 AM to 11:00 AM']
        ]);
    });

    test('SHOW-209 SHOW-24 placed with Put in: focus goes to Search; a gap still short after the save stays chosen', async () => {
        const data = center();
        const plan = planDay(data, MONDAY);
        const twoShort = (short) => ({ ...plan, rooms: plan.rooms.map((r) => (r.roomId === 'r-pre' ? { ...r, under: [{ start: '09:00', end: '10:00', short }, { start: '12:30', end: '13:30', short: 1 }] } : r)) });
        const el = render(data, { roomId: 'r-pre', start: '09:00', end: '10:00' }, { plan: twoShort(2) });
        await flush();
        await type(el, 'cara');
        $(el, 'button.card').click();
        await flush();
        $(el, '[data-action="put-in"]').focus();
        $(el, '[data-action="put-in"]').click();
        await flush();
        expect(el.shadowRoot.activeElement).toBe($(el, 'input.search'));
        // Saved: one of the two still missing at 9:00, so the pop-up stays on 9:00, not on to 12:30.
        el.plan = twoShort(1);
        await flush();
        expect($(el, '.kv-dialog-sub span').textContent).toBe('9:00 AM to 10:00 AM');
        el.plan = { ...plan, rooms: plan.rooms.map((r) => (r.roomId === 'r-pre' ? { ...r, under: [{ start: '12:30', end: '13:30', short: 1 }] } : r)) };
        await flush();
        expect($(el, '.kv-dialog-sub span').textContent).toBe('12:30 PM to 1:30 PM');
    });

    test('ACT-61 the mark over the stretch first chosen shows only while the pop-up is on it; moved on, "It\'s fine" is offered for the gap', async () => {
        const fine = { overrideId: 'o1', roomId: 'r-pre', date: MONDAY, start: '11:00', end: '12:00', note: '', by: 'Dana' };
        const el = render(center(), { roomId: 'r-pre', start: '09:00', end: '10:00', fine });
        await flush();
        expect([$(el, '[data-fine]') !== null, $(el, '[data-action="mark-fine"]')]).toEqual([true, null]);
        all(el, 'button.gap')[1].click();
        await flush();
        expect([$(el, '[data-fine]'), $(el, '[data-action="mark-fine"]') !== null]).toEqual([null, true]);
    });
});
