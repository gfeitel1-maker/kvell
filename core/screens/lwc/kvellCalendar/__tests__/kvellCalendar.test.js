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

/** SHOW-211 (D222): a week's day chosen, and what its panel lists: each short room's name and times. */
async function chosen(el, day) {
    day.click();
    await Promise.resolve();
    return [...el.shadowRoot.querySelectorAll('.short-rooms li')].map((li) => li.textContent);
}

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

    test('SHOW-19 SHOW-211 Week: this week, today marked, closed days said so; choosing a day puts it in the panel, whose Open this day opens it', async () => {
        const el = render(smallCenter({ absences: [absent('t-ben', '09:00', '11:00')] }));
        const days = all(el, '.week .day');
        expect(days.map((d) => d.querySelector('.day-name').textContent)).toEqual(['Mon 7', 'Tue 8', 'Wed 9', 'Thu 10', 'Fri 11', 'Sat 12', 'Sun 13']);
        // D222: today's date in Coverage's today blue, with no pill; plain cards, the mark small beside the count it marks.
        expect([days[0].querySelector('.day-name').className, days[1].querySelector('.day-name').className]).toEqual(['day-name day-name_today', 'day-name']);
        expect(days[0].querySelector('.kv-today')).toBeNull();
        expect([days[0].className, days[1].className, days[5].className]).toEqual(['day kv-target kv-focus', 'day kv-target kv-focus', 'day kv-target kv-focus kv-mark-closed']);
        expect([...days[0].querySelectorAll('.day-fact')].map((f) => f.querySelector('.fact-mark')?.className ?? null)).toEqual([null, 'fact-mark kv-mark-under']);
        expect(days[0].querySelector('.fact-mark').getAttribute('aria-hidden')).toBe('true');
        // U10: each day says its facts in words, no squares to explain (D55, D58); the day takes the shared mark.
        expect(days[0].querySelector('.tile')).toBeNull();
        expect(days.map((d) => facts(d, '.day-fact'))).toEqual([['1 absent', '1 under'], ['2 under'], ['2 under'], ['2 under'], ['2 under'], ['Closed day'], ['Closed day']]);
        // U18: the date said once, as the month says it, then the counts and the rooms under by name and time.
        expect(days[0].getAttribute('aria-label')).toBe('Mon, Dec 7, Today: 1 room under, 1 teacher absent. Under: Toddlers, 9:00 AM to 11:00 AM');
        expect(days[1].getAttribute('aria-label')).toMatch(/^Tue, Dec 8: /);
        // Choosing a day opens nothing: its short rooms go in the panel, focus on its title; Open this day opens it.
        const handler = opened(el);
        expect(el.shadowRoot.querySelector('.kv-panel').className).toBe('kv-panel week-panel');
        expect(el.shadowRoot.querySelector('.kv-panel .kv-empty').textContent).toBe('Choose a day to see its rooms under.');
        expect(await chosen(el, days[1])).toEqual(['Toddlers7:00 AM to 6:00 PM', 'Pre-K7:00 AM to 6:00 PM']);
        expect(handler).not.toHaveBeenCalled();
        await Promise.resolve();
        expect(el.shadowRoot.querySelector('.kv-panel').className).toBe('kv-panel week-panel kv-panel-open');
        expect(el.shadowRoot.activeElement).toBe(el.shadowRoot.querySelector('.kv-panel-title'));
        expect([el.shadowRoot.querySelector('.kv-panel-title').textContent, el.shadowRoot.querySelector('.kv-panel-kind').textContent]).toEqual(['Tue, Dec 8, 2026', '2 under']);
        expect([days[1].className, days[1].getAttribute('aria-pressed'), days[0].getAttribute('aria-pressed')]).toEqual(['day kv-target kv-focus kv-selected', 'true', 'false']);
        el.shadowRoot.querySelector('[data-action="open-day"]').click();
        expect(handler.mock.calls[0][0].detail).toEqual({ date: TUESDAY });
    });

    test('SHOW-211 the week is set tight, so a day\'s short counts stay on one line beside the panel at 1280px', () => {
        const css = require('fs').readFileSync(require('path').join(__dirname, '..', 'kvellCalendar.css'), 'utf8');
        // Tight beside the panel ...
        expect(css).toMatch(/\n\.week \{[^}]*gap: var\(--kv-space-half\);[^}]*padding: var\(--kv-space-2\) var\(--kv-space-half\);/);
        expect(css).toMatch(/\n\.day \{[^}]*padding: var\(--kv-space-2\) var\(--kv-space-half\);/);
        // ... and the house spacing once the panel is a drawer, phones included.
        const narrow = css.slice(css.indexOf('@media (max-width: 1179.98px) {'));
        const block = narrow.slice(0, narrow.indexOf('\n}\n') + 3);
        expect(block).toMatch(/\.week \{\s*gap: var\(--kv-space-2\);\s*padding: var\(--kv-space-4\);\s*\}/);
        expect(block).toMatch(/\.day \{\s*padding: var\(--kv-space-2\);\s*\}/);
        const shared = require('fs').readFileSync(require('path').join(__dirname, '..', '..', 'kvellStyles', 'kvellStyles.css'), 'utf8');
        expect(shared).toMatch(/--kv-space-half: 2px;/);
        // The words themselves are never cut or shrunk: they wrap between words when they must.
        expect(css).toMatch(/\.day-fact \{\s*overflow-wrap: break-word;\s*\}/);
    });

    test('SHOW-169 on a phone the week stacks, one day a row, every day as wide as the card', () => {
        const css = require('fs').readFileSync(require('path').join(__dirname, '..', 'kvellCalendar.css'), 'utf8');
        const phone = css.slice(css.indexOf('@media (max-width: 599.98px) {', css.indexOf('SHOW-169')));
        const block = phone.slice(0, phone.indexOf('\n}\n') + 3);
        expect(block).toMatch(/\.week \{\s*grid-template-columns: minmax\(0, 1fr\);/);
        expect(block).toMatch(/\.day \{\s*min-height: 0;/);
    });

    test('SHOW-19 U18 the week is one Tab stop like the month, names its rooms under in each day\'s spoken label only (SHOW-211), and quiets past days', async () => {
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
        // SHOW-211 (D222): no rooms listed in the day; chosen, the panel lists every one, and its name says them all.
        expect(monday.querySelector('.day-room')).toBeNull();
        expect((await chosen(el, monday)).map((r) => r.replace(/\d.*$/, ''))).toEqual(['Toddlers', 'Pre-K', '(no name)', 'Annex']);
        expect(monday.getAttribute('aria-label')).toMatch(/Under: Toddlers, 7:00 AM to 12:00 PM; Pre-K, [^;]+; \(no name\), [^;]+; Annex, [^;]+$/);
        // Days the records don't hold list nobody, and never say "No rooms under." as if it were known: their counts say "Not loaded yet".
        const unheld = render({ ...data, range: { from: '2026-12-08', to: '2026-12-31' } }, '2026-12-09');
        expect(await chosen(unheld, all(unheld, '.week .day')[0])).toEqual([]);
        expect(unheld.shadowRoot.querySelector('.kv-panel-kind').textContent).toBe('Not loaded yet');
        expect(unheld.shadowRoot.querySelector('.kv-panel-card > p.kv-label')).toBeNull();
        // A day loaded with nothing under says so.
        expect(await chosen(unheld, all(unheld, '.week .day')[6])).toEqual([]);
        expect(unheld.shadowRoot.querySelector('.kv-panel-card > p.kv-label').textContent).toBe('No rooms under.');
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
        expect([weekDays[2].className, weekDays[2].querySelector('.day-special').textContent, facts(weekDays[2], '.day-fact'), weekDays[2].querySelector('.fact-mark').className]).toEqual(['day kv-target kv-focus', 'Special day', ['1 with no lead'], 'fact-mark kv-mark-nolead']);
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
        // The room short twice is listed once, with its first time and how many more (U18), in the panel (SHOW-211).
        expect([facts(monday, '.day-fact'), await chosen(el, monday), monday.getAttribute('aria-label')]).toEqual([
            ['1 absent', '1 under'],
            ['Toddlers9:00 AM to 10:00 AM and 1 more time'],
            'Mon, Dec 7, Today: 1 room under, 1 teacher absent. Under: Toddlers, 9:00 AM to 10:00 AM and 1 more time'
        ]);
        const cell = all(month(data), '.month .cell').find((c) => c.dataset.date === MONDAY);
        expect(facts(cell, '.cell-fact')).toEqual(['1 absent', '1 under']);
        const wednesday = all(el, '.week .day')[2];
        expect([facts(wednesday, '.day-fact'), await chosen(el, wednesday), wednesday.getAttribute('aria-label')]).toEqual([['Fully staffed'], [], 'Wed, Dec 9: Fully staffed']);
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
        // SHOW-211 (D222): the week's day stays a plain card, heavy or not; its count carries the mark.
        expect([all(busy, '.week .day')[0].className, all(busy, '.week .day')[0].querySelector('.fact-mark').className]).toEqual(['day kv-target kv-focus', 'fact-mark kv-mark-under']);
    });

    test('SHOW-25 words on a day\'s stripes or hatching sit on a white backing; the cards are working surfaces', () => {
        const el = render(smallCenter({ absences: [absent('t-ben', '09:00', '11:00')] }));
        const monthEl = month(smallCenter({ absences: [absent('t-ben', '09:00', '11:00')] }));
        const cell = all(monthEl, '.month .cell').find((c) => c.dataset.date === MONDAY);
        // U18: one white backing behind everything a day says, its date included, never a strip per line over the stripes.
        expect([...cell.querySelectorAll('.cell-body')].map((n) => [n.classList.contains('kv-on-mark'), n.querySelectorAll('.cell-number').length, n.querySelectorAll('.cell-fact').length])).toEqual([[true, 1, 2]]);
        expect([...cell.querySelectorAll('.cell-number, .cell-fact')].some((n) => n.classList.contains('kv-on-mark'))).toBe(false);
        // SHOW-211 (D222): a week's day is a plain card, its words straight on it, with no stripes to need a backing.
        const monday = all(el, '.week .day')[0];
        expect([monday.querySelectorAll('.kv-on-mark').length, monday.querySelectorAll('.day-name').length, monday.querySelectorAll('.day-fact').length]).toEqual([0, 1, 2]);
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

describe('SHOW-211 D222 a week\'s day chosen, in the panel', () => {
    test('SHOW-211 SHOW-180 Enter on a day chooses it; Close and Escape close the panel with focus back on the day; the arrows still move one Tab stop', async () => {
        const flush = () => Promise.resolve();
        const el = render(smallCenter({ absences: [absent('t-ben', '09:00', '11:00')] }));
        const day = (date) => el.shadowRoot.querySelector(`.week .day[data-date="${date}"]`);
        // Enter on a button is its click: the day is chosen, focus on the panel's title.
        expect(await chosen(el, day(MONDAY))).toEqual(['Toddlers9:00 AM to 11:00 AM']);
        await flush();
        const close = el.shadowRoot.querySelector('[data-action="close"]');
        expect([close.textContent, close.getAttribute('aria-label'), close.className]).toEqual(['Close', 'Close Mon, Dec 7, 2026', 'kv-button kv-button_secondary kv-button_small kv-focus kv-panel-close kv-panel-close_always']);
        close.click();
        await flush();
        expect(el.shadowRoot.querySelector('.kv-panel-card')).toBeNull();
        expect(el.shadowRoot.activeElement).toBe(day(MONDAY));
        await chosen(el, day(TUESDAY));
        await flush();
        el.shadowRoot.querySelector('.kv-panel-title').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        await flush();
        await flush();
        expect(el.shadowRoot.querySelector('.kv-panel-card')).toBeNull();
        expect(el.shadowRoot.activeElement).toBe(day(TUESDAY));
        // U18: still one Tab stop, the day chosen, the arrows moving from it.
        expect(all(el, '.week .day').filter((d) => d.getAttribute('tabindex') === '0').map((d) => d.dataset.date)).toEqual([TUESDAY]);
        day(TUESDAY).dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
        await flush();
        await flush();
        expect(el.shadowRoot.activeElement.dataset.date).toBe('2026-12-09');
    });

    test('SHOW-211 Coverage\'s date moving to another week, or the Month and back, clears the day chosen; Enter on the day chosen focuses its panel again', async () => {
        const el = render(smallCenter({ absences: [absent('t-ben', '09:00', '11:00')] }));
        await chosen(el, all(el, '.week .day')[0]);
        expect(el.shadowRoot.querySelector('.kv-panel-card')).not.toBeNull();
        el.date = '2026-12-14';
        await Promise.resolve();
        expect(el.shadowRoot.querySelector('.kv-panel-card')).toBeNull();
        expect(all(el, '.week .day').some((d) => d.classList.contains('kv-selected'))).toBe(false);
        await chosen(el, all(el, '.week .day')[1]);
        el.kind = 'month';
        await Promise.resolve();
        el.kind = 'week';
        await Promise.resolve();
        expect(el.shadowRoot.querySelector('.kv-panel-card')).toBeNull();
        expect(all(el, '.week .day').some((d) => d.classList.contains('kv-selected'))).toBe(false);
        await chosen(el, all(el, '.week .day')[1]);
        await Promise.resolve();
        all(el, '.week .day')[1].focus();
        await chosen(el, all(el, '.week .day')[1]);
        expect(el.shadowRoot.activeElement).toBe(el.shadowRoot.querySelector('.kv-panel-title'));
    });

    test('SHOW-211 the week\'s styles: plain cards with the house border, the mark one small square, today in the today blue, the panel beside the week at 1180px and wider', () => {
        const css = require('fs').readFileSync(require('path').join(__dirname, '..', 'kvellCalendar.css'), 'utf8');
        const body = (sel) => css.slice(css.indexOf(`\n${sel} {`), css.indexOf('}', css.indexOf(`\n${sel} {`)));
        expect(body('.day')).toMatch(/border: 1px solid var\(--kv-line\);/);
        expect(body('.fact-mark')).toMatch(/width: 1em;\s*height: 1em;/);
        expect(body('.day-name_today')).toMatch(/color: var\(--kv-blue\);/);
        expect(body('.week-layout')).toMatch(/grid-template-columns: minmax\(0, 1fr\) var\(--kv-panel-width\);/);
        expect(css).not.toMatch(/day_heavy|day-room|day-more/);
    });
});
