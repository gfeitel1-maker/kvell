import { createElement } from 'lwc';
import KvellCalendar from 'c/kvellCalendar';
import { programCenter, MONDAY, SATURDAY } from 'kvell-test/testCenters';
import { clearPage } from 'kvell-test/testSupport';

// Special programs on the Week and Month (D106): the small center with a Saturday Family Gym on
// Saturday 12 and 19 (needs 2) and an After-School Club on Monday (needs 2). Invented.

function render(overrides = {}, kind) {
    const el = createElement('c-kvell-calendar', { is: KvellCalendar });
    el.data = programCenter(overrides);
    el.today = MONDAY;
    if (kind) el.kind = kind;
    document.body.appendChild(el);
    return el;
}

const tile = (el, date, selector = '.week .day') => el.shadowRoot.querySelector(`${selector}[data-date="${date}"]`);
const facts = (day, selector) => [...day.querySelectorAll(selector)].map((f) => f.textContent);
/** D251: what a week's day says: its date and line, its short places with their times, who is out. */
const said = (day) => ({ head: day.querySelector('.day-head').textContent, rooms: facts(day, '.day-room'), out: day.querySelector('.day-out')?.textContent ?? '' });
const gymCover = (id, teacherId) => ({ id, teacherId, programId: 'p-gym', date: SATURDAY, start: '09:00', end: '12:00' });

afterEach(() => {
    clearPage();
});

describe('SHOW-119 a day with a special program on the Week and Month', () => {
    test('SHOW-119 SHOW-211 D251 a closed Saturday with the gym short is a full column on the closed well: "Closed day · 1 special program short", the gym listed with its time', () => {
        const sat = tile(render(), SATURDAY);
        expect(said(sat)).toEqual({ head: 'Sat 12 · Closed day · 1 special program short', rooms: ['Saturday Family Gym 9 AM–12 PM'], out: 'No one out' });
        expect(sat.className).toBe('day kv-card kv-focus day_short kv-mark-closed');
        expect(sat.getAttribute('aria-label')).toBe('Sat, Dec 12: Closed day, 1 special program short. Short: Saturday Family Gym, 9:00 AM to 12:00 PM. No one out. Open this day');
    });

    test('SHOW-119 covered, it is a closed day with its program, fully staffed, on the well; with none, a thin "Closed" column', () => {
        const sat = tile(render({ covers: [gymCover('c1', 't-ana'), gymCover('c2', 't-ben')] }), SATURDAY);
        expect(said(sat)).toEqual({ head: 'Sat 12 · Closed day · 1 special program · Fully staffed', rooms: [], out: 'No one out' });
        expect(sat.className).toBe('day kv-card kv-focus kv-mark-closed');
        const sunday = tile(render(), '2026-12-13');
        expect([said(sunday).head, sunday.className]).toEqual(['Sun 13Closed', 'day kv-card kv-focus day_closed kv-mark-closed']);
    });

    test('SHOW-119 an open day with its program short names it as a room short is named', () => {
        const mon = tile(render(), MONDAY);
        expect(said(mon)).toEqual({ head: 'Mon 7 · 1 special program short', rooms: ['After-School Club 3:30–6 PM'], out: 'No one out' });
        expect(mon.getAttribute('aria-label')).toMatch(/^Mon, Dec 7, Today: 1 special program short\. Short: After-School Club, 3:30 PM to 6:00 PM\./);
    });

    test('SHOW-131 a weekday column says the rooms and the special programs short apart, in the center\'s words', () => {
        const both = tile(render({ absences: [{ id: 'a1', teacherId: 't-ben', date: MONDAY, start: null, end: null }] }), MONDAY);
        expect(said(both).head).toBe('Mon 7 · 1 room and 1 special program short');
        const renamed = tile(render({ words: { program: 'event', programs: 'events', room: 'class', rooms: 'classes' } }), MONDAY);
        expect(said(renamed).head).toBe('Mon 7 · 1 event short');
    });

    test('SHOW-119 the month says the same in short: the program counted, and how many are short, before a special day\'s name', () => {
        const el = render({ center: { ...programCenter().center, specialDays: [{ id: 's1', date: MONDAY, label: 'Picture day', roomIds: [] }] } }, 'month');
        const sat = tile(el, SATURDAY, '.month .cell');
        expect(facts(sat, '.cell-fact')).toEqual(['1 special program', '1 short']);
        expect(sat.className).not.toContain('kv-mark-under');
        expect(sat.className).toContain('kv-mark-closed');
        expect(facts(tile(el, MONDAY, '.month .cell'), '.cell-fact')).toEqual(['1 short', '1 special program', 'Picture day']);
        const renamed = render({ words: { program: 'event', programs: 'events' } }, 'month');
        expect(facts(tile(renamed, SATURDAY, '.month .cell'), '.cell-fact')[0]).toBe('1 event');
    });
});
