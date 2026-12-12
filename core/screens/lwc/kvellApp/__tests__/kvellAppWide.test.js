import { createElement } from 'lwc';
import KvellApp from 'c/kvellApp';
import { smallCenter, MONDAY, TUESDAY, SATURDAY } from 'kvell-test/testCenters';
import { flush, clearPage } from 'kvell-test/testSupport';

// Ben is out 9 to 11, so Toddlers is under then. Invented names only.
const busy = (extra = {}) => smallCenter({ absences: [{ id: 'a1', teacherId: 't-ben', date: MONDAY, start: '09:00', end: '11:00' }], messages: [], ...extra });

let narrow;
/** The window as matchMedia reports it: wider than 900px (D151) unless said, never a phone. */
function mockWide(wide = true) {
    narrow = { matches: !wide, listeners: [], addEventListener: jest.fn((type, fn) => narrow.listeners.push(fn)), removeEventListener: jest.fn() };
    window.matchMedia = jest.fn((query) => (query.includes('900px') ? narrow : { matches: false, addEventListener: jest.fn(), removeEventListener: jest.fn() }));
}

function render(data = busy()) {
    const el = createElement('c-kvell-app', { is: KvellApp });
    el.data = data;
    el.today = MONDAY;
    document.body.appendChild(el);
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
        const el = render();
        await flush();
        expect([q(el, '.toolbar'), q(el, '.app').className]).toEqual([null, 'app app_wide']);
        const screens = [
            ['home', 'c-kvell-home', 'Today', 'Monday, December 7, 2026'],
            ['day', '.coverage-head', 'Coverage', 'Monday, December 7, 2026'],
            ['calendar', 'c-kvell-school-year', 'Calendar', ''],
            ['rooms', 'c-kvell-rooms', 'Rooms', ''],
            ['teachers', 'c-kvell-teachers', 'Teachers', ''],
            ['leave', 'c-kvell-leave', 'Time off', ''],
            ['tosend', 'c-kvell-to-send', 'To send', ''],
            ['setup', 'c-kvell-setup', 'Setup', '']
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
        const el = render();
        await flush();
        const home = q(el, 'c-kvell-home');
        const homeHead = home.shadowRoot.querySelector('.home > .head');
        expect([home.shadowRoot.querySelector('.home').firstElementChild, Boolean(homeHead.querySelector('slot[name="head"]')), home.shadowRoot.querySelector('aside[aria-label="Actions"] slot')]).toEqual([homeHead, true, null]);
        for (const [screen, tag] of [['rooms', 'c-kvell-rooms'], ['teachers', 'c-kvell-teachers'], ['leave', 'c-kvell-leave'], ['tosend', 'c-kvell-to-send'], ['calendar', 'c-kvell-school-year'], ['setup', 'c-kvell-setup']]) {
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
        go(el, 'room', { roomId: 'r-pre' });
        await flush();
        expect(q(el, '.page_wide').firstElementChild.className).toBe('page-head');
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
            const el = render();
            await flush();
            expect([watched.length, q(el, '.main').style.getPropertyValue('--kv-head-height')]).toEqual([1, '121px']);
            go(el, 'rooms');
            await flush();
            expect(watched.length).toBe(2);
        } finally {
            global.ResizeObserver = saved;
        }
        const fs = require('fs');
        const css = (name) => fs.readFileSync(require('path').join(__dirname, '..', '..', name, `${name}.css`), 'utf8');
        const UNDER = /top: calc\(var\(--kv-host-top, 0px\) \+ var\(--kv-head-height, 0px\) \+ (2 \* )?var\(--kv-space-4\)\);/;
        const STICKY = /\{[^}]*position: sticky;[^}]*z-index: 1;/;
        // Every screen's heading card sticks, and what follows it in the column sticks right under it.
        for (const [file, head, under] of [
            ['kvellStyles', '.kv-split > .kv-head ', '.kv-split:has(> .kv-head) > .kv-side '],
            ['kvellHome', '.home_framed > .head ', '.home_framed > .right '],
            ['kvellApp', '.coverage-page_wide > .coverage-head ', '.coverage-page_wide > .coverage-side '],
            ['kvellSetup', '.setup > .kv-head ', '.setup > .kv-side ']
        ]) {
            const text = css(file);
            const rule = (sel) => text.slice(text.indexOf(sel), text.indexOf('}', text.indexOf(sel)) + 1);
            expect([file, STICKY.test(rule(head)), UNDER.test(rule(under))]).toEqual([file, true, true]);
        }
        // While something picked is open the whole column scrolls with the page (TEACH-4).
        expect(css('kvellStyles')).toMatch(/\.kv-split:has\(\.kv-panel-open\) > \.kv-head \{\s*position: static;/);
    });

    test('while loading or moving to another location the heading card stays, with its notices', async () => {
        const el = render(null);
        await flush();
        expect([q(el, '.loading').textContent, q(el, '.page_wide > .page-head c-kvell-heading').heading, q(el, '.toolbar')]).toEqual(['Loading…', 'Today', null]);
        el.data = busy();
        await flush();
        expect(q(el, '.loading')).toBeNull();
    });

    test('SHOW-67 Ctrl+K goes to the heading card\'s search; focus on a new screen starts on its title there', async () => {
        const el = render();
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
        const el = render();
        await flush();
        narrow.listeners.forEach((fn) => fn({ matches: true }));
        await flush();
        expect([Boolean(q(el, '.toolbar')), q(el, 'c-kvell-heading'), q(el, '.title').textContent]).toEqual([true, null, 'Today']);
        el.remove();
        expect(narrow.removeEventListener).toHaveBeenCalled();
    });

    test('SHOW-146 on Today the day at a glance is in the heading card, each line leading to its group', async () => {
        const el = render();
        await flush();
        const head = q(el, 'c-kvell-heading');
        expect([head.lines.map((l) => l.key), q(el, 'c-kvell-home').framed]).toEqual([['rooms', 'out', 'covering', 'messages'], true]);
        head.dispatchEvent(new CustomEvent('glance', { detail: { to: 'coverage' } }));
        await flush();
        const home = q(el, 'c-kvell-home');
        expect(home.shadowRoot.activeElement).toBe(home.shadowRoot.querySelector('[data-heading="coverage"]'));
    });

    test('SHOW-136 the heading card\'s location choice is the frame\'s', async () => {
        const el = render();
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

describe('SHOW-154 Coverage: the view switch alone in a card, the day\'s links in the heading card, the chosen day at a glance under it', () => {
    test('the glance counts the day and opens Assign cover for a room under; the teachers\' counts open the Teachers view', async () => {
        const el = render();
        await flush();
        go(el, 'day');
        await flush();
        expect([q(el, '.view-bar').className, Boolean(q(el, '.coverage-head c-kvell-heading [data-nav="next"]')), Boolean(q(el, '.coverage-head [data-action="print-day"]'))]).toEqual(['view-bar view-card kv-card kv-surface', true, true]);
        const glance = q(el, '[data-panel="day-glance"]');
        expect(glance.querySelector('h2').textContent).toBe('Today at a glance');
        const under = glance.querySelector('[data-glance="under"]');
        expect(under.textContent).toContain('Toddlers');
        under.click();
        await flush();
        expect(q(el, 'c-kvell-daily-view c-kvell-cover-panel')).not.toBeNull();
        glance.querySelector('[data-view="teachers"]').click();
        await flush();
        expect(q(el, 'c-kvell-teacher-day')).not.toBeNull();
    });

    test('another day is named; a closed day says so instead of counts; a day not held is loading', async () => {
        const el = render();
        await flush();
        go(el, 'day');
        await flush();
        q(el, '[data-nav="next"]').click();
        await flush();
        expect(q(el, '[data-panel="day-glance"] h2').textContent).toBe('Tuesday, December 8 at a glance');
        const closed = render();
        await flush();
        closed.shadowRoot.querySelector('c-kvell-home').dispatchEvent(new CustomEvent('openday', { detail: { date: SATURDAY } }));
        await flush();
        expect(q(closed, '[data-panel="day-glance"]').textContent).toContain('Not open on Saturday, December 12.');
        // A day past the records held: "Loading…", and no counts or links beside it.
        const held = render(busy({ range: { from: MONDAY, to: MONDAY } }));
        await flush();
        held.shadowRoot.querySelector('c-kvell-home').dispatchEvent(new CustomEvent('openday', { detail: { date: TUESDAY } }));
        await flush();
        expect([q(held, '[data-note="day-glance"]').textContent, q(held, '[data-glance="out"]'), q(held, '[data-glance="places"]')]).toEqual(['Loading…', null, null]);
    });
});
