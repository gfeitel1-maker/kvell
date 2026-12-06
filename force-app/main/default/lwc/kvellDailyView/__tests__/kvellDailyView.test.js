import { createElement } from 'lwc';
import KvellDailyView from 'c/kvellDailyView';
import { planDay } from 'c/coverageRules';

import { smallCenter as data, MONDAY } from '../../../../../../preview/testCenters';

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
const column = (el, roomId) => el.shadowRoot.querySelector(`.column[data-room-id="${roomId}"]`);
const head = (el, roomId) => el.shadowRoot.querySelector(`.room-head[data-room-id="${roomId}"]`);
const texts = (nodes) => nodes.map((n) => n.textContent.trim());
const itemsOf = (el, roomId) => [...column(el, roomId).querySelectorAll('.item')].map((i) => ({
    teacherId: i.dataset.teacherId,
    label: i.textContent.trim(),
    aria: i.getAttribute('aria-label'),
    className: i.className
}));
const bandsOf = (el, roomId) => [...column(el, roomId).querySelectorAll('.band')];
const absent = (teacherId, start, end, extra = {}) => ({ id: `a-${teacherId}-${start}`, teacherId, date: MONDAY, start, end, ...extra });
const block = (id, teacherId, kind, start, end, roomId) => ({ id, teacherId, kind, roomId, weekday: 1, start, end });

afterEach(() => {
    while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
});

describe('daily view', () => {
    test('SHOW-3 rooms run across the top in display order with what each needs; time down the left (D31)', () => {
        const el = render(data());
        expect(texts(all(el, '.room-name'))).toEqual(['Toddlers', 'Pre-K']);
        const hours = texts(all(el, '.hour'));
        expect([hours[0], hours[hours.length - 1]]).toEqual(['7 AM', '5 PM']);
        expect(texts(all(el, '.room-needs'))).toEqual(['Needs 1 to 2', 'Needs 1']);
    });

    test('SHOW-3 SHOW-14 each of a room\'s teachers keeps their own lane, named at the top with their role, lead first', () => {
        const input = data();
        input.teachers = [...input.teachers].reverse();
        const el = render(input);
        expect(texts([...head(el, 'r-tod').querySelectorAll('.lane-person')])).toEqual(['Ana Example', 'Ben Sample']);
        expect(texts([...head(el, 'r-tod').querySelectorAll('.lane-role')])).toEqual(['Lead', 'Assistant']);
        expect(head(el, 'r-tod').querySelector('.lane-names').style.gridTemplateColumns).toBe('repeat(2, minmax(0, 1fr))');
        const items = [...column(el, 'r-tod').querySelectorAll('.item')];
        expect(items.map((i) => [i.style.left, i.style.width])).toEqual([['0%', '50%'], ['50%', '50%']]);
        expect(itemsOf(el, 'r-tod').map((i) => [i.label, i.aria])).toEqual([
            ['Ana Example', 'Ana Example: lead, here, 7:00 AM to 6:00 PM'],
            ['Ben Sample', 'Ben Sample: assistant, here, 7:00 AM to 6:00 PM']
        ]);
    });

    test('SHOW-3 a cover shows in its room tinted, and in the teacher\'s own room as time away', () => {
        const el = render(data({ covers: [
            { id: 'c1', teacherId: 't-cara', roomId: 'r-pre', date: MONDAY, start: '09:00', end: '10:00' },
            { id: 'c2', teacherId: 't-ben', roomId: 'r-pre', date: MONDAY, start: '13:00', end: '14:00' }
        ] }));
        expect(texts([...head(el, 'r-pre').querySelectorAll('.lane-person')])).toEqual(['Dov Test', 'Cara Float', 'Ben Sample']);
        const cara = itemsOf(el, 'r-pre').find((i) => i.teacherId === 't-cara');
        expect(cara).toMatchObject({ label: 'Cara Float', aria: 'Cara Float: covering here, 9:00 AM to 10:00 AM' });
        expect(cara.className).toContain('item_cover');
        const benAway = itemsOf(el, 'r-tod').find((i) => i.aria === 'Ben Sample: covering Pre-K, 1:00 PM to 2:00 PM');
        expect([benAway.label, benAway.className]).toEqual(['', 'item item_away']);
    });

    test('SHOW-14 ACCESS-7 time away is grey shading with no words; hover says why, never the reason (D25, D63)', () => {
        const input = data({ absences: [absent('t-ben', '09:00', '11:00', { reason: 'PRIVATE-REASON' })] });
        input.usualBlocks = [...input.usualBlocks, block('b5', 't-ana', 'break', '10:00', '10:30'), block('b6', 't-ana', 'planning', '15:00', '16:00')];
        const el = render(input);
        const away = itemsOf(el, 'r-tod').filter((i) => i.className.includes('item_away'));
        expect(away.map((i) => i.label)).toEqual(['', '', '']);
        expect(away.map((i) => i.aria)).toEqual(expect.arrayContaining([
            'Ana Example: on break, 10:00 AM to 10:30 AM',
            'Ana Example: planning time, 3:00 PM to 4:00 PM',
            'Ben Sample: absent, 9:00 AM to 11:00 AM'
        ]));
        const ben = column(el, 'r-tod').querySelector('.item_away[data-teacher-id="t-ben"]');
        expect([ben.getAttribute('role'), ben.getAttribute('title')]).toEqual(['note', 'Ben Sample: absent, 9:00 AM to 11:00 AM']);
        expect(el.shadowRoot.innerHTML).not.toContain('PRIVATE-REASON');
    });

    test('SHOW-14 time away is read for the part of the day drawn, and says where a teacher went', () => {
        const input = data({ absences: [absent('t-ben', null, null)] });
        input.usualBlocks = [
            block('b1', 't-ana', 'room', '07:00', '15:00', 'r-tod'),
            block('b1b', 't-ana', 'room', '15:00', '16:00', 'r-pre'),
            block('b1c', 't-ana', 'onShift', '16:00', '18:00'),
            ...input.usualBlocks.slice(1)
        ];
        const el = render(input);
        expect(itemsOf(el, 'r-tod').map((i) => i.aria)).toEqual([
            'Ana Example: lead, here, 7:00 AM to 3:00 PM',
            'Ana Example: in Pre-K, 3:00 PM to 4:00 PM',
            'Ana Example: on shift, not in a room, 4:00 PM to 6:00 PM',
            'Ben Sample: absent, 7:00 AM to 6:00 PM'
        ]);
        expect(itemsOf(el, 'r-pre').filter((i) => i.teacherId === 't-ana').map((i) => i.label)).toEqual(['Ana Example']);
    });

    test('SHOW-4 an under stretch is a striped blue band; hover and screen readers say how many, and it opens Assign cover', () => {
        const el = render(data({ absences: [absent('t-ben', '09:00', '11:00')] }));
        const [band] = bandsOf(el, 'r-tod');
        expect([band.tagName, band.textContent, band.className]).toEqual(['BUTTON', '', 'band band_under kv-focus']);
        expect(band.getAttribute('aria-label')).toBe('Toddlers: 1 under, 9:00 AM to 11:00 AM. Assign cover.');
        expect(band.getAttribute('title')).toBe('Toddlers: 1 under, 9:00 AM to 11:00 AM.');
        expect(band.style.top).toBe(`${120 * 1.5}px`);
        const handler = jest.fn();
        el.addEventListener('assigncover', handler);
        band.click();
        expect(handler.mock.calls[0][0].detail).toEqual({ roomId: 'r-tod', start: '09:00', end: '11:00' });
    });

    test('SHOW-5 no lead is a light blue band of its own, and opens Assign cover (D35, D52)', () => {
        const el = render(data({
            absences: [absent('t-ana', '09:00', '10:00')],
            covers: [{ id: 'c1', teacherId: 't-cara', roomId: 'r-tod', date: MONDAY, start: '09:00', end: '10:00' }]
        }));
        const [band] = bandsOf(el, 'r-tod');
        expect([band.tagName, band.className]).toEqual(['BUTTON', 'band band_nolead kv-focus']);
        expect(band.getAttribute('aria-label')).toBe('Toddlers: No lead, 9:00 AM to 10:00 AM. Assign cover.');
    });

    test('SHOW-4 SHOW-5 a change in the kind of problem starts a new band; within one kind a changing number reads "up to"', () => {
        const el = render(data({ absences: [absent('t-ben', '09:00', '10:00'), absent('t-ana', '09:00', '09:30')] }));
        expect(bandsOf(el, 'r-tod').map((b) => [b.className, b.dataset.start, b.dataset.end, b.getAttribute('title')])).toEqual([
            ['band band_under kv-focus', '09:00', '09:30', 'Toddlers: 2 under, No lead, 9:00 AM to 9:30 AM.'],
            ['band band_under kv-focus', '09:30', '10:00', 'Toddlers: 1 under, 9:30 AM to 10:00 AM.']
        ]);
        const varying = render(data({ absences: [absent('t-ben', '12:00', '13:00')], dailyCounts: [{ roomId: 'r-tod', date: MONDAY, count: 12 }] }));
        const [first] = bandsOf(varying, 'r-tod');
        expect([first.getAttribute('title'), first.dataset.start, first.dataset.end]).toEqual(['Toddlers: up to 2 under, 7:00 AM to 1:00 PM.', '07:00', '13:00']);
    });

    test('SHOW-6 a closed day says so instead of showing an empty grid', () => {
        const el = render(data({ center: { openTime: '07:00', closeTime: '18:00', openWeekdays: [2, 3, 4, 5] } }));
        expect(el.shadowRoot.querySelector('.closed').textContent).toBe('Closed day.');
        expect(all(el, '.column')).toHaveLength(0);
    });

    test('SHOW-6 a room closed for the day says so, and lists nobody', () => {
        const el = render(data({ center: { openTime: '07:00', closeTime: '18:00', openWeekdays: [1, 2, 3, 4, 5],
            specialDays: [{ id: 's1', date: MONDAY, closed: true, roomIds: ['r-pre'] }] } }));
        expect(head(el, 'r-pre').querySelector('.room-needs').textContent).toBe('Closed today');
        expect(column(el, 'r-pre').querySelectorAll('.item')).toHaveLength(0);
    });

    test('SHOW-6 a center with no rooms, or only inactive ones, says so', () => {
        expect(render(data({ rooms: [] })).shadowRoot.querySelector('.closed').textContent).toBe('No rooms set up yet.');
        const inactive = data();
        inactive.rooms = inactive.rooms.map((r) => ({ ...r, active: false }));
        expect(render(inactive).shadowRoot.querySelector('.closed').textContent).toBe('No active rooms.');
    });

    test('an early close shortens the grid to the day\'s hours (D51)', () => {
        const el = render(data({ center: { openTime: '07:00', closeTime: '18:00', openWeekdays: [1, 2, 3, 4, 5], specialDays: [{ id: 's1', date: MONDAY, closeTime: '12:00' }] } }));
        const hours = texts(all(el, '.hour'));
        expect(hours[hours.length - 1]).toBe('11 AM');
    });

    test('SHOW-7 a need that can\'t be worked out is grey stripes naming the cause on hover, with nothing to assign', () => {
        const badCount = data();
        badCount.rooms = badCount.rooms.map((r) => (r.id === 'r-pre' ? { ...r, childCount: -3 } : r));
        const el = render(badCount);
        expect(head(el, 'r-pre').querySelector('.room-needs').textContent).toBe('Needs ?');
        const [note] = bandsOf(el, 'r-pre');
        expect([note.tagName, note.className, note.getAttribute('role')]).toEqual(['SPAN', 'band band_unknown', 'note']);
        expect(note.getAttribute('aria-label')).toBe("Pre-K: Need unknown: the child count can't be worked out, 7:00 AM to 6:00 PM.");
        const noGroup = data();
        noGroup.rooms = noGroup.rooms.map((r) => (r.id === 'r-pre' ? { ...r, ageGroupIds: [] } : r));
        expect(bandsOf(render(noGroup), 'r-pre')[0].getAttribute('title')).toBe("Pre-K: Need unknown: the ratio can't be worked out, 7:00 AM to 6:00 PM.");
    });

    test('SHOW-8 a blank or missing name shows as (no name), never an id', () => {
        const input = data();
        input.teachers = input.teachers.map((t) => (t.id === 't-ana' ? { ...t, name: '   ' } : t));
        input.rooms = input.rooms.map((r) => (r.id === 'r-pre' ? { ...r, name: '' } : r));
        const el = render(input);
        expect(head(el, 'r-tod').querySelector('.lane-person').textContent).toBe('(no name)');
        expect(texts(all(el, '.room-name'))).toContain('(no name)');
        expect(el.shadowRoot.querySelector('.view').textContent).not.toContain('t-ana');
    });

    test('SHOW-11 the grid shows only who is where and what each room needs; problems carry no words on the grid (D55, D61)', () => {
        const input = data({
            absences: [absent('t-ben', '09:00', '11:00')],
            covers: [{ id: 'c1', teacherId: 't-cara', roomId: 'r-pre', date: MONDAY, start: '09:00', end: '10:00' }]
        });
        const el = render(input);
        for (const band of all(el, '.band')) expect([band.textContent, Boolean(band.getAttribute('title')), Boolean(band.getAttribute('aria-label'))]).toEqual(['', true, true]);
        for (const item of all(el, '.item')) expect(Boolean(item.getAttribute('aria-label'))).toBe(true);
        const shown = [...el.shadowRoot.querySelectorAll('.item_here, .item_cover')].map((i) => i.textContent.trim());
        expect(shown.every((name) => input.teachers.some((t) => t.name === name))).toBe(true);
        expect(el.shadowRoot.querySelector('.legend, .summary, .status, [data-filter]')).toBeNull();
    });

    test('SHOW-12 faint lines mark every hour and half hour, like a spreadsheet (D56)', () => {
        const el = render(data());
        const lines = all(el, '.line');
        expect(lines.filter((l) => l.className.includes('line_hour'))).toHaveLength(10);
        expect(lines.filter((l) => l.className.includes('line_half'))).toHaveLength(11);
        expect(lines[0].style.top).toBe(`${30 * 1.5}px`);
        expect(el.shadowRoot.querySelector('.lines').getAttribute('aria-hidden')).toBe('true');
    });

    test('SHOW-2 uses the center\'s own words (D48)', () => {
        const input = data({ absences: [absent('t-ben', '09:00', '11:00')] });
        input.usualBlocks = [...input.usualBlocks, block('b5', 't-ana', 'break', '12:00', '12:30')];
        const el = render(input, { under: 'short', lead: 'head teacher', break: 'rest', absent: 'away', cover: 'swap' });
        expect(bandsOf(el, 'r-tod')[0].getAttribute('aria-label')).toBe('Toddlers: 1 short, 9:00 AM to 11:00 AM. Assign swap.');
        expect(head(el, 'r-tod').querySelector('.lane-role').textContent).toBe('Head teacher');
        expect(itemsOf(el, 'r-tod').map((i) => i.aria)).toEqual(expect.arrayContaining(['Ana Example: on rest, 12:00 PM to 12:30 PM', 'Ben Sample: away, 9:00 AM to 11:00 AM']));
    });

    test('a double-booked teacher shows in both rooms, marked, instead of vanishing', () => {
        const input = data();
        input.usualBlocks = [...input.usualBlocks, block('b9', 't-ben', 'room', '09:00', '10:00', 'r-pre')];
        const el = render(input);
        for (const roomId of ['r-tod', 'r-pre']) {
            const ben = itemsOf(el, roomId).find((i) => i.className.includes('item_conflict'));
            expect(ben).toMatchObject({ teacherId: 't-ben', label: 'Ben Sample', aria: 'Ben Sample: double-booked in Pre-K and Toddlers, counted in neither, 9:00 AM to 10:00 AM' });
        }
    });

    test('the grid stretches to show anyone working outside opening hours (D39)', () => {
        const input = data();
        input.usualBlocks = [block('b1', 't-ana', 'room', '06:00', '18:00', 'r-tod'), ...input.usualBlocks.slice(1)];
        expect(texts(all(render(input), '.hour'))[0]).toBe('6 AM');
    });

    test('many rooms scroll sideways, each a fixed width for its teachers, the header over the body', () => {
        const el = render(data());
        const headStyle = el.shadowRoot.querySelector('.head').style.gridTemplateColumns;
        expect(headStyle).toBe('64px 201px 201px');
        expect(el.shadowRoot.querySelector('.body').style.gridTemplateColumns).toBe(headStyle);
    });

    test('renders nothing until it has a plan, and gives back what it was given', () => {
        const el = createElement('c-kvell-daily-view', { is: KvellDailyView });
        document.body.appendChild(el);
        expect(el.shadowRoot.querySelector('.view')).toBeNull();
        const input = data();
        el.rooms = input.rooms;
        el.teachers = input.teachers;
        el.words = { room: 'class' };
        expect([el.rooms, el.teachers, el.words]).toEqual([input.rooms, input.teachers, { room: 'class' }]);
    });

    test('with rooms and teachers not passed in, the plan still draws safely', () => {
        const el = createElement('c-kvell-daily-view', { is: KvellDailyView });
        el.plan = planDay(data(), MONDAY);
        el.rooms = undefined;
        el.teachers = undefined;
        document.body.appendChild(el);
        expect(texts(all(el, '.room-name'))).toEqual(['(no name)', '(no name)']);
        expect(texts(all(el, '.lane-person'))).toContain('(no name)');
    });
});
