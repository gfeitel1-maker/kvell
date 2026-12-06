import { createElement } from 'lwc';
import KvellCalendar from 'c/kvellCalendar';
import { smallCenter, MONDAY } from '../../../../../../preview/testCenters';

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
    while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
});

describe('SHOW-61 the calendar does not count a room marked fine as under', () => {
    test('SHOW-61 marked fine for the whole stretch: the day is not under; marked for part of it: still under', () => {
        const fine = monday(render([mark('11:00')]), '.week .day');
        expect(fine.className).not.toContain('kv-mark-under');
        expect(fine.getAttribute('aria-label')).not.toMatch(/under/);
        const part = monday(render([mark('10:00')]), '.week .day');
        expect(part.className).toContain('kv-mark-under');
        expect(monday(render([mark('11:00')], 'month'), '.month .cell').className).not.toContain('kv-mark-under');
        expect(monday(render([], 'month'), '.month .cell').className).toContain('kv-mark-under');
    });
});
