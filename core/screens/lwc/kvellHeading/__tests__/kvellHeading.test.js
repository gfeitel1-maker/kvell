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

describe('SHOW-149 the heading card: the screen\'s title, its day, the location, the search and Undo', () => {
    test('the title, the day where there is one, Undo saying what it would undo, the search and the frame\'s note', () => {
        const el = render({ day: 'Monday, December 7, 2026', undoDisabled: 'false', undoTitle: 'Undo: Added a cover', note: 'Undone.' });
        const undo = $(el, '[data-action="undo"]');
        expect([$(el, 'h1').textContent, $(el, '.day').textContent, undo.getAttribute('aria-label'), undo.getAttribute('aria-disabled'), Boolean($(el, 'c-kvell-search')), $(el, '[data-note="frame"]').textContent])
            .toEqual(['Rooms', 'Monday, December 7, 2026', 'Undo: Added a cover', 'false', true, 'Undone.']);
        const undone = listen(el, 'undo');
        undo.click();
        expect(undone).toHaveBeenCalledTimes(1);
        expect([render({ heading: 'Teachers' }).shadowRoot.querySelector('.day'), $(el, '[data-lines]'), $(el, '.location')]).toEqual([null, null, null]);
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

    test('SHOW-146 on Today the day at a glance: a line with a group is a link that leads to it, one without is words', async () => {
        const el = render({ heading: 'Today', lines: [
            { key: 'places', text: '29 of 31 fully staffed', sub: 'Rooms and special programs', label: '29 of 31 fully staffed, rooms and special programs', to: 'coverage' },
            { key: 'covering', text: '0 teachers covering', sub: '' }
        ] });
        const link = $(el, '[data-glance="places"]');
        expect([link.tagName, link.getAttribute('aria-label'), $(el, '.sub').getAttribute('aria-hidden'), $(el, '[data-glance="covering"]').tagName]).toEqual(['BUTTON', '29 of 31 fully staffed, rooms and special programs', 'true', 'SPAN']);
        const glance = listen(el, 'glance');
        link.click();
        expect(glance.mock.calls[0][0].detail).toEqual({ to: 'coverage' });
    });

    test('SHOW-136 with several locations, the one shown and the way to another or to all of them', async () => {
        const el = render({ locations: LOCATIONS, location: 'l1', words: { location: 'site', locations: 'sites' } });
        const button = $(el, '[data-action="location"]');
        expect([button.getAttribute('aria-label'), button.getAttribute('aria-expanded')]).toEqual(['Site: North', 'false']);
        button.click();
        await flush();
        expect($$(el, '.location-choice').map((b) => [b.textContent, b.getAttribute('aria-current')])).toEqual([['North', 'true'], ['South', null], ['All sites', null]]);
        const picked = listen(el, 'location');
        $(el, '.location-choice[data-id="l2"]').click();
        await flush();
        expect([picked.mock.calls[0][0].detail, $(el, '.location-list')]).toEqual([{ id: 'l2' }, null]);
        // The one shown chosen again closes the list, focus back on the button.
        button.click();
        await flush();
        $(el, '.location-choice[data-id="l1"]').click();
        await flush();
        expect([$(el, '.location-list'), el.shadowRoot.activeElement]).toEqual([null, button]);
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
        expect([$(el, '[data-action="all-locations"]').getAttribute('aria-current'), $(el, '.location-choice[data-id="l1"]').getAttribute('aria-current')]).toEqual(['true', null]);
        $(el, '.location').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        await flush();
        expect([$(el, '.location-list'), el.shadowRoot.activeElement]).toEqual([null, button]);
        $(el, '.location').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); // closed: nothing
        await open();
        window.dispatchEvent(new Event('pointerdown'));
        await flush();
        expect($(el, '.location-list')).toBeNull();
        await open();
        $(el, '.location').dispatchEvent(new Event('pointerdown'));
        window.dispatchEvent(new Event('pointerdown'));
        await flush();
        expect($(el, '.location-list')).not.toBeNull();
        const outside = document.createElement('button');
        document.body.appendChild(outside);
        $(el, '.location').dispatchEvent(new FocusEvent('focusout', { relatedTarget: outside }));
        await flush();
        expect($(el, '.location-list')).toBeNull();
        await open();
        $(el, '.location').dispatchEvent(new FocusEvent('focusout', { relatedTarget: null }));
        await flush();
        expect($(el, '.location-list')).not.toBeNull();
        // All locations again while shown: the list closes, focus back on the button.
        $(el, '[data-action="all-locations"]').click();
        await flush();
        expect(el.shadowRoot.activeElement).toBe(button);
        expect(render({ locations: LOCATIONS, location: 'gone' }).shadowRoot.querySelector('.location-name').textContent).toBe('Location');
    });
});
