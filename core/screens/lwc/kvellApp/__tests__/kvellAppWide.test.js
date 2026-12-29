import { createElement } from 'lwc';
import KvellApp from 'c/kvellApp';
import { smallCenter, MONDAY } from 'kvell-test/testCenters';
// The bar is taken just after a screen draws (kvellBar), so a whole task passes before looking.
import { flushTask as flush, clearPage } from 'kvell-test/testSupport';

// Ben is out 9 to 11, so Toddlers is under then. Invented names only.
const busy = (extra = {}) => smallCenter({ absences: [{ id: 'a1', teacherId: 't-ben', date: MONDAY, start: '09:00', end: '11:00' }], messages: [], ...extra });

let narrow;
/** The window as matchMedia reports it: wider than 900px (D151) unless said, never a phone. */
function mockWide(wide = true) {
    narrow = { matches: !wide, listeners: [], addEventListener: jest.fn((type, fn) => narrow.listeners.push(fn)), removeEventListener: jest.fn() };
    window.matchMedia = jest.fn((query) => (query.includes('900px') ? narrow : { matches: false, addEventListener: jest.fn(), removeEventListener: jest.fn() }));
}

async function render(data = busy()) {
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

const q = (el, selector) => el.shadowRoot.querySelector(selector);
const qq = (el, selector) => [...el.shadowRoot.querySelectorAll(selector)];
const go = (el, screen, extra = {}) => q(el, 'c-kvell-nav').dispatchEvent(new CustomEvent('navigate', { detail: { screen, ...extra } }));

beforeEach(() => mockWide());
afterEach(() => {
    clearPage();
    delete window.matchMedia;
});

describe('SHOW-740 SHOW-143 wider than 900px every screen, This week too, opens under one top bar, Coverage\'s (D218)', () => {
    const SCREENS = [
        ['home', 'This week'],
        ['day', 'Coverage'],
        ['calendar', 'Calendar'],
        ['rooms', 'Rooms'],
        ['teachers', 'Teachers'],
        ['leave', 'Time off'],
        ['tosend', 'To send'],
        ['setup', 'Setup']
    ];

    test('SHOW-740 each screen, and a room\'s and a teacher\'s week, has the one bar with its title and the search', async () => {
        const el = await render();
        await flush();
        expect([q(el, '.toolbar'), q(el, '.app').className]).toEqual([null, 'app app_wide']);
        for (const [screen, title] of SCREENS) {
            go(el, screen);
            await flush();
            const bar = q(el, '.screen-head c-kvell-heading');
            expect([screen, qq(el, 'c-kvell-heading').length, bar.bar, bar.heading, Boolean(bar.shadowRoot.querySelector('c-kvell-search')), q(el, '[data-action="back"]')]).toEqual([screen, 1, true, title, true, null]);
        }
        // No screen keeps a heading card of its own, or a slot for one.
        for (const tag of ['c-kvell-rooms', 'c-kvell-leave', 'c-kvell-to-send', 'c-kvell-school-year', 'c-kvell-setup']) {
            const name = tag.replace('c-kvell-', '').replace(/-(\w)/g, (m, c) => c.toUpperCase());
            const html = require('fs').readFileSync(require('path').join(__dirname, '..', '..', `kvell${name[0].toUpperCase()}${name.slice(1)}`, `kvell${name[0].toUpperCase()}${name.slice(1)}.html`), 'utf8');
            expect([tag, /slot name="head"|class="kv-head"/.test(html)]).toEqual([tag, false]);
        }
        // A chosen room's week: its name, and the way back to Rooms with the same room chosen.
        go(el, 'room', { roomId: 'r-pre' });
        await flush();
        const back = q(el, '.screen-head [data-action="back"]');
        expect([q(el, '.screen-head c-kvell-heading').heading, back.textContent, back.className, back.slot]).toEqual(['Pre-K', 'Rooms', 'kv-link kv-link_back kv-focus', 'back']);
        back.click();
        await flush();
        expect([q(el, 'c-kvell-rooms').roomId, q(el, '[data-action="back"]')]).toEqual(['r-pre', null]);
        go(el, 'teacher', { teacherId: 't-ana' });
        await flush();
        expect(q(el, '.screen-head c-kvell-heading').heading).toBe('Ana Example');
    });

    test('SHOW-741 SHOW-742 D222 a screen\'s dates sit between the bar\'s arrows with the Today button, its actions after them, one main; each press asks the screen', async () => {
        const el = await render();
        await flush();
        go(el, 'calendar');
        await flush();
        expect([q(el, '.screen-head .date-shown').textContent, q(el, '[data-nav="today"]'), q(el, '[data-nav="previous"]').getAttribute('aria-label')]).toEqual(['2026 to 2027', null, 'Previous year']);
        q(el, '[data-nav="next"]').click();
        await flush();
        const today = q(el, '[data-nav="today"]');
        // D222: the shared outlined button, named Today in words, never a round icon.
        expect([q(el, '.date-shown').textContent, today.textContent, today.className, today.title, today.querySelector('.kv-icon')]).toEqual(['2027 to 2028', 'Today', 'kv-button kv-button_secondary kv-focus today', 'Back to this school year', null]);
        today.click();
        await flush();
        expect([q(el, '.date-shown').textContent, q(el, '[data-nav="today"]')]).toEqual(['2026 to 2027', null]);
        go(el, 'rooms');
        await flush();
        const acts = qq(el, '.screen-head .bar-actions button');
        expect(acts.map((b) => [b.textContent, b.className, b.slot || b.parentElement.slot])).toEqual([['Add room', 'kv-link kv-focus', 'actions'], ['Add age group', 'kv-link kv-focus', 'actions']]);
        acts[0].click();
        await flush();
        expect(Boolean(q(el, 'c-kvell-rooms').shadowRoot.querySelector('form'))).toBe(true);
        // The screen hands focus back to its action in the bar (closing what it opened).
        q(el, 'c-kvell-rooms').dispatchEvent(new CustomEvent('barfocus', { detail: { key: 'add-age-group' } }));
        await flush();
        expect(el.shadowRoot.activeElement).toBe(q(el, '[data-bar="add-age-group"]'));
        // A screen with no dates or actions has none in the bar.
        go(el, 'setup');
        await flush();
        expect([q(el, '.screen-head [data-nav]'), q(el, '.bar-actions')]).toEqual([null, null]);
    });

    test('SHOW-745 D222 D223 a day opened from the Week view goes back to that week; a room\'s week opened on Coverage stays in Coverage and goes back to its day', async () => {
        const el = await render();
        await flush();
        go(el, 'day');
        await flush();
        const current = () => q(el, 'c-kvell-nav').items.filter((i) => i.current).map((i) => i.key);
        q(el, '[data-view="week"]').click();
        await flush();
        q(el, 'c-kvell-calendar').dispatchEvent(new CustomEvent('openday', { detail: { date: '2026-12-09' } }));
        await flush();
        expect([q(el, '[data-action="back"]').textContent, q(el, '[data-view="rooms"]').getAttribute('aria-selected')]).toEqual(['Week of Dec 7', 'true']);
        q(el, '[data-action="back"]').click();
        await flush();
        expect([q(el, '[data-view="week"]').getAttribute('aria-selected'), q(el, '[data-action="back"]')]).toEqual(['true', null]);
        // Another view chosen forgets the way back.
        q(el, 'c-kvell-calendar').dispatchEvent(new CustomEvent('openday', { detail: { date: '2026-12-09' } }));
        await flush();
        q(el, '[data-view="month"]').click();
        await flush();
        expect(q(el, '[data-action="back"]')).toBeNull();
        q(el, '[data-view="rooms"]').click();
        await flush();
        q(el, '[data-nav="next"]').click();
        await flush();
        // A room's heading on Coverage's day: its week, the menu still on Coverage, the way back to that day.
        q(el, 'c-kvell-daily-view').dispatchEvent(new CustomEvent('openroom', { detail: { roomId: 'r-pre' } }));
        await flush();
        const back = q(el, '[data-action="back"]');
        expect([el.screen ?? q(el, 'c-kvell-room-week') !== null, back.textContent, current()]).toEqual([true, 'Coverage, Thu, Dec 10', ['day']]);
        expect(q(el, 'c-kvell-room-week').shadowRoot.textContent).not.toMatch(/Change the/);
        back.click();
        await flush();
        expect([q(el, 'c-kvell-room-week'), q(el, '[data-view="rooms"]').getAttribute('aria-selected'), q(el, '.screen-head c-kvell-heading').day || q(el, '.date-text, [data-action="choose-date"]').textContent, current()])
            .toEqual([null, 'true', expect.stringContaining('Dec 10'), ['day']]);
        // SHOW-745: the room the week was opened from has focus (its heading on the board).
        await flush();
        const board = q(el, 'c-kvell-daily-view').shadowRoot;
        expect([board.activeElement?.dataset.roomId, el.shadowRoot.activeElement]).toEqual(['r-pre', q(el, 'c-kvell-daily-view')]);
    });

    test.each([
        ['a teacher\'s week', 'teacher', { teacherId: 't-ana' }],
        ['a room\'s week', 'room', { roomId: 'r-pre' }],
        ['the Calendar', 'calendar', {}],
        ['Time off\'s Absences', 'leave', {}]
    ])('SHOW-741 on %s, Today goes as it is pressed and focus goes to the dates shown, never the page', async (name, screen, extra) => {
        const leave = screen === 'leave';
        // Time off's Absences show the dates held: January's, away from today's, until today's arrive.
        const el = await render(leave ? busy({ range: { from: '2027-01-01', to: '2027-01-31' } }) : busy());
        await flush();
        go(el, screen, extra);
        await flush();
        await flush();
        if (leave) {
            q(el, 'c-kvell-leave').shadowRoot.querySelector('[role="tab"][data-section="absences"]').click();
            await flush();
            await flush();
        } else {
            q(el, '[data-nav="next"]').click();
            await flush();
            await flush();
        }
        const today = q(el, '[data-nav="today"]');
        today.focus();
        today.click();
        await flush();
        if (leave) el.data = busy({ range: { from: '2026-12-01', to: '2026-12-31' } });
        await flush();
        await flush();
        expect([q(el, '[data-nav="today"]'), el.shadowRoot.activeElement]).toEqual([null, q(el, '.screen-head .date-shown')]);
    });

    test('SHOW-742 a bar action\'s hint is said after its name (To send\'s "Email N messages", what can\'t go by email), as its line was', async () => {
        const el = await render();
        await flush();
        go(el, 'tosend');
        await flush();
        await flush();
        q(el, 'c-kvell-to-send').dispatchEvent(new CustomEvent('bar', { detail: { actions: [{ key: 'send-all', label: 'Email 2 messages', main: true, hint: '2 to copy yourself.' }, { key: 'write', label: 'Write a message' }] } }));
        await flush();
        const button = q(el, '[data-bar="send-all"]');
        const said = q(el, `[id="${button.getAttribute('aria-describedby')}"]`);
        expect([said.className, said.textContent, q(el, '[data-bar="write"]').getAttribute('aria-describedby')]).toEqual(['sr', '2 to copy yourself.', null]);
    });

    test('SHOW-742 focus asked for an action the bar never shows is forgotten: it doesn\'t take focus later', async () => {
        const el = await render();
        await flush();
        go(el, 'rooms');
        await flush();
        await flush();
        const rooms = q(el, 'c-kvell-rooms');
        rooms.dispatchEvent(new CustomEvent('barfocus', { detail: { key: 'later' } }));
        rooms.dispatchEvent(new CustomEvent('bar', { detail: { actions: [{ key: 'add-room', label: 'Add room', main: true }] } }));
        await flush();
        rooms.dispatchEvent(new CustomEvent('bar', { detail: { actions: [{ key: 'later', label: 'Later' }] } }));
        await flush();
        expect(el.shadowRoot.activeElement).not.toBe(q(el, '[data-bar="later"]'));
    });

    test('SHOW-744 TEACH-663 900px and narrower the title row, then one row with the way back, a teacher\'s role, the dates and the actions, wrapping; nothing sideways', async () => {
        mockWide(false);
        const el = await render();
        await flush();
        go(el, 'rooms');
        await flush();
        const row = q(el, '.toolbar .kv-board-actions');
        expect([q(el, '.screen-head'), Boolean(q(el, '.toolbar')), [...row.querySelectorAll('[data-bar]')].map((b) => b.textContent)]).toEqual([null, true, ['Add room', 'Add age group']]);
        go(el, 'room', { roomId: 'r-pre' });
        await flush();
        expect([q(el, '.view-bar [data-action="back"]').textContent, q(el, '.view-bar .date-shown').textContent, q(el, '.view-bar [data-bar]')]).toEqual(['Rooms', 'Dec 7 to 11, 2026', null]);
        // A teacher's week: the way back, their role, the week and their actions (TEACH-663).
        go(el, 'teacher', { teacherId: 't-ana' });
        await flush();
        await flush();
        expect([q(el, '.view-bar [data-action="back"]').textContent, q(el, '.view-bar [data-bar-kind]').textContent, q(el, '.view-bar .date-shown').textContent,
            [...q(el, '.view-bar').querySelectorAll('[data-bar]')].map((b) => b.textContent)]).toEqual(['Teachers', 'Lead', 'Dec 7 to 11, 2026', ['Record absence', 'Assign cover']]);
        // Setup has nothing for it: no row but its sections' tabs (SHOW-760).
        go(el, 'setup');
        await flush();
        expect([...qq(el, '.view-bar')].map((r) => r.parentElement.className)).toEqual(['setup-page']);
        const css = require('fs').readFileSync(require('path').join(__dirname, '..', 'kvellApp.css'), 'utf8');
        expect(css).toMatch(/\.view-bar \{[^}]*flex-wrap: wrap;/);
    });

    test('while loading the bar stays, with the screen\'s title', async () => {
        const el = await render(null);
        go(el, 'rooms');
        await flush();
        expect([q(el, '.loading').textContent, q(el, '.screen-head c-kvell-heading').heading, q(el, '.toolbar')]).toEqual(['Loading…', 'Rooms', null]);
        el.data = busy();
        await flush();
        expect(q(el, '.loading')).toBeNull();
    });

    test('SHOW-67 Ctrl+K goes to the heading card\'s search; focus on a new screen starts on its title there', async () => {
        const el = await render();
        await flush();
        go(el, 'rooms');
        await flush();
        const head = q(el, 'c-kvell-heading');
        expect(head.shadowRoot.activeElement).toBe(head.shadowRoot.querySelector('h1'));
        const input = jest.fn();
        head.shadowRoot.querySelector('c-kvell-search').focusInput = input;
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true, cancelable: true }));
        expect(input).toHaveBeenCalled();
    });

    test('900px and narrower the title row comes back over the screen, the heading card goes', async () => {
        const el = await render();
        await flush();
        narrow.listeners.forEach((fn) => fn({ matches: true }));
        await flush();
        expect([Boolean(q(el, '.toolbar')), q(el, 'c-kvell-heading'), q(el, '.title').textContent]).toEqual([true, null, 'This week']);
        el.remove();
        expect(narrow.removeEventListener).toHaveBeenCalled();
    });

    test('SHOW-630 SHOW-740 This week is under the top bar, holding no glance: its own pictures and counts say the day', async () => {
        const el = await render();
        await flush();
        const head = q(el, '.screen-head c-kvell-heading');
        expect([head.bar, head.heading, head.shadowRoot.querySelector('ul'), q(el, 'c-kvell-home').shadowRoot.querySelector('slot')]).toEqual([true, 'This week', null, null]);
        expect(q(el, 'c-kvell-home').shadowRoot.querySelectorAll('[data-count]')).toHaveLength(4);
    });

    test('SHOW-641 SHOW-646 D214 This week moves by the top bar\'s arrows; Today goes back to the start day\'s week, the start day chosen, focus on the dates', async () => {
        const el = await render();
        await flush();
        await flush();
        const home = q(el, 'c-kvell-home').shadowRoot;
        const chosen = () => home.querySelector('button.day[aria-current="true"]')?.dataset.date ?? null;
        const shown = () => q(el, '.screen-head .date-shown').textContent;
        expect([shown(), q(el, '[data-nav="today"]'), q(el, '[data-nav="previous"]').getAttribute('aria-label'), q(el, '.screen-head .date-nav').getAttribute('aria-label'), chosen()])
            .toEqual(['Dec 7 to 13, 2026', null, 'Previous week', 'Choose a week', '2026-12-07']);
        q(el, '[data-nav="next"]').click();
        await flush();
        await flush();
        const today = q(el, '[data-nav="today"]');
        expect([shown(), today.textContent, today.className, today.getAttribute('aria-label')]).toEqual(['Dec 14 to 20, 2026', 'Today', 'kv-button kv-button_secondary kv-focus today', "Back to today's week"]);
        // Another day of this week chosen, then away again: Today brings back the start day, not the day chosen.
        q(el, '[data-nav="previous"]').click();
        await flush();
        await flush();
        home.querySelector('button.day[data-date="2026-12-09"]').click();
        await flush();
        q(el, '[data-nav="previous"]').click();
        await flush();
        await flush();
        expect(shown()).toBe('Nov 30 to Dec 6, 2026');
        q(el, '[data-nav="today"]').click();
        await flush();
        await flush();
        expect([shown(), q(el, '[data-nav="today"]'), chosen(), el.shadowRoot.activeElement]).toEqual(['Dec 7 to 13, 2026', null, '2026-12-07', q(el, '.screen-head .date-shown')]);
    });

    test('SHOW-645 the start page is named This week in the list of screens and its heading, the word written once', async () => {
        const el = await render();
        await flush();
        const { START_PAGE, SCREENS } = require('../screens');
        const item = q(el, 'c-kvell-nav').shadowRoot.querySelector('button[data-screen="home"]');
        expect([START_PAGE, SCREENS.find((x) => x.key === 'home').label, q(el, 'c-kvell-heading').heading, item.textContent.trim()]).toEqual(['This week', 'This week', 'This week', 'This week']);
        // Written once: no other screen file says the old or new name as a label.
        const { readSource } = require('../../../../../scripts/lib/sourceFiles');
        const code = readSource(require('path').join(__dirname, '..', 'kvellApp.ts'));
        expect(code).not.toMatch(/'This week'/);
    });

    test('SHOW-136 the heading card\'s location choice is the frame\'s', async () => {
        const el = await render();
        el.locations = [{ id: 'l1', name: 'North' }, { id: 'l2', name: 'South' }];
        el.location = 'l1';
        await flush();
        const head = q(el, 'c-kvell-heading');
        expect([head.locations.length, head.location]).toEqual([2, 'l1']);
        const asked = jest.fn();
        el.addEventListener('switchlocation', asked);
        head.dispatchEvent(new CustomEvent('location', { detail: { id: 'l2' } }));
        await flush();
        expect(asked.mock.calls[0][0].detail).toEqual({ id: 'l2' });
    });
});

describe('LEAVE-15 D221 on Time off the search pulls up the person on that page', () => {
    test('a teacher chosen from its matches keeps Time off and narrows its lists to them; a room chosen still opens its week', async () => {
        const el = await render();
        await flush();
        go(el, 'leave');
        await flush();
        await flush();
        q(el, '.screen-head c-kvell-heading').dispatchEvent(new CustomEvent('choose', { detail: { kind: 'teacher', id: 't-ana' } }));
        await flush();
        const leave = q(el, 'c-kvell-leave');
        expect([Boolean(leave), q(el, 'c-kvell-teacher-week'), leave?.shadowRoot.querySelector('[data-said="person"]')?.textContent]).toEqual([true, null, 'Showing only Ana Example.']);
        q(el, '.screen-head c-kvell-heading').dispatchEvent(new CustomEvent('choose', { detail: { kind: 'room', id: 'r-pre' } }));
        await flush();
        expect([q(el, 'c-kvell-leave'), Boolean(q(el, 'c-kvell-room-week'))]).toEqual([null, true]);
    });
});

describe('SHOW-154 D193 Coverage: one white bar across the top, no right column, the board the full width', () => {
    test('SHOW-292 the bar holds the title and the views, the date between its arrows and the search; Print day and History sit at the foot of the list of screens (D194)', async () => {
        const el = await render();
        await flush();
        go(el, 'day');
        await flush();
        const bar = q(el, '.screen-head c-kvell-heading');
        expect([bar.bar, bar.heading, Boolean(q(el, '.screen-head .kv-view-picker [role="tablist"]')), Boolean(q(el, '.screen-head [data-nav="next"]')), Boolean(q(el, '.screen-head [data-action="choose-date"]')), q(el, '.view-bar')])
            .toEqual([true, 'Coverage', true, true, true, null]);
        const tools = [...q(el, 'c-kvell-nav').shadowRoot.querySelectorAll('.tool')].map((b) => b.dataset.tool);
        expect([tools, q(el, '[data-action="print-day"]'), q(el, '[data-panel="day-glance"]'), q(el, '.coverage-side'), q(el, '[data-glance]')]).toEqual([['history', 'print'], null, null, null, null]);
        // Another day: still nothing beside the bar.
        q(el, '[data-nav="next"]').click();
        await flush();
        expect(q(el, '[data-panel="day-glance"]')).toBeNull();
        // History at the foot opens Setup's History; Print day is offered only on Coverage.
        q(el, 'c-kvell-nav').shadowRoot.querySelector('[data-tool="history"]').click();
        await flush();
        expect([q(el, 'c-kvell-setup').startSection, [...q(el, 'c-kvell-nav').shadowRoot.querySelectorAll('.tool')].map((b) => b.dataset.tool)]).toEqual(['history', ['history']]);
        // History keeps the list of screens' guard: an import still saving says so first (SHOW-35).
        q(el, 'c-kvell-setup').isStillSaving = () => true;
        q(el, 'c-kvell-nav').shadowRoot.querySelector('[data-tool="history"]').click();
        await flush();
        expect(q(el, 'c-kvell-heading').note).toBe('The import is still saving. Choosing History again will stop it partway.');
        const css = require('fs').readFileSync(require('path').join(__dirname, '..', 'kvellApp.css'), 'utf8');
        // Wider than 720px the list of screens is the full-height rail (SHOW-600), so they are always at its foot.
        expect([/coverage-page_wide/.test(css), /\n\.side \{[^}]*height: calc\(100vh - var\(--kv-host-top, 0px\)\);/.test(css)]).toEqual([false, true]);
    });
});

describe('SHOW-65 ROOMS-15 TEACH-3 D155 the screen\'s one search narrows Rooms and Teachers, and starts empty on every screen shown', () => {
    test('what the heading card\'s search holds is handed to Rooms; another screen shown empties it', async () => {
        const el = await render();
        await flush();
        go(el, 'rooms');
        await flush();
        q(el, 'c-kvell-heading').dispatchEvent(new CustomEvent('query', { detail: { text: 'pre' } }));
        await flush();
        const rooms = q(el, 'c-kvell-rooms');
        expect([rooms.query, [...rooms.shadowRoot.querySelectorAll('[data-list="rooms"] button.kv-row')].map((r) => r.dataset.id)]).toEqual(['pre', ['r-pre']]);
        go(el, 'teachers');
        await flush();
        expect(q(el, 'c-kvell-teachers').query).toBe('');
        q(el, 'c-kvell-heading').dispatchEvent(new CustomEvent('query', { detail: { text: 'ben' } }));
        await flush();
        expect([...q(el, 'c-kvell-teachers').shadowRoot.querySelectorAll('.kv-row > span:first-child')].map((b) => b.textContent)).toEqual(['Ben Sample']);
        go(el, 'rooms');
        await flush();
        expect([q(el, 'c-kvell-rooms').query, q(el, 'c-kvell-rooms').shadowRoot.querySelectorAll('[data-list="rooms"] button.kv-row').length]).toEqual(['', 2]);
    });
});

/**
 * Everything Tab or Shift+Tab could reach: each element that takes focus from the keyboard, inside shadow roots
 * too, under nothing inert.
 */
function tabbable(root, inert = false, out = []) {
    for (const node of root.children) {
        const off = inert || node.inert === true;
        const takes = node.matches('button:not([disabled]), input:not([disabled]), select, textarea, a[href], [tabindex]:not([tabindex="-1"])');
        if (takes && !off) out.push(node);
        if (node.shadowRoot) tabbable(node.shadowRoot, off, out);
        tabbable(node, off, out);
    }
    return out;
}

/** A focusable element, said as words (a DOM node in a failed expectation can't be reported). */
const said = (n) => `${n.tagName.toLowerCase()}.${n.className} ${n.getAttribute('aria-label') ?? n.textContent.trim()}`;

/** Whether a node is inside another, across shadow roots. */
function within(node, box) {
    for (let at = node; at; at = at.parentNode || at.host) if (at === box) return true;
    return false;
}

describe('SHOW-633 a person\'s pop-up on This week is modal over the whole frame, as the room\'s pop-up is (D187)', () => {
    test('while it is open Tab and Shift+Tab stay inside it: the list of screens, the top bar and the rest of This week are out of reach; closed, all of them are back', async () => {
        // Ben is out the whole day: his pop-up holds the stand-in too, with its own buttons.
        const el = await render(busy({ absences: [{ id: 'a1', teacherId: 't-ben', date: MONDAY, start: null, end: null }] }));
        await flush();
        const home = q(el, 'c-kvell-home');
        const before = tabbable(el.shadowRoot).map(said);
        expect(tabbable(el.shadowRoot).some((n) => within(n, q(el, '.side')))).toBe(true);
        // D256: their name in Time off's pop-up opens it.
        home.shadowRoot.querySelector('[data-count="timeOff"]').click();
        await flush();
        home.shadowRoot.querySelector('.out-name').click();
        await flush();
        const pop = home.shadowRoot.querySelector('[data-panel="person"]');
        const reach = tabbable(el.shadowRoot);
        expect(reach.length).toBeGreaterThan(2);
        expect(reach.filter((n) => !within(n, pop)).map(said)).toEqual([]);
        expect([q(el, '.side').inert, q(el, '.screen-head').inert, Boolean(home.inert), home.shadowRoot.querySelector('.week-actions').inert]).toEqual([true, true, false, true]);
        pop.querySelector('[data-action="close"]').click();
        await flush();
        expect(tabbable(el.shadowRoot).map(said)).toEqual(before);
        expect([q(el, '.side').inert, q(el, '.screen-head').inert, home.shadowRoot.querySelector('.week-actions').inert]).toEqual([false, false, false]);
        // Their week, from the pop-up: the frame around it is back in reach.
        // D256: their name in Time off's pop-up opens it.
        home.shadowRoot.querySelector('[data-count="timeOff"]').click();
        await flush();
        home.shadowRoot.querySelector('.out-name').click();
        await flush();
        q(el, 'c-kvell-home').shadowRoot.querySelector('[data-action="teacher"]').click();
        await flush();
        expect([q(el, 'c-kvell-home') === null, q(el, '.side').inert, q(el, '.main').inert]).toEqual([true, false, false]);
    });

    test('a reload that takes the person off Today\'s out list closes the pop-up, focus going back to the Time off count', async () => {
        const el = await render();
        await flush();
        const home = q(el, 'c-kvell-home');
        // D256: their name in Time off's pop-up opens it.
        home.shadowRoot.querySelector('[data-count="timeOff"]').click();
        await flush();
        home.shadowRoot.querySelector('.out-name').click();
        await flush();
        el.data = busy({ absences: [] });
        await flush();
        await flush();
        expect([home.shadowRoot.querySelector('[data-panel="person"]') === null, q(el, '.side').inert]).toEqual([true, false]);
        expect(home.shadowRoot.activeElement?.dataset.count).toBe('timeOff');
    });
});

describe('SHOW-760 D226 Setup\'s sections are the house view tabs in its top bar, as Coverage\'s Day, Week and Month are', () => {
    const tabs = (el) => qq(el, '[role="tab"][data-section]');
    const opened = async (wide = true) => {
        mockWide(wide);
        const el = await render();
        go(el, 'setup');
        await flush();
        return el;
    };

    test('SHOW-760 D261 wide, the tabs sit in the top bar on the title\'s row: short names, full names read, the chosen one selected and the only one reached by Tab', async () => {
        const el = await opened();
        const list = q(el, '.screen-head c-kvell-heading > [slot="start"].kv-tabs[role="tablist"]');
        expect([Boolean(list), list.getAttribute('aria-label'), q(el, '.setup-page > .view-bar')]).toEqual([true, 'Setup sections', null]);
        // D261: one row, the title and its tabs never wrapping under it (kvellHeading's singleRow); where they don't fit
        // beside the search they move under the bar (below). D262 to D267: seven tabs, by these names.
        expect(q(el, '.screen-head c-kvell-heading').singleRow).toBe(true);
        expect(tabs(el).map((t) => t.textContent)).toEqual(['Your Center', 'Words', 'Time Off', 'Messages', 'Import', 'New Year', 'History']);
        expect(tabs(el).map((t) => [t.className, t.getAttribute('aria-label'), t.getAttribute('aria-selected'), t.tabIndex]).slice(0, 3)).toEqual([
            ['kv-tab kv-focus', 'Your Center', 'true', 0],
            ['kv-tab kv-focus', 'Words', 'false', -1],
            ['kv-tab kv-focus', 'Absence reasons', 'false', -1]
        ]);
        // The section shown is the tab panel the tabs control.
        expect(q(el, '#setup-view, [id^="setup-view"]').getAttribute('role')).toBe('tabpanel');
        // Another screen's bar keeps its own layout.
        go(el, 'rooms');
        await flush();
        expect(q(el, '.screen-head c-kvell-heading').singleRow).toBe(false);
    });

    test('a press opens the section; the arrow keys, Home and End move between them and open each, as Coverage\'s views do', async () => {
        const el = await opened();
        const setup = () => q(el, 'c-kvell-setup').shadowRoot;
        const selected = () => tabs(el).find((t) => t.getAttribute('aria-selected') === 'true').dataset.section;
        tabs(el)[2].click();
        await flush();
        expect([selected(), setup().querySelector('.form h2').textContent]).toEqual(['reasons', 'Absence reasons']);
        const key = async (k) => {
            q(el, '[role="tab"][aria-selected="true"]').dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, composed: true }));
            await flush();
        };
        await key('ArrowRight');
        expect([selected(), el.shadowRoot.activeElement?.dataset.section]).toEqual(['channels', 'channels']);
        await key('ArrowLeft');
        await key('ArrowLeft');
        expect(selected()).toBe('words');
        await key('End');
        expect([selected(), Boolean(setup().querySelector('c-kvell-history'))]).toEqual(['history', true]);
        await key('ArrowRight');
        expect(selected()).toBe('center');
        await key('Home');
        expect(selected()).toBe('center');
    });

    test('SETUP-7 a section holding a change not saved yet says so on its tab, in the house tag, and in its name', async () => {
        const el = await opened();
        const name = q(el, 'c-kvell-setup').shadowRoot.querySelector('[data-field="name"]');
        name.value = ' ';
        name.dispatchEvent(new CustomEvent('input'));
        name.dispatchEvent(new CustomEvent('change'));
        await flush();
        await flush(); // Setup tells the frame, which draws its tabs again
        const center = tabs(el)[0];
        expect([center.querySelector('.kv-tag')?.textContent, center.getAttribute('aria-label'), tabs(el)[1].querySelector('.kv-tag')]).toEqual(['Not saved yet', 'Your Center, Not saved yet', null]);
    });

    test('where the bar has no room they move under it; a wider window, once it has settled and no tab has focus, tries the bar again', async () => {
        jest.useFakeTimers();
        // The fake clock holds every timer, so only promises are waited for here.
        const flush = async () => { for (let n = 0; n < 5; n++) await Promise.resolve(); };
        let tight = true;
        const scroll = jest.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockImplementation(function () { return this.tagName === 'C-KVELL-HEADING' && tight ? 900 : 0; });
        const client = jest.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function () { return this.tagName === 'C-KVELL-HEADING' ? 800 : 0; });
        try {
            mockWide(true);
            const el = await render();
            go(el, 'setup');
            await flush();
            await flush();
            const where = () => [Boolean(q(el, '[slot="start"].kv-tabs')), Boolean(q(el, '.setup-page > .view-bar .kv-tabs'))];
            expect(where()).toEqual([false, true]);
            tight = false;
            const resize = async (width) => {
                window.innerWidth = width;
                window.dispatchEvent(new Event('resize'));
                window.dispatchEvent(new Event('resize'));
                await flush();
                expect(where()).toEqual([false, true]); // never on each step of a drag
                jest.advanceTimersByTime(200);
                await flush();
            };
            // A tab with focus keeps them where they are.
            q(el, '.view-bar [role="tab"][aria-selected="true"]').focus();
            await resize(window.innerWidth + 100);
            expect(where()).toEqual([false, true]);
            el.shadowRoot.activeElement.blur();
            // The same width: nothing tried again.
            await resize(window.innerWidth);
            expect(where()).toEqual([false, true]);
            await resize(window.innerWidth + 100);
            expect(where()).toEqual([true, false]);
        } finally {
            scroll.mockRestore();
            client.mockRestore();
            jest.useRealTimers();
        }
    });

    test('a tab with focus as the window narrows keeps it: the same tab, now under the bar', async () => {
        jest.useFakeTimers();
        // The fake clock holds every timer, so only promises are waited for here.
        const flush = async () => { for (let n = 0; n < 5; n++) await Promise.resolve(); };
        let tight = false;
        const scroll = jest.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockImplementation(function () { return this.tagName === 'C-KVELL-HEADING' && tight ? 900 : 0; });
        const client = jest.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function () { return this.tagName === 'C-KVELL-HEADING' ? 800 : 0; });
        try {
            mockWide(true);
            const el = await render();
            go(el, 'setup');
            await flush();
            q(el, '[slot="start"] [role="tab"][data-section="words"]').focus();
            tight = true;
            window.innerWidth -= 100;
            window.dispatchEvent(new Event('resize'));
            jest.advanceTimersByTime(200);
            await flush();
            const tab = el.shadowRoot.activeElement;
            expect([Boolean(q(el, '[slot="start"].kv-tabs')), tab?.dataset.section, Boolean(tab?.closest('.view-bar'))]).toEqual([false, 'words', true]);
        } finally {
            scroll.mockRestore();
            client.mockRestore();
            jest.useRealTimers();
        }
    });

    test('under the bar every tab stays in view on a computer, wrapping onto a second line; only a phone scrolls them sideways, the next one cut at the edge', () => {
        const css = require('fs').readFileSync(require('path').join(__dirname, '..', 'kvellApp.css'), 'utf8');
        const phone = css.indexOf('@media (max-width: 599.98px)');
        const base = css.slice(0, phone);
        expect(base).toMatch(/\.setup-page > \.view-bar \.kv-tabs \{[^}]*flex-wrap: wrap;/);
        expect(base).not.toMatch(/\.setup-page > \.view-bar \.kv-tabs \{[^}]*overflow-x/);
        expect(base).toMatch(/\.setup-page > \.view-bar \.kv-tab \{[^}]*flex: none;/);
        expect(css.slice(phone + 1)).toMatch(/^[^@]*\.setup-page > \.view-bar \.kv-tabs \{\s*flex-wrap: nowrap;\s*overflow-x: auto;/);
    });

    test('at 900px and narrower the tabs sit on the line under the bar, as Coverage\'s views do there', async () => {
        const el = await opened(false);
        expect([Boolean(q(el, '.setup-page > .view-bar > .kv-tabs[role="tablist"]')), q(el, '[slot="start"].kv-tabs')]).toEqual([true, null]);
        expect(tabs(el)).toHaveLength(7);
    });
});

describe('SHOW-740 SHOW-744 ROOMS-717 ROOMS-718 D260 Rooms\' Day and Age group sit in the top bar', () => {
    const board = (el) => q(el, 'c-kvell-rooms').shadowRoot.querySelector('c-kvell-usual-rooms');
    const choose = async (select, value) => {
        select.value = value;
        select.dispatchEvent(new Event('change'));
        await flush();
    };

    test('SHOW-740 wide, after the title: two house pick lists, each label in view beside its list and tied to it, showing its choice; a choice reaches the board', async () => {
        const el = await render();
        await flush();
        go(el, 'rooms');
        await flush();
        const picks = q(el, '.screen-head .bar-picks');
        expect(picks.slot).toBe('start');
        const fields = [...picks.querySelectorAll('.bar-pick')];
        expect(fields.map((f) => [f.className, f.querySelector('label').textContent, f.querySelector('select').className])).toEqual([
            ['kv-field bar-pick', 'Day', 'kv-select'], ['kv-field bar-pick', 'Age group', 'kv-select']
        ]);
        // Each label tied to its list (label for), so a screen reader names the list by it.
        expect(fields.every((f) => f.querySelector('label').htmlFor === f.querySelector('select').id && f.querySelector('select').id)).toBe(true);
        const [day, group] = fields.map((f) => f.querySelector('select'));
        expect([day.value, day.options[day.selectedIndex].textContent, group.options[group.selectedIndex].textContent]).toEqual(['', 'Every day', 'All ages']);
        expect([...day.options].map((o) => o.textContent)).toEqual(['Every day', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday']);
        // D260: the board has no title line of its own.
        expect(board(el).shadowRoot.querySelector('.board-title')).toBeNull();
        await choose(day, '3');
        await choose(group, 'pre');
        expect([board(el).day, board(el).ageGroup]).toEqual([3, 'pre']);
        expect([q(el, 'select[data-pick="day"]').value, q(el, 'select[data-pick="ageGroup"]').value]).toEqual(['3', 'pre']);
        // Another screen has no pick lists; coming back, they start on Every day and All.
        go(el, 'teachers');
        await flush();
        expect(q(el, '.bar-picks')).toBeNull();
        go(el, 'rooms');
        await flush();
        expect([q(el, 'select[data-pick="day"]').value, q(el, 'select[data-pick="ageGroup"]').value]).toEqual(['', '']);
    });

    test('SHOW-744 at 900px and narrower the lists sit in the row under the title row, with Rooms\' actions, wrapping as it does', async () => {
        mockWide(false);
        const el = await render();
        await flush();
        go(el, 'rooms');
        await flush();
        expect(q(el, '.screen-head')).toBeNull();
        expect(qq(el, '.view-bar .bar-pick label').map((l) => l.textContent)).toEqual(['Day', 'Age group']);
        expect(qq(el, '.toolbar .bar-actions button').map((b) => b.textContent)).toEqual(['Add room', 'Add age group']);
        await choose(q(el, '.view-bar select[data-pick="day"]'), '1');
        expect(board(el).day).toBe(1);
    });

    test('SHOW-744 D258 the lists\' own rules: label beside its list; on a phone side by side, each label over its list, wrapping only when they can\'t fit; nothing drawn for them', () => {
        // Jest draws no layout: the rules themselves. The screen check's pictures show them drawn.
        const css = require('fs').readFileSync(require('path').join(__dirname, '..', 'kvellApp.css'), 'utf8');
        const phoneAt = css.indexOf('@media (max-width: 599.98px) {');
        const wide = css.slice(0, phoneAt);
        expect(wide).toMatch(/\n\.bar-picks \{[^}]*display: flex;[^}]*flex-wrap: wrap;/);
        expect(wide).toMatch(/\n\.bar-pick \{[^}]*grid-auto-flow: column;/);
        const phone = css.slice(phoneAt);
        expect(phone).toMatch(/\.bar-picks \{[^}]*flex: 1 1 100%;/);
        expect(phone).toMatch(/\.bar-pick \{[^}]*flex: 1 1 auto;[^}]*grid-auto-flow: row;/);
        const own = [...css.matchAll(/\.bar-pick[^{]*\{[^}]*\}/g)].map((m) => m[0]).join('\n');
        expect(own).not.toMatch(/background|border|color:|appearance|::after/);
    });
});

describe('SHOW-134 SHOW-291 wider than 900px, a refusal in the heading\'s saved line', () => {
    test('SHOW-134 SHOW-291 the refusal goes to the heading apart from its note, so only it takes the warning\'s look; Undo stays for what saved', async () => {
        const el = await render();
        await flush();
        const heading = () => q(el, 'c-kvell-heading');
        el.undoable = { label: 'Changed Ana Example', entryId: 'h-1' };
        await flush();
        expect([heading().note, heading().refusal, heading().undoShown]).toEqual(['Changed Ana Example. Saved.', '', true]);
        el.notice = { text: 'Not saved: No.', refused: true };
        await flush();
        expect([heading().note, heading().refusal, heading().undoShown]).toEqual(['', 'Not saved: No.', true]);
        el.undoable = { label: 'Changed Ana Example', entryId: 'h-2' };
        await flush();
        expect([heading().note, heading().refusal]).toEqual(['Changed Ana Example. Saved.', '']);
    });
});
