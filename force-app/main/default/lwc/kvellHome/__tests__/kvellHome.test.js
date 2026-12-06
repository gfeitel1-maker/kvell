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
const rowsOf = (el, key) => [...group(el, key).querySelectorAll('.row')];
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
        expect(rowsOf(el, 'coverage').map((r) => [r.querySelector('b').textContent, r.querySelector('.what span').textContent, r.querySelector('.tag').textContent])).toEqual([
            ['Toddlers', '1 under, 9:00 AM to 11:00 AM', 'Under'],
            ['No lead at times', '1 room: Pre-K', 'No lead']
        ]);
        expect(rowsOf(el, 'coverage')[0].querySelector('.mark').className).toBe('mark kv-mark-under');
        expect(group(el, 'coverage').querySelector('.kv-label [aria-hidden]').textContent).toBe('2');
        expect(group(el, 'coverage').querySelector('.sr').textContent).toBe('2 to look at');
    });

    test('SHOW-17 a room under at one time and with no lead at another shows both', () => {
        const data = leadCenter({ absences: [absent('t-ben', '09:00', '10:00'), absent('t-ana', '13:00', '13:30')] });
        const el = render(data);
        expect(rowsOf(el, 'coverage').map((r) => [r.querySelector('b').textContent, r.querySelector('.what span').textContent])).toEqual([
            ['Toddlers', '1 under, 9:00 AM to 10:00 AM'],
            ['No lead at times', '1 room: Toddlers']
        ]);
    });

    test('SHOW-17 the chosen item is shaded with a full outline, and its actions show on the right (D72, D73)', async () => {
        const el = render(leadCenter({ absences: [absent('t-ben', '09:00', '11:00'), absent('t-ana', '10:00', '10:30')] }));
        const rows = rowsOf(el, 'coverage');
        expect([rows[0].className, rows[0].getAttribute('aria-pressed')]).toEqual(['row kv-focus kv-selected', 'true']);
        expect(panel(el, 'chosen').querySelector('.detail').textContent).toBe('1 under, 9:00 AM to 10:00 AM');
        const handler = opened(el);
        panel(el, 'chosen').querySelector('[data-action="assign"]').click();
        expect(handler.mock.calls[0][0].detail).toEqual({ date: MONDAY, roomId: 'r-tod', start: '09:00', end: '10:00' });
        panel(el, 'chosen').querySelector('[data-action="grid"]').click();
        expect(handler.mock.calls[1][0].detail).toEqual({ date: MONDAY, roomId: 'r-tod' });
        rows[1].click();
        await flush();
        const again = rowsOf(el, 'coverage');
        expect([again[0].className, again[1].className]).toEqual(['row kv-focus', 'row kv-focus kv-selected']);
        expect(panel(el, 'chosen').querySelector('.detail').textContent).toBe('2 under, no lead, 10:00 AM to 10:30 AM');
        const shared = require('fs').readFileSync(require('path').join(__dirname, '..', '..', 'kvellStyles', 'kvellStyles.css'), 'utf8');
        expect(shared).toMatch(/\.kv-selected \{\s*background-color: var\(--kv-blue-tint\);\s*box-shadow: inset 0 0 0 2px var\(--kv-blue\);/);
    });

    test('SHOW-17 setup needs: an unknown need, a room with no lead on its usual schedule, an unusable ratio', () => {
        const data = leadCenter();
        data.rooms = data.rooms.map((r) => (r.id === 'r-pre' ? { ...r, childCount: -1 } : r));
        data.usualBlocks = data.usualBlocks.filter((b) => b.teacherId !== 't-ana');
        data.ageGroups = [...data.ageGroups, { id: 'bad', name: 'Mixed', childrenPerTeacher: 0 }];
        const el = render(data);
        expect(rowsOf(el, 'setup').map((r) => [r.querySelector('b').textContent, r.querySelector('.what span').textContent])).toEqual([
            ['Pre-K', "Its need can't be worked out: the child count needs fixing"],
            ['Toddlers', 'No lead on its usual schedule today'],
            ['Mixed', "Its ratio isn't usable: children per teacher must be 1 or more"]
        ]);
        rowsOf(el, 'setup')[2].click();
        return flush().then(() => {
            const fix = panel(el, 'chosen').querySelector('[data-action="setup"]');
            expect([fix.disabled, fix.getAttribute('title')]).toEqual([true, 'Not built yet']);
        });
    });

    test('SHOW-17 with nothing to attend to, each group says so; leave requests wait for D65', () => {
        const el = render(smallCenter());
        expect(group(el, 'coverage').querySelector('.empty').textContent).toBe('✓ Every room is fully staffed today.');
        expect(group(el, 'requests').querySelector('.empty').textContent).toBe('No requests yet. Forwarded emails, pasted requests and the teacher form will land here.');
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
        expect(rowsOf(el, 'updates').map((r) => [r.querySelector('b').textContent, r.querySelector('.what span').textContent])).toEqual([
            ['1 teacher absent today', 'Ben Sample'],
            ['1 teacher covering today', 'Cara Float in Toddlers']
        ]);
        expect(el.shadowRoot.innerHTML).not.toContain('PRIVATE-REASON');
    });

    test('SHOW-20 today\'s plan copies a day summary of rooms under and covers, never a reason (D43); email waits', async () => {
        const writeText = jest.fn().mockResolvedValue();
        Object.assign(navigator, { clipboard: { writeText } });
        const el = render(smallCenter({ absences: [absent('t-ben', '09:00', '11:00', { reason: 'PRIVATE' })],
            covers: [{ id: 'c1', teacherId: 't-cara', roomId: 'r-pre', date: MONDAY, start: '06:00', end: '10:00' }] }));
        const buttons = [...panel(el, 'plan').querySelectorAll('button')];
        expect(buttons.map((b) => [b.dataset.action, b.disabled])).toEqual([['email', true], ['print', false], ['copy', false]]);
        buttons[2].click();
        await flush();
        await flush();
        expect(writeText.mock.calls[0][0]).toBe('Monday, December 7\nToddlers: 1 under, 9:00 AM to 11:00 AM\nCara Float covering Pre-K, 7:00 AM to 10:00 AM');
        expect(panel(el, 'plan').querySelector('[role="status"]').textContent).toBe('Copied.');
        writeText.mockRejectedValue(new Error('blocked'));
        buttons[2].click();
        await flush();
        await flush();
        expect(panel(el, 'plan').querySelector('[role="status"]').textContent).toBe("Couldn't copy here. The summary is below; select it and copy.");
        expect(panel(el, 'plan').querySelector('textarea').value).toBe(writeText.mock.calls[0][0]);
        expect([...panel(el, 'plan').querySelectorAll('.kv-label')][0].textContent).toBe("Not built yet. You'll review each message before it sends.");
    });

    test('SETUP-9 Print the daily plan draws the plan, hidden on screen, then opens the browser\'s print; it is taken down after', async () => {
        const print = jest.fn();
        window.print = print;
        const el = render(smallCenter({ absences: [absent('t-ben', '09:00', '11:00', { reason: 'PRIVATE-REASON' })] }));
        expect(el.shadowRoot.querySelector('c-kvell-print-plan')).toBeNull();
        const button = panel(el, 'plan').querySelector('[data-action="print"]');
        expect([button.disabled, button.textContent]).toEqual([false, 'Print the daily plan']);
        expect(button.nextElementSibling.textContent).toBe('One page per room: who is in it and its counts; no absence reason shown');
        button.click();
        await flush();
        const plan = el.shadowRoot.querySelector('c-kvell-print-plan');
        expect(plan.className).toBe('print-plan');
        expect([plan.today, plan.data]).toEqual([MONDAY, el.data]);
        expect(print).toHaveBeenCalledTimes(1);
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
        for (const el of [closed, notLoaded]) {
            const button = panel(el, 'plan').querySelector('[data-action="print"]');
            expect(button.disabled).toBe(true);
            button.click();
            expect(el.shadowRoot.querySelector('c-kvell-print-plan')).toBeNull();
        }
        expect(print).not.toHaveBeenCalled();
        const app = require('fs').readFileSync(require('path').join(__dirname, '..', '..', 'kvellApp', 'kvellApp.css'), 'utf8');
        expect(app).toMatch(/@media print \{[\s\S]*\.nav,\s*\.toolbar \{\s*display: none;/);
    });

    test('SHOW-16 a closed day says so; today\'s groups give way; Loading while records load', () => {
        const closed = render(smallCenter(), '2026-12-12');
        expect(closed.shadowRoot.querySelector('.note').textContent).toBe('Closed day today.');
        expect([group(closed, 'coverage'), group(closed, 'requests'), group(closed, 'setup')]).toEqual([null, null, null]);
        expect(panel(closed, 'plan').querySelector('[data-action="copy"]').disabled).toBe(true);
        expect(panel(closed, 'plan').querySelector('[data-action="print"]').disabled).toBe(true);
        const notLoaded = render({ ...smallCenter(), range: { from: TUESDAY, to: TUESDAY } });
        expect(notLoaded.shadowRoot.querySelector('.note').textContent).toBe('Loading…');
    });

    test('names missing or blank read as (no name), rooms sort by name without an order, the center\'s words are used', () => {
        const data = smallCenter({ absences: [absent('t-ben', '09:00', '11:00'), absent('t-dov', '09:00', '10:00')] });
        data.teachers = data.teachers.map((t) => (t.id === 't-ben' ? { ...t, name: ' ' } : t));
        data.rooms = data.rooms.map((r) => ({ ...r, displayOrder: undefined, name: r.id === 'r-tod' ? undefined : r.name }));
        data.ageGroups = [...data.ageGroups, { id: 'x', childrenPerTeacher: null }];
        data.words = { absent: 'away', rooms: 'classes', room: 'class', under: 'short' };
        const el = render(data);
        expect(rowsOf(el, 'coverage').map((r) => r.querySelector('b').textContent)).toEqual(['(no name)', 'Pre-K']);
        expect(rowsOf(el, 'updates')[0].querySelector('.what span').textContent).toContain('(no name)');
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
        expect(nolead.querySelector('.what span').textContent).toBe('4 rooms: Extra 1, Extra 2, Extra 3 and 1 more');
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
});
