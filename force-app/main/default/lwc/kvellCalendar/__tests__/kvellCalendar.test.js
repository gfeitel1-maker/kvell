import { createElement } from 'lwc';
import KvellCalendar from 'c/kvellCalendar';
import { smallCenter, leadCenter, MONDAY, TUESDAY } from '../../../../../../preview/testCenters';

function render(data, today = MONDAY) {
    const el = createElement('c-kvell-calendar', { is: KvellCalendar });
    el.data = data;
    el.today = today;
    document.body.appendChild(el);
    return el;
}

const all = (el, selector) => [...el.shadowRoot.querySelectorAll(selector)];
const absent = (teacherId, start, end, extra = {}) => ({ id: `a-${teacherId}-${start}`, teacherId, date: MONDAY, start, end, ...extra });
const opened = (el) => {
    const handler = jest.fn();
    el.addEventListener('openday', handler);
    return handler;
};

afterEach(() => {
    while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
});

describe('calendar', () => {
    test('SHOW-19 Calendar: this week, today marked, closed days dashed; choosing a day opens it', async () => {
        const el = render(smallCenter({ absences: [absent('t-ben', '09:00', '11:00')] }));
        const days = all(el, '.week .day');
        expect(days.map((d) => d.querySelector('.day-name').textContent)).toEqual(['Mon 7Today', 'Tue 8', 'Wed 9', 'Thu 10', 'Fri 11', 'Sat 12', 'Sun 13']);
        expect([days[0].className, days[5].className]).toEqual(['day kv-target kv-focus', 'day kv-target kv-focus kv-mark-closed day_dashed']);
        expect([...days[0].querySelectorAll('.tile')].map((t) => t.className)).toEqual(['tile kv-mark-under', 'tile kv-mark-ok']);
        // The label starts with the tile's own words, Today included (WCAG 2.5.3).
        expect(days[0].getAttribute('aria-label')).toBe('Mon 7 Today, Monday, December 7: 1 room under, 1 teacher absent');
        expect(days[1].getAttribute('aria-label')).toMatch(/^Tue 8, Tuesday, December 8: /);
        // Today is the shared pill, the same as every week shows it; the week says who is out.
        expect(days[0].querySelector('.kv-today').textContent).toBe('Today');
        expect([days[0].querySelector('.day-out').textContent, days[1].querySelector('.day-out')]).toEqual(['1 absent', null]);
        const handler = opened(el);
        days[1].click();
        expect(handler.mock.calls[0][0].detail).toEqual({ date: TUESDAY });
    });

    test('SHOW-19 Calendar: this month (D58), rooms under, no lead, special days; days not loaded dashed', async () => {
        const data = { ...leadCenter({ absences: [absent('t-ben', '09:00', '11:00')] }), range: { from: '2026-12-02', to: '2026-12-09' } };
        data.center = { ...data.center, specialDays: [{ id: 's1', date: TUESDAY, label: 'Pajama day', openTime: '08:00' }, { id: 's2', date: '2026-12-09', closeTime: '17:00' }] };
        // Tuesday has everyone's usual week; Wednesday the same with a lead's break, so no lead only.
        const week = (weekday, extra = []) => [...leadCenter().usualBlocks.map((b) => ({ ...b, id: `${b.id}-${weekday}`, weekday })), ...extra];
        data.usualBlocks = [...data.usualBlocks, ...week(2), ...week(3, [{ id: 'bx', teacherId: 't-ana', kind: 'break', weekday: 3, start: '13:00', end: '13:30' }])];
        const el = render(data);
        expect(el.shadowRoot.querySelector('[data-card="month"] .kv-label').textContent).toBe('December 2026');
        const cells = all(el, '.month .cell');
        const byDate = (date) => cells.find((c) => c.dataset.date === date);
        expect(cells).toHaveLength(35);
        expect(byDate('2026-11-30').className).toBe('cell cell_outside');
        expect(byDate('2026-12-01').getAttribute('aria-label')).toBe('1, Tuesday, December 1: not loaded yet');
        expect([byDate(MONDAY).querySelector('.cell-out').textContent, byDate(MONDAY).getAttribute('aria-label').startsWith('7 Today, Monday')]).toEqual(['1 absent', true]);
        expect([byDate(MONDAY).className, byDate(MONDAY).querySelector('.cell-count').textContent]).toEqual(['cell kv-target kv-focus kv-mark-under', '1']);
        // Today in the month is the shared kv-today pill too, named in words.
        expect([byDate(MONDAY).querySelector('.kv-today').textContent, byDate(TUESDAY).querySelector('.kv-today')]).toEqual(['Today', null]);
        expect(byDate(TUESDAY).getAttribute('aria-label')).toBe('8, Tuesday, December 8: 0 rooms under, 0 teachers absent. Pajama day');
        expect(byDate('2026-12-09').className).toBe('cell kv-target kv-focus kv-mark-nolead cell_special');
        expect(byDate('2026-12-09').getAttribute('aria-label')).toBe('9, Wednesday, December 9: 0 rooms under, 1 with no lead, 0 teachers absent. Special day');
        // The week marks special days as the month does, with their name, and says no lead only when there is some.
        const weekDays = all(el, '.week .day');
        expect([weekDays[1].className, weekDays[1].querySelector('.day-special').textContent]).toEqual(['day kv-target kv-focus day_special', 'Pajama day']);
        expect(weekDays[1].getAttribute('aria-label')).toBe('Tue 8, Tuesday, December 8: 0 rooms under, 0 teachers absent. Pajama day');
        expect([weekDays[2].className, weekDays[2].querySelector('.day-special').textContent]).toEqual(['day kv-target kv-focus day_special', 'Special day']);
        expect(weekDays[2].getAttribute('aria-label')).toBe('Wed 9, Wednesday, December 9: 0 rooms under, 1 with no lead, 0 teachers absent. Special day');
        expect(weekDays[0].querySelector('.day-special')).toBeNull();
        expect(all(el, '.week .day')[3].className).toBe('day kv-target kv-focus day_dashed');
        expect(byDate('2026-12-05').className).toContain('kv-mark-closed');
        // Choosing a day of the month opens it.
        const handler = opened(el);
        byDate('2026-12-09').click();
        expect(handler.mock.calls[0][0].detail).toEqual({ date: '2026-12-09' });
        // The shared marks win: the home's own styles never paint a day's background over them.
        const css = require('fs').readFileSync(require('path').join(__dirname, '..', 'kvellCalendar.css'), 'utf8');
        for (const rule of ['.day {', '.cell {']) expect(css.slice(css.indexOf(rule), css.indexOf('}', css.indexOf(rule)))).toMatch(/background: transparent/);
    });

    test('SHOW-19 the calendar is right across months and years, on a Sunday, and with three or more rooms under', async () => {
        const sunday = render(smallCenter(), '2026-11-01');
        expect(all(sunday, '.week .day').map((d) => d.dataset.date)).toEqual(['2026-10-26', '2026-10-27', '2026-10-28', '2026-10-29', '2026-10-30', '2026-10-31', '2026-11-01']);
        expect(all(sunday, '.month .cell')).toHaveLength(42);
        const data = smallCenter({ absences: [absent('t-ben', '09:00', '11:00'), absent('t-dov', '09:00', '11:00')] });
        data.rooms = [...data.rooms, { id: 'r-x', name: 'Extra', displayOrder: 3, active: true, childCount: 4, ageGroupIds: ['tod'] }];
        const heavy = render(data, '2027-01-01');
        const cells = all(heavy, '.month .cell').filter((c) => !c.className.includes('cell_outside'));
        expect([cells.length, cells[0].dataset.date, cells.at(-1).dataset.date]).toEqual([31, '2027-01-01', '2027-01-31']);
        const busy = render(data);
        expect(all(busy, '.month .cell').find((c) => c.dataset.date === MONDAY).className).toBe('cell kv-target kv-focus kv-mark-under cell_heavy');
    });

    test('SHOW-25 words on a day\'s stripes or hatching sit on a white backing; the cards are working surfaces', () => {
        const el = render(smallCenter({ absences: [absent('t-ben', '09:00', '11:00')] }));
        const cell = all(el, '.month .cell').find((c) => c.dataset.date === MONDAY);
        expect(['.cell-number', '.cell-out', '.cell-count'].map((s) => cell.querySelector(s).classList.contains('kv-on-mark'))).toEqual([true, true, true]);
        const monday = all(el, '.week .day')[0];
        expect(monday.querySelector('.day-out').classList.contains('kv-on-mark')).toBe(true);
        const shared = require('fs').readFileSync(require('path').join(__dirname, '..', '..', 'kvellStyles', 'kvellStyles.css'), 'utf8');
        expect(shared).toMatch(/\.kv-on-mark \{\s*padding: 0 3px;\s*border-radius: 3px;\s*background: var\(--kv-white\);/);
        expect(all(el, '[data-card]').map((c) => c.className)).toEqual(['kv-card kv-surface group', 'kv-card kv-surface group']);
        const own = require('fs').readFileSync(require('path').join(__dirname, '..', 'kvellCalendar.css'), 'utf8');
        expect(own).not.toMatch(/:hover|\.sr\b|\.fallback/);
        // Today is the shared kv-today pill only: no copy of it and no circle of the calendar's own.
        expect(own).not.toMatch(/today-tag|cell_today|\n\.kv-today \{/);
    });

    test('SHOW-2 the calendar reads in the center\'s words', () => {
        const words = { room: 'class', rooms: 'classes', absent: 'away', closedDay: 'Day off', teacher: 'educator' };
        const el = render(smallCenter({ words, absences: [absent('t-ben', '09:00', '11:00')] }));
        const days = all(el, '.week .day');
        expect(days[0].getAttribute('aria-label')).toBe('Mon 7 Today, Monday, December 7: 1 class under, 1 educator away');
        expect(days[5].getAttribute('aria-label')).toMatch(/: Day off$/);
        expect(all(el, '.month .cell').find((c) => c.dataset.date === MONDAY).querySelector('.cell-out').textContent).toBe('1 away');
        expect(days[0].querySelector('.day-out').textContent).toBe('1 away');
    });

    test('SHOW-19 two special days on one date are both named, in the week and the month', () => {
        const data = smallCenter({ center: { openTime: '07:00', closeTime: '18:00', openWeekdays: [1, 2, 3, 4, 5], specialDays: [
            { id: 's1', date: '2026-12-09', closed: true, roomIds: ['r-tod'], label: 'Toddler trip' },
            { id: 's2', date: '2026-12-09', closed: true, roomIds: ['r-pre'], label: 'Pre-K painting' }
        ] } });
        const el = render(data);
        const day = el.shadowRoot.querySelector('.week [data-date="2026-12-09"]');
        expect(day.querySelector('.day-special').textContent).toBe('Toddler trip, Pre-K painting');
        expect(day.getAttribute('aria-label')).toMatch(/\. Toddler trip, Pre-K painting$/);
        expect(el.shadowRoot.querySelector('.month [data-date="2026-12-09"]').getAttribute('aria-label')).toMatch(/\. Toddler trip, Pre-K painting$/);
    });

    test('nothing shows without data, and a room closed for the day shows in the week', () => {
        const empty = createElement('c-kvell-calendar', { is: KvellCalendar });
        document.body.appendChild(empty);
        expect(empty.shadowRoot.querySelector('.calendar')).toBeNull();
        expect([empty.data, empty.today]).toEqual([undefined, undefined]);
        const data = smallCenter({ center: { openTime: '07:00', closeTime: '18:00', openWeekdays: [1, 2, 3, 4, 5], specialDays: [{ id: 's1', date: MONDAY, closed: true, roomIds: ['r-pre'] }] } });
        expect([...all(render(data), '.week .day')[0].querySelectorAll('.tile')].map((t) => t.className)).toContain('tile kv-mark-closed');
        // A closed special day in the week is dashed and named, as the month names it.
        const snow = smallCenter({ center: { openTime: '07:00', closeTime: '18:00', openWeekdays: [1, 2, 3, 4, 5], specialDays: [{ id: 's2', date: TUESDAY, closed: true, label: 'Snow day' }] } });
        const tuesday = all(render(snow), '.week .day')[1];
        expect([tuesday.className, tuesday.querySelector('.day-special').textContent, tuesday.querySelector('.day-out')]).toEqual(['day kv-target kv-focus kv-mark-closed day_dashed day_special', 'Snow day', null]);
        expect(tuesday.getAttribute('aria-label')).toBe('Tue 8, Tuesday, December 8: closed day. Snow day');
    });
});
