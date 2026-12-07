import { createElement } from 'lwc';
import KvellPrintPlan from 'c/kvellPrintPlan';
import { programCenter, MONDAY, SATURDAY } from '../../../../../../preview/testCenters';

// Special programs (D106) on paper: their own page like a room; on a closed day only they print.

function render(data, today, which) {
    const el = createElement('c-kvell-print-plan', { is: KvellPrintPlan });
    Object.assign(el, { data, today });
    if (which) el.which = which;
    document.body.appendChild(el);
    return el;
}

const rooms = (el) => [...el.shadowRoot.querySelectorAll('section.room')];
const rows = (room) => [...room.querySelectorAll('tbody tr')].map((tr) => [...tr.children].map((c) => c.textContent));

afterEach(() => {
    while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
});

describe('special programs in the daily plan', () => {
    test('SHOW-123 a special program prints as its own page after the rooms, saying what it is, where, its need and hours, with who covers it', () => {
        const data = programCenter({ covers: [{ id: 'c1', teacherId: 't-cara', programId: 'p-club', date: MONDAY, start: '15:30', end: '18:00' }] });
        const el = render(data, MONDAY);
        const pages = rooms(el);
        expect(pages.map((p) => p.querySelector('h2').textContent)).toEqual(['Toddlers', 'Pre-K', 'After-School Club']);
        const club = pages[2];
        expect(club.querySelector('[data-what="program"]').textContent).toBe('Special program in Pre-K');
        expect(club.querySelector('.needs:not([data-what])').textContent).toBe('Needs 2, 3:30 PM to 6:00 PM');
        expect(rows(club)).toEqual([['3:30 PM to 6:00 PM', '1 of 2 (1 under)', 'Cara Float (cover)']]);
        // A room's page has no program line.
        expect(pages[0].querySelector('[data-what]')).toBeNull();
        const changed = render(data, MONDAY, 'changed');
        expect(changed.shadowRoot.querySelector('.scope').textContent).toBe('Only rooms with changes or covers: 1 of 2 rooms and 1 special program');
    });

    test('SHOW-123 on a closed day with a special program running only the program prints, under the closed-day sentence, and the day summary says it', () => {
        const data = programCenter({ covers: [{ id: 'c2', teacherId: 't-ana', programId: 'p-gym', date: SATURDAY, start: '09:00', end: '12:00' }] });
        const el = render(data, SATURDAY);
        expect(rooms(el).map((p) => p.querySelector('h2').textContent)).toEqual(['Saturday Family Gym']);
        expect(el.shadowRoot.querySelector('[data-note="programs-only"]').textContent).toBe("Saturday, December 12 is a closed day. The center doesn't open on Saturdays. Saturday Family Gym runs today in the Gym, 9:00 AM to 12:00 PM.");
        expect(el.shadowRoot.querySelector('.note')).toBeNull();
        expect(rows(rooms(el)[0])).toEqual([['9:00 AM to 12:00 PM', '1 of 2 (1 under)', 'Ana Example (cover)']]);
        const summary = render(data, SATURDAY, 'summary');
        expect(summary.shadowRoot.querySelector('[data-note="programs-only"]').textContent).toContain('Saturday Family Gym runs today in the Gym');
        expect([...summary.shadowRoot.querySelectorAll('.day-rooms tbody th')].map((th) => th.textContent)).toEqual(['Saturday Family Gym']);
    });
});
