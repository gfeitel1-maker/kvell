import { createElement } from 'lwc';
import KvellCalendar from 'c/kvellCalendar';
import { smallCenter, leadCenter, MONDAY, TUESDAY } from 'kvell-test/testCenters';
import { clearPage } from 'kvell-test/testSupport';

/** Coverage's Week view (the default) or, with kind 'month', its Month view, on today's date. */
function render(data, today = MONDAY, kind) {
    const el = createElement('c-kvell-calendar', { is: KvellCalendar });
    el.data = data;
    el.today = today;
    if (kind) el.kind = kind;
    document.body.appendChild(el);
    return el;
}

const month = (data, today = MONDAY) => render(data, today, 'month');

const facts = (node, selector) => [...node.querySelectorAll(selector)].map((f) => f.textContent);
const all = (el, selector) => [...el.shadowRoot.querySelectorAll(selector)];
const absent = (teacherId, start, end, extra = {}) => ({ id: `a-${teacherId}-${start}`, teacherId, date: MONDAY, start, end, ...extra });
const opened = (el) => {
    const handler = jest.fn();
    el.addEventListener('openday', handler);
    return handler;
};

afterEach(() => {
    clearPage();
});

describe('calendar', () => {
    test('SHOW-19 U18 the month is one Tab stop: the date shown, else today, else the first day; arrow keys, Home and End move within the month', async () => {
        const el = month(smallCenter());
        const flush = () => Promise.resolve();
        const stops = () => all(el, '.month button[tabindex="0"]').map((c) => c.dataset.date);
        const key = async (k) => {
            el.shadowRoot.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));
            await flush();
            await flush();
        };
        expect([stops(), all(el, '.month button[tabindex="-1"]').length > 30]).toEqual([[MONDAY], true]);
        el.shadowRoot.querySelector(`.month [data-date="${MONDAY}"]`).focus();
        await key('ArrowRight');
        expect([stops(), el.shadowRoot.activeElement.dataset.date]).toEqual([[TUESDAY], TUESDAY]);
        await key('ArrowDown');
        await key('ArrowLeft');
        await key('ArrowUp');
        expect(stops()).toEqual([MONDAY]);
        await key('End');
        expect(stops()).toEqual(['2026-12-31']);
        await key('ArrowDown');
        await key('a');
        expect(stops()).toEqual(['2026-12-31']);
        await key('Home');
        expect(el.shadowRoot.activeElement.dataset.date).toBe('2026-12-01');
        // Keys from outside a day (the weekday names) do nothing; another month starts at its first day.
        el.shadowRoot.querySelector('.month .weekday').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
        await flush();
        expect(stops()).toEqual(['2026-12-01']);
        // Coverage moving its date to another month: that day is the stop, or the month's first day.
        el.date = '2027-01-20';
        await flush();
        expect(stops()).toEqual(['2027-01-20']);
        el.date = '2027-02-01';
        el.date = MONDAY;
        await flush();
        expect(stops()).toEqual([MONDAY]);
        el.date = '2026-11-15';
        await flush();
        expect(stops()).toEqual(['2026-11-15']);
        el.today = '2026-12-31';
        el.date = '2026-12-31';
        await flush();
        expect(stops()).toEqual(['2026-12-31']);
    });

    test('SHOW-19 Week: this week, today marked, closed days said so; choosing a day opens it', async () => {
        const el = render(smallCenter({ absences: [absent('t-ben', '09:00', '11:00')] }));
        const days = all(el, '.week .day');
        expect(days.map((d) => d.querySelector('.day-name').textContent)).toEqual(['Mon 7', 'Tue 8', 'Wed 9', 'Thu 10', 'Fri 11', 'Sat 12', 'Sun 13']);
        // U18: Today follows the date on its line, as in the month, never on the tile's edge.
        expect(days[0].querySelector('.day-head > .day-name + .kv-today').textContent).toBe('Today');
        expect([days[0].className, days[1].className, days[5].className]).toEqual(['day kv-target kv-focus kv-mark-under', 'day kv-target kv-focus kv-mark-under', 'day kv-target kv-focus kv-mark-closed']);
        // U10: each day says its facts in words, no squares to explain (D55, D58); the day takes the shared mark.
        expect(days[0].querySelector('.tile')).toBeNull();
        expect(days.map((d) => facts(d, '.day-fact'))).toEqual([['1 absent', '1 under'], ['2 under'], ['2 under'], ['2 under'], ['2 under'], ['Closed day'], ['Closed day']]);
        // U18: the date said once, as the month says it, then the counts and the rooms under by name and time.
        expect(days[0].getAttribute('aria-label')).toBe('Mon, Dec 7, Today: 1 room under, 1 teacher absent. Under: Toddlers, 9:00 AM to 11:00 AM');
        expect(days[1].getAttribute('aria-label')).toMatch(/^Tue, Dec 8: /);
        // Today is the shared pill, the same as every week shows it; the week says who is out.
        expect(days[0].querySelector('.kv-today').textContent).toBe('Today');
        const handler = opened(el);
        days[1].click();
        expect(handler.mock.calls[0][0].detail).toEqual({ date: TUESDAY });
    });

    test('SHOW-169 on a phone the week stacks, one day a row, every day as wide as the card', () => {
        const css = require('fs').readFileSync(require('path').join(__dirname, '..', 'kvellCalendar.css'), 'utf8');
        const phone = css.slice(css.indexOf('@media (max-width: 599.98px) {', css.indexOf('SHOW-169')));
        const block = phone.slice(0, phone.indexOf('\n}\n') + 3);
        expect(block).toMatch(/\.week \{\s*grid-template-columns: minmax\(0, 1fr\);/);
        expect(block).toMatch(/\.day \{\s*min-height: 0;/);
    });

    test('SHOW-19 U18 the week is one Tab stop like the month, lists its rooms under by name (three, then how many more), and quiets past days', async () => {
        const flush = () => Promise.resolve();
        // Four rooms under on Monday: Ben and Dov out all morning, and two rooms with nobody in them.
        const data = smallCenter({ absences: [absent('t-ben', '07:00', '12:00'), absent('t-dov', '07:00', '12:00')] });
        data.rooms = [...data.rooms, { id: 'r-x', name: '  ', displayOrder: 3, active: true, childCount: 4, ageGroupIds: ['tod'] }, { id: 'r-y', name: 'Annex', displayOrder: 3, active: true, childCount: 4, ageGroupIds: ['tod'] }];
        const el = render(data, '2026-12-09');
        const days = () => all(el, '.week .day');
        const stops = () => days().filter((d) => d.getAttribute('tabindex') === '0').map((d) => d.dataset.date);
        expect([stops(), days().filter((d) => d.getAttribute('tabindex') === '-1').length]).toEqual([['2026-12-09'], 6]);
        // Days before today are quiet; today and after are not.
        expect(days().map((d) => d.classList.contains('past'))).toEqual([true, true, false, false, false, false, false]);
        const key = async (k) => {
            el.shadowRoot.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));
            await flush();
            await flush();
        };
        days()[2].focus();
        await key('ArrowRight');
        expect([stops(), el.shadowRoot.activeElement.dataset.date]).toEqual([['2026-12-10'], '2026-12-10']);
        // SHOW-169: Up and Down move a day too, as the week reads when it stacks on a phone.
        await key('ArrowUp');
        expect(stops()).toEqual(['2026-12-09']);
        await key('ArrowDown');
        expect(stops()).toEqual(['2026-12-10']);
        await key('End');
        expect(stops()).toEqual(['2026-12-13']);
        await key('ArrowRight');
        await key('Home');
        expect(el.shadowRoot.activeElement.dataset.date).toBe(MONDAY);
        await key('ArrowLeft');
        expect(stops()).toEqual([MONDAY]);
        const monday = days()[0];
        expect([facts(monday, '.day-room-name'), monday.querySelector('.day-more').textContent]).toEqual([['Toddlers', 'Pre-K', '(no name)'], '+1 more']);
        expect(monday.getAttribute('aria-label')).toMatch(/Under: Toddlers, 7:00 AM to 12:00 PM; Pre-K, [^;]+; \(no name\), [^;]+; Annex, [^;]+$/);
        // Days the records don't hold list nobody.
        const unheld = render({ ...data, range: { from: '2026-12-08', to: '2026-12-31' } }, '2026-12-09');
        expect(all(unheld, '.week .day')[0].querySelector('.day-room')).toBeNull();
    });

    test('SHOW-19 Month: this month (D58), rooms under, no lead, special days; days not loaded said so', async () => {
        const data = { ...leadCenter({ absences: [absent('t-ben', '09:00', '11:00')] }), range: { from: '2026-12-02', to: '2026-12-09' } };
        data.center = { ...data.center, specialDays: [{ id: 's1', date: TUESDAY, label: 'Pajama day', openTime: '08:00' }, { id: 's2', date: '2026-12-09', closeTime: '17:00' }] };
        // Tuesday has everyone's usual week; Wednesday the same with a lead's break, so no lead only.
        const week = (weekday, extra = []) => [...leadCenter().usualBlocks.map((b) => ({ ...b, id: `${b.id}-${weekday}`, weekday })), ...extra];
        data.usualBlocks = [...data.usualBlocks, ...week(2), ...week(3, [{ id: 'bx', teacherId: 't-ana', kind: 'break', weekday: 3, start: '13:00', end: '13:30' }])];
        const el = month(data);
        expect(el.shadowRoot.querySelector('[data-card="month"]').getAttribute('aria-label')).toBe('Month, December 2026');
        const cells = all(el, '.month .cell');
        const byDate = (date) => cells.find((c) => c.dataset.date === date);
        expect(cells).toHaveLength(35);
        expect(byDate('2026-11-30').className).toBe('cell cell_outside');
        expect(byDate('2026-12-01').getAttribute('aria-label')).toBe('Tue, Dec 1: not loaded yet');
        // U10: "1 under", not a bare number; the special day named, not a corner triangle.
        expect([facts(byDate(MONDAY), '.cell-fact'), byDate(MONDAY).getAttribute('aria-label').startsWith('Mon, Dec 7, Today: ')]).toEqual([['1 absent', '1 under'], true]);
        expect(byDate(MONDAY).className).toBe('cell kv-target kv-focus kv-mark-under');
        expect([facts(byDate(TUESDAY), '.cell-fact'), facts(byDate('2026-12-10'), '.cell-fact')]).toEqual([['Pajama day'], []]);
        // Today in the month is the shared kv-today pill too, named in words.
        expect([byDate(MONDAY).querySelector('.kv-today').textContent, byDate(TUESDAY).querySelector('.kv-today')]).toEqual(['Today', null]);
        expect(byDate(TUESDAY).getAttribute('aria-label')).toBe('Tue, Dec 8: Fully staffed. Pajama day');
        expect(byDate('2026-12-09').className).toBe('cell kv-target kv-focus kv-mark-nolead');
        expect(byDate('2026-12-09').getAttribute('aria-label')).toBe('Wed, Dec 9: 1 with no lead. Special day');
        // The week marks special days as the month does, with their name, and says no lead only when there is some.
        const weekEl = render(data);
        expect(weekEl.shadowRoot.querySelector('[data-card="week"]').getAttribute('aria-label')).toBe('Week, Dec 7 to 13, 2026');
        const weekDays = all(weekEl, '.week .day');
        expect([weekDays[1].className, weekDays[1].querySelector('.day-special').textContent]).toEqual(['day kv-target kv-focus', 'Pajama day']);
        expect(weekDays[1].getAttribute('aria-label')).toBe('Tue, Dec 8: Fully staffed. Pajama day');
        expect([weekDays[2].className, weekDays[2].querySelector('.day-special').textContent, facts(weekDays[2], '.day-fact')]).toEqual(['day kv-target kv-focus kv-mark-nolead', 'Special day', ['1 with no lead']]);
        expect(weekDays[2].getAttribute('aria-label')).toBe('Wed, Dec 9: 1 with no lead. Special day');
        expect(weekDays[0].querySelector('.day-special')).toBeNull();
        expect([weekDays[3].className, facts(weekDays[3], '.day-fact')]).toEqual(['day kv-target kv-focus', ['Not loaded yet']]);
        expect(byDate('2026-12-05').className).toContain('kv-mark-closed');
        // U18: days before today are quiet in the month too.
        expect([byDate('2026-12-02').classList.contains('past'), byDate(MONDAY).classList.contains('past')]).toEqual([true, false]);
        // Choosing a day of the month opens it.
        const handler = opened(el);
        byDate('2026-12-09').click();
        expect(handler.mock.calls[0][0].detail).toEqual({ date: '2026-12-09' });
        // The shared marks win: the home's own styles never paint a day's background over them.
        const css = require('fs').readFileSync(require('path').join(__dirname, '..', 'kvellCalendar.css'), 'utf8');
        for (const rule of ['.day {', '.cell {']) expect(css.slice(css.indexOf(rule), css.indexOf('}', css.indexOf(rule)))).not.toMatch(/background/);
        expect(css).toMatch(/:where\(\.day, \.cell\) \{\s*background: transparent;/);
    });

    test('SHOW-19 D83 a day\'s counts are rooms: a room short twice counts once, and a day with nothing wrong is said "Fully staffed"', async () => {
        const data = smallCenter({ absences: [absent('t-ben', '09:00', '10:00'), absent('t-ben', '15:00', '16:00')] });
        // Wednesday has everyone's usual Monday, so nothing is wrong that day.
        data.usualBlocks = [...data.usualBlocks, ...data.usualBlocks.map((b) => ({ ...b, id: `${b.id}-3`, weekday: 3 }))];
        const el = render(data);
        const monday = all(el, '.week .day')[0];
        // The room short twice is listed once, with its first time and how many more (U18).
        expect([facts(monday, '.day-fact'), facts(monday, '.day-room'), monday.getAttribute('aria-label')]).toEqual([
            ['1 absent', '1 under'],
            ['Toddlers9:00 AM to 10:00 AM and 1 more time'],
            'Mon, Dec 7, Today: 1 room under, 1 teacher absent. Under: Toddlers, 9:00 AM to 10:00 AM and 1 more time'
        ]);
        const cell = all(month(data), '.month .cell').find((c) => c.dataset.date === MONDAY);
        expect(facts(cell, '.cell-fact')).toEqual(['1 absent', '1 under']);
        const wednesday = all(el, '.week .day')[2];
        expect([facts(wednesday, '.day-fact'), wednesday.querySelector('.day-room'), wednesday.getAttribute('aria-label')]).toEqual([['Fully staffed'], null, 'Wed, Dec 9: Fully staffed']);
    });

    test('SHOW-19 the calendar is right across months and years, on a Sunday, and with three or more rooms under', async () => {
        const sunday = render(smallCenter(), '2026-11-01');
        expect(all(sunday, '.week .day').map((d) => d.dataset.date)).toEqual(['2026-10-26', '2026-10-27', '2026-10-28', '2026-10-29', '2026-10-30', '2026-10-31', '2026-11-01']);
        expect(all(month(smallCenter(), '2026-11-01'), '.month .cell')).toHaveLength(42);
        const data = smallCenter({ absences: [absent('t-ben', '09:00', '11:00'), absent('t-dov', '09:00', '11:00')] });
        data.rooms = [...data.rooms, { id: 'r-x', name: 'Extra', displayOrder: 3, active: true, childCount: 4, ageGroupIds: ['tod'] }];
        const heavy = month(data, '2027-01-01');
        const cells = all(heavy, '.month .cell').filter((c) => !c.className.includes('cell_outside'));
        expect([cells.length, cells[0].dataset.date, cells.at(-1).dataset.date]).toEqual([31, '2027-01-01', '2027-01-31']);
        const busy = render(data);
        expect(all(month(data), '.month .cell').find((c) => c.dataset.date === MONDAY).className).toBe('cell kv-target kv-focus kv-mark-under cell_heavy');
        expect(all(busy, '.week .day')[0].className).toBe('day kv-target kv-focus kv-mark-under day_heavy');
    });

    test('SHOW-25 words on a day\'s stripes or hatching sit on a white backing; the cards are working surfaces', () => {
        const el = render(smallCenter({ absences: [absent('t-ben', '09:00', '11:00')] }));
        const monthEl = month(smallCenter({ absences: [absent('t-ben', '09:00', '11:00')] }));
        const cell = all(monthEl, '.month .cell').find((c) => c.dataset.date === MONDAY);
        // U18: one white backing behind everything a day says, its date included, never a strip per line over the stripes.
        expect([...cell.querySelectorAll('.cell-body')].map((n) => [n.classList.contains('kv-on-mark'), n.querySelectorAll('.cell-number').length, n.querySelectorAll('.cell-fact').length])).toEqual([[true, 1, 2]]);
        expect([...cell.querySelectorAll('.cell-number, .cell-fact')].some((n) => n.classList.contains('kv-on-mark'))).toBe(false);
        const monday = all(el, '.week .day')[0];
        expect([...monday.querySelectorAll('.day-body')].map((n) => [n.classList.contains('kv-on-mark'), n.querySelectorAll('.day-name').length, n.querySelectorAll('.day-fact').length, n.querySelectorAll('.day-room').length])).toEqual([[true, 1, 2, 1]]);
        expect([...monday.querySelectorAll('.day-name, .day-fact, .day-room')].some((n) => n.classList.contains('kv-on-mark'))).toBe(false);
        const shared = require('fs').readFileSync(require('path').join(__dirname, '..', '..', 'kvellStyles', 'kvellStyles.css'), 'utf8');
        expect(shared).toMatch(/\.kv-on-mark \{\s*padding: 0 var\(--kv-space-1\);\s*border-radius: var\(--kv-radius-mark\);\s*background: var\(--kv-white\);/);
        expect([...all(el, '[data-card]'), ...all(monthEl, '[data-card]')].map((c) => c.className)).toEqual(['kv-card kv-surface group', 'kv-card kv-surface group']);
        const own = require('fs').readFileSync(require('path').join(__dirname, '..', 'kvellCalendar.css'), 'utf8');
        expect(own).not.toMatch(/:hover|\.sr\b|\.fallback/);
        // Today is the shared kv-today pill only: no copy of it and no circle of the calendar's own.
        expect(own).not.toMatch(/today-tag|cell_today|\n\.kv-today \{/);
    });

    test('SHOW-2 the calendar reads in the center\'s words', () => {
        const words = { room: 'class', rooms: 'classes', absent: 'away', closedDay: 'Day off', teacher: 'educator' };
        const el = render(smallCenter({ words, absences: [absent('t-ben', '09:00', '11:00')] }));
        const days = all(el, '.week .day');
        expect(days[0].getAttribute('aria-label')).toBe('Mon, Dec 7, Today: 1 class under, 1 educator away. Under: Toddlers, 9:00 AM to 11:00 AM');
        expect(days[5].getAttribute('aria-label')).toMatch(/: Day off$/);
        expect(facts(all(month(smallCenter({ words, absences: [absent('t-ben', '09:00', '11:00')] })), '.month .cell').find((c) => c.dataset.date === MONDAY), '.cell-fact')).toEqual(['1 away', '1 under']);
        expect(facts(days[0], '.day-fact')).toEqual(['1 away', '1 under']);
        expect(facts(days[5], '.day-fact')).toEqual(['Day off']);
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
        expect(month(data).shadowRoot.querySelector('.month [data-date="2026-12-09"]').getAttribute('aria-label')).toMatch(/\. Toddler trip, Pre-K painting$/);
    });

    test('nothing shows without data, and a room closed for the day shows in the week', () => {
        const empty = createElement('c-kvell-calendar', { is: KvellCalendar });
        document.body.appendChild(empty);
        expect(empty.shadowRoot.querySelector('.calendar')).toBeNull();
        expect([empty.data, empty.today]).toEqual([undefined, undefined]);
        const data = smallCenter({ center: { openTime: '07:00', closeTime: '18:00', openWeekdays: [1, 2, 3, 4, 5], specialDays: [{ id: 's1', date: MONDAY, closed: true, roomIds: ['r-pre'] }] } });
        expect(facts(all(render(data), '.week .day')[0], '.day-fact')).toEqual(['Fully staffed']);
        // A closed special day in the week is dashed and named, as the month names it.
        const snow = smallCenter({ center: { openTime: '07:00', closeTime: '18:00', openWeekdays: [1, 2, 3, 4, 5], specialDays: [{ id: 's2', date: TUESDAY, closed: true, label: 'Snow day' }] } });
        const tuesday = all(render(snow), '.week .day')[1];
        expect([tuesday.className, tuesday.querySelector('.day-special').textContent, facts(tuesday, '.day-fact')]).toEqual(['day kv-target kv-focus kv-mark-closed', 'Snow day', ['Closed day']]);
        expect(tuesday.getAttribute('aria-label')).toBe('Tue, Dec 8: closed day. Snow day');
    });

    test('SHOW-19 a room\'s need unknown is said in the week, not "Fully staffed"', () => {
        const data = smallCenter();
        data.rooms = data.rooms.map((r) => (r.id === 'r-pre' ? { ...r, childCount: -1 } : r));
        expect(facts(all(render(data), '.week .day')[0], '.day-fact')).toEqual(['Needs ? in 1 room']);
    });

    test('SHOW-19 SHOW-41 Coverage\'s date moves the week and the month; the calendar has no moves of its own', async () => {
        const el = render(smallCenter());
        const label = (node, card) => node.shadowRoot.querySelector(`[data-card="${card}"]`).getAttribute('aria-label');
        expect([label(el, 'week'), el.shadowRoot.querySelector('[data-nav]'), el.shadowRoot.querySelector('[data-card="month"]'), el.kind, el.date]).toEqual(['Week, Dec 7 to 13, 2026', null, null, 'week', undefined]);
        el.date = '2026-12-16';
        await Promise.resolve();
        expect([label(el, 'week'), all(el, '.week .day')[0].dataset.date]).toEqual(['Week, Dec 14 to 20, 2026', '2026-12-14']);
        el.date = '2026-12-06';
        await Promise.resolve();
        expect(label(el, 'week')).toBe('Week, Nov 30 to Dec 6, 2026');
        el.kind = 'month';
        el.date = '2027-01-08';
        await Promise.resolve();
        expect([label(el, 'month'), el.shadowRoot.querySelector('[data-card="week"]'), el.kind]).toEqual(['Month, January 2027', null, 'month']);
        expect(all(el, '.month .cell').find((c) => c.dataset.date === '2027-01-01')).toBeTruthy();
        el.date = '2026-11-30';
        await Promise.resolve();
        expect(label(el, 'month')).toBe('Month, November 2026');
        el.kind = 'anything';
        await Promise.resolve();
        expect(label(el, 'week')).toBe('Week, Nov 30 to Dec 6, 2026');
    });

    test('SHOW-19 closed days have a solid edge on the sunken well, never dashes; month cells are one height', () => {
        const own = require('fs').readFileSync(require('path').join(__dirname, '..', 'kvellCalendar.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
        expect(own).not.toMatch(/border-style: dashed|_dashed/);
        expect(own).toMatch(/\.day\.kv-mark-closed,\s*\.cell\.kv-mark-closed \{\s*background: var\(--kv-well\);/);
        expect(own).toMatch(/\.cell \{[^}]*\sheight: var\(--kv-day-height\);[^}]*overflow: hidden;/);
        const sat = all(month(smallCenter()), '.month .cell').find((c) => c.dataset.date === '2026-12-12');
        expect([sat.classList.contains('kv-mark-closed'), sat.getAttribute('title')]).toEqual([true, 'Sat, Dec 12: closed day']);
    });

    test('SHOW-19 dates shown that the records don\'t hold are asked for, once, through the frame', async () => {
        const data = { ...smallCenter(), range: { from: '2026-11-30', to: '2027-01-07' } };
        const el = createElement('c-kvell-calendar', { is: KvellCalendar });
        const asked = jest.fn();
        el.addEventListener('needdata', asked);
        el.data = data;
        el.today = MONDAY;
        el.kind = 'month';
        document.body.appendChild(el);
        await Promise.resolve();
        expect(asked).not.toHaveBeenCalled();
        el.date = '2027-01-07';
        await Promise.resolve();
        expect(asked.mock.calls.map((c) => c[0].detail)).toEqual([{ date: '2027-01-01', to: '2027-01-31' }]);
        el.data = { ...data };
        await Promise.resolve();
        expect(asked).toHaveBeenCalledTimes(1);
        expect(all(el, '.month .cell').find((c) => c.dataset.date === '2027-01-20').getAttribute('aria-label')).toMatch(/not loaded yet$/);
    });
});
