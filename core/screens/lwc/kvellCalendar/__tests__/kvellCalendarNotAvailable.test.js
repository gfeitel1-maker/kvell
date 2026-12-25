import { createElement } from 'lwc';
import KvellCalendar from 'c/kvellCalendar';
import { smallCenter, MONDAY } from 'kvell-test/testCenters';
import { clearPage } from 'kvell-test/testSupport';

// Coverage's Week and Month when someone planned isn't available (R61). Every name is invented.
const away = (teacherId, start = '00:00', end = '24:00', date = MONDAY) => ({ teacherId, date, start, end });

function render(more, kind) {
    const el = createElement('c-kvell-calendar', { is: KvellCalendar });
    el.data = smallCenter(more);
    el.today = MONDAY;
    if (kind) el.kind = kind;
    document.body.appendChild(el);
    return el;
}
const monday = (el, selector) => el.shadowRoot.querySelector(`${selector}[data-date="${MONDAY}"]`);

afterEach(() => {
    clearPage();
});

test('SHOW-825 a day names who is planned while not available, on its own line, and still counts nobody out', () => {
    const tile = monday(render({ notHere: [away('t-ana', '09:00', '11:00')] }), '.week .day');
    expect([tile.querySelector('.day-out').textContent, tile.querySelector('[data-line="away"]').textContent]).toEqual(['No one out', 'Not available: Ana Example']);
    expect(tile.getAttribute('aria-label')).toContain('No one out. Not available: Ana Example.');
    const cell = monday(render({ notHere: [away('t-ana', '09:00', '11:00')] }, 'month'), '.month .cell');
    expect([...cell.querySelectorAll('.cell-fact')].map((f) => f.textContent).join()).not.toMatch(/absent|available/i);
});

test('SHOW-825 nobody planned then, or nobody\'s times given: no line', () => {
    const sam = { id: 't-sam', name: 'Sam Example', role: 'substitute', active: true };
    for (const more of [{}, { teachers: [...smallCenter().teachers, sam], notHere: [away('t-sam')] }]) {
        expect(monday(render(more), '.week .day').querySelector('[data-line="away"]')).toBeNull();
    }
});
