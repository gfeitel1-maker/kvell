import { createElement } from 'lwc';
import KvellRoomWeek from 'c/kvellRoomWeek';
import { planDay } from 'c/coverageRules';
import { coverageColumn, timeRange } from 'c/kvellGrid';
import { addDays } from 'c/coverageRules';
import { smallCenter, leadCenter, programCenter, MONDAY, TUESDAY } from '../../../../../../preview/testCenters';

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
// The button's own text, as a screen reader or voice control reads it: the words are spaced.
const dayNames = (el) => all(el, '.day-name').map((b) => b.textContent);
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
    test('ROOMS-8 the week containing today, the center\'s open days across the top (as a teacher\'s week), time down the left with hour lines', () => {
        const el = render();
        expect($(el, '[data-week]').textContent).toBe('December 7 to 11, 2026');
        expect(dayNames(el)).toEqual(['Mon, Dec 7', 'Tue, Dec 8 Today', 'Wed, Dec 9', 'Thu, Dec 10', 'Fri, Dec 11']);
        const weekend = smallCenter();
        weekend.center = { ...weekend.center, openWeekdays: [1, 2, 3, 4, 5, 6] };
        expect(dayNames(render(weekend)).at(-1)).toBe('Sat, Dec 12');
        const hours = texts(all(el, '.hour'));
        expect([hours[0], hours[hours.length - 1]]).toEqual(['7 AM', '5 PM']);
        expect(all(el, '.line_hour').length).toBeGreaterThan(5);
        expect(all(el, '.line_half').length).toBeGreaterThan(5);
        expect($(el, '.head').getAttribute('style')).toContain('grid-template-columns:64px repeat(5, minmax(96px, 1fr))');
        expect($(el, '.body').getAttribute('style')).toContain(`height:${11 * 60 * 1.5}px`);
        // The day grid's frame (kv-grid: sticky head, 24px stretch targets, one height), counts on
        // the shared white backing, and no local copy of any of it.
        expect($(el, '.scroller').className).toBe('scroller kv-card kv-surface kv-grid');
        expect(all(el, '.seg-label').every((l) => l.classList.contains('kv-on-mark'))).toBe(true);
        const css = require('fs').readFileSync(require('path').join(__dirname, '..', 'kvellRoomWeek.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
        expect(css).not.toMatch(/\.(scroller|head|body|gutter|lines?|line_half|hour|column|seg|seg-label)\b(?!-)/);
    });

    test('ROOMS-8 SHOW-105 each day is the room\'s coverage exactly as the day grid draws it, with its counts; the need only said (D103)', () => {
        const data = smallCenter({ absences: [absent('t-ben', '09:00', '11:00')] });
        const el = render(data);
        const planned = planDay(data, MONDAY).rooms.find((r) => r.roomId === 'r-tod');
        const grid = coverageColumn({ planned, roomName: 'Toddlers, Monday, December 7', range: timeRange(planDay(data, MONDAY)), words: undefined });
        expect(segs(el, MONDAY).map((s) => [s.className, s.getAttribute('style'), s.querySelector('.seg-label')?.textContent ?? '']))
            .toEqual(grid.segments.map((s) => [s.className, s.style, s.label]));
        expect(segs(el, MONDAY).map((s) => s.querySelector('.seg-label').textContent)).toEqual(['2 of 2', '1 of 2', '2 of 2', '2 of 1', '2 of 2']);
        expect(segs(el, MONDAY).map((s, i) => s.getAttribute('title').startsWith(grid.segments[i].title))).toEqual([true, true, true, true, true]);
        expect(all(el, '.day-needs')).toHaveLength(0);
        expect(column(el, MONDAY).getAttribute('aria-label')).toBe('Monday, December 7, Needs 2, 1 at nap');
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
        const wed = segs(el, '2026-12-09');
        // Said by the day's heading; the column's words are for the eye, left out of what a screen reader goes through.
        // D104: the mark says the center's word; the special day's name is in the heading, both on hover.
        expect([wed.length, marks(wed[0]), wed[0].textContent.trim(), wed[0].getAttribute('title'), wed[0].getAttribute('aria-hidden')])
            .toEqual([1, ['kv-mark-closed'], 'Closed day', 'Toddlers, Wednesday, December 9: Staff training.', 'true']);
        expect(column(el, '2026-12-09').getAttribute('aria-label')).toBe('Wednesday, December 9, Closed day');
        const heads = all(el, '.day-head');
        expect(texts(heads.map((h) => h.querySelector('.day-special')).filter(Boolean))).toEqual(['Staff training', 'Early close']);
        expect(all(el, '.day-needs')).toHaveLength(0);
        // The whole center closed: D104's sentence, with why, on hover.
        const labor = { ...data, center: { ...data.center, specialDays: [{ id: 's4', date: '2026-12-09', label: 'Labor Day', closed: true }] } };
        expect(segs(render(labor), '2026-12-09')[0].getAttribute('title')).toBe('Wednesday, December 9 is a closed day. Labor Day.');
        expect(marks(segs(el, '2026-12-10').at(-1))).toEqual(['kv-mark-closed']);
        expect(segs(el, '2026-12-11').map(marks)[0]).toEqual(['kv-mark-under']);
    });

    test('ROOMS-8 R34 a closed day with only a special program running is closed for the room, with the closed-day sentence', () => {
        // The After-School Club runs on Monday; Labor Day closes the whole center then, so only the club runs (R30).
        const data = programCenter();
        data.center = { ...data.center, specialDays: [{ id: 's1', date: MONDAY, label: 'Labor Day', closed: true }] };
        const monday = segs(render(data), MONDAY);
        expect([monday.length, marks(monday[0]), monday[0].getAttribute('title')]).toEqual([1, ['kv-mark-closed'], 'Monday, December 7 is a closed day. Labor Day.']);
    });

    test('ROOMS-8 previous and next week move a week at a time; This week comes back', async () => {
        const el = render();
        // This week is shown: "This week" is shown chosen (pressed, shaded with a full outline, as the
        // grid's Today), never faded, so pressing it never drops focus and changes nothing. Previous
        // and next week are links.
        const thisWeek = $(el, '[data-nav="this"]');
        expect([thisWeek.disabled, thisWeek.getAttribute('aria-disabled'), thisWeek.getAttribute('aria-pressed'), thisWeek.className.includes('kv-selected')]).toEqual([false, null, 'true', true]);
        expect(['previous', 'next'].map((n) => [$(el, `[data-nav="${n}"]`).className, $(el, `[data-nav="${n}"]`).textContent])).toEqual([
            ['kv-link kv-link_back kv-focus', 'Previous week'],
            ['kv-link kv-link_forward kv-focus', 'Next week']
        ]);
        thisWeek.focus();
        thisWeek.click();
        await flush();
        expect(el.shadowRoot.activeElement).toBe(thisWeek);
        expect($(el, '[data-week]').textContent).toBe('December 7 to 11, 2026');
        $(el, '[data-nav="next"]').click();
        await flush();
        expect($(el, '[data-week]').textContent).toBe('December 14 to 18, 2026');
        expect($(el, '.kv-today')).toBeNull();
        expect([$(el, '[data-nav="this"]').getAttribute('aria-pressed'), $(el, '[data-nav="this"]').className.includes('kv-selected')]).toEqual(['false', false]);
        $(el, '[data-nav="previous"]').click();
        $(el, '[data-nav="previous"]').click();
        await flush();
        expect($(el, '[data-week]').textContent).toBe('November 30 to December 4, 2026');
        $(el, '[data-nav="this"]').click();
        await flush();
        expect($(el, '[data-week]').textContent).toBe('December 7 to 11, 2026');
        const late = render(smallCenter(), { today: '2026-12-31' });
        expect($(late, '[data-week]').textContent).toBe('December 28, 2026 to January 1, 2027');
        expect(dayNames(late)[3]).toBe('Thu, Dec 31 Today');
    });

    test('ROOMS-8 a new room id starts again at this week', async () => {
        const el = render();
        $(el, '[data-nav="next"]').click();
        await flush();
        el.roomId = 'r-pre';
        await flush();
        expect($(el, '[data-week]').textContent).toBe('December 7 to 11, 2026');
    });

    test('ROOMS-8 each stretch says who is in the room, covers marked and part-stretches timed, and who from the room is absent, never why', () => {
        const data = smallCenter({
            absences: [{ ...absent('t-ana', '10:00', '11:00'), reason: 'Flu shot' }, absent('t-ben', '15:00', '16:00')],
            covers: [
                { id: 'c1', teacherId: 't-cara', roomId: 'r-tod', date: MONDAY, start: '10:00', end: '11:00' },
                { id: 'c2', teacherId: 't-cara', roomId: 'r-tod', date: MONDAY, start: '15:00', end: '16:00' }
            ]
        });
        data.center = { ...data.center, specialDays: [{ id: 's1', date: '2026-12-09', closed: true }] };
        const el = render(data);
        const morning = segs(el, MONDAY)[0];
        expect([morning.dataset.start, morning.dataset.end]).toEqual([undefined, undefined]);
        expect(morning.getAttribute('title')).toBe(
            'Toddlers, Monday, December 7, 7:00 AM to 12:30 PM: 2 teachers, needs 2. In the room: Ana Example 7:00 AM to 10:00 AM and 11:00 AM to 12:30 PM, Ben Sample, Cara Float (cover) 10:00 AM to 11:00 AM. Absent: Ana Example.'
        );
        // U13: in its day's list, read by a screen reader as it is shown on hover.
        expect(morning.querySelector('.sr').textContent).toBe(morning.getAttribute('title'));
        // D61, D70: the cell itself shows only its count, as the day grid does; the names are in its
        // title (hover) and spoken name, never drawn on the grid, however tall the stretch.
        expect(morning.querySelector('.seg-label').textContent).toBe('2 of 2');
        expect(morning.querySelectorAll('.seg-who')).toHaveLength(0);
        // A teacher there from before the stretch begins is timed from its start.
        expect(segs(el, MONDAY).at(-1).getAttribute('title')).toContain(
            'In the room: Ana Example, Ben Sample 2:30 PM to 3:00 PM and 4:00 PM to 6:00 PM, Cara Float (cover) 3:00 PM to 4:00 PM. Absent: Ben Sample.'
        );
        // D25: an absence's reason is never shown here.
        expect(`${el.shadowRoot.textContent} ${all(el, '[title]').map((n) => n.getAttribute('title')).join(' ')}`).not.toContain('Flu');
        // Closed stretches name nobody.
        expect(segs(el, '2026-12-09')[0].getAttribute('title')).toBe('Wednesday, December 9 is a closed day.');
    });

    test('ROOMS-8 absent is judged by the room\'s usual hours: a teacher split between two rooms is missed in each for their own hours there', () => {
        // Ana: usually Toddlers 7:00-11:00 and Pre-K 11:00-18:00 (home room Pre-K), absent all day.
        const data = smallCenter({ absences: [absent('t-ana', null, null)] });
        data.usualBlocks = data.usualBlocks.filter((b) => b.teacherId !== 't-ana').concat([
            { id: 'a1', teacherId: 't-ana', kind: 'room', roomId: 'r-tod', weekday: 1, start: '07:00', end: '11:00' },
            { id: 'a2', teacherId: 't-ana', kind: 'room', roomId: 'r-pre', weekday: 1, start: '11:00', end: '18:00' }
        ]);
        expect(planDay(data, MONDAY).teachers.find((t) => t.teacherId === 't-ana').homeRoomId).toBe('r-pre');
        const absentIn = (el, start) => {
            const seg = segs(el, MONDAY).find((s) => s.getAttribute('title').includes(`, ${start} to `));
            return /Absent: Ana Example/.test(seg.getAttribute('title'));
        };
        // Toddlers (not her home room): missed in the morning stretch, which her usual hours there
        // overlap; not in the stretches after 11:00.
        const tod = render(data);
        expect(segs(tod, MONDAY).map((s) => [s.getAttribute('title').split(': ')[0].split(', ').pop(), /Absent: Ana Example/.test(s.getAttribute('title'))])).toEqual([
            ['7:00 AM to 12:30 PM', true], ['12:30 PM to 2:30 PM', false], ['2:30 PM to 6:00 PM', false]
        ]);
        // Pre-K: missed too, for her afternoon there.
        expect(absentIn(render(data, { roomId: 'r-pre' }), '7:00 AM')).toBe(true);
    });

    test('ROOMS-8 a teacher absent only after their usual hours in the room is not listed as absent from it', () => {
        // Ben: usually Toddlers 7:00-15:00, absent 16:00-18:00, after he'd have gone home.
        const data = smallCenter({ absences: [absent('t-ben', '16:00', '18:00')] });
        data.usualBlocks = data.usualBlocks.map((b) => (b.teacherId === 't-ben' ? { ...b, end: '15:00' } : b));
        expect(planDay(data, MONDAY).teachers.find((t) => t.teacherId === 't-ben').homeRoomId).toBe('r-tod');
        const el = render(data);
        const titles = segs(el, MONDAY).map((s) => s.getAttribute('title'));
        expect(titles.at(-1)).toMatch(/3:00 PM to 6:00 PM: 1 teacher, needs 2, 1 under\. In the room: Ana Example\.$/);
        expect(titles.join(' ')).not.toContain('Absent');
    });

    test('ROOMS-8 a stretch with nobody in it says so; no stretch, tall or short, draws who as text; a teacher with no name reads (no name)', () => {
        const data = smallCenter({ absences: [absent('t-ana', '09:00', '09:10'), absent('t-ben', '09:00', '09:10')] });
        data.teachers = data.teachers.filter((t) => t.id !== 't-ben');
        data.teachers.push({ id: 't-ben', active: true, role: 'assistant' });
        const el = render(data);
        const gap = segs(el, MONDAY).find((s) => s.dataset.start === '09:00');
        expect(gap.getAttribute('title')).toContain('0 teachers, needs 2, 2 under. In the room: nobody. Absent: (no name), Ana Example.');
        // No stretch of the week draws a name or "In the room" as text: only its count, if any (a closed day says so).
        const drawn = all(el, '.column .seg').map((s) => s.querySelector('.seg-label')?.textContent ?? '');
        expect(drawn.length).toBeGreaterThan(10);
        for (const text of drawn) expect(text).toMatch(/^(\d+ of \d+|Closed day)?$/);
        expect(all(el, '.seg-who')).toHaveLength(0);
        // Tuesday has no usual week: nobody in the room, nobody absent from it.
        expect(segs(el, TUESDAY)[1].getAttribute('title')).toMatch(/In the room: nobody\.$/);
        const none = smallCenter();
        delete none.teachers;
        expect(segs(render(none), MONDAY)[0].getAttribute('title')).toMatch(/0 teachers, needs 2, 2 under\. In the room: nobody\.$/);
    });

    test('ROOMS-11 a week whose end the records miss is loaded in full by a holder that loads only dates outside what it holds', async () => {
        // The holder's rule, as kvellSalesforceApp has it: load only when the date asked for is outside
        // the range held, and then hold that date - 7 to date + 31.
        const host = document.createElement('div');
        const asked = [];
        const el = createElement('c-kvell-room-week', { is: KvellRoomWeek });
        // The ask goes to the frame (kvellApp passes it on), so it doesn't bubble past the week.
        host.addEventListener('needdata', () => asked.push('bubbled'));
        el.addEventListener('needdata', (e) => {
            const { date } = e.detail;
            asked.push(date);
            const held = el.data.range;
            if (date < held.from || date > held.to) el.data = { ...el.data, range: { from: addDays(date, -7), to: addDays(date, 31) } };
        });
        document.body.appendChild(host);
        Object.assign(el, { data: { ...smallCenter(), range: { from: '2026-11-29', to: '2027-01-06' } }, today: TUESDAY, roomId: 'r-tod' });
        host.appendChild(el);
        await flush();
        for (let i = 0; i < 4; i++) $(el, '[data-nav="next"]').click();
        await flush();
        await flush();
        expect($(el, '[data-week]').textContent).toBe('January 4 to 8, 2027');
        expect(asked).toEqual(['2027-01-07']);
        expect(all(el, '.unloaded')).toHaveLength(0);
        expect(texts(all(el, '.day-needs')).filter((t) => t === 'Not loaded yet')).toHaveLength(0);
    });

    test('ROOMS-9 one muted line under the week bar gives the room\'s age groups, child count and nap window, nap said once (U13, U17)', () => {
        const el = render();
        const facts = $(el, '[data-facts]');
        expect([facts.tagName, facts.className, facts.textContent]).toEqual(['P', 'facts kv-label', 'Toddlers · 8 children · Nap 12:30 PM to 2:30 PM']);
        // Straight after the week bar, as a teacher's week gives its facts; no card of its own.
        expect(facts.parentElement.previousElementSibling.className).toBe('bar');
        expect($(el, 'dl, .fact')).toBeNull();
        expect($(render(smallCenter(), { roomId: 'r-pre' }), '[data-facts]').textContent).toBe('Pre-K · 10 children · No nap');
    });

    test('ROOMS-43 Change the room, beside the facts, opens the room\'s editor on the Rooms screen (U17)', () => {
        const el = render(smallCenter(), { roomId: 'r-pre' });
        const navigate = jest.fn();
        el.addEventListener('navigate', navigate);
        const change = $(el, '[data-action="change"]');
        expect([change.textContent, change.className, change.previousElementSibling.dataset.facts]).toEqual(['Change the room', 'kv-button kv-button_secondary kv-button_small kv-focus', '']);
        change.click();
        expect(navigate.mock.calls[0][0].detail).toEqual({ screen: 'rooms', roomId: 'r-pre' });
        expect($(render({ ...smallCenter(), words: { room: 'class' } }), '[data-action="change"]').textContent).toBe('Change the class');
    });

    test('ROOMS-12 a room with more than one age group gives each in the fact line, in the Rooms screen\'s order (ROOMS-6)', () => {
        const data = smallCenter();
        data.rooms = data.rooms.map((r) => (r.id === 'r-tod' ? { ...r, ageGroupIds: ['pre', 'tod'] } : r));
        expect($(render(data), '[data-facts]').textContent).toBe('Pre-K; Toddlers · 8 children · Nap 12:30 PM to 2:30 PM');
        // An age group that is gone says so, after those that are known.
        data.rooms = data.rooms.map((r) => (r.id === 'r-tod' ? { ...r, ageGroupIds: ['gone', 'tod'] } : r));
        expect($(render(data), '[data-facts]').textContent).toBe('Toddlers; (missing age group) · 8 children · Nap 12:30 PM to 2:30 PM');
        data.rooms = data.rooms.map((r) => (r.id === 'r-tod' ? { ...r, ageGroupIds: [] } : r));
        expect($(render({ ...data, words: { ageGroup: 'class' } }), '[data-facts]').textContent).toBe('No class · 8 children · Nap 12:30 PM to 2:30 PM');
    });

    test('ROOMS-13 a day\'s name is a link, with the shared kv-link look and › when pointed at, as on a teacher\'s week (U13)', () => {
        expect(all(render(), '.day-name').every((b) => b.classList.contains('kv-link') && !b.classList.contains('kv-target'))).toBe(true);
        const css = require('fs').readFileSync(require('path').join(__dirname, '..', 'kvellRoomWeek.css'), 'utf8');
        expect(css).toMatch(/\.day-name:hover::after \{\s*content: '\\203A';/);
    });

    test('ROOMS-10 choosing an under stretch opens that day with Assign cover for it; nobody is suggested', () => {
        const el = render(smallCenter({ absences: [absent('t-ben', '09:00', '11:00')] }));
        const under = segs(el, MONDAY).find((s) => marks(s).includes('kv-mark-under'));
        expect(under.tagName).toBe('BUTTON');
        expect(under.getAttribute('aria-label')).toBe(
            'Toddlers, Monday, December 7, 9:00 AM to 11:00 AM: 1 teacher, needs 2, 1 under. In the room: Ana Example. Absent: Ben Sample. Assign cover.'
        );
        const handler = listen(el, 'openday');
        under.click();
        expect(handler.mock.calls[0][0].detail).toEqual({ date: MONDAY, roomId: 'r-tod', start: '09:00', end: '11:00' });
        expect(segs(el, MONDAY).filter((s) => s.tagName === 'BUTTON')).toHaveLength(1);
        // D23: Cara (free all day) and Dov (in another room) are never offered; no candidate wording.
        const said = `${el.shadowRoot.textContent} ${all(el, '[title]').map((n) => n.getAttribute('title')).join(' ')} ${all(el, '[aria-label]').map((n) => n.getAttribute('aria-label')).join(' ')}`;
        expect(said).not.toMatch(/Cara|Dov/);
        expect(said).not.toMatch(/could cover|available|suggest|free to|try /i);
        // Nothing to pick from: the only lists are the days, each named by its date (U13).
        expect(all(el, 'select, ol, [role="listbox"]')).toHaveLength(0);
        expect(all(el, '[role="list"]').map((l) => [l.tagName, l.getAttribute('aria-label')])).toEqual(
            ['Monday, December 7', 'Tuesday, December 8', 'Wednesday, December 9', 'Thursday, December 10', 'Friday, December 11'].map((d) => ['UL', `${d}, Needs 2, 1 at nap`])
        );
    });

    test('SHOW-31 SHOW-106 a room\'s week shares the grid\'s look: a count under in a white pill with no icon, closed time grey with no word (D103)', () => {
        const data = smallCenter({ absences: [absent('t-ben', '09:00', '11:00')] });
        data.center = { ...data.center, openTime: '08:00' };
        const el = render(data);
        const under = segs(el, MONDAY).find((s) => marks(s).includes('kv-mark-under'));
        expect([under.querySelector('svg'), under.textContent.trim()]).toEqual([null, '1 of 2']);
        const closed = segs(el, MONDAY).find((s) => marks(s).includes('kv-mark-closed'));
        expect([closed.textContent.trim(), closed.getAttribute('aria-hidden'), closed.querySelector('.kv-on-mark')]).toEqual(['', 'true', null]);
    });

    test('ROOMS-10 with the lead check on, a no-lead stretch (enough teachers, no lead) opens Assign cover too', () => {
        const data = leadCenter({
            absences: [absent('t-ana', '09:00', '11:00')],
            covers: [{ id: 'c1', teacherId: 't-cara', roomId: 'r-tod', date: MONDAY, start: '09:00', end: '11:00' }]
        });
        const el = render(data);
        const stretch = segs(el, MONDAY).find((s) => s.dataset.start === '09:00');
        expect([stretch.tagName, marks(stretch)]).toEqual(['BUTTON', ['kv-mark-nolead']]);
        expect(stretch.getAttribute('aria-label')).toBe(
            'Toddlers, Monday, December 7, 9:00 AM to 11:00 AM: 2 teachers, needs 2, no lead. In the room: Ben Sample, Cara Float (cover). Absent: Ana Example. Assign cover.'
        );
        const handler = listen(el, 'openday');
        stretch.click();
        expect(handler.mock.calls[0][0].detail).toEqual({ date: MONDAY, roomId: 'r-tod', start: '09:00', end: '11:00' });
        // With the check off (the default), the same stretch is steady and not a button.
        const off = render(smallCenter({ absences: data.absences, covers: data.covers }));
        expect(segs(off, MONDAY).find((s) => s.dataset.start === '09:00')).toBeUndefined();
        expect(segs(off, MONDAY).filter((s) => s.tagName === 'BUTTON')).toHaveLength(0);
    });

    test('ROOMS-10 a day\'s heading opens that day in Coverage for this room', () => {
        const el = render();
        const handler = listen(el, 'openday');
        const head = all(el, '.day-name')[2];
        expect(head.getAttribute('aria-label')).toBe('Wed, Dec 9: open Wednesday, December 9 in Coverage');
        head.click();
        expect(handler.mock.calls[0][0].detail).toEqual({ date: '2026-12-09', roomId: 'r-tod' });
    });

    test('ROOMS-11 a room that doesn\'t exist says so; All rooms goes back', () => {
        const el = render(smallCenter(), { roomId: 'nope' });
        expect($(el, '.message').textContent).toBe("This room doesn't exist. It may have been removed, or the link is out of date.");
        expect($(el, '.scroller, .facts, [data-nav]')).toBeNull();
        const handler = listen(el, 'navigate');
        $(el, '[data-action="back"]').click();
        // Going back to another screen is a link, its arrow drawn by the shared kv-link_back.
        expect([$(el, '[data-action="back"]').className, $(el, '[data-action="back"]').textContent, handler.mock.calls[0][0].detail]).toEqual(['kv-link kv-link_back kv-focus', 'All rooms', { screen: 'rooms' }]);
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
        document.body.appendChild(host);
        const el = createElement('c-kvell-room-week', { is: KvellRoomWeek });
        el.addEventListener('needdata', handler);
        Object.assign(el, { data, today: TUESDAY, roomId: 'r-tod' });
        host.appendChild(el);
        await flush();
        expect(texts(all(el, '.day-needs'))).toEqual(['Not loaded yet', 'Not loaded yet']);
        // Said once per day: the heading speaks; the column's copy is for the eye only.
        expect(column(el, '2026-12-10').querySelector('.unloaded').textContent).toBe('Not loaded yet');
        expect(column(el, '2026-12-10').querySelector('.unloaded').getAttribute('aria-hidden')).toBe('true');
        expect(column(el, '2026-12-10').querySelector('[role="note"]')).toBeNull();
        expect(segs(el, '2026-12-10')).toHaveLength(0);
        // The first day not covered is asked for, not the Monday the records already cover.
        expect(handler.mock.calls.map((c) => c[0].detail)).toEqual([{ date: '2026-12-10' }]);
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
        const data = smallCenter({ words: { room: 'class', rooms: 'classes', ageGroup: 'age band', nap: 'rest', teacher: 'educator', teachers: 'educators', under: 'short', cover: 'relief', closedDay: 'day off', absent: 'day away' },
            absences: [absent('t-ben', '09:00', '11:00')] });
        data.center = { ...data.center, specialDays: [{ id: 's1', date: '2026-12-09', closed: true }] };
        data.rooms = data.rooms.map((r) => (r.id === 'r-tod' ? { ...r, name: ' ' } : r));
        const el = render(data);
        expect($(el, '[data-action="back"]').textContent).toBe('All classes');
        expect($(el, '[data-facts]').textContent).toBe('Toddlers · 8 children · Rest 12:30 PM to 2:30 PM');
        const under = segs(el, MONDAY).find((s) => s.tagName === 'BUTTON');
        expect(under.getAttribute('aria-label')).toBe('(no name), Monday, December 7, 9:00 AM to 11:00 AM: 1 educator, needs 2, 1 short. In the class: Ana Example. Day away: Ben Sample. Assign relief.');
        expect(segs(el, '2026-12-09')[0].textContent.trim()).toBe('Day off');
        expect(segs(el, '2026-12-09')[0].getAttribute('title')).toBe('Wednesday, December 9 is a day off.');
        expect(el.shadowRoot.textContent).not.toContain('Closed');
        const missing = render(data, { roomId: 'x' });
        expect($(missing, '.message').textContent).toContain('This class doesn');
        data.rooms[0].active = false;
        expect($(render(data), '.message').textContent).toContain('on the Classes screen');
    });

    test('ROOMS-13 keyboard and screen reader: real buttons with names, today marked as the current date, steady stretches read in each day\'s list, closed ones left to the heading', () => {
        const data = smallCenter();
        data.center = { ...data.center, specialDays: [{ id: 's1', date: '2026-12-09', closed: true }] };
        const el = render(data);
        for (const button of all(el, 'button')) expect((button.getAttribute('aria-label') ?? button.textContent).trim()).not.toBe('');
        expect(all(el, '.day-name').map((b) => b.getAttribute('aria-current'))).toEqual([null, 'date', null, null, null]);
        // The spoken name starts with the words shown (WCAG 2.5.3), and the shown words are spaced.
        expect(all(el, '.day-name')[1].getAttribute('aria-label')).toBe('Tue, Dec 8 Today: open Tuesday, December 8 in Coverage');
        expect(dayNames(el).slice(0, 2)).toEqual(['Mon, Dec 7', 'Tue, Dec 8 Today']);
        for (const b of all(el, '.day-name')) expect(b.getAttribute('aria-label').startsWith(`${b.textContent}:`)).toBe(true);
        // Today is named with the shared Today pill, as on the day grid and the calendar; no filled
        // number circle and no local copy of the pill, and never the chosen look (kv-selected, D73).
        expect(all(el, '.kv-today').map((t) => [t.closest('.day-head').dataset.date, t.textContent.trim()])).toEqual([['2026-12-08', 'Today']]);
        const css = require('fs').readFileSync(require('path').join(__dirname, '..', 'kvellRoomWeek.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
        expect(css).not.toMatch(/today|day-number|border-radius|kv-blue\b|kv-white/);
        expect($(el, '.day-head .kv-selected, .column .kv-selected')).toBeNull();
        expect(segs(el, '2026-12-09').map((s) => [s.tagName, s.getAttribute('aria-hidden')])).toEqual([['LI', 'true']]);
        expect(segs(el, MONDAY).every((s) => s.tagName === 'LI' && s.querySelector('.sr').textContent === s.getAttribute('title'))).toBe(true);
        expect($(el, '[role="group"]').getAttribute('aria-label')).toBe('Choose a week');
        expect(all(el, '[class*="kv-focus"]').length).toBeGreaterThan(10);
    });

    test('ROOMS-11 data with no rooms, or a center with no special days, still reads plainly', () => {
        expect($(render({}), '.message').textContent).toContain("This room doesn't exist.");
        const data = smallCenter();
        data.center = { openTime: '07:00', closeTime: '18:00' };
        expect(all(render(data), 'ul.column').map((l) => l.getAttribute('aria-label'))).toEqual(
            ['Monday, December 7', 'Tuesday, December 8', 'Wednesday, December 9', 'Thursday, December 10', 'Friday, December 11'].map((d) => `${d}, Needs 2, 1 at nap`)
        );
    });

    test('ROOMS-8 the time down the left spans the open days only; a week with none open uses the center\'s hours', () => {
        const hours = (el) => { const h = texts(all(el, '.hour')); return [h[0], h[h.length - 1]]; };
        const data = smallCenter();
        data.center = { ...data.center, openTime: '08:00', closeTime: '17:00' };
        data.usualBlocks = data.usualBlocks.map((b) => ({ ...b, start: '08:00', end: '17:00' }));
        expect(hours(render(data))).toEqual(['8 AM', '4 PM']);
        // Each change is a new data set, as in Kvell (the rules keep plans per data set).
        expect(hours(render({ ...data, center: { ...data.center, openWeekdays: [] } }))).toEqual(['8 AM', '4 PM']);
        expect(hours(render({ ...data, center: { openWeekdays: [] } }))).toEqual(['7 AM', '5 PM']);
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
