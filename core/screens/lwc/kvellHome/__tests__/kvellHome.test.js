import { createElement } from 'lwc';
import KvellHome from 'c/kvellHome';
import { smallCenter, leadCenter, MONDAY, TUESDAY } from 'kvell-test/testCenters';
import { flush, flushTask, resetPage, mount } from 'kvell-test/testSupport';
import { LINK_LIMIT, PASTE_LINE, openApp, mailtoLink, smsLink } from 'c/kvellHome';

function render(data, today = MONDAY) {
    return mount('c-kvell-home', KvellHome, { data, today });
}

const group = (el, key) => el.shadowRoot.querySelector(`[data-group="${key}"]`);
const panel = (el, key) => el.shadowRoot.querySelector(`[data-panel="${key}"]`);
const tag = (row) => row.querySelector('.kv-tag')?.textContent ?? '';
const rowsOf = (el, key) => [...group(el, key).querySelectorAll('.kv-row')];
const absent = (teacherId, start, end, extra = {}) => ({ id: `a-${teacherId}-${start}`, teacherId, date: MONDAY, start, end, ...extra });
// Messages as To send reads them; every name is invented. Each teacher has an address and the center sends email.
const draft = (id, teacherId, extra = {}) => ({
    id, teacherId, date: MONDAY, status: 'draft', kind: 'new', channel: 'email', subject: 'A change', body: `Hi ${teacherId}, your day on Monday changed: please come in at 9:00 AM.`,
    kvellText: `Hi ${teacherId}`, before: '[]', edited: false, changedSinceEdit: false, sentAt: null, sentBy: null, result: '', ...extra
});
function withMessages(messages) {
    const data = smallCenter();
    return { ...data, center: { ...data.center, channels: ['email', 'copy'], defaultChannel: 'email' }, teachers: data.teachers.map((t) => ({ ...t, email: `${t.id}@example.invalid` })), messages };
}
const card = (el) => el.shadowRoot.querySelector('[data-panel="message"]');
const inCard = (el, sel) => card(el)?.shadowRoot.querySelector(sel) ?? null;
const opened = (el) => {
    const handler = jest.fn();
    el.addEventListener('openday', handler);
    return handler;
};

afterEach(() => {
    resetPage(); // the page, and the message texts and saves kept for the tab
    jest.restoreAllMocks();
});

describe('home', () => {

    test('SHOW-17 the middle lists what needs attention: each stretch a room is under, no lead as one item', () => {
        const data = leadCenter({ absences: [absent('t-ben', '09:00', '11:00'), absent('t-dov', '13:00', '14:00')],
            covers: [{ id: 'c1', teacherId: 't-cara', roomId: 'r-pre', date: MONDAY, start: '13:00', end: '14:00' }] });
        const el = render(data);
        // The count first, as the grid shows it; no tag repeating what the line says (U15, U24).
        expect(rowsOf(el, 'coverage').map((r) => [r.querySelector('b').textContent, r.querySelector('.kv-row-what span').textContent, tag(r)])).toEqual([
            ['Toddlers', '1 of 2 (1 under), 9:00 AM to 11:00 AM', ''],
            ['No lead at times', '1 room: Pre-K', '']
        ]);
        expect(rowsOf(el, 'coverage')[0].querySelector('.kv-tag')).toBeNull();
        expect(rowsOf(el, 'coverage')[0].querySelector('.mark').className).toBe('mark kv-mark-under');
        // The count beside the title, in rooms (D83): "Coverage today · 2 rooms", read as "Coverage today, 2 rooms to look at"
        // (the heading's name, so no stray space comes before the comma).
        const title = group(el, 'coverage').querySelector('h2');
        expect([title.textContent, title.querySelector('[aria-hidden]').textContent, title.getAttribute('aria-label')]).toEqual(['Coverage today · 2 rooms', '· 2 rooms', 'Coverage today, 2 rooms to look at']);
        const css = (file) => require('fs').readFileSync(require('path').join(__dirname, '..', '..', file), 'utf8');
        expect(css('kvellHome/kvellHome.css')).toMatch(/^@import 'c\/kvellStyles';/);
    });

    test('SHOW-17 time-off requests still to process are listed by who and days, never the message or a reason (D25, D99); each opens on the Time off screen (D84)', async () => {
        const data = smallCenter({
            requests: [
                { id: 'q1', teacherId: 't-ben', status: 'new', kind: 'sick', startDate: TUESDAY, text: 'PRIVATE-MESSAGE' },
                { id: 'q2', from: ' pat@example.org ', status: '', kind: 'odd', startDate: '2026-12-09', endDate: '2026-12-11' },
                { id: 'q3', status: 'accepted', teacherId: 't-ana', startDate: TUESDAY },
                { id: 'q4', status: 'setAside', teacherId: 't-ana', startDate: TUESDAY },
                { id: 'q5', status: 'mystery', endDate: '2026-12-20' },
                { id: 'q6', kind: 'vacation' },
                { id: 'q7', startDate: 'soon', endDate: 'soon' }
            ]
        });
        const el = render(data);
        expect(rowsOf(el, 'requests').map((r) => [r.querySelector('b').textContent, r.querySelector('.kv-row-what span').textContent])).toEqual([
            ['No teacher matched', 'First day not given, until Sun, Dec 20'],
            ['No teacher matched', 'No dates yet'],
            ['Ben Sample', 'Tue, Dec 8'],
            ['pat@example.org (no teacher matched)', 'Wed, Dec 9 to Fri, Dec 11'],
            ['No teacher matched', 'soon']
        ]);
        expect([group(el, 'requests').querySelector('[aria-hidden]').textContent, group(el, 'requests').querySelector('h2').getAttribute('aria-label')]).toEqual(['· 5', 'Time off requests, 5 to look at']);
        expect(el.shadowRoot.innerHTML).not.toContain('PRIVATE-MESSAGE');
        rowsOf(el, 'requests')[2].click();
        await flush();
        const open = panel(el, 'chosen').querySelector('[data-action="request"]');
        expect([open.textContent, open.className]).toEqual(['Open in Time off', 'kv-button kv-focus full-width']);
        const went = jest.fn();
        el.addEventListener('navigate', went);
        open.click();
        expect(went.mock.calls[0][0].detail).toEqual({ screen: 'leave', requestId: 'q1' });
    });

    test('SHOW-17 SHOW-157 with only accepted or set-aside requests, there is no requests group at all', () => {
        const el = render(smallCenter({ absences: [absent('t-ben', '09:00', '10:00')], requests: [{ id: 'q3', status: 'accepted' }, { id: 'q4', status: 'setAside' }] }));
        // A group with nothing in it isn't drawn (D155); the others still are.
        expect([group(el, 'requests'), Boolean(group(el, 'coverage'))]).toEqual([null, true]);
    });

    test('SHOW-17 D83 a room short twice in the day is one row, its stretches on its line, and counts once (U7)', () => {
        const el = render(smallCenter({ absences: [absent('t-ben', '09:00', '10:00'), absent('t-ben', '15:00', '16:00')] }));
        expect(rowsOf(el, 'coverage').map((r) => [r.querySelector('b').textContent, r.querySelector('.kv-row-what span').textContent])).toEqual([
            ['Toddlers', '1 of 2 (1 under), 9:00 AM to 10:00 AM and 3:00 PM to 4:00 PM']
        ]);
        const three = render(smallCenter({ absences: [absent('t-ben', '08:00', '08:30'), absent('t-ben', '09:00', '10:00'), absent('t-ben', '15:00', '16:00')] }));
        expect(rowsOf(three, 'coverage')[0].querySelector('.kv-row-what span').textContent).toBe('1 of 2 (1 under), 8:00 AM to 8:30 AM, 9:00 AM to 10:00 AM and 3:00 PM to 4:00 PM');
        const title = group(el, 'coverage').querySelector('h2');
        expect([title.querySelector('[aria-hidden]').textContent, title.getAttribute('aria-label')]).toEqual(['· 1 room', 'Coverage today, 1 room to look at']);
    });

    test('SHOW-21 SHOW-158 U7 Today has no count of its own: rooms short are counted beside Coverage, setup needs beside the screen that fixes them, requests beside Time off', () => {
        const { roundUp } = require('c/kvellRoundUp');
        const data = smallCenter({ absences: [absent('t-ben', '09:00', '10:00'), absent('t-ben', '15:00', '16:00')],
            ageGroups: [...smallCenter().ageGroups, { id: 'bad', name: 'Mixed', childrenPerTeacher: 0 }],
            requests: [{ id: 'q1', teacherId: 't-ana', status: 'new', kind: 'sick', startDate: TUESDAY }, { id: 'q2', teacherId: 't-ben', status: 'new', kind: 'sick', startDate: TUESDAY }] });
        const view = roundUp({ data, today: MONDAY });
        expect([view.needs, view.roomsShort, view.roomsCount, view.teachersCount, view.calendarCount, view.requestsWaiting]).toEqual([undefined, 1, 1, 0, 0, 2]);
    });

    test('SHOW-17 D83 a room under at one time and with no lead at another shows both, counted as one room', () => {
        const data = leadCenter({ absences: [absent('t-ben', '09:00', '10:00'), absent('t-ana', '13:00', '13:30')] });
        const el = render(data);
        expect(rowsOf(el, 'coverage').map((r) => [r.querySelector('b').textContent, r.querySelector('.kv-row-what span').textContent])).toEqual([
            ['Toddlers', '1 of 2 (1 under), 9:00 AM to 10:00 AM'],
            ['No lead at times', '1 room: Toddlers']
        ]);
        expect(group(el, 'coverage').querySelector('[aria-hidden]').textContent).toBe('· 1 room');
    });

    test('SHOW-17 SHOW-110 nothing is chosen until the admin chooses; the chosen item is shaded with a full outline, its actions on the right above the plan for today; again or Escape puts it back (D72, D73, D102)', async () => {
        const el = render(leadCenter({ absences: [absent('t-ben', '09:00', '11:00'), absent('t-ana', '10:00', '10:30')],
            requests: [{ id: 'q1', teacherId: 't-ana', status: 'new', kind: 'sick', startDate: TUESDAY }] }));
        const rows = rowsOf(el, 'coverage');
        const right = () => [...el.shadowRoot.querySelector(".right").children].filter((c) => c.tagName !== "SLOT").map((c) => c.dataset.group ?? c.dataset.panel ?? c.dataset.note);
        // D102: Today opens with no item shaded and no chosen item's card: only Today's plan (its status line empty).
        expect([rows[0].className, rows[0].getAttribute('aria-pressed'), panel(el, 'chosen'), el.shadowRoot.querySelectorAll('.kv-selected').length]).toEqual(['kv-row kv-focus', 'false', null, 0]);
        expect(right()).toEqual(['message-status', 'glance', 'plan', 'coming-up']);
        rows[0].click();
        await flush();
        expect([rows[0].className, rows[0].getAttribute('aria-pressed')]).toEqual(['kv-row kv-focus kv-selected', 'true']);
        // SHOW-144: the picked item takes the glance's place, above Today's actions.
        expect(right()).toEqual(['message-status', 'chosen', 'plan', 'coming-up']);
        // Each count once, then its times; Assign cover opens the room's first stretch under (U7).
        expect(panel(el, 'chosen').querySelector('.detail').textContent).toBe('1 of 2 (1 under), 9:00 AM to 10:00 AM; 0 of 2 (2 under), no lead, 10:00 AM to 10:30 AM; 1 of 2 (1 under), 10:30 AM to 11:00 AM');
        expect(panel(el, 'chosen').querySelector('.kv-tag')).toBeNull();
        const handler = opened(el);
        panel(el, 'chosen').querySelector('[data-action="assign"]').click();
        expect(handler.mock.calls[0][0].detail).toEqual({ date: MONDAY, roomId: 'r-tod', start: '09:00', end: '10:00' });
        panel(el, 'chosen').querySelector('[data-action="grid"]').click();
        expect(handler.mock.calls[1][0].detail).toEqual({ date: MONDAY, roomId: 'r-tod' });
        rowsOf(el, 'requests')[0].click();
        await flush();
        expect([rowsOf(el, 'coverage')[0].className, rowsOf(el, 'requests')[0].className]).toEqual(['kv-row kv-focus', 'kv-row kv-focus kv-selected']);
        expect(panel(el, 'chosen').querySelector('.detail').textContent).toBe('Tue, Dec 8');
        // Choosing it again puts it back.
        rowsOf(el, 'requests')[0].click();
        await flush();
        expect([rowsOf(el, 'requests')[0].className, panel(el, 'chosen')]).toEqual(['kv-row kv-focus', null]);
        // Escape puts the chosen item back and returns focus to its row; another key, or Escape with nothing chosen, does nothing.
        rowsOf(el, 'coverage')[0].click();
        await flush();
        const home = el.shadowRoot.querySelector('.home');
        home.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
        await flush();
        expect(panel(el, 'chosen')).not.toBeNull();
        home.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        await flush();
        await flush();
        expect([panel(el, 'chosen'), el.shadowRoot.activeElement]).toEqual([null, rowsOf(el, 'coverage')[0]]);
        home.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        await flush();
        expect(panel(el, 'chosen')).toBeNull();
        const shared = require('fs').readFileSync(require('path').join(__dirname, '..', '..', 'kvellStyles', 'kvellStyles.css'), 'utf8');
        expect(shared).toMatch(/\.kv-selected \{\s*background-color: var\(--kv-blue-50\);\s*box-shadow: inset 0 0 0 2px var\(--kv-blue\);/);
    });

    // D155, SHOW-158: setup needs are worked out with Today's round-up, but shown once, on the screen that fixes them; never on Today.
    const setupOf = (data) => require('c/kvellRoundUp').roundUp({ data, today: MONDAY }).setup;
    const fixes = (row) => row.actions.map((a) => [a.label, a.screen, a.roomId, a.ageGroupId]);

    test('SHOW-17 SHOW-158 setup needs: an unknown need, a room with no lead on its usual schedule, an unusable ratio; each fixed on its screen, none listed on Today', () => {
        const data = leadCenter();
        data.rooms = data.rooms.map((r) => (r.id === 'r-pre' ? { ...r, childCount: -1 } : r));
        data.usualBlocks = data.usualBlocks.filter((b) => b.teacherId !== 't-ana');
        data.ageGroups = [...data.ageGroups, { id: 'bad', name: 'Mixed', childrenPerTeacher: 0 }];
        const setup = setupOf(data);
        expect(setup.map((r) => [r.title, r.detail])).toEqual([
            ['Pre-K', "The child count needs fixing"],
            ['Toddlers', 'No lead on its usual schedule today'],
            ['Mixed', "Children per teacher must be 1 or more"]
        ]);
        expect(setup.map(fixes)).toEqual([
            [['Open in Rooms', 'rooms', 'r-pre', undefined], ['Open in Coverage', undefined, 'r-pre', undefined]],
            [['Change a usual schedule in Teachers', 'teachers', undefined, undefined], ['Open in Coverage', undefined, 'r-tod', undefined]],
            [['Open in Rooms', 'rooms', undefined, 'bad']]
        ]);
        const el = render(data);
        expect(group(el, 'setup')).toBeNull();
        expect(el.shadowRoot.textContent).not.toMatch(/needs fixing|Children per teacher/);
    });

    test('SHOW-17 SHOW-158 a room with no age group, or one not on the list, says so, in the center\'s words, fixed in Rooms; a renamed usual schedule reads with its article', () => {
        const data = leadCenter({ words: { ageGroup: 'age band', usualSchedule: 'usual week' } });
        data.rooms = data.rooms.map((r) => (r.id === 'r-pre' ? { ...r, ageGroupIds: undefined } : r.id === 'r-tod' ? { ...r, ageGroupIds: ['gone'] } : r));
        data.usualBlocks = data.usualBlocks.filter((b) => b.teacherId !== 't-ana');
        const rows = setupOf(data).filter((r) => /age band/.test(r.detail));
        expect(rows.map((r) => [r.title, r.detail, r.actions[0].roomId])).toEqual([
            ['Toddlers', "Its age band isn't on the list; choose another", 'r-tod'],
            ['Pre-K', 'It has no age band; choose its age band', 'r-pre']
        ]);
        // An age group that exists but whose ratio can't be used still says the ratio needs fixing.
        const bad = leadCenter({ words: { usualSchedule: 'agreed week' } });
        bad.ageGroups = bad.ageGroups.map((g) => (g.id === 'pre' ? { ...g, childrenPerTeacher: 0 } : g));
        bad.usualBlocks = bad.usualBlocks.filter((b) => b.teacherId !== 't-ana');
        const badSetup = setupOf(bad);
        expect(badSetup.map((r) => r.detail)).toContain('The ratio needs fixing');
        expect(badSetup.find((r) => /^No lead/.test(r.detail)).actions[0].label).toBe('Change an agreed week in Teachers');
    });

    test('SHOW-2 SHOW-17 a renamed age group is never given an "a" or "an" guessed from its spelling', () => {
        const data = smallCenter({ words: { ageGroup: 'hour group' } });
        data.rooms = data.rooms.map((r) => (r.id === 'r-pre' ? { ...r, ageGroupIds: [] } : r));
        const details = setupOf(data).map((r) => r.detail).join(' ');
        expect(details).toMatch(/It has no hour group; choose its hour group/);
        expect(details).not.toMatch(/a hour group/);
    });

    test('SHOW-17 a cover during its teacher\'s absence is listed under coverage today: it fills nothing (R3)', async () => {
        const data = smallCenter({
            absences: [absent('t-cara', '09:00', '11:00', { reason: 'PRIVATE-REASON' })],
            covers: [{ id: 'c1', teacherId: 't-cara', roomId: 'r-pre', date: MONDAY, start: '09:00', end: '10:00' }]
        });
        const el = render(data);
        const row = rowsOf(el, 'coverage').find((r) => r.querySelector('b').textContent === 'Cara Float');
        expect([row.querySelector('.kv-row-what span').textContent, tag(row), row.querySelector('.mark').className])
            .toEqual(['Covering Pre-K, 9:00 AM to 10:00 AM, but absent', '', 'mark kv-mark-cover']);
        row.click();
        await flush();
        expect([...panel(el, 'chosen').querySelectorAll('button:not([data-action="back"])')].map((b) => b.textContent)).toEqual(['Open in Coverage']);
        expect(el.shadowRoot.innerHTML).not.toContain('PRIVATE-REASON');
        // The plan by email keeps to the paper's facts, not Today's words about it.
        expect(decodeURIComponent(panel(el, 'plan').querySelector('[data-action="email"]').getAttribute('href'))).not.toMatch(/fills nothing/);
        const renamed = render({ ...data, words: { covering: 'filling in', absent: 'out' } });
        expect(renamed.shadowRoot.textContent).toContain('Filling in Pre-K, 9:00 AM to 10:00 AM, but out');
    });

    test('SHOW-25 the chosen item\'s actions stay in sight: a narrower column beside the list, then right under the chosen row', async () => {
        const css = require('fs').readFileSync(require('path').join(__dirname, '..', 'kvellHome.css'), 'utf8');
        expect(css).toMatch(/@media \(max-width: 1179\.98px\) \{\s*\.home \{\s*grid-template-columns: minmax\(0, 1fr\) var\(--kv-side-width\);/);
        expect(css).toMatch(/\.inline-actions \{\s*display: none;/);
        expect(css).toMatch(/@media \(max-width: 900px\) \{\s*\.home \{\s*grid-template-columns: minmax\(0, 1fr\);[\s\S]*?\.inline-actions \{\s*display: grid;[\s\S]*?\[data-panel='chosen'\] \{\s*display: none;/);
        const el = render(smallCenter({ absences: [absent('t-ben', '09:00', '11:00')], requests: [{ id: 'q1', teacherId: 't-ana', startDate: TUESDAY, kind: 'sick', status: 'new' }] }));
        const inline = () => [...el.shadowRoot.querySelectorAll('[data-panel="chosen-inline"]')];
        expect(inline()).toEqual([]);
        rowsOf(el, 'coverage')[0].click();
        await flush();
        // Only the chosen row has its actions under it, the same as the column beside the list.
        expect(inline().map((d) => [d.previousElementSibling.dataset.id, d.getAttribute('aria-label'), [...d.querySelectorAll('button')].map((b) => b.textContent)]))
            .toEqual([[rowsOf(el, 'coverage')[0].dataset.id, 'Toddlers', ['Assign cover', 'Open in Coverage']]]);
        const days = opened(el);
        inline()[0].querySelector('[data-action="assign"]').click();
        expect(days.mock.calls[0][0].detail).toEqual({ date: MONDAY, roomId: 'r-tod', start: '09:00', end: '11:00' });
        rowsOf(el, 'requests')[0].click();
        await flush();
        expect(inline().map((d) => d.previousElementSibling.dataset.id)).toEqual(['request-q1']);
    });

    test('SHOW-157 with nothing to attend to, no group is drawn and Today says so once', () => {
        const el = render(smallCenter());
        const note = () => el.shadowRoot.querySelector('[data-note="all-clear"]');
        expect([el.shadowRoot.querySelectorAll('.middle [data-group]').length, note().textContent, el.shadowRoot.textContent.match(/Nothing needs you/g).length]).toEqual([0, 'Nothing needs you right now.', 1]);
        expect(panel(el, 'chosen')).toBeNull();
        // Something that needs the admin: no such line.
        expect(render(smallCenter({ absences: [absent('t-ben', '09:00', '10:00')] })).shadowRoot.querySelector('[data-note="all-clear"]')).toBeNull();
        // Not while today loads, nor on a phone with something listed.
        expect(render({ ...smallCenter(), range: { from: '2026-12-20', to: '2026-12-31' } }).shadowRoot.querySelector('[data-note="all-clear"]')).toBeNull();
        const phone = mount('c-kvell-home', KvellHome, { data: smallCenter(), today: MONDAY, phone: true });
        expect(phone.shadowRoot.querySelector('[data-note="all-clear"]').textContent).toBe('Nothing needs you right now.');
        // Held back while any setup need exists, though it shows only on its own screen: an age group whose ratio
        // can't be used makes its room "not known", with nothing added to Today (SHOW-158).
        const unknown = render(smallCenter({ ageGroups: smallCenter().ageGroups.map((g) => (g.id === 'pre' ? { ...g, childrenPerTeacher: 0 } : g)) }));
        expect([unknown.shadowRoot.querySelector('[data-note="all-clear"]'), unknown.shadowRoot.querySelectorAll('.middle [data-group]').length]).toEqual([null, 0]);
        // A closed day: its note is enough.
        expect(render(smallCenter(), '2026-12-12').shadowRoot.querySelector('[data-note="all-clear"]')).toBeNull();
    });

    test('SHOW-176 R39 someone out by an absence with only one of its two times: the shift it counts, said on the row, to confirm or fix in Time off', async () => {
        // Every name is invented. Ben works two shifts on Mondays here, 7:00 to 12:00 and 15:00 to 18:00.
        const data = smallCenter({ absences: [absent('t-ben', null, '10:00')] });
        data.usualBlocks = [
            ...data.usualBlocks.filter((b) => b.teacherId !== 't-ben'),
            { id: 'am', teacherId: 't-ben', kind: 'room', roomId: 'r-tod', weekday: 1, start: '07:00', end: '12:00' },
            { id: 'pm', teacherId: 't-ben', kind: 'room', roomId: 'r-tod', weekday: 1, start: '15:00', end: '18:00' }
        ];
        const el = render(data);
        expect(rowsOf(el, 'out').map((r) => [r.querySelector('b').textContent, r.querySelector('.kv-row-what span').textContent])).toEqual([
            ['Ben Sample', '7:00 AM to 12:00 PM. Their absence has only an end time, so Kvell counts their whole shift. Confirm or fix its times in Time off.']
        ]);
    });

    test('SHOW-176 R39 out for more than one stretch, the words name the stretch the one-time absence counts', async () => {
        const data = smallCenter({ absences: [absent('t-ben', null, '10:00'), absent('t-ben', '15:00', '16:00')] });
        data.usualBlocks = [
            ...data.usualBlocks.filter((b) => b.teacherId !== 't-ben'),
            { id: 'am', teacherId: 't-ben', kind: 'room', roomId: 'r-tod', weekday: 1, start: '07:00', end: '12:00' },
            { id: 'pm', teacherId: 't-ben', kind: 'room', roomId: 'r-tod', weekday: 1, start: '15:00', end: '18:00' }
        ];
        expect(rowsOf(render(data), 'out').map((r) => r.querySelector('.kv-row-what span').textContent)).toEqual([
            '7:00 AM to 12:00 PM and 3:00 PM to 4:00 PM. Their absence has only an end time, so Kvell counts their whole shift, 7:00 AM to 12:00 PM. Confirm or fix its times in Time off.'
        ]);
    });

    test('SHOW-176 R39 one counted wholly outside the day\'s hours shows no times backwards or cut away, only how Kvell counts it', async () => {
        // Open 7:00 to 18:00. From 18:30 with no shift after, or until 6:30 with none before.
        const row = (a) => rowsOf(render(smallCenter({ absences: [a] })), 'out').map((r) => r.querySelector('.kv-row-what span').textContent);
        expect(row(absent('t-ben', '18:30', null))).toEqual([
            'Their absence has only a start time, 6:30 PM, and no shift of theirs is then or after, so Kvell counts from then to the end of the day. Confirm or fix its times in Time off.'
        ]);
        expect(row(absent('t-ben', null, '06:30'))).toEqual([
            'Their absence has only an end time, 6:30 AM, and no shift of theirs is then or before, so Kvell counts from the start of the day until then. Confirm or fix its times in Time off.'
        ]);
    });

    test('SHOW-18 SHOW-145 ACCESS-7 who is absent today is a group of its own, one row each; updates say who is covering; never the reason (D25)', async () => {
        const data = smallCenter({
            absences: [absent('t-ben', null, null, { reason: 'PRIVATE-REASON' }), absent('t-gone', null, null), absent('t-ana', '13:00', '14:00')],
            covers: [{ id: 'c1', teacherId: 't-cara', roomId: 'r-tod', date: MONDAY, start: '09:00', end: '10:00' }]
        });
        data.teachers = [...data.teachers, { id: 't-gone', name: 'Gone Away', role: 'assistant', active: false }];
        const el = render(data);
        expect([...el.shadowRoot.querySelectorAll('.middle [data-group]')].map((g) => g.dataset.group)).toEqual(['coverage', 'out', 'updates']);
        const head = group(el, 'out').querySelector('h2');
        expect([head.textContent, head.getAttribute('aria-label')]).toEqual(['Absent today · 2', 'Absent today, 2']);
        // One row each, by name with the times they are out (the day's hours for a whole day); never a mark.
        expect(rowsOf(el, 'out').map((r) => [r.querySelector('b').textContent, r.querySelector('.kv-row-what span').textContent, Boolean(r.querySelector('.mark'))])).toEqual([
            ['Ana Example', '1:00 PM to 2:00 PM', false],
            ['Ben Sample', '7:00 AM to 6:00 PM', false]
        ]);
        expect(rowsOf(el, 'updates').map((r) => [r.querySelector('b').textContent, r.querySelector('.kv-row-what span').textContent])).toEqual([
            ['1 teacher covering today', 'Cara Float in Toddlers']
        ]);
        expect(el.shadowRoot.innerHTML).not.toContain('PRIVATE-REASON');
        // SHOW-144: picked, its week or the day in Coverage, on the right.
        rowsOf(el, 'out')[1].click();
        await flush();
        const chosen = panel(el, 'chosen');
        expect([chosen.querySelector('h2').textContent, chosen.querySelector('.detail').textContent, [...chosen.querySelectorAll('button:not([data-action="back"])')].map((b) => [b.textContent, b.className])]).toEqual([
            'Ben Sample', '7:00 AM to 6:00 PM', [['Open their week', 'kv-link kv-link_forward kv-focus'], ['Open in Coverage', 'kv-link kv-link_forward kv-focus']]
        ]);
        const went = jest.fn();
        el.addEventListener('navigate', went);
        chosen.querySelector('[data-action="teacher"]').click();
        expect(went.mock.calls[0][0].detail).toEqual({ screen: 'teacher', teacherId: 't-ben' });
        const days = opened(el);
        chosen.querySelector('[data-action="grid"]').click();
        expect(days.mock.calls[0][0].detail).toEqual({ date: MONDAY });
        // No one out, or a closed day: no such group (SHOW-157).
        expect(group(render(smallCenter()), 'out')).toBeNull();
        expect(group(render(smallCenter(), '2026-12-12'), 'out')).toBeNull();
    });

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
        // Email: the plan's title as the subject, the plan as the body, both encoded, no address (the admin chooses).
        const { planText } = require('c/kvellPrintDay');
        const all = planText(el.data, MONDAY, 'all');
        const email = actions[1].getAttribute('href');
        expect(email).toBe(`mailto:?subject=${encodeURIComponent('Daily plan · Mon, Dec 7')}&body=${encodeURIComponent(all.text.replace(/\n/g, '\r\n'))}`);
        expect(email).toMatch(/^mailto:\?subject=Daily%20plan%20%C2%B7%20Mon%2C%20Dec%207&body=Daily%20plan/);
        expect(email).toContain('%0D%0A');
        // Text: an sms: link with no number and the plan as its body.
        expect(actions[2].getAttribute('href')).toBe(`sms:?&body=${encodeURIComponent(all.text)}`);
        expect(email + actions[2].getAttribute('href')).not.toMatch(/PRIVATE/);
        // Daily summary chosen: the hint, the subject and the body follow it.
        const radio = plan.querySelector('input[value="summary"]');
        radio.checked = true;
        radio.dispatchEvent(new CustomEvent('change'));
        await flush();
        expect(plan.querySelector('[id^="plan-hint"]').textContent).toBe('The day on one page.');
        const summary = planText(el.data, MONDAY, 'summary');
        expect(decodeURIComponent(plan.querySelector('[data-action="email"]').getAttribute('href'))).toBe(`mailto:?subject=Day summary · Mon, Dec 7&body=${summary.text.replace(/\n/g, '\r\n')}`);
        expect(decodeURIComponent(plan.querySelector('[data-action="text"]').getAttribute('href'))).toContain('Absent today: Ben Sample');
        // A short plan opens the app as it is: nothing is copied and nothing is said.
        const writeText = jest.fn().mockResolvedValue();
        Object.assign(navigator, { clipboard: { writeText } });
        const link = plan.querySelector('[data-action="email"]');
        link.addEventListener('click', (e) => e.preventDefault()); // the test browser can't open a mail app
        link.click();
        await flushTask();
        expect([writeText, plan.querySelector('[data-note="plan-status"]').textContent]).toEqual([expect.objectContaining({ mock: expect.objectContaining({ calls: [] }) }), '']);
        expect([mailtoLink('A b', 'x\ny'), smsLink('x y')]).toEqual(['mailto:?subject=A%20b&body=x%0D%0Ay', 'sms:?&body=x%20y']);
    });

    test('SETUP-95 a plan too long for a link is copied first, and only then does the app open, saying it is ready to paste; uncopyable, the app stays shut and the plan is shown', async () => {
        // 30 rooms make the All rooms plan far longer than a link holds.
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
        expect(decodeURIComponent(text.getAttribute('href'))).toBe("sms:?&body=Paste today's plan here.");
        const go = jest.spyOn(openApp, 'go').mockImplementation(() => {});
        const order = [];
        const writeText = jest.fn().mockImplementation(() => {
            order.push('copied');
            return Promise.resolve();
        });
        go.mockImplementation(() => order.push('opened'));
        Object.assign(navigator, { clipboard: { writeText } });
        const press = (link) => {
            const event = new MouseEvent('click', { bubbles: true, cancelable: true });
            link.dispatchEvent(event);
            return event;
        };
        // Copied first, then the app opens at the short link.
        expect(press(email).defaultPrevented).toBe(true);
        await flushTask();
        expect([writeText.mock.calls[0][0], order, go.mock.calls[0][0]]).toEqual([full.text, ['copied', 'opened'], email.getAttribute('href')]);
        expect(plan.querySelector('[data-note="plan-status"]').textContent).toBe('Plan copied. Paste it into the email.');
        expect([...plan.querySelector('[data-note="plan-status"]').classList].sort()).toEqual(['hint', 'kv-label', 'kv-status']);
        // The copy refused: the app doesn't open; the plan is shown to select and copy, and that is said.
        writeText.mockRejectedValue(new Error('blocked'));
        expect(press(text).defaultPrevented).toBe(true);
        await flushTask();
        expect(go).toHaveBeenCalledTimes(1);
        expect(plan.querySelector('[data-note="plan-status"]').textContent).toBe("The plan couldn't be copied. Please copy it from below.");
        // SHOW-190: a failure in the warning's look, never the status line's small grey words.
        expect([...plan.querySelector('[data-note="plan-status"]').classList].sort()).toEqual(['hint', 'kv-status', 'kv-warning']);
        const box = plan.querySelector('textarea');
        expect([box.value, box.className, box.getAttribute('aria-label'), box.readOnly]).toEqual([full.text, 'kv-textarea', 'The plan, to copy', true]);
        // Choosing again starts afresh, the line quiet again.
        plan.querySelector('input[value="summary"]').dispatchEvent(new CustomEvent('change'));
        await flush();
        expect([plan.querySelector('textarea'), plan.querySelector('[data-note="plan-status"]').textContent]).toEqual([null, '']);
        expect([...plan.querySelector('[data-note="plan-status"]').classList].sort()).toEqual(['hint', 'kv-label', 'kv-status']);
    });

    test('SETUP-94 on a day not loaded Email and Text are buttons that can\'t be used, as Print; a closed day offers none of them', async () => {
        const notLoaded = render({ ...smallCenter(), range: { from: TUESDAY, to: TUESDAY } });
        const actions = [...panel(notLoaded, 'plan').querySelectorAll('.plan-buttons > *')];
        expect(actions.map((a) => [a.tagName, a.dataset.action, a.textContent, a.disabled, a.className])).toEqual([
            ['BUTTON', 'print', 'Print', true, 'kv-button kv-button_secondary kv-button_small kv-focus'],
            ['BUTTON', 'email', 'Email', true, 'kv-button kv-button_secondary kv-button_small kv-focus'],
            ['BUTTON', 'text', 'Text', true, 'kv-button kv-button_secondary kv-button_small kv-focus']
        ]);
        expect(panel(notLoaded, 'plan').querySelector('a')).toBeNull();
        const closed = render(smallCenter(), '2026-12-12');
        // Only Record absence, which heads the plan's card (SHOW-147).
        expect([...panel(closed, 'plan').querySelectorAll('[data-action]')].map((a) => a.dataset.action)).toEqual(['record-absence']);
    });

    test('MSG-10 D113 each message waiting is a row on Today, after the requests: who, for which day and the start of its text', async () => {
        const el = render(withMessages([draft('m3', 't-cara', { date: TUESDAY }), draft('m1', 't-ana'), draft('m2', 't-ben', { body: '  ' }), draft('m4', 't-dov', { status: 'sent' })]));
        // Only the groups with something in them (SHOW-157).
        expect([...el.shadowRoot.querySelectorAll('.middle [data-group]')].map((g) => g.dataset.group)).toEqual(['messages']);
        const messages = group(el, 'messages');
        expect([messages.querySelector('h2').textContent, messages.querySelector('h2').getAttribute('aria-label')]).toEqual(['Messages · 3 to send', 'Messages, 3 to send']);
        expect(rowsOf(el, 'messages').map((r) => [r.dataset.id, r.querySelector('b').textContent, r.querySelector('.kv-row-what span').textContent, r.querySelector('.mark')])).toEqual([
            ['message-m1', 'Ana Example', 'For Mon, Dec 7: Hi t-ana, your day on Monday changed: please come in at 9:00…', null],
            ['message-m2', 'Ben Sample', 'For Mon, Dec 7: no text yet', null],
            ['message-m3', 'Cara Float', 'For Tue, Dec 8: Hi t-cara, your day on Monday changed: please come in at…', null]
        ]);
        expect(el.shadowRoot.textContent).not.toMatch(/Check in To send/);
        const one = render(withMessages([{ ...draft('m1', 't-ana'), body: 'Short.' }]));
        expect(rowsOf(one, 'messages')[0].querySelector('.kv-row-what span').textContent).toBe('For Mon, Dec 7: Short.');
        const words = render({ ...withMessages([draft('m1', 't-ana')]), words: { teacher: 'educator', message: 'note', messages: 'notes' } });
        expect(group(words, 'messages').querySelector('h2').textContent).toBe('Notes · 1 to send');
    });

    test('MSG-10 D113 more than 5 waiting are one row, "6 messages to send", whose link "Review and send" opens To send', async () => {
        const ids = ['t-ana', 't-ben', 't-cara', 't-dov', 't-ana', 't-ben'];
        const five = render(withMessages(ids.slice(0, 5).map((t, i) => draft(`m${i}`, t))));
        expect(rowsOf(five, 'messages')).toHaveLength(5);
        const { MESSAGES_ON_TODAY } = require('c/kvellRoundUp');
        expect(MESSAGES_ON_TODAY).toBe(5);
        const six = render(withMessages(ids.map((t, i) => draft(`m${i}`, t))));
        const went = jest.fn();
        six.addEventListener('navigate', went);
        const [row] = rowsOf(six, 'messages');
        expect([rowsOf(six, 'messages').length, row.dataset.id, row.querySelector('b').textContent, row.querySelector('.kv-row-what span').textContent])
            .toEqual([1, 'messages-send', '6 messages to send', 'For Ana Example, Ben Sample, Cara Float, Dov Test']);
        expect(group(six, 'messages').querySelector('h2').getAttribute('aria-label')).toBe('Messages, 6 to send');
        row.click();
        await flush();
        const link = panel(six, 'chosen').querySelector('[data-action="tosend"]');
        expect([link.textContent, link.className]).toEqual(['Open in To send', 'kv-link kv-link_forward kv-focus']);
        link.click();
        expect(went.mock.calls[0][0].detail).toEqual({ screen: 'tosend' });
        expect(card(six)).toBeNull();
    });

    test('MSG-43 a message chosen on Today opens To send\'s own card for it at the head of the actions column, and is sent from there', async () => {
        const data = withMessages([draft('m1', 't-ana'), draft('m2', 't-cara', { channel: 'copy' })]);
        const el = render(data);
        const sent = [];
        el.addEventListener('save', (e) => sent.push(e.detail.change));
        expect(card(el)).toBeNull();
        rowsOf(el, 'messages')[0].click();
        await flushTask();
        const right = () => [...el.shadowRoot.querySelector(".right").children].filter((c) => c.tagName !== "SLOT").map((c) => c.dataset.group ?? c.dataset.panel ?? c.dataset.note);
        // Its own card, not the chosen item's card; no tabs, list, drawer or "open next".
        expect(right()).toEqual(['message-status', 'message', 'plan', 'coming-up']);
        expect([card(el).single, rowsOf(el, 'messages')[0].className]).toEqual(['m1', 'kv-row kv-focus kv-selected']);
        expect([inCard(el, '.kv-tabs'), inCard(el, '[data-list]'), inCard(el, '.kv-panel'), inCard(el, '[data-action="send-next"]')]).toEqual([null, null, null, null]);
        expect([inCard(el, 'h2').textContent, inCard(el, '.kv-panel-kind').textContent]).toEqual(['Ana Example', 'Message for Mon, Dec 7']);
        expect(card(el).shadowRoot.activeElement).toBe(inCard(el, 'h2'));
        // Its text saves itself as on To send; Send sends it, through the frame with its own token.
        const box = inCard(el, 'textarea[data-field="body"]');
        box.value = 'Hi Ana, come in at 9:30 AM.';
        box.dispatchEvent(new CustomEvent('input'));
        box.dispatchEvent(new CustomEvent('change'));
        await flushTask();
        expect(sent[0]).toEqual(expect.objectContaining({ type: 'saveRecord', kind: 'message', record: expect.objectContaining({ id: 'm1', body: 'Hi Ana, come in at 9:30 AM.', edited: true }) }));
        el.saved = { token: sent[0].token, ok: true };
        await flushTask();
        inCard(el, '[data-action="send"]').click();
        await flushTask();
        expect(sent[1]).toEqual({ type: 'sendMessages', ids: ['m1'], token: expect.any(String) });
        // Sent: the records reload, then the answer: the card goes and Today says what happened.
        el.data = { ...data, messages: [draft('m1', 't-ana', { status: 'sent', body: 'Hi Ana, come in at 9:30 AM.' }), data.messages[1]] };
        await flushTask();
        expect(card(el)).not.toBeNull();
        el.saved = { token: sent[1].token, ok: true };
        await flushTask();
        expect([card(el), el.shadowRoot.querySelector('[data-note="message-status"]').textContent, rowsOf(el, 'messages').map((r) => r.dataset.id)]).toEqual([null, '1 sent.', ['message-m2']]);
        // A message to copy: Copy the text and Mark as sent, as To send offers them.
        rowsOf(el, 'messages')[0].click();
        await flushTask();
        expect([...inCard(el, '[data-panel="footer"] .kv-actions').querySelectorAll('button')].map((b) => b.textContent)).toEqual(['Copy the text', 'Mark as sent', "Don't send"]);
    });

    describe('MSG-43 a message put away while its Send waits: its answer is still said on Today', () => {
        const unknown = "That may not have been sent. Please check Sent before sending again.";
        const ways = {
            Close: async (el) => inCard(el, '[data-action="close"]').click(),
            Escape: async (el) => el.shadowRoot.querySelector('.home').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })),
            'another item': async (el) => el.shadowRoot.querySelector('.kv-row[data-id="message-m2"]').click()
        };
        test.each([
            ['Close', 'sent', { ok: true }, '1 sent.'],
            ['Escape', 'refused', { ok: false, error: 'Bounced.' }, 'Nothing was sent: Bounced.'],
            ['another item', "can't tell", { ok: false, error: unknown }, unknown]
        ])('MSG-43 MSG-42 put away by %s right after Send, the answer (%s) is said in Today\'s status line', async (how, _, answer, said) => {
            const data = withMessages([draft('m1', 't-ana'), draft('m2', 't-ben')]);
            const el = render(data);
            const sent = [];
            el.addEventListener('save', (e) => sent.push(e.detail.change));
            el.shadowRoot.querySelector('.kv-row[data-id="message-m1"]').click();
            await flushTask();
            inCard(el, '[data-action="send"]').click();
            await flushTask();
            expect(sent).toEqual([{ type: 'sendMessages', ids: ['m1'], token: expect.any(String) }]);
            await ways[how](el);
            await flushTask();
            // Put away, but kept out of sight while the Send waits; Today says it is sending.
            const settling = () => el.shadowRoot.querySelector('[data-panel="message-settling"]');
            const status = () => el.shadowRoot.querySelector('[data-note="message-status"]').textContent;
            expect([settling()?.className, status()]).toEqual(['card-settling', 'Sending the message to Ana Example…']);
            expect(card(el)?.single ?? null).toBe(how === 'another item' ? 'm2' : null);
            if (answer.ok) el.data = { ...data, messages: [draft('m1', 't-ana', { status: 'sent' }), data.messages[1]] };
            el.saved = { token: sent[0].token, ...answer };
            await flushTask();
            expect([status(), settling()]).toEqual([said, null]);
            // SHOW-190: a send that failed (or can't be told) is in the warning's look; one sent is quiet.
            const look = [...el.shadowRoot.querySelector('[data-note="message-status"]').classList].sort();
            expect(look).toEqual(answer.ok ? ['kv-label', 'kv-status'] : ['kv-status', 'kv-warning']);
            // Nothing is sent again by itself.
            expect(sent.filter((c) => c.type === 'sendMessages')).toHaveLength(1);
        });

        test('MSG-43 MSG-42 a Send waiting for its own text, put away, never goes, and Today says so at once', async () => {
            const el = render(withMessages([draft('m1', 't-ana'), draft('m2', 't-ben')]));
            const sent = [];
            el.addEventListener('save', (e) => sent.push(e.detail.change));
            el.shadowRoot.querySelector('.kv-row[data-id="message-m1"]').click();
            await flushTask();
            const box = inCard(el, 'textarea[data-field="body"]');
            box.value = 'Hi Ana, come in at 9:30 AM.';
            box.dispatchEvent(new CustomEvent('input'));
            inCard(el, '[data-action="send"]').click();
            await flushTask();
            expect(sent.map((c) => c.type)).toEqual(['saveRecord']);
            el.shadowRoot.querySelector('.kv-row[data-id="message-m2"]').click();
            await flushTask();
            expect(el.shadowRoot.querySelector('[data-note="message-status"]').textContent)
                .toBe("The message to Ana Example wasn't sent because it was still saving. Please send it again.");
            // SHOW-190: said in the warning's look, never the small grey words of a status.
            expect([...el.shadowRoot.querySelector('[data-note="message-status"]').classList].sort()).toEqual(['kv-status', 'kv-warning']);
            expect(el.shadowRoot.querySelector('[data-panel="message-settling"]')).toBeNull();
            expect(sent.map((c) => c.type)).toEqual(['saveRecord']);
        });

        test('MSG-43 SHOW-157 once a message is sent, focus goes to the next one listed, then, the Messages group gone, to Today\'s first heading or "Nothing needs you right now."; a phone\'s rows carry their id', async () => {
            const data = withMessages([draft('m1', 't-ana'), draft('m2', 't-ben')]);
            const el = render(data);
            const sent = [];
            el.addEventListener('save', (e) => sent.push(e.detail.change));
            const sendOne = async (id, messages) => {
                el.shadowRoot.querySelector(`.kv-row[data-id="message-${id}"]`).click();
                await flushTask();
                inCard(el, '[data-action="send"]').click();
                await flushTask();
                el.data = { ...data, messages };
                el.saved = { token: sent.at(-1).token, ok: true };
                await flushTask();
                await flushTask();
            };
            await sendOne('m1', [draft('m1', 't-ana', { status: 'sent' }), draft('m2', 't-ben')]);
            expect(el.shadowRoot.activeElement).toBe(el.shadowRoot.querySelector('.kv-row[data-id="message-m2"]'));
            await sendOne('m2', [draft('m1', 't-ana', { status: 'sent' }), draft('m2', 't-ben', { status: 'sent' })]);
            const note = el.shadowRoot.querySelector('[data-note="all-clear"]');
            expect([el.shadowRoot.querySelector('[data-heading="messages"]'), el.shadowRoot.activeElement, note.getAttribute('tabindex')]).toEqual([null, note, '-1']);
            const phone = mount('c-kvell-home', KvellHome, { phone: true, data: withMessages([draft('m1', 't-ana')]), today: MONDAY });
            expect(phone.shadowRoot.querySelector('[data-item="message-m1"] .kv-row').dataset.id).toBe('message-m1');
            // On Today the card is one region inside Today's actions, not a landmark of its own.
            phone.shadowRoot.querySelector('[data-action="review"]').click();
            await flushTask();
            const aside = inCard(phone, 'aside');
            expect([aside.getAttribute('role'), aside.getAttribute('aria-label'), inCard(phone, 'section[data-panel="message"]').getAttribute('aria-label')]).toEqual(['presentation', null, 'Ana Example']);
        });
    });

    test('MSG-43 Close, Escape, choosing it again or another item put the message away, its text kept as on To send, focus back on its row', async () => {
        const el = render(withMessages([draft('m1', 't-ana'), draft('m2', 't-ben')]));
        const sent = [];
        el.addEventListener('save', (e) => sent.push(e.detail.change));
        const went = jest.fn();
        el.addEventListener('navigate', went);
        const row = (id) => el.shadowRoot.querySelector(`.kv-row[data-id="message-${id}"]`);
        row('m1').click();
        await flushTask();
        inCard(el, '[data-action="close"]').click();
        await flushTask();
        expect([card(el), row('m1').className, el.shadowRoot.activeElement]).toEqual([null, 'kv-row kv-focus', row('m1')]);
        // Escape, from inside the card.
        row('m1').click();
        await flushTask();
        inCard(el, '.side').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true }));
        await flushTask();
        expect([card(el), row('m1').getAttribute('aria-pressed')]).toEqual([null, 'false']);
        // A text typed and not left goes with the card into the tab's keeping: it comes back on To send's card too.
        row('m1').click();
        await flushTask();
        const box = inCard(el, 'textarea[data-field="body"]');
        box.value = '';
        box.dispatchEvent(new CustomEvent('input'));
        row('m2').click();
        await flushTask();
        expect([card(el).single, inCard(el, 'h2').textContent]).toEqual(['m2', 'Ben Sample']);
        row('m2').click();
        await flushTask();
        expect(card(el)).toBeNull();
        const { kept } = require('c/kvellDraft');
        expect(kept('tosend:m1')).toBeTruthy();
        expect(sent).toEqual([]);
        // An action in the card that goes elsewhere (adding an email address) is passed on.
        const noEmail = render({ ...withMessages([draft('m9', 't-ana')]), teachers: smallCenter().teachers });
        noEmail.addEventListener('navigate', went);
        noEmail.shadowRoot.querySelector('.kv-row[data-id="message-m9"]').click();
        await flushTask();
        noEmail.shadowRoot.querySelector('[data-panel="message"]').shadowRoot.querySelector('[data-action="add-email"]').click();
        expect(went.mock.calls.at(-1)[0].detail).toEqual({ screen: 'teachers', teacherId: 't-ana' });
    });

    test('MSG-14 a message that failed to send is a row of its own on Today, with why, opening To send with it chosen (U3)', async () => {
        const el = render(smallCenter({ messages: [
            { id: 'm1', teacherId: 't-ana', date: MONDAY, status: 'draft' },
            { id: 'm5', teacherId: 't-ben', date: TUESDAY, status: 'failed', result: 'Bounced.', sentAt: '2026-12-06T10:00:00Z' },
            { id: 'm6', teacherId: 't-gone', date: MONDAY, status: 'failed', result: ' ', sentAt: '2026-12-06T11:00:00Z' },
            { id: 'm7', teacherId: 't-ana', date: '2026-13-40', status: 'failed' }
        ] }));
        const went = jest.fn();
        el.addEventListener('navigate', went);
        expect(group(el, 'messages').querySelector('h2').getAttribute('aria-label')).toBe('Messages, 1 to send, 3 failed');
        expect(rowsOf(el, 'messages').map((r) => [r.dataset.id, r.querySelector('b').textContent, r.querySelector('.kv-row-what span').textContent])).toEqual([
            ['message-m1', 'Ana Example', 'For Mon, Dec 7: no text yet'],
            ['message-failed-m6', '(no name): failed to send', 'For Mon, Dec 7'],
            ['message-failed-m5', 'Ben Sample: failed to send', 'For Tue, Dec 8. Bounced.'],
            ['message-failed-m7', 'Ana Example: failed to send', 'For 2026-13-40']
        ]);
        rowsOf(el, 'messages')[2].click();
        await flush();
        const link = panel(el, 'chosen').querySelector('[data-action="failed"]');
        expect([link.textContent, link.className]).toEqual(['Open in To send', 'kv-link kv-link_forward kv-focus']);
        link.click();
        expect(went.mock.calls[0][0].detail).toEqual({ screen: 'tosend', messageId: 'm5' });
        const failedOnly = render(smallCenter({ messages: [{ id: 'm5', teacherId: 't-ben', date: TUESDAY, status: 'failed', result: 'Bounced.' }] }));
        expect(group(failedOnly, 'messages').querySelector('h2').textContent).toBe('Messages · 1 failed');
    });

    test('SETUP-9 Print draws the plan chosen (All rooms first), hidden on screen, then opens the browser\'s print; it is taken down after', async () => {
        const print = jest.fn();
        window.print = print;
        const el = render(smallCenter({ absences: [absent('t-ben', '09:00', '11:00', { reason: 'PRIVATE-REASON' })] }));
        expect(el.shadowRoot.querySelector('c-kvell-print-plan')).toBeNull();
        const button = panel(el, 'plan').querySelector('[data-action="print"]');
        expect([button.disabled, button.textContent]).toEqual([false, 'Print']);
        expect(panel(el, 'plan').querySelector('[id^="plan-hint"]').textContent).toBe('One page per room.');
        button.click();
        await flush();
        const plan = el.shadowRoot.querySelector('c-kvell-print-plan');
        expect(plan.className).toBe('print-plan');
        expect([plan.today, plan.data, plan.which]).toEqual([MONDAY, el.data, 'all']);
        expect(print).toHaveBeenCalledTimes(1);
        // SETUP-94: All rooms: every room, one to a page.
        expect(plan.shadowRoot.querySelectorAll('section.room')).toHaveLength(2);
        expect(el.shadowRoot.innerHTML + plan.shadowRoot.innerHTML).not.toContain('PRIVATE-REASON');
        // A browser that never says printing ended: a second press prints again at once.
        button.click();
        expect(print).toHaveBeenCalledTimes(2);
        window.dispatchEvent(new Event('afterprint'));
        await flush();
        expect(el.shadowRoot.querySelector('c-kvell-print-plan')).toBeNull();
        button.click();
        await flush();
        expect(print).toHaveBeenCalledTimes(3);
        const css = require('fs').readFileSync(require('path').join(__dirname, '..', 'kvellHome.css'), 'utf8');
        expect(css).toMatch(/@media screen \{\s*\.print-plan \{\s*display: none;/);
        expect(css).toMatch(/@media print \{[\s\S]*\.middle,\s*\.right \{\s*display: none;/);
        document.body.removeChild(el);
        window.dispatchEvent(new Event('afterprint'));
    });

    test('SETUP-9 print is not offered on a closed day or a day not loaded yet; the app\'s title bar is hidden on paper', () => {
        const print = jest.fn();
        window.print = print;
        const closed = render(smallCenter(), '2026-12-12');
        const notLoaded = render({ ...smallCenter(), range: { from: TUESDAY, to: TUESDAY } });
        // A closed day offers no print at all (SHOW-111); a day not loaded yet offers it, unavailable.
        expect(panel(closed, 'plan').querySelector('[data-action="print"]')).toBeNull();
        for (const el of [notLoaded]) {
            const button = panel(el, 'plan').querySelector('[data-action="print"]');
            expect(button.disabled).toBe(true);
            button.click();
            expect(el.shadowRoot.querySelector('c-kvell-print-plan')).toBeNull();
        }
        expect(print).not.toHaveBeenCalled();
        const app = require('fs').readFileSync(require('path').join(__dirname, '..', '..', 'kvellApp', 'kvellApp.css'), 'utf8');
        expect(app).toMatch(/@media print \{[\s\S]*\.side,\s*\.toolbar \{\s*display: none;/);
    });

    test('SHOW-16 SHOW-157 a closed day says so; today\'s coverage gives way while requests stay; Loading while records load', () => {
        const closed = render(smallCenter(), '2026-12-12');
        expect(closed.shadowRoot.querySelector('.kv-notice p').textContent).toBe("Not open today.");
        expect(group(closed, 'coverage')).toBeNull();
        // The closed-day note is enough: no all-clear line (SHOW-157).
        expect([group(closed, 'requests'), closed.shadowRoot.querySelector('[data-note="all-clear"]')]).toEqual([null, null]);
        const asked = render(smallCenter({ requests: [{ id: 'q1', teacherId: 't-ana', status: 'new', kind: 'sick', startDate: '2026-12-14' }] }), '2026-12-12');
        expect([rowsOf(asked, 'requests').length, asked.shadowRoot.querySelector('[data-note="all-clear"]')]).toEqual([1, null]);
        expect(panel(closed, 'chosen')).toBeNull();
        expect(['email', 'text', 'print'].map((a) => panel(closed, 'plan').querySelector(`[data-action="${a}"]`))).toEqual([null, null, null]);
        const notLoaded = render({ ...smallCenter(), range: { from: TUESDAY, to: TUESDAY } });
        expect([notLoaded.shadowRoot.querySelector('.kv-notice p').textContent, notLoaded.shadowRoot.querySelector('[data-action="next-open-day"]')]).toEqual(['Loading…', null]);
        expect(group(notLoaded, 'coverage')).toBeNull();
    });

    test('SHOW-111 a closed day says so in one sentence with why, links to the next open day in Coverage, and offers nothing to print, email or text (D104)', () => {
        // A weekday the center doesn't open: the sentence, then the weekday; the link opens Monday in Coverage.
        const saturday = render(smallCenter(), '2026-12-12');
        const days = opened(saturday);
        const link = saturday.shadowRoot.querySelector('[data-action="next-open-day"]');
        expect([link.textContent, link.className]).toEqual(['Next open day', 'kv-link kv-link_forward kv-focus']);
        link.click();
        expect(days.mock.calls[0][0].detail).toEqual({ date: '2026-12-14' });
        expect(panel(saturday, 'plan').textContent).not.toMatch(/All rooms|Daily summary|Print|Email|Text/);
        expect(panel(saturday, 'plan').querySelector('[data-note="nothing-to-print"]').textContent).toBe('No plan today.');
        // A special day closing the whole center: its name is why; one for some rooms only is not.
        const holiday = smallCenter({ words: { closedDay: 'no-school day' } });
        holiday.center = { ...holiday.center, specialDays: [
            { id: 's1', date: MONDAY, label: ' Snow day ', closed: true, roomIds: [] },
            { id: 's2', date: MONDAY, label: 'Snow day', closed: true },
            { id: 's3', date: MONDAY, label: 'Toddler trip', closed: true, roomIds: ['r-tod'] },
            { id: 's4', date: MONDAY, label: '  ', closed: true }
        ] };
        const snow = render(holiday);
        expect(snow.shadowRoot.querySelector('.kv-notice p').textContent).toBe('Not open today. Snow day.');
        opened(snow);
        snow.shadowRoot.querySelector('[data-action="next-open-day"]').click();
        // R34: the next open day is found as Coverage finds it (SHOW-108), past the records held:
        // whether the center opens depends only on its open weekdays and special days.
        const held = render({ ...smallCenter(), range: { from: '2026-12-12', to: '2026-12-13' } }, '2026-12-12');
        const heldDays = opened(held);
        expect(held.shadowRoot.querySelector('.kv-notice p').textContent).toBe("Not open today.");
        held.shadowRoot.querySelector('[data-action="next-open-day"]').click();
        expect(heldDays.mock.calls[0][0].detail).toEqual({ date: '2026-12-14' });
        const { whyClosed, nextOpenDay } = require('kvell-test/testRules');
        // Every room closed one by one: the center isn't closed, so there is no reason to give; no open day in a year is null.
        const allRooms = smallCenter();
        allRooms.center = { ...allRooms.center, specialDays: allRooms.rooms.map((r, i) => ({ id: `x${i}`, date: MONDAY, label: 'Trip', closed: true, roomIds: [r.id] })) };
        expect(whyClosed(allRooms.center, MONDAY)).toBeNull();
        const never = smallCenter();
        never.center = { ...never.center, specialDays: [{ id: 'all', date: '2026-12-08', repeatUntil: '2027-12-31', label: 'Closed', closed: true }], openWeekdays: [2] };
        expect(nextOpenDay(never, MONDAY)).toBeNull();
    });

    test('SHOW-16 SHOW-158 on a closed day an unusable ratio is still a setup need, counted beside Rooms and not on Today', () => {
        const data = smallCenter({ ageGroups: [{ id: 'tod', name: 'Toddlers', childrenPerTeacher: 0 }] });
        const el = render(data, '2026-12-12');
        expect([group(el, 'setup'), el.shadowRoot.querySelectorAll('[data-group] button.kv-row').length]).toEqual([null, 0]);
        const { roundUp } = require('c/kvellRoundUp');
        const view = roundUp({ data, today: '2026-12-12' });
        expect([view.setup.map((r) => r.title), view.roomsCount]).toEqual([['Toddlers'], 1]);
    });

    test('SHOW-2 the home reads in the center\'s words', async () => {
        const words = { absent: 'away', rooms: 'classes', room: 'class', under: 'short', cover: 'sub', teachers: 'educators', teacher: 'educator', lead: 'head teacher' };
        const short = render(smallCenter({ words, absences: [absent('t-ben', '09:00', '11:00')] }));
        expect(rowsOf(short, 'coverage')[0].querySelector('.kv-row-what span').textContent).toBe('1 of 2 (1 short), 9:00 AM to 11:00 AM');
        expect([group(short, 'out').querySelector('h2').getAttribute('aria-label'), panel(short, 'glance').querySelector('[data-glance="rooms"]').textContent]).toEqual(['Away today, 1', '1 of 2 classes fully staffed']);
        rowsOf(short, 'coverage')[0].click();
        await flush();
        expect(panel(short, 'chosen').querySelector('[data-action="assign"]').textContent).toBe('Assign sub');
        const plan = panel(short, 'plan');
        expect([plan.querySelector('[id^="plan-hint"]').textContent, plan.querySelector('input[value="all"]').nextElementSibling.textContent]).toEqual(['One page per class.', 'All classes']);
        expect(group(short, 'messages')).toBeNull();
        const fine = render(smallCenter({ words }));
        expect([group(fine, 'coverage'), panel(fine, 'glance').querySelector('[data-glance="rooms"]').textContent]).toEqual([null, '2 of 2 classes fully staffed']);
        const lead = leadCenter({ words, absences: [absent('t-ana', '13:00', '13:30')] });
        expect(rowsOf(render(lead), 'coverage').map((r) => r.querySelector('b').textContent)).toEqual(['No head teacher at times']);
        const unmatched = render(smallCenter({ words, requests: [{ id: 'q', status: 'new' }] }));
        expect(rowsOf(unmatched, 'requests')[0].querySelector('b').textContent).toBe('No educator matched');
        for (const el of [short, fine]) expect(el.shadowRoot.textContent).not.toMatch(/\b(Room|rooms?|under|teachers?|cover)\b/);
    });

    test('names missing or blank read as (no name), rooms sort by name without an order', () => {
        const data = smallCenter({ absences: [absent('t-ben', '09:00', '11:00'), absent('t-dov', '09:00', '10:00')] });
        data.teachers = data.teachers.map((t) => (t.id === 't-ben' ? { ...t, name: ' ' } : t));
        data.rooms = data.rooms.map((r) => ({ ...r, displayOrder: undefined, name: r.id === 'r-tod' ? undefined : r.name }));
        data.ageGroups = [...data.ageGroups, { id: 'x', childrenPerTeacher: null }];
        data.words = { absent: 'away', rooms: 'classes', room: 'class', under: 'short' };
        const el = render(data);
        expect(rowsOf(el, 'coverage').map((r) => r.querySelector('b').textContent)).toEqual(['(no name)', 'Pre-K']);
        expect(rowsOf(el, 'out')[0].querySelector('b').textContent).toBe('(no name)');
        const { roundUp } = require('c/kvellRoundUp');
        expect(roundUp({ data, today: MONDAY }).setup.at(-1).title).toBe('(no name)');
        const noLists = { ...smallCenter(), rooms: undefined, teachers: undefined, ageGroups: undefined };
        expect([roundUp({ data: noLists, today: MONDAY }).setup, render(noLists).shadowRoot.querySelector('.home') !== null]).toEqual([[], true]);
        const empty = createElement('c-kvell-home', { is: KvellHome });
        document.body.appendChild(empty);
        expect(empty.shadowRoot.querySelector('.home')).toBeNull();
        expect([empty.data, empty.today]).toEqual([undefined, undefined]);
    });

    test('no lead in many rooms reads as a short list; two covering teachers; a room closed in the week', async () => {
        const data = leadCenter({
            covers: [
                { id: 'c1', teacherId: 't-cara', roomId: 'r-tod', date: MONDAY, start: '09:00', end: '10:00' },
                { id: 'c2', teacherId: 't-ana', roomId: 'r-pre', date: MONDAY, start: '15:00', end: '16:00' }
            ],
            center: { openTime: '07:00', closeTime: '18:00', openWeekdays: [1, 2, 3, 4, 5], specialDays: [{ id: 's1', date: MONDAY, closed: true, roomIds: ['r-x5'] }] }
        });
        const extra = ['r-x1', 'r-x2', 'r-x3', 'r-x4', 'r-x5'].map((id, i) => ({ id, name: `Extra ${i + 1}`, displayOrder: 10 + i, active: true, childCount: 4, ageGroupIds: ['tod'] }));
        data.rooms = [...data.rooms, ...extra];
        data.teachers = [...data.teachers, ...extra.map((r) => ({ id: `t-${r.id}`, name: `Helper ${r.name}`, role: 'assistant', active: true }))];
        data.usualBlocks = [...data.usualBlocks, ...extra.map((r) => ({ id: `b-${r.id}`, teacherId: `t-${r.id}`, kind: 'room', roomId: r.id, weekday: 1, start: '07:00', end: '18:00' }))];
        const el = render(data);
        const nolead = rowsOf(el, 'coverage').find((r) => r.querySelector('b').textContent === 'No lead at times');
        expect(nolead.querySelector('.kv-row-what span').textContent).toBe('4 rooms: Extra 1, Extra 2, Extra 3 and 1 more');
        expect(rowsOf(el, 'updates').at(-1).querySelector('b').textContent).toBe('2 teachers covering today');
        const bare = render({ ...leadCenter(), center: undefined });
        expect(bare.shadowRoot.querySelector('.home')).toBeTruthy();
    });

    test('SHOW-17 without the lead check (the default, D74) a room with no lead on its usual schedule is no setup need', () => {
        const data = smallCenter();
        data.usualBlocks = data.usualBlocks.filter((b) => b.teacherId !== 't-ana');
        const { roundUp } = require('c/kvellRoundUp');
        expect([roundUp({ data, today: MONDAY }).setup, roundUp({ data, today: MONDAY }).teachersCount]).toEqual([[], 0]);
    });

    test('SHOW-17 only Coverage rows start with a mark; requests and updates start with their words (U6)', () => {
        const data = smallCenter({ absences: [absent('t-ben', '09:00', '11:00')], covers: [{ id: 'c1', teacherId: 't-cara', roomId: 'r-pre', date: MONDAY, start: '13:00', end: '14:00' }] });
        data.requests = [{ id: 'q1', teacherId: 't-ben', status: 'new', kind: 'sick', startDate: TUESDAY, endDate: TUESDAY }];
        data.rooms = data.rooms.map((r) => (r.id === 'r-pre' ? { ...r, childCount: -1 } : r));
        const el = render(data);
        const marks = (key) => rowsOf(el, key).map((r) => Boolean(r.querySelector('.mark')));
        expect(marks('coverage').length).toBeGreaterThan(0);
        expect(marks('coverage').every(Boolean)).toBe(true);
        expect([marks('requests'), marks('updates').some(Boolean), marks('out')]).toEqual([[false], false, [false]]);
        expect(group(el, 'updates').querySelectorAll('.kv-row').length).toBeGreaterThan(0);
    });

    test('SHOW-17 an action that only goes to another screen or the grid is a link; the main action stays a button (U21)', async () => {
        const el = render(smallCenter({ absences: [absent('t-ben', '09:00', '11:00')] }));
        rowsOf(el, 'coverage')[0].click();
        await flush();
        const classes = () => [...panel(el, 'chosen').querySelectorAll('button')].map((b) => [b.textContent, b.className]);
        expect(classes()).toEqual([['Close', 'kv-button kv-button_secondary kv-button_small kv-focus'], ['Assign cover', 'kv-button kv-focus full-width'], ['Open in Coverage', 'kv-link kv-link_forward kv-focus']]);
        const handler = opened(el);
        panel(el, 'chosen').querySelector('[data-action="grid"]').click();
        expect(handler).toHaveBeenCalledTimes(1);
        const shared = require('fs').readFileSync(require('path').join(__dirname, '..', '..', 'kvellStyles', 'kvellStyles.css'), 'utf8');
        expect(shared).toMatch(/\n\.kv-link \{[^}]*color: var\(--kv-blue\);/);
        // A link takes the shared focus halo (U1).
        expect(shared).toMatch(/\.kv-link:focus-visible,[^{]*\{\s*outline: 2px solid transparent;\s*outline-offset: 2px;\s*box-shadow: var\(--kv-focus-ring\);/);
        expect(shared).toMatch(/\.kv-link_forward::after \{\s*content: '\\203A';/);
    });

    test('SHOW-28 a button that can\'t be used is white with a grey border and muted words, never faded; a date or time field keeps its ring on its picker', () => {
        const el = render({ ...smallCenter(), range: { from: TUESDAY, to: TUESDAY } });
        const print = panel(el, 'plan').querySelector('[data-action="print"]');
        expect([print.disabled, print.className]).toEqual([true, 'kv-button kv-button_secondary kv-button_small kv-focus']);
        const shared = require('fs').readFileSync(require('path').join(__dirname, '..', '..', 'kvellStyles', 'kvellStyles.css'), 'utf8');
        const disabled = shared.match(/\.kv-button\[disabled\],\s*\.kv-button\[aria-disabled='true'\] \{([^}]*)\}/)[1];
        expect([/opacity/.test(disabled), /background: var\(--kv-white\);/.test(disabled), /border-color: var\(--kv-line\);/.test(disabled), /color: var\(--kv-muted\);/.test(disabled)])
            .toEqual([false, true, true, true]);
        expect(shared).toMatch(/\.kv-input:focus,\s*\.kv-input:focus-within,/);
    });

    test('LEAVE-7 the shared tabs are a segmented control unlike the filters: a well with no border, the chosen tab raised white without a blue outline (U20)', () => {
        const shared = require('fs').readFileSync(require('path').join(__dirname, '..', '..', 'kvellStyles', 'kvellStyles.css'), 'utf8');
        const tabs = shared.match(/\n\.kv-tabs \{([^}]*)\}/)[1];
        const chosen = shared.match(/\.kv-tab\[aria-selected='true'\] \{([^}]*)\}/)[1];
        expect([/background: var\(--kv-well\);/.test(tabs), /border:/.test(tabs)]).toEqual([true, false]);
        expect([/background: var\(--kv-white\);/.test(chosen), /box-shadow: var\(--kv-shadow-lift\);/.test(chosen), /--kv-blue/.test(chosen)]).toEqual([true, true, false]);
    });

});

describe('Today\'s actions: the plan to print, email or text', () => {
    test('SHOW-90 SHOW-147 Today has no box of its own for finding a teacher (D149): its actions column holds Record absence and Today\'s plan in one card (D155)', () => {
        const data = smallCenter({ absences: [absent('t-ben', '09:00', '11:00')] });
        data.center = { ...data.center, absenceReasons: ['Vacation', ' sick '] };
        const el = render(data);
        const right = el.shadowRoot.querySelector('.right');
        expect([...right.children].filter((c) => c.tagName !== "SLOT").map((c) => c.dataset.group ?? c.dataset.panel ?? c.dataset.note)).toEqual(['message-status', 'glance', 'plan', 'coming-up']);
        expect([el.shadowRoot.querySelector('c-kvell-search'), el.shadowRoot.querySelector('[data-group="absence"]'), panel(el, 'record')]).toEqual([null, null, null]);
        // Record absence heads the plan's card, then the plan's title (D155).
        const button = panel(el, 'plan').firstElementChild;
        expect([button.textContent, button.className, button.dataset.action, button.nextElementSibling.textContent]).toEqual(['Record absence', 'kv-button kv-focus full-width plan-record', 'record-absence', "Today's plan"]);
        // It opens Time off's Record absence dated today, the center's Sick reason handed on, never shown (D25).
        const went = jest.fn();
        el.addEventListener('navigate', went);
        button.click();
        expect(went.mock.calls[0][0].detail).toEqual({ screen: 'leave', recordAbsence: { date: MONDAY, reason: 'sick' } });
        expect(el.shadowRoot.textContent).not.toMatch(/sick/i);
        const renamed = render(smallCenter({ words: { absence: 'time out' } }));
        const other = jest.fn();
        renamed.addEventListener('navigate', other);
        const renamedButton = panel(renamed, 'plan').querySelector('[data-action="record-absence"]');
        renamedButton.click();
        expect([renamedButton.textContent, other.mock.calls[0][0].detail.recordAbsence.reason]).toEqual(['Record time out', '']);
    });

    test('SHOW-69 SHOW-147 on a phone Record absence heads Today, in place of a box for finding a teacher; there is no glance and no second Record absence', () => {
        const el = createElement('c-kvell-home', { is: KvellHome });
        Object.assign(el, { phone: true, data: smallCenter({ absences: [absent('t-ben', '09:00', '11:00')] }), today: MONDAY });
        document.body.appendChild(el);
        const middle = el.shadowRoot.querySelector('.middle');
        expect([middle.firstElementChild.dataset.panel, el.shadowRoot.querySelectorAll('[data-action="record-absence"]').length, el.shadowRoot.querySelector('c-kvell-search'), panel(el, 'glance'), panel(el, 'plan').querySelector('[data-action="record-absence"]')]).toEqual(['record', 1, null, null, null]);
        const went = jest.fn();
        el.addEventListener('navigate', went);
        middle.querySelector('[data-action="record-absence"]').click();
        expect(went.mock.calls[0][0].detail).toEqual({ screen: 'leave', recordAbsence: { date: MONDAY, reason: '' } });
        const css = require('fs').readFileSync(require('path').join(__dirname, '..', 'kvellHome.css'), 'utf8');
        expect(css).toMatch(/\.record \{\s*padding-top: var\(--kv-space-4\);/);
    });

    test('SHOW-144 the item picked shows on the right with Close, which puts it back as Escape does, focus on its row', async () => {
        const el = render(smallCenter({ absences: [absent('t-ben', '09:00', '11:00')] }));
        const row = rowsOf(el, 'coverage')[0];
        row.click();
        await flush();
        const back = panel(el, 'chosen').querySelector('[data-action="back"]');
        expect([back.textContent, back.getAttribute('aria-label'), panel(el, 'chosen').querySelector('h2').textContent, panel(el, 'glance')]).toEqual(['Close', 'Close Toddlers', 'Toddlers', null]);
        back.click();
        await flush();
        await flush();
        expect([panel(el, 'chosen'), Boolean(panel(el, 'glance')), row.className, el.shadowRoot.activeElement]).toEqual([null, true, 'kv-row kv-focus', row]);
    });

    test('SHOW-146 with nothing picked, the day at a glance: one line, the places fully staffed, a link to Coverage today while it is shown (D155)', async () => {
        const data = withMessages([draft('m1', 't-ana'), draft('m2', 't-cara', { status: 'failed', result: 'Bounced.' })]);
        Object.assign(data, { absences: [absent('t-ben', '09:00', '11:00')], covers: [{ id: 'c1', teacherId: 't-cara', roomId: 'r-pre', date: MONDAY, start: '13:00', end: '14:00' }] });
        const el = render(data);
        const glance = panel(el, 'glance');
        expect(glance.querySelector('h2').textContent).toBe('Today at a glance');
        const lines = [...glance.querySelectorAll('li > *')];
        // Only the places: who is absent or covering and the messages are their own groups' (D155).
        expect(lines.map((l) => [l.dataset.glance, l.textContent, l.tagName, l.className, l.dataset.to])).toEqual([
            ['rooms', '1 of 2 rooms fully staffed', 'BUTTON', 'kv-link kv-link_forward kv-focus', 'coverage']
        ]);
        const scrolled = jest.fn();
        Element.prototype.scrollIntoView = scrolled;
        lines[0].click();
        expect([el.shadowRoot.activeElement, el.shadowRoot.activeElement?.tagName]).toEqual([el.shadowRoot.querySelector('.middle [data-heading="coverage"]'), 'H2']);
        expect(scrolled).toHaveBeenCalledTimes(1);
        delete Element.prototype.scrollIntoView;
        // None short: Coverage today isn't drawn, so the line is words, not a link.
        const fine = render(smallCenter());
        expect([...panel(fine, 'glance').querySelectorAll('li > *')].map((l) => [l.tagName, l.textContent, l.dataset.to])).toEqual([['SPAN', '2 of 2 rooms fully staffed', undefined]]);
        // Setting up: zeros, the card keeping its shape.
        const none = render(smallCenter({ rooms: [], teachers: [] }));
        expect([...panel(none, 'glance').querySelectorAll('li > *')].map((l) => l.textContent)).toEqual(['No rooms open today']);
        // A closed day lists no coverage, so the line is words, not a link.
        const closed = render(smallCenter({ words: { teacher: 'educator', absent: 'away' } }), '2026-12-12');
        expect([...panel(closed, 'glance').querySelectorAll('li > *')].map((l) => [l.tagName, l.textContent])).toEqual([['SPAN', 'No rooms open today']]);
        // The quiet line under a link is in the link's name, so said once; under words, it is read.
        const { programCenter } = require('kvell-test/testCenters');
        const mixed = render(programCenter());
        const first = panel(mixed, 'glance').querySelector('li');
        expect([first.querySelector('button').textContent, first.querySelector('button').getAttribute('aria-label'), first.querySelector('.sub').textContent, first.querySelector('.sub').getAttribute('aria-hidden')])
            .toEqual(['2 of 3 fully staffed', '2 of 3 fully staffed, rooms and special programs', 'Rooms and special programs', 'true']);
        const css = require('fs').readFileSync(require('path').join(__dirname, '..', '..', 'kvellStyles', 'kvellStyles.css'), 'utf8');
        expect([first.parentElement.className, css.match(/\.kv-lines > li \{\s*display: grid;\s*justify-items: start;/) !== null]).toEqual(['kv-lines', true]);
        // Not loaded yet: said so.
        const loading = render(smallCenter({ range: { from: '2026-12-20', to: '2026-12-31' } }));
        expect(panel(loading, 'glance').querySelector('li').textContent).toBe('Loading…');
    });

    test('SHOW-146 the glance counts as Coverage today counts: special programs with the rooms, a place that can\'t be worked out said apart', () => {
        const { roundUp } = require('c/kvellRoundUp');
        const { programCenter, SATURDAY } = require('kvell-test/testCenters');
        const line = (data, today = MONDAY, key = 'rooms') => roundUp({ data, today }).glance.find((g) => g.key === key);
        const said = (g) => [g.text, g.sub ?? '', g.label ?? ''];
        // Monday: two rooms and the after-school club, which no one covers, so it is short (Coverage today "· 1 special program").
        // Rooms and programs together make a long line: the link stays short, what it counts said quietly under it.
        const club = programCenter();
        expect([roundUp({ data: club, today: MONDAY }).shortSaid, ...said(line(club)), line(club).to]).toEqual([
            '1 special program', '2 of 3 fully staffed', 'Rooms and special programs', '2 of 3 fully staffed, rooms and special programs', 'coverage'
        ]);
        // Saturday: the center closed, the gym running short.
        expect(said(line(programCenter(), SATURDAY))).toEqual(['0 of 1 special program fully staffed', '', '']);
        // A room whose ratio can't be used is neither fully staffed nor short: said apart, with its noun.
        const bad = smallCenter({ ageGroups: smallCenter().ageGroups.map((g) => (g.id === 'pre' ? { ...g, childrenPerTeacher: 0 } : g)), absences: [absent('t-ben', '09:00', '11:00')] });
        expect(said(line(bad))).toEqual(['0 of 1 room fully staffed', '1 room not known', '0 of 1 room fully staffed, 1 room not known']);
        const allBad = smallCenter({ ageGroups: smallCenter().ageGroups.map((g) => ({ ...g, childrenPerTeacher: 0 })) });
        expect(said(line(allBad))).toEqual(['2 rooms not known', '', '']);
        const badClub = programCenter({ programs: programCenter().programs.map((pr) => (pr.id === 'p-club' ? { ...pr, childCount: -1 } : pr)) });
        expect(said(line(badClub))).toEqual(['2 of 2 rooms fully staffed', '1 special program not known', '2 of 2 rooms fully staffed, 1 special program not known']);
        // A room Coverage today lists (here a cover in it during its teacher's absence) counts as short even when its need
        // can't be worked out, as Coverage today counts it.
        const listed = smallCenter({
            ageGroups: smallCenter().ageGroups.map((g) => (g.id === 'pre' ? { ...g, childrenPerTeacher: 0 } : g)),
            absences: [absent('t-cara', '09:00', '11:00')],
            covers: [{ id: 'c1', teacherId: 't-cara', roomId: 'r-pre', date: MONDAY, start: '09:00', end: '10:00' }]
        });
        const listedView = roundUp({ data: listed, today: MONDAY });
        expect([listedView.shortSaid, listedView.setup.some((r) => r.id === 'unknown-r-pre'), said(line(listed))]).toEqual(['1 room', true, ['1 of 2 rooms fully staffed', '', '']]);
        // One line only (D155): no count of who is absent or covering, or of the messages.
        expect(roundUp({ data: listed, today: MONDAY }).glance.map((g) => g.key)).toEqual(['rooms']);
    });

    test('SHOW-148 coming up: who is out on the next open day and the next 7 days, as Absent today counts them, and the next special day, each opening its day; never a reason', async () => {
        const WED = '2026-12-09';
        // Every teacher works every weekday as on Monday, except Ana, who works Mondays and Wednesdays only.
        const everyDay = (extra = {}) => {
            const data = smallCenter(extra);
            data.usualBlocks = data.usualBlocks.flatMap((b) => [1, 2, 3, 4, 5].filter((d) => b.teacherId !== 't-ana' || d === 1 || d === 3).map((weekday) => ({ ...b, id: `${b.id}-${weekday}`, weekday })));
            return data;
        };
        const data = everyDay({
            absences: [
                absent('t-ben', null, null, { date: TUESDAY, reason: 'PRIVATE-REASON' }),
                absent('t-cara', '13:00', '14:00', { date: TUESDAY }),
                absent('t-cara', '09:00', '11:00', { date: TUESDAY }),
                absent('t-dov', '06:00', '08:00', { date: TUESDAY }),
                // Time off accepted for the whole week records every open day (LEAVE-11): Ana only works Wednesday of these.
                ...[TUESDAY, WED, '2026-12-10'].map((date) => absent('t-ana', null, null, { date })),
                absent('t-dov', null, null, { date: '2026-12-10' }),
                absent('t-ben', null, null, { date: '2026-12-12' }), // a Saturday: closed
                absent('t-cara', null, null, { date: '2026-12-14' }),
                absent('t-cara', null, null, { date: '2026-12-15' }),
                absent('t-gone', null, null, { date: WED }),
                absent('t-ben', '09:00', '10:00')
            ]
        });
        data.teachers = [...data.teachers, { id: 't-gone', name: 'Gone Away', role: 'assistant', active: false }];
        data.usualBlocks = [...data.usualBlocks, { id: 'b-gone', teacherId: 't-gone', kind: 'room', roomId: 'r-pre', weekday: 3, start: '07:00', end: '18:00' }];
        data.center = { ...data.center, specialDays: [{ id: 's1', date: '2026-12-01', label: 'Old day', closed: true }, { id: 's2', date: '2026-12-11', label: 'Family night', closed: false, openTime: '07:00', closeTime: '20:00' }] };
        const el = render(data);
        const soon = panel(el, 'coming-up');
        expect([soon.querySelector('h2').textContent, [...soon.querySelectorAll('h3')].map((h) => h.textContent)]).toEqual(['Coming up', ['Tomorrow', 'Next 7 days', 'Next special day']]);
        const texts = (key, of = soon) => [...of.querySelectorAll(`[data-soon="${key}"] button[data-date]`)].map((b) => [b.textContent, b.dataset.date]);
        // Times trimmed to the day's hours (Dov's 6 AM start to the 7 AM opening), in order of the day.
        expect(texts('tomorrow')).toEqual([
            ['Ben Sample, Whole day', TUESDAY],
            ['Cara Float, 9:00 AM to 11:00 AM and 1:00 PM to 2:00 PM', TUESDAY],
            ['Dov Test, 7:00 AM to 8:00 AM', TUESDAY]
        ]);
        expect(soon.querySelector('[data-soon="tomorrow"] button').className).toBe('kv-link kv-link_forward kv-focus');
        // Ana only on the day she works; the closed Saturday and the 8th day after today left out.
        expect(texts('later')).toEqual([
            ['Ana Example, Wed, Dec 9', WED],
            ['Dov Test, Thu, Dec 10', '2026-12-10'],
            ['Cara Float, Mon, Dec 14', '2026-12-14']
        ]);
        const special = soon.querySelector('[data-soon="special"]');
        expect([special.textContent, special.dataset.date]).toEqual(['Family night, Fri, Dec 11', '2026-12-11']);
        expect(soon.textContent).not.toMatch(/PRIVATE-REASON|Gone Away|Old day/);
        const days = opened(el);
        soon.querySelector('[data-soon="tomorrow"] button').click();
        special.click();
        expect(days.mock.calls.map((c) => c[0].detail)).toEqual([{ date: TUESDAY }, { date: '2026-12-11' }]);
        // On a Friday the next open day is Monday, named; the next 7 days run to the next Friday.
        const friday = render(data, '2026-12-11');
        const fri = panel(friday, 'coming-up');
        expect([fri.querySelector('h3').textContent, texts('tomorrow', fri), texts('later', fri)]).toEqual(['Mon, Dec 14', [['Cara Float, Whole day', '2026-12-14']], [['Cara Float, Tue, Dec 15', '2026-12-15']]]);
        // Nothing coming up: each part says so; a closed special day says so.
        const quiet = render(everyDay({ center: { ...smallCenter().center, specialDays: [{ id: 's', date: '2026-12-25', label: ' ', closed: true }] } }));
        expect([...panel(quiet, 'coming-up').querySelectorAll('[data-soon]')].map((p) => p.textContent)).toEqual(['No one absent.', 'No one else absent in the next 7 days.', '(no name), Fri, Dec 25, closed']);
        expect(panel(render(smallCenter()), 'coming-up').querySelector('[data-soon="special"]').textContent).toBe('None in the next month.');
        // No open day in the month held.
        const never = render({ ...smallCenter(), center: { ...smallCenter().center, openWeekdays: [] } });
        expect([never.shadowRoot.querySelector('[data-panel="coming-up"] h3').textContent, never.shadowRoot.querySelector('[data-soon="tomorrow"]').textContent]).toEqual(['Next open day', 'Not in the next month.']);
        // An absence whose times can't be read counts for nothing, as in the rules; one with only an end
        // counts as the whole shift it falls in, Dov's 7:00 to 18:00 (R39, D174).
        const odd = render(everyDay({ absences: [absent('t-ben', 'soon', '10:00', { date: TUESDAY }), absent('t-dov', null, '10:00', { date: TUESDAY })] }));
        expect(texts('tomorrow', panel(odd, 'coming-up'))).toEqual([['Dov Test, 7:00 AM to 6:00 PM', TUESDAY]]);
        // More than five later: the rest on Time off.
        const busy = everyDay({ absences: ['t-ben', 't-cara', 't-dov'].flatMap((id) => [WED, '2026-12-10', '2026-12-11'].map((date) => absent(id, null, null, { date }))) });
        const many = render(busy);
        const more = panel(many, 'coming-up').querySelector('[data-action="more-time-off"]');
        expect([panel(many, 'coming-up').querySelectorAll('[data-soon="later"] button[data-date]').length, more.textContent]).toEqual([5, '4 more in Time off']);
        const went = jest.fn();
        many.addEventListener('navigate', went);
        more.click();
        expect(went.mock.calls[0][0].detail).toEqual({ screen: 'leave' });
        // ACT-2: days not held yet aren't shown as empty.
        const notHeld = render(smallCenter({ range: { from: '2026-12-01', to: TUESDAY } }));
        expect(panel(notHeld, 'coming-up').textContent).toBe('Coming upLoading…');
    });

    test('SETUP-94 SETUP-76 two choices with no label on screen, All rooms first; each prints as chosen', async () => {
        const print = jest.fn();
        window.print = print;
        const el = render(smallCenter({ absences: [absent('t-ben', '09:00', '11:00')] }));
        const plan = panel(el, 'plan');
        const fieldset = plan.querySelector('fieldset');
        expect([fieldset.className, fieldset.querySelector('legend').textContent, fieldset.querySelector('legend').className, fieldset.disabled]).toEqual(['kv-fieldset plan-which', 'Which plan', 'sr', false]);
        expect(plan.textContent).not.toMatch(/What to print|Only rooms|Copy/);
        const radios = () => [...plan.querySelectorAll('input[type="radio"]')];
        expect(radios().map((r) => [r.value, r.checked, r.className, r.name, r.parentElement.className, r.nextElementSibling.textContent])).toEqual([
            ['all', true, 'kv-focus', 'plan-which', 'kv-check', 'All rooms'],
            ['summary', false, 'kv-focus', 'plan-which', 'kv-check', 'Daily summary']
        ]);
        const button = () => plan.querySelector('[data-action="print"]');
        button().click();
        await flush();
        const drawn = el.shadowRoot.querySelector('c-kvell-print-plan');
        expect([drawn.which, drawn.shadowRoot.querySelectorAll('section.room').length]).toEqual(['all', 2]);
        window.dispatchEvent(new Event('afterprint'));
        await flush();
        radios()[1].checked = true;
        radios()[1].dispatchEvent(new CustomEvent('change'));
        await flush();
        expect([radios().map((r) => r.checked), button().textContent, plan.querySelector('[id^="plan-hint"]').textContent]).toEqual([[false, true], 'Print', 'The day on one page.']);
        button().click();
        await flush();
        expect(el.shadowRoot.querySelector('c-kvell-print-plan').which).toBe('summary');
        expect(print).toHaveBeenCalledTimes(2);
        window.dispatchEvent(new Event('afterprint'));
        // A closed day: no choices and no actions, only that there is nothing to print, email or text (SHOW-111).
        const closed = render(smallCenter(), '2026-12-12');
        expect([panel(closed, 'plan').querySelector('fieldset'), panel(closed, 'plan').querySelector('[data-note="nothing-to-print"]').textContent]).toEqual([null, 'No plan today.']);
    });
});

describe('home on a phone', () => {
    function renderPhone(data, today = MONDAY) {
        const el = createElement('c-kvell-home', { is: KvellHome });
        el.phone = true;
        el.data = data;
        el.today = today;
        document.body.appendChild(el);
        return el;
    }
    const blocks = (el) => [...el.shadowRoot.querySelectorAll('.middle > [data-group]')].map((g) => g.dataset.group);
    const busy = () =>
        smallCenter({
            absences: [absent('t-ben', '09:00', '11:00')],
            requests: [{ id: 'q1', teacherId: 't-dov', status: 'new', kind: 'sick', startDate: TUESDAY, text: 'PRIVATE-MESSAGE' }],
            messages: [{ id: 'm1', teacherId: 't-ana', date: MONDAY, status: 'draft' }, { id: 'm2', teacherId: 't-cara', date: MONDAY, status: 'draft' }, { id: 'm3', status: 'sent' },
                { id: 'm4', teacherId: 't-dov', date: MONDAY, status: 'failed', result: 'Bounced.' }]
        });

    test('SHOW-69 SHOW-157 what needs the admin now comes first: Record absence, the rooms under, the messages waiting or failed, then requests, who is out and updates, each only when it holds something', async () => {
        const el = renderPhone({ ...busy(), covers: [{ id: 'c1', teacherId: 't-cara', roomId: 'r-pre', date: MONDAY, start: '13:00', end: '14:00' }] });
        expect(el.shadowRoot.querySelector('.home').className).toBe('home kv-enter');
        expect(blocks(el)).toEqual(['coverage', 'messages', 'requests', 'out', 'updates']);
        const messages = group(el, 'messages');
        // The same group as on a wide screen (U8), each row with its link under it (U3).
        expect([messages.querySelector('h2').textContent, messages.querySelector('h2').getAttribute('aria-label')]).toEqual(['Messages · 2 to send, 1 failed', 'Messages, 2 to send, 1 failed']);
        expect([...messages.querySelectorAll('.row-actions button')].map((b) => [b.textContent, b.className, b.getAttribute('aria-label')])).toEqual([
            ['Review and send', 'kv-button kv-button_secondary kv-focus full-width', 'Review and send, Ana Example'],
            ['Review and send', 'kv-button kv-button_secondary kv-focus full-width', 'Review and send, Cara Float'],
            ['Open in To send', 'kv-link kv-link_forward kv-focus', 'Open in To send, Dov Test: failed to send']
        ]);
        // The chosen item's card is not shown; today's plan keeps print, email and text, the messages being up top.
        expect([panel(el, 'chosen'), [...panel(el, 'plan').querySelectorAll('[data-action]')].map((b) => b.dataset.action)]).toEqual([null, ['print', 'email', 'text']]);
        expect(el.shadowRoot.innerHTML).not.toContain('PRIVATE-MESSAGE');
        const went = jest.fn();
        el.addEventListener('navigate', went);
        messages.querySelector('[data-action="failed"]').click();
        expect(went.mock.calls.map((c) => c[0].detail)).toEqual([{ screen: 'tosend', messageId: 'm4' }]);
        // Review and send opens the message's own card (MSG-43), in the column under the list.
        messages.querySelector('[data-action="review"]').click();
        await flushTask();
        expect([card(el).single, inCard(el, 'h2').textContent]).toEqual(['m1', 'Ana Example']);
        // One message is said as one; with none waiting or failed there is no block.
        const one = renderPhone({ ...busy(), messages: [{ id: 'm1', status: 'draft' }], words: { message: 'note', messages: 'notes' } });
        expect([group(one, 'messages').querySelector('h2').textContent, group(one, 'messages').querySelector('b').textContent]).toEqual(['Notes · 1 to send', '(no name)']);
        expect(blocks(renderPhone(smallCenter()))).toEqual([]);
        expect(blocks(renderPhone({ ...smallCenter(), messages: undefined }))).not.toContain('messages');
    });

    test('SHOW-69 each item shows its actions under it: Assign cover a full-width outlined button, going elsewhere a link, each named with its item', () => {
        const el = renderPhone(busy());
        const item = group(el, 'coverage').querySelector('[data-item]');
        expect([item.dataset.item, item.querySelector('.kv-row').className, item.querySelector('.mark').className]).toEqual(['under-r-tod', 'kv-row kv-row_still', 'mark kv-mark-under']);
        expect([...item.querySelectorAll('.row-actions button')].map((b) => [b.textContent, b.className, b.getAttribute('aria-label')])).toEqual([
            ['Assign cover', 'kv-button kv-button_secondary kv-focus full-width', 'Assign cover, Toddlers'],
            ['Open in Coverage', 'kv-link kv-link_forward kv-focus', 'Open in Coverage, Toddlers']
        ]);
        expect(item.querySelector('.row-actions').getAttribute('aria-label')).toBe('Toddlers');
        const request = group(el, 'requests').querySelector('[data-item]');
        expect([...request.querySelectorAll('.row-actions button')].map((b) => [b.textContent, b.className])).toEqual([['Open in Time off', 'kv-link kv-link_forward kv-focus']]);
        // Assign cover asks for the day with that stretch (the frame opens it as a sheet on a phone, SHOW-70).
        const opened = jest.fn();
        el.addEventListener('openday', opened);
        item.querySelector('[data-action="assign"]').click();
        expect(opened.mock.calls[0][0].detail).toEqual({ date: MONDAY, roomId: 'r-tod', start: '09:00', end: '11:00' });
        const went = jest.fn();
        el.addEventListener('navigate', went);
        request.querySelector('[data-action="request"]').click();
        expect(went.mock.calls[0][0].detail).toEqual({ screen: 'leave', requestId: 'q1' });
        // No setup group: setup needs are on the screen that fixes them (SHOW-158).
        expect(group(el, 'setup')).toBeNull();
    });

    test('SHOW-70 focus can be put back on a room\'s Assign cover, or its row on a wide screen, and says when the room is gone', async () => {
        const el = renderPhone(busy());
        expect(el.focusAssign('r-tod')).toBe(true);
        expect(el.shadowRoot.activeElement).toBe(el.shadowRoot.querySelector('[data-action="assign"][data-room-id="r-tod"]'));
        expect(el.focusAssign('r-pre')).toBe(false);
        // On a wide screen: the chosen room's Assign cover, else the room's row.
        const wide = render(smallCenter({ absences: [absent('t-ben', '09:00', '11:00'), absent('t-dov', '13:00', '14:00')] }));
        expect(wide.focusAssign('r-tod')).toBe(true);
        expect(wide.shadowRoot.activeElement).toBe(wide.shadowRoot.querySelector('.kv-row[data-id="under-r-tod"]'));
        wide.shadowRoot.querySelector('.kv-row[data-id="under-r-tod"]').click();
        await flush();
        expect(wide.focusAssign('r-tod')).toBe(true);
        expect(wide.shadowRoot.activeElement.dataset.action).toBe('assign');
        expect(wide.focusAssign('r-pre')).toBe(true);
        expect(wide.shadowRoot.activeElement).toBe(wide.shadowRoot.querySelector('.kv-row[data-id="under-r-pre"]'));
    });

    test('SHOW-71 the phone layout: one column, the actions a thumb\'s height, the house breakpoints', () => {
        const css = require('fs').readFileSync(require('path').join(__dirname, '..', 'kvellHome.css'), 'utf8');
        expect(css).toMatch(/@media \(max-width: 599\.98px\) \{\s*\.home \{/);
        expect(css).not.toMatch(/max-width: 1180px/);
        expect(css).toMatch(/\.full-width \{\s*width: 100%;/);
    });
});

describe('SETUP-104 Set up Kvell on Today', () => {
    const emptyCenter = () => ({
        center: { id: 'ctr', name: 'New Center', openTime: '07:00', closeTime: '18:00', openWeekdays: [1, 2, 3, 4, 5], timeZone: 'America/New_York', specialDays: [] },
        ageGroups: [], rooms: [], teachers: [], usualBlocks: [], absences: [], covers: []
    });
    const firstIn = (el) => el.shadowRoot.querySelector('.middle').firstElementChild;

    test('SETUP-104 it heads what needs attention, wide and on a phone, with the day still there beside it; passing on its saves and links', async () => {
        for (const phone of [false, true]) {
            const el = mount('c-kvell-home', KvellHome, { data: emptyCenter(), today: MONDAY, phone, locations: [{ id: 'ctr', name: 'New Center' }] });
            await flush();
            expect([phone, firstIn(el).tagName.toLowerCase()]).toEqual([phone, 'c-kvell-setup-items']);
            expect(firstIn(el).data).toBe(el.data);
            expect(firstIn(el).locations).toEqual([{ id: 'ctr', name: 'New Center' }]);
            expect(panel(el, 'plan')).not.toBeNull();
            const heard = jest.fn();
            el.addEventListener('save', heard);
            el.addEventListener('navigate', heard);
            firstIn(el).dispatchEvent(new CustomEvent('save', { detail: { change: { token: 'setupDone-9' } } }));
            firstIn(el).dispatchEvent(new CustomEvent('navigate', { detail: { screen: 'rooms' } }));
            expect(heard.mock.calls.map((c) => c[0].detail)).toEqual([{ change: { token: 'setupDone-9' } }, { screen: 'rooms' }]);
            resetPage();
        }
        const done = render(smallCenter());
        expect(done.shadowRoot.querySelector('c-kvell-setup-items')).toBeNull();
    });

    test('SETUP-106 SHOW-157 once the last item is marked done and the card goes, Today says Kvell is set up and focus moves to its first heading, or to "Nothing needs you right now."', async () => {
        const data = smallCenter();
        data.center = { ...data.center, id: 'ctr', setupDone: ['center', 'ageGroups', 'rooms'] };
        const el = render(data);
        await flush();
        const card = el.shadowRoot.querySelector('c-kvell-setup-items');
        const text = 'Teachers and their week marked done. Kvell is set up; everything is in Setup now.';
        card.dispatchEvent(new CustomEvent('finished', { detail: { text } }));
        el.data = { ...data, center: { ...data.center, setupDone: ['center', 'ageGroups', 'rooms', 'teachers'] } };
        await flush();
        expect(el.shadowRoot.querySelector('c-kvell-setup-items')).toBeNull();
        const status = el.shadowRoot.querySelector('[data-note="message-status"]');
        expect([status.textContent, status.getAttribute('role')]).toEqual([text, 'status']);
        // Nothing else needs the admin: no heading, so the one line saying so.
        expect([el.shadowRoot.querySelector('[data-heading]'), el.shadowRoot.activeElement]).toEqual([null, el.shadowRoot.querySelector('[data-note="all-clear"]')]);
    });
});
