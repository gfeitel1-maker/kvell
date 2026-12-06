import { createElement } from 'lwc';
import KvellDailyView from 'c/kvellDailyView';
import { planDay } from 'c/coverageRules';

import { smallCenter as data, leadCenter, MONDAY } from '../../../../../../preview/testCenters';

function render(input, words) {
    const el = createElement('c-kvell-daily-view', { is: KvellDailyView });
    el.plan = planDay(input, MONDAY);
    el.rooms = input.rooms;
    el.words = words;
    document.body.appendChild(el);
    return el;
}

const all = (el, selector) => [...el.shadowRoot.querySelectorAll(selector)];
const column = (el, roomId) => el.shadowRoot.querySelector(`.column[data-room-id="${roomId}"]`);
const texts = (nodes) => nodes.map((n) => n.textContent.trim());
const segs = (el, roomId) => [...column(el, roomId).querySelectorAll('.seg')];
const label = (seg) => seg.querySelector('.seg-label')?.textContent ?? '';
const marks = (seg) => seg.className.split(' ').filter((c) => c.startsWith('kv-mark-'));
const absent = (teacherId, start, end, extra = {}) => ({ id: `a-${teacherId}-${start}`, teacherId, date: MONDAY, start, end, ...extra });
const shared = require('fs').readFileSync(require('path').join(__dirname, '..', '..', 'kvellStyles', 'kvellStyles.css'), 'utf8');

afterEach(() => {
    while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
});

describe('daily view', () => {
    test('SHOW-3 rooms run across the top in display order with what each needs; time down the left (D31)', () => {
        const el = render(data());
        expect(texts(all(el, '.room-name'))).toEqual(['Toddlers', 'Pre-K']);
        const hours = texts(all(el, '.hour'));
        expect([hours[0], hours[hours.length - 1]]).toEqual(['7 AM', '5 PM']);
        // The need drops at nap: said as "Needs 2, 1 at nap", since "1 to 2" reads like a ratio (U11).
        expect(texts(all(el, '.room-needs'))).toEqual(['Needs 2, 1 at nap', 'Needs 1']);
        expect(texts(all(render(data(), { nap: 'rest' }), '.room-needs'))[0]).toBe('Needs 2, 1 at rest');
    });

    test('SHOW-3 SHOW-11 each room is one column of its coverage with its counts, no teachers (D67, D70)', () => {
        const el = render(data());
        const tod = segs(el, 'r-tod');
        expect(tod.map((s) => [marks(s), label(s), s.getAttribute('title')])).toEqual([
            [['kv-mark-ok'], '2 of 2', 'Toddlers, 7:00 AM to 12:30 PM: 2 of 2 teachers.'],
            [['kv-mark-ok'], '2 of 1', 'Toddlers, 12:30 PM to 2:30 PM: 2 of 1 teacher.'],
            [['kv-mark-ok'], '2 of 2', 'Toddlers, 2:30 PM to 6:00 PM: 2 of 2 teachers.']
        ]);
        expect(tod.every((s) => s.tagName === 'LI' && s.querySelector('.sr').textContent === s.getAttribute('title'))).toBe(true);
        expect(el.shadowRoot.querySelector('.view').textContent).not.toMatch(/Ana|Ben|Dov/);
        expect(el.shadowRoot.querySelector('.legend, .item, .lane-names, .summary')).toBeNull();
    });

    test('SHOW-4 an under stretch is striped blue; hover says how many, and choosing it opens Assign cover', () => {
        const el = render(data({ absences: [absent('t-ben', '09:00', '11:00')] }));
        const under = segs(el, 'r-tod').find((s) => marks(s).includes('kv-mark-under'));
        expect([under.tagName, under.textContent, under.style.top]).toEqual(['BUTTON', '1 of 2', `${120 * 1.5}px`]);
        expect(under.getAttribute('aria-label')).toBe('Toddlers, 9:00 AM to 11:00 AM: 1 of 2 teachers, 1 under. Assign cover.');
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
        expect(nolead.getAttribute('aria-label')).toBe('Toddlers, 9:00 AM to 10:00 AM: 2 of 2 teachers, no lead. Assign cover.');
        expect(shared).toMatch(/\.kv-mark-nolead \{\s*background: var\(--kv-blue-tint\);\s*border: 2px dashed/);
        const both = render(leadCenter({ absences: [absent('t-ana', '09:00', '10:00')] }));
        expect(marks(segs(both, 'r-tod').find((s) => s.tagName === 'BUTTON'))).toEqual(['kv-mark-under', 'kv-mark-nolead']);
    });

    test('SHOW-6 a closed day says so instead of showing an empty grid', () => {
        const el = render(data({ center: { openTime: '07:00', closeTime: '18:00', openWeekdays: [2, 3, 4, 5] } }));
        expect(el.shadowRoot.querySelector('.closed').textContent).toBe('Closed day.');
        expect(all(el, '.column')).toHaveLength(0);
    });

    test('SHOW-6 a room closed for the day, or before it opens, is grey hatching', () => {
        const el = render(data({ center: { openTime: '07:00', closeTime: '18:00', openWeekdays: [1, 2, 3, 4, 5],
            specialDays: [{ id: 's1', date: MONDAY, closed: true, roomIds: ['r-pre'] }, { id: 's2', date: MONDAY, openTime: '09:00', roomIds: ['r-tod'] }] } }));
        expect(column(el, 'r-pre').previousSibling).toBeTruthy();
        expect(el.shadowRoot.querySelector('.room-head[data-room-id="r-pre"] .room-needs').textContent).toBe('Closed today');
        expect(segs(el, 'r-pre').map((s) => [marks(s), s.getAttribute('title')])).toEqual([[['kv-mark-closed'], 'Pre-K, 7:00 AM to 6:00 PM: closed today.']]);
        expect(segs(el, 'r-tod')[0].getAttribute('title')).toBe('Toddlers, 7:00 AM to 9:00 AM: not open yet.');
        const early = render(data({ center: { openTime: '07:00', closeTime: '18:00', openWeekdays: [1, 2, 3, 4, 5], specialDays: [{ id: 's3', date: MONDAY, closeTime: '15:00', roomIds: ['r-pre'] }] } }));
        expect(segs(early, 'r-pre').at(-1).getAttribute('title')).toBe('Pre-K, 3:00 PM to 6:00 PM: closed.');
    });

    test('SHOW-6 a center with no rooms, or only inactive ones, says so', () => {
        expect(render(data({ rooms: [] })).shadowRoot.querySelector('.closed').textContent).toBe('No rooms set up yet.');
        const inactive = data();
        inactive.rooms = inactive.rooms.map((r) => ({ ...r, active: false }));
        expect(render(inactive).shadowRoot.querySelector('.closed').textContent).toBe('No active rooms.');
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
        expect(el.shadowRoot.querySelector('.room-head[data-room-id="r-pre"] .room-needs').textContent).toBe('Needs ?');
        const [note] = segs(el, 'r-pre');
        expect([note.tagName, marks(note), label(note)]).toEqual(['LI', ['kv-mark-unknown'], '1 of ?']);
        expect(note.getAttribute('title')).toBe("Pre-K, 7:00 AM to 6:00 PM: 1 teacher, need unknown: the child count can't be worked out.");
        expect(shared).toMatch(/\.kv-mark-unknown \{\s*background: radial-gradient/);
        const noGroup = data();
        noGroup.rooms = noGroup.rooms.map((r) => (r.id === 'r-pre' ? { ...r, ageGroupIds: [] } : r));
        expect(segs(render(noGroup), 'r-pre')[0].getAttribute('title')).toBe("Pre-K, 7:00 AM to 6:00 PM: 1 teacher, need unknown: the ratio can't be worked out.");
    });

    test('SHOW-11 a stretch too short for its count leaves it to hover', () => {
        const el = render(data({ absences: [absent('t-ben', '09:00', '09:10')] }));
        const under = segs(el, 'r-tod').find((s) => s.tagName === 'BUTTON');
        expect([under.textContent, under.getAttribute('title')]).toEqual(['', 'Toddlers, 9:00 AM to 9:10 AM: 1 of 2 teachers, 1 under.']);
    });

    test('a room with no children needs nobody, and shows calm', () => {
        const input = data();
        input.rooms = input.rooms.map((r) => (r.id === 'r-pre' ? { ...r, childCount: 0 } : r));
        input.usualBlocks = input.usualBlocks.filter((b) => b.teacherId !== 't-dov');
        const el = render(input);
        expect(segs(el, 'r-pre').map((s) => [marks(s), s.getAttribute('title')])).toEqual([[['kv-mark-empty'], 'Pre-K, 7:00 AM to 6:00 PM: no children, nobody needed.']]);
        expect(el.shadowRoot.querySelector('.room-head[data-room-id="r-pre"] .room-needs').textContent).toBe('Needs no teachers');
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

    test('SHOW-25 a stretch that opens Assign cover is a target at least 24px tall, however short; its count sits on a white backing', () => {
        const el = render(data({ absences: [absent('t-ben', '09:00', '09:05')] }));
        const short = segs(el, 'r-tod').find((s) => s.tagName === 'BUTTON');
        expect(short.style.height).toBe(`${5 * 1.5}px`);
        expect(shared).toMatch(/\.kv-grid button\.seg \{\s*z-index: 1;\s*min-height: 6px;\s*overflow: visible;/);
        expect(shared).toMatch(/\.kv-grid button\.seg::before \{\s*content: '';\s*position: absolute;\s*left: 0;\s*right: 0;\s*top: 50%;\s*height: max\(100%, 24px\);\s*transform: translateY\(-50%\);/);
        const long = render(data({ absences: [absent('t-ben', '09:00', '11:00')] }));
        expect(segs(long, 'r-tod').find((s) => s.tagName === 'BUTTON').querySelector('.seg-label').className).toBe('seg-label kv-on-mark');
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
        expect(under.getAttribute('aria-label')).toBe('Toddlers, 9:00 AM to 11:00 AM: 1 of 2 educators, 1 short. Assign swap.');
    });

    test('the grid stretches to show anyone working outside opening hours (D39)', () => {
        const input = data();
        input.usualBlocks = [{ id: 'b1', teacherId: 't-ana', kind: 'room', roomId: 'r-tod', weekday: 1, start: '06:00', end: '18:00' }, ...input.usualBlocks.slice(1)];
        expect(texts(all(render(input), '.hour'))[0]).toBe('6 AM');
    });

    test('many rooms scroll sideways at a fixed width each, the header over the body', () => {
        const el = render(data());
        const headStyle = el.shadowRoot.querySelector('.head').style.gridTemplateColumns;
        expect(headStyle).toBe('64px repeat(2, 104px)');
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

    test('a calm stretch with a cover is a button that asks to see who is covering; one without stays a note', () => {
        const input = data({ covers: [cover('c1', 't-cara', 'r-tod', '13:00', '14:00')] });
        const el = render(input, { covering: 'subbing' });
        el.covers = input.covers;
        return Promise.resolve().then(() => {
            const tod = segs(el, 'r-tod');
            expect(el.covers).toEqual(input.covers);
            const covered = tod.find((s) => s.dataset.start === '13:00');
            expect([covered.tagName, covered.dataset.assign, covered.className.includes('kv-target')]).toEqual(['BUTTON', 'false', true]);
            expect(covered.getAttribute('aria-label')).toBe('Toddlers, 1:00 PM to 2:00 PM: 3 of 1 teacher. See who is subbing.');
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

    test('an under stretch with a cover in it still opens Assign cover, and says who is covering can be seen', () => {
        const input = data({ absences: [absent('t-ben', '09:00', '11:00')], covers: [cover('c1', 't-ben', 'r-tod', '09:30', '10:00'), { id: 'bad', teacherId: 't-ben', roomId: 'r-tod', date: MONDAY }] });
        const el = render(input);
        el.covers = input.covers;
        return Promise.resolve().then(() => {
            const under = segs(el, 'r-tod').find((s) => marks(s).includes('kv-mark-under'));
            expect(under.getAttribute('aria-label')).toBe('Toddlers, 9:00 AM to 11:00 AM: 1 of 2 teachers, 1 under. Assign cover, or see who is covering.');
            const assign = jest.fn();
            el.addEventListener('assigncover', assign);
            under.click();
            expect(assign.mock.calls[0][0].detail).toEqual({ roomId: 'r-tod', start: '09:00', end: '11:00' });
            el.covers = undefined;
            return Promise.resolve();
        }).then(() => {
            expect(segs(el, 'r-tod').find((s) => s.dataset.start === '09:00').getAttribute('aria-label')).toMatch(/Assign cover\.$/);
        });
    });
});

describe('SHOW-28 the grid for a screen reader, and with more rooms than fit', () => {
    const hours = { openTime: '07:00', closeTime: '18:00', openWeekdays: [1, 2, 3, 4, 5] };

    test('each room is a list named by the room and what it needs; the hour labels are not read', () => {
        const el = render(data({ absences: [absent('t-ben', '09:00', '11:00')] }));
        expect(all(el, 'ul.column').map((l) => [l.getAttribute('role'), l.getAttribute('aria-label')])).toEqual([
            ['list', 'Toddlers, Needs 2, 1 at nap'],
            ['list', 'Pre-K, Needs 1']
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

    test('a first button goes to the first stretch under, in the center\'s words; none when no room is under', () => {
        const el = render(data({ absences: [absent('t-ben', '09:00', '11:00')] }), { room: 'class', under: 'short' });
        const skip = el.shadowRoot.querySelector('.skip');
        expect(skip.textContent).toBe('Go to the 1 class short');
        skip.click();
        expect(el.shadowRoot.activeElement).toBe(segs(el, 'r-tod').find((s) => s.dataset.assign === 'true'));
        expect(render(data()).shadowRoot.querySelector('.skip')).toBeNull();
        const two = data({ absences: [absent('t-ben', '09:00', '11:00'), absent('t-dov', '09:00', '10:00')] });
        expect(render(two).shadowRoot.querySelector('.skip').textContent).toBe('Go to the 2 rooms under');
    });

    test('with more rooms than fit, it says which are in view, again as it scrolls or the window resizes', async () => {
        const el = render(data(), { rooms: 'classes' });
        const scroller = el.shadowRoot.querySelector('.scroller');
        expect(el.shadowRoot.querySelector('.shown')).toBeNull();
        Object.defineProperty(scroller, 'clientWidth', { configurable: true, value: 64 + 104 + 50 });
        window.dispatchEvent(new Event('resize'));
        await Promise.resolve();
        expect(el.shadowRoot.querySelector('.shown').textContent).toBe('Classes 1–1 of 2');
        scroller.scrollLeft = 104;
        scroller.dispatchEvent(new CustomEvent('scroll'));
        await Promise.resolve();
        expect(el.shadowRoot.querySelector('.shown').textContent).toBe('Classes 2–2 of 2');
        Object.defineProperty(scroller, 'clientWidth', { configurable: true, value: 2000 });
        scroller.scrollLeft = 0;
        scroller.dispatchEvent(new CustomEvent('scroll'));
        await Promise.resolve();
        expect(el.shadowRoot.querySelector('.shown')).toBeNull();
        document.body.removeChild(el);
        window.dispatchEvent(new Event('resize'));
    });
});
