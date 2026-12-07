import { createElement } from 'lwc';
import KvellHome from 'c/kvellHome';
import { smallCenter, leadCenter, MONDAY, TUESDAY } from '../../../../../../preview/testCenters';

function render(data, today = MONDAY) {
    const el = createElement('c-kvell-home', { is: KvellHome });
    el.data = data;
    el.today = today;
    document.body.appendChild(el);
    return el;
}

const group = (el, key) => el.shadowRoot.querySelector(`[data-group="${key}"]`);
const panel = (el, key) => el.shadowRoot.querySelector(`[data-panel="${key}"]`);
const tag = (row) => row.querySelector('.kv-tag')?.textContent ?? '';
const rowsOf = (el, key) => [...group(el, key).querySelectorAll('.kv-row')];
const absent = (teacherId, start, end, extra = {}) => ({ id: `a-${teacherId}-${start}`, teacherId, date: MONDAY, start, end, ...extra });
const flush = () => Promise.resolve();
const opened = (el) => {
    const handler = jest.fn();
    el.addEventListener('openday', handler);
    return handler;
};

afterEach(() => {
    while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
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
        expect([title.textContent, title.querySelector('[aria-hidden]').textContent, title.getAttribute('aria-label')]).toEqual(['Coverage today· 2 rooms', '· 2 rooms', 'Coverage today, 2 rooms to look at']);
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

    test('SHOW-17 with only accepted or set-aside requests, the group says there are none new', () => {
        const el = render(smallCenter({ requests: [{ id: 'q3', status: 'accepted' }, { id: 'q4', status: 'setAside' }] }));
        // An empty group is one line: its title and what that means, with no count (U24).
        const head = group(el, 'requests').querySelector('.kv-list-head');
        expect([rowsOf(el, 'requests'), head.querySelector('h2').textContent, head.querySelector('.empty').textContent, group(el, 'requests').querySelector('[aria-hidden]')])
            .toEqual([[], 'Time off requests', 'No new requests.', null]);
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

    test('SHOW-21 U7 Today\'s count is its rooms under and setup needs; requests are counted beside Time off, not again here', () => {
        const { roundUp } = require('c/kvellRoundUp');
        const data = smallCenter({ absences: [absent('t-ben', '09:00', '10:00'), absent('t-ben', '15:00', '16:00')],
            ageGroups: [...smallCenter().ageGroups, { id: 'bad', name: 'Mixed', childrenPerTeacher: 0 }],
            requests: [{ id: 'q1', teacherId: 't-ana', status: 'new', kind: 'sick', startDate: TUESDAY }, { id: 'q2', teacherId: 't-ben', status: 'new', kind: 'sick', startDate: TUESDAY }] });
        const view = roundUp({ data, today: MONDAY });
        expect([view.needs, view.requestsWaiting]).toEqual([2, 2]);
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

    test('SHOW-17 SHOW-110 nothing is chosen until the admin chooses; the chosen item is shaded with a full outline, its actions on the right above Record absence; again or Escape puts it back (D72, D73, D102)', async () => {
        const el = render(leadCenter({ absences: [absent('t-ben', '09:00', '11:00'), absent('t-ana', '10:00', '10:30')],
            requests: [{ id: 'q1', teacherId: 't-ana', status: 'new', kind: 'sick', startDate: TUESDAY }] }));
        const rows = rowsOf(el, 'coverage');
        const right = () => [...el.shadowRoot.querySelector('.right').children].map((c) => c.dataset.group ?? c.dataset.panel);
        // D102: Today opens with no item shaded and no chosen item's card: only Record absence and Today's plan.
        expect([rows[0].className, rows[0].getAttribute('aria-pressed'), panel(el, 'chosen'), el.shadowRoot.querySelectorAll('.kv-selected').length]).toEqual(['kv-row kv-focus', 'false', null, 0]);
        expect(right()).toEqual(['absence', 'plan']);
        rows[0].click();
        await flush();
        expect([rows[0].className, rows[0].getAttribute('aria-pressed')]).toEqual(['kv-row kv-focus kv-selected', 'true']);
        expect(right()).toEqual(['chosen', 'absence', 'plan']);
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
        expect(shared).toMatch(/\.kv-selected \{\s*background-color: var\(--kv-blue-tint\);\s*box-shadow: inset 0 0 0 2px var\(--kv-blue\);/);
    });

    test('SHOW-17 setup needs: an unknown need, a room with no lead on its usual schedule, an unusable ratio; each opens the screen where it is fixed', async () => {
        const data = leadCenter();
        data.rooms = data.rooms.map((r) => (r.id === 'r-pre' ? { ...r, childCount: -1 } : r));
        data.usualBlocks = data.usualBlocks.filter((b) => b.teacherId !== 't-ana');
        data.ageGroups = [...data.ageGroups, { id: 'bad', name: 'Mixed', childrenPerTeacher: 0 }];
        const el = render(data);
        expect(rowsOf(el, 'setup').map((r) => [r.querySelector('b').textContent, r.querySelector('.kv-row-what span').textContent])).toEqual([
            ['Pre-K', "Its need can't be worked out: the child count needs fixing"],
            ['Toddlers', 'No lead on its usual schedule today'],
            ['Mixed', "Its ratio isn't usable: children per teacher must be 1 or more"]
        ]);
        const went = jest.fn();
        el.addEventListener('navigate', went);
        const actionsOf = async (i) => {
            rowsOf(el, 'setup')[i].click();
            await flush();
            return [...panel(el, 'chosen').querySelectorAll('button')].map((b) => [b.textContent, b.disabled, b.dataset.screen]);
        };
        expect(await actionsOf(0)).toEqual([['Fix it in Rooms', false, 'rooms'], ['Open in Coverage', false, undefined]]);
        panel(el, 'chosen').querySelector('[data-action="rooms"]').click();
        expect(await actionsOf(1)).toEqual([['Change a usual schedule in Teachers', false, 'teachers'], ['Open in Coverage', false, undefined]]);
        panel(el, 'chosen').querySelector('[data-action="teachers"]').click();
        expect(await actionsOf(2)).toEqual([['Fix it in Rooms', false, 'rooms']]);
        panel(el, 'chosen').querySelector('[data-action="rooms"]').click();
        // Rooms opens with the room or age group to fix chosen.
        expect(went.mock.calls.map((c) => c[0].detail)).toEqual([{ screen: 'rooms', roomId: 'r-pre' }, { screen: 'teachers' }, { screen: 'rooms', ageGroupId: 'bad' }]);
        expect(panel(el, 'chosen').textContent).not.toMatch(/built/);
    });

    test('SHOW-17 a room with no age group, or one not on the list, says so, in the center\'s words, and opens Rooms; a renamed usual schedule reads with its article', async () => {
        const data = leadCenter({ words: { ageGroup: 'age band', usualSchedule: 'usual week' } });
        data.rooms = data.rooms.map((r) => (r.id === 'r-pre' ? { ...r, ageGroupIds: undefined } : r.id === 'r-tod' ? { ...r, ageGroupIds: ['gone'] } : r));
        data.usualBlocks = data.usualBlocks.filter((b) => b.teacherId !== 't-ana');
        const el = render(data);
        const rows = rowsOf(el, 'setup').map((r) => [r.querySelector('b').textContent, r.querySelector('.kv-row-what span').textContent]);
        expect(rows.filter(([, d]) => /worked out/.test(d))).toEqual([
            ['Toddlers', "Its need can't be worked out: its age band isn't on the list; choose another"],
            ['Pre-K', "Its need can't be worked out: it has no age band; choose its age band"]
        ]);
        rowsOf(el, 'setup')[0].click();
        await flush();
        expect(panel(el, 'chosen').querySelector('[data-action="rooms"]').dataset.roomId).toBe('r-tod');
        // An age group that exists but whose ratio can't be used still says the ratio needs fixing.
        const bad = leadCenter({ words: { usualSchedule: 'agreed week' } });
        bad.ageGroups = bad.ageGroups.map((g) => (g.id === 'pre' ? { ...g, childrenPerTeacher: 0 } : g));
        bad.usualBlocks = bad.usualBlocks.filter((b) => b.teacherId !== 't-ana');
        const badEl = render(bad);
        const details = rowsOf(badEl, 'setup').map((r) => r.querySelector('.kv-row-what span').textContent);
        expect(details).toContain("Its need can't be worked out: the ratio needs fixing");
        const leadRow = rowsOf(badEl, 'setup').find((r) => /^No lead/.test(r.querySelector('.kv-row-what span').textContent));
        leadRow.click();
        await flush();
        expect(panel(badEl, 'chosen').querySelector('[data-action="teachers"]').textContent).toBe('Change an agreed week in Teachers');
    });

    test('SHOW-2 SHOW-17 a renamed age group is never given an "a" or "an" guessed from its spelling', () => {
        const data = smallCenter({ words: { ageGroup: 'hour group' } });
        data.rooms = data.rooms.map((r) => (r.id === 'r-pre' ? { ...r, ageGroupIds: [] } : r));
        const el = render(data);
        expect(el.shadowRoot.textContent).toMatch(/it has no hour group; choose its hour group/);
        expect(el.shadowRoot.textContent).not.toMatch(/a hour group/);
    });

    test('SHOW-17 a cover during its teacher\'s absence is listed under coverage today: it fills nothing (R3)', async () => {
        const data = smallCenter({
            absences: [absent('t-cara', '09:00', '11:00', { reason: 'PRIVATE-REASON' })],
            covers: [{ id: 'c1', teacherId: 't-cara', roomId: 'r-pre', date: MONDAY, start: '09:00', end: '10:00' }]
        });
        const el = render(data);
        const row = rowsOf(el, 'coverage').find((r) => r.querySelector('b').textContent === 'Cara Float');
        expect([row.querySelector('.kv-row-what span').textContent, tag(row), row.querySelector('.mark').className])
            .toEqual(['Covering Pre-K, 9:00 AM to 10:00 AM, while absent: it fills nothing', '', 'mark kv-mark-cover']);
        row.click();
        await flush();
        expect([...panel(el, 'chosen').querySelectorAll('button')].map((b) => b.textContent)).toEqual(['Open in Coverage']);
        expect(el.shadowRoot.innerHTML).not.toContain('PRIVATE-REASON');
        // The day summary keeps to rooms under and covers.
        const writeText = jest.fn().mockResolvedValue();
        Object.assign(navigator, { clipboard: { writeText } });
        panel(el, 'plan').querySelector('[data-action="copy"]').click();
        await flush();
        expect(writeText.mock.calls[0][0]).not.toMatch(/fills nothing/);
        const renamed = render({ ...data, words: { covering: 'filling in', absent: 'out' } });
        expect(renamed.shadowRoot.textContent).toContain('Filling in Pre-K, 9:00 AM to 10:00 AM, while out: it fills nothing');
    });

    test('SHOW-25 the chosen item\'s actions stay in sight: a narrower column beside the list, then right under the chosen row', async () => {
        const css = require('fs').readFileSync(require('path').join(__dirname, '..', 'kvellHome.css'), 'utf8');
        expect(css).toMatch(/@media \(max-width: 1179\.98px\) \{\s*\.home \{\s*grid-template-columns: minmax\(0, 1fr\) 260px;/);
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

    test('SHOW-17 with nothing to attend to, each group says so', () => {
        const el = render(smallCenter());
        expect(group(el, 'coverage').querySelector('.empty').textContent).toBe('✓ Every room is fully staffed today.');
        expect(group(el, 'requests').querySelector('.empty').textContent).toBe('No new requests.');
        expect(group(el, 'setup').querySelector('.empty').textContent).toBe('Nothing missing.');
        expect(panel(el, 'chosen')).toBeNull();
    });

    test('SHOW-18 ACCESS-7 updates say who is absent and who is covering today, never the reason (D25)', () => {
        const data = smallCenter({
            absences: [absent('t-ben', null, null, { reason: 'PRIVATE-REASON' }), absent('t-gone', null, null)],
            covers: [{ id: 'c1', teacherId: 't-cara', roomId: 'r-tod', date: MONDAY, start: '09:00', end: '10:00' }]
        });
        data.teachers = [...data.teachers, { id: 't-gone', name: 'Gone Away', role: 'assistant', active: false }];
        const el = render(data);
        expect(rowsOf(el, 'updates').map((r) => [r.querySelector('b').textContent, r.querySelector('.kv-row-what span').textContent])).toEqual([
            ['1 teacher absent today', 'Ben Sample'],
            ['1 teacher covering today', 'Cara Float in Toddlers']
        ]);
        expect(el.shadowRoot.innerHTML).not.toContain('PRIVATE-REASON');
    });

    test('SHOW-23 today\'s plan copies a day summary of rooms under and covers, never a reason (D43); with nothing drafted, email waits', async () => {
        const writeText = jest.fn().mockResolvedValue();
        Object.assign(navigator, { clipboard: { writeText } });
        const el = render(smallCenter({ absences: [absent('t-ben', '09:00', '11:00', { reason: 'PRIVATE' })],
            covers: [{ id: 'c1', teacherId: 't-cara', roomId: 'r-pre', date: MONDAY, start: '06:00', end: '10:00' }] }));
        // U8: today's plan is print and copy only, side by side, each described by its one-line hint.
        const buttons = [...panel(el, 'plan').querySelectorAll('button')];
        expect(buttons.map((b) => [b.dataset.action, b.disabled, b.parentElement.className])).toEqual([['print', false, 'kv-actions plan-buttons'], ['copy', false, 'kv-actions plan-buttons']]);
        expect(buttons.map((b) => panel(el, 'plan').querySelector(`[id="${b.getAttribute('aria-describedby')}"]`).textContent)).toEqual([
            'Prints one page per room, with no absence reason.',
            'Copies covers and rooms under, for a message.'
        ]);
        buttons[1].click();
        await flush();
        await flush();
        expect(writeText.mock.calls[0][0]).toBe('Monday, December 7\nToddlers: 1 of 2 (1 under), 9:00 AM to 11:00 AM\nCara Float covering Pre-K, 7:00 AM to 10:00 AM');
        expect(panel(el, 'plan').querySelector('[role="status"]').textContent).toBe('Copied.');
        writeText.mockRejectedValue(new Error('blocked'));
        buttons[1].click();
        await flush();
        await flush();
        expect(panel(el, 'plan').querySelector('[role="status"]').textContent).toBe("Couldn't copy here. The summary is below; select it and copy.");
        expect(panel(el, 'plan').querySelector('textarea').value).toBe(writeText.mock.calls[0][0]);
        expect(panel(el, 'plan').querySelector('textarea').className).toBe('kv-textarea');
        // With nothing drafted or failed, the messages group is one line saying why (MSG-10).
        expect([group(el, 'messages').querySelector('h2').textContent, group(el, 'messages').querySelector('.empty').textContent]).toEqual(['Messages', 'None to check. Kvell drafts one when a change moves a teacher.']);
    });

    test('MSG-10 the messages to check are one row on Today, after the requests; choosing it shows "Check in To send", a link (U8)', async () => {
        const draft = (id, teacherId, status = 'draft') => ({ id, teacherId, date: MONDAY, status, channel: 'copy', body: 'Hi' });
        const el = render(smallCenter({ messages: [draft('m1', 't-ana'), draft('m2', 't-ana', 'draft'), draft('m3', 't-ben'), draft('m4', 't-cara', 'sent')] }));
        const went = jest.fn();
        el.addEventListener('navigate', went);
        expect([...el.shadowRoot.querySelectorAll('.middle [data-group]')].map((g) => g.dataset.group)).toEqual(['coverage', 'requests', 'messages', 'setup']);
        const messages = group(el, 'messages');
        expect([messages.querySelector('h2').textContent, messages.querySelector('h2').getAttribute('aria-label')]).toEqual(['Messages· 3 to check', 'Messages, 3 to check']);
        const [row] = rowsOf(el, 'messages');
        expect([row.querySelector('b').textContent, row.querySelector('.kv-row-what span').textContent, row.querySelector('.mark')]).toEqual(['3 messages to check', 'For Ana Example, Ben Sample', null]);
        row.click();
        await flush();
        expect(panel(el, 'chosen').querySelector('h2').textContent).toBe('3 messages to check');
        const link = panel(el, 'chosen').querySelector('[data-action="tosend"]');
        expect([link.textContent, link.className]).toEqual(['Check in To send', 'kv-link kv-link_forward kv-focus']);
        link.click();
        expect(went.mock.calls[0][0].detail).toEqual({ screen: 'tosend' });
        expect(panel(el, 'plan').querySelector('[data-action="email"]')).toBeNull();
        const one = render(smallCenter({ messages: [draft('m1', 't-ana')], words: { teacher: 'educator', message: 'note', messages: 'notes' } }));
        expect([group(one, 'messages').querySelector('h2').textContent, rowsOf(one, 'messages')[0].querySelector('b').textContent]).toEqual(['Notes· 1 to check', '1 note to check']);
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
        expect(group(el, 'messages').querySelector('h2').getAttribute('aria-label')).toBe('Messages, 1 to check, 3 failed');
        expect(rowsOf(el, 'messages').map((r) => [r.dataset.id, r.querySelector('b').textContent, r.querySelector('.kv-row-what span').textContent])).toEqual([
            ['messages-check', '1 message to check', 'For Ana Example'],
            ['message-failed-m6', '(no name): failed to send', "For Mon, Dec 7. It didn't send."],
            ['message-failed-m5', 'Ben Sample: failed to send', 'For Tue, Dec 8. Bounced.'],
            ['message-failed-m7', 'Ana Example: failed to send', "For 2026-13-40. It didn't send."]
        ]);
        rowsOf(el, 'messages')[2].click();
        await flush();
        const link = panel(el, 'chosen').querySelector('[data-action="failed"]');
        expect([link.textContent, link.className]).toEqual(['Open in To send', 'kv-link kv-link_forward kv-focus']);
        link.click();
        expect(went.mock.calls[0][0].detail).toEqual({ screen: 'tosend', messageId: 'm5' });
        const failedOnly = render(smallCenter({ messages: [{ id: 'm5', teacherId: 't-ben', date: TUESDAY, status: 'failed', result: 'Bounced.' }] }));
        expect(group(failedOnly, 'messages').querySelector('h2').textContent).toBe('Messages· 1 failed');
    });

    test('SETUP-9 Print the daily plan draws the plan, hidden on screen, then opens the browser\'s print; it is taken down after', async () => {
        const print = jest.fn();
        window.print = print;
        const el = render(smallCenter({ absences: [absent('t-ben', '09:00', '11:00', { reason: 'PRIVATE-REASON' })] }));
        expect(el.shadowRoot.querySelector('c-kvell-print-plan')).toBeNull();
        const button = panel(el, 'plan').querySelector('[data-action="print"]');
        expect([button.disabled, button.textContent]).toEqual([false, 'Print the daily plan']);
        expect(panel(el, 'plan').querySelector('[id^="print-hint"]').textContent).toBe('Prints one page per room, with no absence reason.');
        button.click();
        await flush();
        const plan = el.shadowRoot.querySelector('c-kvell-print-plan');
        expect(plan.className).toBe('print-plan');
        expect([plan.today, plan.data, plan.which]).toEqual([MONDAY, el.data, 'changed']);
        expect(print).toHaveBeenCalledTimes(1);
        // SETUP-75: by default only the room whose day changed (Ben is out of Toddlers), still one to a page.
        expect(plan.shadowRoot.querySelectorAll('section.room')).toHaveLength(1);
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

    test('SHOW-16 a closed day says so; today\'s coverage gives way while requests and setup needs stay; Loading while records load', () => {
        const closed = render(smallCenter(), '2026-12-12');
        expect(closed.shadowRoot.querySelector('.kv-notice p').textContent).toBe("Today is a closed day. The center doesn't open on Saturdays.");
        expect(group(closed, 'coverage')).toBeNull();
        expect([group(closed, 'requests').querySelector('.empty').textContent, group(closed, 'setup').querySelector('.empty').textContent]).toEqual(['No new requests.', 'Nothing missing.']);
        expect(panel(closed, 'chosen')).toBeNull();
        expect([panel(closed, 'plan').querySelector('[data-action="copy"]'), panel(closed, 'plan').querySelector('[data-action="print"]')]).toEqual([null, null]);
        const notLoaded = render({ ...smallCenter(), range: { from: TUESDAY, to: TUESDAY } });
        expect([notLoaded.shadowRoot.querySelector('.kv-notice p').textContent, notLoaded.shadowRoot.querySelector('[data-action="next-open-day"]')]).toEqual(['Loading…', null]);
        expect(group(notLoaded, 'coverage')).toBeNull();
    });

    test('SHOW-111 a closed day says so in one sentence with why, links to the next open day in Coverage, and offers nothing to print (D104)', () => {
        // A weekday the center doesn't open: the sentence, then the weekday; the link opens Monday in Coverage.
        const saturday = render(smallCenter(), '2026-12-12');
        const days = opened(saturday);
        const link = saturday.shadowRoot.querySelector('[data-action="next-open-day"]');
        expect([link.textContent, link.className]).toEqual(['Next open day', 'kv-link kv-link_forward kv-focus']);
        link.click();
        expect(days.mock.calls[0][0].detail).toEqual({ date: '2026-12-14' });
        expect(panel(saturday, 'plan').textContent).not.toMatch(/Every room|\(0\)/);
        // A special day closing the whole center: its name is why; one for some rooms only is not.
        const holiday = smallCenter({ words: { closedDay: 'no-school day' } });
        holiday.center = { ...holiday.center, specialDays: [
            { id: 's1', date: MONDAY, label: ' Snow day ', closed: true, roomIds: [] },
            { id: 's2', date: MONDAY, label: 'Snow day', closed: true },
            { id: 's3', date: MONDAY, label: 'Toddler trip', closed: true, roomIds: ['r-tod'] },
            { id: 's4', date: MONDAY, label: '  ', closed: true }
        ] };
        const snow = render(holiday);
        expect(snow.shadowRoot.querySelector('.kv-notice p').textContent).toBe('Today is a no-school day. Snow day.');
        opened(snow);
        snow.shadowRoot.querySelector('[data-action="next-open-day"]').click();
        // R34: the next open day is found as Coverage finds it (SHOW-108), past the records held:
        // whether the center opens depends only on its open weekdays and special days.
        const held = render({ ...smallCenter(), range: { from: '2026-12-12', to: '2026-12-13' } }, '2026-12-12');
        const heldDays = opened(held);
        expect(held.shadowRoot.querySelector('.kv-notice p').textContent).toBe("Today is a closed day. The center doesn't open on Saturdays.");
        held.shadowRoot.querySelector('[data-action="next-open-day"]').click();
        expect(heldDays.mock.calls[0][0].detail).toEqual({ date: '2026-12-14' });
        const { whyClosed, nextOpenDay } = require('c/coverageRules');
        // Every room closed one by one: the center isn't closed, so there is no reason to give; no open day in a year is null.
        const allRooms = smallCenter();
        allRooms.center = { ...allRooms.center, specialDays: allRooms.rooms.map((r, i) => ({ id: `x${i}`, date: MONDAY, label: 'Trip', closed: true, roomIds: [r.id] })) };
        expect(whyClosed(allRooms.center, MONDAY)).toBeNull();
        const never = smallCenter();
        never.center = { ...never.center, specialDays: [{ id: 'all', date: '2026-12-08', repeatUntil: '2027-12-31', label: 'Closed', closed: true }], openWeekdays: [2] };
        expect(nextOpenDay(never, MONDAY)).toBeNull();
    });

    test('SHOW-16 on a closed day an unusable ratio is still listed, so what is counted is what is shown', () => {
        const data = smallCenter({ ageGroups: [{ id: 'tod', name: 'Toddlers', childrenPerTeacher: 0 }] });
        const el = render(data, '2026-12-12');
        const rows = rowsOf(el, 'setup');
        expect(rows.map((r) => [r.querySelector('b').textContent, r.getAttribute('aria-pressed')])).toEqual([['Toddlers', 'false']]);
        // Every item counted (the Today count beside the screens) is a row on the home.
        const shown = el.shadowRoot.querySelectorAll('[data-group] button.kv-row').length;
        const { roundUp } = require('c/kvellRoundUp');
        expect(roundUp({ data, today: '2026-12-12' }).needs).toBe(shown);
    });

    test('SHOW-2 the home reads in the center\'s words', async () => {
        const words = { absent: 'away', rooms: 'classes', room: 'class', under: 'short', cover: 'sub', teachers: 'educators', teacher: 'educator', lead: 'head teacher' };
        const short = render(smallCenter({ words, absences: [absent('t-ben', '09:00', '11:00')] }));
        expect(rowsOf(short, 'coverage')[0].querySelector('.kv-row-what span').textContent).toBe('1 of 2 (1 short), 9:00 AM to 11:00 AM');
        expect(rowsOf(short, 'updates')[0].querySelector('b').textContent).toBe('1 educator away today');
        rowsOf(short, 'coverage')[0].click();
        await flush();
        expect(panel(short, 'chosen').querySelector('[data-action="assign"]').textContent).toBe('Assign sub');
        const plan = panel(short, 'plan');
        expect(plan.querySelector('[id^="print-hint"]').textContent).toMatch(/^Prints one page per class,/);
        expect(plan.querySelector('[id^="copy-hint"]').textContent).toBe('Copies subs and classes short, for a message.');
        expect(group(short, 'messages').querySelector('.empty').textContent).toBe('None to check. Kvell drafts one when a change moves an educator.');
        const fine = render(smallCenter({ words }));
        expect(group(fine, 'coverage').querySelector('.empty').textContent).toBe('✓ Every class is fully staffed today.');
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
        expect(rowsOf(el, 'updates')[0].querySelector('.kv-row-what span').textContent).toContain('(no name)');
        expect(rowsOf(el, 'setup').at(-1).querySelector('b').textContent).toBe('(no name)');
        const noLists = { ...smallCenter(), rooms: undefined, teachers: undefined, ageGroups: undefined };
        expect(rowsOf(render(noLists), 'setup')).toHaveLength(0);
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
        const el = render(data);
        expect(rowsOf(el, 'setup')).toHaveLength(0);
        expect(group(el, 'setup').querySelector('.empty').textContent).toBe('Nothing missing.');
    });

    test('SHOW-17 only Coverage rows start with a mark; requests, setup needs and updates start with their words (U6)', () => {
        const data = smallCenter({ absences: [absent('t-ben', '09:00', '11:00')] });
        data.requests = [{ id: 'q1', teacherId: 't-ben', status: 'new', kind: 'sick', startDate: TUESDAY, endDate: TUESDAY }];
        data.rooms = data.rooms.map((r) => (r.id === 'r-pre' ? { ...r, childCount: -1 } : r));
        const el = render(data);
        const marks = (key) => rowsOf(el, key).map((r) => Boolean(r.querySelector('.mark')));
        expect(marks('coverage').length).toBeGreaterThan(0);
        expect(marks('coverage').every(Boolean)).toBe(true);
        expect([marks('requests'), marks('setup').some(Boolean), marks('updates').some(Boolean)]).toEqual([[false], false, false]);
        expect(group(el, 'updates').querySelectorAll('.kv-row').length).toBeGreaterThan(0);
    });

    test('SHOW-17 an action that only goes to another screen or the grid is a link; the main action stays a button (U21)', async () => {
        const el = render(smallCenter({ absences: [absent('t-ben', '09:00', '11:00')] }));
        rowsOf(el, 'coverage')[0].click();
        await flush();
        const classes = () => [...panel(el, 'chosen').querySelectorAll('button')].map((b) => [b.textContent, b.className]);
        expect(classes()).toEqual([['Assign cover', 'kv-button kv-focus full-width'], ['Open in Coverage', 'kv-link kv-link_forward kv-focus']]);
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

describe('Today\'s plan: Record absence and what to print', () => {
    test('SHOW-90 Record absence heads the actions column, finding a teacher and opening Time off\'s Record absence dated today, the center\'s Sick reason handed on, never shown (U8)', () => {
        const data = smallCenter({ absences: [absent('t-ben', '09:00', '11:00')] });
        data.center = { ...data.center, absenceReasons: ['Vacation', ' sick '] };
        const el = render(data);
        const right = el.shadowRoot.querySelector('.right');
        expect([...right.children].map((c) => c.dataset.group ?? c.dataset.panel)).toEqual(['absence', 'plan']);
        const card = group(el, 'absence');
        expect([card.querySelector('h2').textContent, card.querySelector('.kv-label').textContent]).toEqual(['Record absence', 'Opens Time off with them chosen, dated today.']);
        const went = jest.fn();
        el.addEventListener('navigate', went);
        card.querySelector('c-kvell-search').dispatchEvent(new CustomEvent('choose', { detail: { kind: 'teacher', id: 't-ben' } }));
        expect(went.mock.calls[0][0].detail).toEqual({ screen: 'leave', recordAbsence: { date: MONDAY, reason: 'sick', teacherId: 't-ben' } });
        expect(el.shadowRoot.textContent).not.toMatch(/sick/i);
        expect(panel(el, 'plan').querySelector('[data-action="absence"]')).toBeNull();
        const plain = render(smallCenter({ words: { absence: 'out day' } }));
        const other = jest.fn();
        plain.addEventListener('navigate', other);
        group(plain, 'absence').querySelector('c-kvell-search').dispatchEvent(new CustomEvent('choose', { detail: { kind: 'teacher', id: 't-ana' } }));
        expect([group(plain, 'absence').querySelector('h2').textContent, other.mock.calls[0][0].detail.recordAbsence.reason]).toEqual(['Record out day', '']);
    });

    test('SETUP-75 SETUP-76 What to print: the changed rooms by default, every room or the day on one page, each printed as chosen', async () => {
        const print = jest.fn();
        window.print = print;
        const el = render(smallCenter({ absences: [absent('t-ben', '09:00', '11:00')] }));
        const plan = panel(el, 'plan');
        const fieldset = plan.querySelector('fieldset');
        expect([fieldset.className, fieldset.querySelector('legend').textContent, fieldset.disabled]).toEqual(['kv-fieldset print-what', 'What to print', false]);
        const radios = () => [...plan.querySelectorAll('input[type="radio"]')];
        expect(radios().map((r) => [r.value, r.checked, r.className, r.name, r.parentElement.className, r.nextElementSibling.textContent])).toEqual([
            ['changed', true, 'kv-focus', 'print-what', 'kv-check', 'Only rooms with changes or covers (1)'],
            ['all', false, 'kv-focus', 'print-what', 'kv-check', 'Every room (2)'],
            ['summary', false, 'kv-focus', 'print-what', 'kv-check', 'A one-page day summary']
        ]);
        const button = () => plan.querySelector('[data-action="print"]');
        radios()[1].checked = true;
        radios()[1].dispatchEvent(new CustomEvent('change'));
        await flush();
        expect([radios().map((r) => r.checked), button().textContent]).toEqual([[false, true, false], 'Print the daily plan']);
        button().click();
        await flush();
        const drawn = el.shadowRoot.querySelector('c-kvell-print-plan');
        expect([drawn.which, drawn.shadowRoot.querySelectorAll('section.room').length]).toEqual(['all', 2]);
        window.dispatchEvent(new Event('afterprint'));
        await flush();
        radios()[2].checked = true;
        radios()[2].dispatchEvent(new CustomEvent('change'));
        await flush();
        expect([button().textContent, plan.querySelector('[id^="print-hint"]').textContent])
            .toEqual(['Print the day summary', 'Prints the day on one page, with no absence reason.']);
        button().click();
        await flush();
        expect(el.shadowRoot.querySelector('c-kvell-print-plan').which).toBe('summary');
        expect(print).toHaveBeenCalledTimes(2);
        window.dispatchEvent(new Event('afterprint'));
        // The changed rooms chosen again, then nothing is changed any more: the choice falls back to every room.
        radios()[0].checked = true;
        radios()[0].dispatchEvent(new CustomEvent('change'));
        el.data = smallCenter();
        await flush();
        expect(radios().map((r) => [r.value, r.checked])).toEqual([['all', true], ['summary', false]]);
        const calm = render(smallCenter());
        expect([...panel(calm, 'plan').querySelectorAll('input')].map((r) => [r.value, r.checked])).toEqual([['all', true], ['summary', false]]);
        // A closed day: no choices and no Print, only that there is nothing to print (SHOW-111).
        const closed = render(smallCenter(), '2026-12-12');
        expect([panel(closed, 'plan').querySelector('fieldset'), panel(closed, 'plan').querySelector('[data-note="nothing-to-print"]').textContent]).toEqual([null, 'There is nothing to print or copy today.']);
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

    test('SHOW-69 what needs the admin now comes first: Record absence, the rooms under, the messages to check or failed, then requests, setup and updates', () => {
        const el = renderPhone(busy());
        expect(el.shadowRoot.querySelector('.home').className).toBe('home kv-enter');
        expect(blocks(el)).toEqual(['absence', 'coverage', 'messages', 'requests', 'setup', 'updates']);
        const messages = group(el, 'messages');
        // The same group as on a wide screen (U8), each row with its link under it (U3).
        expect([messages.querySelector('h2').textContent, messages.querySelector('h2').getAttribute('aria-label')]).toEqual(['Messages· 2 to check, 1 failed', 'Messages, 2 to check, 1 failed']);
        expect([...messages.querySelectorAll('.row-actions button')].map((b) => [b.textContent, b.getAttribute('aria-label')])).toEqual([
            ['Check in To send', 'Check in To send, 2 messages to check'],
            ['Open in To send', 'Open in To send, Dov Test: failed to send']
        ]);
        // The chosen item's card is not shown; today's plan keeps print and copy, the messages being up top.
        expect([panel(el, 'chosen'), [...panel(el, 'plan').querySelectorAll('[data-action]')].map((b) => b.dataset.action)]).toEqual([null, ['print', 'copy']]);
        expect(el.shadowRoot.innerHTML).not.toContain('PRIVATE-MESSAGE');
        const went = jest.fn();
        el.addEventListener('navigate', went);
        messages.querySelector('.kv-link').click();
        messages.querySelector('[data-action="failed"]').click();
        expect(went.mock.calls.map((c) => c[0].detail)).toEqual([{ screen: 'tosend' }, { screen: 'tosend', messageId: 'm4' }]);
        // One message is said as one; with none waiting or failed there is no block.
        const one = renderPhone({ ...busy(), messages: [{ id: 'm1', status: 'draft' }], words: { message: 'note', messages: 'notes' } });
        expect([group(one, 'messages').querySelector('h2').textContent, group(one, 'messages').querySelector('b').textContent]).toEqual(['Notes· 1 to check', '1 note to check']);
        expect(blocks(renderPhone(smallCenter()))).toEqual(['absence', 'coverage', 'requests', 'setup']);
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
        // An empty group is one line, as on a wide screen.
        expect(group(el, 'setup').querySelector('.empty').textContent).toBe('Nothing missing.');
    });

    test('SHOW-69 Record absence finds a teacher by name and opens Time off\'s Record absence with them chosen', async () => {
        const el = renderPhone(busy());
        expect(group(el, 'absence').querySelector('h2').textContent).toBe('Record absence');
        const search = group(el, 'absence').querySelector('c-kvell-search');
        expect([search.kinds, search.labelShown, search.teachers.map((t) => t.id)]).toEqual(['teachers', true, ['t-ana', 't-ben', 't-cara', 't-dov']]);
        expect(group(el, 'absence').querySelector('.kv-label').textContent).toBe('Opens Time off with them chosen, dated today.');
        const went = jest.fn();
        el.addEventListener('navigate', went);
        search.dispatchEvent(new CustomEvent('choose', { detail: { kind: 'teacher', id: 't-ben' } }));
        expect(went.mock.calls[0][0].detail).toEqual({ screen: 'leave', recordAbsence: { date: MONDAY, reason: '', teacherId: 't-ben' } });
        const renamed = renderPhone({ ...busy(), words: { absence: 'time away' }, teachers: undefined });
        expect([group(renamed, 'absence').querySelector('h2').textContent, group(renamed, 'absence').querySelector('c-kvell-search').teachers]).toEqual(['Record time away', []]);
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
