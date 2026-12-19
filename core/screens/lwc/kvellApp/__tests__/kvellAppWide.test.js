import { createElement } from 'lwc';
import KvellApp from 'c/kvellApp';
import { smallCenter, MONDAY } from 'kvell-test/testCenters';
import { flush, clearPage } from 'kvell-test/testSupport';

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

describe('SHOW-149 SHOW-143 wider than 900px every screen opens like Today: no title row, the heading card at the top of the right column', () => {
    test('each screen, and a room\'s and a teacher\'s week, has one heading card with its title; the day only where it has one', async () => {
        const el = await render();
        await flush();
        expect([q(el, '.toolbar'), q(el, '.app').className]).toEqual([null, 'app app_wide']);
        const screens = [
            ['home', 'c-kvell-home', 'This week', 'Mon, Dec 7, 2026'],
            ['day', '.coverage-head', 'Coverage', 'Mon, Dec 7, 2026'],
            ['calendar', 'c-kvell-school-year', 'Calendar', ''],
            ['rooms', 'c-kvell-rooms', 'Rooms', ''],
            ['teachers', 'c-kvell-teachers', 'Teachers', ''],
            ['leave', 'c-kvell-leave', 'Time off', ''],
            ['tosend', 'c-kvell-to-send', 'To send', ''],
            // D226: Setup's top bar, its sections the tabs in it (SHOW-760).
            ['setup', '.setup-page > .screen-head', 'Setup', '']
        ];
        for (const [screen, holder, title, day] of screens) {
            go(el, screen);
            await flush();
            const heads = qq(el, 'c-kvell-heading');
            expect([screen, heads.length, Boolean(q(el, `${holder} c-kvell-heading`)), heads[0].heading, heads[0].day]).toEqual([screen, 1, true, title, day]);
        }
        go(el, 'room', { roomId: 'r-pre' });
        await flush();
        expect([q(el, '.page_wide > .page-head c-kvell-heading').heading, Boolean(q(el, '.page_wide c-kvell-room-week.page-main'))]).toEqual(['Pre-K', true]);
        go(el, 'teacher', { teacherId: 't-ana' });
        await flush();
        expect(q(el, '.page-head c-kvell-heading').heading).toBe('Ana Example');
    });

    test('the heading card comes first in the page, before the middle, so its title, search, Undo and day links come first when tabbing and reading headings; on Today it is not inside Actions', async () => {
        const el = await render();
        await flush();
        const home = q(el, 'c-kvell-home');
        const homeHead = home.shadowRoot.querySelector('.home > .head');
        expect([home.shadowRoot.querySelector('.home').firstElementChild, Boolean(homeHead.querySelector('slot[name="head"]')), home.shadowRoot.querySelector('aside[aria-label="Actions"] slot')]).toEqual([homeHead, true, null]);
        for (const [screen, tag] of [['rooms', 'c-kvell-rooms'], ['teachers', 'c-kvell-teachers'], ['leave', 'c-kvell-leave'], ['tosend', 'c-kvell-to-send'], ['calendar', 'c-kvell-school-year']]) {
            go(el, screen);
            await flush();
            const root = q(el, tag).shadowRoot;
            const head = root.querySelector('.kv-head');
            const first = head.parentElement.firstElementChild;
            expect([screen, first === head, Boolean(head.querySelector('slot[name="head"]')), root.querySelectorAll('slot[name="head"]').length]).toEqual([screen, true, true, 1]);
        }
        go(el, 'day');
        await flush();
        expect(q(el, '.coverage-page').firstElementChild.className).toBe('coverage-head');
        go(el, 'setup');
        await flush();
        expect(q(el, '.setup-page').firstElementChild.className).toBe('screen-head');
        go(el, 'room', { roomId: 'r-pre' });
        await flush();
        expect(q(el, '.page_wide').firstElementChild.className).toBe('page-head');
    });

    test('SHOW-185 the heading card keeps the room the column under it keeps for its scrollbar, measured by the frame and again on resize or zoom, so their right edges line up', async () => {
        const saved = global.ResizeObserver;
        global.ResizeObserver = class {
            constructor(fn) { this.fn = fn; }
            observe() { this.fn(); }
            disconnect() {}
        };
        // A browser whose scrollbars take room (Windows, Linux): 10px of it.
        let outer = 24;
        const sizes = jest.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function () { return this.className === 'scrollbar-probe' ? outer : 0; });
        const inner = jest.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function () { return this.className === 'scrollbar-probe' ? 14 : 0; });
        try {
            const el = await render();
            await flush();
            expect([q(el, '.scrollbar-probe').getAttribute('aria-hidden'), q(el, '.main').style.getPropertyValue('--kv-scrollbar')]).toEqual(['true', '10px']);
            // Zoomed out, the scrollbar takes less of the page's room: measured again as the window's size changes.
            outer = 20;
            window.dispatchEvent(new Event('resize'));
            expect(q(el, '.main').style.getPropertyValue('--kv-scrollbar')).toBe('6px');
            // Gone from the page, it listens no more.
            outer = 30;
            el.remove();
            window.dispatchEvent(new Event('resize'));
            expect(q(el, '.main').style.getPropertyValue('--kv-scrollbar')).toBe('6px');
        } finally {
            global.ResizeObserver = saved;
            sizes.mockRestore();
            inner.mockRestore();
        }
        const fs = require('fs');
        const read = (name) => fs.readFileSync(require('path').join(__dirname, '..', '..', name, `${name}.css`), 'utf8');
        expect(read('kvellStyles')).toMatch(/\.kv-split > \.kv-head \{[^}]*padding-right: var\(--kv-scrollbar, 0px\);/);
        // The probe scrolls as the column does (SHOW-167: thin, its room kept), unseen.
        expect(read('kvellApp')).toMatch(/\.scrollbar-probe \{[^}]*position: absolute;[^}]*visibility: hidden;[^}]*overflow-y: auto;\s*scrollbar-width: thin;\s*scrollbar-gutter: stable;/);
    });

    test('SHOW-133 SHOW-149 the right column stays in view as one: the heading card sticks below the host header, the rest right under it, measured from the heading card', async () => {
        const watched = [];
        const saved = global.ResizeObserver;
        global.ResizeObserver = class {
            constructor(fn) { this.fn = fn; }
            observe(el) { watched.push(el); el.getBoundingClientRect = () => ({ height: 120.4 }); this.fn(); }
            disconnect() {}
        };
        try {
            const el = await render();
            await flush();
            // The frame's own watch on the heading card.
            // Once for Today, where Kvell opens (SHOW-638), then once a screen.
            const frames = () => watched.filter((w) => w.tagName === 'C-KVELL-HEADING');
            expect([frames().length, q(el, '.main').style.getPropertyValue('--kv-head-height')]).toEqual([1, '121px']);
            go(el, 'rooms');
            await flush();
            expect(frames().length).toBe(2);
        } finally {
            global.ResizeObserver = saved;
        }
        const fs = require('fs');
        const css = (name) => fs.readFileSync(require('path').join(__dirname, '..', '..', name, `${name}.css`), 'utf8');
        // The column under the card starts one space under it (less the few px it keeps inside its edges, SHOW-167).
        const UNDER = /top: calc\(var\(--kv-host-top, 0px\) \+ var\(--kv-head-height, 0px\) \+ (2 \* )?var\(--kv-space-4\)( - var\(--kv-space-1\))?\);/;
        const STICKY = /\{[^}]*position: sticky;[^}]*z-index: 1;/;
        // Every screen's heading card sticks, and what follows it in the column sticks right under it.
        for (const [file, head, under] of [
            ['kvellStyles', '.kv-split > .kv-head ', '.kv-split:has(> .kv-head) > .kv-side ']
        ]) {
            const text = css(file);
            const rule = (sel) => text.slice(text.indexOf(sel), text.indexOf('}', text.indexOf(sel)) + 1);
            expect([file, STICKY.test(rule(head)), UNDER.test(rule(under))]).toEqual([file, true, true]);
        }
        // Today has no right column (SHOW-630): its heading card sticks over its pictures.
        const home = css('kvellHome');
        expect(STICKY.test(home.slice(home.indexOf('.home_framed > .head '), home.indexOf('}', home.indexOf('.home_framed > .head ')) + 1))).toBe(true);
        // Coverage has no right column (D193): its bar runs across the top, the board under it.
        const app = css('kvellApp');
        expect([app.includes('.coverage-page_wide'), app.includes('.coverage-side')]).toEqual([false, false]);
        // While something picked is open the column stays pinned too (SHOW-167): nothing lets it go.
        expect(css('kvellStyles')).not.toMatch(/:has\(\.kv-panel-open\)[^{]*\{\s*position: static;/);
    });

    test('while loading or moving to another location the heading card stays, with its notices', async () => {
        const el = await render(null);
        await flush();
        expect([q(el, '.loading').textContent, q(el, '.page_wide > .page-head c-kvell-heading').heading, q(el, '.toolbar')]).toEqual(['Loading…', 'This week', null]);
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

    test('SHOW-630 SHOW-149 on Today the heading card heads the page, holding no glance: Today\'s own pictures and counts say the day', async () => {
        const el = await render();
        await flush();
        const head = q(el, 'c-kvell-heading');
        expect([head.heading, head.shadowRoot.querySelector('ul'), q(el, 'c-kvell-home').framed]).toEqual(['This week', null, true]);
        expect(q(el, 'c-kvell-home').shadowRoot.querySelectorAll('[data-count]')).toHaveLength(3);
    });

    test('SHOW-641 This week\'s heading says the day it shows: today, then the day chosen', async () => {
        const el = await render();
        await flush();
        const head = q(el, 'c-kvell-heading');
        const before = head.day;
        q(el, 'c-kvell-home').shadowRoot.querySelector('button.day[data-date="2026-12-08"]').click();
        await flush();
        await flush();
        expect([before, head.day]).toEqual(['Mon, Dec 7, 2026', 'Tue, Dec 8, 2026']);
    });

    test('SHOW-645 the start page is named This week in the list of screens and its heading, the word written once', async () => {
        const el = await render();
        await flush();
        const { START_PAGE, SCREENS } = require('../screens');
        const item = q(el, 'c-kvell-nav').shadowRoot.querySelector('button[data-screen="home"]');
        expect([START_PAGE, SCREENS.find((x) => x.key === 'home').label, q(el, 'c-kvell-heading').heading, item.textContent.trim()]).toEqual(['This week', 'This week', 'This week', 'This week']);
        // Written once: no other screen file says the old or new name as a label.
        const fs = require('fs');
        const code = fs.readFileSync(require('path').join(__dirname, '..', 'kvellApp.js'), 'utf8');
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

describe('SHOW-154 D193 Coverage: one white bar across the top, no right column, the board the full width', () => {
    test('SHOW-292 the bar holds the title and the views, the date between its arrows and the search; Print day and History sit at the foot of the list of screens (D194)', async () => {
        const el = await render();
        await flush();
        go(el, 'day');
        await flush();
        const bar = q(el, '.coverage-head c-kvell-heading');
        expect([bar.bar, bar.heading, Boolean(q(el, '.coverage-head [slot="start"][role="tablist"]')), Boolean(q(el, '.coverage-head [data-nav="next"]')), Boolean(q(el, '.coverage-head [data-action="choose-date"]')), q(el, '.view-bar')])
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
        expect([...q(el, 'c-kvell-teachers').shadowRoot.querySelectorAll('.kv-row b')].map((b) => b.textContent)).toEqual(['Ben Sample']);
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

describe('SHOW-633 a person\'s pop-up on Today is modal over the whole frame, as the room\'s pop-up is (D187)', () => {
    test('while it is open Tab and Shift+Tab stay inside it: the list of screens, the heading card and the rest of Today are out of reach; closed, all of them are back', async () => {
        // Ben is out the whole day: his pop-up holds the stand-in too, with its own buttons.
        const el = await render(busy({ absences: [{ id: 'a1', teacherId: 't-ben', date: MONDAY, start: null, end: null }] }));
        await flush();
        const home = q(el, 'c-kvell-home');
        const before = tabbable(el.shadowRoot).map(said);
        expect(tabbable(el.shadowRoot).some((n) => within(n, q(el, '.side')))).toBe(true);
        home.shadowRoot.querySelector('.who').click();
        await flush();
        const pop = home.shadowRoot.querySelector('[data-panel="person"]');
        const reach = tabbable(el.shadowRoot);
        expect(reach.length).toBeGreaterThan(2);
        expect(reach.filter((n) => !within(n, pop)).map(said)).toEqual([]);
        expect([q(el, '.side').inert, q(el, 'c-kvell-heading').inert, Boolean(home.inert), home.shadowRoot.querySelector('.tiles').inert]).toEqual([true, true, false, true]);
        pop.querySelector('[data-action="close"]').click();
        await flush();
        expect(tabbable(el.shadowRoot).map(said)).toEqual(before);
        expect([q(el, '.side').inert, q(el, 'c-kvell-heading').inert, home.shadowRoot.querySelector('.tiles').inert]).toEqual([false, false, false]);
        // Their week, from the pop-up: the frame around it is back in reach.
        home.shadowRoot.querySelector('.who').click();
        await flush();
        q(el, 'c-kvell-home').shadowRoot.querySelector('[data-action="teacher"]').click();
        await flush();
        expect([q(el, 'c-kvell-home') === null, q(el, '.side').inert, q(el, '.main').inert]).toEqual([true, false, false]);
    });

    test('a reload that takes the person off Today\'s out list closes the pop-up, focus going to Today\'s title as their mark is gone', async () => {
        const el = await render();
        await flush();
        const home = q(el, 'c-kvell-home');
        home.shadowRoot.querySelector('.who').click();
        await flush();
        el.data = busy({ absences: [] });
        await flush();
        await flush();
        expect([home.shadowRoot.querySelector('[data-panel="person"]') === null, q(el, '.side').inert]).toEqual([true, false]);
        expect(q(el, 'c-kvell-heading').shadowRoot.activeElement?.textContent.trim()).toBe('This week');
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

    test('wide, the tabs sit in the top bar after the title: short names, full names read, the chosen one selected and the only one reached by Tab', async () => {
        const el = await opened();
        const list = q(el, '.setup-page > .screen-head c-kvell-heading > [slot="start"].kv-tabs[role="tablist"]');
        expect([Boolean(list), list.getAttribute('aria-label'), q(el, '.setup-page > .view-bar')]).toEqual([true, 'Setup sections', null]);
        expect(tabs(el).map((t) => t.textContent)).toEqual(['The center', 'Words', 'Reasons', 'Special days', 'Messages', 'Import', 'New year', 'Back up', 'History']);
        expect(tabs(el).map((t) => [t.className, t.getAttribute('aria-label'), t.getAttribute('aria-selected'), t.tabIndex]).slice(0, 3)).toEqual([
            ['kv-tab kv-focus', 'The center', 'true', 0],
            ['kv-tab kv-focus', 'Words', 'false', -1],
            ['kv-tab kv-focus', 'Absence reasons', 'false', -1]
        ]);
        // The section shown is the tab panel the tabs control.
        expect(q(el, '#setup-view, [id^="setup-view"]').getAttribute('role')).toBe('tabpanel');
    });

    test('a press opens the section; the arrow keys, Home and End move between them and open each, as Coverage\'s views do', async () => {
        const el = await opened();
        const setup = () => q(el, 'c-kvell-setup').shadowRoot;
        const selected = () => tabs(el).find((t) => t.getAttribute('aria-selected') === 'true').dataset.section;
        tabs(el)[3].click();
        await flush();
        expect([selected(), setup().querySelector('.form h2').textContent]).toEqual(['special', 'Special days']);
        const key = async (k) => {
            q(el, '[role="tab"][aria-selected="true"]').dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, composed: true }));
            await flush();
        };
        await key('ArrowRight');
        expect([selected(), el.shadowRoot.activeElement?.dataset.section]).toEqual(['channels', 'channels']);
        await key('ArrowLeft');
        await key('ArrowLeft');
        expect(selected()).toBe('reasons');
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
        expect([center.querySelector('.kv-tag')?.textContent, center.getAttribute('aria-label'), tabs(el)[1].querySelector('.kv-tag')]).toEqual(['Not saved yet', 'The center, Not saved yet', null]);
    });

    test('where the bar has no room they move under it; a wider window, once it has settled and no tab has focus, tries the bar again', async () => {
        jest.useFakeTimers();
        let tight = true;
        const scroll = jest.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockImplementation(function () { return this.tagName === 'C-KVELL-HEADING' && tight ? 900 : 0; });
        const client = jest.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function () { return this.tagName === 'C-KVELL-HEADING' ? 800 : 0; });
        try {
            const el = await opened();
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

    test('at 900px and narrower the tabs sit on the line under the bar, as Coverage\'s views do there', async () => {
        const el = await opened(false);
        expect([Boolean(q(el, '.setup-page > .view-bar > .kv-tabs[role="tablist"]')), q(el, '[slot="start"].kv-tabs')]).toEqual([true, null]);
        expect(tabs(el)).toHaveLength(9);
    });
});
