import { createElement } from 'lwc';
import KvellHome from 'c/kvellHome';
import { smallCenter, MONDAY, TUESDAY } from '../../../../../../preview/testCenters';

function render(data, today = MONDAY) {
    const el = createElement('c-kvell-home', { is: KvellHome });
    el.data = data;
    el.today = today;
    document.body.appendChild(el);
    return el;
}

const all = (el, selector) => [...el.shadowRoot.querySelectorAll(selector)];
const card = (el, name) => el.shadowRoot.querySelector(`[data-card="${name}"]`);
const absent = (teacherId, start, end, extra = {}) => ({ id: `a-${teacherId}-${start}`, teacherId, date: MONDAY, start, end, ...extra });
const opened = (el) => {
    const handler = jest.fn();
    el.addEventListener('openday', handler);
    return handler;
};

afterEach(() => {
    while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
});

describe('round-up home', () => {
    test('SHOW-17 today\'s rooms that need a look, rooms under first, each a track in the grid\'s marks', () => {
        const data = smallCenter({ absences: [absent('t-ben', '09:00', '11:00'), absent('t-dov', '13:00', '14:00')],
            covers: [{ id: 'c1', teacherId: 't-cara', roomId: 'r-pre', date: MONDAY, start: '13:00', end: '14:00' }] });
        const el = render(data);
        const rows = all(el, '[data-card="look"] .rows .row');
        expect(rows.map((r) => r.querySelector('.row-name').textContent)).toEqual(['Toddlers', 'Pre-K']);
        const under = rows[0].querySelector('button.mark_under');
        expect(under.getAttribute('aria-label')).toBe('Toddlers: 1 under, 9:00 AM to 11:00 AM. Assign cover.');
        expect(under.style.left).toBe(`${(120 * 100) / 660}%`);
        const nolead = rows[1].querySelector('button.mark_nolead');
        expect(nolead.getAttribute('aria-label')).toBe('Pre-K: no lead, 1:00 PM to 2:00 PM. Assign cover.');
        expect(all(el, '.scale-mark').map((m) => m.textContent)).toEqual(['8 AM', '10 AM', '12 PM', '2 PM', '4 PM']);
    });

    test('SHOW-17 choosing a mark opens Assign cover for that stretch; choosing the room opens its day', () => {
        const el = render(smallCenter({ absences: [absent('t-ben', '09:00', '11:00')] }));
        const handler = opened(el);
        el.shadowRoot.querySelector('button.mark_under').click();
        expect(handler.mock.calls[0][0].detail).toEqual({ date: MONDAY, roomId: 'r-tod', start: '09:00', end: '11:00' });
        el.shadowRoot.querySelector('[data-card="look"] .row-name').click();
        expect(handler.mock.calls[1][0].detail).toEqual({ date: MONDAY, roomId: 'r-tod' });
    });

    test('SHOW-17 a need that can\'t be worked out is shown, with nothing to assign; a day with no problems says so with a check', () => {
        const unknown = smallCenter();
        unknown.rooms = unknown.rooms.map((r) => (r.id === 'r-pre' ? { ...r, ageGroupIds: [] } : r));
        const el = render(unknown);
        const mark = el.shadowRoot.querySelector('.mark_unknown');
        expect([mark.tagName, mark.getAttribute('aria-label')]).toEqual(['SPAN', 'Pre-K: need unknown, 7:00 AM to 6:00 PM']);
        const fine = render(smallCenter());
        expect(card(fine, 'look').querySelector('.clear').textContent).toBe('✓');
        expect(card(fine, 'look').querySelectorAll('.rows .row')).toHaveLength(0);
    });

    test('SHOW-18 ACCESS-7 who is absent and who is covering today, with their stretch, never the reason (D25)', () => {
        const data = smallCenter({
            absences: [absent('t-ben', null, null, { reason: 'PRIVATE-REASON' }), absent('t-gone', null, null)],
            covers: [{ id: 'c1', teacherId: 't-cara', roomId: 'r-tod', date: MONDAY, start: '09:00', end: '10:00' }]
        });
        data.teachers = [...data.teachers, { id: 't-gone', name: 'Gone Away', role: 'assistant', active: false }];
        const el = render(data);
        expect(all(el, '[data-card="out"] .row').map((r) => r.getAttribute('aria-label'))).toEqual(['Ben Sample: absent, 7:00 AM to 6:00 PM']);
        const cover = card(el, 'covers').querySelector('.row');
        expect([cover.getAttribute('aria-label'), cover.querySelector('.row-where').textContent]).toEqual(['Cara Float covering Toddlers, 9:00 AM to 10:00 AM', 'Toddlers']);
        expect(el.shadowRoot.innerHTML).not.toContain('PRIVATE-REASON');
    });

    test('SHOW-19 this week, Monday to Sunday: today marked, each day a strip of its rooms, closed days dashed; choosing a day opens it', () => {
        const el = render(smallCenter({ absences: [absent('t-ben', '09:00', '11:00')] }));
        const days = all(el, '.week .day');
        expect(days.map((d) => d.querySelector('.day-name').textContent)).toEqual(['Mon 7', 'Tue 8', 'Wed 9', 'Thu 10', 'Fri 11', 'Sat 12', 'Sun 13']);
        expect(days[0].className).toBe('day day_today');
        expect(days[5].className).toBe('day day_closed');
        expect([...days[0].querySelectorAll('.tile')].map((t) => t.className)).toEqual(['tile tile_under', 'tile']);
        expect(days[0].getAttribute('aria-label')).toBe('Monday, December 7: 1 room under, 0 with no lead');
        const handler = opened(el);
        days[1].click();
        expect(handler.mock.calls[0][0].detail).toEqual({ date: TUESDAY });
    });

    test('SHOW-19 this month as a calendar, each day shaded by rooms under; days not loaded yet are dashed', () => {
        const data = { ...smallCenter({ absences: [absent('t-ben', '09:00', '11:00'), absent('t-ana', '09:00', '11:00')] }), range: { from: '2026-12-02', to: '2026-12-09' } };
        const el = render(data);
        expect(card(el, 'month').querySelector('.month-label').textContent).toBe('December 2026');
        const cells = all(el, '.month .cell');
        expect(cells).toHaveLength(35);
        const byDate = (date) => cells.find((c) => c.dataset.date === date);
        expect(byDate('2026-11-30').className).toBe('cell cell_outside');
        expect(byDate('2026-12-01').getAttribute('aria-label')).toBe('Tuesday, December 1: not loaded yet');
        expect(byDate('2026-12-05').className).toBe('cell cell_closed');
        const today = byDate(MONDAY);
        expect([today.className, today.querySelector('.cell-count').textContent]).toEqual(['cell cell_under cell_today', '1']);
        expect(all(el, '.week .day')[3].className).toBe('day day_unknown');
        const handler = opened(el);
        byDate('2026-12-08').click();
        expect(handler.mock.calls[0][0].detail).toEqual({ date: '2026-12-08' });
    });

    test('SHOW-19 a day with three or more rooms under is drawn heavier', () => {
        const data = smallCenter({ absences: [absent('t-ben', '09:00', '11:00'), absent('t-dov', '09:00', '11:00')] });
        data.rooms = [...data.rooms, { id: 'r-x', name: 'Extra', displayOrder: 3, active: true, childCount: 4, ageGroupIds: ['tod'] }];
        const cell = all(render(data), '.month .cell').find((c) => c.dataset.date === MONDAY);
        expect(cell.className).toBe('cell cell_under cell_heavy cell_today');
    });

    test('SHOW-20 every room and every teacher scheduled today as small marks, names and status on hover', () => {
        const data = smallCenter({
            absences: [absent('t-ana', '09:00', '10:00')],
            covers: [{ id: 'c1', teacherId: 't-cara', roomId: 'r-tod', date: MONDAY, start: '09:00', end: '10:00' }],
            center: { openTime: '07:00', closeTime: '18:00', openWeekdays: [1, 2, 3, 4, 5], specialDays: [{ id: 's1', date: MONDAY, closed: true, roomIds: ['r-pre'] }] }
        });
        const el = render(data);
        expect(all(el, '.room-tiles .tile').map((t) => [t.textContent, t.className, t.getAttribute('aria-label')])).toEqual([
            ['Toddlers', 'tile tile_nolead', 'Toddlers: no lead at some point. Open the day.'],
            ['Pre-K', 'tile tile_closed', 'Pre-K: closed today. Open the day.']
        ]);
        expect(all(el, '.dots .dot').map((d) => [d.className, d.getAttribute('aria-label')])).toEqual([
            ['dot dot_away', 'Ana Example: absent'],
            ['dot', 'Ben Sample: working'],
            ['dot dot_cover', 'Cara Float: covering'],
            ['dot dot_idle', 'Dov Test: not working today']
        ]);
        const handler = opened(el);
        el.shadowRoot.querySelector('.room-tiles .tile').click();
        expect(handler.mock.calls[0][0].detail).toEqual({ date: MONDAY, roomId: 'r-tod' });
    });

    test('a room whose need can\'t be worked out shows as such among the rooms', () => {
        const data = smallCenter();
        data.rooms = data.rooms.map((r) => (r.id === 'r-pre' ? { ...r, ageGroupIds: [] } : r));
        expect(all(render(data), '.room-tiles .tile').map((t) => t.className)).toEqual(['tile', 'tile tile_unknown']);
    });

    test('a closed day says so; a day not loaded says Loading; nothing shows without data', () => {
        const closed = render(smallCenter(), '2026-12-12');
        expect(closed.shadowRoot.querySelector('.closed').textContent).toBe('Closed day today.');
        const notLoaded = render({ ...smallCenter(), range: { from: TUESDAY, to: TUESDAY } });
        expect(notLoaded.shadowRoot.querySelector('.closed').textContent).toBe('Loading…');
        const empty = createElement('c-kvell-home', { is: KvellHome });
        document.body.appendChild(empty);
        expect(empty.shadowRoot.querySelector('.home')).toBeNull();
        expect([empty.data, empty.today]).toEqual([undefined, undefined]);
    });

    test('names missing or blank read as (no name), and the center\'s words are used', () => {
        const data = smallCenter({ absences: [absent('t-ben', '09:00', '11:00')] });
        data.teachers = data.teachers.map((t) => (t.id === 't-ben' ? { ...t, name: ' ' } : t));
        data.rooms = data.rooms.map((r) => (r.id === 'r-tod' ? { ...r, name: undefined } : r));
        data.words = { absent: 'away', rooms: 'classes', under: 'short' };
        const el = render(data);
        expect(card(el, 'out').querySelector('h2').textContent).toBe('Away today');
        expect(card(el, 'rooms').querySelector('h2').textContent).toBe('Classes');
        expect(card(el, 'out').querySelector('.row-name').textContent).toBe('(no name)');
        expect(el.shadowRoot.querySelector('button.mark_under').getAttribute('aria-label')).toBe('(no name): 1 short, 9:00 AM to 11:00 AM. Assign cover.');
        const noLists = { ...smallCenter(), rooms: undefined, teachers: undefined };
        expect(all(render(noLists), '.room-tiles .tile')).toHaveLength(0);
    });

    test('rooms with no display order sort by name; under, then unknown, then no lead', () => {
        const data = smallCenter({ absences: [absent('t-ana', '09:00', '10:00')],
            covers: [{ id: 'c1', teacherId: 't-cara', roomId: 'r-tod', date: MONDAY, start: '09:00', end: '10:00' }] });
        data.rooms = [
            ...data.rooms.map((r) => ({ ...r, displayOrder: undefined })),
            { id: 'r-a', name: 'Annex', active: true, childCount: 4, ageGroupIds: [] },
            { id: 'r-b', name: 'Bigger', active: true, childCount: 8, ageGroupIds: ['tod'] }
        ];
        const el = render(data);
        expect(all(el, '[data-card="look"] .rows .row-name').map((n) => n.textContent)).toEqual(['Bigger', 'Annex', 'Toddlers']);
        expect(all(el, '.room-tiles .tile').map((t) => t.textContent)).toEqual(['Annex', 'Bigger', 'Pre-K', 'Toddlers']);
    });
});
