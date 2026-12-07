import { createElement } from 'lwc';
import KvellDailyView from 'c/kvellDailyView';
import { planDay } from 'c/coverageRules';
import { placesById } from 'c/coveragePlaces';
import { programCenter, MONDAY, SATURDAY } from '../../../../../../preview/testCenters';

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
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

afterEach(() => {
    while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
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
        expect(last.title).toBe('After-School Club, Pre-K: Needs 2');
        expect(last.querySelector('.sr').textContent).toBe('Pre-K. Needs 2');
        const list = el.shadowRoot.querySelector('ul.column[data-room-id="p-club"]');
        expect(list.getAttribute('aria-label')).toBe('After-School Club, Pre-K, Needs 2');
        expect(list.className).toContain('column_program');
        // A typed place, not a room, is said the same way.
        const gym = render(SATURDAY);
        expect(heads(gym)[0].title).toBe('Saturday Family Gym, Gym: Needs 2');
    });

    test('SHOW-113 its stretches show numbers only ("0 of 2"), with the rest on hover; its name is a link to the Calendar', () => {
        const el = render(MONDAY);
        const under = segs(el, 'p-club').find((s) => s.dataset.start === '15:30');
        expect(under.querySelector('.seg-label').textContent).toBe('0 of 2');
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

    test('SHOW-115 a cover naming the program counts in its column ("1 of 2") and opens who is covering there', () => {
        const cover = { id: 'c1', teacherId: 't-ana', programId: 'p-gym', date: SATURDAY, start: '09:00', end: '12:00' };
        const el = render(SATURDAY, { covers: [cover] });
        const seg = segs(el, 'p-gym').find((s) => s.dataset.start === '09:00');
        expect(seg.querySelector('.seg-label').textContent).toBe('1 of 2');
        expect(seg.getAttribute('aria-label')).toMatch(/Assign cover, or see who is covering\.$/);
        const covered = render(SATURDAY, { covers: [cover, { ...cover, id: 'c2', teacherId: 't-ben' }] });
        const full = segs(covered, 'p-gym').find((s) => s.dataset.start === '09:00');
        expect([full.querySelector('.seg-label').textContent, full.className.includes('kv-mark-ok')]).toEqual(['2 of 2', true]);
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
        const el = render(SATURDAY, {}, { closedText: "Saturday, December 12 is a closed day. The center doesn't open on Saturdays.", nextOpenDay: '2026-12-14' });
        const card = el.shadowRoot.querySelector('.closed-day');
        expect(card.querySelector('.closed-text').textContent).toBe("Saturday, December 12 is a closed day. The center doesn't open on Saturdays.");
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

describe('SHOW-117 SHOW-118 counting rooms and programs apart', () => {
    test('SHOW-118 the link to the stretches under counts rooms and special programs apart, in the center\'s words', () => {
        const monday = render(MONDAY, { absences: [{ id: 'a1', teacherId: 't-ben', date: MONDAY, start: '09:00', end: '11:00' }] });
        expect(monday.shadowRoot.querySelector('.skip').textContent).toBe('Go to the 1 room and 1 special program under');
        expect(render(SATURDAY).shadowRoot.querySelector('.skip').textContent).toBe('Go to the 1 special program under');
        const renamed = render(SATURDAY, {}, { words: { program: 'event', programs: 'events' } });
        expect(renamed.shadowRoot.querySelector('.skip').textContent).toBe('Go to the 1 event under');
        const two = render(MONDAY, { programDays: [...programCenter().programDays, { id: 'pd-x', programId: 'p-gym', date: MONDAY, repeatUntil: null, skippedDates: [], start: null, end: null }] });
        expect(two.shadowRoot.querySelector('.skip').textContent).toBe('Go to the 2 special programs under');
    });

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
