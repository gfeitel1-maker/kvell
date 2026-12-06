import { createElement } from 'lwc';
import KvellDailyView from 'c/kvellDailyView';
import { planDay } from 'c/coverageRules';

import { smallCenter as data, MONDAY } from '../../../../../../preview/testCenters';

function render(input, words) {
    const el = createElement('c-kvell-daily-view', { is: KvellDailyView });
    el.plan = planDay(input, MONDAY);
    el.rooms = input.rooms;
    el.teachers = input.teachers;
    el.ageGroups = input.ageGroups;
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
    label: i.querySelector('.item-label').textContent,
    sub: i.querySelector('.item-sub').textContent,
    className: i.className
}));
const alertsOf = (el, roomId) => [...column(el, roomId).querySelectorAll('.alert')];
const absent = (teacherId, start, end, extra = {}) => ({ id: `a-${teacherId}-${start}`, teacherId, date: MONDAY, start, end, ...extra });
const block = (id, teacherId, kind, start, end, roomId) => ({ id, teacherId, kind, roomId, weekday: 1, start, end });

afterEach(() => {
    while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
});

describe('daily view', () => {
    test('SHOW-3 rooms run across the top in display order, each with what it holds and needs; time down the left (D31)', () => {
        const el = render(data());
        expect(texts(all(el, '.room-name'))).toEqual(['Toddlers', 'Pre-K']);
        const hours = texts(all(el, '.hour'));
        expect([hours[0], hours[hours.length - 1]]).toEqual(['7 AM', '5 PM']);
        expect(texts(all(el, '.room-details'))).toEqual([
            '8 children · Toddlers: 1 teacher to 4, 1 to 8 at nap',
            '10 children · Pre-K: 1 teacher to 10'
        ]);
        expect(texts(all(el, '.room-needs'))).toEqual(['Needs 2 teachers, 1 at nap', 'Needs 1 teacher']);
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
        expect(itemsOf(el, 'r-tod').map((i) => [i.label, i.sub])).toEqual([['Ana Example', 'Lead'], ['Ben Sample', 'Assistant']]);
    });

    test('SHOW-3 a cover shows in its room as covering, and in the teacher\'s own room as where they went', () => {
        const el = render(data({ covers: [
            { id: 'c1', teacherId: 't-cara', roomId: 'r-pre', date: MONDAY, start: '09:00', end: '10:00' },
            { id: 'c2', teacherId: 't-ben', roomId: 'r-pre', date: MONDAY, start: '13:00', end: '14:00' }
        ] }));
        expect(texts([...head(el, 'r-pre').querySelectorAll('.lane-person')])).toEqual(['Dov Test', 'Cara Float', 'Ben Sample']);
        const cara = itemsOf(el, 'r-pre').find((i) => i.teacherId === 't-cara');
        expect(cara).toMatchObject({ label: 'Cara Float', sub: 'Covering' });
        expect(cara.className).toContain('item_cover');
        const caraButton = column(el, 'r-pre').querySelector('.item[data-teacher-id="t-cara"]');
        expect(caraButton.getAttribute('aria-label')).toBe('Cara Float: covering here, 9:00 AM to 10:00 AM');
        const benAway = itemsOf(el, 'r-tod').find((i) => i.label === 'Covering Pre-K');
        expect(benAway.className).toContain('item_away');
    });

    test('SHOW-14 ACCESS-7 breaks, planning time and time absent show in words, never the reason (D25)', () => {
        const input = data({ absences: [absent('t-ben', '09:00', '11:00', { reason: 'PRIVATE-REASON' })] });
        input.usualBlocks = [...input.usualBlocks, block('b5', 't-ana', 'break', '10:00', '10:30'), block('b6', 't-ana', 'planning', '15:00', '16:00')];
        const el = render(input);
        const labels = itemsOf(el, 'r-tod').map((i) => i.label);
        expect(labels).toEqual(expect.arrayContaining(['Break', 'Planning time', 'Absent']));
        expect(itemsOf(el, 'r-tod').find((i) => i.label === 'Absent').className).toContain('item_absent');
        expect(itemsOf(el, 'r-tod').find((i) => i.label === 'Break').className).toContain('item_break');
        const benAbsent = column(el, 'r-tod').querySelector('.item_absent');
        expect(benAbsent.getAttribute('aria-label')).toBe('Ben Sample: absent, 9:00 AM to 11:00 AM');
        expect(el.shadowRoot.innerHTML).not.toContain('PRIVATE-REASON');
    });

    test('SHOW-14 a room\'s teacher on shift or in another room part of the day says where', () => {
        const input = data();
        input.usualBlocks = [
            block('b1', 't-ana', 'room', '07:00', '15:00', 'r-tod'),
            block('b1b', 't-ana', 'room', '15:00', '16:00', 'r-pre'),
            block('b1c', 't-ana', 'onShift', '16:00', '18:00'),
            ...input.usualBlocks.slice(1)
        ];
        const el = render(input);
        const labels = itemsOf(el, 'r-tod').filter((i) => i.teacherId === 't-ana').map((i) => [i.label, i.sub]);
        expect(labels).toEqual([['Ana Example', 'Lead'], ['In Pre-K', ''], ['On shift', 'not in a room']]);
    });

    test('SHOW-4 an under stretch says how many under in words, and opens Assign cover', () => {
        const el = render(data({ absences: [absent('t-ben', '09:00', '11:00')] }));
        const [alert] = alertsOf(el, 'r-tod');
        expect(alert.tagName).toBe('BUTTON');
        expect(alert.textContent.trim()).toBe('⚠ 1 under');
        expect(alert.getAttribute('aria-label')).toBe('Toddlers: 1 under, 9:00 AM to 11:00 AM. Assign cover.');
        expect(alert.className).toContain('kv-alert');
        expect(texts([...head(el, 'r-tod').querySelectorAll('.status')])).toEqual(['⚠ Under: 9:00 AM to 11:00 AM']);
        const handler = jest.fn();
        el.addEventListener('assigncover', handler);
        alert.click();
        expect(handler.mock.calls[0][0].detail).toEqual({ roomId: 'r-tod', start: '09:00', end: '11:00' });
    });

    test('SHOW-5 a room with no lead says so in words, and opens Assign cover (D35, D52)', () => {
        const el = render(data({
            absences: [absent('t-ana', '09:00', '10:00')],
            covers: [{ id: 'c1', teacherId: 't-cara', roomId: 'r-tod', date: MONDAY, start: '09:00', end: '10:00' }]
        }));
        const [alert] = alertsOf(el, 'r-tod');
        expect(alert.textContent.trim()).toBe('⚠ No lead');
        expect(alert.getAttribute('aria-label')).toBe('Toddlers: No lead, 9:00 AM to 10:00 AM. Assign cover.');
        expect(texts([...head(el, 'r-tod').querySelectorAll('.status')])).toEqual(['⚠ No lead: 9:00 AM to 10:00 AM']);
    });

    test('SHOW-4 SHOW-5 a stretch that changes as it goes says "up to" and "at times"', () => {
        const el = render(data({ absences: [absent('t-ben', '09:00', '10:00'), absent('t-ana', '09:00', '09:30')] }));
        const [alert] = alertsOf(el, 'r-tod');
        expect(alert.textContent.trim()).toBe('⚠ up to 2 under · No lead at times');
        expect([alert.dataset.start, alert.dataset.end]).toEqual(['09:00', '10:00']);
    });

    test('short problem stretches are drawn tall enough to read, and the next starts below', () => {
        const el = render(data({ absences: [absent('t-ben', '09:00', '09:05'), absent('t-ben', '09:10', '09:15')] }));
        const alerts = alertsOf(el, 'r-tod');
        expect(alerts.map((a) => a.style.top)).toEqual([`${120 * 1.2}px`, `${120 * 1.2 + 30}px`]);
        expect(alerts[1].style.height).toBe('0px');
    });

    test('SHOW-6 a closed day says so instead of showing an empty grid', () => {
        const el = render(data({ center: { openTime: '07:00', closeTime: '18:00', openWeekdays: [2, 3, 4, 5] } }));
        expect(el.shadowRoot.querySelector('.closed').textContent).toBe('Closed day.');
        expect(all(el, '.column')).toHaveLength(0);
    });

    test('SHOW-6 a room closed for the day says so in its header', () => {
        const el = render(data({ center: { openTime: '07:00', closeTime: '18:00', openWeekdays: [1, 2, 3, 4, 5],
            specialDays: [{ id: 's1', date: MONDAY, closed: true, roomIds: ['r-pre'] }] } }));
        expect(texts([...head(el, 'r-pre').querySelectorAll('.status')])).toEqual(['Closed day']);
        expect(head(el, 'r-pre').querySelector('.room-needs').textContent).toBe('');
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

    test('SHOW-7 a child count that cannot be judged is named as the cause, not the ratio', () => {
        const input = data();
        input.rooms = input.rooms.map((r) => (r.id === 'r-pre' ? { ...r, childCount: -3 } : r));
        const el = render(input);
        expect(head(el, 'r-pre').querySelector('.room-details').textContent).toBe('Child count unknown · Pre-K: 1 teacher to 10');
        expect(texts([...head(el, 'r-pre').querySelectorAll('.status')])).toEqual(["? Need unknown: the child count can't be worked out"]);
        const [note] = alertsOf(el, 'r-pre');
        expect([note.tagName, note.textContent.trim()]).toEqual(['SPAN', '? Need unknown']);
        expect(note.getAttribute('aria-label')).toBe('Pre-K: Need unknown, 7:00 AM to 6:00 PM.');
    });

    test('SHOW-7 a missing age group or a bad ratio makes the ratio the cause', () => {
        const noGroup = data();
        noGroup.rooms = noGroup.rooms.map((r) => (r.id === 'r-pre' ? { ...r, ageGroupIds: [] } : r));
        const el = render(noGroup);
        expect(head(el, 'r-pre').querySelector('.room-details').textContent).toBe('10 children · no age group');
        expect(texts([...head(el, 'r-pre').querySelectorAll('.status')])).toEqual(["? Need unknown: the ratio can't be worked out"]);
        const badRatio = data();
        badRatio.ageGroups = badRatio.ageGroups.map((g) => ({ ...g, childrenPerTeacher: 0 }));
        expect(texts([...head(render(badRatio), 'r-pre').querySelectorAll('.status')])).toEqual(["? Need unknown: the ratio can't be worked out"]);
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

    test('SHOW-11 every mark on the board says what it is in words, so there is no legend (D55)', () => {
        const input = data({
            absences: [absent('t-ben', '09:00', '11:00')],
            covers: [{ id: 'c1', teacherId: 't-cara', roomId: 'r-pre', date: MONDAY, start: '09:00', end: '10:00' }]
        });
        input.usualBlocks = [...input.usualBlocks, block('b5', 't-ana', 'break', '12:00', '12:30')];
        const el = render(input);
        for (const item of all(el, '.item')) expect(item.querySelector('.item-label').textContent).toMatch(/[A-Za-z]{3}/);
        for (const alert of all(el, '.alert')) expect(alert.textContent).toMatch(/[A-Za-z]{3}/);
        for (const status of all(el, '.status')) expect(status.textContent).toMatch(/[A-Za-z]{3}/);
        expect(el.shadowRoot.querySelector('.legend, [data-legend-toggle]')).toBeNull();
    });

    test('SHOW-12 faint lines mark every hour and half hour, like a spreadsheet (D56)', () => {
        const el = render(data());
        const lines = all(el, '.line');
        expect(lines.filter((l) => l.className.includes('line_hour'))).toHaveLength(10);
        expect(lines.filter((l) => l.className.includes('line_half'))).toHaveLength(11);
        expect(lines[0].style.top).toBe(`${30 * 1.2}px`);
        expect(el.shadowRoot.querySelector('.lines').getAttribute('aria-hidden')).toBe('true');
    });

    test('SHOW-13 the day in counts above the grid, and a filter for rooms that need attention', () => {
        const el = render(data({ absences: [absent('t-ben', '09:00', '11:00')] }));
        expect(texts(all(el, '.count'))).toEqual(['1 room under at some point', '0 rooms with no lead at some point', '1 teacher absent', '0 covers placed']);
        expect(all(el, '.count').map((c) => c.className.includes('count_alert'))).toEqual([true, false, false, false]);
        const filter = el.shadowRoot.querySelector('[data-filter]');
        expect(filter.textContent.trim()).toBe('Only rooms that need attention');
        expect(filter.getAttribute('aria-pressed')).toBe('false');
        filter.click();
        return Promise.resolve().then(() => {
            expect(filter.getAttribute('aria-pressed')).toBe('true');
            expect(texts(all(el, '.room-name'))).toEqual(['Toddlers']);
            filter.click();
        }).then(() => {
            expect(texts(all(el, '.room-name'))).toEqual(['Toddlers', 'Pre-K']);
        });
    });

    test('SHOW-13 with nothing to attend to, the filter says every room is fully staffed', async () => {
        const el = render(data());
        expect(texts([...head(el, 'r-pre').querySelectorAll('.status')])).toEqual(['✓ Fully staffed all day']);
        el.shadowRoot.querySelector('[data-filter]').click();
        await Promise.resolve();
        expect(el.shadowRoot.querySelector('.closed').textContent).toBe('Every room is fully staffed today.');
    });

    test('SHOW-13 the counts name rooms whose need can\'t be worked out', () => {
        const input = data();
        input.rooms = input.rooms.map((r) => (r.id === 'r-pre' ? { ...r, ageGroupIds: [] } : r));
        const el = render(input);
        expect(texts(all(el, '.count'))).toContain("1 room whose need can't be worked out");
    });

    test('SHOW-2 uses the center\'s own words (D48)', () => {
        const input = data({ absences: [absent('t-ben', '09:00', '11:00')] });
        input.usualBlocks = [...input.usualBlocks, block('b5', 't-ana', 'break', '12:00', '12:30')];
        const el = render(input, { room: 'class', rooms: 'classes', under: 'short', lead: 'head teacher', break: 'rest', absent: 'away', cover: 'swap' });
        expect(texts(all(el, '.count'))[0]).toBe('1 class short at some point');
        expect(alertsOf(el, 'r-tod')[0].getAttribute('aria-label')).toBe('Toddlers: 1 short, 9:00 AM to 11:00 AM. Assign swap.');
        expect(head(el, 'r-tod').querySelector('.lane-role').textContent).toBe('Head teacher');
        expect(itemsOf(el, 'r-tod').map((i) => i.label)).toEqual(expect.arrayContaining(['Rest', 'Away']));
        expect(el.shadowRoot.querySelector('[data-filter]').textContent.trim()).toBe('Only classes that need attention');
    });

    test('a double-booked teacher shows in both rooms, marked, instead of vanishing', () => {
        const input = data();
        input.usualBlocks = [...input.usualBlocks, block('b9', 't-ben', 'room', '09:00', '10:00', 'r-pre')];
        const el = render(input);
        for (const roomId of ['r-tod', 'r-pre']) {
            const ben = itemsOf(el, roomId).find((i) => i.sub.startsWith('Double-booked'));
            expect(ben).toMatchObject({ teacherId: 't-ben', sub: 'Double-booked: Pre-K and Toddlers' });
            expect(ben.className).toContain('item_conflict');
        }
    });

    test('choosing a teacher asks to open them', () => {
        const el = render(data());
        const handler = jest.fn();
        el.addEventListener('openteacher', handler);
        el.shadowRoot.querySelector('.item[data-teacher-id="t-dov"]').click();
        expect(handler.mock.calls[0][0].detail).toEqual({ teacherId: 't-dov' });
    });

    test('the grid stretches to show time outside opening hours (D39)', () => {
        const input = data();
        input.usualBlocks = [block('b1', 't-ana', 'room', '06:00', '18:00', 'r-tod'), ...input.usualBlocks.slice(1)];
        expect(texts(all(render(input), '.hour'))[0]).toBe('6 AM');
    });

    test('many rooms scroll sideways, each a fixed width for its teachers, the header over the body', () => {
        const el = render(data());
        const headStyle = el.shadowRoot.querySelector('.head').style.gridTemplateColumns;
        expect(headStyle).toBe('64px 314px 314px');
        expect(el.shadowRoot.querySelector('.body').style.gridTemplateColumns).toBe(headStyle);
    });

    test('renders nothing until it has a plan, and gives back what it was given', () => {
        const el = createElement('c-kvell-daily-view', { is: KvellDailyView });
        document.body.appendChild(el);
        expect(el.shadowRoot.querySelector('.view')).toBeNull();
        const input = data();
        el.rooms = input.rooms;
        el.teachers = input.teachers;
        el.ageGroups = input.ageGroups;
        el.words = { room: 'class' };
        expect([el.rooms, el.teachers, el.ageGroups, el.words]).toEqual([input.rooms, input.teachers, input.ageGroups, { room: 'class' }]);
    });

    test('with rooms, teachers and age groups not passed in, the plan still draws safely', () => {
        const el = createElement('c-kvell-daily-view', { is: KvellDailyView });
        el.plan = planDay(data(), MONDAY);
        document.body.appendChild(el);
        expect(texts(all(el, '.room-name'))).toEqual(['(no name)', '(no name)']);
        expect(texts(all(el, '.lane-person'))).toContain('(no name)');
        expect(texts(all(el, '.room-details'))).toContain('8 children · no age group');
    });
});
