import { createElement } from 'lwc';
import KvellCalendar from 'c/kvellCalendar';
import { smallCenter, MONDAY } from 'kvell-test/testCenters';
import { clearPage } from 'kvell-test/testSupport';

// Ben is out 9 to 11 on Monday, so Toddlers is under then, unless the admin marked it fine (D92).
const benOut = { id: 'a1', teacherId: 't-ben', date: MONDAY, start: '09:00', end: '11:00' };
const mark = (end) => ({ id: 'o1', roomId: 'r-tod', date: MONDAY, start: '09:00', end, by: 'Dana' });

function render(overrides, kind) {
    const el = createElement('c-kvell-calendar', { is: KvellCalendar });
    el.data = smallCenter({ absences: [benOut], overrides });
    el.today = MONDAY;
    if (kind) el.kind = kind;
    document.body.appendChild(el);
    return el;
}

const monday = (el, selector) => el.shadowRoot.querySelector(`${selector}[data-date="${MONDAY}"]`);

afterEach(() => {
    clearPage();
});

describe('SHOW-61 the calendar does not count a room marked fine as under', () => {
    test('SHOW-61 marked fine for the whole stretch: the day is not under; marked for part of it: still under', () => {
        const fine = monday(render([mark('11:00')]), '.week .day');
        expect([fine.querySelector('.day-room'), fine.className]).toEqual([null, 'day kv-card kv-focus']);
        expect(fine.getAttribute('aria-label')).not.toMatch(/short/);
        const part = monday(render([mark('10:00')]), '.week .day');
        expect([part.querySelector('.day-room').textContent, part.className]).toEqual(['Toddlers 10–11 AM', 'day kv-card kv-focus day_short']);
        const facts = (cell) => [...cell.querySelectorAll('.cell-fact')].map((f) => f.textContent);
        expect(facts(monday(render([mark('11:00')], 'month'), '.month .cell'))).toEqual(['1 absent']);
        expect(facts(monday(render([], 'month'), '.month .cell'))).toEqual(['1 absent', '1 short']);
    });
});
