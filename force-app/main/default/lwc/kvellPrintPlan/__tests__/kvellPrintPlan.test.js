import { createElement } from 'lwc';
import KvellPrintPlan from 'c/kvellPrintPlan';
import { smallCenter, leadCenter, MONDAY, TUESDAY } from '../../../../../../preview/testCenters';

function render(data, today = MONDAY) {
    const el = createElement('c-kvell-print-plan', { is: KvellPrintPlan });
    el.data = data;
    el.today = today;
    document.body.appendChild(el);
    return el;
}

const rooms = (el) => [...el.shadowRoot.querySelectorAll('section.room')];
const text = (node, selector) => (node.shadowRoot ?? node).querySelector(selector)?.textContent ?? null;
const rows = (room) => [...room.querySelectorAll('tbody tr')].map((tr) => [...tr.children].map((c) => c.textContent));
const absent = (teacherId, start, end, extra = {}) => ({ id: `a-${teacherId}-${start}`, teacherId, date: MONDAY, start, end, ...extra });

afterEach(() => {
    while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
});

describe('printed daily plan', () => {
    test('SETUP-9 each room in display order, one to a page: what it needs, its stretches with counts and who is in it, a cover marked beside its name', () => {
        const data = smallCenter({
            absences: [absent('t-ben', '09:00', '11:00')],
            covers: [{ id: 'c1', teacherId: 't-cara', roomId: 'r-tod', date: MONDAY, start: '10:00', end: '11:00' }]
        });
        data.center = { ...data.center, name: 'Maple Street Early Learning' };
        data.rooms = [...data.rooms].reverse();
        const el = render(data);
        const [tod, pre] = rooms(el);
        expect(rooms(el).map((r) => r.dataset.roomId)).toEqual(['r-tod', 'r-pre']);
        expect(text(tod, '.center')).toBe('Maple Street Early Learning · Monday, December 7, 2026');
        expect(text(tod, 'h2')).toBe('Toddlers');
        expect(text(tod, '.needs')).toBe('Needs 2, 1 at nap, open 7:00 AM to 6:00 PM');
        expect([...tod.querySelectorAll('thead th')].map((th) => [th.textContent, th.getAttribute('scope')])).toEqual([
            ['Time', 'col'], ['Count', 'col'], ['Teachers', 'col']
        ]);
        expect(rows(tod)).toEqual([
            ['7:00 AM to 9:00 AM', '2 of 2', 'Ana Example, Ben Sample'],
            ['9:00 AM to 10:00 AM', '1 of 2 (1 under)', 'Ana Example'],
            ['10:00 AM to 11:00 AM', '2 of 2', 'Ana Example, Cara Float (cover)'],
            ['11:00 AM to 12:30 PM', '2 of 2', 'Ana Example, Ben Sample'],
            ['12:30 PM to 2:30 PM', '2 of 1', 'Ana Example, Ben Sample'],
            ['2:30 PM to 6:00 PM', '2 of 2', 'Ana Example, Ben Sample']
        ]);
        expect(tod.querySelectorAll('tbody th[scope="row"]')).toHaveLength(6);
        expect([...tod.querySelectorAll('tbody tr')].map((tr) => tr.className)).toEqual(['', 'problem', '', '', '', '']);
        // U19: no separate list repeating the "(cover)" marks; titled, each room a heading, each table captioned.
        expect(el.shadowRoot.querySelector('.covers')).toBeNull();
        expect(text(el, 'h1')).toBe('Daily plan · Monday, December 7');
        expect(tod.getAttribute('aria-labelledby')).toBe(tod.querySelector('h2').id);
        expect([text(tod, 'caption'), tod.querySelector('caption').className]).toEqual(['Toddlers, Monday, December 7, 2026', 'sr']);
        expect(rows(pre)).toEqual([['7:00 AM to 6:00 PM', '1 of 1', 'Dov Test']]);
        const css = require('fs').readFileSync(require('path').join(__dirname, '..', 'kvellPrintPlan.css'), 'utf8');
        // U15: Letter pages with margins, each room after the first on a new page, the same columns in every room.
        expect(css).toMatch(/@page \{\s*size: letter;\s*margin: 0\.5in;/);
        expect(css).toMatch(/\.room \+ \.room \{\s*break-before: page;/);
        expect(css).toMatch(/\.stretches \{[^}]*table-layout: fixed;/);
        expect([...tod.querySelectorAll('col')].map((c) => c.className)).toEqual(['col-time', 'col-count', '']);
    });

    test('SETUP-10 never an absence reason or a request\'s text', () => {
        const data = smallCenter({ absences: [absent('t-ben', '09:00', '11:00', { reason: 'PRIVATE-REASON' })] });
        data.requests = [{ id: 'q1', teacherId: 't-ben', status: 'new', text: 'PRIVATE-REQUEST', startDate: MONDAY, endDate: MONDAY }];
        const el = render(data);
        expect(el.shadowRoot.innerHTML).not.toContain('PRIVATE');
        expect(rooms(el)).toHaveLength(2);
    });

    test('SETUP-9 the center\'s words, no lead and unknown needs in words, a room closed by a special day, blank names', () => {
        const data = leadCenter({ absences: [absent('t-ana', '09:00', '10:00')] });
        data.words = { teachers: 'staff', under: 'short', lead: 'head teacher', cover: 'sub', closedDay: 'snow day' };
        data.rooms = [
            ...data.rooms.map((r) => (r.id === 'r-pre' ? { ...r, childCount: -1, name: ' ' } : r)),
            { id: 'r-shut', name: 'Shut', displayOrder: 3, active: true, childCount: 4, ageGroupIds: ['tod'] },
            { id: 'r-old', name: 'Old room', displayOrder: 4, active: false, childCount: 4, ageGroupIds: ['tod'] }
        ];
        data.center = { ...data.center, specialDays: [{ id: 's1', date: MONDAY, closed: true, roomIds: ['r-shut'] }] };
        data.teachers = data.teachers.map((t) => (t.id === 't-ben' ? { ...t, name: undefined } : t));
        data.teachers = [...data.teachers, { id: 't-eve', name: 'Eve Spare', role: 'float', active: true }];
        data.covers = [
            { id: 'c3', teacherId: 't-eve', roomId: 'r-tod', date: MONDAY, start: '16:00', end: '16:30' },
            { id: 'c2', teacherId: 't-cara', roomId: 'r-tod', date: MONDAY, start: '16:00', end: '16:30' },
            { id: 'c1', teacherId: 't-cara', roomId: 'r-tod', date: MONDAY, start: '09:00', end: '09:30' }
        ];
        const el = render(data);
        const [tod, pre, shut] = rooms(el);
        expect(rooms(el)).toHaveLength(3);
        expect(text(tod, 'thead th:last-child')).toBe('Staff');
        expect(rows(tod).slice(0, 3)).toEqual([
            ['7:00 AM to 9:00 AM', '2 of 2', '(no name), Ana Example'],
            ['9:00 AM to 9:30 AM', '2 of 2, no head teacher', '(no name), Cara Float (sub)'],
            ['9:30 AM to 10:00 AM', '1 of 2 (1 short), no head teacher', '(no name)']
        ]);
        expect(text(pre, 'h2')).toBe('(no name)');
        expect(text(pre, '.needs')).toBe('Needs ?, open 7:00 AM to 6:00 PM');
        expect(rows(pre)).toEqual([['7:00 AM to 6:00 PM', "1 of ?, need can't be worked out", 'Dov Test']]);
        expect(pre.querySelector('tbody tr').className).toBe('problem');
        expect([text(shut, 'h2'), text(shut, '.needs'), shut.querySelector('table')]).toEqual(['Shut', 'Closed today', null]);
    });

    test('SETUP-9 a room with nobody needed, nobody in it; a room with no order sorts by name', () => {
        const data = smallCenter();
        data.rooms = [
            { id: 'r-b', name: 'Bees', active: true, childCount: 0, ageGroupIds: ['tod'] },
            { id: 'r-a', name: 'Ants', active: true, childCount: 4, ageGroupIds: ['tod'] }
        ];
        const el = render(data);
        const [ants, bees] = rooms(el);
        expect([text(ants, 'h2'), text(bees, 'h2')]).toEqual(['Ants', 'Bees']);
        expect(rows(ants)).toEqual([['7:00 AM to 6:00 PM', '0 of 1 (1 under)', 'Nobody']]);
        expect(text(bees, '.needs')).toBe('Needs no teachers, open 7:00 AM to 6:00 PM');
        expect(rows(bees)).toEqual([['7:00 AM to 6:00 PM', 'Nobody needed', 'Nobody']]);
    });

    test('SETUP-9 a closed day, a day not loaded, no rooms, and no data each say so plainly', () => {
        const closed = render({ ...smallCenter(), words: { closedDay: 'snow day' } }, '2026-12-12');
        expect([text(closed, 'h1'), text(closed, '.big'), text(closed, '.note'), rooms(closed).length]).toEqual(['Daily plan · Saturday, December 12', 'Saturday, December 12, 2026', 'Snow day today.', 0]);
        expect(closed.shadowRoot.querySelector('.page-head .center')).toBeNull();
        const notLoaded = render({ ...smallCenter(), range: { from: TUESDAY, to: TUESDAY } });
        expect(text(notLoaded, '.note')).toBe("Today's records aren't loaded yet.");
        const early = render({ ...smallCenter(), range: { from: '2026-12-01', to: '2026-12-06' } });
        expect(text(early, '.note')).toBe("Today's records aren't loaded yet.");
        const held = render({ ...smallCenter(), range: { from: MONDAY, to: MONDAY } });
        expect(rooms(held)).toHaveLength(2);
        const none = render({ ...smallCenter(), rooms: undefined, teachers: undefined, center: { name: 'Hill', openWeekdays: [1] } });
        expect([text(none, '.center'), text(none, '.note')]).toEqual(['Hill', 'No rooms to plan.']);
        const empty = createElement('c-kvell-print-plan', { is: KvellPrintPlan });
        document.body.appendChild(empty);
        expect(empty.shadowRoot.querySelector('article')).toBeNull();
    });
});
