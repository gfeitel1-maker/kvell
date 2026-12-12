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

describe('SHOW-150 SHOW-158 D151 Rooms: Add room and Add age group head the right column, then only what needs setup there', () => {
    test('setup needs open their room; never the rooms short today or how many are inactive (D155); a room chosen replaces them', async () => {
        const el = render();
        expect([...$(el, '[data-panel="actions"]').querySelectorAll('button')].map((b) => b.dataset.action)).toEqual(['add-room', 'add-age-group']);
        const summary = $(el, '[data-panel="summary"]');
        expect(summary.textContent).toMatch(/^Setup needs · 1New room/);
        expect(summary.textContent).not.toMatch(/Short today|Toddlers|inactive/);
        expect(summary.className).toContain('kv-side-needs');
        summary.querySelector('button[data-id="r-new"]').click();
        await flush();
        expect([$(el, '[data-panel="summary"]'), $(el, '.kv-panel-open') !== null]).toEqual([null, true]);
    });

    test('nothing needing setup: no card at all', () => {
        const el = createElement('c-kvell-rooms', { is: KvellRooms });
        el.data = smallCenter({ absences: [{ id: 'a1', teacherId: 't-ben', date: MONDAY, start: '09:00', end: '11:00' }] });
        el.today = MONDAY;
        document.body.appendChild(el);
        expect($(el, '[data-panel="summary"]')).toBeNull();
    });
});
