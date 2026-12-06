import { createElement } from 'lwc';
import KvellDailyView from 'c/kvellDailyView';
import { planDay } from 'c/coverageRules';
import { smallCenter as data, MONDAY } from '../../../../../../preview/testCenters';

// Invented: Ben is out 9 to 11, so Toddlers is under then; Pre-K keeps its own hours, 9 to 3 (R24).
const benOut = { id: 'a1', teacherId: 't-ben', date: MONDAY, start: '09:00', end: '11:00' };
function center(extra = {}) {
    const input = data({ absences: [benOut], ...extra });
    input.rooms = input.rooms.map((r) => (r.id === 'r-pre' ? { ...r, openTime: '09:00', closeTime: '15:00' } : r));
    return input;
}

function render(input = center()) {
    const el = createElement('c-kvell-daily-view', { is: KvellDailyView });
    el.plan = planDay(input, MONDAY);
    el.rooms = input.rooms;
    document.body.appendChild(el);
    return el;
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
const stops = (el) => [...el.shadowRoot.querySelectorAll('[tabindex="0"]')].map((e) => e.dataset.nav);
const focused = (el) => el.shadowRoot.activeElement?.dataset.nav;
const nav = (el, id) => el.shadowRoot.querySelector(`[data-nav="${id}"]`);
async function press(el, key) {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, composed: true, cancelable: true });
    el.shadowRoot.activeElement.dispatchEvent(event);
    await flush();
    return event.defaultPrevented;
}

afterEach(() => {
    while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
});

describe('SHOW-93 the grid is one Tab stop, moved by the arrow keys (U6)', () => {
    test('one Tab stop, on the first stretch under; room names and every open stretch can take focus, closed time cannot', () => {
        const el = render();
        expect(stops(el)).toEqual(['r-tod|09:00']);
        const names = [...el.shadowRoot.querySelectorAll('.room-name')];
        expect(names.map((n) => [n.dataset.nav, n.getAttribute('tabindex')])).toEqual([['r-tod|head', '-1'], ['r-pre|head', '-1']]);
        // An ordinary stretch is no button, but it can be moved to and says its facts (D78).
        const calm = nav(el, 'r-pre|09:00');
        expect([calm.tagName, calm.getAttribute('tabindex'), calm.className.includes('kv-focus'), calm.querySelector('.sr').textContent]).toEqual(['LI', '-1', true, 'Pre-K, 9:00 AM to 3:00 PM: 1 teacher, needs 1.']);
        const closed = [...el.shadowRoot.querySelectorAll('li[aria-hidden="true"]')];
        expect(closed.length > 0 && closed.every((c) => !c.hasAttribute('tabindex') && !c.dataset.nav)).toBe(true);
    });

    test('with no room under, the Tab stop is the first room\'s first open stretch; with details open, the chosen stretch', async () => {
        const el = render(center({ absences: [] }));
        expect(stops(el)).toEqual(['r-tod|07:00']);
        const under = render();
        under.chosen = { roomId: 'r-tod', start: '09:00', end: '11:00' };
        await flush();
        expect(stops(under)).toEqual(['r-tod|09:00']);
    });

    test('arrows move along a room and across rooms at the same time, Home and End to a room\'s first and last stretch, and stop at the edges', async () => {
        const el = render();
        nav(el, 'r-tod|09:00').focus();
        await flush();
        const moves = [];
        for (const key of ['ArrowUp', 'ArrowUp', 'ArrowRight', 'ArrowRight', 'ArrowDown', 'ArrowDown', 'ArrowDown', 'End', 'Home', 'ArrowLeft', 'ArrowLeft', 'End']) {
            const prevented = await press(el, key);
            moves.push([key, focused(el), prevented]);
        }
        expect(moves).toEqual([
            ['ArrowUp', 'r-tod|07:00', true],
            ['ArrowUp', 'r-tod|head', true],
            ['ArrowRight', 'r-pre|head', true],
            // The last room: it stays put.
            ['ArrowRight', 'r-pre|head', true],
            ['ArrowDown', 'r-pre|09:00', true],
            // Pre-K closes at 3: its closed time is never a stop, so it stays on its last open stretch.
            ['ArrowDown', 'r-pre|09:00', true],
            ['ArrowDown', 'r-pre|09:00', true],
            ['End', 'r-pre|09:00', true],
            ['Home', 'r-pre|09:00', true],
            // Across to Toddlers at 9:00, the stretch under.
            ['ArrowLeft', 'r-tod|09:00', true],
            ['ArrowLeft', 'r-tod|09:00', true],
            ['End', 'r-tod|14:30', true]
        ]);
        expect(stops(el)).toEqual(['r-tod|14:30']);
    });

    test('across to a room not open at that time, the stop goes to its nearest open stretch', async () => {
        // Dov is out 10 to 11 too, so Pre-K's day is three stretches from 9:00; 7:00 is nearest 9:00.
        const el = render(center({ absences: [benOut, { id: 'a2', teacherId: 't-dov', date: MONDAY, start: '10:00', end: '11:00' }] }));
        nav(el, 'r-tod|07:00').focus();
        await flush();
        await press(el, 'ArrowRight');
        expect(focused(el)).toBe('r-pre|09:00');
    });

    test('focus landing anywhere in the grid becomes the Tab stop, and it stays there when the grid is drawn again', async () => {
        const el = render();
        nav(el, 'r-pre|09:00').focus();
        await flush();
        expect(stops(el)).toEqual(['r-pre|09:00']);
        el.words = { room: 'class' };
        await flush();
        expect(stops(el)).toEqual(['r-pre|09:00']);
        // A stop that is gone (the day changed) goes back to the first stretch under.
        nav(el, 'r-tod|09:00').focus();
        await flush();
        el.plan = planDay(center({ absences: [{ ...benOut, start: '10:00' }] }), MONDAY);
        await flush();
        expect(stops(el)).toEqual(['r-tod|10:00']);
    });

    test('keys pressed in the details beside a stretch, and other keys, are left alone', async () => {
        const el = render();
        nav(el, 'r-tod|09:00').focus();
        await flush();
        expect(await press(el, 'a')).toBe(false);
        expect(focused(el)).toBe('r-tod|09:00');
        const typed = new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, composed: true, cancelable: true });
        el.shadowRoot.querySelector('.scroller').dispatchEvent(typed);
        expect(typed.defaultPrevented).toBe(false);
        // Focus on the grid itself (not a stretch or a room's name) moves no stop.
        el.shadowRoot.querySelector('.scroller').dispatchEvent(new FocusEvent('focusin', { bubbles: true, composed: true }));
        await flush();
        expect(stops(el)).toEqual(['r-tod|09:00']);
    });
});
