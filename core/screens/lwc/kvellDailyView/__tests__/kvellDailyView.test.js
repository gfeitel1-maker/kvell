import { createElement } from 'lwc';
import KvellDailyView from 'c/kvellDailyView';
import { planDay } from 'kvell-test/testRules';

import { smallCenter as data, leadCenter, MONDAY } from 'kvell-test/testCenters';
import { flushTask as flush, clearPage, mount } from 'kvell-test/testSupport';

function render(input, words) {
    return mount('c-kvell-daily-view', KvellDailyView, { plan: planDay(input, MONDAY), rooms: input.rooms, ageGroups: input.ageGroups, words });
}

const all = (el, selector) => [...el.shadowRoot.querySelectorAll(selector)];
const column = (el, roomId) => el.shadowRoot.querySelector(`.column[data-room-id="${roomId}"]`);
const texts = (nodes) => nodes.map((n) => n.textContent.trim());
const segs = (el, roomId) => [...column(el, roomId).querySelectorAll('.seg')];
const label = (seg) => seg.querySelector('.seg-label')?.textContent ?? '';
// D184: a problem stretch's staffing as dots, filled ("there") and hollow ("missing").
const dots = (seg) => [...seg.querySelectorAll('.seg-dots .kv-dot')].map((d) => (d.className.includes('kv-dot_there') ? 'there' : 'missing'));
const marks = (seg) => seg.className.split(' ').filter((c) => c.startsWith('kv-mark-'));
const absent = (teacherId, start, end, extra = {}) => ({ id: `a-${teacherId}-${start}`, teacherId, date: MONDAY, start, end, ...extra });
const shared = require('fs').readFileSync(require('path').join(__dirname, '..', '..', 'kvellStyles', 'kvellStyles.css'), 'utf8');

afterEach(() => {
    clearPage();
});

describe('daily view', () => {
    test('SHOW-3 SHOW-105 rooms run across the top in display order, each headed by its name only; time down the left (D31, D103)', () => {
        const el = render(data());
        expect(texts(all(el, '.room-name'))).toEqual(['Toddlers', 'Pre-K']);
        const hours = texts(all(el, '.hour'));
        expect([hours[0], hours[hours.length - 1]]).toEqual(['7 AM', '5 PM']);
        // D103, D184: the head shows the name, nothing more and no line under it; what it needs and its
        // day are said on hover and to a screen reader ("Needs 2, 1 at nap", U11).
        expect(all(el, '.room-needs')).toHaveLength(0);
        expect(all(el, '.room-head').map((h) => [...h.querySelectorAll(':scope > :not(.sr)')].map((c) => c.className.split(' ')[0]))).toEqual([['room-name'], ['room-name']]);
        expect(el.shadowRoot.querySelector('.kv-strip')).toBeNull();
        expect(texts(all(el, '.room-head .sr'))).toEqual(['Needs 2, 1 at nap', 'Needs 1']);
        expect(all(el, '.room-head').map((h) => h.getAttribute('title'))).toEqual(['Toddlers: Needs 2, 1 at nap. Fully staffed all day.', 'Pre-K: Needs 1. Fully staffed all day.']);
        const rest = render(data(), { nap: 'rest' });
        expect(texts(all(rest, '.room-head .sr'))[0]).toBe('Needs 2, 1 at rest');
    });

    test('SHOW-3 each room\'s name is a link to its week (U14)', () => {
        const el = render(data());
        const open = jest.fn();
        el.addEventListener('openroom', open);
        const name = all(el, '.room-name')[1];
        expect([name.tagName, name.className.includes('kv-link_forward'), name.getAttribute('aria-label')]).toEqual(['BUTTON', true, 'Pre-K: open its week']);
        name.click();
        expect(open.mock.calls[0][0].detail).toEqual({ roomId: 'r-pre' });
    });

    test('SHOW-31 SHOW-106 SHOW-201 a stretch under shows its staffing in a white pill with no icon; closed time is grey with no word in it (D103)', () => {
        const el = render(data({ absences: [absent('t-ben', '09:00', '11:00')] }));
        const under = segs(el, 'r-tod').find((s) => marks(s).includes('kv-mark-under'));
        expect([under.querySelector('.seg-label').className, dots(under)]).toEqual(['seg-label seg-dots', ['there', 'missing']]);
        // No cell carries an icon; the nap's small moon is drawn on its band, not in a cell (SHOW-202).
        expect(el.shadowRoot.querySelector('.body .seg svg, .seg-icon')).toBeNull();
        expect(shared).toMatch(/\.kv-grid \.seg\.kv-mark-under > \.seg-label \{[^}]*border-radius: var\(--kv-radius-pill\);\s*background: var\(--kv-white\);/);
        expect(shared).not.toMatch(/seg-icon/);
        // Opening at 8:00 with teachers there from 7:00: an hour of closed time, grey with no word,
        // said "not open yet" on hover, and left out for a screen reader.
        const late = render(data({ center: { ...data().center, openTime: '08:00', closeTime: '17:50' } }));
        const closed = segs(late, 'r-pre').filter((s) => marks(s).includes('kv-mark-closed'));
        expect(closed.map((s) => [label(s), s.getAttribute('aria-hidden')])).toEqual([['', 'true'], ['', 'true']]);
        expect(closed[0].getAttribute('title')).toBe('Pre-K, 7:00 AM to 8:00 AM: not open yet.');
        expect(late.shadowRoot.querySelector('.body').textContent).not.toMatch(/Closed/);
    });

    test('SHOW-3 SHOW-11 SHOW-201 each room is one column of its coverage, calm stretches showing nothing, no teachers (D67, D70, D184)', () => {
        const el = render(data());
        const tod = segs(el, 'r-tod');
        expect(tod.map((s) => [marks(s), label(s), s.getAttribute('title')])).toEqual([
            [['kv-mark-ok'], '', 'Toddlers, 7:00 AM to 12:30 PM: 2 teachers, needs 2.'],
            [['kv-mark-ok'], '', 'Toddlers, 12:30 PM to 2:30 PM: 2 teachers, needs 1.'],
            [['kv-mark-ok'], '', 'Toddlers, 2:30 PM to 6:00 PM: 2 teachers, needs 2.']
        ]);
        expect(tod.every((s) => s.tagName === 'LI' && s.querySelector('.sr').textContent === s.getAttribute('title'))).toBe(true);
        expect(el.shadowRoot.querySelector('.view').textContent).not.toMatch(/Ana|Ben|Dov/);
        expect(el.shadowRoot.querySelector('.legend, .item, .lane-names, .summary')).toBeNull();
    });

    test('SHOW-4 an under stretch is striped blue; hover says how many, and choosing it opens Assign cover', () => {
        const el = render(data({ absences: [absent('t-ben', '09:00', '11:00')] }));
        const under = segs(el, 'r-tod').find((s) => marks(s).includes('kv-mark-under'));
        expect([under.tagName, dots(under), under.style.top]).toEqual(['BUTTON', ['there', 'missing'], `${120 * 1.5}px`]);
        expect(under.getAttribute('aria-label')).toBe('Toddlers, 9:00 AM to 11:00 AM: 1 teacher, needs 2, 1 under. Open the room.');
        expect(under.className).toContain('kv-target');
        expect(shared).toMatch(/\.kv-mark-under \{\s*background: repeating-linear-gradient/);
        const handler = jest.fn();
        el.addEventListener('assigncover', handler);
        under.click();
        expect(handler.mock.calls[0][0].detail).toEqual({ roomId: 'r-tod', start: '09:00', end: '11:00' });
    });

    test('SHOW-5 no lead has a dashed blue edge, says so on hover, and opens Assign cover (D74)', () => {
        const el = render(leadCenter({ absences: [absent('t-ana', '09:00', '10:00')],
            covers: [{ id: 'c1', teacherId: 't-cara', roomId: 'r-tod', date: MONDAY, start: '09:00', end: '10:00' }] }));
        const nolead = segs(el, 'r-tod').find((s) => marks(s).includes('kv-mark-nolead'));
        expect([nolead.tagName, marks(nolead)]).toEqual(['BUTTON', ['kv-mark-nolead']]);
        expect(nolead.getAttribute('aria-label')).toBe('Toddlers, 9:00 AM to 10:00 AM: 2 teachers, needs 2, no lead. Open the room.');
        expect(shared).toMatch(/\.kv-mark-nolead \{\s*background: var\(--kv-blue-tint\);\s*border: 2px dashed/);
        const both = render(leadCenter({ absences: [absent('t-ana', '09:00', '10:00')] }));
        expect(marks(segs(both, 'r-tod').find((s) => s.tagName === 'BUTTON'))).toEqual(['kv-mark-under', 'kv-mark-nolead']);
    });

    test('SHOW-6 SHOW-107 a closed day says so in one sentence instead of showing an empty grid (D104)', async () => {
        const el = render(data({ center: { openTime: '07:00', closeTime: '18:00', openWeekdays: [2, 3, 4, 5] } }));
        // Alone, the date in the sentence; the frame gives the sentence with why ("Not open today. …").
        expect(el.shadowRoot.querySelector('.closed-text').textContent).toBe('Not open on Mon, Dec 7.');
        expect(all(el, '.column')).toHaveLength(0);
        expect(el.shadowRoot.querySelector('[data-action="next-open-day"]')).toBeNull();
        el.closedText = "Not open today.";
        el.nextOpenDay = '2026-12-08';
        await flush();
        expect(el.shadowRoot.querySelector('.closed-text').textContent).toBe("Not open today.");
        const next = el.shadowRoot.querySelector('[data-action="next-open-day"]');
        expect([next.tagName, next.className.includes('kv-link_forward'), next.textContent]).toEqual(['BUTTON', true, 'Next open day']);
        const handler = jest.fn();
        el.addEventListener('opennextday', handler);
        next.click();
        expect(handler.mock.calls[0][0].detail).toEqual({ date: '2026-12-08' });
        const named = render(data({ center: { openTime: '07:00', closeTime: '18:00', openWeekdays: [2, 3, 4, 5] } }), { closedDay: 'no-school day' });
        expect(named.shadowRoot.querySelector('.closed-text').textContent).toBe('Not open on Mon, Dec 7.');
    });

    test('SHOW-6 a room closed for the day, or before it opens, is grey hatching', () => {
        const el = render(data({ center: { openTime: '07:00', closeTime: '18:00', openWeekdays: [1, 2, 3, 4, 5],
            specialDays: [{ id: 's1', date: MONDAY, closed: true, roomIds: ['r-pre'] }, { id: 's2', date: MONDAY, openTime: '09:00', roomIds: ['r-tod'] }] } }));
        expect(column(el, 'r-pre').previousSibling).toBeTruthy();
        expect(el.shadowRoot.querySelector('.room-head[data-room-id="r-pre"] .sr').textContent).toBe('Closed today');
        // Its day is said once, not twice, on hover and as its list's name.
        expect(el.shadowRoot.querySelector('.room-head[data-room-id="r-pre"]').title).toBe('Pre-K: Closed today.');
        expect(column(el, 'r-pre').getAttribute('aria-label')).toBe('Pre-K, Closed today.');
        expect(segs(el, 'r-pre').map((s) => [marks(s), s.getAttribute('title')])).toEqual([[['kv-mark-closed'], 'Pre-K, 7:00 AM to 6:00 PM: closed today.']]);
        expect(segs(el, 'r-tod')[0].getAttribute('title')).toBe('Toddlers, 7:00 AM to 9:00 AM: not open yet.');
        const early = render(data({ center: { openTime: '07:00', closeTime: '18:00', openWeekdays: [1, 2, 3, 4, 5], specialDays: [{ id: 's3', date: MONDAY, closeTime: '15:00', roomIds: ['r-pre'] }] } }));
        expect(segs(early, 'r-pre').at(-1).getAttribute('title')).toBe('Pre-K, 3:00 PM to 6:00 PM: closed.');
    });

    test('SHOW-6 a center with no rooms, or only inactive ones, says so', () => {
        expect(render(data({ rooms: [] })).shadowRoot.querySelector('.kv-notice').textContent).toBe('No rooms set up yet.');
        const inactive = data();
        inactive.rooms = inactive.rooms.map((r) => ({ ...r, active: false }));
        expect(render(inactive).shadowRoot.querySelector('.kv-notice').textContent).toBe('No active rooms.');
    });

    test('an early close shortens the grid to the day\'s hours (D51)', () => {
        const el = render(data({ center: { openTime: '07:00', closeTime: '18:00', openWeekdays: [1, 2, 3, 4, 5], specialDays: [{ id: 's1', date: MONDAY, closeTime: '12:00' }] } }));
        const hours = texts(all(el, '.hour'));
        expect(hours[hours.length - 1]).toBe('11 AM');
    });

    test('SHOW-7 a need that can\'t be worked out is grey dots naming the cause on hover, with nothing to assign', () => {
        const badCount = data();
        badCount.rooms = badCount.rooms.map((r) => (r.id === 'r-pre' ? { ...r, childCount: -3 } : r));
        const el = render(badCount);
        expect(el.shadowRoot.querySelector('.room-head[data-room-id="r-pre"] .sr').textContent).toBe('Needs ?');
        const [note] = segs(el, 'r-pre');
        expect([note.tagName, marks(note), label(note)]).toEqual(['LI', ['kv-mark-unknown'], '1 of ?']);
        expect(note.getAttribute('title')).toBe("Pre-K, 7:00 AM to 6:00 PM: 1 teacher, need unknown: the child count can't be worked out.");
        expect(shared).toMatch(/\.kv-mark-unknown \{\s*background: radial-gradient/);
        const noGroup = data();
        noGroup.rooms = noGroup.rooms.map((r) => (r.id === 'r-pre' ? { ...r, ageGroupIds: [] } : r));
        expect(segs(render(noGroup), 'r-pre')[0].getAttribute('title')).toBe("Pre-K, 7:00 AM to 6:00 PM: 1 teacher, need unknown: it has no age group.");
    });

    test('SHOW-11 SHOW-30 SHOW-201 a stretch under keeps its staffing, shown when pointed at or focused on one under 24px (D70, U24)', () => {
        // 15 minutes is 22.5px: under 24px, so its dots wait for a pointer or focus; 20 minutes (30px) shows them.
        const el = render(data({ absences: [absent('t-ben', '09:00', '09:15')] }));
        const under = segs(el, 'r-tod').find((s) => s.tagName === 'BUTTON');
        expect([dots(under), under.getAttribute('title'), under.className.includes('seg_tiny')]).toEqual([['there', 'missing'], 'Toddlers, 9:00 AM to 9:15 AM: 1 teacher, needs 2, 1 under.', true]);
        const roomy = segs(render(data({ absences: [absent('t-ben', '09:00', '09:20')] })), 'r-tod').find((s) => s.tagName === 'BUTTON');
        expect([dots(roomy), roomy.className.includes('seg_tiny')]).toEqual([['there', 'missing'], false]);
        expect(segs(el, 'r-tod')[0].className).not.toMatch(/seg_(short|tiny)/);
        expect(shared).not.toMatch(/seg_short/);
        expect(shared).toMatch(/\.kv-grid \.seg_tiny > \.seg-label \{\s*opacity: 0;/);
        expect(shared).toMatch(/\.kv-grid \.seg_tiny:focus-visible > \.seg-label \{\s*position: relative;\s*max-height: none;\s*overflow: visible;\s*opacity: 1;/);
    });

    test('a room with no children needs nobody, and shows calm', () => {
        const input = data();
        input.rooms = input.rooms.map((r) => (r.id === 'r-pre' ? { ...r, childCount: 0 } : r));
        input.usualBlocks = input.usualBlocks.filter((b) => b.teacherId !== 't-dov');
        const el = render(input);
        expect(segs(el, 'r-pre').map((s) => [marks(s), s.getAttribute('title')])).toEqual([[['kv-mark-empty'], 'Pre-K, 7:00 AM to 6:00 PM: no children, nobody needed.']]);
        expect(el.shadowRoot.querySelector('.room-head[data-room-id="r-pre"] .sr').textContent).toBe('Needs no teachers');
    });

    test('SHOW-8 a blank or missing room name shows as (no name), never an id', () => {
        const input = data();
        input.rooms = input.rooms.map((r) => (r.id === 'r-pre' ? { ...r, name: '' } : r));
        const el = render(input);
        expect(texts(all(el, '.room-name'))).toContain('(no name)');
        expect(el.shadowRoot.querySelector('.view').textContent).not.toContain('r-pre');
    });

    test('SHOW-12 faint lines mark every hour and half hour, like a spreadsheet (D56)', () => {
        const el = render(data());
        const lines = all(el, '.line');
        expect(lines.filter((l) => l.className.includes('line_hour'))).toHaveLength(10);
        expect(lines.filter((l) => l.className.includes('line_half'))).toHaveLength(11);
        expect(lines[0].style.top).toBe(`${30 * 1.5}px`);
        expect(el.shadowRoot.querySelector('.lines').getAttribute('aria-hidden')).toBe('true');
        // The lines are the shared time-grid frame's, the same on every time grid.
        expect(el.shadowRoot.querySelector('.scroller').className).toBe('scroller kv-card kv-surface kv-grid');
        expect(shared).toMatch(/\.kv-grid \.line \{\s*position: absolute;\s*left: 0;\s*right: 0;\s*border-top: 1px solid var\(--kv-line\);/);
        expect(shared).toMatch(/\.kv-grid \.line_half \{\s*border-top-color: var\(--kv-line-faint\);/);
    });

    test('SHOW-25 a stretch that opens Assign cover is a target at least 24px tall, however short; its staffing sits on a white backing', () => {
        const el = render(data({ absences: [absent('t-ben', '09:00', '09:05')] }));
        const short = segs(el, 'r-tod').find((s) => s.tagName === 'BUTTON');
        expect(short.style.height).toBe(`${5 * 1.5}px`);
        expect(shared).toMatch(/\.kv-grid button\.seg \{\s*z-index: 1;\s*min-height: calc\(1\.5 \* var\(--kv-space-1\)\);\s*overflow: visible;/);
        expect(shared).toMatch(/\.kv-grid button\.seg::before \{\s*content: '';\s*position: absolute;\s*left: 0;\s*right: 0;\s*top: 50%;\s*height: max\(100%, var\(--kv-target\)\);\s*transform: translateY\(-50%\);/);
        const long = render(data({ absences: [absent('t-ben', '09:00', '11:00')] }));
        expect(segs(long, 'r-tod').find((s) => s.tagName === 'BUTTON').querySelector('.seg-label').className).toBe('seg-label seg-dots');
        expect(shared).toMatch(/\.kv-grid \.seg\.kv-mark-under > \.seg-label \{[^}]*background: var\(--kv-white\);/);
        const own = require('fs').readFileSync(require('path').join(__dirname, '..', 'kvellDailyView.css'), 'utf8');
        expect(own).not.toMatch(/\.scroller|\.line|:hover|button\.seg/);
    });

    test('SHOW-24 focus goes back to a stretch, or to its room\'s heading when the stretch is gone', () => {
        const el = render(data({ absences: [absent('t-ben', '09:00', '11:00')] }));
        el.focusStretch({ roomId: 'r-tod', start: '09:00', end: '11:00' });
        expect(el.shadowRoot.activeElement).toBe(segs(el, 'r-tod').find((s) => s.tagName === 'BUTTON'));
        el.focusStretch({ roomId: 'r-tod', start: '09:00', end: '10:00' });
        const heading = el.shadowRoot.querySelector('.room-head[data-room-id="r-tod"]');
        expect([el.shadowRoot.activeElement, heading.getAttribute('tabindex')]).toEqual([heading, '-1']);
        el.focusStretch({ roomId: 'gone' });
        expect(el.shadowRoot.activeElement).toBe(heading);
    });

    test('SHOW-2 uses the center\'s own words (D48)', () => {
        const el = render(data({ absences: [absent('t-ben', '09:00', '11:00')] }), { under: 'short', teacher: 'educator', teachers: 'educators', cover: 'swap' });
        const under = segs(el, 'r-tod').find((s) => s.tagName === 'BUTTON');
        expect(under.getAttribute('aria-label')).toBe('Toddlers, 9:00 AM to 11:00 AM: 1 educator, needs 2, 1 short. Open the room.');
    });

    test('the grid stretches to show anyone working outside opening hours (D39)', () => {
        const input = data();
        input.usualBlocks = [{ id: 'b1', teacherId: 't-ana', kind: 'room', roomId: 'r-tod', weekday: 1, start: '06:00', end: '18:00' }, ...input.usualBlocks.slice(1)];
        expect(texts(all(render(input), '.hour'))[0]).toBe('6 AM');
    });

    test('many rooms scroll sideways at a fixed width each, the header over the body', () => {
        const el = render(data());
        const headStyle = el.shadowRoot.querySelector('.head').style.gridTemplateColumns;
        expect(headStyle).toBe('64px 104px 104px');
        expect(el.shadowRoot.querySelector('.body').style.gridTemplateColumns).toBe(headStyle);
    });

    test('a room chosen on the home is scrolled into view, once', async () => {
        const el = render(data());
        const scroller = el.shadowRoot.querySelector('.scroller');
        const set = jest.fn();
        Object.defineProperty(scroller, 'scrollLeft', { set, get: () => 0, configurable: true });
        el.focusRoom = 'r-pre';
        await Promise.resolve();
        expect(set).toHaveBeenCalledTimes(1);
        el.words = { room: 'class' };
        await Promise.resolve();
        el.focusRoom = 'r-gone';
        await Promise.resolve();
        expect(set).toHaveBeenCalledTimes(1);
    });

    test('renders nothing until it has a plan, and gives back what it was given', () => {
        const el = createElement('c-kvell-daily-view', { is: KvellDailyView });
        document.body.appendChild(el);
        expect(el.shadowRoot.querySelector('.view')).toBeNull();
        const input = data();
        el.rooms = input.rooms;
        el.words = { room: 'class' };
        expect([el.rooms, el.words]).toEqual([input.rooms, { room: 'class' }]);
        el.focusRoom = 'r-tod';
    });

    test('with rooms not passed in, the plan still draws safely', () => {
        const el = createElement('c-kvell-daily-view', { is: KvellDailyView });
        el.plan = planDay(data(), MONDAY);
        el.rooms = undefined;
        document.body.appendChild(el);
        expect(texts(all(el, '.room-name'))).toEqual(['(no name)', '(no name)']);
    });
});

describe('ACT-18 a stretch with a cover in it can be chosen to see who is covering', () => {
    const cover = (id, teacherId, roomId, start, end) => ({ id, teacherId, roomId, date: MONDAY, start, end });

    test('a calm stretch with a cover is a button that opens the room; one without stays a note', () => {
        const input = data({ covers: [cover('c1', 't-cara', 'r-tod', '13:00', '14:00')] });
        const el = render(input, { covering: 'subbing' });
        el.covers = input.covers;
        return Promise.resolve().then(() => {
            const tod = segs(el, 'r-tod');
            expect(el.covers).toEqual(input.covers);
            const covered = tod.find((s) => s.dataset.start === '13:00');
            expect([covered.tagName, covered.dataset.assign, covered.className.includes('kv-target')]).toEqual(['BUTTON', 'false', true]);
            expect(covered.getAttribute('aria-label')).toBe('Toddlers, 1:00 PM to 2:00 PM: 3 teachers, needs 1. Open the room.');
            expect(segs(el, 'r-pre').every((s) => s.tagName === 'LI')).toBe(true);
            const shown = jest.fn();
            const assign = jest.fn();
            el.addEventListener('showcovers', shown);
            el.addEventListener('assigncover', assign);
            covered.click();
            expect(shown.mock.calls[0][0].detail).toEqual({ roomId: 'r-tod', start: '13:00', end: '14:00' });
            expect(assign).not.toHaveBeenCalled();
        });
    });

    test('an under stretch with a cover in it still opens the room', () => {
        const input = data({ absences: [absent('t-ben', '09:00', '11:00')], covers: [cover('c1', 't-ben', 'r-tod', '09:30', '10:00'), { id: 'bad', teacherId: 't-ben', roomId: 'r-tod', date: MONDAY }] });
        const el = render(input);
        el.covers = input.covers;
        return Promise.resolve().then(() => {
            const under = segs(el, 'r-tod').find((s) => marks(s).includes('kv-mark-under'));
            expect(under.getAttribute('aria-label')).toBe('Toddlers, 9:00 AM to 11:00 AM: 1 teacher, needs 2, 1 under. Open the room.');
            const assign = jest.fn();
            el.addEventListener('assigncover', assign);
            under.click();
            expect(assign.mock.calls[0][0].detail).toEqual({ roomId: 'r-tod', start: '09:00', end: '11:00' });
            el.covers = undefined;
            return Promise.resolve();
        }).then(() => {
            expect(segs(el, 'r-tod').find((s) => s.dataset.start === '09:00').getAttribute('aria-label')).toMatch(/Open the room\.$/);
        });
    });
});

describe('SHOW-29 the grid for a screen reader, and with more rooms than fit', () => {
    const hours = { openTime: '07:00', closeTime: '18:00', openWeekdays: [1, 2, 3, 4, 5] };

    test('each room is a list named by the room and what it needs; the hour labels are not read', () => {
        const el = render(data({ absences: [absent('t-ben', '09:00', '11:00')] }));
        expect(all(el, 'ul.column').map((l) => [l.getAttribute('role'), l.getAttribute('aria-label')])).toEqual([
            ['list', 'Toddlers, Needs 2, 1 at nap. Under 9:00 AM to 11:00 AM.'],
            ['list', 'Pre-K, Needs 1. Fully staffed all day.']
        ]);
        expect(el.shadowRoot.querySelector('.body > .gutter').getAttribute('aria-hidden')).toBe('true');
    });

    test('stretches before opening and after closing are drawn but left out of what a screen reader goes through', () => {
        const el = render(data({ center: { ...hours, specialDays: [{ id: 's2', date: MONDAY, openTime: '09:00', closeTime: '15:00', roomIds: ['r-tod'] }] } }));
        const hidden = segs(el, 'r-tod').filter((s) => s.getAttribute('aria-hidden') === 'true');
        expect(hidden.map((s) => [marks(s), s.getAttribute('title'), s.querySelector('.sr')])).toEqual([
            [['kv-mark-closed'], 'Toddlers, 7:00 AM to 9:00 AM: not open yet.', null],
            [['kv-mark-closed'], 'Toddlers, 3:00 PM to 6:00 PM: closed.', null]
        ]);
        expect(segs(el, 'r-tod').filter((s) => !s.hasAttribute('aria-hidden')).some((s) => marks(s).includes('kv-mark-closed'))).toBe(false);
    });

    test('SHOW-87 no link above the grid to the rooms under (D155): the grid\'s one Tab stop is the first stretch under', () => {
        const el = render(data({ absences: [absent('t-ben', '09:00', '11:00')] }), { room: 'class', under: 'short' });
        expect([el.shadowRoot.querySelector('.skip'), el.shadowRoot.textContent]).toEqual([null, expect.not.stringMatching(/Go to the/)]);
        const first = segs(el, 'r-tod').find((s) => s.dataset.assign === 'true');
        expect(first.getAttribute('tabindex')).toBe('0');
        const css = require('fs').readFileSync(require('path').join(__dirname, '..', 'kvellDailyView.css'), 'utf8');
        expect(css).not.toMatch(/\.skip/);
    });

    test('SHOW-87 a day with rooms under opens on the first of them: sideways when it is out of sight, and down to its first stretch under, once a day', async () => {
        // Pre-K (the second room) is under from 3:00 PM: 8 hours (720px) below the top of a 7 AM day.
        const el = render(data({ absences: [absent('t-dov', '15:00', '16:00')] }));
        const scroller = el.shadowRoot.querySelector('.scroller');
        const left = jest.fn();
        const top = jest.fn();
        Object.defineProperty(scroller, 'scrollLeft', { set: left, get: () => 0, configurable: true });
        Object.defineProperty(scroller, 'scrollTop', { set: top, get: () => 0, configurable: true });
        Object.defineProperty(scroller, 'clientWidth', { configurable: true, value: 64 + 104 + 20 });
        Object.defineProperty(scroller, 'clientHeight', { configurable: true, value: 300 });
        window.dispatchEvent(new Event('resize'));
        await flush();
        // One 124px column fills the width; Pre-K starts at 124px. The stretch sits 8px under the head.
        expect([left.mock.calls, top.mock.calls]).toEqual([[[124]], [[720 - 8]]]);
        expect(el.shadowRoot.activeElement).toBeNull();
        // Redrawn on the same day (a cover saved, a resize): it stays where the admin left it.
        el.words = { room: 'class' };
        window.dispatchEvent(new Event('resize'));
        await flush();
        expect([left, top].map((f) => f.mock.calls.length)).toEqual([1, 1]);
        document.body.removeChild(el);
    });

    test('SHOW-87 the day opens where it is when the first room under is in view already, and not when a room or stretch was chosen to open on', async () => {
        const open = async (input, setUp, tall = 2000) => {
            const el = render(input);
            setUp?.(el);
            const scroller = el.shadowRoot.querySelector('.scroller');
            const moved = jest.fn();
            Object.defineProperty(scroller, 'scrollLeft', { set: moved, get: () => 0, configurable: true });
            Object.defineProperty(scroller, 'scrollTop', { set: moved, get: () => 0, configurable: true });
            Object.defineProperty(scroller, 'clientWidth', { configurable: true, value: 2000 });
            Object.defineProperty(scroller, 'clientHeight', { configurable: true, value: tall });
            window.dispatchEvent(new Event('resize'));
            await flush();
            document.body.removeChild(el);
            return moved.mock.calls.length;
        };
        // Toddlers is first and under at 9:00 AM; a 2000px grid shows all of it.
        expect(await open(data({ absences: [absent('t-ben', '09:00', '11:00')] }))).toBe(0);
        expect(await open(data({ absences: [absent('t-dov', '15:00', '16:00')] }), (el) => { el.focusRoom = 'r-tod'; })).toBe(1);
        // A 500px grid: Pre-K under at 3:00 PM (720px) is out of view, so the day would open there; a stretch
        // chosen at 9:00 AM (180px) is in view, so with it chosen nothing moves.
        expect(await open(data({ absences: [absent('t-dov', '15:00', '16:00')] }), null, 500)).toBeGreaterThan(0);
        expect(await open(data({ absences: [absent('t-dov', '15:00', '16:00')] }), (el) => { el.chosen = { roomId: 'r-tod', start: '09:00', end: '10:00' }; }, 500)).toBe(0);
        window.dispatchEvent(new Event('resize'));
    });

    test('with more rooms than fit, it says which are in view, again as it scrolls or the window resizes', async () => {
        const el = render(data(), { rooms: 'classes' });
        const scroller = el.shadowRoot.querySelector('.scroller');
        expect(el.shadowRoot.querySelector('.shown')).toBeNull();
        Object.defineProperty(scroller, 'clientWidth', { configurable: true, value: 64 + 104 + 50 });
        window.dispatchEvent(new Event('resize'));
        await flush();
        expect(el.shadowRoot.querySelector('.shown').textContent).toBe('Classes 1–1 of 2');
        // The one column in view fills the width (154px), so the next one starts there.
        scroller.scrollLeft = 154;
        scroller.dispatchEvent(new CustomEvent('scroll'));
        await flush();
        expect(el.shadowRoot.querySelector('.shown').textContent).toBe('Classes 2–2 of 2');
        Object.defineProperty(scroller, 'clientWidth', { configurable: true, value: 2000 });
        scroller.scrollLeft = 0;
        scroller.dispatchEvent(new CustomEvent('scroll'));
        await flush();
        expect(el.shadowRoot.querySelector('.shown')).toBeNull();
        document.body.removeChild(el);
        window.dispatchEvent(new Event('resize'));
    });
});

describe('SHOW-32 choosing a stretch widens its room in place, beside the chosen stretch (D79, D80)', () => {
    const under = () => data({ absences: [absent('t-ben', '09:00', '11:00')] });
    const button = (el) => segs(el, 'r-tod').find((s) => s.dataset.start === '09:00');

    test('the chosen stretch is shaded with a full outline and expanded; its column widens by whole columns and its details sit beside it', async () => {
        const el = render(under());
        expect(button(el).getAttribute('aria-expanded')).toBe('false');
        expect(el.shadowRoot.querySelector('.expand')).toBeNull();
        el.chosen = { roomId: 'r-tod', start: '09:00', end: '11:00' };
        await flush();
        const chosen = button(el);
        expect([chosen.getAttribute('aria-expanded'), chosen.className.includes('kv-selected')]).toEqual(['true', true]);
        expect(el.chosen).toEqual({ roomId: 'r-tod', start: '09:00', end: '11:00' });
        // 104px columns: the chosen one gains 4 whole columns (416px) for its details.
        expect(el.shadowRoot.querySelector('.head').style.gridTemplateColumns).toBe('64px 520px 104px');
        expect(column(el, 'r-tod').className).toBe('column column_wide column_first');
        expect(el.shadowRoot.querySelector('.room-head[data-room-id="r-tod"]').className).toBe('room-head room-head_first room-head_wide');
        const expand = el.shadowRoot.querySelector('.expand');
        // Placed from the room's column: beside the stretch (104px) with an 8px gap.
        expect([expand.style.left, expand.style.width, expand.style.top]).toEqual(['112px', '400px', `${120 * 1.5}px`]);
        expect(expand.querySelector('slot[name="expand"]')).not.toBeNull();
        // In the room's own list, straight after the chosen stretch and before the stretches after it,
        // so the keyboard and a screen reader reach it next (U20).
        expect([expand.parentElement, expand.previousElementSibling.querySelector('button'), expand.nextElementSibling.querySelector('button')]).toEqual([column(el, 'r-tod'), chosen, null]);
        expect(column(el, 'r-tod').nextElementSibling).toBe(column(el, 'r-pre'));
        expect(shared).toMatch(/\.kv-grid \.seg\.kv-selected,\s*\.kv-grid \.seg\.kv-selected:hover \{\s*z-index: 3;\s*background: var\(--kv-blue-50\);\s*box-shadow: var\(--kv-ring-chosen\), var\(--kv-shadow-lift\);/);
        el.chosen = null;
        await flush();
        expect([el.shadowRoot.querySelector('.expand'), button(el).getAttribute('aria-expanded')]).toEqual([null, 'false']);
    });

    test('a stretch chosen from the home that spans several of the grid\'s stretches marks each of them, and a room not shown widens nothing', async () => {
        const el = render(data({ absences: [absent('t-ben', '09:00', '11:00'), absent('t-ana', '10:00', '10:30')] }));
        el.chosen = { roomId: 'r-tod', start: '09:00', end: '11:00' };
        await flush();
        expect(segs(el, 'r-tod').filter((s) => s.getAttribute('aria-expanded') === 'true').map((s) => s.dataset.start)).toEqual(['09:00', '10:00', '10:30']);
        el.chosen = { roomId: 'r-gone', start: '09:00', end: '11:00' };
        await flush();
        expect(el.shadowRoot.querySelector('.expand')).toBeNull();
    });

    test('details near the day\'s end sit higher, so they fit within the grid, and never taller than the grid shows at once', async () => {
        const el = render(data({ absences: [absent('t-ben', '16:00', '17:00')] }));
        const scroller = el.shadowRoot.querySelector('.scroller');
        Object.defineProperty(scroller, 'clientHeight', { configurable: true, value: 400 });
        Object.defineProperty(el.shadowRoot.querySelector('.head'), 'offsetHeight', { configurable: true, value: 50 });
        window.dispatchEvent(new Event('resize'));
        await flush();
        el.chosen = { roomId: 'r-tod', start: '16:00', end: '17:00' };
        await flush();
        const expand = el.shadowRoot.querySelector('.expand');
        // The grid shows 350px under its head; the day is 11 hours (990px) tall.
        expect([expand.style.top, expand.style.maxHeight]).toEqual([`${990 - 334 - 8}px`, '334px']);
    });

    test('the widened column and the stretch are scrolled into view once, sideways and down', async () => {
        const el = render(data({ absences: [absent('t-dov', '15:00', '16:00')] }));
        const scroller = el.shadowRoot.querySelector('.scroller');
        Object.defineProperty(scroller, 'clientWidth', { configurable: true, value: 64 + 104 + 20 });
        Object.defineProperty(scroller, 'clientHeight', { configurable: true, value: 300 });
        window.dispatchEvent(new Event('resize'));
        await flush();
        const left = jest.fn();
        const top = jest.fn();
        Object.defineProperty(scroller, 'scrollLeft', { set: left, get: () => 0, configurable: true });
        Object.defineProperty(scroller, 'scrollTop', { set: top, get: () => 0, configurable: true });
        el.chosen = { roomId: 'r-pre', start: '15:00', end: '16:00' };
        await flush();
        // One 124px column fills the width; Pre-K is the second, so it starts at 124px. Its details
        // (284px, all the grid shows) sit at 698px so they fit above the day's end: both come into view.
        expect([left.mock.calls[0][0], top.mock.calls[0][0]]).toEqual([124, 990 - 284 - 8 - 8]);
        el.words = { room: 'class' };
        await flush();
        expect([left, top].map((f) => f.mock.calls.length)).toEqual([1, 1]);
    });

    test('SHOW-32 U2 arriving with a stretch already chosen (from another screen), it is brought into view once the grid is drawn at its width', async () => {
        const wide = Object.getOwnPropertyDescriptor(Element.prototype, 'clientWidth');
        const left = jest.fn();
        const seen = [];
        // The grid has its width from the start, as on a real screen; it is measured after the first render.
        Object.defineProperty(Element.prototype, 'clientWidth', {
            configurable: true,
            get() {
                if (!this.classList.contains('scroller')) return 0;
                if (!seen.includes(this)) {
                    seen.push(this);
                    Object.defineProperty(this, 'scrollLeft', { set: left, get: () => 0, configurable: true });
                }
                return 64 + 104 + 20;
            }
        });
        try {
            mount('c-kvell-daily-view', KvellDailyView, {
                plan: planDay(data({ absences: [absent('t-dov', '15:00', '16:00')] }), MONDAY),
                rooms: data().rooms,
                chosen: { roomId: 'r-pre', start: '15:00', end: '16:00' }
            });
            await flush();
            // One 124px column fills the width; Pre-K is the second. Drawn at 0px first, it would stay at 0.
            expect(left.mock.calls.map((c) => c[0])).toEqual([124]);
        } finally {
            Object.defineProperty(Element.prototype, 'clientWidth', wide);
        }
    });

    test('choosing the chosen stretch again, or Escape on the grid, asks to collapse; Escape with nothing open does nothing', async () => {
        const el = render(under());
        const collapse = jest.fn();
        const assign = jest.fn();
        el.addEventListener('collapse', collapse);
        el.addEventListener('assigncover', assign);
        const scroller = el.shadowRoot.querySelector('.scroller');
        scroller.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        expect(collapse).not.toHaveBeenCalled();
        el.chosen = { roomId: 'r-tod', start: '09:00', end: '11:00' };
        await flush();
        button(el).click();
        scroller.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
        scroller.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        expect([collapse.mock.calls.length, assign.mock.calls.length]).toEqual([2, 0]);
    });
});

describe('SHOW-31 quiet until it matters, in the calendar\'s white (D80, D81)', () => {
    test('covered is a thin outline on white, under keeps faint stripes and the deep outline and lifts when pointed at, closed hours are warm grey', () => {
        expect(shared).toMatch(/\.kv-mark-ok \{[^}]*background: var\(--kv-white\);\s*box-shadow: inset 0 0 0 1px var\(--kv-line\);/);
        expect(shared).toMatch(/\.kv-grid \.seg\.kv-mark-under \{\s*background: repeating-linear-gradient\(135deg, var\(--kv-blue-200\) 0 3px, var\(--kv-white\) 3px 7px\);[^}]*box-shadow: inset 0 0 0 2px var\(--kv-blue-deep\);/);
        expect(shared).toMatch(/\.kv-grid button\.seg\.kv-mark-under:hover \{\s*z-index: 2;\s*box-shadow: inset 0 0 0 2px var\(--kv-blue-deep\), var\(--kv-shadow-lift\);/);
        expect(shared).toMatch(/\.kv-mark-closed \{\s*background: var\(--kv-grey\);/);
        expect(shared).toMatch(/--kv-shadow-overlay: [^;]+;/);
        expect(shared).toMatch(/--kv-motion-panel: 220ms/);
    });

    test('SHOW-31 SHOW-105 a room\'s whole day is said on hover over its head and to a screen reader, with no strip drawn under its name (D184)', () => {
        const center = { openTime: '07:00', closeTime: '18:00', openWeekdays: [1, 2, 3, 4, 5], specialDays: [{ id: 's1', date: MONDAY, closeTime: '15:00', roomIds: ['r-pre'] }] };
        const el = render(data({ absences: [absent('t-ben', '09:00', '10:00'), absent('t-dov', '13:00', '13:30')], center }), { under: 'short' });
        const head = (id) => el.shadowRoot.querySelector(`.room-head[data-room-id="${id}"]`);
        expect([head('r-tod').getAttribute('title'), column(el, 'r-tod').getAttribute('aria-label')])
            .toEqual(['Toddlers: Needs 2, 1 at nap. Short 9:00 AM to 10:00 AM.', 'Toddlers, Needs 2, 1 at nap. Short 9:00 AM to 10:00 AM.']);
        expect(head('r-pre').getAttribute('title')).toBe('Pre-K: Needs 1. Short 1:00 PM to 1:30 PM.');
        expect(el.shadowRoot.querySelector('.kv-strip, [class*="kv-strip-"]')).toBeNull();
        expect(shared).not.toMatch(/kv-strip/);
        const calm = render(data());
        expect(calm.shadowRoot.querySelector('.room-head').getAttribute('title')).toBe('Toddlers: Needs 2, 1 at nap. Fully staffed all day.');
    });

    test('on today a line marks now across the rooms, with the time in the gutter in place of the hour label it would cover', async () => {
        const el = render(data());
        expect(el.shadowRoot.querySelector('.now-line')).toBeNull();
        el.now = '10:05';
        await flush();
        expect(el.now).toBe('10:05');
        expect([el.shadowRoot.querySelector('.now-line').style.top, el.shadowRoot.querySelector('.now-time').textContent]).toEqual([`${185 * 1.5}px`, '10:05']);
        expect(all(el, '.hour_hidden').map((h) => h.textContent)).toEqual(['10 AM']);
        el.now = '20:00';
        await flush();
        expect([el.shadowRoot.querySelector('.now-line'), all(el, '.hour_hidden').length]).toEqual([null, 0]);
    });
});

describe('SHOW-33 whole columns, snapped, with a cue while more lie to the right', () => {
    test('columns share the grid\'s width as whole columns, scrolling snaps to them, and a shade at the right edge shows while more rooms lie that way', async () => {
        const el = render(data());
        const scroller = el.shadowRoot.querySelector('.scroller');
        const frame = () => el.shadowRoot.querySelector('.frame');
        expect(frame().className).toBe('frame kv-scroll-cue');
        Object.defineProperty(scroller, 'clientWidth', { configurable: true, value: 64 + 300 });
        Object.defineProperty(scroller, 'scrollWidth', { configurable: true, value: 64 + 2 * 150 });
        window.dispatchEvent(new Event('resize'));
        await flush();
        // Two rooms in 300px: each takes 150px, so both fit whole and nothing lies beyond.
        expect(el.shadowRoot.querySelector('.head').style.gridTemplateColumns).toBe('64px 150px 150px');
        expect(frame().className).toBe('frame kv-scroll-cue');
        Object.defineProperty(scroller, 'clientWidth', { configurable: true, value: 64 + 180 });
        Object.defineProperty(scroller, 'scrollWidth', { configurable: true, value: 64 + 2 * 180 });
        window.dispatchEvent(new Event('resize'));
        await flush();
        expect(el.shadowRoot.querySelector('.head').style.gridTemplateColumns).toBe('64px 180px 180px');
        expect(frame().className).toBe('frame kv-scroll-cue kv-scroll-cue_right');
        expect(shared).toMatch(/\.kv-grid \{[^}]*scroll-snap-type: x mandatory;\s*scroll-padding-left: var\(--kv-gutter\);/);
        expect(shared).toMatch(/\.kv-grid \.head > :not\(\.gutter\) \{\s*scroll-snap-align: start;/);
        expect(shared).toMatch(/\.kv-scroll-cue_right::after \{[^}]*linear-gradient\(to left/);
    });
});

describe('SHOW-32 opening in place scrolls sideways only as far as needed (U2)', () => {
    const three = () => {
        const base = data({ absences: [absent('t-dov', '09:00', '10:00')] });
        return { ...base, rooms: [...base.rooms, { id: 'r-inf', name: 'Infants', displayOrder: 3, active: true, childCount: 3, ageGroupIds: ['inf'] }] };
    };
    const open = async (width) => {
        const el = render(three());
        const scroller = el.shadowRoot.querySelector('.scroller');
        Object.defineProperty(scroller, 'clientWidth', { configurable: true, value: width });
        window.dispatchEvent(new Event('resize'));
        await flush();
        const left = jest.fn();
        Object.defineProperty(scroller, 'scrollLeft', { set: left, get: () => 0, configurable: true });
        el.chosen = { roomId: 'r-pre', start: '09:00', end: '10:00' };
        await flush();
        return left;
    };

    test('a widened column that fits as it is leaves the rooms before it in view', async () => {
        // 3 columns of 500px; Pre-K widens by one whole column, to 500-1500px, and still fits.
        expect(await open(64 + 1500)).not.toHaveBeenCalled();
    });

    test('one that would be cut moves only to the first column start that shows all of it', async () => {
        // Two 150px columns fit in 300px; Pre-K (second) widens past the right edge, so the grid
        // moves to the first column start that shows all of it, never further than Pre-K's own.
        expect((await open(64 + 300)).mock.calls[0][0]).toBe(150);
    });
});

describe('SHOW-32 opening in place keeps the rooms before it and the grid where it is (U4)', () => {
    // Invented rooms after Toddlers and Pre-K, none staffed, so each is under all day.
    const many = (count) => {
        const base = data({ absences: [absent('t-ben', '09:00', '11:00')] });
        const extra = Array.from({ length: count - 2 }, (_, i) => ({ id: `r-x${i}`, name: `Room ${i + 3}`, displayOrder: i + 3, active: true, childCount: 3, ageGroupIds: ['inf'] }));
        return { ...base, rooms: [...base.rooms, ...extra] };
    };
    const open = async (input, width, chosen) => {
        const el = render(input);
        const scroller = el.shadowRoot.querySelector('.scroller');
        Object.defineProperty(scroller, 'clientWidth', { configurable: true, value: width });
        window.dispatchEvent(new Event('resize'));
        await flush();
        const left = jest.fn();
        Object.defineProperty(scroller, 'scrollLeft', { set: left, get: () => 0, configurable: true });
        el.chosen = chosen;
        await flush();
        window.dispatchEvent(new Event('resize'));
        await flush();
        return { el, left, scroller };
    };

    test('at 1440 wide, opening the third room leaves "Rooms 1–" in view, and the grid stops snapping while it is open', async () => {
        // The 1440px window's grid is 1138px: ten columns; the third widens by four and still fits.
        const { el, left, scroller } = await open(many(30), 1138, { roomId: 'r-x0', start: '07:00', end: '18:00' });
        expect(left).not.toHaveBeenCalled();
        expect(el.shadowRoot.querySelector('.shown').textContent).toMatch(/^Rooms 1–/);
        expect(scroller.className).toBe('scroller kv-card kv-surface kv-grid grid_open');
        const own = require('fs').readFileSync(require('path').join(__dirname, '..', 'kvellDailyView.css'), 'utf8');
        expect(own).toMatch(/\.grid_open \{\s*scroll-snap-type: none;/);
        el.chosen = null;
        await flush();
        expect(scroller.className).toBe('scroller kv-card kv-surface kv-grid');
    });

    test('when four columns would push the rooms before it out of view, three do, if that leaves the details at least 300px', async () => {
        // The 1024px window's grid is 720px: six columns of 109.33px. Four more (437px) would cut the
        // third room's widened column; three (328px, details 312px) fit, so nothing scrolls.
        const { el, left } = await open(many(8), 720, { roomId: 'r-x0', start: '07:00', end: '18:00' });
        expect(left).not.toHaveBeenCalled();
        expect(el.shadowRoot.querySelector('.head').style.gridTemplateColumns.split(' ')[3]).toBe('437.32px');
        expect(el.shadowRoot.querySelector('.shown').textContent).toBe('Rooms 1–3 of 8');
    });

    test('the widened part of the head names what is open, for sighted admins only', async () => {
        const { el } = await open(many(3), 2000, { roomId: 'r-tod', start: '09:00', end: '11:00' });
        const label = el.shadowRoot.querySelector('.room-head_wide .wide-label');
        expect([label.textContent, label.getAttribute('aria-hidden')]).toEqual(['Toddlers · Cover', 'true']);
        expect(el.shadowRoot.querySelectorAll('.wide-label')).toHaveLength(1);
    });

    test('down the grid it keeps its place when the stretch shows, moving up only as far as the details need', async () => {
        const tall = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetHeight');
        let shown = 400;
        Object.defineProperty(HTMLElement.prototype, 'offsetHeight', { configurable: true, get() { return this.classList.contains('expand') ? shown : 0; } });
        try {
            const place = async () => {
                const el = render(data({ absences: [absent('t-ben', '09:00', '11:00')] }));
                const scroller = el.shadowRoot.querySelector('.scroller');
                Object.defineProperty(scroller, 'clientHeight', { configurable: true, value: 500 });
                window.dispatchEvent(new Event('resize'));
                await flush();
                const top = jest.fn();
                Object.defineProperty(scroller, 'scrollTop', { set: top, get: () => 0, configurable: true });
                el.chosen = { roomId: 'r-tod', start: '09:00', end: '11:00' };
                await flush();
                return top;
            };
            // The stretch is at 180px, in view; its 400px of details reach 580px, past the 500px shown:
            // up by 88px (8px to spare), never the 172px that would put the stretch at the top.
            expect((await place()).mock.calls).toEqual([[88]]);
            shown = 200;
            expect(await place()).not.toHaveBeenCalled();
        } finally {
            Object.defineProperty(HTMLElement.prototype, 'offsetHeight', tall);
        }
    });
});

describe('ACT-16 the next room under opens from the grid (U12)', () => {
    test('openNextUnder opens the first stretch under after the room given, starting again from the first room', () => {
        const el = render(data({ absences: [absent('t-ben', '09:00', '11:00'), absent('t-dov', '13:00', '14:00')] }));
        const assign = jest.fn();
        el.addEventListener('assigncover', assign);
        expect(el.openNextUnder('r-tod')).toBe(true);
        expect(assign.mock.calls[0][0].detail).toEqual({ roomId: 'r-pre', start: '13:00', end: '14:00' });
        expect(el.openNextUnder('r-pre')).toBe(true);
        expect(assign.mock.calls[1][0].detail).toEqual({ roomId: 'r-tod', start: '09:00', end: '11:00' });
        expect(render(data()).openNextUnder('r-tod')).toBe(false);
    });

    test('R35 openNextUnder skips a stretch flagged only for no lead: it opens the next place under, as "Next … under" names it', () => {
        // Toddlers has no lead 9:00 to 10:00 but enough teachers (Cara covers Ana); Pre-K is under 1:00 to 2:00.
        const el = render(leadCenter({ absences: [absent('t-ana', '09:00', '10:00'), absent('t-dov', '13:00', '14:00')],
            covers: [{ id: 'c1', teacherId: 't-cara', roomId: 'r-tod', date: MONDAY, start: '09:00', end: '10:00' }] }));
        expect(segs(el, 'r-tod').some((s) => marks(s).includes('kv-mark-nolead') && !marks(s).includes('kv-mark-under'))).toBe(true);
        const assign = jest.fn();
        el.addEventListener('assigncover', assign);
        expect(el.openNextUnder('r-pre')).toBe(true);
        expect(assign.mock.calls[0][0].detail).toMatchObject({ roomId: 'r-pre', start: '13:00' });
    });
});

test('D360 one name after an absence and two shifts, with no hours on the card', async () => {
    const input = data();
    const el = render(input);
    const roomId = el.plan.rooms[0].roomId;
    el.roster = [{ id: 'returning', name: 'Alex (shared)', personName: 'Alex' }];
    el.plan = { ...el.plan, teachers: [{ teacherId: 'returning', segments: [
        { place: 'absent', start: '07:30', end: '12:00' },
        { place: 'room', start: '12:00', end: '13:00', roomId },
        { place: 'room', start: '14:00', end: '15:00', roomId }
    ] }] };
    await flush();
    expect(texts(all(el, '.person')).filter(s => s.includes('Alex'))).toEqual(['Alex']);
});

test('D356 Coverage links by permitted record ID even when shared names match', async () => {
    const el = render(data());
    el.roster = [{ id: 'a', name: 'Alex', role: 'Leader' }, { id: 'b', name: 'Alex', role: 'Trainer', placementFacts: { workingWeeks: [2] } }];
    el.plan = { ...el.plan, rooms: el.plan.rooms.map((room, i) => i ? room : { ...room,
        staffNames: [{ id: 'b', name: 'Alex', note: '22:00–06:00 next day', duty: 'Inspection 23:00' }, { name: 'Alex', note: 'Shared · 9:00 AM' }, { id: 'restricted', name: 'Alex' }]
    }) };
    const navigate = jest.fn();
    el.addEventListener('navigate', navigate);
    await flush();
    // Old data and untyped integrations cannot add a second line to any card.
    expect(texts(all(el, 'c-kvell-person-card'))).toEqual(['Alex', 'Alex', 'Alex']);
    const buttons = all(el, 'button.person');
    expect(buttons).toHaveLength(1);
    buttons[0].click();
    await flush();
    const popup = all(el, 'c-kvell-person-popup')[0];
    expect(popup.shadowRoot.textContent).toContain('Trainer');
    expect(popup.shadowRoot.textContent).not.toContain('Leader');
    popup.shadowRoot.querySelector('[data-fact]').click();
    expect(navigate.mock.calls[0][0].detail).toMatchObject({ screen: 'teachers', teacherId: 'b' });
    el.roster = [];
    await flush();
    expect(all(el, 'button.person')).toHaveLength(0);
    popup.dispatchEvent(new CustomEvent('editperson', { detail: { id: 'b' } }));
    expect(navigate).toHaveBeenCalledTimes(1);
});
