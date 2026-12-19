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
const facts = (day, selector = '.day-fact') => [...day.querySelectorAll(selector)].map((f) => f.textContent);
const gymCover = (id, teacherId) => ({ id, teacherId, programId: 'p-gym', date: SATURDAY, start: '09:00', end: '12:00' });

afterEach(() => {
    clearPage();
});

describe('SHOW-119 a day with a special program on the Week and Month', () => {
    test('SHOW-119 SHOW-211 a closed Saturday with the gym short says "Closed day", "1 special program", "1 under", keeps its closed well with the stripe beside "1 under", and its panel lists the gym with its time', async () => {
        const el = render();
        const sat = tile(el, SATURDAY);
        expect(facts(sat)).toEqual(['Closed day', '1 special program', '1 under']);
        // SHOW-211 (D222): the stripe small beside "1 under", the gym in the panel once the day is chosen.
        expect(sat.querySelector('.fact-mark').className).toBe('fact-mark kv-mark-under');
        expect(sat.className).toBe('day kv-target kv-focus kv-mark-closed');
        expect(sat.querySelector('.day-room')).toBeNull();
        sat.click();
        await Promise.resolve();
        expect([...el.shadowRoot.querySelectorAll('.short-rooms li')].map((li) => [li.querySelector('b').textContent, li.querySelector('.kv-label').textContent])).toEqual([['Saturday Family Gym', '9:00 AM to 12:00 PM']]);
        expect(sat.getAttribute('aria-label')).toBe('Sat, Dec 12: closed day. 1 special program, 1 under. Under: Saturday Family Gym, 9:00 AM to 12:00 PM');
    });

    test('SHOW-119 covered, it is a closed day with its program, quiet grey; with none, "Closed day" alone as before', () => {
        const sat = tile(render({ covers: [gymCover('c1', 't-ana'), gymCover('c2', 't-ben')] }), SATURDAY);
        expect(facts(sat)).toEqual(['Closed day', '1 special program']);
        expect(sat.className).toContain('kv-mark-closed');
        expect(sat.querySelector('.day-room')).toBeNull();
        expect(sat.getAttribute('aria-label')).toMatch(/: closed day\. 1 special program, Fully staffed$/);
        const sunday = tile(render(), '2026-12-13');
        expect(facts(sunday)).toEqual(['Closed day']);
    });

    test('SHOW-119 an open day with a program adds "1 special program"; its count under holds the program when it is short', () => {
        const mon = tile(render(), MONDAY);
        expect(facts(mon)).toEqual(['1 under', '1 special program']);
        expect(mon.querySelector('.fact-mark').className).toBe('fact-mark kv-mark-under');
        expect(mon.getAttribute('aria-label')).toMatch(/^Mon, Dec 7, Today: 1 special program under\. 1 special program\. Under: After-School Club/);
    });

    test('SHOW-131 a weekday tile says the rooms and the special programs under apart, in the center\'s words', () => {
        expect(tile(render(), MONDAY).getAttribute('aria-label')).toMatch(/Today: 1 special program under\. /);
        const both = tile(render({ absences: [{ id: 'a1', teacherId: 't-ben', date: MONDAY, start: null, end: null }] }), MONDAY);
        expect(both.getAttribute('aria-label')).toMatch(/Today: 1 room and 1 special program under, 1 teacher absent\. /);
        const renamed = tile(render({ words: { program: 'event', programs: 'events', room: 'class', rooms: 'classes' } }), MONDAY);
        expect(renamed.getAttribute('aria-label')).toMatch(/Today: 1 event under\. 1 event\. /);
    });

    test('SHOW-119 the month says the same in short: the program counted, and how many are short, before a special day\'s name', () => {
        const el = render({ center: { ...programCenter().center, specialDays: [{ id: 's1', date: MONDAY, label: 'Picture day', roomIds: [] }] } }, 'month');
        const sat = tile(el, SATURDAY, '.month .cell');
        expect(facts(sat, '.cell-fact')).toEqual(['1 special program', '1 under']);
        expect(sat.className).toContain('kv-mark-under');
        expect(facts(tile(el, MONDAY, '.month .cell'), '.cell-fact')).toEqual(['1 under', '1 special program', 'Picture day']);
        const renamed = render({ words: { program: 'event', programs: 'events' } }, 'month');
        expect(facts(tile(renamed, SATURDAY, '.month .cell'), '.cell-fact')[0]).toBe('1 event');
    });
});
