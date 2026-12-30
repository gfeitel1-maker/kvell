import { createElement } from 'lwc';
import KvellHome from 'c/kvellHome';
import { smallCenter, MONDAY, TUESDAY, NEXT_MONDAY } from 'kvell-test/testCenters';
import { flush, flushTask, resetPage, mount, watchBar } from 'kvell-test/testSupport';
import { LINK_LIMIT, PASTE_LINE, openApp, mailtoLink, smsLink } from 'c/kvellHome';
import { initialsOf } from 'c/kvellRoundUp';

// Every name is invented.
function render(data, today = MONDAY, now = null) {
    return mount('c-kvell-home', KvellHome, { data, today, now });
}

// D218, SHOW-646: the week's dates, as This week tells the top bar.
const weekShown = (el) => el.barSaid?.dates?.label;
const panel = (el, key) => el.shadowRoot.querySelector(`[data-panel="${key}"]`);
const absent = (teacherId, start, end, extra = {}) => ({ id: `a-${teacherId}-${start}`, teacherId, date: MONDAY, start, end, ...extra });
const rooms = (el) => [...el.shadowRoot.querySelectorAll('.room')];
// D256: who is out is listed in Time off's pop-up, each name a button to their own pop-up.
const marks = (el) => [...el.shadowRoot.querySelectorAll('.out-name')];
const openOut = async (el) => {
    el.shadowRoot.querySelector('[data-count="timeOff"]').click();
    await flush();
};
const person = async (el, i = 0) => {
    if (!marks(el).length) await openOut(el);
    marks(el)[i].click();
    await flush();
};
const roomNames = (el) => rooms(el).map((r) => r.querySelector('.room-name').textContent);
const tile = (el, key) => el.shadowRoot.querySelector(`[data-count="${key}"]`);
const days = (el) => [...el.shadowRoot.querySelectorAll('.day')];
// A day's words, as it reads: each fact a span, the dot between them drawn by the style.
const said = (d) => [...d.querySelectorAll('.day-fact > span')].map((s) => s.textContent).join(' · ');
const choose = async (el, date) => {
    el.shadowRoot.querySelector(`button.day[data-date="${date}"]`).click();
    await flush();
};
const heard = (el, name) => {
    const handler = jest.fn();
    el.addEventListener(name, handler);
    return handler;
};
// The usual week Monday to Friday, so a day is short only when someone is out.
const everyDay = (data) => ({ ...data, usualBlocks: [1, 2, 3, 4, 5].flatMap((weekday) => data.usualBlocks.map((b) => ({ ...b, id: `${b.id}-${weekday}`, weekday }))) });
const css = (file) => require('fs').readFileSync(require('path').join(__dirname, '..', '..', file), 'utf8');

afterEach(() => {
    resetPage();
    jest.restoreAllMocks();
});

describe('This week, the short start place (D207, D214)', () => {
    test('SHOW-630 SHOW-110 D236 D237 pictures and numbers in order, the days and first openings before the plan and counts, no rows, no item\'s actions and no pop-up as it opens', () => {
        const el = render(smallCenter({ absences: [absent('t-ben', '09:00', '11:00')], requests: [{ id: 'q1', teacherId: 't-ben', status: 'new', startDate: TUESDAY }] }));
        expect([...el.shadowRoot.querySelectorAll('[data-panel]')].map(c => c.dataset.panel)).toEqual(['pair', 'plan', 'week', 'rooms', 'tiles']);
        expect([...el.shadowRoot.querySelector('[data-panel="pair"]').children].map((c) => c.dataset.panel)).toEqual(['plan', 'week', 'rooms']);
        // No rows of items (the requests are in Requests' pop-up), no item's actions, no pop-up as it opens.
        expect([el.shadowRoot.querySelectorAll('[data-group], [data-action="assign"], .kv-row').length, panel(el, 'person'), panel(el, 'sheet'), panel(el, 'requests')]).toEqual([0, null, null, null]);
        expect(el.shadowRoot.querySelector('[data-panel="coming-up"], [data-panel="glance"], [data-panel="chosen"]')).toBeNull();
        expect(css('kvellHome/kvellHome.css')).toMatch(/^@import 'c\/kvellStyles';/);
        // The frame's top bar heads the page (D218, SHOW-740): no heading of its own, the week first.
        expect([el.shadowRoot.querySelector('slot'), el.shadowRoot.querySelector('.home').firstElementChild.dataset.panel]).toEqual([null, 'pair']);
        // Before its records, nothing is drawn.
        const empty = createElement('c-kvell-home', { is: KvellHome });
        document.body.appendChild(empty);
        expect(empty.shadowRoot.querySelector('.home')).toBeNull();
    });

    test('SHOW-631 D236 D252 the rooms short on the chosen day, each opening with its name, time and need; none short, one calm line', async () => {
        const data = smallCenter({ absences: [absent('t-ben', '09:00', '11:00')] });
        const el = render(data);
        const card = panel(el, 'rooms');
        // Titled for the day, one list across the card, no rows by age group.
        expect([card.getAttribute('aria-labelledby') === card.querySelector('h2').id, card.querySelector('h2').textContent, card.querySelectorAll('ul.rooms').length, card.querySelectorAll('.row, .group-name').length]).toEqual([true, 'Rooms short today', 1, 0]);
        // Only the room short, with the absent name and the exact time,
        // no stripe; its need on hover and to a screen reader.
        expect(rooms(el).map((r) => [r.textContent.trim(), r.className, r.getAttribute('aria-label'), r.title === r.getAttribute('aria-label'), r.getAttribute('aria-haspopup')])).toEqual([
            ['ToddlersBen Sample out1 needed until 11 AMFind cover', 'room kv-focus', 'Find cover for Toddlers, 9–11 AM, 1 needed', true, 'dialog']
        ]);
        expect(el.shadowRoot.querySelectorAll('[class*="kv-mark-"]')).toHaveLength(0);
        // Choosing it asks for its pop-up on the chosen day at its first gap still to come (SHOW-70).
        const opened = heard(el, 'openday');
        rooms(el)[0].click();
        expect(opened.mock.calls.map((c) => c[0].detail)).toEqual([{ date: MONDAY, roomId: 'r-tod', start: '09:00', end: '11:00' }]);
        // D289: short only earlier today, it is put away: not listed, not counted, and a plain line says so, never the calm one.
        const noon = render(data, MONDAY, '12:00');
        expect([rooms(noon).length, panel(noon, 'rooms').querySelector('[data-note="calm"]'), panel(noon, 'rooms').querySelector('[data-note="over"]').textContent]).toEqual([0, null, 'Nothing left to cover today.']);
        expect(noon.shadowRoot.textContent).not.toMatch(/Earlier today/);
        const later = render(data, MONDAY, '10:30');
        expect(rooms(later).map((r) => r.dataset.roomId)).toEqual(['r-tod']);
        // The clock moves on, then is lost: put away, then simply short again.
        later.now = '12:00';
        await flush();
        expect(rooms(later)).toHaveLength(0);
        later.now = undefined;
        await flush();
        expect(rooms(later).map((r) => r.dataset.roomId)).toEqual(['r-tod']);
        // Short earlier and still to come: a plain card, opening at the gap still to come, saying only that one.
        const both = render(smallCenter({ absences: [absent('t-ben', '09:00', '10:00'), absent('t-ben', '15:00', '16:00')] }), MONDAY, '12:00');
        expect(rooms(both).map((r) => [r.textContent.trim(), r.getAttribute('aria-label'), r.dataset.start])).toEqual([['ToddlersBen Sample out1 needed until 4 PMFind cover', 'Find cover for Toddlers, 3–4 PM, 1 needed', '15:00']]);
        // Another day: every room short that day, in the board's order, by name, wrapping across the card.
        await choose(el, TUESDAY);
        expect([panel(el, 'rooms').querySelector('h2').textContent, roomNames(el)]).toEqual(['Rooms short on Tue, Dec 8', ['Toddlers', 'Pre-K', 'Toddlers', 'Toddlers']]);
        // Two rooms of one age group are two items, each by its own name, in the center's order.
        const twice = smallCenter();
        twice.rooms = [...twice.rooms, { id: 'r-tod2', name: 'Toddlers 2', displayOrder: 3, active: true, childCount: 4, ageGroupIds: ['tod'] }];
        const two = render(twice);
        await choose(two, TUESDAY);
        expect(roomNames(two)).toEqual(['Toddlers', 'Pre-K', 'Toddlers 2', 'Toddlers', 'Toddlers']);
        // A room whose need can't be worked out is a setup need, shown where it is fixed: not in the row.
        const unknown = smallCenter();
        unknown.rooms = unknown.rooms.map((r) => (r.id === 'r-pre' ? { ...r, childCount: -1 } : r));
        expect(rooms(render(unknown))).toEqual([]);
        // None short: one calm line in the center's words, no list.
        const calm = smallCenter({ words: { room: 'class', rooms: 'classes' } });
        const quiet = render(calm);
        expect([panel(quiet, 'rooms').querySelector('ul'), panel(quiet, 'rooms').querySelector('h2').textContent, panel(quiet, 'rooms').querySelector('[data-note="calm"]').textContent]).toEqual([null, 'Classes short today', 'Every class is fully staffed.']);
        // D357: each opening has a flexible name and an explicit action.
        const sheet = css('kvellStyles/kvellStyles.css');
        expect(sheet).toMatch(/\.home \.room, \.home \.tile \{[^}]*grid-template-columns: minmax\(0, 1fr\) auto auto;/);
        expect(card.querySelector('.find-cover').textContent.trim()).toBe('Find cover');
    });

    test('SHOW-631 covered groups cannot hide an assignment that needs review', () => {
        const el = mount('c-kvell-home', KvellHome, { assignmentWeek: {
            data: smallCenter(), today: MONDAY, blocked: false, plan: { all: '', summary: '' },
            days: [{ name: 'Mon', date: MONDAY, chosen: true, missing: [], absent: [], checks: ['Ari Lane · Sprouts'], line: '1 to check' }]
        } });
        expect(days(el)[0].querySelector('.day-summary').textContent).toBe('1 to check');
        expect(el.shadowRoot.querySelector('.kv-daily-review').textContent).toMatch(/Ari Lane · Sprouts.*Check availability/);
        expect(el.shadowRoot.textContent).not.toMatch(/\bdut(?:y|ies)\b/i);
    });

    test('SHOW-631 overnight assignments show clock time and preserve the opening day when choosing relief', () => {
        const opening = { roomId: 'r-tod', start: '24:15', end: '30:00', short: 2 };
        const el = mount('c-kvell-home', KvellHome, { assignmentWeek: {
            data: smallCenter({ words: { room: 'post', rooms: 'posts' } }), today: MONDAY,
            days: [{ name: 'Mon, Dec 7', date: MONDAY, chosen: true, missing: ['r-tod'], absent: [], line: '1 below target', openings: [opening] }],
            blocked: false, plan: { all: '', summary: '' }
        } });
        expect(panel(el, 'rooms').querySelector('.moment-time').textContent).toBe('12:15 AM');
        expect(panel(el, 'rooms').querySelector('.moment b').textContent).toBe('2 needed in 1 post');
        expect(rooms(el)[0].querySelector('.until').textContent).toBe('2 needed until 6 AM next day');
        const opened = heard(el, 'openday');
        rooms(el)[0].click();
        expect(opened.mock.calls[0][0].detail).toEqual({ date: MONDAY, roomId: 'r-tod', start: '24:15', end: '30:00' });
    });

    test('SHOW-631 SHOW-783 concurrent shortages count people, later intervals keep their own times, the day counts each room once', async () => {
        const el = render(everyDay(smallCenter({ absences: [
            absent('t-ana', '09:15', '12:00'), absent('t-ben', '09:15', '10:00'), absent('t-dov', '09:15', '11:00')
        ] })));
        const headline = () => panel(el, 'rooms').querySelector('.moment b')?.textContent;
        expect(headline()).toBe('3 needed in 2 rooms');
        expect(days(el)[0].querySelector('.day-summary').textContent).toBe('2 short');
        expect(rooms(el).map(r => [r.dataset.roomId, r.dataset.start, r.dataset.end])).toEqual([
            ['r-tod', '09:15', '10:00'], ['r-pre', '09:15', '11:00'], ['r-tod', '10:00', '12:00']
        ]);
        el.now = '11:00';
        await flush();
        expect(headline()).toBe('1 needed in 1 room');
        expect(rooms(el)[0].querySelector('.until').textContent).toBe('1 needed until noon');
        expect(el.shadowRoot.querySelector('.later')).toBeNull();
        el.now = '12:00';
        await flush();
        expect(rooms(el)).toHaveLength(0);
        expect(days(el)[0].querySelector('.day-summary').textContent).toBe('Covered');
    });

    test('SHOW-631 SHOW-783 D268 D289 on today after a morning shortage, the rooms short and the day card always agree, the shortage that is over put away', async () => {
        // Ben out 9 to 11 and Dov 7 to 8 on Monday; at 2 PM both shortages are over, and a third room is short later.
        const data = smallCenter({ absences: [absent('t-ben', '09:00', '11:00'), absent('t-dov', '07:00', '08:00')] });
        data.rooms = [...data.rooms, { id: 'r-late', name: 'Annex', displayOrder: 3, active: true, childCount: 4, ageGroupIds: ['tod'] }];
        for (const now of ['06:00', '10:00', '14:00', '17:59', null]) {
            const el = render(data, MONDAY, now);
            const monday = days(el)[0];
            const counted = Number(monday.querySelector('.day-fact').textContent.match(/^(\d+) under/)[1]);
            expect([now, rooms(el).length]).toEqual([now, counted]);
            expect([now, panel(el, 'rooms').querySelector('[data-note="calm"]')]).toEqual([now, null]);
        }
        const afternoon = render(data, MONDAY, '14:00');
        expect(rooms(afternoon).map((r) => r.querySelector('.room-name').textContent)).toEqual(['Annex']);
        expect([said(days(afternoon)[0]), tile(afternoon, 'coverage').querySelector('.kv-figure').textContent]).toEqual(['1 under · 2 absent', '3']);
        // Nothing short all day: the calm line, never "from now on".
        const calm = render(everyDay(smallCenter()), MONDAY, '14:00');
        expect(panel(calm, 'rooms').querySelector('[data-note="calm"]').textContent).toBe('Every room is fully staffed.');
    });

    test('SHOW-783 D289 a shortage whose time is over is put away: a gap earlier today, a day gone, a week over; none counted, none listed', async () => {
        // Ben out Monday 9 to 11: Toddlers short then, and every other day fully staffed, so only that gap is in the week.
        const data = everyDay(smallCenter({ absences: [absent('t-ben', '09:00', '11:00')] }));
        const count = (el) => tile(el, 'coverage').querySelector('.kv-figure').textContent;
        // Before the gap is over: listed, counted by the day and the week.
        const early = render(data, MONDAY, '08:00');
        expect([count(early), said(days(early)[0]), rooms(early).map((r) => r.dataset.roomId)]).toEqual(['1', '1 under · 1 absent', ['r-tod']]);
        // Midday today, the morning gap over: not counted, not listed, "Fully staffed", and the rows say why in plain words.
        const noon = render(data, MONDAY, '12:00');
        expect([count(noon), tile(noon, 'coverage').querySelector('.what').textContent, said(days(noon)[0]), rooms(noon).length]).toEqual(['0', 'rooms short this week', 'Fully staffed · 1 absent', 0]);
        expect([panel(noon, 'rooms').querySelector('[data-note="over"]').textContent, panel(noon, 'rooms').querySelector('[data-note="calm"]')]).toEqual(['Nothing left to cover today.', null]);
        // Midday with a gap still to come: only that one is counted and listed.
        const split = render(everyDay(smallCenter({ absences: [absent('t-ben', '09:00', '10:00'), absent('t-ben', '15:00', '16:00')] })), MONDAY, '12:00');
        expect([count(split), said(days(split)[0]), rooms(split).map((r) => r.dataset.start)]).toEqual(['1', '1 under · 1 absent', ['15:00']]);
        // A day gone: it stays in the strip, can be chosen, and reads as over in the quiet look, no shortfall in it.
        const gone = render(data, TUESDAY, '10:00');
        expect([count(gone), said(days(gone)[0]), days(gone)[0].getAttribute('aria-label'), [...days(gone)[0].querySelectorAll('.day-name, .day-fact > span')].map((s) => s.classList.contains('kv-muted'))]).toEqual(['0', 'Over · 1 absent', 'Mon, Dec 7: Over, 1 absent', [true, true, true]]);
        expect(days(gone)[1].querySelector('.day-name').className).toBe('day-name kv-today-name kv-small-strong');
        await choose(gone, MONDAY);
        expect([days(gone)[0].getAttribute('aria-current'), rooms(gone).length, panel(gone, 'rooms').querySelector('[data-note="over"]').textContent]).toEqual(['true', 0, 'Nothing left to cover on Mon, Dec 7.']);
        // Friday after closing, every gap of the week over: the week reads as a week with nothing to fix.
        const over = render(smallCenter({ absences: [absent('t-ben', '09:00', '11:00')] }), '2026-12-11', '18:30');
        expect([count(over), tile(over, 'coverage').getAttribute('aria-label'), days(over).map((d) => said(d)), rooms(over).length]).toEqual(['0', "0 rooms short this week, open Coverage's week", ['Over · 1 absent', 'Over · 0 absent', 'Over · 0 absent', 'Over · 0 absent', 'Fully staffed · 0 absent'], 0]);
        // The clock unknown: every gap still counts, as before.
        expect(count(render(data, MONDAY, null))).toBe('1');
        // The count in the list of screens is Coverage's own and is not this week's (it still counts the day as it was).
        const { roundUp } = require('c/kvellRoundUp');
        expect(roundUp({ data, today: MONDAY }).roomsShort).toBe(1);
    });

    test('SHOW-783 D289 a gap ending exactly at the center\'s clock is over: put away at its end minute, listed the minute before', () => {
        const data = everyDay(smallCenter({ absences: [absent('t-ben', '09:00', '11:00')] }));
        const at = (now) => { const el = render(data, MONDAY, now); return [rooms(el).length, tile(el, 'coverage').querySelector('.kv-figure').textContent, said(days(el)[0])]; };
        expect([at('10:59'), at('11:00'), at('11:01')]).toEqual([[1, '1', '1 under · 1 absent'], [0, '0', 'Fully staffed · 1 absent'], [0, '0', 'Fully staffed · 1 absent']]);
    });

    test('SHOW-641 a day\'s "under" keeps the bold blue when the center renames the word, and "Fully staffed" stays quiet (D48, D285)', () => {
        const data = smallCenter({ words: { under: 'short' }, absences: [absent('t-ben', '09:00', '11:00')] });
        const el = render(data);
        expect([said(days(el)[0]), [...days(el)[0].querySelectorAll('.day-fact > span')].map((s) => s.className)]).toEqual(['1 short · 1 absent', ['kv-problem-words', '']]);
        const calm = render(everyDay(smallCenter({ words: { under: 'short' } })));
        expect([...days(calm)[0].querySelectorAll('.day-fact > span')].map((s) => s.className)).toEqual(['kv-muted', '']);
    });

    test('SHOW-632 D256 who is out this week: Time off\'s pop-up lists them in name order, every day out with its times, never the reason; "Open Absences" goes to Time off\'s absences', async () => {
        const tue = (teacherId, start, end) => ({ ...absent(teacherId, start, end), id: `t-${teacherId}`, date: TUESDAY });
        // Tuesday's usual schedule, so Ben works then too.
        const data = smallCenter({ words: { absent: 'away' }, absences: [absent('t-dov', '13:00', '14:00', { reason: 'PRIVATE-REASON' }), absent('t-ben', '09:00', '11:00'), tue('t-ben', '07:00', '18:00')] });
        data.usualBlocks = [...data.usualBlocks, { id: 'b2t', teacherId: 't-ben', kind: 'room', roomId: 'r-tod', weekday: 2, start: '07:00', end: '18:00' }];
        const el = render(data);
        // Nobody is listed on the page itself: no initials, no marks (D256).
        expect([marks(el).length, el.shadowRoot.querySelector('.who, .marks, [data-panel="out"]')]).toEqual([0, null]);
        const popup = heard(el, 'popup');
        await openOut(el);
        const sheet = panel(el, 'sheet');
        expect([sheet.dataset.sheet, sheet.getAttribute('role'), sheet.getAttribute('aria-modal'), sheet.querySelector('h2').textContent, el.shadowRoot.activeElement]).toEqual(['out', 'dialog', 'true', 'Away this week', sheet.querySelector('h2')]);
        expect(popup.mock.calls.map((c) => c[0].detail)).toEqual([{ open: true, lost: false }]);
        expect([...sheet.querySelectorAll('.out-person')].map((li) => [li.querySelector('.out-name').textContent, [...li.querySelectorAll('.out-day')].map((d) => d.textContent)])).toEqual([
            ['Ben Sample', ['Mon, Dec 7: 9:00 AM to 11:00 AM', 'Tue, Dec 8: 7:00 AM to 6:00 PM']],
            ['Dov Test', ['Mon, Dec 7: 1:00 PM to 2:00 PM']]
        ]);
        expect(el.shadowRoot.innerHTML).not.toContain('PRIVATE-REASON');
        // Its link goes to Time off, on its Absences tab.
        const nav = heard(el, 'navigate');
        const go = sheet.querySelector('[data-action="time-off"]');
        expect([go.textContent, go.className]).toEqual(['Open Absences', 'kv-link kv-link_forward kv-screen-only kv-focus']);
        go.click();
        await flush();
        expect([nav.mock.calls[0][0].detail, panel(el, 'sheet')]).toEqual([{ screen: 'leave', startTab: 'absences' }, null]);
        // Close and Escape close it, focus back on the Time off tile.
        await openOut(el);
        panel(el, 'sheet').querySelector('[data-action="close"]').click();
        await flush();
        expect([panel(el, 'sheet'), el.shadowRoot.activeElement]).toEqual([null, tile(el, 'timeOff')]);
        await openOut(el);
        panel(el, 'sheet').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true }));
        await flush();
        expect([panel(el, 'sheet'), el.shadowRoot.activeElement]).toEqual([null, tile(el, 'timeOff')]);
        // Someone out only on a day of the week other than today is out this week too.
        const later = render(smallCenter({ absences: [tue('t-ben', '09:00', '10:00')], usualBlocks: data.usualBlocks }));
        await openOut(later);
        expect(marks(later).map((m) => m.textContent)).toEqual(['Ben Sample']);
        // Nobody out: 0, and the pop-up says so in one line.
        const none = render(smallCenter());
        expect(tile(none, 'timeOff').querySelector('.kv-figure').textContent).toBe('0');
        await openOut(none);
        expect([marks(none).length, panel(none, 'sheet').querySelector('[data-note="no-one-out"]').textContent]).toEqual([0, 'No one is absent Dec 7 to 13, 2026.']);
        expect([initialsOf('Ana Example'), initialsOf(' cher '), initialsOf('Mary Ann de Vries'), initialsOf(''), initialsOf('(no name)'), initialsOf(undefined)]).toEqual(['AE', 'CH', 'MV', '?', '?', '?']);
    });

    test('SHOW-633 while a person\'s pop-up is open the rest of Today is inert and the frame is told; a reload taking them off the out list closes it, focus back on the Time off tile', async () => {
        const el = render(smallCenter({ absences: [absent('t-ben', '09:00', '11:00')] }));
        const told = heard(el, 'popup');
        await person(el);
        const parts = () => [...el.shadowRoot.querySelector('.home').children].filter((n) => !n.matches('.kv-scrim, .kv-dialog')).map((n) => n.inert);
        expect(parts()).toHaveLength(2);
        expect([...new Set(parts())]).toEqual([true]);
        expect(told.mock.calls.map((c) => c[0].detail)).toEqual([{ open: true, lost: false }]);
        el.data = smallCenter({ absences: [] });
        await flush();
        await flush();
        expect([panel(el, 'person') === null, [...new Set(parts())], el.shadowRoot.activeElement]).toEqual([true, [false], tile(el, 'timeOff')]);
        expect(told.mock.calls.map((c) => c[0].detail)).toEqual([{ open: true, lost: false }, { open: false, lost: false }]);
    });

    test('SHOW-633 SHOW-180 a name in Time off\'s pop-up opens that person\'s pop-up over Today: their times, their week a link away; Close, Escape or the scrim close it, focus back on the Time off tile', async () => {
        const el = render(smallCenter({ absences: [absent('t-ben', '09:00', '11:00')] }));
        await person(el);
        const pop = panel(el, 'person');
        expect([pop.getAttribute('role'), pop.getAttribute('aria-modal'), pop.querySelector('h2').textContent, pop.querySelector('.kv-dialog-sub').textContent]).toEqual(['dialog', 'true', 'Ben Sample', 'Mon, Dec 7: 9:00 AM to 11:00 AM']);
        expect(el.shadowRoot.activeElement).toBe(pop.querySelector('h2'));
        expect(el.shadowRoot.querySelector('.kv-scrim')).not.toBeNull();
        // Out for part of the day: no stand-in.
        expect(pop.querySelector('c-kvell-stand-in-day')).toBeNull();
        const close = pop.querySelector('[data-action="close"]');
        expect([close.textContent, close.getAttribute('aria-label'), close.className]).toEqual(['Close', 'Close Ben Sample', 'kv-button kv-button_secondary kv-button_small kv-focus']);
        close.click();
        await flush();
        expect([panel(el, 'person'), panel(el, 'sheet'), el.shadowRoot.activeElement]).toEqual([null, null, tile(el, 'timeOff')]);
        // Escape closes it too (another key doesn't), as does the scrim.
        await person(el);
        panel(el, 'person').dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true, composed: true }));
        await flush();
        expect(panel(el, 'person')).not.toBeNull();
        panel(el, 'person').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true }));
        await flush();
        expect(panel(el, 'person')).toBeNull();
        await person(el);
        el.shadowRoot.querySelector('.kv-scrim').click();
        await flush();
        expect(panel(el, 'person')).toBeNull();
        // Their week, a link away.
        await person(el);
        const nav = heard(el, 'navigate');
        const week = panel(el, 'person').querySelector('[data-action="teacher"]');
        expect([week.textContent, week.className]).toEqual(['Open their week', 'kv-link kv-link_forward kv-screen-only kv-focus']);
        week.click();
        await flush();
        expect([nav.mock.calls[0][0].detail, panel(el, 'person')]).toEqual([{ screen: 'teacher', teacherId: 't-ben' }, null]);
    });

    test('SHOW-176 R39 an absence with only one of its two times: the times it counts and how Kvell counts it, in Time off\'s pop-up and the person\'s', async () => {
        // Ben works two shifts on Mondays here, 7:00 to 12:00 and 15:00 to 18:00.
        const data = smallCenter({ absences: [absent('t-ben', null, '10:00')] });
        data.usualBlocks = [
            ...data.usualBlocks.filter((b) => b.teacherId !== 't-ben'),
            { id: 'am', teacherId: 't-ben', kind: 'room', roomId: 'r-tod', weekday: 1, start: '07:00', end: '12:00' },
            { id: 'pm', teacherId: 't-ben', kind: 'room', roomId: 'r-tod', weekday: 1, start: '15:00', end: '18:00' }
        ];
        const el = render(data);
        const said = '7:00 AM to 12:00 PM. Their absence has only an end time, so Kvell counts their whole shift. Confirm or fix its times in Time off.';
        await openOut(el);
        expect(panel(el, 'sheet').querySelector('.out-day').textContent).toBe(`Mon, Dec 7: ${said}`);
        await person(el);
        expect(panel(el, 'person').querySelector('.kv-dialog-sub').textContent).toBe(`Mon, Dec 7: ${said}`);
        // Out for more than one stretch, the words name the stretch it counts.
        data.absences = [absent('t-ben', null, '10:00'), absent('t-ben', '15:00', '16:00')];
        const two = render({ ...data });
        await openOut(two);
        expect(panel(two, 'sheet').querySelector('.out-day').textContent).toBe('Mon, Dec 7: 7:00 AM to 12:00 PM and 3:00 PM to 4:00 PM. Their absence has only an end time, so Kvell counts their whole shift, 7:00 AM to 12:00 PM. Confirm or fix its times in Time off.');
        // Counted wholly outside the day's hours: no times backwards or cut away, only how Kvell counts it.
        const late = render(smallCenter({ absences: [absent('t-ben', '18:30', null)] }));
        await openOut(late);
        expect(panel(late, 'sheet').querySelector('.out-day').textContent).toBe('Mon, Dec 7: Their absence has only a start time, 6:30 PM, and no shift of theirs is then or after, so Kvell counts from then to the end of the day. Confirm or fix its times in Time off.');
    });

    test('SHOW-634 SHOW-21 SHOW-122 D237 D256 four counts for the week: Coverage, Time off, Messages and Requests, each a big number, one button named with its count and nothing more, no hover text', async () => {
        const tue = { id: 'a-tue', teacherId: 't-dov', date: TUESDAY, start: '07:00', end: '18:00' };
        const data = everyDay(smallCenter({
            absences: [absent('t-ben', '09:00', '11:00'), tue],
            requests: [{ id: 'q1', teacherId: 't-ben', status: 'new', startDate: TUESDAY }, { id: 'q2', teacherId: 't-ana', status: 'accepted', startDate: TUESDAY }],
            messages: [{ id: 'm1', teacherId: 't-ben', date: MONDAY, status: 'draft', body: 'Hi' }, { id: 'm2', teacherId: 't-ana', date: MONDAY, status: 'failed', result: 'Bounced.' }]
        }));
        const el = render(data);
        const said = (key) => {
            const t = tile(el, key);
            return [t.tagName, t.querySelector('.kv-figure').textContent, t.querySelector('.what').textContent, t.querySelector('.go').textContent, t.querySelector('.go').className, t.getAttribute('aria-label'), t.getAttribute('aria-haspopup')];
        };
        // Coverage counts each room short on any day of the week once (D83): Toddlers on Monday, Pre-K on Tuesday.
        expect([said('coverage'), said('timeOff'), said('messages'), said('requests')]).toEqual([
            ['BUTTON', '2', 'rooms short this week', 'Coverage', 'go kv-screen-only', "2 rooms short this week, open Coverage's week", null],
            ['BUTTON', '2', 'absent this week', 'Time off', 'go kv-screen-only', '2 absent this week', 'dialog'],
            ['BUTTON', '1', 'message to send\u00a0· 1 failed', 'Messages', 'go kv-screen-only', '1 message to send, 1 failed', 'dialog'],
            ['BUTTON', '1', 'request to approve', 'Requests', 'go kv-screen-only', '1 request to approve', 'dialog']
        ]);
        expect([...el.shadowRoot.querySelectorAll('.tiles > button')].map((t) => [t.dataset.count, t.className, t.title])).toEqual(['coverage', 'timeOff', 'messages', 'requests'].map((k) => [k, 'tile kv-focus', '']));
        // D256: Time off is a number like the others, its initials squares gone.
        expect(tile(el, 'timeOff').querySelectorAll('*')).toHaveLength(3);
        // Messages and Requests are the numbers beside To send and Time off (SHOW-112).
        const { roundUp } = require('c/kvellRoundUp');
        const view = roundUp({ data, today: MONDAY });
        expect([view.requestsWaiting, view.drafts + view.failed]).toEqual([1, 2]);
        // Coverage opens Coverage's Week on the week shown; Time off its pop-up over This week (D256), leaving nothing.
        const opened = heard(el, 'openday');
        const nav = heard(el, 'navigate');
        tile(el, 'coverage').click();
        tile(el, 'timeOff').click();
        await flush();
        expect([opened.mock.calls.map((c) => c[0].detail), nav.mock.calls.length, panel(el, 'sheet').dataset.sheet]).toEqual([[{ date: MONDAY, view: 'week' }], 0, 'out']);
        panel(el, 'sheet').querySelector('[data-action="close"]').click();
        await flush();
        // Another day chosen: the counts stay the week's.
        await choose(el, TUESDAY);
        expect(tile(el, 'coverage').querySelector('.kv-figure').textContent).toBe('2');
        // Another week: its own count.
        el.barAction('next');
        await flush();
        expect(tile(el, 'coverage').getAttribute('aria-label')).toBe("0 rooms short this week, open Coverage's week");
        // Nothing waiting: 0 each, in the center's words.
        const calm = render(everyDay(smallCenter({ words: { rooms: 'classes', room: 'class', messages: 'notes', requests: 'asks' } })));
        expect(['coverage', 'messages', 'requests'].map((k) => [tile(calm, k).querySelector('.kv-figure').textContent, tile(calm, k).querySelector('.what').textContent])).toEqual([['0', 'classes short this week'], ['0', 'notes to send'], ['0', 'asks to approve']]);
        // The arrow is the shared forward link's: it points right (D211).
        expect(css('kvellStyles/kvellStyles.css')).toMatch(/\.kv-link_forward::after \{\s*content: '\\203A';/);
    });

    test('SHOW-643 SHOW-644 SHOW-110 D237 D256 Requests and Messages open their lists in a pop-up over This week: Time off\'s New list with a link to its New tab, and To send\'s lists, Close and Escape back on the tile', async () => {
        const requests = [{ id: 'q1', teacherId: 't-ben', status: 'new', startDate: TUESDAY, reason: 'PRIVATE-REASON' }, { id: 'q2', teacherId: 't-ana', status: 'accepted', startDate: TUESDAY }];
        const messages = [{ id: 'm1', teacherId: 't-ben', date: MONDAY, status: 'draft', channel: 'copy', body: 'Hi' }];
        const el = render(smallCenter({ requests, messages }));
        const popup = heard(el, 'popup');
        tile(el, 'requests').click();
        await flushTask();
        const sheet = panel(el, 'sheet');
        const title = sheet.querySelector('h2');
        expect([sheet.getAttribute('role'), sheet.getAttribute('aria-modal'), sheet.getAttribute('aria-labelledby') === title.id, title.textContent, el.shadowRoot.activeElement === title]).toEqual(['dialog', 'true', true, 'Time off requests to approve', true]);
        expect(popup.mock.calls.map((c) => c[0].detail)).toEqual([{ open: true, lost: false }]);
        // Time off's own screen, its New list only: no tabs, no Add request; nothing chosen until the admin chooses (SHOW-110).
        const leave = sheet.querySelector('c-kvell-leave');
        expect([leave.inPopup, leave.shadowRoot.querySelector('section').classList.contains('kv-in-popup'), leave.shadowRoot.querySelectorAll('[role="tab"]').length, leave.shadowRoot.querySelector('[data-panel="request"]')]).toEqual([true, true, 0, null]);
        // No tab is drawn, so the list is no tab's panel: the pop-up's title names it.
        const list = leave.shadowRoot.querySelector('[data-section="requests"]');
        expect([list.getAttribute('role'), list.getAttribute('aria-labelledby')]).toEqual([null, null]);
        expect([...leave.shadowRoot.querySelectorAll('.kv-row')].map((r) => r.dataset.id)).toEqual(['q1']);
        // Everything behind it is out of reach.
        expect([panel(el, 'pair').inert, panel(el, 'tiles').closest('.week-actions').inert, Boolean(sheet.inert)]).toEqual([true, true, false]);
        // Its request chosen: Escape puts the request away first, then closes the pop-up, focus back on its tile.
        leave.shadowRoot.querySelector('.kv-row').click();
        await flushTask();
        const open = leave.shadowRoot.querySelector('[data-panel="request"]');
        expect(Boolean(open)).toBe(true);
        open.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true }));
        await flushTask();
        expect([Boolean(panel(el, 'sheet')), Boolean(leave.shadowRoot.querySelector('[data-panel="request"]'))]).toEqual([true, false]);
        // Chosen again, with focus on its row as Time off leaves it: Escape from the row puts the request away, not the pop-up.
        leave.shadowRoot.querySelector('.kv-row').click();
        await flushTask();
        const row = leave.shadowRoot.querySelector('.kv-row');
        row.focus();
        row.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true }));
        await flushTask();
        expect([Boolean(panel(el, 'sheet')), Boolean(leave.shadowRoot.querySelector('[data-panel="request"]'))]).toEqual([true, false]);
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        await flushTask();
        expect([panel(el, 'sheet'), el.shadowRoot.activeElement?.dataset.count, panel(el, 'pair').inert]).toEqual([null, 'requests', false]);
        // Messages: To send's own lists, its main action in the head, and a link to To send; Close names what it closes.
        tile(el, 'messages').click();
        await flushTask();
        const box = panel(el, 'sheet');
        const send = box.querySelector('c-kvell-to-send');
        expect([box.querySelector('h2').textContent, send.inPopup, send.shadowRoot.querySelector('.tosend').classList.contains('kv-in-popup'), box.querySelector('[data-action="close"]').getAttribute('aria-label')]).toEqual(['Messages to send', true, true, 'Close messages to send']);
        // To send's main action, as its top bar has it: nothing to email yet, so it can't be used.
        expect([...box.querySelectorAll('.sheet-head-actions > *')].map((b) => [b.textContent, b.disabled])).toEqual([['Email messages', true], ['Open To send', false], ['Close', false]]);
        const nav = heard(el, 'navigate');
        box.querySelector('[data-action="to-send"]').click();
        await flushTask();
        expect([nav.mock.calls.map((c) => c[0].detail), panel(el, 'sheet')]).toEqual([[{ screen: 'tosend' }], null]);
        // Close and the scrim stay on This week, focus on the tile.
        tile(el, 'messages').click();
        await flushTask();
        panel(el, 'sheet').querySelector('[data-action="close"]').click();
        await flushTask();
        expect([panel(el, 'sheet'), el.shadowRoot.activeElement?.dataset.count]).toEqual([null, 'messages']);
        tile(el, 'requests').click();
        await flushTask();
        el.shadowRoot.querySelector('.kv-scrim').click();
        await flushTask();
        expect([panel(el, 'sheet'), el.shadowRoot.activeElement?.dataset.count]).toEqual([null, 'requests']);
        expect(el.shadowRoot.innerHTML).not.toMatch(/PRIVATE/);
        // D252, D256: Requests' pop-up links on to Time off on its New tab, in the center's words.
        tile(el, 'requests').click();
        await flushTask();
        const link = panel(el, 'sheet').querySelector('[data-action="time-off"]');
        expect([...panel(el, 'sheet').querySelectorAll('.sheet-head-actions > *')].map((b) => b.textContent)).toEqual(['Open New requests', 'Close']);
        expect(link.className).toBe('kv-link kv-link_forward kv-screen-only kv-focus');
        const toLeave = heard(el, 'navigate');
        link.click();
        await flushTask();
        expect([toLeave.mock.calls.map((c) => c[0].detail), panel(el, 'sheet')]).toEqual([[{ screen: 'leave', startTab: 'new' }], null]);
        const asks = render(smallCenter({ requests, words: { requests: 'asks' } }));
        tile(asks, 'requests').click();
        await flushTask();
        expect(panel(asks, 'sheet').querySelector('[data-action="time-off"]').textContent).toBe('Open New asks');
        // With a message to email, its main action works from the pop-up's head as from the top bar: it asks first (MSG-15).
        const base = smallCenter();
        const mailing = render({
            ...base,
            center: { ...base.center, channels: ['email', 'copy'], defaultChannel: 'email' },
            teachers: base.teachers.map((t) => ({ ...t, email: `${t.id}@example.invalid` })),
            messages: [{ id: 'm2', teacherId: 't-ana', date: MONDAY, status: 'draft', kind: 'new', channel: 'email', subject: 'A change', body: 'Hi', kvellText: 'Hi', before: '[]', edited: false, changedSinceEdit: false }]
        });
        tile(mailing, 'messages').click();
        await flushTask();
        const email = panel(mailing, 'sheet').querySelector('[data-key="send-all"]');
        expect([email.textContent, email.disabled, email.className]).toEqual(['Email', false, 'kv-button kv-button_small kv-focus']);
        // SHOW-644's one exception: the solid button over This week is To send's, in its pop-up's head.
        const solid = [...mailing.shadowRoot.querySelectorAll('button, a')].filter((b) => /\bkv-button\b/.test(b.className) && !/kv-button_secondary/.test(b.className));
        expect(solid.map((b) => b.dataset.key)).toEqual([undefined, 'send-all']);
        email.click();
        await flushTask();
        const toSend = panel(mailing, 'sheet').querySelector('c-kvell-to-send');
        expect(Boolean(toSend.shadowRoot.querySelector('[data-action="send-all-yes"]'))).toBe(true);
        // Keep answers it: focus comes back to the Email button in the head, as To send's top bar has it.
        toSend.shadowRoot.querySelector('[data-action="send-all-no"]').click();
        await flushTask();
        expect([Boolean(toSend.shadowRoot.querySelector('[data-action="send-all-yes"]')), mailing.shadowRoot.activeElement?.dataset.key]).toEqual([false, 'send-all']);
        // A message open, focus on its row: Escape puts the message away, the pop-up stays.
        toSend.shadowRoot.querySelector('.kv-row').click();
        await flushTask();
        expect(toSend.hasOpen).toBe(true);
        const mrow = toSend.shadowRoot.querySelector('.kv-row');
        mrow.focus();
        mrow.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true }));
        await flushTask();
        expect([Boolean(panel(mailing, 'sheet')), toSend.hasOpen]).toEqual([true, false]);
        // Below 1180px what is chosen opens under its list in the pop-up, never as a drawer over it; the pop-up fills a phone.
        expect(css('kvellStyles/kvellStyles.css')).toMatch(/\.kv-in-popup \.kv-panel\.kv-panel-open \{\s*position: static;/);
        expect(css('kvellStyles/kvellStyles.css')).toMatch(/@media \(max-width: 900px\) \{[\s\S]*\.kv-dialog \{\s*width: auto;\s*max-width: none;/);
    });

    test('SHOW-641 ACT-15 the week: a day for each open weekday with its rooms short and who is out, one chosen; choosing another moves the rooms short and stays on the page', async () => {
        const el = render(smallCenter({ absences: [absent('t-ben', '09:00', '11:00')] }));
        const week = panel(el, 'week');
        // Its dates and arrows are the top bar's (SHOW-646), none of its own.
        expect([week.getAttribute('aria-label'), el.barSaid.dates, week.querySelectorAll('[data-nav]').length]).toEqual([
            'Week of Dec 7 to 13, 2026',
            { label: 'Dec 7 to 13, 2026', previous: 'Previous week', next: 'Next week', group: 'Choose a week', today: "Back to today's week", away: false },
            0
        ]);
        // The small center's usual schedule is for Mondays only, so Tuesday to Friday each have both rooms short.
        // D252: each day's numbers in a row in words, with no mark.
        expect(days(el).map((d) => [d.dataset.date, d.className, d.getAttribute('aria-current'), d.getAttribute('aria-label'), [said(d)], d.querySelector('.day-look, [class*="kv-mark-"]')])).toEqual([
            ['2026-12-07', 'day kv-target kv-focus kv-selected', 'true', 'Mon, Dec 7, today: 1 under, 1 absent', ['1 under · 1 absent'], null],
            ['2026-12-08', 'day kv-target kv-focus', 'false', 'Tue, Dec 8: 2 under, 0 absent', ['2 under · 0 absent'], null],
            ['2026-12-09', 'day kv-target kv-focus', 'false', 'Wed, Dec 9: 2 under, 0 absent', ['2 under · 0 absent'], null],
            ['2026-12-10', 'day kv-target kv-focus', 'false', 'Thu, Dec 10: 2 under, 0 absent', ['2 under · 0 absent'], null],
            ['2026-12-11', 'day kv-target kv-focus', 'false', 'Fri, Dec 11: 2 under, 0 absent', ['2 under · 0 absent'], null]
        ]);
        // D285: today's name in Coverage's today blue (the shared class), never a pill.
        expect(days(el).map((d) => d.querySelector('.day-name').className)).toEqual(['day-name kv-today-name kv-small-strong', ...Array(4).fill('day-name kv-small-strong')]);
        expect(el.shadowRoot.querySelector('.kv-today')).toBeNull();
        // D285: "1 under" in the shared bold blue, "0 absent" plain.
        expect([...days(el)[0].querySelectorAll('.day-fact > span')].map((s) => s.className)).toEqual(['kv-problem-words', '']);
        // Choosing Wednesday: it is chosen, and the rooms short are Wednesday's, short all day; nothing leaves the page.
        const opened = heard(el, 'openday');
        const nav = heard(el, 'navigate');
        await choose(el, '2026-12-09');
        expect(days(el).map((d) => d.getAttribute('aria-current'))).toEqual(['false', 'false', 'true', 'false', 'false']);
        expect([opened.mock.calls.length, nav.mock.calls.length]).toEqual([0, 0]);
        expect(rooms(el).map((s) => [s.className, s.getAttribute('aria-label')])).toEqual([
            ['room kv-focus', 'Find cover for Toddlers, 7 AM–12:30 PM, 2 needed'],
            ['room kv-focus', 'Find cover for Pre-K, 7 AM–6 PM, 1 needed'],
            ['room kv-focus', 'Find cover for Toddlers, 12:30–2:30 PM, 1 needed'],
            ['room kv-focus', 'Find cover for Toddlers, 2:30–6 PM, 2 needed']
        ]);
        expect(panel(el, 'rooms').querySelector('.moment b').textContent).toBe('3 needed in 2 rooms');
        expect(el.shadowRoot.querySelector('.later h2').textContent).toBe('Later Wednesday');
        rooms(el)[0].click();
        expect(opened.mock.calls[0][0].detail).toEqual({ date: '2026-12-09', roomId: 'r-tod', start: '07:00', end: '12:30' });
        rooms(el)[2].click();
        expect(opened.mock.calls[1][0].detail).toEqual({ date: '2026-12-09', roomId: 'r-tod', start: '12:30', end: '14:30' });
        el.focusAssign('r-tod');
        expect(el.shadowRoot.activeElement).toBe(rooms(el)[2]);
        // A closed day says so and can't be chosen; a day not held yet says it is loading (ACT-2).
        const data = smallCenter();
        data.center = { ...data.center, specialDays: [{ id: 's1', date: TUESDAY, label: 'Snow day', closed: true }] };
        const closed = render({ ...data, range: { from: MONDAY, to: '2026-12-10' } });
        expect(days(closed).map((d) => [d.tagName, d.className, d.title])).toEqual([
            ['BUTTON', 'day kv-target kv-focus kv-selected', 'Mon, Dec 7, today: Fully staffed, 0 absent'],
            ['DIV', 'day kv-mark-closed', 'Tue, Dec 8: Closed day'],
            ['BUTTON', 'day kv-target kv-focus', 'Wed, Dec 9: 2 under, 0 absent'],
            ['BUTTON', 'day kv-target kv-focus', 'Thu, Dec 10: 2 under, 0 absent'],
            ['BUTTON', 'day kv-target kv-focus', 'Fri, Dec 11: Loading…']
        ]);
        // A center open six days shows six; a phone stacks them (SHOW-637).
        const six = smallCenter();
        six.center = { ...six.center, openWeekdays: [1, 2, 3, 4, 5, 6] };
        expect(days(render(six)).map((d) => d.dataset.date).at(-1)).toBe('2026-12-12');
    });

    test('SHOW-641 ACT-2 Previous week and Next week move a week, choosing its first open day, and ask once for records not held', async () => {
        const data = { ...smallCenter(), range: { from: '2026-11-30', to: '2026-12-11' } };
        const el = render(data);
        const asked = heard(el, 'needdata');
        el.barAction('next');
        await flush();
        expect([weekShown(el), days(el).map((d) => d.textContent.endsWith('Loading…'))]).toEqual(['Dec 14 to 20, 2026', [true, true, true, true, true]]);
        expect(asked.mock.calls.map((c) => c[0].detail)).toEqual([{ date: NEXT_MONDAY, to: '2026-12-20' }]);
        // Drawn again with the same week, it doesn't ask twice; held, the week shows.
        el.now = '09:00';
        await flush();
        expect(asked).toHaveBeenCalledTimes(1);
        el.data = { ...smallCenter(), range: { from: '2026-11-30', to: '2026-12-31' } };
        await flush();
        expect(days(el).map((d) => d.getAttribute('aria-current'))).toEqual(['true', 'false', 'false', 'false', 'false']);
        // Back two weeks: the week before, its Monday chosen.
        el.barAction('previous');
        await flush();
        el.barAction('previous');
        await flush();
        expect([weekShown(el), days(el)[0].dataset.date, days(el)[0].getAttribute('aria-current'), el.barSaid.dates.away]).toEqual(['Nov 30 to Dec 6, 2026', '2026-11-30', 'true', true]);
        // SHOW-646: Today goes back to the start day's week, the start day chosen.
        el.barAction('today');
        await flush();
        expect([weekShown(el), days(el)[0].getAttribute('aria-current'), el.barSaid.dates.away]).toEqual(['Dec 7 to 13, 2026', 'true', false]);
    });

    test('SHOW-641 U18 the days are one Tab stop: the arrow keys, Home and End move it among the days that can be chosen, passing a closed one', async () => {
        const data = smallCenter();
        data.center = { ...data.center, specialDays: [{ id: 's1', date: TUESDAY, label: 'Snow day', closed: true }] };
        const el = render(data);
        const stops = () => days(el).filter((d) => d.getAttribute('tabindex') === '0').map((d) => d.dataset.date);
        const key = (key) => {
            el.shadowRoot.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
            return flush();
        };
        expect([stops(), days(el).filter((d) => d.tagName === 'BUTTON').every((d) => ['0', '-1'].includes(d.getAttribute('tabindex')))]).toEqual([[MONDAY], true]);
        days(el)[0].focus();
        await key('ArrowRight');
        expect([stops(), el.shadowRoot.activeElement.dataset.date]).toEqual([['2026-12-09'], '2026-12-09']);
        await key('End');
        expect(stops()).toEqual(['2026-12-11']);
        await key('Home');
        expect(stops()).toEqual([MONDAY]);
        await key('ArrowLeft');
        expect(stops()).toEqual([MONDAY]);
    });

    test('SHOW-640 SHOW-641 after a long closure the start day\'s week, not held, is asked for once', async () => {
        // Saturday Dec 12 is closed; the next open day's week (Dec 14) is past what the records hold.
        const el = watchBar(createElement('c-kvell-home', { is: KvellHome }));
        const asked = heard(el, 'needdata');
        Object.assign(el, { data: { ...smallCenter(), range: { from: '2026-11-30', to: '2026-12-13' } }, today: '2026-12-12' });
        document.body.appendChild(el);
        el.now = '09:00';
        await flush();
        expect([weekShown(el), asked.mock.calls.map((c) => c[0].detail)]).toEqual(['Dec 14 to 20, 2026', [{ date: NEXT_MONDAY, to: '2026-12-20' }]]);
    });

    test('SHOW-644 SHOW-90 no Record absence and no solid button: the chosen day\'s plan is a quiet row at the foot, named for its day', async () => {
        const el = render(smallCenter());
        expect(el.shadowRoot.querySelector('[data-action="record-absence"]')).toBeNull();
        const solid = [...el.shadowRoot.querySelectorAll('button, a')].filter((b) => /\bkv-button\b/.test(b.className) && !/kv-button_secondary/.test(b.className));
        expect(solid.map(b=>b.textContent)).toEqual(['Share plan']);
        await openSharing(el);
        const row = panel(el, 'plan');
        expect([row.querySelector('.kv-choice-label').textContent, [...row.querySelectorAll('.plan-buttons > *')].map((b) => b.textContent)]).toEqual(["Today's plan", ['Email', 'Text']]);
        await choose(el, TUESDAY);
        const { planText } = require('c/kvellPrintDay');
        expect([row.querySelector('.kv-choice-label').textContent, decodeURIComponent(row.querySelector('[data-action="email"]').getAttribute('href')).split('&')[0]]).toEqual(['Plan for Tue, Dec 8', `mailto:?subject=${planText(el.data, TUESDAY, 'all').subject}`]);
        expect(planText(el.data, TUESDAY, 'all').subject).toBe('Daily plan · Tue, Dec 8');
    });

    test('SHOW-637 SHOW-71 on a phone days in a strip, flexible room names and stacked weekly actions', () => {
        const el = mount('c-kvell-home', KvellHome, { data: smallCenter({ absences: [absent('t-ben', '09:00', '11:00')] }), today: MONDAY, phone: true });
        expect([el.shadowRoot.querySelector('.home').className, rooms(el).length, days(el).length]).toEqual(['home kv-enter home_phone', 1, 5]);
        const sheet = css('kvellHome/kvellHome.css');
        const shared = css('kvellStyles/kvellStyles.css');
        expect(shared).toMatch(/@media \(max-width: 900px\) \{\s*\.home \.week-actions \{\s*grid-template-columns: minmax\(0, 1fr\);/);
        expect(shared).toMatch(/\.home \.find-cover \{[^}]*min-height: var\(--kv-target-touch\);/);
        expect(shared).toMatch(/@media \(max-width: 599\.98px\) \{[\s\S]*\.home \.school \.room \{\s*grid-template-columns: minmax\(0, 1fr\) auto;/);
        expect(shared).toMatch(/\.home \.room, \.home \.tile \{[^}]*overflow-wrap: anywhere;/);
        expect(shared).toMatch(/\.home \.day-slot \{[^}]*flex: 1 0 var\(--kv-target-touch\);/);
        // The week's card and the rooms short stay whole on paper.
        expect(sheet).toMatch(/@media print \{\s*\.week,\s*\.school \{\s*break-inside: avoid;/);
        // The plan's hidden legend is held inside its group, so a phone never scrolls sideways (SHOW-71).
        expect(sheet).toMatch(/\.plan-which \{\s*position: relative;/);
    });

    test('SHOW-70 after the room\'s pop-up closes, focus goes back to that room, or to the row\'s title once it isn\'t short; false with neither drawn', async () => {
        const el = render(smallCenter({ absences: [absent('t-ben', '09:00', '11:00')] }));
        expect(el.focusAssign('r-tod')).toBe(true);
        expect(el.shadowRoot.activeElement).toBe(rooms(el)[0]);
        expect(el.focusAssign('r-pre')).toBe(true);
        expect(el.shadowRoot.activeElement).toBe(panel(el, 'rooms').querySelector('h2'));
        // Focus on a room that stops being short (its cover saved, the records reloaded) goes to the row's title.
        expect(el.focusAssign('r-tod')).toBe(true);
        el.data = smallCenter();
        await flush();
        expect([rooms(el).length, el.shadowRoot.activeElement?.dataset.roomsTitle]).toEqual([0, '']);
        // The room's button removed by a reload: Chrome says focus went nowhere, and focus still goes to the title.
        const gone = render(smallCenter({ absences: [absent('t-ben', '09:00', '11:00')] }));
        gone.focusAssign('r-tod');
        rooms(gone)[0].dispatchEvent(new FocusEvent('focusout', { bubbles: true, composed: true, relatedTarget: null }));
        gone.data = smallCenter();
        await flush();
        expect(gone.shadowRoot.activeElement?.dataset.roomsTitle).toBe('');
        // Focus moved off This week (the search, the top bar's arrows) stays there when a reload takes the room away.
        const away = render(smallCenter({ absences: [absent('t-ben', '09:00', '11:00')] }));
        const search = document.createElement('input');
        document.body.appendChild(search);
        away.focusAssign('r-tod');
        rooms(away)[0].dispatchEvent(new FocusEvent('focusout', { bubbles: true, composed: true, relatedTarget: search }));
        search.focus();
        away.data = smallCenter();
        await flush();
        expect([document.activeElement === search, away.shadowRoot.activeElement?.dataset.roomsTitle ?? null]).toEqual([true, null]);
        // A day loading draws no rooms row: the frame puts focus on the page's title.
        const loading = render({ ...smallCenter(), range: { from: TUESDAY, to: TUESDAY } });
        expect(loading.focusAssign('r-tod')).toBe(false);
    });

    test('SHOW-16 SHOW-6 ACT-2 a day loading gives one line in place of the rooms, the counts staying; an open day with no rooms says so', () => {
        const notLoaded = render({ ...smallCenter(), range: { from: TUESDAY, to: TUESDAY } });
        expect([notLoaded.shadowRoot.querySelector('.kv-notice p').textContent, panel(notLoaded, 'rooms'), tile(notLoaded, 'requests') !== null]).toEqual(['Loading…', null, true]);
        // An open day with no rooms says so.
        const bare = render({ ...smallCenter(), rooms: [] });
        expect(panel(bare, 'rooms').querySelector('p').textContent).toBe('No rooms open today');
    });

    test('SHOW-2 This week reads in the center\'s words', async () => {
        const words = { absent: 'away', rooms: 'classes', room: 'class', under: 'short', teachers: 'educators', teacher: 'educator' };
        const el = render(smallCenter({ words, absences: [absent('t-ben', '09:00', '11:00')] }));
        expect(panel(el, 'rooms').querySelector('.moment b').textContent).toBe('1 needed in 1 class');
        expect(days(el)[0].title).toContain('1 short, 1 away');
        expect([tile(el, 'coverage').querySelector('.what').textContent, tile(el, 'timeOff').querySelector('.what').textContent, panel(el, 'rooms').querySelector('h2').textContent]).toEqual(['classes short this week', 'away this week', 'Classes short today']);
        await openSharing(el);
        const plan = panel(el, 'plan');
        expect([plan.querySelector('[id^="plan-hint"]').textContent, plan.querySelector('input[value="all"]').nextElementSibling.textContent]).toEqual(['One page per class.', 'All classes']);
        expect(el.shadowRoot.textContent).not.toMatch(/\b(Room|rooms?|under|teachers?)\b/);
    });
});

describe('The chosen day\'s plan: print, email or text', () => {
    test('SETUP-94 SETUP-95 today\'s plan: Print, Email and Text side by side, one hint for the plan chosen; Email and Text links carry it encoded', async () => {
        const el = render(smallCenter({ absences: [absent('t-ben', '09:00', '11:00', { reason: 'PRIVATE' })],
            covers: [{ id: 'c1', teacherId: 't-cara', roomId: 'r-pre', date: MONDAY, start: '06:00', end: '10:00' }] }));
        await openSharing(el);
        const plan = panel(el, 'plan');
        const actions = [...plan.querySelectorAll('[data-action]')];
        expect(actions.map((a) => [a.tagName, a.dataset.action, a.textContent, a.className, a.getAttribute('aria-describedby')?.startsWith('plan-hint') ?? false])).toEqual([
            ['BUTTON', 'print', 'Print plan', 'kv-button kv-button_secondary kv-button_small kv-focus', false],
            ['A', 'email', 'Email', 'kv-button kv-button_secondary kv-button_small kv-focus', true],
            ['A', 'text', 'Text', 'kv-button kv-button_secondary kv-button_small kv-focus', true]
        ]);
        expect(plan.querySelector('[id^="plan-hint"]').textContent).toBe('One page per room.');
        const { planText } = require('c/kvellPrintDay');
        const all = planText(el.data, MONDAY, 'all');
        const email = actions[1].getAttribute('href');
        expect(email).toBe(`mailto:?subject=${encodeURIComponent('Daily plan · Mon, Dec 7')}&body=${encodeURIComponent(all.text.replace(/\n/g, '\r\n'))}`);
        expect(email).toContain('%0D%0A');
        expect(actions[2].getAttribute('href')).toBe(`sms:?&body=${encodeURIComponent(all.text)}`);
        expect(email + actions[2].getAttribute('href')).not.toMatch(/PRIVATE/);
        const radio = plan.querySelector('input[value="summary"]');
        radio.checked = true;
        radio.dispatchEvent(new CustomEvent('change'));
        await flush();
        expect(plan.querySelector('[id^="plan-hint"]').textContent).toBe('The day on one page.');
        const summary = planText(el.data, MONDAY, 'summary');
        expect(decodeURIComponent(plan.querySelector('[data-action="email"]').getAttribute('href'))).toBe(`mailto:?subject=Day summary · Mon, Dec 7&body=${summary.text.replace(/\n/g, '\r\n')}`);
        const writeText = jest.fn().mockResolvedValue();
        Object.assign(navigator, { clipboard: { writeText } });
        const link = plan.querySelector('[data-action="email"]');
        link.addEventListener('click', (e) => e.preventDefault()); // the test browser can't open a mail app
        link.click();
        await flushTask();
        expect([writeText.mock.calls, plan.querySelector('[data-note="plan-status"]').textContent]).toEqual([[], '']);
        expect([mailtoLink('A b', 'x\ny'), smsLink('x y')]).toEqual(['mailto:?subject=A%20b&body=x%0D%0Ay', 'sms:?&body=x%20y']);
    });

    test('SETUP-95 SHOW-190 a plan too long for a link is copied first, and only then does the app open; uncopyable, the app stays shut and the plan is shown', async () => {
        const data = smallCenter();
        data.rooms = Array.from({ length: 30 }, (_, i) => ({ id: `r-${i}`, name: `Room ${i + 1}`, displayOrder: i, active: true, childCount: 4, ageGroupIds: ['tod'] }));
        data.usualBlocks = data.rooms.map((r, i) => ({ id: `b-${i}`, teacherId: data.teachers[i % data.teachers.length].id, kind: 'room', roomId: r.id, weekday: 1, start: '07:00', end: '18:00' }));
        const el = render(data);
        await openSharing(el);
        const plan = panel(el, 'plan');
        const { planText } = require('c/kvellPrintDay');
        const full = planText(data, MONDAY, 'all');
        expect(mailtoLink(full.subject, full.text).length).toBeGreaterThan(LINK_LIMIT);
        const email = plan.querySelector('[data-action="email"]');
        const text = plan.querySelector('[data-action="text"]');
        expect(PASTE_LINE).toBe("Paste today's plan here.");
        expect(decodeURIComponent(email.getAttribute('href'))).toBe("mailto:?subject=Daily plan · Mon, Dec 7&body=Paste today's plan here.");
        const order = [];
        const go = jest.spyOn(openApp, 'go').mockImplementation(() => order.push('opened'));
        const writeText = jest.fn().mockImplementation(() => {
            order.push('copied');
            return Promise.resolve();
        });
        Object.assign(navigator, { clipboard: { writeText } });
        const press = (link) => {
            const event = new MouseEvent('click', { bubbles: true, cancelable: true });
            link.dispatchEvent(event);
            return event;
        };
        expect(press(email).defaultPrevented).toBe(true);
        await flushTask();
        expect([writeText.mock.calls[0][0], order, go.mock.calls[0][0]]).toEqual([full.text, ['copied', 'opened'], email.getAttribute('href')]);
        expect(plan.querySelector('[data-note="plan-status"]').textContent).toBe('Plan copied. Paste it into the email.');
        writeText.mockRejectedValue(new Error('blocked'));
        expect(press(text).defaultPrevented).toBe(true);
        await flushTask();
        expect(go).toHaveBeenCalledTimes(1);
        expect(plan.querySelector('[data-note="plan-status"]').textContent).toBe("The plan couldn't be copied. Please copy it from below.");
        expect([...plan.querySelector('[data-note="plan-status"]').classList].sort()).toEqual(['hint', 'kv-status', 'kv-warning']);
        const box = plan.querySelector('textarea');
        expect([box.value, box.getAttribute('aria-label'), box.readOnly]).toEqual([full.text, 'The plan, to copy', true]);
        plan.querySelector('input[value="summary"]').dispatchEvent(new CustomEvent('change'));
        await flush();
        expect([plan.querySelector('textarea'), plan.querySelector('[data-note="plan-status"]').textContent]).toEqual([null, '']);
    });

    test('SETUP-94 SHOW-28 on a day not loaded the choices, Print, Email and Text are there but can\'t be used, never faded; a closed week offers none of them', async () => {
        const notLoaded = render({ ...smallCenter(), range: { from: TUESDAY, to: TUESDAY } });
        await openSharing(notLoaded);
        const actions = [...panel(notLoaded, 'plan').querySelectorAll('[data-action]')];
        expect(actions.map((a) => [a.tagName, a.dataset.action, a.disabled, a.className])).toEqual([
            ['BUTTON', 'print', true, 'kv-button kv-button_secondary kv-button_small kv-focus'],
            ['BUTTON', 'email', true, 'kv-button kv-button_secondary kv-button_small kv-focus'],
            ['BUTTON', 'text', true, 'kv-button kv-button_secondary kv-button_small kv-focus']
        ]);
        expect(panel(notLoaded, 'plan').querySelector('a')).toBeNull();
        const shared = css('kvellStyles/kvellStyles.css');
        const disabled = shared.match(/\.kv-button\[disabled\],\s*\.kv-button\[aria-disabled='true'\] \{([^}]*)\}/)[1];
        expect([/opacity/.test(disabled), /background: var\(--kv-white\);/.test(disabled), /color: var\(--kv-muted\);/.test(disabled)]).toEqual([false, true, true]);
        // A week closed throughout: no plan to give, said so.
        const shut = smallCenter();
        shut.center = { ...shut.center, specialDays: [0, 1, 2, 3, 4].map((i) => ({ id: `w${i}`, date: `2026-12-1${4 + i}`, label: 'Winter break', closed: true })) };
        const closed = render(shut);
        closed.barAction('next');
        await flush();
        expect([panel(closed, 'plan').querySelectorAll('button,a').length, panel(closed, 'plan').querySelector('[data-note="nothing-to-print"]').textContent]).toEqual([0, 'No plan this week.']);
    });

    test('SETUP-9 SETUP-76 Print draws the plan chosen (All rooms first), hidden on screen, then opens the browser\'s print; Today\'s own parts are hidden on paper', async () => {
        const print = jest.fn();
        window.print = print;
        const el = render(smallCenter({ absences: [absent('t-ben', '09:00', '11:00', { reason: 'PRIVATE-REASON' })] }));
        expect(el.shadowRoot.querySelector('c-kvell-print-plan')).toBeNull();
        await openSharing(el);
        const plan = panel(el, 'plan');
        const fieldset = plan.querySelector('fieldset');
        expect([fieldset.querySelector('legend').textContent, fieldset.querySelector('legend').className]).toEqual(['Which plan', 'sr']);
        const button = () => plan.querySelector('[data-action="print"]');
        button().click();
        await flush();
        const drawn = el.shadowRoot.querySelector('c-kvell-print-plan');
        expect([drawn.className, drawn.today, drawn.date, drawn.which, drawn.shadowRoot.querySelectorAll('section.room').length]).toEqual(['print-plan', MONDAY, MONDAY, 'all', 2]);
        expect(print).toHaveBeenCalledTimes(1);
        expect(el.shadowRoot.innerHTML + drawn.shadowRoot.innerHTML).not.toContain('PRIVATE-REASON');
        // A browser that never says printing ended: a second press prints again at once.
        button().click();
        expect(print).toHaveBeenCalledTimes(2);
        window.dispatchEvent(new Event('afterprint'));
        await flush();
        expect(el.shadowRoot.querySelector('c-kvell-print-plan')).toBeNull();
        const radios = [...plan.querySelectorAll('input[type="radio"]')];
        expect(radios.map((r) => [r.value, r.checked, r.nextElementSibling.textContent])).toEqual([['all', true, 'All rooms'], ['summary', false, 'Daily summary']]);
        radios[1].checked = true;
        radios[1].dispatchEvent(new CustomEvent('change'));
        await flush();
        button().click();
        await flush();
        expect(el.shadowRoot.querySelector('c-kvell-print-plan').which).toBe('summary');
        window.dispatchEvent(new Event('afterprint'));
        const sheet = css('kvellHome/kvellHome.css');
        expect(sheet).toMatch(/@media screen \{\s*\.print-plan \{\s*display: none;/);
        expect(sheet).toMatch(/@media print \{[\s\S]*\.home_printing > :not\(\.print-plan\) \{\s*display: none;/);
        expect(css('kvellApp/kvellApp.css')).toMatch(/@media print \{[\s\S]*\.side,\s*\.toolbar,[^{]*\{\s*display: none !important;/);
    });

    test('SHOW-640 SHOW-642 a closed today shows the next open day, saying so in one line, with no closed-day card and no Next open day link', async () => {
        const saturday = render(smallCenter({ requests: [{ id: 'q1', teacherId: 't-ana', status: 'new', startDate: NEXT_MONDAY }] }), '2026-12-12');
        const note = panel(saturday, 'week').querySelector('[data-note="week"]');
        expect([note.textContent, note.getAttribute('role'), saturday.shadowRoot.querySelector('[data-action="next-open-day"]'), saturday.shadowRoot.querySelector('.kv-notice')]).toEqual(['Not open today · showing Mon, Dec 14', 'status', null, null]);
        // The next week, Monday chosen: its rooms short, counts and plan.
        expect([weekShown(saturday), days(saturday)[0].getAttribute('aria-current'), panel(saturday, 'rooms').querySelector('h2').textContent, rooms(saturday).length, tile(saturday, 'requests').querySelector('.kv-figure').textContent]).toEqual(['Dec 14 to 20, 2026', 'true', 'Rooms short on Mon, Dec 14', 0, '1']);
        await openSharing(saturday);
        expect(panel(saturday, 'plan').querySelector('.kv-choice-label').textContent).toBe('Plan for Mon, Dec 14');
        const opened = heard(saturday, 'openday');
        tile(saturday, 'coverage').click();
        expect(opened.mock.calls[0][0].detail).toEqual({ date: NEXT_MONDAY, view: 'week' });
        // A closed day's own name is said first; another day chosen still says which.
        const holiday = smallCenter();
        holiday.center = { ...holiday.center, specialDays: [{ id: 's1', date: MONDAY, label: ' Snow day ', closed: true, roomIds: [] }, { id: 's3', date: MONDAY, label: 'Toddler trip', closed: true, roomIds: ['r-tod'] }] };
        const snow = render(holiday);
        expect(panel(snow, 'week').querySelector('[data-note="week"]').textContent).toBe('Not open today. Snow day · showing Tue, Dec 8');
        await choose(snow, '2026-12-10');
        expect(panel(snow, 'week').querySelector('[data-note="week"]').textContent).toBe('Not open today. Snow day · showing Thu, Dec 10');
        // An open today says nothing of the kind.
        expect(panel(render(smallCenter()), 'week').querySelector('[data-note="week"]')).toBeNull();
        // A week closed throughout says so, with no rooms.
        const shut = smallCenter();
        shut.center = { ...shut.center, specialDays: [0, 1, 2, 3, 4].map((i) => ({ id: `w${i}`, date: `2026-12-1${4 + i}`, label: 'Winter break', closed: true })) };
        const el = render(shut);
        el.barAction('next');
        await flush();
        expect([panel(el, 'week').querySelector('[data-note="week"]').textContent, panel(el, 'rooms'), el.shadowRoot.querySelectorAll('button.day').length]).toEqual(['Not open Dec 14 to 20, 2026.', null, 0]);
    });
});

async function openSharing(el) {
    const nav = panel(el, 'plan');
    const button = nav.querySelector('[aria-expanded]');
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(nav.querySelector('[data-action="email"]')).toBeNull();
    button.click();
    await flush();
    expect(button.getAttribute('aria-expanded')).toBe('true');
}
