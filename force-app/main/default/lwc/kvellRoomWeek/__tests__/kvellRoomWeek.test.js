import { createElement } from 'lwc';
import KvellRoomWeek from 'c/kvellRoomWeek';
import { planDay } from 'c/coverageRules';
import { coverageColumn, timeRange } from 'c/kvellGrid';
import { smallCenter, MONDAY, TUESDAY } from '../../../../../../preview/testCenters';

function render(data = smallCenter(), { today = TUESDAY, roomId = 'r-tod' } = {}) {
    const el = createElement('c-kvell-room-week', { is: KvellRoomWeek });
    el.data = data;
    el.today = today;
    el.roomId = roomId;
    document.body.appendChild(el);
    return el;
}

const $ = (el, selector) => el.shadowRoot.querySelector(selector);
const all = (el, selector) => [...el.shadowRoot.querySelectorAll(selector)];
const texts = (nodes) => nodes.map((n) => n.textContent.trim());
const column = (el, date) => $(el, `.column[data-date="${date}"]`);
const segs = (el, date) => [...column(el, date).querySelectorAll('.seg')];
const marks = (seg) => seg.className.split(' ').filter((c) => c.startsWith('kv-mark-'));
const flush = () => Promise.resolve();
const listen = (el, name) => {
    const handler = jest.fn();
    el.addEventListener(name, handler);
    return handler;
};
const absent = (teacherId, start, end) => ({ id: `a-${teacherId}`, teacherId, date: MONDAY, start, end });

afterEach(() => {
    while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
});

describe("one room's week", () => {
    test('ROOMS-8 the week containing today, Monday to Sunday across the top, time down the left with hour lines', () => {
        const el = render();
        expect($(el, '[data-week]').textContent).toBe('December 7 to 13, 2026');
        expect(texts(all(el, '.day-name'))).toEqual(['Mon 7', 'Tue 8Today', 'Wed 9', 'Thu 10', 'Fri 11', 'Sat 12', 'Sun 13']);
        const hours = texts(all(el, '.hour'));
        expect([hours[0], hours[hours.length - 1]]).toEqual(['7 AM', '5 PM']);
        expect(all(el, '.line_hour').length).toBeGreaterThan(5);
        expect(all(el, '.line_half').length).toBeGreaterThan(5);
        expect($(el, '.head').getAttribute('style')).toContain('grid-template-columns:64px repeat(7, minmax(96px, 1fr))');
        expect($(el, '.body').getAttribute('style')).toContain(`height:${11 * 60 * 1.5}px`);
    });

    test('ROOMS-8 each day is the room\'s coverage exactly as the day grid draws it, with its counts and needs', () => {
        const data = smallCenter({ absences: [absent('t-ben', '09:00', '11:00')] });
        const el = render(data);
        const planned = planDay(data, MONDAY).rooms.find((r) => r.roomId === 'r-tod');
        const grid = coverageColumn({ planned, roomName: 'Toddlers, Monday, December 7', range: timeRange(planDay(data, MONDAY)), words: undefined });
        expect(segs(el, MONDAY).map((s) => [s.className, s.getAttribute('style'), s.textContent, s.getAttribute('title')]))
            .toEqual(grid.segments.map((s) => [s.className, s.style, s.label, s.title]));
        expect(segs(el, MONDAY).map((s) => s.textContent)).toEqual(['2 of 2', '1 of 2', '2 of 2', '2 of 1', '2 of 2']);
        expect(texts(all(el, '.day-needs'))).toEqual(['Needs 1 to 2', 'Needs 1 to 2', 'Needs 1 to 2', 'Needs 1 to 2', 'Needs 1 to 2', 'Closed', 'Closed']);
        // No usual week on Tuesday: under all day, striped.
        expect(segs(el, TUESDAY).map(marks)).toEqual([['kv-mark-under'], ['kv-mark-under'], ['kv-mark-under']]);
    });

    test('ROOMS-8 a closed day says so in words, with a special day\'s own label; a changed day shows its label', () => {
        const data = smallCenter();
        data.center = { ...data.center, specialDays: [
            { id: 's1', date: '2026-12-09', label: 'Staff training', closed: true, roomIds: ['r-tod'] },
            { id: 's2', date: '2026-12-10', label: 'Early close ', closeTime: '15:00' },
            { id: 's3', date: '2026-12-11', label: 'Other room', closed: true, roomIds: ['r-pre'] }
        ] };
        const el = render(data);
        const sat = segs(el, '2026-12-12');
        expect([sat.length, marks(sat[0]), sat[0].textContent, sat[0].getAttribute('aria-label')])
            .toEqual([1, ['kv-mark-closed'], 'Closed day', 'Toddlers, Saturday, December 12: Closed day.']);
        expect(segs(el, '2026-12-09')[0].textContent).toBe('Staff training');
        const heads = all(el, '.day-head');
        expect(texts(heads.map((h) => h.querySelector('.day-special')).filter(Boolean))).toEqual(['Staff training', 'Early close']);
        expect(marks(segs(el, '2026-12-10').at(-1))).toEqual(['kv-mark-closed']);
        expect(segs(el, '2026-12-11').map(marks)[0]).toEqual(['kv-mark-under']);
    });

    test('ROOMS-8 previous and next week move a week at a time; This week comes back', async () => {
        const el = render();
        expect($(el, '[data-nav="this"]').disabled).toBe(true);
        $(el, '[data-nav="next"]').click();
        await flush();
        expect($(el, '[data-week]').textContent).toBe('December 14 to 20, 2026');
        expect($(el, '.today')).toBeNull();
        expect($(el, '[data-nav="this"]').disabled).toBe(false);
        $(el, '[data-nav="previous"]').click();
        $(el, '[data-nav="previous"]').click();
        await flush();
        expect($(el, '[data-week]').textContent).toBe('November 30 to December 6, 2026');
        $(el, '[data-nav="this"]').click();
        await flush();
        expect($(el, '[data-week]').textContent).toBe('December 7 to 13, 2026');
        const late = render(smallCenter(), { today: '2026-12-31' });
        expect($(late, '[data-week]').textContent).toBe('December 28, 2026 to January 3, 2027');
        expect(texts(all(late, '.day-name'))[3]).toBe('Thu 31Today');
    });

    test('ROOMS-8 a new room id starts again at this week', async () => {
        const el = render();
        $(el, '[data-nav="next"]').click();
        await flush();
        el.roomId = 'r-pre';
        await flush();
        expect($(el, '[data-week]').textContent).toBe('December 7 to 13, 2026');
    });

    test('ROOMS-9 the header gives the room\'s age groups and ratios, child count and nap window', () => {
        const el = render();
        expect(all(el, '.fact').map((f) => [f.querySelector('dt').textContent, texts([...f.querySelectorAll('dd')])[0]])).toEqual([
            ['Age group', 'Toddlers, 1 to 4, nap 1 to 8'],
            ['Child count', '8 children'],
            ['Nap window', 'Nap 12:30 PM to 2:30 PM']
        ]);
        const pre = render(smallCenter(), { roomId: 'r-pre' });
        expect(texts(all(pre, '.fact dd'))).toEqual(['Pre-K, 1 to 10', '10 children', 'No nap']);
    });

    test('ROOMS-10 choosing an under stretch opens that day with Assign cover for it; no teacher is named or suggested', () => {
        const el = render(smallCenter({ absences: [absent('t-ben', '09:00', '11:00')] }));
        const under = segs(el, MONDAY).find((s) => marks(s).includes('kv-mark-under'));
        expect(under.tagName).toBe('BUTTON');
        expect(under.getAttribute('aria-label')).toBe('Toddlers, Monday, December 7, 9:00 AM to 11:00 AM: 1 of 2 teachers, 1 under. Assign cover.');
        const handler = listen(el, 'openday');
        under.click();
        expect(handler.mock.calls[0][0].detail).toEqual({ date: MONDAY, roomId: 'r-tod', start: '09:00', end: '11:00' });
        expect(segs(el, MONDAY).filter((s) => s.tagName === 'BUTTON')).toHaveLength(1);
        expect(el.shadowRoot.textContent).not.toMatch(/Ana|Ben|Cara|Dov/);
        expect(all(el, '[title]').map((n) => n.getAttribute('title')).join(' ')).not.toMatch(/Ana|Ben|Cara|Dov/);
    });

    test('ROOMS-10 a day\'s heading opens that day on the grid for this room', () => {
        const el = render();
        const handler = listen(el, 'openday');
        const head = all(el, '.day-name')[2];
        expect(head.getAttribute('aria-label')).toBe('Open Wednesday, December 9 on the grid');
        head.click();
        expect(handler.mock.calls[0][0].detail).toEqual({ date: '2026-12-09', roomId: 'r-tod' });
    });

    test('ROOMS-11 a room that doesn\'t exist says so; All rooms goes back', () => {
        const el = render(smallCenter(), { roomId: 'nope' });
        expect($(el, '.message').textContent).toBe("This room doesn't exist. It may have been removed, or the link is out of date.");
        expect($(el, '.scroller, .facts, [data-nav]')).toBeNull();
        const handler = listen(el, 'navigate');
        $(el, '[data-action="back"]').click();
        expect([$(el, '[data-action="back"]').textContent, handler.mock.calls[0][0].detail]).toEqual(['‹ All rooms', { screen: 'rooms' }]);
    });

    test('ROOMS-11 an inactive room says it isn\'t planned, and still shows its facts', () => {
        const data = smallCenter();
        data.rooms = data.rooms.map((r) => (r.id === 'r-pre' ? { ...r, active: false } : r));
        const el = render(data, { roomId: 'r-pre' });
        expect($(el, '.message').textContent).toBe("This room is inactive, so it isn't planned. Make it active on the Rooms screen to see its week.");
        expect($(el, '.scroller')).toBeNull();
        expect($(el, '.facts')).not.toBeNull();
    });

    test('ROOMS-11 days the records don\'t cover say Not loaded yet and are asked for, once per week', async () => {
        const data = { ...smallCenter(), range: { from: '2026-12-01', to: '2026-12-09' } };
        const host = document.createElement('div');
        const handler = jest.fn();
        host.addEventListener('needdata', handler);
        document.body.appendChild(host);
        const el = createElement('c-kvell-room-week', { is: KvellRoomWeek });
        Object.assign(el, { data, today: TUESDAY, roomId: 'r-tod' });
        host.appendChild(el);
        await flush();
        expect(texts(all(el, '.day-needs'))).toEqual(['Needs 1 to 2', 'Needs 1 to 2', 'Needs 1 to 2', 'Not loaded yet', 'Not loaded yet', 'Not loaded yet', 'Not loaded yet']);
        expect(column(el, '2026-12-10').querySelector('.unloaded').textContent).toBe('Not loaded yet');
        expect(segs(el, '2026-12-10')).toHaveLength(0);
        expect(handler.mock.calls.map((c) => c[0].detail)).toEqual([{ date: MONDAY }]);
        el.data = { ...data };
        await flush();
        expect(handler).toHaveBeenCalledTimes(1);
        // A week wholly outside: hours fall back to the usual day; asked for again.
        $(el, '[data-nav="next"]').click();
        await flush();
        expect(handler.mock.calls[1][0].detail).toEqual({ date: '2026-12-14' });
        expect(texts(all(el, '.hour'))[0]).toBe('7 AM');
        el.data = { ...data, range: { from: '2026-12-01', to: '2026-12-31' } };
        await flush();
        expect(all(el, '.unloaded')).toHaveLength(0);
        expect(handler).toHaveBeenCalledTimes(2);
    });

    test('ROOMS-12 every term comes from the center\'s words; a missing name shows as (no name)', () => {
        const data = smallCenter({ words: { room: 'class', rooms: 'classes', ageGroup: 'age band', nap: 'rest', teacher: 'educator', teachers: 'educators', under: 'short', cover: 'relief', closedDay: 'day off' },
            absences: [absent('t-ben', '09:00', '11:00')] });
        data.rooms = data.rooms.map((r) => (r.id === 'r-tod' ? { ...r, name: ' ' } : r));
        const el = render(data);
        expect($(el, '[data-action="back"]').textContent).toBe('‹ All classes');
        expect(texts(all(el, '.fact dt'))).toEqual(['Age band', 'Child count', 'Rest window']);
        expect(texts(all(el, '.fact dd'))).toEqual(['Toddlers, 1 to 4, rest 1 to 8', '8 children', 'Rest 12:30 PM to 2:30 PM']);
        const under = segs(el, MONDAY).find((s) => s.tagName === 'BUTTON');
        expect(under.getAttribute('aria-label')).toBe('(no name), Monday, December 7, 9:00 AM to 11:00 AM: 1 of 2 educators, 1 short. Assign relief.');
        expect(segs(el, '2026-12-12')[0].textContent).toBe('Day off');
        const missing = render(data, { roomId: 'x' });
        expect($(missing, '.message').textContent).toContain('This class doesn');
        data.rooms[0].active = false;
        expect($(render(data), '.message').textContent).toContain('on the Classes screen');
    });

    test('ROOMS-13 keyboard and screen reader: real buttons with names, today marked as the current date, closed and steady stretches read as notes', () => {
        const el = render();
        for (const button of all(el, 'button')) expect((button.getAttribute('aria-label') ?? button.textContent).trim()).not.toBe('');
        expect(all(el, '.day-name').map((b) => b.getAttribute('aria-current'))).toEqual([null, 'date', null, null, null, null, null]);
        expect(all(el, '.day-name')[1].getAttribute('aria-label')).toBe('Open Tuesday, December 8 on the grid (today)');
        expect($(el, '.day-head_today')).not.toBeNull();
        expect(segs(el, '2026-12-12').every((s) => s.getAttribute('role') === 'note' && s.getAttribute('aria-label'))).toBe(true);
        expect($(el, '[role="group"]').getAttribute('aria-label')).toBe('Choose a week');
        expect(all(el, '[class*="kv-focus"]').length).toBeGreaterThan(10);
    });

    test('ROOMS-11 data with no rooms, or a center with no special days, still reads plainly', () => {
        expect($(render({}), '.message').textContent).toContain("This room doesn't exist.");
        const data = smallCenter();
        data.center = { openTime: '07:00', closeTime: '18:00' };
        expect(texts(all(render(data), '.day-needs'))[5]).toBe('Closed');
    });

    test('ROOMS-8 the time down the left spans the open days only; a week with none open uses the center\'s hours', () => {
        const hours = (el) => { const h = texts(all(el, '.hour')); return [h[0], h[h.length - 1]]; };
        const data = smallCenter();
        data.center = { ...data.center, openTime: '08:00', closeTime: '17:00' };
        data.usualBlocks = data.usualBlocks.map((b) => ({ ...b, start: '08:00', end: '17:00' }));
        expect(hours(render(data))).toEqual(['8 AM', '4 PM']);
        data.center = { ...data.center, openWeekdays: [] };
        expect(hours(render(data))).toEqual(['8 AM', '4 PM']);
        data.center = { openWeekdays: [] };
        expect(hours(render(data))).toEqual(['7 AM', '5 PM']);
    });

    test('ROOMS-8 nothing is drawn before the data and today arrive', () => {
        const el = createElement('c-kvell-room-week', { is: KvellRoomWeek });
        el.roomId = 'r-tod';
        document.body.appendChild(el);
        expect($(el, '.week')).toBeNull();
        el.today = TUESDAY;
        expect([el.data, el.today, el.roomId]).toEqual([undefined, TUESDAY, 'r-tod']);
    });
});
