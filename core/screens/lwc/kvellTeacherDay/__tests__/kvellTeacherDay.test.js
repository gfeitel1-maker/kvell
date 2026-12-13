import { createElement } from 'lwc';
import KvellTeacherDay from 'c/kvellTeacherDay';
import { planDay } from 'c/coverageRules';
import { smallCenter, awkwardCenter, MONDAY } from 'kvell-test/testCenters';
import { clearPage } from 'kvell-test/testSupport';

function render(data, date = MONDAY, extra = {}) {
    const el = createElement('c-kvell-teacher-day', { is: KvellTeacherDay });
    Object.assign(el, { plan: planDay(data, date), teachers: data.teachers, rooms: data.rooms, words: data.words, ...extra });
    document.body.appendChild(el);
    return el;
}

const $ = (el, selector) => el.shadowRoot.querySelector(selector);
const all = (el, selector) => [...el.shadowRoot.querySelectorAll(selector)];
const column = (el, id) => $(el, `ul.column[data-teacher-id="${id}"]`);
/** A column's stretches a screen reader is told about, in order: [class, words shown, words said]. */
const stretches = (el, id) => [...column(el, id).querySelectorAll('li:not([aria-hidden])')].map((li) => [li.className, li.querySelector('.seg-label')?.textContent ?? '', li.querySelector('.sr').textContent]);

afterEach(() => {
    clearPage();
});

describe('Coverage\'s Teachers view', () => {
    test('SHOW-42 time down the left, the day\'s active teachers across the top; each column says where they are, in full on hover and to a screen reader', () => {
        const data = smallCenter({
            usualBlocks: [...smallCenter().usualBlocks, { id: 'b5', teacherId: 't-ana', kind: 'break', weekday: 1, start: '12:00', end: '12:30' }, { id: 'b6', teacherId: 't-dov', kind: 'planning', weekday: 1, start: '15:00', end: '16:00' }],
            absences: [{ id: 'a1', teacherId: 't-ben', date: MONDAY, start: '09:00', end: '10:00', reason: 'Private reason' }],
            covers: [{ id: 'c1', teacherId: 't-cara', roomId: 'r-tod', date: MONDAY, start: '09:00', end: '10:00' }],
            teachers: [...smallCenter().teachers, { id: 't-old', name: 'Old Gone', active: false }, { id: 't-off', name: 'Off Today', active: true }]
        });
        const el = render(data);
        expect([$(el, '.scroller').className, $(el, '.closed')]).toEqual(['scroller kv-card kv-surface kv-grid', null]);
        // Active teachers working today only: never an inactive one, nor one with nothing today.
        expect(all(el, '.teacher-name').map((b) => [b.textContent, b.getAttribute('aria-label'), b.className])).toEqual([
            ['Ana Example', 'Ana Example: open their week', 'teacher-name kv-link kv-link_forward kv-focus'],
            ['Ben Sample', 'Ben Sample: open their week', 'teacher-name kv-link kv-link_forward kv-focus'],
            ['Dov Test', 'Dov Test: open their week', 'teacher-name kv-link kv-link_forward kv-focus'],
            ['Cara Float', 'Cara Float: open their week', 'teacher-name kv-link kv-link_forward kv-focus']
        ]);
        expect(stretches(el, 't-ana')).toEqual([
            ['seg seg_room kv-mark-ok', 'Toddlers', 'Ana Example, 7:00 AM to 12:00 PM: in Toddlers.'],
            ['seg seg_break kv-mark-break', 'Break', 'Ana Example, 12:00 PM to 12:30 PM: on break.'],
            ['seg seg_room kv-mark-ok', 'Toddlers', 'Ana Example, 12:30 PM to 6:00 PM: in Toddlers.']
        ]);
        // Absent is shaded and never says why (D25); a cover is marked as one.
        expect(stretches(el, 't-ben')[1]).toEqual(['seg seg_absent kv-mark-absent', 'Absent', 'Ben Sample, 9:00 AM to 10:00 AM: absent.']);
        expect(stretches(el, 't-cara')).toEqual([
            ['seg seg_onShift kv-mark-shift', 'On shift', 'Cara Float, 7:00 AM to 9:00 AM: on shift, in no room.'],
            ['seg seg_cover kv-mark-cover', 'Covering Toddlers', 'Cara Float, 9:00 AM to 10:00 AM: covering Toddlers.'],
            ['seg seg_onShift kv-mark-shift', 'On shift', 'Cara Float, 10:00 AM to 6:00 PM: on shift, in no room.']
        ]);
        expect(stretches(el, 't-dov')[1]).toEqual(['seg seg_planning kv-mark-break', 'Planning time', 'Dov Test, 3:00 PM to 4:00 PM: planning time.']);
        // The words shown are on hover too; no counts anywhere (they are the Rooms view's).
        expect(column(el, 't-ana').querySelector('li:not([aria-hidden])').title).toBe('Ana Example, 7:00 AM to 12:00 PM: in Toddlers.');
        expect(el.shadowRoot.textContent).not.toMatch(/ of \d|Private reason/);
        // The time down the left: hour labels from opening to closing, with the grid's lines.
        expect(all(el, '.gutter .hour').map((h) => h.textContent)).toEqual(['7 AM', '8 AM', '9 AM', '10 AM', '11 AM', '12 PM', '1 PM', '2 PM', '3 PM', '4 PM', '5 PM']);
        expect(all(el, '.lines .line_hour').length).toBe(10);
        expect([$(el, '.now-line'), el.now]).toEqual([null, null]);
    });

    test('SHOW-42 SHOW-106 double-booked is a problem, with the warning icon and never the hatch; closed time is grey and silent; a whole-day absence is said as all day', () => {
        const data = awkwardCenter();
        data.absences = [...data.absences, { id: 'ax', teacherId: 'f', date: MONDAY, start: null, end: null }];
        const el = render(data);
        const conflict = [...el.shadowRoot.querySelectorAll('li.seg_conflict')];
        expect(conflict.length).toBeGreaterThan(0);
        expect([conflict[0].className.includes('kv-mark-under'), conflict[0].className.includes('kv-mark-double')]).toEqual([false, true]);
        // The shared mark draws the warning icon before its words, as kv-warning does.
        const shared = require('fs').readFileSync(require('path').join(__dirname, '..', '..', 'kvellStyles', 'kvellStyles.css'), 'utf8');
        expect(shared).toMatch(/\.kv-mark-double > \.kv-on-mark::before \{[^}]*mask: var\(--kv-icon-warning\)/);
        expect(conflict[0].querySelector('.sr').textContent).toMatch(/: double-booked in .+ and .+, counted in neither\.$/);
        const closed = all(el, 'li[aria-hidden="true"]');
        expect(closed.every((li) => li.className === 'seg kv-mark-closed')).toBe(true);
        // SHOW-106: grey alone, no word printed in it (D103).
        expect(closed.length).toBeGreaterThan(0);
        expect(closed.some((li) => li.querySelector('.seg-label'))).toBe(false);
        expect(stretches(el, 'f')).toEqual([['seg seg_absent kv-mark-absent', 'Absent', 'F, all day: absent.']]);
        // Drawn within opening hours (7:30 AM to 5:30 PM), the closed time around it still grey.
        expect(column(el, 'f').querySelector('li.seg_absent').getAttribute('style')).toBe('top:45px;height:900px');
        // The look is the shared teacher marks' (no copy here): double-booked is the deep blue outline all round, never the hatch.
        const css = require('fs').readFileSync(require('path').join(__dirname, '..', 'kvellTeacherDay.css'), 'utf8');
        expect(css).not.toMatch(/seg_conflict|seg_away|seg_absent|repeating-linear-gradient/);
        expect(shared).toMatch(/\.kv-mark-double \{[^}]*box-shadow: inset 0 0 0 2px var\(--kv-blue-deep\);/);
        expect(shared.match(/\.kv-mark-double \{[^}]*\}/)[0]).not.toMatch(/repeating-linear-gradient/);
    });

    test('SHOW-43 columns are grouped by usual room in the rooms\' order, by name within, the teachers in no usual room last', () => {
        const data = smallCenter({
            words: { room: 'class' },
            rooms: [...smallCenter().rooms, { id: 'r-inf', name: 'Infants', displayOrder: 0, active: true, childCount: 3, ageGroupIds: ['inf'] }],
            teachers: [...smallCenter().teachers, { id: 't-zed', name: '  ', active: true }, { id: 't-amy', name: 'Amy Baby', active: true }],
            usualBlocks: [
                ...smallCenter().usualBlocks,
                { id: 'b7', teacherId: 't-zed', kind: 'room', roomId: 'r-tod', weekday: 1, start: '07:00', end: '09:00' },
                { id: 'b8', teacherId: 't-amy', kind: 'room', roomId: 'r-inf', weekday: 1, start: '07:00', end: '12:00' }
            ]
        });
        const el = render(data);
        expect(all(el, '.teacher-name').map((b) => b.textContent)).toEqual(['Amy Baby', '(no name)', 'Ana Example', 'Ben Sample', 'Dov Test', 'Cara Float']);
        expect(all(el, '.group-head').map((g) => [g.textContent, g.getAttribute('style'), g.getAttribute('aria-hidden')])).toEqual([
            ['Infants', 'grid-column:2 / 3', 'true'],
            ['Toddlers', 'grid-column:3 / 6', 'true'],
            ['Pre-K', 'grid-column:6 / 7', 'true'],
            ['No usual class', 'grid-column:7 / 8', 'true']
        ]);
        // A full line before each group's first column; each column named by the teacher and their usual room.
        expect(all(el, '.teacher-head').map((h) => h.className.includes('teacher-head_first'))).toEqual([true, true, false, false, true, true]);
        expect(all(el, 'ul.column').map((c) => [c.className, c.getAttribute('aria-label')])).toEqual([
            ['column column_first', 'Amy Baby, usually in Infants today'],
            ['column column_first', '(no name), usually in Toddlers today'],
            ['column', 'Ana Example, usually in Toddlers today'],
            ['column', 'Ben Sample, usually in Toddlers today'],
            ['column column_first', 'Dov Test, usually in Pre-K today'],
            ['column column_first', 'Cara Float, in no usual class today']
        ]);
    });

    test('SHOW-42 SHOW-107 SHOW-108 a teacher\'s name opens their week; on today a line marks now; a closed day and nobody working say so in words', async () => {
        const data = smallCenter();
        const el = render(data, MONDAY, { now: '10:00' });
        const opened = jest.fn();
        el.addEventListener('openteacher', opened);
        all(el, '.teacher-name')[2].click();
        expect(opened.mock.calls[0][0].detail).toEqual({ teacherId: 't-dov' });
        expect([$(el, '.now-line').getAttribute('style'), $(el, '.now-time').textContent, all(el, '.hour_hidden').map((h) => h.textContent)]).toEqual(['top:270px', '10:00', ['10 AM']]);
        el.now = '23:00';
        await Promise.resolve();
        expect($(el, '.now-line')).toBeNull();
        el.now = undefined;
        await Promise.resolve();
        expect(el.now).toBeNull();
        // SHOW-107: one sentence (D104); the frame gives it with why, and the way to the next open day (SHOW-108).
        const closedDay = render(data, '2026-12-12');
        expect($(closedDay, '.closed').textContent).toBe('Not open on Saturday, December 12.');
        expect($(closedDay, '[data-action="next-open-day"]')).toBeNull();
        closedDay.closedText = "Not open today.";
        closedDay.nextOpenDay = '2026-12-14';
        await Promise.resolve();
        expect($(closedDay, '.closed').textContent).toBe("Not open today.");
        const next = $(closedDay, '[data-action="next-open-day"]');
        expect([next.className.includes('kv-link_forward'), next.textContent]).toEqual([true, 'Next open day']);
        const moved = jest.fn();
        closedDay.addEventListener('opennextday', moved);
        next.click();
        expect(moved.mock.calls[0][0].detail).toEqual({ date: '2026-12-14' });
        expect($(render(smallCenter({ words: { teachers: 'educators' }, usualBlocks: [] })), '.closed').textContent).toBe('No educators scheduled.');
        const none = createElement('c-kvell-teacher-day', { is: KvellTeacherDay });
        document.body.appendChild(none);
        expect([$(none, '.view'), none.plan, none.teachers, none.rooms, none.words]).toEqual([null, undefined, [], [], undefined]);
    });

    test('columns share the grid\'s width as whole columns, and a shade at the right says more teachers lie that way', async () => {
        const el = render(smallCenter());
        const scroller = $(el, '.scroller');
        Object.defineProperty(scroller, 'clientWidth', { configurable: true, value: 64 + 4 * 150 });
        Object.defineProperty(scroller, 'scrollWidth', { configurable: true, value: 64 + 4 * 150 });
        window.dispatchEvent(new Event('resize'));
        await Promise.resolve();
        expect($(el, '.head').getAttribute('style')).toBe('grid-template-columns:64px repeat(4, 150px)');
        expect($(el, '.frame').className).toBe('frame kv-scroll-cue');
        Object.defineProperty(scroller, 'scrollWidth', { configurable: true, value: 2000 });
        scroller.dispatchEvent(new Event('scroll'));
        await Promise.resolve();
        expect($(el, '.frame').className).toBe('frame kv-scroll-cue kv-scroll-cue_right');
        document.body.removeChild(el);
    });
});

describe('SHOW-42 heads that line up and an absence that never reads as closed (U24)', () => {
    const read = (...parts) => require('fs').readFileSync(require('path').join(__dirname, '..', '..', ...parts), 'utf8');

    test('the › follows the last word of a wrapped name, and every head is at least two lines tall', () => {
        const own = read('kvellTeacherDay', 'kvellTeacherDay.css');
        expect(own).toMatch(/\.teacher-head \{[^}]*min-height: calc\(2 \* var\(--kv-leading-tight\) \* 1em\);/);
        expect(own).toMatch(/\.teacher-name \{\s*display: inline-block;/);
        expect(own).toMatch(/\.teacher-name::after \{\s*margin-left: var\(--kv-space-1\);/);
    });

    test('absent is white with a line all round and its word muted, never the grey of closed time', () => {
        const el = render(smallCenter({ absences: [{ id: 'a1', teacherId: 't-ben', date: MONDAY, start: '00:00', end: '24:00' }] }));
        expect(stretches(el, 't-ben')).toEqual([['seg seg_absent kv-mark-absent', 'Absent', 'Ben Sample, all day: absent.']]);
        const shared = read('kvellStyles', 'kvellStyles.css');
        expect(shared).toMatch(/\.kv-mark-absent \{\s*background: var\(--kv-white\);\s*box-shadow: inset 0 0 0 1px var\(--kv-line\);/);
        expect(shared).toMatch(/\.kv-mark-absent > \.kv-on-mark \{\s*font-weight: 400;\s*color: var\(--kv-muted\);/);
    });
});

describe('R5 Coverage\'s Teachers view on a day before a leaver\'s last', () => {
    test('R5 SHOW-42 one inactive from a later day (D153) shows on the days they still work, not from that day', () => {
        const data = smallCenter({ teachers: smallCenter().teachers.map((t) => (t.id === 't-ben' ? { ...t, inactiveFrom: '2026-12-14' } : t)) });
        expect(all(render(data, MONDAY), '.teacher-name').map((b) => b.textContent)).toContain('Ben Sample');
        clearPage();
        expect(all(render(data, '2026-12-14'), '.teacher-name').map((b) => b.textContent)).not.toContain('Ben Sample');
    });
});
