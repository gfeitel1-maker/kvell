import { createElement } from 'lwc';
import KvellHeading from 'c/kvellHeading';

const LOCATIONS = [{ id: 'l1', name: 'North' }, { id: 'l2', name: 'South' }];

function render(props = {}) {
    const el = createElement('c-kvell-heading', { is: KvellHeading });
    Object.assign(el, { heading: 'Rooms', ...props });
    document.body.appendChild(el);
    return el;
}
const $ = (el, s) => el.shadowRoot.querySelector(s);
const $$ = (el, s) => [...el.shadowRoot.querySelectorAll(s)];
const flush = () => Promise.resolve();
const listen = (el, name) => {
    const fn = jest.fn();
    el.addEventListener(name, fn);
    return fn;
};

afterEach(() => {
    while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
});

describe('SHOW-630 SHOW-740 the heading card (Today\'s) and the top bar: the screen\'s title, its day, the location, the search and Undo', () => {
    test('the title, the day where there is one, the search, and under the card the saved line: the frame\'s note with Undo only while it is offered (D194)', async () => {
        const el = render({ day: 'Mon, Dec 7, 2026', undoDisabled: 'false', undoTitle: 'Undo: Added a cover', note: 'Undone.' });
        expect([$(el, 'h1').textContent, $(el, '.day').textContent, $(el, '[data-action="undo"]'), Boolean($(el, 'section c-kvell-search')), $(el, 'section [data-note="frame"]'), $(el, '.line [data-note="frame"]').textContent])
            .toEqual(['Rooms', 'Mon, Dec 7, 2026', null, true, null, 'Undone.']);
        el.note = 'Added a cover. Saved.';
        el.undoShown = true;
        await flush();
        const undo = $(el, '.line [data-action="undo"]');
        expect([undo.getAttribute('aria-label'), undo.getAttribute('aria-disabled'), Boolean($(el, '.line .kv-icon_tick'))]).toEqual(['Undo: Added a cover', 'false', true]);
        const undone = listen(el, 'undo');
        undo.click();
        expect(undone).toHaveBeenCalledTimes(1);
        expect([render({ heading: 'Teachers' }).shadowRoot.querySelector('.day'), $(el, '[data-lines]'), $(el, '.kv-location')]).toEqual([null, null, null]);
        // Nothing to say: the line takes no room.
        expect(render({ heading: 'Teachers' }).shadowRoot.querySelector('.line').className).toBe('line line_empty');
    });

    test('SHOW-134 SHOW-291 D194 a refusal has the warning\'s look, apart from any other note, with no tick; Undo stays for what saved', async () => {
        const el = render({ note: 'Importing 3 of 40…', refusal: 'Not saved: No.', undoShown: true, undoDisabled: 'false', undoTitle: 'Undo: Added a cover' });
        const line = $(el, '.line [data-note="frame"]');
        expect([line.textContent, line.classList.contains('kv-warning'), $(el, '.line .refusal.kv-warning').textContent, $(el, '.line .kv-icon_tick'), Boolean($(el, '.line [data-action="undo"]'))])
            .toEqual(['Importing 3 of 40… Not saved: No.', false, ' Not saved: No.', null, true]);
        el.refusal = '';
        el.note = 'Added a cover. Saved.';
        await flush();
        expect([$(el, '.line .refusal'), Boolean($(el, '.line .kv-icon_tick'))]).toEqual([null, true]);
    });

    test('D193 as Coverage\'s bar: the title with its views, the date in the middle, the search at the end, the day not said again', () => {
        const el = render({ heading: 'Coverage', day: 'Mon, Dec 7, 2026', bar: true });
        expect([$(el, 'section').className, $(el, '.day'), Boolean($(el, '.head-row slot[name="start"]')), Boolean($(el, '.middle slot:not([name])')), Boolean($(el, '.end c-kvell-search'))])
            .toEqual(['heading heading_bar kv-card kv-surface', null, true, true, true]);
        expect(render({ heading: 'Rooms' }).shadowRoot.querySelector('.middle')).toBeNull();
    });

    test('SHOW-760 D261 single-row, the title and what follows it keep one line, never wrapping under it; only a bar takes it', () => {
        const el = render({ heading: 'Setup', bar: true, singleRow: true });
        expect($(el, 'section').className).toBe('heading heading_bar heading_single-row kv-card kv-surface');
        expect(render({ heading: 'Setup', singleRow: true }).shadowRoot.querySelector('section').className).toBe('heading kv-card kv-surface');
        const css = require('fs').readFileSync(require('path').join(__dirname, '..', 'kvellHeading.css'), 'utf8');
        expect(css).toMatch(/\.heading_single-row \.head-row \{\s*flex-wrap: nowrap;\s*\}/);
    });

    test('focus moves to the title or the search when the frame asks; the search\'s choice is passed on', async () => {
        const el = render();
        el.focusTitle();
        expect(el.shadowRoot.activeElement).toBe($(el, 'h1'));
        const search = $(el, 'c-kvell-search');
        search.focusInput = jest.fn();
        el.focusSearch();
        expect(search.focusInput).toHaveBeenCalled();
        const chosen = listen(el, 'choose');
        search.dispatchEvent(new CustomEvent('choose', { detail: { kind: 'room', id: 'r1' } }));
        expect(chosen.mock.calls[0][0].detail).toEqual({ kind: 'room', id: 'r1' });
        el.focusLocationButton(); // one location: nothing to focus, nothing breaks
    });

    test('SHOW-136 with several locations, the one shown and the way to another or to all of them', async () => {
        const el = render({ locations: LOCATIONS, location: 'l1', words: { location: 'site', locations: 'sites' } });
        const button = $(el, '[data-action="location"]');
        expect([button.getAttribute('aria-label'), button.getAttribute('aria-expanded')]).toEqual(['Site: North', 'false']);
        button.click();
        await flush();
        expect($$(el, '.kv-location-choice').map((b) => [b.textContent, b.getAttribute('aria-current')])).toEqual([['North', 'true'], ['South', null], ['All sites', null]]);
        const picked = listen(el, 'location');
        $(el, '.kv-location-choice[data-id="l2"]').click();
        await flush();
        expect([picked.mock.calls[0][0].detail, $(el, '.kv-location-list')]).toEqual([{ id: 'l2' }, null]);
        // The one shown chosen again closes the list, focus back on the button.
        button.click();
        await flush();
        $(el, '.kv-location-choice[data-id="l1"]').click();
        await flush();
        expect([$(el, '.kv-location-list'), el.shadowRoot.activeElement]).toEqual([null, button]);
        // All locations.
        const overview = listen(el, 'overview');
        button.click();
        await flush();
        $(el, '[data-action="all-locations"]').click();
        await flush();
        expect(overview).toHaveBeenCalledTimes(1);
        el.focusLocationButton();
        expect(el.shadowRoot.activeElement).toBe(button);
    });

    test('SHOW-139 the list of locations closes on Escape, a press elsewhere or focus moving away; on All locations it is marked', async () => {
        const el = render({ locations: LOCATIONS, location: 'l1', overview: true });
        const button = $(el, '[data-action="location"]');
        const open = async () => {
            button.click();
            await flush();
        };
        await open();
        expect([$(el, '[data-action="all-locations"]').getAttribute('aria-current'), $(el, '.kv-location-choice[data-id="l1"]').getAttribute('aria-current')]).toEqual(['true', null]);
        $(el, '.kv-location').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        await flush();
        expect([$(el, '.kv-location-list'), el.shadowRoot.activeElement]).toEqual([null, button]);
        $(el, '.kv-location').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); // closed: nothing
        await open();
        window.dispatchEvent(new Event('pointerdown'));
        await flush();
        expect($(el, '.kv-location-list')).toBeNull();
        await open();
        $(el, '.kv-location').dispatchEvent(new Event('pointerdown'));
        window.dispatchEvent(new Event('pointerdown'));
        await flush();
        expect($(el, '.kv-location-list')).not.toBeNull();
        const outside = document.createElement('button');
        document.body.appendChild(outside);
        $(el, '.kv-location').dispatchEvent(new FocusEvent('focusout', { relatedTarget: outside }));
        await flush();
        expect($(el, '.kv-location-list')).toBeNull();
        await open();
        $(el, '.kv-location').dispatchEvent(new FocusEvent('focusout', { relatedTarget: null }));
        await flush();
        expect($(el, '.kv-location-list')).not.toBeNull();
        // All locations again while shown: the list closes, focus back on the button.
        $(el, '[data-action="all-locations"]').click();
        await flush();
        expect(el.shadowRoot.activeElement).toBe(button);
        expect(render({ locations: LOCATIONS, location: 'gone' }).shadowRoot.querySelector('.kv-location-name').textContent).toBe('Location');
    });
});

describe('SHOW-740 the bar chooses its one row by measuring what it holds (fitBar); the layout itself is laid out in Chrome (scripts/wordsFit.test.js)', () => {
    const { fitBar } = require('c/kvellBar');
    let observed;
    let frames;
    beforeEach(() => {
        observed = [];
        frames = [];
        global.ResizeObserver = class {
            constructor(fn) {
                this.fn = fn;
                this.watching = [];
                observed.push(this);
            }
            observe(el) {
                this.watching.push(el);
            }
            disconnect() {
                this.watching = [];
            }
        };
        global.requestAnimationFrame = (fn) => frames.push(fn);
        window.matchMedia = (q) => ({ matches: q === 'not all and (max-width: 1179.98px)' });
    });
    afterEach(() => {
        delete global.ResizeObserver;
        delete global.requestAnimationFrame;
        delete window.matchMedia;
    });

    // The bar as jsdom lays it out: each part's width on one line, while it is being measured, and the room in it.
    function sized(section, { left, centre, right, room }) {
        const width = { 'head-row': left, middle: centre, end: right };
        for (const [cls, w] of Object.entries(width)) {
            const part = section.querySelector(`.${cls}`);
            if (part) part.getBoundingClientRect = () => ({ width: section.hasAttribute('data-measure') ? w : 1 });
        }
        Object.defineProperty(section, 'clientWidth', { configurable: true, value: room + 64 });
        section.style.paddingLeft = '16px';
        section.style.paddingRight = '16px';
        section.style.columnGap = '16px';
    }

    test('everything on one line fits: one row; a little more in the middle than fits: as before; narrower than 1180px: never measured', () => {
        const section = render({ bar: true }).shadowRoot.querySelector('section');
        sized(section, { left: 80, centre: 300, right: 500, room: 880 });
        expect([fitBar(section), section.dataset.fit, section.hasAttribute('data-measure')]).toEqual(['line', 'line', false]);
        sized(section, { left: 80, centre: 301, right: 500, room: 880 });
        expect([fitBar(section), section.dataset.fit]).toEqual(['', undefined]);
        sized(section, { left: 80, centre: 0, right: 500, room: 880 });
        window.matchMedia = () => ({ matches: false });
        expect([fitBar(section), section.dataset.fit, section.hasAttribute('data-name-wraps')]).toEqual(['', undefined, false]);
        // A bar running past its edge (a very long name): the name may take a second line; once it fits, one line again.
        Object.defineProperty(section, 'scrollWidth', { configurable: true, value: 2000 });
        fitBar(section);
        expect(section.hasAttribute('data-name-wraps')).toBe(true);
        Object.defineProperty(section, 'scrollWidth', { configurable: true, value: 0 });
        fitBar(section);
        expect(section.hasAttribute('data-name-wraps')).toBe(false);
        // Nothing to measure: nothing chosen.
        expect(fitBar(document.createElement('section'))).toBe('');
    });

    test('a bar watches what it holds and chooses again on the next frame when any of it changes size; the card never does', async () => {
        const el = render({ bar: true });
        await flush();
        const watcher = observed.at(-1);
        expect(watcher.watching).toContain(el.shadowRoot.querySelector('section'));
        expect(watcher.watching).toContain(el.shadowRoot.querySelector('c-kvell-search'));
        sized(el.shadowRoot.querySelector('section'), { left: 80, centre: 0, right: 500, room: 880 });
        watcher.fn();
        expect(el.shadowRoot.querySelector('section').dataset.fit).toBeUndefined();
        frames.forEach((f) => f());
        expect(el.shadowRoot.querySelector('section').dataset.fit).toBe('line');
        el.remove();
        expect(watcher.watching).toEqual([]);
        const count = observed.length;
        render({ heading: 'Today' });
        await flush();
        expect(observed.length).toBe(count);
    });
});
