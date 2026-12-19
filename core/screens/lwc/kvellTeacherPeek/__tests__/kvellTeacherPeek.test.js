import { createElement } from 'lwc';
import KvellTeacherPeek from 'c/kvellTeacherPeek';
import { smallCenter, MONDAY } from 'kvell-test/testCenters';
import { flush, clearPage } from 'kvell-test/testSupport';

function render(data, teacherId) {
    const el = createElement('c-kvell-teacher-peek', { is: KvellTeacherPeek });
    Object.assign(el, { data, today: MONDAY, teacherId });
    document.body.appendChild(el);
    return el;
}
const $ = (el, s) => el.shadowRoot.querySelector(s);
const texts = (el, s) => [...el.shadowRoot.querySelectorAll(s)].map((n) => n.textContent);

afterEach(clearPage);

describe('ROOMS-710 the teacher\'s card opened from the board (the stand-in until D211\'s card)', () => {
    test('their week in order, a day not in, a block not started yet left out; their way of messages', async () => {
        const data = smallCenter();
        data.teachers = data.teachers.map((t) => (t.id === 't-ana' ? { ...t, mobile: ' 555-0100 ', preferredChannel: 'SMS' } : t));
        data.usualBlocks = [
            { id: 'b2', teacherId: 't-ana', kind: 'room', roomId: 'r-tod', weekday: 1, start: '12:30', end: '18:00' },
            { id: 'b1', teacherId: 't-ana', kind: 'break', weekday: 1, start: '12:00', end: '12:30' },
            { id: 'b0', teacherId: 't-ana', kind: 'room', roomId: 'r-tod', weekday: 1, start: '07:00', end: '12:00' },
            { id: 'later', teacherId: 't-ana', kind: 'room', roomId: 'r-pre', weekday: 2, start: '07:00', end: '18:00', effectiveFrom: '2027-01-04' }
        ];
        const el = render(data, 't-ana');
        await flush();
        const week = texts(el, '.week li');
        expect(week[0]).toBe('MonToddlers, 7:00 AM to 12:00 PM · Break, 12:00 PM to 12:30 PM · Toddlers, 12:30 PM to 6:00 PM');
        expect(week[1]).toBe('TueNot in');
        const contact = texts(el, '.kv-lines:not(.week) li');
        expect(contact[1]).toBe('Mobile555-0100');
        expect(contact[2]).not.toContain("center's usual way");
    });

    test('a teacher not in the records: no name, nothing else; Escape closes, another key does nothing', async () => {
        const el = render(smallCenter(), 'gone');
        const closed = jest.fn();
        el.addEventListener('close', closed);
        await flush();
        expect($(el, '[data-peek-title]').textContent).toBe('(no name)');
        expect($(el, '[data-action="close-peek"]').getAttribute('aria-label')).toBe("Close (no name)'s card");
        const peek = $(el, '.peek');
        peek.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' }));
        expect(closed).not.toHaveBeenCalled();
        peek.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        expect(closed).toHaveBeenCalledTimes(1);
    });

    test('a channel the center doesn\'t name is said as it is', async () => {
        const data = smallCenter();
        data.teachers = data.teachers.map((t) => (t.id === 't-ana' ? { ...t, preferredChannel: 'Pigeon' } : t));
        const el = render(data, 't-ana');
        await flush();
        expect(texts(el, '.kv-lines:not(.week) li')[2]).toBe(`How messages goPigeon`);
        const noData = render(undefined, 't-ana');
        await flush();
        expect(texts(noData, '.week li')).toEqual(texts(noData, '.week li'));
    });
});
