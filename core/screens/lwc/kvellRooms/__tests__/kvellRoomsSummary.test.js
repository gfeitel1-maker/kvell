import { createElement } from 'lwc';
import KvellRooms from 'c/kvellRooms';
import { smallCenter, MONDAY } from 'kvell-test/testCenters';
import { flush, clearPage } from 'kvell-test/testSupport';

// Ben out 9 to 11 leaves the Toddlers short; "New room" has no age group yet. Invented names only.
const data = () => smallCenter({
    absences: [{ id: 'a1', teacherId: 't-ben', date: MONDAY, start: '09:00', end: '11:00' }],
    rooms: [...smallCenter().rooms, { id: 'r-new', name: 'New room', displayOrder: 3, active: true, childCount: 6, ageGroupIds: [] }, { id: 'r-old', name: 'Old room', displayOrder: 4, active: false, childCount: 0, ageGroupIds: ['tod'] }]
});

function render() {
    const el = createElement('c-kvell-rooms', { is: KvellRooms });
    el.data = data();
    el.today = MONDAY;
    document.body.appendChild(el);
    return el;
}
const $ = (el, s) => el.shadowRoot.querySelector(s);

afterEach(clearPage);

describe('SHOW-150 D151 Rooms: Add room and Add age group head the right column, then the rooms at a glance', () => {
    test('setup needs open their room, a room short today opens that day in Coverage at it; a room chosen replaces the summary', async () => {
        const el = render();
        expect([...$(el, '[data-panel="actions"]').querySelectorAll('button')].map((b) => b.dataset.action)).toEqual(['add-room', 'add-age-group']);
        const summary = $(el, '[data-panel="summary"]');
        expect(summary.textContent).toMatch(/Setup needs · 1.*New room.*Short today · 1.*Toddlers.*1 room inactive/s);
        const opened = jest.fn();
        el.addEventListener('openday', opened);
        summary.querySelector('[data-room-id="r-tod"]').click();
        expect(opened.mock.calls[0][0].detail).toEqual({ date: MONDAY, roomId: 'r-tod' });
        summary.querySelector('button[data-id="r-new"]').click();
        await flush();
        expect([$(el, '[data-panel="summary"]'), $(el, '.kv-panel-open') !== null]).toEqual([null, true]);
    });
});
