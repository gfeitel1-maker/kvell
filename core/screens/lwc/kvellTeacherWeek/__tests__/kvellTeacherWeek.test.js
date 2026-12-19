import { createElement } from 'lwc';
import KvellTeacherWeek from 'c/kvellTeacherWeek';
import { smallCenter, awkwardCenter, MONDAY, TUESDAY } from 'kvell-test/testCenters';
import { flush, listen, clearPage, mount } from 'kvell-test/testSupport';

const WEDNESDAY = '2026-12-09';

function render(data, teacherId, today = MONDAY) {
    return mount('c-kvell-teacher-week', KvellTeacherWeek, { data, today, teacherId });
}

const $ = (el, selector) => el.shadowRoot.querySelector(selector);
// D216: the week's dates, the button between the arrows (as on Coverage).
const LABEL = '[data-action="choose-date"]';
const $$ = (el, selector) => [...el.shadowRoot.querySelectorAll(selector)];
const column = (el, date) => $(el, `.column[data-date="${date}"]`);
// Where the teacher is; the closed time before opening and after closing is drawn but left out (aria-hidden).
const segs = (el, date) => [...column(el, date).querySelectorAll('.seg:not([aria-hidden="true"])')];
const closedBands = (el, date) => [...column(el, date).querySelectorAll('.seg[aria-hidden="true"]')];
const shown = (el, date) => segs(el, date).map((s) => s.querySelector('.seg-label')?.textContent ?? '');
const said = (el, date) => segs(el, date).map((s) => s.querySelector('.sr').textContent);

afterEach(() => {
    clearPage();
});

describe('one teacher\'s week', () => {
    test('TEACH-13 the week containing today: days across the top, time down the left with hour lines (D42, D69)', () => {
        const el = render(smallCenter(), 't-ana', WEDNESDAY);
        // Headed "Mon, Dec 7" on one line, as one room's week heads its days (U13).
        expect($$(el, '.day-head').map((h) => h.querySelector('.day-name').textContent))
            .toEqual(['Mon, Dec 7', 'Tue, Dec 8', 'Wed, Dec 9', 'Thu, Dec 10', 'Fri, Dec 11']);
        expect($(el, LABEL).textContent).toBe('Dec 7 to 11, 2026');
        expect($$(el, '.hour').map((h) => h.textContent)).toEqual(['7 AM', '8 AM', '9 AM', '10 AM', '11 AM', '12 PM', '1 PM', '2 PM', '3 PM', '4 PM', '5 PM']);
        expect($$(el, '.line_hour').length).toBe(10);
        expect($$(el, '.line_half').length).toBe(11);
        // The shared time-grid frame and stretches with words on the shared backing (D68).
        expect([$(el, '.scroller').classList.contains('kv-grid'), $(el, '.seg-label').classList.contains('kv-on-mark')]).toEqual([true, true]);
        expect($(el, '.body').getAttribute('style')).toBe('grid-template-columns:64px repeat(5, minmax(120px, 1fr));min-width:664px;height:990px');
        const today = $(el, '.day-head[data-date="2026-12-09"]');
        // Today has one look on every week: the shared pill, in words (not a blue day name).
        // A day heading is a link, with the shared kv-link look, as on one room's week (U13).
        expect([today.getAttribute('aria-current'), today.className, today.querySelector('.kv-today').textContent]).toEqual(['date', 'day-head kv-link kv-focus', 'Today']);
        expect($$(el, '.kv-today').length).toBe(1);
        expect($(el, LABEL).className).toBe('kv-date-button kv-focus');
        // The spoken name starts with the visible words, so "click Dec 9" works by voice (WCAG 2.5.3).
        expect(today.getAttribute('aria-label')).toBeNull();
        expect(today.textContent).toBe('Wed, Dec 9Today, Wed, Dec 9: open this day in Coverage');
        expect(today.querySelector('.sr').textContent).toBe(', Wed, Dec 9: open this day in Coverage');
        expect($(el, '.day-head[data-date="2026-12-07"]').getAttribute('aria-current')).toBeNull();
    });

    test('TEACH-663 the week moves between Coverage\'s arrows; off today\'s week, the mark goes back to it, focus on the week\'s dates', async () => {
        const el = render(smallCenter(), 't-ana');
        const mark = () => $(el, '[data-nav="today"]');
        // No "This week" (D216): it names the start page now (D214). On today's week, no mark.
        expect([$(el, '[data-nav="this"]'), mark()]).toEqual([null, null]);
        // The same square arrows as Coverage's, drawn icons named in words (D193).
        expect(['previous', 'next'].map((n) => [$(el, `[data-nav="${n}"]`).className, $(el, `[data-nav="${n}"]`).getAttribute('aria-label'),
            $(el, `[data-nav="${n}"] .kv-icon`).className])).toEqual([
            ['kv-button kv-button_secondary kv-button_step kv-focus', 'Previous week', 'kv-icon kv-icon_back'],
            ['kv-button kv-button_secondary kv-button_step kv-focus', 'Next week', 'kv-icon kv-icon_forward']
        ]);
        expect($(el, '.kv-date-nav').getAttribute('aria-label')).toBe('Choose a week');
        $(el, '[data-nav="previous"]').click();
        await flush();
        expect($(el, LABEL).textContent).toBe('Nov 30 to Dec 4, 2026');
        expect(shown(el, '2026-11-30')).toEqual(['Toddlers']);
        expect([mark().className, mark().getAttribute('aria-label'), mark().querySelector('.kv-icon').className])
            .toEqual(['kv-today-mark kv-focus', 'Back to today', 'kv-icon kv-icon_today']);
        mark().focus();
        mark().click();
        await flush();
        expect([$(el, LABEL).textContent, mark()]).toEqual(['Dec 7 to 11, 2026', null]);
        expect(el.shadowRoot.activeElement).toBe($(el, LABEL));
        $(el, '[data-nav="next"]').click();
        $(el, '[data-nav="next"]').click();
        await flush();
        expect($(el, LABEL).textContent).toBe('Dec 21 to 25, 2026');
        el.teacherId = 't-ben';
        await flush();
        expect($(el, LABEL).textContent).toBe('Dec 7 to 11, 2026');
        expect([el.data.teachers.length, el.today, el.teacherId]).toEqual([4, MONDAY, 't-ben']);
    });

    test('TEACH-663 the week\'s dates open a month, as Coverage\'s date does: a day chosen shows its week; Escape closes it, focus back', async () => {
        const el = render(smallCenter(), 't-ana');
        const month = () => $(el, 'c-kvell-month');
        expect([$(el, LABEL).getAttribute('aria-label'), $(el, LABEL).getAttribute('aria-expanded'), month()]).toEqual(['Dec 7 to 11, 2026. Choose a week', 'false', null]);
        $(el, LABEL).click();
        await flush();
        expect([$(el, LABEL).getAttribute('aria-expanded'), month().className, month().value, month().label]).toEqual(['true', 'kv-month-pop', MONDAY, 'Choose a week']);
        month().dispatchEvent(new CustomEvent('pick', { detail: { value: '2027-01-14' } }));
        await flush();
        expect([month(), $(el, LABEL).textContent, el.shadowRoot.activeElement]).toEqual([null, 'Jan 11 to 15, 2027', $(el, LABEL)]);
        $(el, LABEL).click();
        await flush();
        month().dispatchEvent(new CustomEvent('pick', { detail: { value: '2026-11-25' } }));
        await flush();
        expect($(el, LABEL).textContent).toBe('Nov 23 to 27, 2026');
        $(el, LABEL).click();
        await flush();
        month().dispatchEvent(new CustomEvent('close'));
        await flush();
        expect([month(), el.shadowRoot.activeElement]).toEqual([null, $(el, LABEL)]);
        // Focus leaving the dates and their month closes it.
        $(el, LABEL).click();
        await flush();
        $(el, '.kv-date-pick').dispatchEvent(new FocusEvent('focusout', { relatedTarget: month() }));
        await flush();
        expect(month()).not.toBeNull();
        $(el, '.kv-date-pick').dispatchEvent(new FocusEvent('focusout', { relatedTarget: $(el, '[data-nav="next"]') }));
        await flush();
        expect(month()).toBeNull();
    });

    test('TEACH-663 at 900px and wider, Coverage\'s bar: the way back, their name as the title with their role beside it, the week, the search; what it sends is passed on', async () => {
        const head = { words: undefined, teachers: [], rooms: [], absence: '', undoShown: false, undoDisabled: 'true', undoTitle: '', note: 'Saved.',
            locations: [], location: undefined, overview: false, leaving: false };
        const el = mount('c-kvell-teacher-week', KvellTeacherWeek, { data: smallCenter(), today: MONDAY, teacherId: 't-ben', head });
        const heading = $(el, 'c-kvell-heading');
        expect([heading.bar, heading.heading, heading.note, $(el, '.week-bar')]).toEqual([true, 'Ben Sample', 'Saved.', null]);
        // In the heading's slots: the way back first, their role beside the title, the week in the middle.
        expect([...heading.children].map((c) => [c.getAttribute('slot'), c.className])).toEqual([
            ['back', 'kv-link kv-link_back kv-focus'], ['start', 'who'], [null, 'kv-date-nav']
        ]);
        expect($(el, '.who .facts').textContent).toBe('Assistant');
        expect($(el, 'section').className).toBe('week week_bar kv-enter');
        const sent = ['choose', 'undo', 'location', 'overview', 'query'].map((name) => [name, listen(el, name)]);
        heading.dispatchEvent(new CustomEvent('choose', { detail: { kind: 'room', id: 'r-pre' } }));
        heading.dispatchEvent(new CustomEvent('undo'));
        heading.dispatchEvent(new CustomEvent('location', { detail: { id: 'l2' } }));
        heading.dispatchEvent(new CustomEvent('overview'));
        heading.dispatchEvent(new CustomEvent('query', { detail: { query: 'Ana' } }));
        expect(sent.map(([name, fn]) => [name, fn.mock.calls.length, fn.mock.calls[0][0].detail ?? null])).toEqual([
            ['choose', 1, { kind: 'room', id: 'r-pre' }], ['undo', 1, null], ['location', 1, { id: 'l2' }], ['overview', 1, null], ['query', 1, { query: 'Ana' }]
        ]);
        // The frame's calls reach the heading: the search, the title, the location.
        heading.focusSearch = jest.fn();
        heading.clearSearch = jest.fn();
        heading.focusTitle = jest.fn();
        heading.focusLocationButton = jest.fn();
        el.focusSearch();
        el.clearSearch();
        el.focusTitle();
        el.focusLocationButton();
        expect([heading.focusSearch, heading.clearSearch, heading.focusTitle, heading.focusLocationButton].map((f) => f.mock.calls.length)).toEqual([1, 1, 1, 1]);
        // Narrower the frame's title row holds the title and the search; the week's own bar sits under it.
        el.head = null;
        await flush();
        expect([$(el, 'c-kvell-heading'), [...$(el, '.week-bar').children].map((c) => c.className)]).toEqual([null, ['kv-link kv-link_back kv-focus', 'who', 'kv-date-nav']]);
        expect(() => [el.focusSearch(), el.clearSearch(), el.focusTitle(), el.focusLocationButton()]).not.toThrow();
    });

    test('TEACH-13 a day\'s heading opens that day on the grid', () => {
        const el = render(smallCenter(), 't-ana');
        const opened = listen(el, 'openday');
        $(el, '.day-head[data-date="2026-12-08"]').click();
        expect(opened.mock.calls[0][0].detail).toEqual({ date: TUESDAY });
    });

    test('TEACH-13 the days shown are the center\'s open weekdays; with none set, Monday to Friday; with an empty list, every day', () => {
        const days = (center) => $$(render({ ...smallCenter(), center }, 't-ana'), '.day-head').map((h) => h.dataset.date);
        expect(days({ ...smallCenter().center, openWeekdays: ['2', 4, 9, 'x'] })).toEqual(['2026-12-08', '2026-12-10']);
        expect(days({ openTime: '07:00', closeTime: '18:00' })).toEqual(['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11']);
        expect(days({ ...smallCenter().center, openWeekdays: [] }).length).toBe(7);
    });

    test('TEACH-14 shows where they are from the coverage rules: room, break, planning time, absent (never why), all in words', () => {
        const data = smallCenter({
            usualBlocks: [
                ...smallCenter().usualBlocks,
                { id: 'b5', teacherId: 't-ana', kind: 'break', weekday: 1, start: '12:00', end: '12:30' },
                { id: 'b6', teacherId: 't-ana', kind: 'planning', weekday: 1, start: '13:00', end: '14:00' }
            ],
            absences: [{ id: 'x1', teacherId: 't-ana', date: MONDAY, start: '15:00', end: '16:00', reason: 'A private reason' }]
        });
        const el = render(data, 't-ana');
        expect(shown(el, MONDAY)).toEqual(['Toddlers', 'Break', 'Toddlers', 'Planning time', 'Toddlers', 'Absent', 'Toddlers']);
        expect(said(el, MONDAY)).toEqual([
            'Mon, Dec 7, 7:00 AM to 12:00 PM: in Toddlers.',
            'Mon, Dec 7, 12:00 PM to 12:30 PM: on break.',
            'Mon, Dec 7, 12:30 PM to 1:00 PM: in Toddlers.',
            'Mon, Dec 7, 1:00 PM to 2:00 PM: planning time.',
            'Mon, Dec 7, 2:00 PM to 3:00 PM: in Toddlers.',
            'Mon, Dec 7, 3:00 PM to 4:00 PM: absent.',
            'Mon, Dec 7, 4:00 PM to 6:00 PM: in Toddlers.'
        ]);
        expect(segs(el, MONDAY).map((s) => s.className)).toEqual([
            'seg seg_room kv-mark-ok kv-target kv-focus seg_movable', 'seg seg_break kv-mark-break kv-target kv-focus seg_movable', 'seg seg_room kv-mark-ok kv-target kv-focus seg_movable', 'seg seg_planning kv-mark-break kv-target kv-focus seg_movable',
            'seg seg_room kv-mark-ok kv-target kv-focus seg_movable', 'seg seg_absent kv-mark-absent', 'seg seg_room kv-mark-ok kv-target kv-focus seg_movable'
        ]);
        expect(segs(el, MONDAY)[1].getAttribute('style')).toBe('top:450px;height:45px');
        expect(segs(el, MONDAY)[1].getAttribute('title')).toBe('Mon, Dec 7, 12:00 PM to 12:30 PM: on break.');
        expect(el.shadowRoot.innerHTML).not.toContain('A private reason');
        expect(column(el, TUESDAY).querySelector('.note').textContent).toBe('Not scheduled');
    });

    test('TEACH-14 covering is tinted like a cover; on shift and double-booked are said in words', () => {
        const el = render(awkwardCenter(), 'e');
        expect(shown(el, MONDAY)).toEqual(['On shift', 'Covering One lead', 'On shift']);
        expect(segs(el, MONDAY).map((s) => s.className)).toEqual(['seg seg_onShift kv-mark-shift kv-target kv-focus seg_movable', 'seg seg_cover kv-mark-cover kv-target kv-focus', 'seg seg_onShift kv-mark-shift kv-target kv-focus seg_movable']);
        expect(said(el, MONDAY)[0]).toBe('Mon, Dec 7, 7:30 AM to 8:00 AM: on shift, in no room.');
        expect(said(el, MONDAY)[1]).toBe('Mon, Dec 7, 8:00 AM to 10:00 AM: covering One lead.');
        const d = render(awkwardCenter(), 'd');
        expect(shown(d, MONDAY)).toEqual(['No age group', 'Double-booked: One lead and Two leads', 'No age group']);
        // Counted in no room: the plain mark with its own outline, never the striped "under" mark of a room under ratio.
        expect(segs(d, MONDAY)[1].className).toBe('seg seg_conflict kv-mark-double');
        expect(said(d, MONDAY)[1]).toBe('Mon, Dec 7, 2:00 PM to 3:00 PM: double-booked in One lead and Two leads, counted in neither.');
    });

    test('TEACH-14 the center\'s own words; a room not on the list shows as (no name); a short stretch keeps its words for hover and screen readers', () => {
        const words = { covering: 'subbing in', break: 'rest', absent: 'out', room: 'classroom', planning: 'prep', lead: 'head teacher', assistant: 'aide' };
        const data = smallCenter({
            words,
            teachers: [{ id: 't-x', name: 'Xan', role: 'assistant', qualifiedLead: true, active: true }],
            usualBlocks: [
                { id: '1', teacherId: 't-x', kind: 'room', roomId: 'r-gone', weekday: 1, start: '07:00', end: '09:00' },
                { id: '2', teacherId: 't-x', kind: 'break', weekday: 1, start: '09:00', end: '09:10' },
                { id: '3', teacherId: 't-x', kind: 'onShift', weekday: 1, start: '09:10', end: '10:00' },
                { id: '4', teacherId: 't-x', kind: 'planning', weekday: 1, start: '10:00', end: '11:00' }
            ],
            rooms: [...smallCenter().rooms, { id: 'r-gone', active: true, childCount: 0, ageGroupIds: [] }],
            covers: [{ id: 'c1', teacherId: 't-x', roomId: 'r-pre', date: MONDAY, start: '11:00', end: '12:00' }],
            absences: [{ id: 'a1', teacherId: 't-x', date: MONDAY, start: '12:00', end: '13:00' }]
        });
        const el = render(data, 't-x');
        expect(shown(el, MONDAY)).toEqual(['(no name)', '', 'On shift', 'Prep', 'Subbing in Pre-K', 'Out']);
        expect(said(el, MONDAY)[1]).toBe('Mon, Dec 7, 9:00 AM to 9:10 AM: on rest.');
        expect(said(el, MONDAY)[2]).toBe('Mon, Dec 7, 9:10 AM to 10:00 AM: on shift, in no classroom.');
        expect($(el, '.facts').textContent).toBe('Aide · qualified as head teacher');
        expect($(el, '[data-action="absence"]').textContent).toBe('Record absence');
        expect(render({ ...data, words: { absence: 'time off' } }, 't-x').shadowRoot.querySelector('[data-action="absence"]').textContent).toBe('Record time off');
    });

    test('TEACH-14 the week is named by the teacher, or by the center\'s word for a teacher', () => {
        const words = { teacher: 'educator' };
        const data = smallCenter({ words, teachers: [{ id: 't-x', name: ' Xan ', role: 'lead' }, { id: 't-n', name: '  ', role: 'lead' }] });
        expect(render(data, 't-x').shadowRoot.querySelector('.week').getAttribute('aria-label')).toBe("Xan's week");
        expect(render(data, 't-n').shadowRoot.querySelector('.week').getAttribute('aria-label')).toBe("One educator's week");
        expect(render(data, 't-gone').shadowRoot.querySelector('.week').getAttribute('aria-label')).toBe("One educator's week");
    });

    test('TEACH-14 time outside opening hours stretches the grid; a whole-day absence doesn\'t', () => {
        const data = smallCenter({
            usualBlocks: [{ id: '1', teacherId: 't-ana', kind: 'room', roomId: 'r-tod', weekday: 1, start: '06:30', end: '18:00' }],
            absences: [{ id: 'x', teacherId: 't-ana', date: TUESDAY, start: null, end: null }]
        });
        const el = render(data, 't-ana');
        expect($$(el, '.hour')[0].textContent).toBe('6 AM');
        expect($$(el, '.hour').pop().textContent).toBe('5 PM');
        expect(shown(el, TUESDAY)).toEqual(['Absent']);
        expect(segs(el, TUESDAY)[0].getAttribute('style')).toBe('top:0px;height:1080px');
    });

    test('TEACH-15 an absence\'s reason and a request\'s text never appear', () => {
        const data = smallCenter({
            absences: [{ id: 'x', teacherId: 't-ana', date: MONDAY, start: null, end: null, reason: 'Family matter' }],
            requests: [{ id: 'q', teacherId: 't-ana', text: 'Please may I have the day' }]
        });
        const el = render(data, 't-ana');
        expect(el.shadowRoot.innerHTML).not.toContain('Family matter');
        expect(el.shadowRoot.innerHTML).not.toContain('Please may I have the day');
    });

    test('TEACH-16 SHOW-107 a closed day, a day not loaded and a day that can\'t be worked out each say so in words', () => {
        const data = smallCenter({
            center: { ...smallCenter().center, specialDays: [{ id: 's', date: TUESDAY, label: 'Staff day', closed: true }] },
            range: { from: '2026-12-01', to: WEDNESDAY }
        });
        const el = render(data, 't-ana');
        expect(shown(el, TUESDAY)).toEqual(['Closed day']);
        expect(segs(el, TUESDAY)[0].className).toBe('seg seg_whole kv-mark-closed');
        // D104: the mark says the center's word; the sentence, with why, on hover and to a screen reader (SHOW-107).
        expect(said(el, TUESDAY)).toEqual(['Not open on Tue, Dec 8. Staff day.']);
        expect(segs(el, TUESDAY)[0].getAttribute('title')).toBe('Not open on Tue, Dec 8. Staff day.');
        expect(shown(el, '2026-12-10')).toEqual(['Not loaded yet']);
        expect(segs(el, '2026-12-10')[0].className).toBe('seg seg_whole kv-mark-unknown');
        const broken = render(smallCenter({ center: { ...smallCenter().center, openTime: 'early' } }), 't-ana');
        expect(shown(broken, MONDAY)).toEqual(["Check the center's opening hours in Setup."]);
        expect($$(broken, '.hour')[0].textContent).toBe('7 AM');
    });

    test('TEACH-16 an unknown teacher says so and offers the way back', () => {
        const el = render(smallCenter(), 't-nobody');
        const moved = listen(el, 'navigate');
        expect($(el, '.missing p').textContent).toBe("This teacher isn't on the list.");
        expect($(el, '.scroller')).toBeNull();
        $(el, '[data-action="back"]').click();
        expect(moved.mock.calls[0][0].detail).toEqual({ screen: 'teachers' });
        const none = render({ ...smallCenter(), teachers: undefined, words: { teachers: 'staff', teacher: 'staff member' } }, undefined);
        expect(none.shadowRoot.querySelector('[data-action="back"]').textContent).toBe('All staff');
    });

    test('TEACH-16 nothing shows until there is data and a date', () => {
        const el = createElement('c-kvell-teacher-week', { is: KvellTeacherWeek });
        document.body.appendChild(el);
        expect($(el, '.week')).toBeNull();
    });

    test('TEACH-16 an inactive teacher says their usual schedule doesn\'t count; an odd or missing role shows as it is', () => {
        const data = smallCenter({
            teachers: [{ id: 't-i', name: '  ', role: 'Coordinator', active: false }, { id: 't-n', name: 'Nor' }],
            rooms: undefined,
            absences: [{ id: 'x', teacherId: 't-i', date: MONDAY, start: '09:00', end: '10:00' }]
        });
        const el = render(data, 't-i');
        expect($(el, '.inactive').textContent).toBe('Inactive');
        expect($(el, '.facts').textContent).toBe('Coordinator');
        expect(shown(el, MONDAY)).toEqual(['Absent']);
        const n = render(data, 't-n');
        expect(n.shadowRoot.querySelector('.facts').textContent).toBe('No role');
        expect(n.shadowRoot.querySelector('.inactive')).toBeNull();
    });

    test('TEACH-16 a week with no day loaded still draws a day\'s hours, each day saying it isn\'t loaded', () => {
        const data = smallCenter({ center: { openWeekdays: [6, 7] }, range: { from: '2026-01-01', to: '2026-01-31' } });
        const el = render(data, 't-ana');
        expect($$(el, '.hour')[0].textContent).toBe('7 AM');
        expect($$(el, '.hour').pop().textContent).toBe('5 PM');
        expect(shown(el, '2026-12-12')).toEqual(['Not loaded yet']);
        expect(column(el, '2026-12-12').querySelector('.note')).toBeNull();
    });

    test('TEACH-16 days the records don\'t cover are asked for, the first such day of the week, once each (as ROOMS-11)', async () => {
        const data = smallCenter({ range: { from: '2026-11-30', to: WEDNESDAY } });
        const el = render(data, 't-ana');
        const asked = listen(el, 'needdata');
        await flush();
        // (This week's Thursday was asked for on the first render, before this listener; see the next test.)
        expect(asked).not.toHaveBeenCalled();
        $(el, '[data-nav="next"]').click();
        await flush();
        // Next week past the range: its Monday is asked for.
        expect(asked.mock.calls.map((c) => c[0].detail)).toEqual([{ date: '2026-12-14' }]);
        expect(shown(el, '2026-12-14')).toEqual(['Not loaded yet']);
        // The records arriving for that week: nothing more is asked for.
        el.data = { ...data, range: { from: '2026-12-07', to: '2027-01-14' } };
        await flush();
        expect(asked).toHaveBeenCalledTimes(1);
        expect(shown(el, '2026-12-14')).toEqual(['Toddlers']);
        // Previous week outside the records: its first day not held is asked for, once.
        $(el, '[data-nav="previous"]').click();
        $(el, '[data-nav="previous"]').click();
        await flush();
        expect(asked.mock.calls.map((c) => c[0].detail)).toEqual([{ date: '2026-12-14' }, { date: '2026-11-30' }]);
        el.data = { ...el.data };
        await flush();
        expect(asked).toHaveBeenCalledTimes(2);
    });

    test('TEACH-16 the week the screen opens on asks for its first day not held, mid-week when only its end is missing', async () => {
        const asked = [];
        const el = createElement('c-kvell-teacher-week', { is: KvellTeacherWeek });
        el.addEventListener('needdata', (e) => asked.push(e.detail.date));
        el.data = smallCenter({ range: { from: '2026-11-30', to: WEDNESDAY } });
        el.today = MONDAY;
        el.teacherId = 't-ana';
        document.body.appendChild(el);
        await flush();
        expect(asked).toEqual(['2026-12-10']);
        // A fully held week asks for nothing.
        const held = listen(render(smallCenter(), 't-ana'), 'needdata');
        await flush();
        expect(held).not.toHaveBeenCalled();
    });

    test('TEACH-13 the bar starts with the way back to all teachers, keeping this teacher chosen', () => {
        const el = render(smallCenter({ words: { teachers: 'educators' } }), 't-ben');
        const moved = listen(el, 'navigate');
        const back = $(el, '.week-bar > button');
        // A link back to another screen, its arrow drawn by the shared kv-link_back.
        expect([back.dataset.action, back.className, back.textContent]).toEqual(['back', 'kv-link kv-link_back kv-focus', 'All educators']);
        back.click();
        expect(moved.mock.calls[0][0].detail).toEqual({ screen: 'teachers', teacherId: 't-ben' });
    });

    test('TEACH-24 no "a" or "an" is guessed before the center\'s words: a word that breaks the guess never reads wrong', () => {
        // "unit" takes "a" though it starts with a vowel; "hour off" takes "an" though it starts with h.
        const words = { room: 'unit', absence: 'hour off', teacher: 'educator' };
        const data = smallCenter({
            words,
            usualBlocks: [
                { id: '1', teacherId: 't-ana', kind: 'onShift', weekday: 1, start: '09:00', end: '10:00' },
                { id: '2', teacherId: 't-ana', kind: 'room', roomId: 'r-gone', weekday: 2, start: '09:00', end: '10:00' }
            ]
        });
        const el = render(data, 't-ana');
        const text = el.shadowRoot.textContent;
        expect(text).toContain('in no unit');
        expect(text).toContain("The unit their usual schedule names isn't on the list");
        expect($(el, '[data-action="absence"]').textContent).toBe('Record hour off');
        expect(text).not.toMatch(/\b(a|an) (unit|hour off|educator)\b/i);
        // No plural made by adding "s": "worry" would read "worrys".
        const plural = render(smallCenter({ ...data, words: { ...words, problem: 'worry' } }), 't-ana');
        expect(plural.shadowRoot.querySelector('.problems-gutter').textContent).toBe('Worry notes');
        expect(plural.shadowRoot.textContent).not.toMatch(/worrys/i);
    });

    test('TEACH-17 "Record an absence" sends navigate to Leave with this teacher', () => {
        const el = render(smallCenter(), 't-ben');
        const moved = listen(el, 'navigate');
        $(el, '[data-action="absence"]').click();
        expect(moved.mock.calls[0][0].detail).toEqual({ screen: 'leave', teacherId: 't-ben' });
    });

    test('TEACH-17 an inactive teacher\'s week doesn\'t offer "Record absence", which Leave would refuse', () => {
        const el = render(smallCenter({ teachers: [{ id: 't-ana', name: 'Ana Example', role: 'lead', active: false }] }), 't-ana');
        expect([$(el, '[data-action="absence"]'), $(el, '[data-action="assign"]'), $(el, '.week-actions')]).toEqual([null, null, null]);
    });

    test('TEACH-663 the everyday actions are the shared small buttons, one main: Record absence, then Assign cover; no Change usual schedule or Make inactive', () => {
        const el = render(smallCenter({ words: { usualSchedule: 'regular week' } }), 't-ben');
        const actions = [...$(el, '.week-actions').querySelectorAll('button')];
        expect(actions.map((b) => [b.dataset.action, b.className])).toEqual([
            ['absence', 'kv-button kv-button_small kv-focus'], ['assign', 'kv-button kv-button_secondary kv-button_small kv-focus']
        ]);
        expect($(el, '.week-actions').getAttribute('aria-label')).toBe('Actions for Ben Sample');
        // Their usual schedule and Active are on their card beside the week (TEACH-664).
        expect([$(el, '[data-action="schedule"]'), $(el, '[data-action="inactive"]')]).toEqual([null, null]);
    });

    test('SHOW-10 a whole-day absence is read aloud as all day, never 12:00 AM to 12:00 AM', () => {
        const el = render(smallCenter({ absences: [{ id: 'a1', teacherId: 't-ana', date: MONDAY }] }), 't-ana');
        expect(said(el, MONDAY)).toEqual(['Mon, Dec 7, all day: absent.']);
        expect(segs(el, MONDAY)[0].getAttribute('title')).toBe('Mon, Dec 7, all day: absent.');
    });

    test('TEACH-664 their card beside the week, opened on them, staying: no Close and no way to the week it is beside', async () => {
        const el = render(smallCenter(), 't-ben');
        await flush();
        const card = $(el, '.side c-kvell-teacher-card');
        expect([card.place, $(el, '.side').getAttribute('aria-label')]).toEqual(['week', 'Ben Sample\'s card']);
        const inCard = (selector) => card.shadowRoot.querySelector(selector);
        expect([inCard('[data-editor-title]').textContent, inCard('[data-action="close"]'), inCard('[data-action="week"]')]).toEqual(['Ben Sample', null, null]);
        // Escape on the card doesn't put it away.
        inCard('[data-panel="details"]').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        await flush();
        expect(inCard('[data-editor-title]').textContent).toBe('Ben Sample');
        // Another teacher: the card follows.
        el.teacherId = 't-ana';
        await flush();
        await flush();
        expect(inCard('[data-editor-title]').textContent).toBe('Ana Example');
        // An unknown teacher has no card.
        el.teacherId = 't-nobody';
        await flush();
        expect($(el, 'c-kvell-teacher-card')).toBeNull();
    });

    test('TEACH-664 the card\'s saves go out as the week\'s, and the answers and records reach it; Active is in its Role (D211)', async () => {
        const el = render(smallCenter(), 't-ben');
        await flush();
        const card = $(el, 'c-kvell-teacher-card');
        const saved = listen(el, 'save');
        const inCard = (selector) => card.shadowRoot.querySelector(selector);
        inCard('[data-fold="role"]').click();
        await flush();
        const active = inCard('input[data-field="active"]');
        active.checked = false;
        active.dispatchEvent(new CustomEvent('change'));
        active.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
        await flush();
        const change = saved.mock.calls.at(-1)?.[0].detail.change;
        expect([change?.type, change?.kind, change?.record?.id, change?.record?.active]).toEqual(['saveRecord', 'teacher', 't-ben', false]);
        // The answer reaches the card, as do the records after it.
        const data = smallCenter({ teachers: smallCenter().teachers.map((t) => (t.id === 't-ben' ? { ...t, active: false } : t)) });
        el.data = data;
        el.saved = { token: change.token, ok: true };
        await flush();
        expect([card.saved, card.data]).toEqual([{ token: change.token, ok: true }, data]);
        expect($(el, '.inactive').textContent).toBe('Inactive');
        // A navigate from the card goes out as the week's.
        const moved = listen(el, 'navigate');
        card.dispatchEvent(new CustomEvent('navigate', { detail: { screen: 'tosend', messageId: 'm1' } }));
        expect(moved.mock.calls[0][0].detail).toEqual({ screen: 'tosend', messageId: 'm1' });
    });

    test('TEACH-16 a day\'s problems for this teacher are said under its heading: an inactive room, a room not on the list, an inactive teacher', () => {
        const rooms = smallCenter().rooms.map((r) => (r.id === 'r-pre' ? { ...r, active: false } : r));
        const data = smallCenter({
            rooms,
            words: { usualSchedule: 'regular week', cover: 'sub', problem: 'issue', room: 'classroom' },
            usualBlocks: [
                { id: '1', teacherId: 't-ana', kind: 'room', roomId: 'r-pre', weekday: 1, start: '07:00', end: '18:00' },
                { id: '2', teacherId: 't-ana', kind: 'room', roomId: 'r-gone', weekday: 2, start: '07:00', end: '18:00' },
                { id: '3', teacherId: 't-ana', kind: 'break', weekday: 2, start: '12:00', end: '12:30' },
                { id: '4', teacherId: 't-ben', kind: 'room', roomId: 'r-pre', weekday: 1, start: '07:00', end: '18:00' }
            ],
            covers: [
                { id: 'c1', teacherId: 't-ana', roomId: 'r-pre', date: '2026-12-09', start: '09:00', end: '10:00' },
                { id: 'c2', teacherId: 't-ana', roomId: 'r-gone', date: '2026-12-10', start: '09:00', end: '10:00' }
            ]
        });
        const el = render(data, 't-ana');
        const problems = (date) => [...$(el, `.day-problems[data-date="${date}"]`).querySelectorAll('.problem')].map((p) => p.textContent);
        expect($(el, '.problems-gutter').textContent).toBe('Issue notes');
        expect(problems(MONDAY)).toEqual(["Pre-K is inactive, so their regular week there doesn't count."]);
        expect(problems(TUESDAY)).toEqual(["The classroom their regular week names isn't on the list, so it doesn't count."]);
        expect(problems('2026-12-09')).toEqual(["Pre-K is inactive, so their sub there doesn't count."]);
        expect(problems('2026-12-10')).toEqual(["The classroom their sub names isn't on the list, so it doesn't count."]);
        expect(problems('2026-12-11')).toEqual([]);
        expect($(el, `.day-problems[data-date="${MONDAY}"]`).getAttribute('aria-label')).toBe('Mon, Dec 7: issue notes');
        expect(column(el, MONDAY).querySelector('.note')).toBeNull(); // the problem says why the day is blank
        expect(column(el, '2026-12-11').querySelector('.note').textContent).toBe('Not scheduled');
        const inactive = render(smallCenter({
            teachers: [{ id: 't-i', name: 'Ida', role: 'lead', active: false }],
            usualBlocks: [{ id: '1', teacherId: 't-i', kind: 'room', roomId: 'r-tod', weekday: 1, start: '07:00', end: '18:00' }],
            covers: [{ id: 'c', teacherId: 't-i', roomId: 'r-tod', date: TUESDAY, start: '09:00', end: '10:00' }]
        }), 't-i');
        const said = (date) => [...$(inactive, `.day-problems[data-date="${date}"]`).querySelectorAll('.problem')].map((p) => p.textContent);
        expect(said(MONDAY)).toEqual(["Inactive, so their usual schedule doesn't count."]);
        expect(said(TUESDAY)).toEqual(["Inactive, so their cover doesn't count."]);
        expect(render(smallCenter(), 't-ana').shadowRoot.querySelector('.day-problems')).toBeNull();
    });

    test('TEACH-64 R39 an absence with only one of its two times: absent for the shift it counts, never the other, and said under its day', () => {
        // Every name is invented. Ana works two shifts on Mondays here, 7:00 to 12:00 and 15:00 to 18:00.
        const data = smallCenter({
            absences: [{ id: 'a-one', teacherId: 't-ana', date: MONDAY, start: '09:00', end: null }]
        });
        data.usualBlocks = [
            ...data.usualBlocks.filter((b) => b.teacherId !== 't-ana'),
            { id: 'am', teacherId: 't-ana', kind: 'room', roomId: 'r-tod', weekday: 1, start: '07:00', end: '12:00' },
            { id: 'pm', teacherId: 't-ana', kind: 'room', roomId: 'r-tod', weekday: 1, start: '15:00', end: '18:00' }
        ];
        const el = render(data, 't-ana');
        const problems = (date) => [...$(el, `.day-problems[data-date="${date}"]`).querySelectorAll('.problem')].map((p) => p.textContent);
        expect(problems(MONDAY)).toEqual(['Their absence has only a start time, so Kvell counts their whole shift, 7:00 AM to 12:00 PM. Confirm or fix its times in Time off.']);
        // The morning shift shows absent; the afternoon shift stays in the room.
        expect(shown(el, MONDAY)).toEqual(['Absent', 'Toddlers']);
        expect(problems(TUESDAY)).toEqual([]);
    });

    test('TEACH-18 every control is a real button with a name, and focus shows', () => {
        const el = render(smallCenter(), 't-ana');
        for (const button of $$(el, 'button')) {
            expect(button.textContent.trim() || button.getAttribute('aria-label')).toBeTruthy();
            expect(button.className).toContain('kv-focus');
        }
        expect($(el, '.kv-date-nav').getAttribute('aria-label')).toBe('Choose a week');
        expect(column(el, MONDAY).getAttribute('aria-label')).toBe('Mon, Dec 7');
    });
});

describe('ACT-18 SHOW-135 removing a cover from a teacher\'s week: asked first, and sent with a token of its own', () => {
    const coverData = () => smallCenter({ covers: [{ id: 'c1', teacherId: 't-cara', roomId: 'r-pre', date: TUESDAY, start: '10:00', end: '11:00' }] });
    const block = (el) => $(el, 'button.seg_cover');
    const focused = (el) => el.shadowRoot.activeElement;

    test('a cover block is a button that offers Remove; Remove asks first, and Keep and Escape send nothing', async () => {
        const el = render(coverData(), 't-cara');
        const saved = listen(el, 'save');
        expect(block(el).querySelector('.sr').textContent).toBe('Tue, Dec 8, 10:00 AM to 11:00 AM: covering Pre-K.');
        expect(block(el).querySelectorAll('.sr')[1].textContent).toBe(' Remove this cover.');
        expect(block(el).className).toContain('kv-target');
        block(el).click();
        await flush();
        expect($(el, '.kv-ask p').textContent).toBe('Remove this cover? Cara Float covering Pre-K, Tue, Dec 8, 10:00 AM to 11:00 AM.');
        expect($(el, '.kv-ask').getAttribute('aria-label')).toBe('Remove this cover');
        expect(focused(el).dataset.action).toBe('cover-remove');
        expect(block(el).className).toContain('kv-selected');
        $(el, '[data-action="cover-keep"]').click();
        await flush();
        expect($(el, '.kv-ask')).toBeNull();
        expect(focused(el)).toBe(block(el));
        expect(block(el).className).not.toContain('kv-selected');
        block(el).click();
        await flush();
        $(el, '.kv-ask').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
        $(el, '.kv-ask').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        await flush();
        expect($(el, '.kv-ask')).toBeNull();
        expect(saved).not.toHaveBeenCalled();
        // Moving to another week puts the question away.
        block(el).click();
        await flush();
        $(el, '[data-nav="next"]').click();
        await flush();
        expect($(el, '.kv-ask')).toBeNull();
        $(el, '[data-nav="previous"]').click();
        await flush();
        block(el).click();
        await flush();
        $(el, '[data-nav="previous"]').click();
        await flush();
        $(el, '[data-nav="today"]').click();
        await flush();
        expect($(el, '.kv-ask')).toBeNull();
        expect(saved).not.toHaveBeenCalled();
    });

    test('Remove sends one removeRecord with a token and settles on its own answer, in the center\'s words or Salesforce\'s', async () => {
        const data = coverData();
        const el = render({ ...data, words: { covering: 'subbing in', cover: 'sub' } }, 't-cara');
        const saved = listen(el, 'save');
        const remove = async () => {
            block(el).click();
            await flush();
            $(el, '[data-action="cover-remove"]').click();
            await flush();
            return saved.mock.calls.at(-1)[0].detail.change;
        };
        const change = await remove();
        expect(change).toEqual({ type: 'removeRecord', kind: 'cover', id: 'c1', token: change.token });
        expect($(el, '.kv-ask')).toBeNull();
        expect($(el, '.status').textContent).toBe("Removing Cara Float's sub.");
        expect(focused(el)).toBe($(el, `.day-head[data-date="${TUESDAY}"]`));
        el.saved = { token: 'another', ok: true, error: null };
        await flush();
        expect($(el, '.status').textContent).toBe("Removing Cara Float's sub.");
        el.saved = { token: change.token, ok: false, error: 'insufficient access rights on object id.' };
        await flush();
        expect($(el, '.status').textContent).toBe("Sub for Cara Float in Pre-K on Tue, Dec 8 wasn't removed: insufficient access rights on object id.");
        const again = await remove();
        el.data = { ...data, covers: [], words: { covering: 'subbing in', cover: 'sub' } };
        el.saved = { token: again.token, ok: true, error: null };
        await flush();
        expect($(el, '.status').textContent).toBe('Removed: Cara Float is no longer subbing in Pre-K on Tue, Dec 8, 10:00 AM to 11:00 AM.');
        expect(block(el)).toBeNull();
    });

    test('ACT-77 a stand-in\'s cover offers Take out, asks first and takes that person out of the teacher\'s place for the whole day, on a past day too', async () => {
        const standIn = (id, roomId, start, end) => ({ id, teacherId: 't-cara', roomId, date: TUESDAY, start, end, standsInFor: 't-ana' });
        const data = smallCenter({ covers: [standIn('s1', 'r-pre', '08:00', '12:00'), standIn('s2', 'r-tod', '13:00', '15:00'), { id: 'c9', teacherId: 't-cara', roomId: 'r-pre', date: TUESDAY, start: '16:00', end: '17:00' }] });
        // Today is Thursday: Tuesday is past.
        const el = render(data, 't-cara', '2026-12-10');
        const saved = listen(el, 'save');
        const first = $(el, 'button.seg_cover[data-cover-id="s1"]');
        expect(first.querySelectorAll('.sr')[1].textContent).toBe(' Take Cara Float out of Ana Example\'s place.');
        first.click();
        await flush();
        expect($(el, '.kv-ask p').textContent).toBe('Take Cara Float out of Ana Example\'s place?');
        expect($(el, '.kv-ask').getAttribute('aria-label')).toBe('Take Cara Float out of Ana Example\'s place');
        expect($(el, '[data-action="cover-remove"]').textContent).toBe('Take out');
        $(el, '[data-action="cover-remove"]').click();
        await flush();
        const change = saved.mock.calls.at(-1)[0].detail.change;
        expect(change).toEqual({
            type: 'saveRecords', how: 'standInRemoved', teacherId: 't-cara', standsInFor: 't-ana', date: TUESDAY,
            changes: [{ type: 'removeRecord', kind: 'cover', id: 's1' }, { type: 'removeRecord', kind: 'cover', id: 's2' }], token: change.token
        });
        expect($(el, '.status').textContent).toBe('Taking Cara Float out of Ana Example\'s place.');
        el.saved = { token: change.token, ok: true, error: null };
        await flush();
        expect($(el, '.status').textContent).toBe('Took Cara Float out of Ana Example\'s place on Tue, Dec 8.');
    });

    test('another teacher clears the question and any removal waited for; a cover no longer held asks nothing', async () => {
        const data = coverData();
        const el = render(data, 't-cara');
        block(el).click();
        await flush();
        $(el, '[data-action="cover-remove"]').click();
        const token = listen(el, 'save');
        el.teacherId = 't-ana';
        el.saved = { token: 'teacher-week-1', ok: true, error: null };
        await flush();
        expect($(el, '.status').textContent).toBe('');
        expect(token).not.toHaveBeenCalled();
        el.teacherId = 't-cara';
        await flush();
        el.data = { ...data, covers: data.covers.map((c) => ({ ...c, id: 'c-other' })) };
        await flush();
        // The block now names a cover that was replaced under it: choosing a stale one asks nothing.
        const stale = block(el);
        stale.dataset.coverId = 'missing';
        stale.click();
        await flush();
        expect($(el, '.kv-ask')).toBeNull();
    });
});

describe('TEACH-14 SHOW-31 one meaning for grey on every week (U13)', () => {
    test('SHOW-106 closed time before opening and after closing is the grey of closed time with no word, left out for a screen reader; break and planning time are white with a line and their words', () => {
        const data = smallCenter({
            center: { ...smallCenter().center, openTime: '08:00', closeTime: '17:00' },
            usualBlocks: [...smallCenter().usualBlocks, { id: 'b5', teacherId: 't-ana', kind: 'break', weekday: 1, start: '12:00', end: '12:30' }]
        });
        const el = render(data, 't-ana');
        // The grid runs 7 AM to 6 PM (Ana works 7:00 to 6:00); the center is open 8:00 to 5:00.
        expect(closedBands(el, MONDAY).map((b) => [b.className, b.getAttribute('style'), b.textContent])).toEqual([
            ['seg kv-mark-closed', 'top:0px;height:90px', ''],
            ['seg kv-mark-closed', 'top:900px;height:90px', '']
        ]);
        // A sliver is unlabelled too.
        const late = render(smallCenter({ center: { ...smallCenter().center, closeTime: '17:50' } }), 't-ana');
        expect(closedBands(late, MONDAY).map((b) => b.textContent.trim())).toEqual(['']);
        // A day with no usual blocks still shows its closed time, and still says Not scheduled.
        expect([closedBands(el, TUESDAY).length, column(el, TUESDAY).querySelector('.note').textContent]).toEqual([2, 'Not scheduled']);
        // A break is the shared break mark: white with a line all round, its words muted (U13).
        const shared = require('fs').readFileSync(require('path').join(__dirname, '..', '..', 'kvellStyles', 'kvellStyles.css'), 'utf8');
        expect(shared).toMatch(/\.kv-mark-shift,\s*\.kv-mark-break \{\s*background: var\(--kv-white\);\s*box-shadow: inset 0 0 0 1px var\(--kv-line\);/);
        const css = require('fs').readFileSync(require('path').join(__dirname, '..', 'kvellTeacherWeek.css'), 'utf8');
        expect(css).not.toMatch(/seg_away|seg_absent \{|seg_conflict \{|seg_onShift \{|\.confirm/);
        expect(segs(el, MONDAY).find((s) => s.className.includes('seg_break')).className).not.toContain('kv-mark-away');
    });

});

describe('TEACH-13 TEACH-53 the week named by the days it shows, and a lead said once (U17)', () => {
    test('TEACH-13 named first to last day shown: Monday to Friday, or the whole week when the center opens every day', () => {
        expect($(render(smallCenter(), 't-ana'), LABEL).textContent).toBe('Dec 7 to 11, 2026');
        const everyDay = smallCenter();
        everyDay.center = { ...everyDay.center, openWeekdays: [1, 2, 3, 4, 5, 6, 7] };
        expect($(render(everyDay, 't-ana'), LABEL).textContent).toBe('Dec 7 to 13, 2026');
    });

    test('TEACH-53 a lead qualified as lead is "Lead" alone; another role keeps "qualified as lead"', () => {
        const data = smallCenter();
        data.teachers = data.teachers.map((t) => (t.id === 't-ana' || t.id === 't-ben' ? { ...t, qualifiedLead: true } : t));
        expect($(render(data, 't-ana'), '.facts').textContent).toBe('Lead');
        expect($(render(data, 't-ben'), '.facts').textContent).toBe('Assistant · qualified as lead');
    });
});

describe('TEACH-60 a teacher\'s week while a new school year is prepared', () => {
    test('TEACH-60 says changes here start today and where to change who is where from the first day; nothing with no day or one that is today', async () => {
        const el = mount('c-kvell-teacher-week', KvellTeacherWeek, { data: smallCenter(), today: MONDAY, teacherId: 't-ana', from: '2027-01-04' });
        expect($(el, '[data-new-year]').textContent).toBe('Changes here start today. To change who is where from Mon, Jan 4, 2027, use Teachers.');
        expect($(el, '[data-new-year]').getAttribute('role')).toBe('note');
        el.from = MONDAY;
        await flush();
        expect($(el, '[data-new-year]')).toBeNull();
        expect($(render(smallCenter(), 't-ana'), '[data-new-year]')).toBeNull();
    });
});

describe('R5 a teacher\'s week for one inactive from a day (D153)', () => {
    test('R5 TEACH-17 on or after that day: inactive, with no Record absence; before it: active, and the day said', () => {
        const data = smallCenter({ teachers: smallCenter().teachers.map((t) => (t.id === 't-ben' ? { ...t, inactiveFrom: MONDAY } : t)) });
        const gone = render(data, 't-ben');
        expect([$(gone, '.inactive')?.textContent, $(gone, '[data-action="absence"]')]).toEqual(['Inactive', null]);
        clearPage();
        const later = render(smallCenter({ teachers: smallCenter().teachers.map((t) => (t.id === 't-ben' ? { ...t, inactiveFrom: '2027-01-04' } : t)) }), 't-ben');
        expect($(later, '.inactive').textContent).toBe('Inactive from Mon, Jan 4, 2027');
        expect(Boolean($(later, '[data-action="absence"]'))).toBe(true);
    });
});

describe('TEACH-62 a block once set to every few weeks, on the teacher\'s week (D163)', () => {
    test('TEACH-62 their week says it among its problems, in plain words, and where to change it', () => {
        const data = smallCenter({ usualBlocks: [...smallCenter().usualBlocks, { id: 'old', teacherId: 't-ana', kind: 'break', weekday: 1, start: '12:00', end: '12:30', repeats: 'every3' }] });
        const el = render(data, 't-ana');
        const problems = [...$(el, `.day-problems[data-date="${MONDAY}"]`).querySelectorAll('.problem')].map((p) => p.textContent);
        expect(problems).toEqual(['A block of their usual schedule repeats every 3 weeks, which Kvell no longer does, so it isn\'t counted. Change it to every week or chosen dates in Teachers.']);
    });
});
