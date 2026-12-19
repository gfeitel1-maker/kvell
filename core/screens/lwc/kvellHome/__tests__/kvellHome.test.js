import { createElement } from 'lwc';
import KvellHome from 'c/kvellHome';
import { smallCenter, MONDAY, TUESDAY } from 'kvell-test/testCenters';
import { flush, flushTask, resetPage, mount } from 'kvell-test/testSupport';
import { LINK_LIMIT, PASTE_LINE, openApp, mailtoLink, smsLink } from 'c/kvellHome';
import { initialsOf, DAYS_AHEAD } from 'c/kvellRoundUp';

// Every name is invented.
function render(data, today = MONDAY, now = null) {
    return mount('c-kvell-home', KvellHome, { data, today, now });
}

const panel = (el, key) => el.shadowRoot.querySelector(`[data-panel="${key}"]`);
const absent = (teacherId, start, end, extra = {}) => ({ id: `a-${teacherId}-${start}`, teacherId, date: MONDAY, start, end, ...extra });
const squares = (el) => [...el.shadowRoot.querySelectorAll('.square')];
const marks = (el) => [...el.shadowRoot.querySelectorAll('.who')];
const tile = (el, key) => el.shadowRoot.querySelector(`[data-count="${key}"]`);
const days = (el) => [...el.shadowRoot.querySelectorAll('.day')];
const heard = (el, name) => {
    const handler = jest.fn();
    el.addEventListener(name, handler);
    return handler;
};
const css = (file) => require('fs').readFileSync(require('path').join(__dirname, '..', '..', file), 'utf8');

afterEach(() => {
    resetPage();
    jest.restoreAllMocks();
});

describe('Today, the short start place (D207)', () => {
    test('SHOW-630 SHOW-110 pictures and numbers in the drawing\'s order, no list of items and nothing chosen as it opens', () => {
        const el = render(smallCenter({ absences: [absent('t-ben', '09:00', '11:00')], requests: [{ id: 'q1', teacherId: 't-ben', status: 'new', startDate: TUESDAY }] }));
        const parts = [...el.shadowRoot.querySelector('.home').children].map((c) => c.dataset.panel ?? c.className.split(' ').find((k) => ['tiles', 'today-note', 'head'].includes(k)));
        expect(parts).toEqual(['tiles', 'rooms', 'ahead', 'plan']);
        // No rows of items, no item's actions, no pop-up as it opens.
        expect([el.shadowRoot.querySelectorAll('.kv-row, [data-group], [data-action="assign"]').length, panel(el, 'person')]).toEqual([0, null]);
        expect(el.shadowRoot.querySelector('[data-panel="coming-up"], [data-panel="glance"], [data-panel="chosen"]')).toBeNull();
        expect(css('kvellHome/kvellHome.css')).toMatch(/^@import 'c\/kvellStyles';/);
        // Framed (wider than 900px), the frame's heading card heads the page.
        const framed = mount('c-kvell-home', KvellHome, { data: smallCenter(), today: MONDAY, framed: true });
        expect([framed.shadowRoot.querySelector('.home').firstElementChild.className, framed.shadowRoot.querySelector('.home').className]).toEqual(['head', 'home kv-enter home_framed']);
        // Before its records, nothing is drawn.
        const empty = createElement('c-kvell-home', { is: KvellHome });
        document.body.appendChild(empty);
        expect(empty.shadowRoot.querySelector('.home')).toBeNull();
    });

    test('SHOW-631 one square per room by age group, striped when short from now on, its name and need said; choosing it opens Coverage at the room', async () => {
        const data = smallCenter({ absences: [absent('t-ben', '09:00', '11:00')] });
        const el = render(data);
        const rows = [...panel(el, 'rooms').querySelectorAll('.row')];
        expect(rows.map((r) => [r.getAttribute('aria-label'), r.querySelector('.group-name').textContent, r.querySelectorAll('.square').length])).toEqual([['Toddlers', 'Toddlers', 1], ['Pre-K', 'Pre-K', 1]]);
        expect(squares(el).map((s) => [s.className, s.getAttribute('aria-label'), s.title === s.getAttribute('aria-label')])).toEqual([
            ['square kv-focus kv-mark-under', 'Toddlers: 1 of 2 (1 under), 9:00 AM to 11:00 AM', true],
            ['square kv-focus kv-mark-ok', 'Pre-K: Fully staffed', true]
        ]);
        // A short room opens Coverage on today at its first gap still to come; a calm one at the room.
        const opened = heard(el, 'openday');
        squares(el)[0].click();
        squares(el)[1].click();
        expect(opened.mock.calls.map((c) => c[0].detail)).toEqual([
            { date: MONDAY, roomId: 'r-tod', start: '09:00', end: '11:00' },
            { date: MONDAY, roomId: 'r-pre' }
        ]);
        // Short only earlier today: calm, and said so; still to come: striped.
        expect(squares(render(data, MONDAY, '12:00')).map((s) => [s.className, s.getAttribute('aria-label')])[0]).toEqual(['square kv-focus kv-mark-ok', 'Toddlers: Fully staffed from now on']);
        const later = render(data, MONDAY, '10:30');
        expect(squares(later)[0].className).toBe('square kv-focus kv-mark-under');
        // The clock moves on, then is lost: short from now on, then short at any time today.
        later.now = '12:00';
        await flush();
        expect(squares(later)[0].className).toBe('square kv-focus kv-mark-ok');
        later.now = undefined;
        await flush();
        expect(squares(later)[0].className).toBe('square kv-focus kv-mark-under');
        // Every room of an age group on its one row, even when the center's order runs through the groups twice.
        const twice = smallCenter();
        twice.rooms = [...twice.rooms, { id: 'r-tod2', name: 'Toddlers 2', displayOrder: 3, active: true, childCount: 4, ageGroupIds: ['tod'] }];
        twice.usualBlocks = [...twice.usualBlocks, { id: 'b5', teacherId: 't-cara', kind: 'room', roomId: 'r-tod2', weekday: 1, start: '07:00', end: '18:00' }];
        expect([...panel(render(twice), 'rooms').querySelectorAll('.row')].map((r) => [r.getAttribute('aria-label'), [...r.querySelectorAll('.square')].map((s) => s.dataset.roomId)])).toEqual([
            ['Toddlers', ['r-tod', 'r-tod2']],
            ['Pre-K', ['r-pre']]
        ]);
        // A center whose age groups aren't there: its rooms on one row, named as the board names it.
        expect([...panel(render({ ...smallCenter(), ageGroups: undefined }), 'rooms').querySelectorAll('.row')].map((r) => r.getAttribute('aria-label'))).toEqual(['(missing age group)']);
        // A room whose need can't be worked out is dotted, and says why.
        const unknown = smallCenter();
        unknown.rooms = unknown.rooms.map((r) => (r.id === 'r-pre' ? { ...r, childCount: -1 } : r));
        expect(squares(render(unknown))[1].className).toBe('square kv-focus kv-mark-unknown');
        // The board's own marks: the shared under mark, outlined deep blue all round.
        expect(css('kvellHome/kvellHome.css')).toMatch(/\.square\.kv-mark-under \{\s*box-shadow: inset 0 0 0 2px var\(--kv-blue-deep\);/);
    });

    test('SHOW-632 who is out today: square marks with initials in name order, name and times on hover and to a screen reader, never the reason', () => {
        const el = render(smallCenter({ words: { absent: 'away' }, absences: [absent('t-dov', '13:00', '14:00', { reason: 'PRIVATE-REASON' }), absent('t-ben', '09:00', '11:00')] }));
        expect(marks(el).map((m) => [m.textContent, m.getAttribute('aria-label'), m.title, m.getAttribute('aria-haspopup')])).toEqual([
            ['BS', 'Ben Sample, away 9:00 AM to 11:00 AM', 'Ben Sample, away 9:00 AM to 11:00 AM', 'dialog'],
            ['DT', 'Dov Test, away 1:00 PM to 2:00 PM', 'Dov Test, away 1:00 PM to 2:00 PM', 'dialog']
        ]);
        expect(panel(el, 'out').querySelector('h2').textContent).toBe('away today');
        expect(el.shadowRoot.innerHTML).not.toContain('PRIVATE-REASON');
        // Nobody out: 0, no marks.
        const none = render(smallCenter());
        expect([marks(none).length, panel(none, 'out').querySelector('.num').textContent]).toEqual([0, '0']);
        expect([initialsOf('Ana Example'), initialsOf(' cher '), initialsOf('Mary Ann de Vries'), initialsOf(''), initialsOf('(no name)'), initialsOf(undefined)]).toEqual(['AE', 'CH', 'MV', '?', '?', '?']);
    });

    test('SHOW-633 while a person\'s pop-up is open the rest of Today is inert and the frame is told; a reload taking them off the out list closes it, the frame told their mark is gone', async () => {
        const el = render(smallCenter({ absences: [absent('t-ben', '09:00', '11:00')] }));
        const told = heard(el, 'popup');
        marks(el)[0].click();
        await flush();
        const parts = () => [...el.shadowRoot.querySelector('.home').children].filter((n) => !n.matches('.scrim, .popup')).map((n) => n.inert);
        expect(parts().length).toBeGreaterThan(2);
        expect([...new Set(parts())]).toEqual([true]);
        expect(told.mock.calls.map((c) => c[0].detail)).toEqual([{ open: true, lost: false }]);
        el.data = smallCenter({ absences: [] });
        await flush();
        await flush();
        expect([panel(el, 'person') === null, [...new Set(parts())]]).toEqual([true, [false]]);
        expect(told.mock.calls.map((c) => c[0].detail)).toEqual([{ open: true, lost: false }, { open: false, lost: true }]);
    });

    test('SHOW-633 SHOW-180 a mark opens that person\'s pop-up over Today: their times, their week a link away; Close, Escape or the scrim close it, focus back on the mark', async () => {
        const el = render(smallCenter({ absences: [absent('t-ben', '09:00', '11:00')] }));
        marks(el)[0].click();
        await flush();
        const pop = panel(el, 'person');
        expect([pop.getAttribute('role'), pop.getAttribute('aria-modal'), pop.querySelector('h2').textContent, pop.querySelector('.popup-sub').textContent]).toEqual(['dialog', 'true', 'Ben Sample', '9:00 AM to 11:00 AM']);
        expect(el.shadowRoot.activeElement).toBe(pop.querySelector('h2'));
        expect(el.shadowRoot.querySelector('.scrim')).not.toBeNull();
        // Out for part of the day: no stand-in.
        expect(pop.querySelector('c-kvell-stand-in-day')).toBeNull();
        const close = pop.querySelector('[data-action="close"]');
        expect([close.textContent, close.getAttribute('aria-label'), close.className]).toEqual(['Close', 'Close Ben Sample', 'kv-button kv-button_secondary kv-button_small kv-focus']);
        close.click();
        await flush();
        expect([panel(el, 'person'), el.shadowRoot.activeElement]).toEqual([null, marks(el)[0]]);
        // Escape closes it too (another key doesn't), as does the scrim.
        marks(el)[0].click();
        await flush();
        panel(el, 'person').dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }));
        await flush();
        expect(panel(el, 'person')).not.toBeNull();
        panel(el, 'person').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        await flush();
        expect(panel(el, 'person')).toBeNull();
        marks(el)[0].click();
        await flush();
        el.shadowRoot.querySelector('.scrim').click();
        await flush();
        expect(panel(el, 'person')).toBeNull();
        // Their week, a link away.
        marks(el)[0].click();
        await flush();
        const nav = heard(el, 'navigate');
        const week = panel(el, 'person').querySelector('[data-action="teacher"]');
        expect([week.textContent, week.className]).toEqual(['Open their week', 'kv-link kv-link_forward kv-focus']);
        week.click();
        await flush();
        expect([nav.mock.calls[0][0].detail, panel(el, 'person')]).toEqual([{ screen: 'teacher', teacherId: 't-ben' }, null]);
    });

    test('SHOW-176 R39 an absence with only one of its two times: the times it counts and how Kvell counts it, in the mark\'s name and the pop-up', async () => {
        // Ben works two shifts on Mondays here, 7:00 to 12:00 and 15:00 to 18:00.
        const data = smallCenter({ absences: [absent('t-ben', null, '10:00')] });
        data.usualBlocks = [
            ...data.usualBlocks.filter((b) => b.teacherId !== 't-ben'),
            { id: 'am', teacherId: 't-ben', kind: 'room', roomId: 'r-tod', weekday: 1, start: '07:00', end: '12:00' },
            { id: 'pm', teacherId: 't-ben', kind: 'room', roomId: 'r-tod', weekday: 1, start: '15:00', end: '18:00' }
        ];
        const el = render(data);
        const said = '7:00 AM to 12:00 PM. Their absence has only an end time, so Kvell counts their whole shift. Confirm or fix its times in Time off.';
        expect(marks(el)[0].getAttribute('aria-label')).toBe(`Ben Sample, absent ${said}`);
        marks(el)[0].click();
        await flush();
        expect(panel(el, 'person').querySelector('.popup-sub').textContent).toBe(said);
        // Out for more than one stretch, the words name the stretch it counts.
        data.absences = [absent('t-ben', null, '10:00'), absent('t-ben', '15:00', '16:00')];
        const two = render({ ...data });
        expect(marks(two)[0].getAttribute('aria-label')).toBe('Ben Sample, absent 7:00 AM to 12:00 PM and 3:00 PM to 4:00 PM. Their absence has only an end time, so Kvell counts their whole shift, 7:00 AM to 12:00 PM. Confirm or fix its times in Time off.');
        // Counted wholly outside the day's hours: no times backwards or cut away, only how Kvell counts it.
        const late = render(smallCenter({ absences: [absent('t-ben', '18:30', null)] }));
        expect(marks(late)[0].getAttribute('aria-label')).toBe('Ben Sample, absent Their absence has only a start time, 6:30 PM, and no shift of theirs is then or after, so Kvell counts from then to the end of the day. Confirm or fix its times in Time off.');
    });

    test('SHOW-634 SHOW-21 three counts, each the number beside its screen, with an arrow pointing right to it', () => {
        const data = smallCenter({
            absences: [absent('t-ben', '09:00', '11:00')],
            requests: [{ id: 'q1', teacherId: 't-ben', status: 'new', startDate: TUESDAY }, { id: 'q2', teacherId: 't-ana', status: 'accepted', startDate: TUESDAY }],
            messages: [{ id: 'm1', teacherId: 't-ben', date: MONDAY, status: 'draft', body: 'Hi' }, { id: 'm2', teacherId: 't-ana', date: MONDAY, status: 'failed', result: 'Bounced.' }]
        });
        const el = render(data);
        const said = (key) => {
            const t = tile(el, key);
            return [t.tagName, t.querySelector('.num').textContent, t.querySelector('.what').textContent, t.querySelector('.go').textContent, t.querySelector('.go').className, t.getAttribute('aria-label')];
        };
        expect([said('short'), said('leave'), said('tosend')]).toEqual([
            ['BUTTON', '1', 'room short', 'Coverage', 'go kv-link kv-link_forward', '1 room short today, open Coverage'],
            ['BUTTON', '1', 'time off', 'Time off', 'go kv-link kv-link_forward', '1 new request, open Time off'],
            ['BUTTON', '2', 'to send', 'To send', 'go kv-link kv-link_forward', '1 to send, 1 failed, open To send']
        ]);
        // The same numbers the list of screens shows beside each screen (SHOW-112).
        const { roundUp } = require('c/kvellRoundUp');
        const view = roundUp({ data, today: MONDAY });
        expect([view.roomsShort, view.requestsWaiting, view.drafts + view.failed]).toEqual([1, 1, 2]);
        const opened = heard(el, 'openday');
        const nav = heard(el, 'navigate');
        ['short', 'leave', 'tosend'].forEach((k) => tile(el, k).click());
        expect([opened.mock.calls.map((c) => c[0].detail), nav.mock.calls.map((c) => c[0].detail)]).toEqual([[{ date: MONDAY }], [{ screen: 'leave' }, { screen: 'tosend' }]]);
        // Nothing waiting: 0 each, in the center's words.
        const calm = render(smallCenter({ words: { rooms: 'classes', room: 'class' } }));
        expect(['short', 'leave', 'tosend'].map((k) => [tile(calm, k).querySelector('.num').textContent, tile(calm, k).querySelector('.what').textContent])).toEqual([['0', 'classes short'], ['0', 'time off'], ['0', 'to send']]);
        // The arrow is the shared forward link's: it points right (D211).
        expect(css('kvellStyles/kvellStyles.css')).toMatch(/\.kv-link_forward::after \{\s*content: '\\203A';/);
    });

    test('SHOW-635 ACT-15 a bar per school day ahead, Monday to Friday, as tall as that day is short; a closed day says so; each opens its day', () => {
        const el = render(smallCenter());
        // The small center's usual schedule is for Mondays only, so Tuesday to Friday each have both rooms short.
        expect(DAYS_AHEAD).toBe(5);
        expect(days(el).map((d) => [d.dataset.date, d.querySelector('.day-name').textContent, d.querySelector('.day-number').textContent, d.querySelector('.bar').className, d.querySelector('.bar').style.height, d.getAttribute('aria-label')])).toEqual([
            ['2026-12-08', 'Tue', '2', 'bar bar_short', '67%', 'Tue, Dec 8: 2 rooms short, open Coverage'],
            ['2026-12-09', 'Wed', '2', 'bar bar_short', '67%', 'Wed, Dec 9: 2 rooms short, open Coverage'],
            ['2026-12-10', 'Thu', '2', 'bar bar_short', '67%', 'Thu, Dec 10: 2 rooms short, open Coverage'],
            ['2026-12-11', 'Fri', '2', 'bar bar_short', '67%', 'Fri, Dec 11: 2 rooms short, open Coverage'],
            ['2026-12-14', 'Mon', '0', 'bar', '0%', 'Mon, Dec 14: 0 rooms short, open Coverage']
        ]);
        const opened = heard(el, 'openday');
        days(el)[1].click();
        expect(opened.mock.calls[0][0].detail).toEqual({ date: '2026-12-09' });
        // A closed day: no bar, "Closed"; a day not held yet: "…" (ACT-2).
        const data = smallCenter();
        data.center = { ...data.center, specialDays: [{ id: 's1', date: TUESDAY, label: 'Snow day', closed: true }] };
        const closed = render({ ...data, range: { from: MONDAY, to: '2026-12-10' } });
        expect(days(closed).map((d) => [d.querySelector('.day-number').textContent, d.getAttribute('aria-label')])).toEqual([
            ['Closed', 'Tue, Dec 8: Closed, open Coverage'],
            ['2', 'Wed, Dec 9: 2 rooms short, open Coverage'],
            ['2', 'Thu, Dec 10: 2 rooms short, open Coverage'],
            ['…', 'Fri, Dec 11: Loading…, open Coverage'],
            ['…', 'Mon, Dec 14: Loading…, open Coverage']
        ]);
        // From a Friday, the days ahead skip the weekend.
        expect(days(render(smallCenter(), '2026-12-11')).map((d) => d.querySelector('.day-name').textContent)).toEqual(['Mon', 'Tue', 'Wed', 'Thu', 'Fri']);
    });

    test('SHOW-636 SHOW-92 Record absence is Today\'s one solid button, opening Time off\'s Record absence dated today; Today\'s plan is a quiet row beside it', () => {
        const data = smallCenter({ absenceReasons: ['Vacation', ' sick  '] });
        const el = render(data);
        const row = panel(el, 'plan');
        const record = row.querySelector('[data-action="record-absence"]');
        expect([record.textContent, record.className]).toEqual(['Record absence', 'kv-button kv-focus']);
        // The one solid button on Today: every other button is outlined, a link, a tile, a square or a mark.
        const solid = [...el.shadowRoot.querySelectorAll('button')].filter((b) => /\bkv-button\b/.test(b.className) && !/kv-button_secondary/.test(b.className));
        expect(solid).toEqual([record]);
        expect([row.querySelector('.plan-name').textContent, [...row.querySelectorAll('.plan-buttons > *')].map((b) => b.textContent)]).toEqual(["Today's plan", ['Print', 'Email', 'Text']]);
        const nav = heard(el, 'navigate');
        record.click();
        const { sickReason } = require('c/kvellRoundUp');
        expect(nav.mock.calls[0][0].detail).toEqual({ screen: 'leave', recordAbsence: { date: MONDAY, reason: sickReason(data) } });
        // In the center's words.
        expect(render(smallCenter({ words: { absence: 'time away' } })).shadowRoot.querySelector('[data-action="record-absence"]').textContent).toBe('Record time away');
    });

    test('SHOW-637 SHOW-71 on a phone the same start place, stacked: two tiles across, names over their squares, everything a thumb\'s size', () => {
        const el = mount('c-kvell-home', KvellHome, { data: smallCenter({ absences: [absent('t-ben', '09:00', '11:00')] }), today: MONDAY, phone: true });
        expect([el.shadowRoot.querySelector('.home').className, squares(el).length, marks(el).length, el.shadowRoot.querySelector('[data-action="record-absence"]') !== null]).toEqual(['home kv-enter home_phone', 2, 1, true]);
        const sheet = css('kvellHome/kvellHome.css');
        expect(sheet).toMatch(/@media \(max-width: 900px\) \{\s*\.tiles \{\s*grid-template-columns: repeat\(2, minmax\(0, 1fr\)\);/);
        expect(sheet).toMatch(/@media \(max-width: 599\.98px\) \{[\s\S]*\.row \{\s*grid-template-columns: minmax\(0, 1fr\);[\s\S]*\.who,\s*\.square \{\s*width: var\(--kv-target-touch\);\s*height: var\(--kv-target-touch\);/);
        expect(sheet).not.toMatch(/max-width: 1180px/);
        // The plan's hidden legend is held inside its group, so a phone never scrolls sideways (SHOW-71).
        expect(sheet).toMatch(/\.plan-which \{\s*position: relative;/);
    });

    test('SHOW-70 after a phone\'s room sheet closes, focus goes back to that room\'s square; false once it isn\'t drawn', () => {
        const el = render(smallCenter({ absences: [absent('t-ben', '09:00', '11:00')] }));
        expect(el.focusAssign('r-tod')).toBe(true);
        expect(el.shadowRoot.activeElement).toBe(squares(el)[0]);
        expect(el.focusAssign('r-gone')).toBe(false);
    });

    test('SHOW-16 SHOW-6 a closed day or a day loading gives one line in place of the rooms, the counts staying', () => {
        const closed = render(smallCenter({ requests: [{ id: 'q1', teacherId: 't-ana', status: 'new', startDate: '2026-12-14' }] }), '2026-12-12');
        expect([closed.shadowRoot.querySelector('.kv-notice p').textContent, panel(closed, 'rooms'), tile(closed, 'leave').querySelector('.num').textContent]).toEqual(['Not open today.', null, '1']);
        const notLoaded = render({ ...smallCenter(), range: { from: TUESDAY, to: TUESDAY } });
        expect([notLoaded.shadowRoot.querySelector('.kv-notice p').textContent, notLoaded.shadowRoot.querySelector('[data-action="next-open-day"]'), panel(notLoaded, 'rooms')]).toEqual(['Loading…', null, null]);
        // An open day with no rooms says so.
        const bare = render({ ...smallCenter(), rooms: [] });
        expect(panel(bare, 'rooms').querySelector('p').textContent).toBe('No rooms open today');
    });

    test('SHOW-2 Today reads in the center\'s words', () => {
        const words = { absent: 'away', rooms: 'classes', room: 'class', under: 'short', teachers: 'educators', teacher: 'educator' };
        const el = render(smallCenter({ words, absences: [absent('t-ben', '09:00', '11:00')] }));
        expect(squares(el)[0].getAttribute('aria-label')).toBe('Toddlers: 1 of 2 (1 short), 9:00 AM to 11:00 AM');
        expect([tile(el, 'short').querySelector('.what').textContent, panel(el, 'out').querySelector('h2').textContent, panel(el, 'rooms').getAttribute('aria-label')]).toEqual(['class short', 'away today', 'Classes']);
        const plan = panel(el, 'plan');
        expect([plan.querySelector('[id^="plan-hint"]').textContent, plan.querySelector('input[value="all"]').nextElementSibling.textContent]).toEqual(['One page per class.', 'All classes']);
        expect(el.shadowRoot.textContent).not.toMatch(/\b(Room|rooms?|under|teachers?)\b/);
    });
});

describe('Today\'s plan: print, email or text', () => {
    test('SETUP-94 SETUP-95 today\'s plan: Print, Email and Text side by side, one hint for the plan chosen; Email and Text links carry it encoded', async () => {
        const el = render(smallCenter({ absences: [absent('t-ben', '09:00', '11:00', { reason: 'PRIVATE' })],
            covers: [{ id: 'c1', teacherId: 't-cara', roomId: 'r-pre', date: MONDAY, start: '06:00', end: '10:00' }] }));
        const plan = panel(el, 'plan');
        const actions = [...plan.querySelectorAll('.plan-buttons > *')];
        expect(actions.map((a) => [a.tagName, a.dataset.action, a.textContent, a.className, a.getAttribute('aria-describedby').startsWith('plan-hint')])).toEqual([
            ['BUTTON', 'print', 'Print', 'kv-button kv-button_secondary kv-button_small kv-focus', true],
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

    test('SETUP-94 SHOW-28 on a day not loaded the choices, Print, Email and Text are there but can\'t be used, never faded; a closed day offers none of them', () => {
        const notLoaded = render({ ...smallCenter(), range: { from: TUESDAY, to: TUESDAY } });
        const actions = [...panel(notLoaded, 'plan').querySelectorAll('.plan-buttons > *')];
        expect(actions.map((a) => [a.tagName, a.dataset.action, a.disabled, a.className])).toEqual([
            ['BUTTON', 'print', true, 'kv-button kv-button_secondary kv-button_small kv-focus'],
            ['BUTTON', 'email', true, 'kv-button kv-button_secondary kv-button_small kv-focus'],
            ['BUTTON', 'text', true, 'kv-button kv-button_secondary kv-button_small kv-focus']
        ]);
        expect(panel(notLoaded, 'plan').querySelector('a')).toBeNull();
        const shared = css('kvellStyles/kvellStyles.css');
        const disabled = shared.match(/\.kv-button\[disabled\],\s*\.kv-button\[aria-disabled='true'\] \{([^}]*)\}/)[1];
        expect([/opacity/.test(disabled), /background: var\(--kv-white\);/.test(disabled), /color: var\(--kv-muted\);/.test(disabled)]).toEqual([false, true, true]);
        const closed = render(smallCenter(), '2026-12-12');
        expect([...panel(closed, 'plan').querySelectorAll('[data-action]')].map((a) => a.dataset.action)).toEqual(['record-absence']);
    });

    test('SETUP-9 SETUP-76 Print draws the plan chosen (All rooms first), hidden on screen, then opens the browser\'s print; Today\'s own parts are hidden on paper', async () => {
        const print = jest.fn();
        window.print = print;
        const el = render(smallCenter({ absences: [absent('t-ben', '09:00', '11:00', { reason: 'PRIVATE-REASON' })] }));
        expect(el.shadowRoot.querySelector('c-kvell-print-plan')).toBeNull();
        const plan = panel(el, 'plan');
        const fieldset = plan.querySelector('fieldset');
        expect([fieldset.querySelector('legend').textContent, fieldset.querySelector('legend').className]).toEqual(['Which plan', 'sr']);
        const button = () => plan.querySelector('[data-action="print"]');
        button().click();
        await flush();
        const drawn = el.shadowRoot.querySelector('c-kvell-print-plan');
        expect([drawn.className, drawn.today, drawn.which, drawn.shadowRoot.querySelectorAll('section.room').length]).toEqual(['print-plan', MONDAY, 'all', 2]);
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
        expect(sheet).toMatch(/@media print \{[\s\S]*\.home > :not\(\.print-plan\) \{\s*display: none;/);
        expect(css('kvellApp/kvellApp.css')).toMatch(/@media print \{[\s\S]*\.side,\s*\.toolbar \{\s*display: none;/);
    });

    test('SHOW-111 a closed day says so in one sentence with why, links to the next open day in Coverage, and offers nothing to print, email or text (D104)', () => {
        const saturday = render(smallCenter(), '2026-12-12');
        const opened = heard(saturday, 'openday');
        const link = saturday.shadowRoot.querySelector('[data-action="next-open-day"]');
        expect([link.textContent, link.className]).toEqual(['Next open day', 'kv-link kv-link_forward kv-focus']);
        link.click();
        expect(opened.mock.calls[0][0].detail).toEqual({ date: '2026-12-14' });
        expect(panel(saturday, 'plan').querySelector('[data-note="nothing-to-print"]').textContent).toBe('No plan today.');
        const holiday = smallCenter();
        holiday.center = { ...holiday.center, specialDays: [{ id: 's1', date: MONDAY, label: ' Snow day ', closed: true, roomIds: [] }, { id: 's3', date: MONDAY, label: 'Toddler trip', closed: true, roomIds: ['r-tod'] }] };
        expect(render(holiday).shadowRoot.querySelector('.kv-notice p').textContent).toBe('Not open today. Snow day.');
    });
});
