import { createElement } from 'lwc';
import KvellDailyView from 'c/kvellDailyView';
import { planDay } from 'c/coverageRules';

// A made-up center. Every name here is invented.
const MONDAY = '2026-12-07';

function data(overrides = {}) {
    return {
        center: { openTime: '07:00', closeTime: '18:00', openWeekdays: [1, 2, 3, 4, 5] },
        ageGroups: [
            { id: 'tod', childrenPerTeacher: 4, napChildrenPerTeacher: 8 },
            { id: 'pre', childrenPerTeacher: 10 }
        ],
        rooms: [
            { id: 'r-pre', name: 'Pre-K', displayOrder: 2, active: true, childCount: 10, ageGroupIds: ['pre'] },
            { id: 'r-tod', name: 'Toddlers', displayOrder: 1, active: true, childCount: 8, napStart: '12:30', napEnd: '14:30', ageGroupIds: ['tod'] }
        ],
        teachers: [
            { id: 't-ana', name: 'Ana Example', role: 'lead', active: true },
            { id: 't-ben', name: 'Ben Sample', role: 'assistant', active: true },
            { id: 't-cara', name: 'Cara Float', role: 'float', active: true },
            { id: 't-dov', name: 'Dov Test', role: 'lead', active: true }
        ],
        usualBlocks: [
            { id: 'b1', teacherId: 't-ana', kind: 'room', roomId: 'r-tod', weekday: 1, start: '07:00', end: '18:00' },
            { id: 'b2', teacherId: 't-ben', kind: 'room', roomId: 'r-tod', weekday: 1, start: '07:00', end: '18:00' },
            { id: 'b3', teacherId: 't-cara', kind: 'onShift', weekday: 1, start: '07:00', end: '18:00' },
            { id: 'b4', teacherId: 't-dov', kind: 'room', roomId: 'r-pre', weekday: 1, start: '07:00', end: '18:00' }
        ],
        absences: [],
        covers: [],
        ...overrides
    };
}

function render(input, words) {
    const el = createElement('c-kvell-daily-view', { is: KvellDailyView });
    el.plan = planDay(input, MONDAY);
    el.rooms = input.rooms;
    el.teachers = input.teachers;
    el.words = words;
    document.body.appendChild(el);
    return el;
}

const all = (el, selector) => [...el.shadowRoot.querySelectorAll(selector)];

afterEach(() => {
    while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
});

describe('daily view', () => {
    test('rooms run across the top in display order, time down the left (D31)', () => {
        const el = render(data());
        expect(all(el, '.room-name').map((n) => n.textContent)).toEqual(['Toddlers', 'Pre-K']);
        const hours = all(el, '.hour').map((n) => n.textContent);
        expect(hours[0]).toBe('7 AM');
        expect(hours).toContain('12 PM');
        expect(hours[hours.length - 1]).toBe('5 PM');
        expect(all(el, '.room-needs').map((n) => n.textContent)).toEqual(['needs 1 to 2', 'needs 1']);
    });

    test('each teacher in a room shows as a block; a cover is marked with a check', () => {
        const el = render(
            data({ covers: [{ id: 'c1', teacherId: 't-cara', roomId: 'r-pre', date: MONDAY, start: '09:00', end: '10:00' }] })
        );
        const pre = el.shadowRoot.querySelector('.column[data-room-id="r-pre"]');
        const labels = [...pre.querySelectorAll('.block')].map((b) => b.textContent.trim());
        expect(labels).toEqual(['Dov Test', '✓ Cara Float']);
        const cover = [...pre.querySelectorAll('.block')].find((b) => b.textContent.includes('Cara'));
        expect(cover.className).toContain('block_cover');
        expect(cover.getAttribute('aria-label')).toBe('Cara Float, 09:00 to 10:00, covering');
    });

    test('overlapping teachers sit side by side, never on top of each other', () => {
        const el = render(data());
        const tod = [...el.shadowRoot.querySelectorAll('.column[data-room-id="r-tod"] .block')];
        expect(tod.map((b) => b.style.left)).toEqual(['0%', '50%']);
        expect(tod.map((b) => b.style.width)).toEqual(['50%', '50%']);
    });

    test('an under stretch shows a symbol and words, not just colour, and asks to assign cover', () => {
        const el = render(data({ absences: [{ id: 'a1', teacherId: 't-ben', date: MONDAY, start: '09:00', end: '11:00' }] }));
        const alert = el.shadowRoot.querySelector('button.alert[data-kind="under"]');
        expect(alert.textContent.trim()).toBe('⚠ 1 under');
        expect(alert.getAttribute('aria-label')).toBe('Toddlers: 1 under from 09:00 to 11:00. Assign cover.');
        expect(alert.className).toContain('kv-alert');

        const handler = jest.fn();
        el.addEventListener('assigncover', handler);
        alert.click();
        expect(handler.mock.calls[0][0].detail).toEqual({ roomId: 'r-tod', start: '09:00', end: '11:00' });
    });

    test('a room with no lead is marked, with the full wording for screen readers (D35)', () => {
        const el = render(data({ absences: [{ id: 'a1', teacherId: 't-ana', date: MONDAY, start: '13:00', end: '14:00' }] }));
        const mark = el.shadowRoot.querySelector('[data-kind="noLead"]');
        expect(mark.getAttribute('role')).toBe('note');
        expect(mark.getAttribute('aria-label')).toBe('Toddlers: no lead from 13:00 to 14:00.');
        expect(el.shadowRoot.querySelector('button[data-kind="noLead"]')).toBeNull();
    });

    test('choosing a teacher asks to open them', () => {
        const el = render(data());
        const handler = jest.fn();
        el.addEventListener('openteacher', handler);
        el.shadowRoot.querySelector('.block[data-teacher-id="t-dov"]').click();
        expect(handler.mock.calls[0][0].detail).toEqual({ teacherId: 't-dov' });
    });

    test('uses the center\'s own words (D3)', () => {
        const el = render(
            data({ absences: [{ id: 'a1', teacherId: 't-ben', date: MONDAY, start: '09:00', end: '11:00' }] }),
            { under: 'short', cover: 'coverage' }
        );
        const alert = el.shadowRoot.querySelector('button.alert[data-kind="under"]');
        expect(alert.textContent.trim()).toBe('⚠ 1 short');
        expect(alert.getAttribute('aria-label')).toContain('Assign coverage.');
    });

    test('a closed day says so instead of showing an empty grid', () => {
        const el = render(data({ center: { openTime: '07:00', closeTime: '18:00', openWeekdays: [2, 3, 4, 5] } }));
        expect(el.shadowRoot.querySelector('.closed').textContent).toBe('Closed day.');
        expect(all(el, '.column')).toHaveLength(0);
    });

    test('an early close shortens the grid to the day\'s hours (D51)', () => {
        const el = render(
            data({ center: { openTime: '07:00', closeTime: '18:00', openWeekdays: [1, 2, 3, 4, 5], specialDays: [{ id: 's1', date: MONDAY, closeTime: '12:00' }] } })
        );
        const hours = all(el, '.hour').map((n) => n.textContent);
        expect(hours[hours.length - 1]).toBe('11 AM');
    });

    test('never shows an absence reason (D25)', () => {
        const el = render(
            data({ absences: [{ id: 'a1', teacherId: 't-ben', date: MONDAY, start: '09:00', end: '11:00', reason: 'PRIVATE-REASON' }] })
        );
        expect(el.shadowRoot.innerHTML).not.toContain('PRIVATE-REASON');
    });

    test('a room with no age group shows a question instead of a number', () => {
        const input = data();
        input.rooms = [{ ...input.rooms[0], ageGroupIds: [] }, input.rooms[1]];
        const el = render(input);
        expect(all(el, '.room-needs').map((n) => n.textContent)).toContain('age group?');
    });

    test('renders nothing until it has a plan', () => {
        const el = createElement('c-kvell-daily-view', { is: KvellDailyView });
        document.body.appendChild(el);
        expect(all(el, '.column')).toHaveLength(0);
    });
});
