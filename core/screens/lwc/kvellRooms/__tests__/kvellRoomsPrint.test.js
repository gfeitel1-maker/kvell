import { createElement } from 'lwc';
import KvellRooms from 'c/kvellRooms';
import { smallCenter, MONDAY } from 'kvell-test/testCenters';
import { flush, resetPage } from 'kvell-test/testSupport';

// D248: Rooms' lists on paper. Invented names only.
function render() {
    const el = createElement('c-kvell-rooms', { is: KvellRooms });
    el.data = smallCenter();
    el.today = MONDAY;
    document.body.appendChild(el);
    return el;
}

/** Each list's body: hidden while folded. */
const lists = (el) => ['ageGroups', 'rooms'].map((list) => [list, el.shadowRoot.querySelector(`[data-fold="${list}"]`).closest('section').querySelector('[id^="fold-"]').hidden]);

afterEach(() => {
    resetPage();
});

describe('PRINT-1 Rooms\' lists never print as a heading over nothing', () => {
    test('PRINT-1 the browser\'s Print opens the age groups and rooms lists, and after it they fold again', async () => {
        const el = render();
        await flush();
        expect(lists(el)).toEqual([['ageGroups', true], ['rooms', true]]);
        window.dispatchEvent(new Event('beforeprint'));
        await flush();
        expect(lists(el)).toEqual([['ageGroups', false], ['rooms', false]]);
        expect(el.shadowRoot.querySelector('[data-fold="rooms"]').closest('section').querySelectorAll('[id^="fold-"] [data-id]').length).toBeGreaterThan(0);
        window.dispatchEvent(new Event('afterprint'));
        await flush();
        expect(lists(el)).toEqual([['ageGroups', true], ['rooms', true]]);
    });
});
