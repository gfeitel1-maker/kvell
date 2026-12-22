import fs from 'fs';
import path from 'path';
import { createElement } from 'lwc';
import KvellDailyView from 'c/kvellDailyView';
import { planDay } from 'kvell-test/testRules';
import { placesById } from 'c/coveragePlaces';
import { programCenter, MONDAY, SATURDAY } from 'kvell-test/testCenters';
import { flushTask as flush, clearPage } from 'kvell-test/testSupport';

// Special programs on Coverage (D106): the small center with a Saturday Family Gym in the Gym
// (9:00 AM to 12:00 PM, needs 2, on Saturday 12) and an After-School Club in Pre-K on Monday
// (3:30 PM to 6:00 PM, 12 Pre-K children). Nobody covers either unless a test says so. Invented.

function render(date, overrides = {}, input = {}) {
    const data = programCenter(overrides);
    const el = createElement('c-kvell-daily-view', { is: KvellDailyView });
    el.plan = planDay(data, date);
    el.rooms = [...placesById(data).values()];
    el.covers = (data.covers ?? []).filter((c) => c.date === date);
    Object.assign(el, input);
    document.body.appendChild(el);
    return el;
}

const heads = (el) => [...el.shadowRoot.querySelectorAll('.head .room-head')];
const segs = (el, id) => [...el.shadowRoot.querySelectorAll(`.column[data-room-id="${id}"] .seg`)];

afterEach(() => {
    clearPage();
});

describe('SHOW-113 a special program is its own column after the rooms', () => {
    test('SHOW-113 headed by its name only, after every room; where it is joins what it needs on hover and for a screen reader', () => {
        const el = render(MONDAY);
        const all = heads(el);
        const last = all[all.length - 1];
        expect(last.dataset.roomId).toBe('p-club');
        expect(all.slice(0, -1).every((h) => !h.className.includes('room-head_program'))).toBe(true);
        expect(last.className).toContain('room-head_program');
        expect(last.querySelector('.room-name').textContent).toBe('After-School Club');
        expect(last.title).toBe('After-School Club, Pre-K: Needs 2. Under 3:30 PM to 6:00 PM.');
        expect(last.querySelector('.sr').textContent).toBe('Pre-K. Needs 2');
        const list = el.shadowRoot.querySelector('ul.column[data-room-id="p-club"]');
        expect(list.getAttribute('aria-label')).toBe('After-School Club, Pre-K, Needs 2. Under 3:30 PM to 6:00 PM.');
        expect(list.className).toContain('column_program');
        // A typed place, not a room, is said the same way.
        const gym = render(SATURDAY);
        expect(heads(gym)[0].title).toBe('Saturday Family Gym, Gym: Needs 2. Under 9:00 AM to 12:00 PM.');
    });

    test('SHOW-113 SHOW-201 its stretches show their staffing as a room\'s do, with the rest on hover; its name is a link to the Calendar', () => {
        const el = render(MONDAY);
        const under = segs(el, 'p-club').find((s) => s.dataset.start === '15:30');
        expect([...under.querySelectorAll('.kv-dot')].map((d) => d.className)).toEqual(['kv-dot', 'kv-dot']);
        expect(under.title).toBe('After-School Club, 3:30 PM to 6:00 PM: 0 teachers, needs 2, 2 under.');
        const name = heads(el).at(-1).querySelector('.room-name');
        expect(name.getAttribute('aria-label')).toBe('After-School Club, Pre-K: open the Calendar');
        const open = jest.fn();
        el.addEventListener('openroom', open);
        name.click();
        expect(open.mock.calls[0][0].detail).toEqual({ roomId: 'p-club' });
    });
});

describe('ROOMS-44 a special program outside its hours', () => {
    test('ROOMS-44 is grey before it starts and after it ends, said "not running yet" and "finished", never "closed"', () => {
        const el = render(MONDAY);
        const before = segs(el, 'p-club')[0];
        expect(before.className).toContain('kv-mark-closed');
        expect(before.title).toMatch(/: not running yet\.$/);
        expect(before.getAttribute('aria-hidden')).toBe('true');
        // The club placed on Monday for 3:30 PM to 5:00 PM only: finished after.
        const short = render(MONDAY, { programDays: [{ id: 'pd-club', programId: 'p-club', date: MONDAY, repeatUntil: null, skippedDates: [], start: null, end: '17:00' }] });
        const after = segs(short, 'p-club').at(-1);
        expect([after.className.includes('kv-mark-closed'), after.title]).toEqual([true, 'After-School Club, 5:00 PM to 6:00 PM: finished.']);
    });
});

describe('SHOW-115 a short program stretch works as a room\'s', () => {
    test('SHOW-115 striped as under; choosing it opens Assign cover for the program, by its id', () => {
        const el = render(SATURDAY);
        const under = segs(el, 'p-gym').find((s) => s.dataset.start === '09:00');
        expect(under.tagName).toBe('BUTTON');
        expect(under.className).toContain('kv-mark-under');
        expect(under.dataset.assign).toBe('true');
        const assign = jest.fn();
        el.addEventListener('assigncover', assign);
        under.click();
        expect(assign.mock.calls[0][0].detail).toEqual({ roomId: 'p-gym', start: '09:00', end: '12:00' });
    });

    test('SHOW-115 a cover naming the program counts in its column (one of two dots filled) and opens who is covering there', () => {
        const cover = { id: 'c1', teacherId: 't-ana', programId: 'p-gym', date: SATURDAY, start: '09:00', end: '12:00' };
        const el = render(SATURDAY, { covers: [cover] });
        const seg = segs(el, 'p-gym').find((s) => s.dataset.start === '09:00');
        expect([...seg.querySelectorAll('.kv-dot')].map((d) => d.className)).toEqual(['kv-dot kv-dot_there', 'kv-dot']);
        expect(seg.getAttribute('aria-label')).toMatch(/Open the room\.$/);
        const covered = render(SATURDAY, { covers: [cover, { ...cover, id: 'c2', teacherId: 't-ben' }] });
        const full = segs(covered, 'p-gym').find((s) => s.dataset.start === '09:00');
        expect([full.querySelector('.seg-label'), full.className.includes('kv-mark-ok')]).toEqual([null, true]);
        const show = jest.fn();
        covered.addEventListener('showcovers', show);
        full.click();
        expect(show.mock.calls[0][0].detail).toEqual({ roomId: 'p-gym', start: '09:00', end: '12:00' });
    });

    test('SHOW-115 choosing it widens the program\'s column in place, as for a room', async () => {
        const el = render(SATURDAY, {}, { chosen: { roomId: 'p-gym', start: '09:00', end: '12:00' } });
        await flush();
        const head = heads(el)[0];
        expect(head.className).toContain('room-head_wide');
        expect(head.querySelector('.wide-label').textContent).toBe('Saturday Family Gym · Cover');
        expect(el.shadowRoot.querySelector('ul.column[data-room-id="p-gym"] .expand')).not.toBeNull();
    });
});

describe('SHOW-114 SHOW-116 a closed day with a special program running', () => {
    test('SHOW-114 the closed-day sentence, then one line for each program running, then the grid of the programs alone', () => {
        const el = render(SATURDAY, {}, { closedText: "Not open on Sat, Dec 12.", nextOpenDay: '2026-12-14' });
        const card = el.shadowRoot.querySelector('.closed-day');
        expect(card.querySelector('.closed-text').textContent).toBe("Not open on Sat, Dec 12.");
        expect([...card.querySelectorAll('.program-runs')].map((p) => p.textContent)).toEqual(['Saturday Family Gym runs 9:00 AM to 12:00 PM.']);
        expect(card.querySelector('[data-action="next-open-day"]')).not.toBeNull();
        expect(heads(el).map((h) => h.dataset.roomId)).toEqual(['p-gym']);
        expect(el.shadowRoot.querySelectorAll('ul.column')).toHaveLength(1);
    });

    test('SHOW-114 a closed day with no program running shows the sentence alone, as before', () => {
        const el = render(SATURDAY, { programDays: [] });
        expect(el.shadowRoot.querySelector('.closed-day .closed-text')).not.toBeNull();
        expect(el.shadowRoot.querySelector('.program-runs')).toBeNull();
        expect(el.shadowRoot.querySelector('.scroller')).toBeNull();
    });

    test('SHOW-116 the grid draws at least 6 hours from the program\'s start, so Assign cover has room beside it', () => {
        const el = render(SATURDAY);
        const labels = [...el.shadowRoot.querySelectorAll('.gutter .hour')].map((h) => h.textContent);
        expect(labels).toEqual(['9 AM', '10 AM', '11 AM', '12 PM', '1 PM', '2 PM']);
        const all = segs(el, 'p-gym');
        expect(all.at(-1).title).toMatch(/12:00 PM to 3:00 PM: finished\.$/);
    });
});

describe('SHOW-117 counting rooms and programs apart', () => {
    test('SHOW-117 while some columns are out of view, the rooms are counted as rooms and the programs apart', async () => {
        // 2 rooms and the After-School Club; 2 columns fit.
        const el = render(MONDAY);
        const scroller = el.shadowRoot.querySelector('.scroller');
        Object.defineProperty(scroller, 'clientWidth', { configurable: true, value: 64 + 2 * 104 + 10 });
        window.dispatchEvent(new Event('resize'));
        await flush();
        // The day opens on its first stretch under, the club's (SHOW-87): only the program is in view.
        expect(el.shadowRoot.querySelector('.shown').textContent).toBe('Special programs 1–1 of 1');
        scroller.scrollLeft = 0;
        scroller.dispatchEvent(new CustomEvent('scroll'));
        await flush();
        expect(el.shadowRoot.querySelector('.shown').textContent).toBe('Rooms 1–2 of 2 · 1 special program');
        document.body.removeChild(el);
        window.dispatchEvent(new Event('resize'));
    });
});

describe('SHOW-621 D209 the count at the right end of the age-group row', () => {
    test('SHOW-621 the count sits in the grid\'s frame over the age-group row, with nothing above the grid', async () => {
        const el = render(MONDAY);
        const scroller = el.shadowRoot.querySelector('.scroller');
        Object.defineProperty(scroller, 'clientWidth', { configurable: true, value: 64 + 2 * 104 + 10 });
        window.dispatchEvent(new Event('resize'));
        await flush();
        const shown = el.shadowRoot.querySelector('.shown');
        expect([shown.parentElement.classList.contains('frame'), shown.nextElementSibling, shown.getAttribute('aria-hidden')]).toEqual([true, scroller, 'true']);
        // No band above the grid any more: the frame is the first thing drawn on the open day.
        expect(el.shadowRoot.querySelector('.above')).toBeNull();
        expect(el.shadowRoot.querySelector('.frame').previousElementSibling).toBeNull();
        const own = fs.readFileSync(path.join(__dirname, '..', 'kvellDailyView.css'), 'utf8');
        // At the top right of the frame, over the frozen head (z-index 4) and the scroll shade (5), on the group row's grey.
        expect(own).toMatch(/\.shown \{[^}]*position: absolute;[^}]*top: 1px;[^}]*right: 1px;[^}]*z-index: 6;[^}]*padding: var\(--kv-space-1\)[^}]*var\(--kv-grey\)[^}]*font-size: var\(--kv-text-sm\);/);
        document.body.removeChild(el);
        window.dispatchEvent(new Event('resize'));
    });

    test('SHOW-621 where it would hide an age group\'s name it sits just above the board\'s right end, and back in the row once it wouldn\'t', async () => {
        const el = render(MONDAY);
        const scroller = el.shadowRoot.querySelector('.scroller');
        Object.defineProperty(scroller, 'clientWidth', { configurable: true, value: 64 + 2 * 104 + 10 });
        window.dispatchEvent(new Event('resize'));
        await flush();
        const shown = () => el.shadowRoot.querySelector('.shown');
        expect(shown().className).toBe('shown kv-label');
        // Laid out: the frame 0 to 600px; the count 200px wide in the row (176px of text, 24px padding).
        let nameAt = 100; // where the last group's name starts
        const rect = (left, right) => ({ left, right, width: right - left, top: 0, bottom: 20, height: 20 });
        const spy = jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function box() {
            if (this.classList.contains('frame')) return rect(0, 600);
            if (this.classList.contains('room-group-name')) return rect(nameAt, nameAt + 60);
            if (this.classList.contains('room-group')) return rect(nameAt - 8, 600);
            return rect(0, 0);
        });
        const width = jest.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function w() {
            return this.classList.contains('shown') ? (this.classList.contains('shown_above') ? 176 : 200) : 0;
        });
        try {
            // A name ending at 160px: clear of the count (from 399px), so it stays in the row.
            window.dispatchEvent(new Event('resize'));
            await flush();
            expect(shown().className).toBe('shown kv-label');
            // A group starting at 380px: its name, to 440px, would be under the count, so the count goes above.
            nameAt = 380;
            window.dispatchEvent(new Event('resize'));
            await flush();
            expect(shown().className).toBe('shown kv-label shown_above');
            // Measured as in the row even while above (its padding counted), so it stays there, steady.
            window.dispatchEvent(new Event('resize'));
            await flush();
            expect(shown().className).toBe('shown kv-label shown_above');
            nameAt = 100;
            window.dispatchEvent(new Event('resize'));
            await flush();
            expect(shown().className).toBe('shown kv-label');
        } finally {
            spy.mockRestore();
            width.mockRestore();
        }
        const own = fs.readFileSync(path.join(__dirname, '..', 'kvellDailyView.css'), 'utf8');
        // Above, it takes the space already between the day line and the board: the board doesn't move.
        expect(own).toMatch(/\.shown_above \{[^}]*top: auto;[^}]*bottom: 100%;[^}]*background: none;[^}]*line-height: calc\(4 \* var\(--kv-space-1\) - 2px\);/);
        document.body.removeChild(el);
        window.dispatchEvent(new Event('resize'));
    });
});

describe('SHOW-621 the count follows the board\'s own width', () => {
    test('SHOW-621 the board narrowed or widened without the window (the menu folded) is measured again', async () => {
        const watched = [];
        let fire = () => {};
        global.ResizeObserver = class {
            constructor(fn) {
                fire = fn;
            }
            observe(el) {
                watched.push(el);
            }
            unobserve() {}
            disconnect() {}
        };
        try {
            const el = render(MONDAY);
            await flush();
            const scroller = el.shadowRoot.querySelector('.scroller');
            expect(watched).toEqual([scroller]);
            expect(el.shadowRoot.querySelector('.shown')).toBeNull(); // all fit
            // The board narrows with no window resize: the count comes, from the board's own size.
            Object.defineProperty(scroller, 'clientWidth', { configurable: true, value: 64 + 2 * 104 + 10 });
            fire();
            await flush();
            // As SHOW-117: the day opens on its first stretch under, the club's.
            expect(el.shadowRoot.querySelector('.shown').textContent).toBe('Special programs 1–1 of 1');
            document.body.removeChild(el);
        } finally {
            delete global.ResizeObserver;
        }
    });
});
