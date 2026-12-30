import { createElement } from 'lwc';
import KvellApp from 'c/kvellApp';
import { addDays } from 'kvell-test/testRules';
import { smallCenter, leadCenter, MONDAY, TUESDAY, NEXT_MONDAY } from 'kvell-test/testCenters';
import { flush, clearPage, placeIn } from 'kvell-test/testSupport';
import { testHost } from 'kvell-test/testHost';

async function render(data = smallCenter({ absences: [{ id: 'a1', teacherId: 't-dov', date: MONDAY, start: '09:00', end: '10:00' }] }), { onToday = true } = {}) {
    const el = createElement('c-kvell-app', { is: KvellApp });
    el.data = data;
    el.today = MONDAY;
    document.body.appendChild(el);
    // Kvell opens on Today (SHOW-638); choosing it again from the list of screens changes nothing.
    if (onToday) {
        el.shadowRoot.querySelector('c-kvell-nav')?.dispatchEvent(new CustomEvent('navigate', { detail: { screen: 'home' } }));
        await Promise.resolve();
        el.shadowRoot.activeElement?.blur(); // as Kvell opens, focus on the page itself
    }
    return el;
}

/** Choose a screen from the list on the left. */
function go(el, screen, extra = {}) {
    el.shadowRoot.querySelector('c-kvell-nav').dispatchEvent(new CustomEvent('navigate', { detail: { screen, ...extra } }));
}

async function renderDay(data) {
    const el = await render(data);
    go(el, 'day');
    await Promise.resolve();
    return el;
}

const view = (el) => el.shadowRoot.querySelector('c-kvell-daily-view');
/** A stretch chosen on a room's week, which opens it on Coverage (This week opens its own over itself, SHOW-70). */
async function fromRoomWeek(el, detail) {
    go(el, 'room', { roomId: detail.roomId });
    await flush();
    el.shadowRoot.activeElement?.blur();
    el.shadowRoot.querySelector('c-kvell-room-week').dispatchEvent(new CustomEvent('openday', { detail }));
}
const nav = (el, which) => el.shadowRoot.querySelector(`[data-nav="${which}"]`);
// What a holder loads around today (Mon, Dec 7): the month from its 1st, and 31 days on.
const TODAYS = { from: '2026-12-01', to: '2027-01-07' };

/**
 * A holder as kvellSalesforceApp is: it loads around a date only when the days asked for aren't
 * held, from a week before (or the 1st of its month) to 31 days after.
 */
function holder(el) {
    const asked = jest.fn((e) => {
        const { date, from = date, to = date } = e.detail;
        const held = el.data.range;
        if (from >= held.from && to <= held.to) return;
        const monthStart = `${date.slice(0, 7)}-01`;
        const weekBack = addDays(date, -7);
        el.data = { ...el.data, range: { from: monthStart < weekBack ? monthStart : weekBack, to: addDays(date, 31) } };
    });
    el.addEventListener('needdata', asked);
    return asked;
}

afterEach(() => {
    clearPage();
    jest.useRealTimers(); // a test that pins the clock gives it back, even when it fails
});

describe('Kvell app shell', () => {
    test('ACT-1 opens on today and plans it', async () => {
        const el = await renderDay();
        expect(el.shadowRoot.querySelector('[data-action="choose-date"]').textContent).toBe('Mon, Dec 7, 2026');
        expect(view(el).plan.date).toBe(MONDAY);
        expect(view(el).rooms).toHaveLength(2);
        // D194: no Today button; on today no Back to today mark either.
        expect(nav(el, 'today')).toBeNull();
    });

    test('ACT-1 ACT-2 moving between days plans the new day and asks for its records', async () => {
        const el = await renderDay();
        const needed = jest.fn();
        el.addEventListener('needdata', needed);
        nav(el, 'next').click();
        await flush();
        expect(view(el).plan.date).toBe(TUESDAY);
        expect(nav(el, 'today').getAttribute('aria-label')).toBe('Back to today');
        expect(needed.mock.calls[0][0].detail).toEqual({ date: TUESDAY });
        nav(el, 'previous').click();
        nav(el, 'previous').click();
        await flush();
        expect(view(el).plan.date).toBe('2026-12-06');
        nav(el, 'today').click();
        await flush();
        expect(view(el).plan.date).toBe(MONDAY);
    });

    test('ACT-5 ACT-6 choosing an under stretch opens the room\'s pop-up; placing someone asks to save that cover', async () => {
        const el = await renderDay();
        const saved = jest.fn();
        el.addEventListener('save', saved);
        view(el).dispatchEvent(new CustomEvent('assigncover', { detail: { roomId: 'r-pre', start: '09:00', end: '10:00' } }));
        await flush();
        const panel = el.shadowRoot.querySelector('c-kvell-room-popup');
        expect([panel.request, panel.date, panel.plan.date]).toEqual([{ roomId: 'r-pre', start: '09:00', end: '10:00', fine: null }, MONDAY, MONDAY]);
        placeIn(panel, 't-cara');
        await flush();
        expect(saved.mock.calls[0][0].detail).toEqual({
            change: { type: 'addCover', cover: { teacherId: 't-cara', roomId: 'r-pre', date: MONDAY, start: '09:00', end: '10:00' }, token: expect.any(String) }
        });
        // It stays open on the room (SHOW-209), until Close.
        expect(el.shadowRoot.querySelector('c-kvell-room-popup')).not.toBeNull();
    });

    test('ACT-83 a break skipped in the pop-up goes with the cover\'s first piece, as one change', async () => {
        const el = await renderDay();
        const saved = jest.fn();
        el.addEventListener('save', saved);
        view(el).dispatchEvent(new CustomEvent('assigncover', { detail: { roomId: 'r-pre', start: '09:00', end: '10:00' } }));
        await flush();
        const skip = { type: 'saveRecord', kind: 'dayChange', record: { teacherId: 't-cara', date: MONDAY, kind: 'break', usualStart: '09:30', usualEnd: '10:00', start: null, end: null } };
        el.shadowRoot.querySelector('c-kvell-room-popup').dispatchEvent(new CustomEvent('place', { detail: { teacherId: 't-cara', times: [{ start: '09:00', end: '09:30' }, { start: '09:45', end: '10:00' }], dayChanges: [skip] } }));
        await flush();
        const sent = saved.mock.calls.map((c) => c[0].detail.change);
        expect(sent.map((c) => c.dayChanges)).toEqual([[skip], undefined]);
        expect(sent.map((c) => c.cover.start)).toEqual(['09:00', '09:45']);
    });

    test('ACT-17 choosing a screen tells whatever holds the records, so it can work out today again', async () => {
        const el = await render();
        const shown = jest.fn();
        el.addEventListener('shown', shown);
        go(el, 'calendar');
        go(el, 'nowhere');
        await flush();
        expect(shown.mock.calls.map((c) => c[0].detail)).toEqual([{ screen: 'calendar' }]);
    });

    test('ACT-16 D200 once a cover is answered, the saved line says it and the board doesn\'t again; a refusal in its own words', async () => {
        const data = smallCenter({ words: { covering: 'subbing in' }, rooms: smallCenter().rooms.map((r) => (r.id === 'r-pre' ? { ...r, name: ' Pre-K 2 ' } : r)) });
        const el = await renderDay(data);
        const sent = [];
        el.addEventListener('save', (e) => sent.push(e.detail.change));
        const status = () => el.shadowRoot.querySelector('.day-status');
        const choose = async (teacherId, start = '09:00', end = '10:00') => {
            view(el).dispatchEvent(new CustomEvent('assigncover', { detail: { roomId: 'r-pre', start, end } }));
            await flush();
            placeIn(el.shadowRoot.querySelector('c-kvell-room-popup'), teacherId);
            await flush();
            return sent.at(-1).token;
        };
        const token = await choose('t-cara', '10:45', '11:15');
        expect(status().getAttribute('role')).toBe('status');
        // Nothing is said until the save is answered: new records alone don't say it saved.
        el.data = { ...data };
        await flush();
        expect(status().textContent).toBe('');
        el.saved = { token: 'someone-else', ok: true, error: null };
        await flush();
        expect(status().textContent).toBe('');
        el.saved = { token, ok: true, error: null };
        await flush();
        // D200: saved, it is said in the saved line (the holder's words), never again on the board.
        expect(status().textContent).toBe('');
        expect(el.shadowRoot.querySelector('.saved-line .day-status')).toBe(status());
        // A second answer to the same token says nothing new; opening Assign cover again clears it.
        view(el).dispatchEvent(new CustomEvent('assigncover', { detail: { roomId: 'r-pre', start: '09:00', end: '10:00' } }));
        await flush();
        expect(status().textContent).toBe('');
        el.shadowRoot.querySelector('c-kvell-room-popup').dispatchEvent(new CustomEvent('close'));
        await flush();
        // Refused: the refusal's own words.
        const refused = await choose('t-dov');
        el.saved = { token: refused, ok: false, error: 'This teacher is already covering then.' };
        await flush();
        expect(status().textContent).toBe("Cover for Dov Test in Pre-K 2 wasn't saved: This teacher is already covering then.");
        // Moving to another day clears it; a refusal with no words still says it wasn't saved.
        nav(el, 'next').click();
        await flush();
        expect(status().textContent).toBe('');
        nav(el, 'previous').click();
        await flush();
        const silent = await choose('t-ana');
        el.saved = { token: silent, ok: false };
        await flush();
        expect(status().textContent).toBe("Cover for Ana Example in Pre-K 2 wasn't saved: please try again.");
        // A teacher or room gone from the records reads "(no name)"; another screen clears the line.
        const gone = await choose('t-gone');
        el.saved = { token: gone, ok: true, error: null };
        await flush();
        expect(status().textContent).toBe('');
        go(el, 'home');
        await flush();
        go(el, 'day');
        await flush();
        expect(status().textContent).toBe('');
        el.saved = null;
        await flush();
        expect(el.saved).toBeNull();
    });

    test('ACT-16 every cover waited for is answered, each by its own token; one for a day no longer shown names its day', async () => {
        const el = await renderDay();
        const sent = [];
        el.addEventListener('save', (e) => sent.push(e.detail.change));
        const status = () => el.shadowRoot.querySelector('.day-status');
        const choose = async (teacherId) => {
            view(el).dispatchEvent(new CustomEvent('assigncover', { detail: { roomId: 'r-pre', start: '09:00', end: '10:00' } }));
            await flush();
            placeIn(el.shadowRoot.querySelector('c-kvell-room-popup'), teacherId);
            await flush();
            return sent.at(-1).token;
        };
        // Two covers chosen before either is answered: the first refused, the second saved. Both are said.
        const first = await choose('t-dov');
        const second = await choose('t-cara');
        el.saved = { token: first, ok: false, error: 'This teacher is already covering then.' };
        el.saved = { token: second, ok: true, error: null };
        await flush();
        expect(status().textContent).toBe("Cover for Dov Test in Pre-K wasn't saved: This teacher is already covering then.");
        // An answer arriving after the admin moved to another day names the cover's own day.
        const late = await choose('t-ana');
        nav(el, 'next').click();
        await flush();
        expect(status().textContent).toBe('');
        el.saved = { token: late, ok: false, error: 'Refused.' };
        await flush();
        expect(status().textContent).toBe("Cover for Ana Example in Pre-K on Mon, Dec 7 wasn't saved: Refused.");
        // An answer arriving while another screen is shown isn't said, and isn't waiting on the grid either.
        const away = await choose('t-ben');
        go(el, 'calendar');
        el.saved = { token: away, ok: true, error: null };
        go(el, 'day');
        await flush();
        expect(status().textContent).toBe('');
    });

    test('ACT-5 SHOW-15 closing the panel, or moving to another day, puts it away', async () => {
        const el = await renderDay();
        const saved = jest.fn();
        el.addEventListener('save', saved);
        view(el).dispatchEvent(new CustomEvent('assigncover', { detail: { roomId: 'r-pre', start: '09:00', end: '10:00' } }));
        await flush();
        el.shadowRoot.querySelector('c-kvell-room-popup').dispatchEvent(new CustomEvent('close'));
        await flush();
        expect(el.shadowRoot.querySelector('c-kvell-room-popup')).toBeNull();
        view(el).dispatchEvent(new CustomEvent('assigncover', { detail: { roomId: 'r-pre', start: '09:00', end: '10:00' } }));
        await flush();
        nav(el, 'next').click();
        await flush();
        expect(el.shadowRoot.querySelector('c-kvell-room-popup')).toBeNull();
        expect(saved).not.toHaveBeenCalled();
    });

    test('ACT-5 SHOW-26 records reloading with Assign cover\'s room made inactive, or gone, close it and keep the frame working', async () => {
        for (const change of [(rooms) => rooms.map((r) => (r.id === 'r-pre' ? { ...r, active: false } : r)), (rooms) => rooms.filter((r) => r.id !== 'r-pre')]) {
            const el = await renderDay();
            const saved = jest.fn();
            el.addEventListener('save', saved);
            view(el).dispatchEvent(new CustomEvent('assigncover', { detail: { roomId: 'r-pre', start: '07:00', end: '18:00' } }));
            await flush();
            expect(el.shadowRoot.querySelector('c-kvell-room-popup')).not.toBeNull();
            const data = smallCenter();
            el.data = { ...data, rooms: change(data.rooms) };
            await flush();
            expect(el.shadowRoot.querySelector('c-kvell-room-popup')).toBeNull();
            expect(el.shadowRoot.activeElement).toBe(el.shadowRoot.querySelector('.title'));
            expect(view(el).plan.date).toBe(MONDAY);
            expect(saved).not.toHaveBeenCalled();
            document.body.removeChild(el);
        }
    });

    test('new data replans the same day; before any data, nothing is planned', async () => {
        const el = createElement('c-kvell-app', { is: KvellApp });
        document.body.appendChild(el);
        go(el, 'day');
        await flush();
        expect([view(el), el.shadowRoot.querySelector('.loading').textContent, el.shadowRoot.querySelector('.date')]).toEqual([null, 'Loading…', null]);
        el.today = MONDAY;
        el.data = smallCenter();
        await flush();
        expect(view(el).plan.rooms.find((r) => r.roomId === 'r-pre').under).toEqual([]);
        expect(el.data.rooms).toHaveLength(2);
        expect(el.today).toBe(MONDAY);
    });
});

describe('Kvell app shell, records not yet loaded', () => {
    test('SHOW-22 Coverage\'s week or month asking for days it doesn\'t hold is passed on to whoever holds the records', async () => {
        const el = createElement('c-kvell-app', { is: KvellApp });
        el.data = { ...smallCenter(), range: { from: MONDAY, to: TUESDAY } };
        el.today = MONDAY;
        document.body.appendChild(el);
        const asked = jest.fn();
        el.addEventListener('needdata', asked);
        go(el, 'day');
        await flush();
        el.shadowRoot.querySelector('[data-view="month"]').click();
        await flush();
        asked.mockClear();
        el.shadowRoot.querySelector('c-kvell-calendar').dispatchEvent(new CustomEvent('needdata', { detail: { date: '2027-01-01', to: '2027-01-31' } }));
        expect(asked.mock.calls.map((c) => c[0].detail)).toEqual([{ date: '2027-01-01', to: '2027-01-31' }]);
    });

    test('ACT-2 a day outside the records held says Loading instead of planning without them', async () => {
        const el = createElement('c-kvell-app', { is: KvellApp });
        el.data = { ...smallCenter(), range: { from: MONDAY, to: TUESDAY } };
        el.today = MONDAY;
        document.body.appendChild(el);
        go(el, 'day');
        await flush();
        expect(view(el).plan.date).toBe(MONDAY);
        nav(el, 'previous').click();
        await flush();
        expect(view(el)).toBeNull();
        expect(el.shadowRoot.querySelector('.loading').textContent).toBe('Loading…');
        el.data = { ...smallCenter(), range: { from: '2026-11-29', to: TUESDAY } };
        await flush();
        expect(view(el).plan.date).toBe('2026-12-06');
    });
});

describe('Kvell app shell, home', () => {
    test('SHOW-16 SHOW-638 Kvell opens on Today at today, with Coverage one choice away', async () => {
        const el = await render(undefined, { onToday: false });
        await flush();
        const home = el.shadowRoot.querySelector('c-kvell-home');
        expect([Boolean(home), view(el), home.today]).toEqual([true, null, MONDAY]);
        expect(el.shadowRoot.querySelector('c-kvell-nav').items.find((i) => i.current).key).toBe('home');
        // Its arrows are its own week's (SHOW-646), not Coverage's days.
        expect(nav(el, 'next').getAttribute('aria-label')).toBe('Next week');
        go(el, 'day');
        await flush();
        expect([el.shadowRoot.querySelector('c-kvell-home'), view(el).plan.date]).toEqual([null, MONDAY]);
        // The first setup's four cards: four across, two across on a phone.
        const css = require('fs').readFileSync(require('path').join(__dirname, '..', '..', 'kvellFirstSetup', 'kvellFirstSetup.css'), 'utf8');
        expect(css).toMatch(/\.cards \{\s*display: grid;\s*grid-template-columns: repeat\(4, minmax\(0, 1fr\)\);/);
        expect(css).toMatch(/@media \(max-width: 599\.98px\) \{[\s\S]*?\.cards \{\s*grid-template-columns: repeat\(2, minmax\(0, 1fr\)\);/);
    });

    test('SHOW-16 SHOW-640 after midnight, Coverage from the home opens the new today, or the next open day when it is closed; a day chosen on Coverage stays', async () => {
        const el = await render();
        await flush();
        el.today = TUESDAY;
        await flush();
        go(el, 'day');
        await flush();
        expect(view(el).plan.date).toBe(TUESDAY);
        // The new today may arrive after Coverage already shows (the holder answers Coverage's own
        // choice): a grid still on the old today moves with it.
        el.today = '2026-12-09';
        await flush();
        expect(view(el).plan.date).toBe('2026-12-09');
        // A day the admin moved to stays, even when it is today.
        nav(el, 'previous').click();
        nav(el, 'next').click();
        await flush();
        el.today = '2026-12-10';
        await flush();
        expect(view(el).plan.date).toBe('2026-12-09');
        // Today on the grid follows today again; so does a day opened from another screen once the home is chosen.
        nav(el, 'today').click();
        await flush();
        el.today = '2026-12-11';
        await flush();
        expect(view(el).plan.date).toBe('2026-12-11');
        go(el, 'home');
        await flush();
        el.shadowRoot.querySelector('c-kvell-home').dispatchEvent(new CustomEvent('openday', { detail: { date: '2026-12-11' } }));
        await flush();
        el.today = '2026-12-12';
        await flush();
        expect(view(el).plan.date).toBe('2026-12-11');
        go(el, 'home');
        go(el, 'day');
        el.today = '2026-12-10';
        await flush();
        expect(view(el).plan.date).toBe('2026-12-10');
        // SHOW-640: a new today that is closed (a Sunday) moves Coverage to the next open day instead.
        el.today = '2026-12-13';
        await flush();
        expect(view(el).plan.date).toBe('2026-12-14');
    });

    test('SHOW-631 SHOW-70 D236 choosing a room short on This week opens its pop-up over This week at its gap; choosing a day opens that day on Coverage', async () => {
        const el = await render();
        el.shadowRoot.querySelector('c-kvell-home').dispatchEvent(new CustomEvent('openday', { detail: { date: MONDAY, roomId: 'r-pre', start: '09:00', end: '10:00' } }));
        await flush();
        expect([el.shadowRoot.querySelector('c-kvell-home') !== null, view(el), el.shadowRoot.querySelector('c-kvell-room-popup').request]).toEqual([true, null, { roomId: 'r-pre', start: '09:00', end: '10:00', fine: null }]);
        el.shadowRoot.querySelector('c-kvell-room-popup').dispatchEvent(new CustomEvent('close'));
        await flush();
        el.shadowRoot.querySelector('c-kvell-home').dispatchEvent(new CustomEvent('openday', { detail: { date: TUESDAY } }));
        await flush();
        expect([view(el).plan.date, view(el).focusRoom, el.shadowRoot.querySelector('c-kvell-room-popup')]).toEqual([TUESDAY, null, null]);
    });

    test('SHOW-24 SHOW-32 arriving with a stretch chosen, focus goes to the title when Assign cover isn\'t drawn: the records still loading, or a day that can\'t be worked out', async () => {
        const where = (el) => {
            const a = el.shadowRoot.activeElement;
            return a === el.shadowRoot.querySelector('.title') ? 'the title' : a ? a.tagName : 'the page itself';
        };
        const broken = () => {
            const data = smallCenter();
            return { ...data, center: { ...data.center, openTime: 'early' }, range: TODAYS };
        };
        const cases = [
            // Loading: a day after what is held.
            [{ ...smallCenter(), range: TODAYS }, '2027-03-01', 'Loading…'],
            // The center's opening time can't be read, so the rules can't plan the day (ACT-2).
            [broken(), MONDAY, "Today can't be planned yet. Check the center's opening hours in Setup."]
        ];
        for (const [data, date, said] of cases) {
            const el = await render(data);
            await fromRoomWeek(el, { date, roomId: 'r-pre', start: '09:00', end: '10:00' });
            await flush();
            expect([el.shadowRoot.querySelector('p.loading')?.textContent, el.shadowRoot.querySelector('c-kvell-room-popup'), where(el)]).toEqual([said, null, 'the title']);
            document.body.removeChild(el);
        }
    });

    test('SHOW-24 SHOW-32 arriving with a stretch chosen while the records load: the title, then the pop-up takes focus once they come', async () => {
        const el = await render({ ...smallCenter(), range: TODAYS });
        await fromRoomWeek(el, { date: '2027-03-01', roomId: 'r-pre', start: '09:00', end: '10:00' });
        await flush();
        expect(el.shadowRoot.activeElement === el.shadowRoot.querySelector('.title')).toBe(true);
        el.data = { ...smallCenter(), range: { from: TODAYS.from, to: '2027-04-01' } };
        await flush();
        const popup = el.shadowRoot.querySelector('c-kvell-room-popup');
        expect(popup.shadowRoot.activeElement === popup.shadowRoot.querySelector('input.search')).toBe(true);
    });

    test('SHOW-32 arriving from another screen to open the room\'s pop-up, focus goes to its Search, not to the title, and the screen behind is out of reach', async () => {
        const el = await render();
        await fromRoomWeek(el, { date: MONDAY, roomId: 'r-pre', start: '09:00', end: '10:00' });
        await flush();
        const panel = el.shadowRoot.querySelector('c-kvell-room-popup');
        const title = el.shadowRoot.querySelector('.title');
        expect([el.shadowRoot.activeElement === title, el.shadowRoot.activeElement === panel, panel.shadowRoot.activeElement === panel.shadowRoot.querySelector('input.search')]).toEqual([false, true, true]);
        expect([el.shadowRoot.querySelector('.main').inert, el.shadowRoot.querySelector('.side').inert]).toEqual([true, true]);
    });

    test('SHOW-16 SHOW-22 coming back to the home returns to today and asks for its records only when they aren\'t held', async () => {
        const el = await renderDay({ ...smallCenter(), range: TODAYS });
        const needed = jest.fn();
        el.addEventListener('needdata', needed);
        nav(el, 'next').click();
        await flush();
        go(el, 'home');
        await flush();
        const dates = el.shadowRoot.querySelector('.toolbar[data-frame] .date-shown');
        expect([dates.textContent, dates.title]).toEqual(['Dec 7 – 13', 'Dec 7 to 13, 2026']);
        expect(needed.mock.calls.map((c) => c[0].detail)).toEqual([{ date: TUESDAY }]);
        expect(el.shadowRoot.querySelector('c-kvell-home').today).toBe(MONDAY);
        go(el, 'day');
        await flush();
        expect(view(el).plan.date).toBe(MONDAY);
        // The grid moved forty days on: its records replace today's. Back on the home, today's are asked for.
        for (let i = 0; i < 40; i++) nav(el, 'next').click();
        el.data = { ...smallCenter(), range: { from: '2027-01-09', to: '2027-02-16' } };
        await flush();
        go(el, 'home');
        expect(needed.mock.calls.at(-1)[0].detail).toEqual({ date: MONDAY, ...TODAYS });
    });

    test('SETUP-191 the list of screens labels the center\'s own screens with its word for itself', async () => {
        const el = await render({ ...smallCenter(), words: { center: 'co-op' } });
        const nav = () => el.shadowRoot.querySelector('c-kvell-nav');
        expect(nav().items.find((i) => i.separator).label).toBe('Co-op');
    });

    test('SHOW-21 SHOW-601 the list of screens is on every screen; each screen opens with its title, and the current one is marked', async () => {
        const el = await render(smallCenter({ absences: [{ id: 'a1', teacherId: 't-ben', date: MONDAY, start: '09:00', end: '11:00' }] }));
        const nav = () => el.shadowRoot.querySelector('c-kvell-nav');
        // SHOW-601 (D208): daily work first, then the center's own setup under its small label.
        expect(nav().items.map((i) => i.key)).toEqual(['home', 'day', 'calendar', 'leave', 'tosend', 'sep1', 'rooms', 'teachers', 'setup']);
        expect(nav().items.find((i) => i.separator).label).toBe('Center');
        // The first is named "This week" (SHOW-645), never "Today".
        expect(nav().items.find((i) => i.key === 'home').label).toBe('This week');
        // The room short is counted beside Coverage only, not again beside Today (D155).
        expect(nav().items.find((i) => i.key === 'home').badge).toBeFalsy();
        expect(nav().items.filter((i) => i.badge).map((i) => i.key)).toEqual(['day']);
        const screens = [
            ['calendar', 'c-kvell-school-year', 'Calendar'],
            ['rooms', 'c-kvell-rooms', 'Rooms'],
            ['teachers', 'c-kvell-teachers', 'Teachers'],
            ['leave', 'c-kvell-leave', 'Time off'],
            ['tosend', 'c-kvell-to-send', 'To send'],
            ['setup', 'c-kvell-setup', 'Setup']
        ];
        for (const [screen, tag, title] of screens) {
            go(el, screen);
            await flush();
            expect([Boolean(el.shadowRoot.querySelector(tag)), el.shadowRoot.querySelector('.title').textContent, nav().items.find((i) => i.current).key]).toEqual([true, title, screen]);
            expect(el.shadowRoot.querySelector('.date')).toBeNull();
        }
        el.shadowRoot.querySelector('c-kvell-setup').dispatchEvent(new CustomEvent('navigate', { detail: { screen: 'room', roomId: 'r-pre' } }));
        await flush();
        expect([el.shadowRoot.querySelector('c-kvell-room-week').roomId, el.shadowRoot.querySelector('.title').textContent, nav().items.find((i) => i.current).key]).toEqual(['r-pre', 'Pre-K', 'rooms']);
        go(el, 'teacher', { teacherId: 't-ana' });
        await flush();
        expect([el.shadowRoot.querySelector('c-kvell-teacher-week').teacherId, el.shadowRoot.querySelector('.title').textContent, nav().items.find((i) => i.current).key]).toEqual(['t-ana', 'Ana Example', 'teachers']);
        go(el, 'room', { roomId: 'gone' });
        await flush();
        expect(el.shadowRoot.querySelector('.title').textContent).toBe('Room');
        go(el, 'teacher', { teacherId: 'gone' });
        await flush();
        expect(el.shadowRoot.querySelector('.title').textContent).toBe('Teacher');
        go(el, 'payroll');
        await flush();
        expect(el.shadowRoot.querySelector('.title').textContent).toBe('Teacher');
    });

    test('MSG-10 To send is in the list of screens with the drafts waiting beside it; its changes reach the holder; Today opens it', async () => {
        const draft = (id, status = 'draft') => ({ id, teacherId: 't-ana', date: MONDAY, status, channel: 'copy', body: 'Hi', kind: 'new' });
        const el = await render(smallCenter({ messages: [draft('m1'), draft('m2'), draft('m3', 'sent')] }));
        const saved = jest.fn();
        el.addEventListener('save', saved);
        const nav = () => el.shadowRoot.querySelector('c-kvell-nav');
        expect(nav().items.find((i) => i.key === 'tosend')).toMatchObject({ label: 'To send', badge: '2', badgeWords: ', 2 to send' });
        el.shadowRoot.querySelector('c-kvell-home').dispatchEvent(new CustomEvent('navigate', { detail: { screen: 'tosend' } }));
        await flush();
        const screen = el.shadowRoot.querySelector('c-kvell-to-send');
        expect([Boolean(screen), el.shadowRoot.querySelector('.title').textContent]).toEqual([true, 'To send']);
        screen.dispatchEvent(new CustomEvent('save', { detail: { change: { type: 'sendMessages', ids: ['m1'], token: 't' } } }));
        expect(saved.mock.calls[0][0].detail.change).toEqual({ type: 'sendMessages', ids: ['m1'], token: 't' });
        el.data = smallCenter();
        await flush();
        expect(nav().items.find((i) => i.key === 'tosend').badge).toBeUndefined();
    });

    test('MSG-14 the To send count adds the messages that failed to send, said as such (U3)', async () => {
        const message = (id, status) => ({ id, teacherId: 't-ana', date: MONDAY, status, channel: 'email', body: 'Hi', kind: 'new' });
        const el = await render(smallCenter({ messages: [message('m1', 'draft'), message('m2', 'draft'), message('m3', 'failed'), message('m4', 'sent')] }));
        const nav = () => el.shadowRoot.querySelector('c-kvell-nav');
        expect(nav().items.find((i) => i.key === 'tosend')).toMatchObject({ badge: '3', badgeWords: ', 2 to send, 1 failed' });
        el.data = smallCenter({ messages: [message('m3', 'failed')] });
        return Promise.resolve().then(() => {
            expect(nav().items.find((i) => i.key === 'tosend')).toMatchObject({ badge: '1', badgeWords: ', 1 failed' });
        });
    });

    test('SHOW-35 SHOW-134 leaving Setup, Rooms or Teachers with something typed goes at once, asking nothing; only an import still saving asks', async () => {
        const el = await render();
        const saves = [];
        el.addEventListener('save', (e) => saves.push(e.detail.change));
        const inner = (tag) => el.shadowRoot.querySelector(tag).shadowRoot;
        const typeIn = async (tag, selector, value) => {
            const input = inner(tag).querySelector(selector);
            input.value = value;
            input.dispatchEvent(new CustomEvent('input'));
            input.dispatchEvent(new CustomEvent('change'));
            await flush();
        };
        const q = (host, selector) => host.shadowRoot.querySelector(selector);
        const note = () => el.shadowRoot.querySelector('.leave-status');
        const cases = [
            ['setup', 'c-kvell-setup', async () => typeIn('c-kvell-setup', '[data-field="name"]', 'Renamed Center')],
            ['rooms', 'c-kvell-rooms', async () => {
                inner('c-kvell-rooms').querySelector('[data-list="rooms"] button.kv-row[data-id="r-pre"]').click();
                await flush();
                await typeIn('c-kvell-rooms', '[data-field="name"]', 'Pre-K Two');
            }],
            ['teachers', 'c-kvell-teachers', async () => {
                inner('c-kvell-teachers').querySelector('.kv-row[data-id="t-ana"]').click();
                await flush();
                inner('c-kvell-teachers').querySelector('c-kvell-person-popup').shadowRoot.querySelector('[data-fact]').click();
                await flush();
                // The teacher's card is its own piece inside Teachers (TEACH-660).
                const input = inner('c-kvell-teachers').querySelector('c-kvell-teacher-card').shadowRoot.querySelector('[data-field="name"]');
                input.value = 'Ana Renamed';
                input.dispatchEvent(new CustomEvent('input'));
                input.dispatchEvent(new CustomEvent('change'));
                await flush();
            }]
        ];
        for (const [screen, tag, change] of cases) {
            go(el, screen);
            await flush();
            await change();
            go(el, 'leave');
            await flush();
            expect([el.shadowRoot.querySelector(tag), el.shadowRoot.querySelector('.title').textContent, note().textContent]).toEqual([null, 'Time off', '']);
        }
        // Each finished change was sent as the admin worked, before leaving.
        expect(saves.map((c) => [c.type, c.kind ?? null, Boolean(c.token)])).toEqual(expect.arrayContaining([['saveRecord', 'room', true], ['saveRecord', 'teacher', true]]));
        // An import still saving says so and stays; the same screen chosen again goes.
        go(el, 'setup');
        await flush();
        q(el, 'c-kvell-setup').isStillSaving = () => true;
        go(el, 'leave');
        await flush();
        expect([Boolean(q(el, 'c-kvell-setup')), note().textContent, note().getAttribute('role')])
            .toEqual([true, 'The import is still saving. Choosing Time off again will stop it partway.', 'status']);
        go(el, 'home');
        await flush();
        expect(note().textContent).toBe('The import is still saving. Choosing This week again will stop it partway.');
        go(el, 'home');
        await flush();
        expect([q(el, 'c-kvell-setup'), q(el, '.title').textContent, note().textContent]).toEqual([null, 'This week', '']);
    });

    test('SHOW-740 TEACH-663 the way back from a teacher\'s week opens the Teachers screen with that teacher chosen', async () => {
        const el = await render();
        go(el, 'teacher', { teacherId: 't-ben' });
        await flush();
        await flush();
        el.shadowRoot.querySelector('[data-action="back"]').click();
        await flush();
        const teachers = el.shadowRoot.querySelector('c-kvell-teachers');
        expect(teachers.teacherId).toBe('t-ben');
        expect(teachers.shadowRoot.querySelector('.kv-row[data-id="t-ben"]').getAttribute('aria-pressed')).toBe('true');
        go(el, 'home');
        await flush();
        go(el, 'teachers'); // from the list of screens, nobody is chosen
        await flush();
        expect(el.shadowRoot.querySelector('c-kvell-teachers').shadowRoot.querySelector('[aria-pressed="true"]')).toBeNull();
    });

    test('TEACH-23 LEAVE-23 "Record an absence" on a teacher\'s week opens Leave on recording an absence, with that teacher chosen', async () => {
        const el = await render();
        go(el, 'teacher', { teacherId: 't-ben' });
        await flush();
        await flush();
        el.shadowRoot.querySelector('[data-bar="absence"]').click();
        await flush();
        const leave = el.shadowRoot.querySelector('c-kvell-leave');
        expect(leave.teacherId).toBe('t-ben');
        const record = leave.shadowRoot.querySelector('[data-panel="record"]');
        expect([leave.shadowRoot.querySelector('[role="tab"][data-section="absences"]').getAttribute('aria-selected'), record.querySelector('[data-field="teacherId"]').dataset.chosen]).toEqual(['true', 't-ben']);
        // D221: no list filter of its own; the top bar's search narrows the list.
        expect(leave.shadowRoot.querySelector('[data-filter="teacher"]')).toBeNull();
        go(el, 'home');
        await flush();
        go(el, 'leave'); // from the list of screens, nobody is chosen and it opens on the requests
        await flush();
        const plain = el.shadowRoot.querySelector('c-kvell-leave');
        expect([plain.teacherId, Boolean(plain.shadowRoot.querySelector('[data-section="requests"].split'))]).toEqual([null, true]);
    });

    test('TEACH-16 a teacher\'s week asking for days not held is passed on to whatever holds the records', async () => {
        const el = await render({ ...smallCenter(), range: { from: '2026-11-30', to: '2026-12-13' } });
        const asked = jest.fn();
        el.addEventListener('needdata', asked);
        go(el, 'teacher', { teacherId: 't-ana' });
        await flush();
        await flush();
        el.shadowRoot.querySelector('[data-nav="next"]').click();
        await flush();
        // Opening the week may first ask for today's records (SHOW-22); the week then asks for its own days.
        expect(asked.mock.calls.at(-1)[0].detail).toEqual({ date: '2026-12-14' });
    });

    test('SHOW-21 a change from any screen is passed on to whatever holds the records', async () => {
        const el = await render();
        const saved = jest.fn();
        el.addEventListener('save', saved);
        for (const [screen, tag] of [['rooms', 'c-kvell-rooms'], ['teachers', 'c-kvell-teachers'], ['leave', 'c-kvell-leave'], ['setup', 'c-kvell-setup']]) {
            go(el, screen);
            await flush();
            const change = { type: 'saveRecord', kind: 'room', record: { id: 'r-pre', name: screen } };
            el.shadowRoot.querySelector(tag).dispatchEvent(new CustomEvent('save', { detail: { change } }));
            expect(saved.mock.calls.at(-1)[0].detail).toEqual({ change });
            // The answer to a change sent with a token comes back to the screen that sent it.
            el.saved = { token: `${screen}-1`, ok: true, error: null };
            await flush();
            expect(el.shadowRoot.querySelector(tag).saved).toEqual({ token: `${screen}-1`, ok: true, error: null });
        }
        // A teacher's week, and their card beside it, settle their saves on the answer too (TEACH-664).
        go(el, 'teacher', { teacherId: 't-ana' });
        await flush();
        el.saved = { token: 'teacher-1', ok: true, error: null };
        await flush();
        expect(el.shadowRoot.querySelector('c-kvell-teacher-week').saved).toEqual({ token: 'teacher-1', ok: true, error: null });
        go(el, 'day');
        await flush();
        el.shadowRoot.querySelector('[data-view="week"]').click();
        await flush();
        el.shadowRoot.querySelector('c-kvell-calendar').dispatchEvent(new CustomEvent('openday', { detail: { date: TUESDAY } }));
        await flush();
        expect(view(el).plan.date).toBe(TUESDAY);
    });

    test('LEAVE-22 SHOW-22 the Time off screen\'s ask for other dates is passed on as asked; the grid keeps its day, and today\'s records are asked for again', async () => {
        const el = await render({ ...smallCenter(), range: TODAYS });
        const asked = holder(el);
        go(el, 'day');
        await flush();
        nav(el, 'next').click(); // the grid's day is now Tuesday
        go(el, 'leave');
        await flush();
        // Earlier: a date about five weeks back. Passed on as it is; the holder loads around it.
        el.shadowRoot.querySelector('c-kvell-leave').dispatchEvent(new CustomEvent('needdata', { detail: { date: '2026-10-30' } }));
        expect(asked.mock.calls.at(-1)[0].detail).toEqual({ date: '2026-10-30' });
        expect(el.data.range).toEqual({ from: '2026-10-01', to: '2026-11-30' });
        // With the last day that must be held with it, both are passed on.
        el.shadowRoot.querySelector('c-kvell-leave').dispatchEvent(new CustomEvent('needdata', { detail: { date: '2027-01-20', to: '2027-02-01' } }));
        expect(asked.mock.calls.at(-1)[0].detail).toEqual({ date: '2027-01-20', to: '2027-02-01' });
        // The grid still opens on the day last chosen there, and asks for it.
        go(el, 'day');
        await flush();
        expect(el.shadowRoot.querySelector('[data-action="choose-date"]').textContent).toBe('Tue, Dec 8, 2026');
        expect(asked.mock.calls.at(-1)[0].detail).toEqual({ date: TUESDAY });
        expect(view(el).plan.date).toBe(TUESDAY);
    });

    test('SHOW-22 a room\'s week asks through the frame; after weeks that leave today out, the home asks for today and shows it', async () => {
        const el = await render({ ...smallCenter(), range: TODAYS });
        const asked = holder(el);
        go(el, 'room', { roomId: 'r-tod' });
        await flush();
        const week = el.shadowRoot.querySelector('c-kvell-room-week');
        for (let i = 0; i < 5; i++) {
            week.barAction('next'); // the top bar's forward arrow (D218)
            await flush();
            await flush();
        }
        expect(asked.mock.calls.map((c) => c[0].detail)).toEqual([{ date: '2027-01-08' }]);
        expect(el.data.range).toEqual({ from: '2027-01-01', to: '2027-02-08' });
        go(el, 'home');
        await flush();
        expect(asked.mock.calls.at(-1)[0].detail).toEqual({ date: MONDAY, ...TODAYS });
        const home = el.shadowRoot.querySelector('c-kvell-home');
        // Today shown, not loading: its rooms row drawn, no Loading… in its place.
        expect([home.shadowRoot.querySelector('[data-panel="rooms"]') !== null, home.shadowRoot.querySelector('.kv-notice')]).toEqual([true, null]);
        expect(el.shadowRoot.querySelector('c-kvell-nav').items.find((i) => i.key === 'home').badge).toBeUndefined();
    });

    test('SHOW-22 every screen but the grid and a room\'s week asks for today\'s records when they aren\'t held; the grid asks for its day', async () => {
        for (const screen of ['calendar', 'teachers', 'rooms', 'leave', 'setup', 'teacher']) {
            const el = await render({ ...smallCenter(), range: { from: '2027-01-09', to: '2027-02-16' } });
            const asked = jest.fn();
            el.addEventListener('needdata', asked);
            go(el, screen, { teacherId: 't-ana' });
            expect([screen, asked.mock.calls.map((c) => c[0].detail)]).toEqual([screen, [{ date: MONDAY, ...TODAYS }]]);
            go(el, 'day');
            expect(asked.mock.calls.at(-1)[0].detail).toEqual({ date: MONDAY });
            go(el, 'room', { roomId: 'r-tod' });
            expect(asked).toHaveBeenCalledTimes(2);
            document.body.removeChild(el);
        }
        // Early in a month, today's week starts in the month before: that Monday must be held too.
        const early = createElement('c-kvell-app', { is: KvellApp });
        Object.assign(early, { data: { ...smallCenter(), range: { from: '2026-12-01', to: '2027-01-02' } }, today: '2026-12-02' });
        document.body.appendChild(early);
        const earlyAsked = jest.fn();
        early.addEventListener('needdata', earlyAsked);
        go(early, 'calendar');
        expect(earlyAsked.mock.calls[0][0].detail).toEqual({ date: '2026-12-02', from: '2026-11-30', to: '2027-01-02' });
        // Held: nothing is asked. Before any data: nothing is asked either.
        const held = await render({ ...smallCenter(), range: TODAYS });
        const none = jest.fn();
        held.addEventListener('needdata', none);
        go(held, 'calendar');
        go(held, 'day');
        const empty = createElement('c-kvell-app', { is: KvellApp });
        empty.addEventListener('needdata', none);
        document.body.appendChild(empty);
        go(empty, 'calendar');
        expect(none).not.toHaveBeenCalled();
    });

    test('SHOW-634 SHOW-643 SHOW-21 D237 This week\'s Requests count is the one beside Time off; it opens the New list over This week; Coverage opens its Week, Time off its absences', async () => {
        const requests = [
            { id: 'q1', teacherId: 't-ben', status: 'new', startDate: TUESDAY, text: 'Out Tuesday' },
            { id: 'q2', status: '', from: 'pat@example.org', text: 'Out' },
            { id: 'q3', status: 'accepted', teacherId: 't-ana', startDate: TUESDAY, text: 'x' },
            { id: 'q4', status: 'setAside', teacherId: 't-ana', startDate: TUESDAY, text: 'y' }
        ];
        const el = await render(smallCenter({ requests }));
        const navItem = (key) => el.shadowRoot.querySelector('c-kvell-nav').items.find((i) => i.key === key);
        const home = () => el.shadowRoot.querySelector('c-kvell-home');
        expect(navItem('leave')).toMatchObject({ badge: '2', badgeWords: ', 2 new' });
        expect(home().shadowRoot.querySelector('[data-count="requests"] .kv-figure').textContent).toBe('2');
        // Nothing is counted beside This week itself; requests are counted beside Time off (U7).
        expect(navItem('home').badge).toBeUndefined();
        home().shadowRoot.querySelector('[data-count="requests"]').click();
        await flush();
        // Still This week, the New list in its pop-up, nothing chosen, the frame around it out of reach.
        const leave = home().shadowRoot.querySelector('[data-panel="sheet"] c-kvell-leave');
        expect([el.shadowRoot.querySelector('.title').textContent, el.shadowRoot.querySelector('c-kvell-leave'), leave.requestId ?? null]).toEqual(['This week', null, null]);
        const rows = [...leave.shadowRoot.querySelectorAll('button.kv-row[data-id]')];
        expect(rows.map((r) => r.dataset.id).sort()).toEqual(['q1', 'q2']);
        expect(rows).toHaveLength(Number(navItem('leave').badge));
        expect(leave.shadowRoot.querySelector('button.kv-row[aria-pressed="true"]')).toBeNull();
        expect(el.shadowRoot.querySelector('.side').inert).toBe(true);
        home().shadowRoot.querySelector('[data-panel="sheet"] [data-action="close"]').click();
        await flush();
        expect([home().shadowRoot.querySelector('[data-panel="sheet"]'), Boolean(el.shadowRoot.querySelector('.side').inert)]).toEqual([null, false]);
        // D256: Time off's count opens who is out over This week; its "Open Absences" opens Time off on its absences.
        home().shadowRoot.querySelector('[data-count="timeOff"]').click();
        await flush();
        expect([el.shadowRoot.querySelector('.title').textContent, home().shadowRoot.querySelector('[data-panel="sheet"]').dataset.sheet]).toEqual(['This week', 'out']);
        home().shadowRoot.querySelector('[data-panel="sheet"] [data-action="time-off"]').click();
        await flush();
        const timeOff = el.shadowRoot.querySelector('c-kvell-leave');
        expect([el.shadowRoot.querySelector('.title').textContent, timeOff.shadowRoot.querySelector('[role="tab"][aria-selected="true"]').dataset.tab]).toEqual(['Time off', 'absences']);
        // Coverage's count opens Coverage's Week on the week shown.
        go(el, 'home');
        await flush();
        home().shadowRoot.querySelector('[data-count="coverage"]').click();
        await flush();
        expect([el.shadowRoot.querySelector('.title').textContent, el.shadowRoot.querySelector('[data-view][aria-selected="true"]')?.dataset.view]).toEqual(['Coverage', 'week']);
    });

    test('SHOW-21 SHOW-112 SHOW-158 D83 setup needs are counted on Rooms and Teachers, where they are fixed and shown; Today counts nothing; Coverage its rooms', async () => {
        // The center's clock at 7:00 AM, before it opens: every gap is still ahead, so every room short
        // today is in This week's rooms short (SHOW-631) and the count and the row agree, whatever the real time.
        jest.useFakeTimers({ now: Date.UTC(2026, 11, 7, 12, 0) });
        const data = leadCenter({ ageGroups: [...smallCenter().ageGroups, { id: 'bad', name: 'Mixed', childrenPerTeacher: 0 }] });
        data.center = { ...data.center, timeZone: 'America/New_York' };
        data.usualBlocks = data.usualBlocks.filter((b) => b.teacherId !== 't-ana');
        const el = await render(data);
        const items = el.shadowRoot.querySelector('c-kvell-nav').items;
        const home = el.shadowRoot.querySelector('c-kvell-home').shadowRoot;
        // Coverage counts rooms (D83): a room under at several times is one, as This week's rooms short show them.
        const openings = [...home.querySelectorAll('.room')];
        expect(openings.map(r => [r.dataset.roomId, r.dataset.start, r.dataset.end])).toEqual([
            ['r-tod', '07:00', '12:30'], ['r-tod', '14:30', '18:00']
        ]);
        expect(items.filter((i) => i.badge).map((i) => [i.key, i.badge, i.badgeWords])).toEqual([
            ['day', '1', ', 1 room to cover today'],
            ['rooms', '1', ', 1 to fix'],
            ['teachers', '1', ', 1 to fix']
        ]);
        expect(home.querySelector('[data-group="setup"]')).toBeNull();
        // Each shown where it is counted: Mixed on Rooms, Toddlers' missing lead on Teachers.
        go(el, 'rooms');
        await flush();
        expect([...el.shadowRoot.querySelector('c-kvell-rooms').shadowRoot.querySelectorAll('[data-summary="setup"] button')].map((b) => b.textContent)).toEqual(['Mixed']);
        go(el, 'teachers');
        await flush();
        expect(el.shadowRoot.querySelector('c-kvell-teachers').shadowRoot.querySelector('[data-summary="nolead"]').textContent).toContain('Toddlers');
    });

    test('ROOMS-14 SHOW-150 a screen asked to open on a room or age group chooses it, as Coverage\'s room week asks; from the list of screens nothing is chosen', async () => {
        const data = smallCenter({ ageGroups: [...smallCenter().ageGroups, { id: 'bad', name: 'Mixed', childrenPerTeacher: 0 }] });
        data.rooms = data.rooms.map((r) => (r.id === 'r-pre' ? { ...r, childCount: -1 } : r));
        const el = await render(data);
        const open = async (detail) => {
            el.shadowRoot.querySelector('c-kvell-home').dispatchEvent(new CustomEvent('navigate', { detail: { screen: 'rooms', ...detail } }));
            await flush();
            const rooms = el.shadowRoot.querySelector('c-kvell-rooms');
            return [rooms.roomId, rooms.ageGroupId, rooms.shadowRoot.querySelector('form h2').textContent];
        };
        expect(await open({ roomId: 'r-pre' })).toEqual(['r-pre', null, 'Pre-K']);
        go(el, 'home');
        await flush();
        expect(await open({ ageGroupId: 'bad' })).toEqual([null, 'bad', 'Mixed']);
        go(el, 'home');
        await flush();
        go(el, 'rooms');
        await flush();
        const rooms = el.shadowRoot.querySelector('c-kvell-rooms');
        expect([rooms.roomId, rooms.ageGroupId, rooms.shadowRoot.querySelector('form')]).toEqual([null, null, null]);
        // Its needs card lists both, each opening its own.
        rooms.shadowRoot.querySelector('[data-summary="setup"] button[data-id="bad"]').click();
        await flush();
        expect(rooms.shadowRoot.querySelector('form h2').textContent).toBe('Mixed');
    });

    test('LEAVE-23 from a teacher\'s week, focus lands in Record absence\'s date and the title doesn\'t take it back', async () => {
        const el = await render();
        go(el, 'teacher', { teacherId: 't-ben' });
        await flush();
        await flush();
        el.shadowRoot.querySelector('[data-bar="absence"]').click();
        await flush();
        await flush();
        const leave = el.shadowRoot.querySelector('c-kvell-leave');
        expect(el.shadowRoot.activeElement).toBe(leave);
        expect(leave.shadowRoot.activeElement?.dataset.field).toBe('date');
    });

    test('TEACH-17 TEACH-23 Record an absence on a teacher\'s week opens Leave with that teacher chosen in Record absence', async () => {
        const el = await render();
        go(el, 'teacher', { teacherId: 't-ben' });
        await flush();
        await flush();
        el.shadowRoot.querySelector('[data-bar="absence"]').click();
        await flush();
        const leave = el.shadowRoot.querySelector('c-kvell-leave');
        expect(leave.teacherId).toBe('t-ben');
        // The teacher field (kvellTeacherPicker): who is chosen on it, and its box inside it.
        const field = leave.shadowRoot.querySelector('[data-panel="record"] [data-field="teacherId"]');
        expect([field.dataset.chosen, field.shadowRoot.querySelector('input').value]).toEqual(['t-ben', 'Ben Sample']);
        go(el, 'home');
        await flush();
        go(el, 'leave'); // from the list of screens, nobody is chosen
        await flush();
        expect(el.shadowRoot.querySelector('c-kvell-leave').shadowRoot.querySelector('[data-panel="record"]')).toBeNull();
    });

    test('SHOW-90 SHOW-92 on Today the search at the top offers Record absence; a teacher chosen so opens Time off on its absences with Record absence open, them chosen, dated today, the Sick reason chosen and focus on the date', async () => {
        const data = smallCenter();
        const el = await render({ ...data, center: { ...data.center, absenceReasons: ['Planned leave', ' sick '] } });
        await flush();
        const search = el.shadowRoot.querySelector('.toolbar c-kvell-search');
        expect(search.absence).toBe('Record absence');
        search.dispatchEvent(new CustomEvent('choose', { detail: { kind: 'teacher', id: 't-ben', action: 'absence' } }));
        await flush();
        await flush();
        const leave = el.shadowRoot.querySelector('c-kvell-leave');
        expect(leave.recordAbsence).toEqual({ date: MONDAY, reason: 'sick', teacherId: 't-ben' });
        const record = leave.shadowRoot.querySelector('[data-panel="record"]');
        const box = record.querySelector('[data-field="teacherId"]');
        expect([
            el.shadowRoot.querySelector('.title').textContent,
            leave.shadowRoot.querySelector('[role="tab"][data-section="absences"]').getAttribute('aria-selected'),
            record.querySelector('[data-field="date"]').value,
            record.querySelector('[data-field="reason"]').value,
            box.dataset.chosen,
            leave.shadowRoot.activeElement === record.querySelector('[data-field="date"]'),
            el.shadowRoot.activeElement === el.shadowRoot.querySelector('.title')
        ]).toEqual(['Time off', 'true', MONDAY, ' sick ', 't-ben', true, false]);
        // Chosen from the list of screens, Time off opens as usual: on its requests, the title focused.
        go(el, 'home');
        await flush();
        go(el, 'leave');
        await flush();
        const plain = el.shadowRoot.querySelector('c-kvell-leave');
        expect([plain.recordAbsence, plain.shadowRoot.querySelector('[data-panel="record"]'), el.shadowRoot.activeElement]).toEqual([null, null, el.shadowRoot.querySelector('.title')]);
        // Only Today's search offers it; elsewhere a teacher found opens their week (SHOW-65).
        expect(el.shadowRoot.querySelector('.toolbar c-kvell-search').absence).toBe('');
        go(el, 'home');
        await flush();
        const words = await render({ ...data, words: { absence: 'leave' } });
        await flush();
        expect(words.shadowRoot.querySelector('.toolbar c-kvell-search').absence).toBe('Record leave');
    });

    test('SHOW-640 on a closed today the Coverage count in the list of screens is the next open day\'s, the day Coverage opens on', async () => {
        const el = createElement('c-kvell-app', { is: KvellApp });
        el.data = smallCenter({ absences: [{ id: 'a1', teacherId: 't-ben', date: NEXT_MONDAY, start: '07:00', end: '18:00' }] });
        el.today = '2026-12-12'; // a Saturday
        document.body.appendChild(el);
        await flush();
        const home = el.shadowRoot.querySelector('c-kvell-home').shadowRoot;
        const openings = [...home.querySelectorAll('.room')];
        expect(openings.map(r => [r.dataset.roomId, r.dataset.start, r.dataset.end])).toEqual([
            ['r-tod', '07:00', '12:30'], ['r-tod', '14:30', '18:00']
        ]);
        const item = el.shadowRoot.querySelector('c-kvell-nav').items.find((i) => i.key === 'day');
        expect([item.badge, item.badgeWords]).toEqual(['1', ', 1 room to cover on Mon, Dec 14']);
    });

    test('SHOW-646 SHOW-640 SHOW-741 on a closed today This week opens on the next open day\'s week; moved away, its Today is named for that week beside the compact dates on a phone', async () => {
        const el = createElement('c-kvell-app', { is: KvellApp });
        el.data = smallCenter();
        el.today = '2026-12-12'; // a Saturday
        document.body.appendChild(el);
        await flush();
        await flush();
        const shown = () => {
            const labels = el.shadowRoot.querySelectorAll('.date-shown');
            expect(labels).toHaveLength(1);
            return [labels[0].textContent, labels[0].title];
        };
        expect([shown(), nav(el, 'today')]).toEqual([['Dec 14 – 20', 'Dec 14 to 20, 2026'], null]);
        nav(el, 'previous').click();
        for (let i = 0; i < 6; i++) await flush();
        const today = nav(el, 'today');
        expect([shown(), today.textContent, today.getAttribute('aria-label')]).toEqual([['Dec 7 – 13', 'Dec 7 to 13, 2026'], 'Today', 'Back to the week of Mon, Dec 14']);
        today.click();
        // The week moves, then the frame takes what it tells the top bar (a step later).
        for (let i = 0; i < 6; i++) await flush();
        expect([shown(), nav(el, 'today'), el.shadowRoot.querySelector('c-kvell-home').shadowRoot.querySelector('button.day[aria-current="true"]').dataset.date]).toEqual([['Dec 14 – 20', 'Dec 14 to 20, 2026'], null, NEXT_MONDAY]);
        const shared = require('fs').readFileSync(require('path').join(__dirname, '..', '..', 'kvellStyles', 'kvellStyles.css'), 'utf8');
        expect(shared).toMatch(/\.toolbar\[data-frame\] \.date-nav \{[^}]*max-width: 100%;/);
    });

    test('SHOW-640 on a closed today the search\'s Record absence, Time off\'s own Record absence and Coverage open on the next open day; the arrows still go back', async () => {
        const el = createElement('c-kvell-app', { is: KvellApp });
        el.data = smallCenter();
        el.today = '2026-12-12'; // a Saturday
        document.body.appendChild(el);
        await flush();
        const search = el.shadowRoot.querySelector('.toolbar c-kvell-search');
        search.dispatchEvent(new CustomEvent('choose', { detail: { kind: 'teacher', id: 't-ben', action: 'absence' } }));
        await flush();
        await flush();
        const leave = el.shadowRoot.querySelector('c-kvell-leave');
        expect([leave.recordAbsence.date, leave.shadowRoot.querySelector('[data-panel="record"] [data-field="date"]').value]).toEqual([NEXT_MONDAY, NEXT_MONDAY]);
        // Time off's own Record absence, a new one, the same.
        go(el, 'leave');
        await flush();
        const plain = el.shadowRoot.querySelector('c-kvell-leave');
        el.shadowRoot.querySelector('[data-bar="record"]').click();
        await flush();
        expect(plain.shadowRoot.querySelector('[data-panel="record"] [data-field="date"]').value).toBe(NEXT_MONDAY);
        // Coverage opens on Monday, no Back mark there; its arrow goes back to the closed Saturday.
        go(el, 'day');
        await flush();
        expect([view(el).plan.date, nav(el, 'today')]).toEqual([NEXT_MONDAY, null]);
        nav(el, 'previous').click();
        nav(el, 'previous').click();
        await flush();
        expect([view(el).plan.date, nav(el, 'today').getAttribute('aria-label')]).toEqual(['2026-12-12', 'Back to Mon, Dec 14']);
    });

    test('SHOW-24 moving to a screen focuses its title, from the list of screens as from inside another screen', async () => {
        const el = await render();
        const title = el.shadowRoot.querySelector('.title');
        go(el, 'rooms');
        await flush();
        expect([el.shadowRoot.activeElement, title.textContent]).toEqual([title, 'Rooms']);
        title.blur();
        el.shadowRoot.querySelector('c-kvell-rooms').dispatchEvent(new CustomEvent('navigate', { detail: { screen: 'room', roomId: 'r-pre' } }));
        await flush();
        expect([el.shadowRoot.activeElement, title.getAttribute('tabindex'), title.textContent]).toEqual([title, '-1', 'Pre-K']);
        title.blur();
        el.shadowRoot.querySelector('c-kvell-room-week').dispatchEvent(new CustomEvent('openday', { detail: { date: TUESDAY } }));
        await flush();
        expect([el.shadowRoot.activeElement, title.textContent]).toEqual([title, 'Coverage']);
    });

    test('SHOW-24 SHOW-209 closing the room\'s pop-up puts focus back on its stretch; placing someone keeps it open, moved on to the room\'s next short time', async () => {
        const el = await renderDay(smallCenter({ absences: [{ id: 'a1', teacherId: 't-dov', date: MONDAY, start: '09:00', end: '10:00' }] }));
        const stretch = () => view(el).shadowRoot.querySelector('button.seg[data-room-id="r-pre"]');
        stretch().click();
        await flush();
        const panel = () => el.shadowRoot.querySelector('c-kvell-room-popup');
        panel().dispatchEvent(new CustomEvent('close'));
        await flush();
        expect(view(el).shadowRoot.activeElement).toBe(stretch());
        stretch().click();
        await flush();
        placeIn(panel(), 't-cara');
        await flush();
        expect(panel()).not.toBeNull();
        panel().dispatchEvent(new CustomEvent('close'));
        await flush();
        expect([panel(), view(el).shadowRoot.activeElement]).toEqual([null, stretch()]);
        // Records for another day arrive while the pop-up is open: it waits for the day's records, and
        // comes back with them; closing it then works.
        stretch().click();
        await flush();
        el.data = { ...smallCenter(), range: { from: TUESDAY, to: TUESDAY } };
        await flush();
        expect([panel(), view(el)]).toEqual([null, null]);
        el.data = { ...smallCenter({ absences: [{ id: 'a1', teacherId: 't-dov', date: MONDAY, start: '09:00', end: '10:00' }] }) };
        await flush();
        panel().dispatchEvent(new CustomEvent('close'));
        await flush();
        expect(panel()).toBeNull();
        expect(view(el).shadowRoot.activeElement).toBe(stretch());
    });

    test('SHOW-34 D193 D194 D222 the date between big square arrows; on another day the Today button after the forward arrow goes back, focus on the date', async () => {
        const el = await renderDay();
        const asked = jest.fn();
        el.addEventListener('needdata', asked);
        const date = () => el.shadowRoot.querySelector('[data-action="choose-date"]');
        expect(nav(el, 'today')).toBeNull();
        expect(['previous', 'next'].map((n) => [nav(el, n).className, nav(el, n).getAttribute('aria-label'), nav(el, n).textContent, Boolean(nav(el, n).querySelector(`.kv-icon_${n === 'previous' ? 'back' : 'forward'}`))])).toEqual([
            ['kv-button kv-button_secondary kv-focus step', 'Previous day', '', true],
            ['kv-button kv-button_secondary kv-focus step', 'Next day', '', true]
        ]);
        expect([date().textContent, date().getAttribute('aria-label')]).toEqual(['Mon, Dec 7, 2026', 'Mon, Dec 7, 2026. Choose a day']);
        nav(el, 'next').click();
        await flush();
        // The date moved is said (SHOW-41).
        const said = el.shadowRoot.querySelector('.date-nav [aria-live="polite"]');
        expect([said.className, said.textContent]).toEqual(['sr', 'Tue, Dec 8, 2026']);
        const mark = nav(el, 'today');
        expect([mark.getAttribute('aria-label'), mark.title, nav(el, 'next').nextElementSibling === mark, mark.textContent, mark.className]).toEqual(['Back to today', 'Back to today', true, 'Today', 'kv-button kv-button_secondary kv-focus today']);
        mark.click();
        await flush();
        expect([view(el).plan.date, nav(el, 'today'), el.shadowRoot.activeElement === date()]).toEqual([MONDAY, null, true]);
    });

    test('SHOW-290 D194 the date opens a month, today marked and the day shown chosen; a day chosen moves Coverage there; Escape or focus leaving closes it', async () => {
        const el = await renderDay();
        const date = () => el.shadowRoot.querySelector('[data-action="choose-date"]');
        const month = () => el.shadowRoot.querySelector('c-kvell-month');
        nav(el, 'next').click();
        await flush();
        expect([date().getAttribute('aria-expanded'), month()]).toEqual(['false', null]);
        date().click();
        await flush();
        // The days are the shared month of days (kvellMonthDays, A5), inside the month's dialog.
        const days = month().shadowRoot.querySelector('c-kvell-month-days').shadowRoot;
        const today = days.querySelector('.kv-today-number');
        const chosen = days.querySelector('[aria-pressed="true"]');
        expect([date().getAttribute('aria-expanded'), days.querySelector('.month').textContent, today.dataset.value, today.getAttribute('aria-current'), today.getAttribute('aria-label'), chosen.dataset.value, days.activeElement === chosen])
            .toEqual(['true', 'December 2026', MONDAY, 'date', 'Mon, Dec 7, 2026, today', TUESDAY, true]);
        // The arrow keys move a day; Enter or a click picks.
        chosen.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
        await flush();
        expect(days.activeElement.dataset.value).toBe('2026-12-09');
        days.querySelector('[data-value="2026-12-10"]').click();
        await flush();
        expect([view(el).plan.date, month(), el.shadowRoot.activeElement === date()]).toEqual(['2026-12-10', null, true]);
        date().click();
        await flush();
        month().shadowRoot.querySelector('[role="dialog"]').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        await flush();
        expect([month(), el.shadowRoot.activeElement === date()]).toEqual([null, true]);
        date().click();
        await flush();
        // A press inside the month that focuses no button (Safari, Firefox on a Mac) lands on the dialog and keeps it open.
        const dialog = month().shadowRoot.querySelector('[role="dialog"]');
        expect(dialog.getAttribute('tabindex')).toBe('-1');
        el.shadowRoot.querySelector('.date-pick').dispatchEvent(new FocusEvent('focusout', { relatedTarget: month() }));
        await flush();
        expect(Boolean(month())).toBe(true);
        el.shadowRoot.querySelector('.date-pick').dispatchEvent(new FocusEvent('focusout', { relatedTarget: nav(el, 'previous') }));
        await flush();
        expect(month()).toBeNull();
    });

    test('SHOW-28 the hatch marks only under and problems; closed and away are plain shading; a button that can\'t be used is faded; focus stands clear of a chosen outline', async () => {
        const shared = require('fs')
            .readFileSync(require('path').join(__dirname, '..', '..', 'kvellStyles', 'kvellStyles.css'), 'utf8')
            .replace(/\/\*[\s\S]*?\*\//g, '');
        const rules = [...shared.matchAll(/([^{}]+)\{([^}]*)\}/g)].map(([, selector, body]) => [selector.trim(), body]);
        const hatched = rules.filter(([, body]) => /repeating-linear-gradient/.test(body)).map(([selector]) => selector);
        expect(hatched).toEqual(['.kv-alert', '.kv-mark-under', '.kv-mark-under.kv-mark-nolead', '.kv-grid .seg.kv-mark-under']);
        const rule = (selector) => rules.find(([s]) => s === selector)[1];
        expect([rule('.kv-mark-closed'), rule('.kv-mark-away')].map((b) => b.trim())).toEqual(['background: var(--kv-grey);', 'background: var(--kv-line-faint);']);
        const disabled = rule(".kv-button[disabled],\n.kv-button[aria-disabled='true']");
        expect([/opacity/.test(disabled), /background: var\(--kv-white\);/.test(disabled), /border-color: var\(--kv-line\);/.test(disabled), /color: var\(--kv-muted\);/.test(disabled)]).toEqual([false, true, true, true]);
        // U1: focus is its own look, a deep blue halo standing off an item with a white gap (drawn inside a row),
        // never the blue line on the edge a chosen outline uses; the transparent outline is for high-contrast mode.
        expect(rule('.kv-button:focus-visible,\n.kv-focus:focus-visible,\n.kv-link:focus-visible,\n.kv-tab:focus-visible,\n.kv-chip:focus-visible')).toMatch(/outline: 2px solid transparent;\s*outline-offset: 2px;\s*box-shadow: var\(--kv-focus-ring\);/);
        expect(rule('.kv-row:focus-visible')).toMatch(/outline-offset: -5px;\s*box-shadow: var\(--kv-focus-ring-inside\);/);
        expect(rule("h1[tabindex='-1']:focus-visible,\nh2[tabindex='-1']:focus-visible,\nh3[tabindex='-1']:focus-visible")).toMatch(/outline: none;\s*box-shadow: none;/);
        // A chosen toggle button's border and inset line together make the same 2px outline as any chosen item.
        expect(rule('.kv-button.kv-selected')).toMatch(/box-shadow: inset 0 0 0 1px var\(--kv-blue\);/);
        // The frame's title is such a heading.
        const el = await render();
        const title = el.shadowRoot.querySelector('.title');
        expect([title.tagName, title.getAttribute('tabindex')]).toEqual(['H1', '-1']);
    });

    test('SHOW-25 below 720px the list of screens sits above the screen, which takes the full width', () => {
        const css = (file) => require('fs').readFileSync(require('path').join(__dirname, '..', '..', file), 'utf8');
        expect(css('kvellApp/kvellApp.css')).toMatch(/@media \(max-width: 720px\) \{\s*\.app \{\s*grid-template-columns: minmax\(0, 1fr\);[\s\S]*?\.side \{\s*position: static;/);
        expect(css('kvellNav/kvellNav.css')).toMatch(/@media \(max-width: 720px\) \{[\s\S]*?\.nav,\s*\.nav_folded \{\s*flex-direction: row;\s*flex-wrap: wrap;/);
    });

    test('LEAVE-11 the answer to a change sent with a token reaches the Time off screen', async () => {
        const el = await render();
        go(el, 'leave');
        await flush();
        el.saved = { token: 'accept-1', ok: true, error: null };
        await flush();
        expect(el.shadowRoot.querySelector('c-kvell-leave').saved).toEqual({ token: 'accept-1', ok: true, error: null });
    });
});

describe('ACT-18 removing a cover on the grid', () => {
    const covers = [
        { id: 'c1', teacherId: 't-cara', roomId: 'r-pre', date: MONDAY, start: '13:00', end: '14:00' },
        { id: 'c2', teacherId: 't-ghost', roomId: 'r-pre', date: MONDAY, start: '12:00', end: '13:30' },
        { id: 'c3', teacherId: 't-ana', roomId: 'r-tod', date: MONDAY, start: '13:00', end: '14:00' },
        { id: 'c4', teacherId: 't-cara', roomId: 'r-pre', date: TUESDAY, start: '13:00', end: '14:00' },
        { id: 'c5', teacherId: 't-cara', roomId: 'r-pre', date: MONDAY, start: '15:00', end: '16:00' }
    ];
    const panel = (el) => el.shadowRoot.querySelector('c-kvell-room-popup');
    const status = (el) => el.shadowRoot.querySelector('.day-status');

    test('the grid gets the day\'s covers; a covered stretch shows who is covering there, with no teachers to choose', async () => {
        const el = await renderDay(smallCenter({ covers }));
        expect(view(el).covers.map((c) => c.id)).toEqual(['c1', 'c2', 'c3', 'c5']);
        view(el).dispatchEvent(new CustomEvent('showcovers', { detail: { roomId: 'r-pre', start: '13:00', end: '14:00' } }));
        await flush();
        expect(panel(el).request).toEqual({ roomId: 'r-pre', start: '13:00', end: '14:00', assign: false, fine: null });
        expect(panel(el).covers).toEqual([
            { id: 'c2', name: '(no name)', start: '12:00', end: '13:30' },
            { id: 'c1', name: 'Cara Float', start: '13:00', end: '14:00' },
            { id: 'c5', name: 'Cara Float', start: '15:00', end: '16:00' }
        ]);
        // An under stretch opens the room's pop-up with the room's covers that day listed as well (D191).
        view(el).dispatchEvent(new CustomEvent('assigncover', { detail: { roomId: 'r-pre', start: '12:00', end: '13:00' } }));
        await flush();
        expect(panel(el).covers.map((c) => c.id)).toEqual(['c2', 'c1', 'c5']);
    });

    test('Remove sends one removeRecord with a token; only its answer says it was removed, or why not', async () => {
        const data = smallCenter({ covers, words: { covering: 'subbing in' } });
        const el = await renderDay(data);
        const sent = [];
        el.addEventListener('save', (e) => sent.push(e.detail.change));
        const remove = async (coverId) => {
            view(el).dispatchEvent(new CustomEvent('showcovers', { detail: { roomId: 'r-pre', start: '13:00', end: '14:00' } }));
            await flush();
            panel(el).dispatchEvent(new CustomEvent('remove', { detail: { coverId } }));
            await flush();
            return sent.at(-1);
        };
        const change = await remove('c1');
        expect(change).toEqual({ type: 'removeRecord', kind: 'cover', id: 'c1', token: change.token });
        expect(change.token).toMatch(/^cover-\d+$/);
        expect(panel(el)).toBeNull();
        // Records arriving say nothing; the answer to its own token does.
        el.data = { ...data, covers: covers.filter((c) => c.id !== 'c1') };
        await flush();
        expect(status(el).textContent).toBe('');
        el.saved = { token: change.token, ok: true, error: null };
        await flush();
        // D200: a removal saved is said in the saved line, not again on the board.
        expect(status(el).textContent).toBe('');
        expect(view(el).covers.map((c) => c.id)).toEqual(['c2', 'c3', 'c5']);
        // Refused: Salesforce's own words.
        const refused = await remove('c2');
        el.saved = { token: refused.token, ok: false, error: 'insufficient access rights on cross-reference id' };
        await flush();
        expect(status(el).textContent).toBe("Cover for (no name) in Pre-K wasn't removed: insufficient access rights on cross-reference id.");
        // A cover no longer held sends nothing.
        view(el).dispatchEvent(new CustomEvent('showcovers', { detail: { roomId: 'r-pre', start: '13:00', end: '14:00' } }));
        await flush();
        const before = sent.length;
        panel(el).dispatchEvent(new CustomEvent('remove', { detail: { coverId: 'gone' } }));
        await flush();
        expect(sent.length).toBe(before);
    });
});

describe('SHOW-32 the room\'s pop-up opens over the board', () => {
    test('SHOW-32 the stretch chosen opens the pop-up over the board, never inside it; Close puts focus back on the stretch', async () => {
        const el = await renderDay();
        const stretch = () => view(el).shadowRoot.querySelector('button.seg[data-room-id="r-pre"]');
        stretch().click();
        await flush();
        const panel = el.shadowRoot.querySelector('c-kvell-room-popup');
        expect([panel.getAttribute('slot'), view(el).contains(panel), view(el).chosen ?? null]).toEqual([null, false, null]);
        panel.dispatchEvent(new CustomEvent('close'));
        await flush();
        expect(el.shadowRoot.querySelector('c-kvell-room-popup')).toBeNull();
        expect(view(el).shadowRoot.activeElement).toBe(stretch());
    });
});

describe('SHOW-31 the now line on today', () => {
    afterEach(() => jest.useRealTimers());

    test('the grid gets the center\'s clock only while today shows, moved on as time passes', async () => {
        jest.useFakeTimers({ now: Date.UTC(2026, 11, 7, 15, 20) });
        const data = smallCenter();
        data.center = { ...data.center, timeZone: 'America/New_York' };
        const el = await render(data);
        go(el, 'day');
        await flush();
        expect(view(el).now).toBe('10:20');
        jest.advanceTimersByTime(5 * 60 * 1000);
        await flush();
        expect(view(el).now).toBe('10:25');
        nav(el, 'next').click();
        await flush();
        expect(view(el).now).toBeNull();
        document.body.removeChild(el);
    });
});

describe('SHOW-783 This week and the clock (D289)', () => {
    afterEach(() => jest.useRealTimers());

    test('an idle This week drops a gap from its count when the gap ends, with no other action', async () => {
        // 10:55 in the center: Ben's 9:00 to 11:00 gap is still to come.
        jest.useFakeTimers({ now: Date.UTC(2026, 11, 7, 15, 55) });
        const data = smallCenter({ absences: [{ id: 'a1', teacherId: 't-ben', date: MONDAY, start: '09:00', end: '11:00' }] });
        data.center = { ...data.center, timeZone: 'America/New_York' };
        const el = await render(data);
        await flush();
        const home = () => el.shadowRoot.querySelector('c-kvell-home').shadowRoot;
        const monday = () => home().querySelector('button.day').title;
        const listed = () => home().querySelectorAll('.room').length;
        expect([monday(), listed() > 0]).toEqual(['Mon, Dec 7, today: 1 under, 1 absent', true]);
        jest.advanceTimersByTime(10 * 60 * 1000);
        await flush();
        // 11:05: Toddlers' gap is over: Monday no longer counts it, and the rooms say nothing is left.
        expect([monday(), home().querySelector('[data-note="over"]').textContent]).toEqual(['Mon, Dec 7, today: Fully staffed, 1 absent', 'Nothing left to cover today.']);
        document.body.removeChild(el);
    });
});

describe('ACT-16 after a cover saves, the grid gives the ways on (U12)', () => {
    const under = () => smallCenter({ absences: [{ id: 'a1', teacherId: 't-dov', date: MONDAY, start: '09:00', end: '10:00' }, { id: 'a2', teacherId: 't-ben', date: MONDAY, start: '15:00', end: '16:00' }] });
    const choose = async (el, teacherId) => {
        let token;
        const take = (e) => (token = e.detail.change.token);
        el.addEventListener('save', take);
        view(el).dispatchEvent(new CustomEvent('assigncover', { detail: { roomId: 'r-pre', start: '09:00', end: '10:00' } }));
        await flush();
        placeIn(el.shadowRoot.querySelector('c-kvell-room-popup'), teacherId);
        await flush();
        el.removeEventListener('save', take);
        return token;
    };
    const q = (el, s) => el.shadowRoot.querySelector(s);

    test('D200 wider than 900px the same ways sit in the bar\'s saved line after Undo, once', async () => {
        const before = window.matchMedia;
        window.matchMedia = jest.fn((query) => ({ matches: !query.includes('900px'), addEventListener: jest.fn(), removeEventListener: jest.fn() }));
        try {
            const data = under();
            const el = await renderDay(data);
            const host = testHost(el, data);
            await choose(el, 't-cara');
            await host.settle();
            const heading = q(el, '.screen-head c-kvell-heading');
            expect([
                heading.ways,
                heading.shadowRoot.querySelector('.line').className,
                el.shadowRoot.querySelectorAll('[data-action="to-send"]').length,
                Boolean(q(el, '.screen-head [slot="ways"] [data-action="to-send"]')),
                q(el, '.saved-line'),
                q(el, '.screen-head [slot="ways"] .day-status').textContent
            ]).toEqual([true, 'line', 1, true, null, 'A message to Cara Float is ready to send.']);
        } finally {
            window.matchMedia = before;
        }
    });

    test('a message waiting in To send is said, with a link there, and the next room under opens from the line', async () => {
        const data = under();
        const el = await renderDay(data);
        const host = testHost(el, data);
        await choose(el, 't-cara');
        // The reload after the save holds the cover and the draft the save sequence made for Cara (kvellMessages).
        await host.settle();
        expect(host.data().messages.map((m) => [m.teacherId, m.status])).toEqual([['t-cara', 'draft']]);
        // D200: after Undo in the saved line, only what it doesn't say: the message waiting, with the ways on.
        expect([q(el, '.day-status').textContent, q(el, '.saved-line [data-action="to-send"]') === q(el, '[data-action="to-send"]')]).toEqual(['A message to Cara Float is ready to send.', true]);
        const toSend = q(el, '[data-action="to-send"]');
        const next = q(el, '[data-action="next-under"]');
        expect([toSend.textContent, toSend.className.includes('kv-link_forward'), next.textContent]).toEqual(['Open in To send', true, 'Next room under']);
        // Toddlers is still under at 3:00 PM: Next room under opens it in place, as if chosen.
        next.click();
        await flush();
        expect(q(el, 'c-kvell-room-popup').request).toEqual({ roomId: 'r-tod', start: '15:00', end: '16:00', fine: null });
        expect(q(el, '[data-action="next-under"]')).toBeNull();
        toSend.click();
        await flush();
        expect(q(el, 'c-kvell-to-send')).not.toBeNull();
    });

    test('with no message waiting and no room under, neither link shows; a refusal or a removal offers none', async () => {
        const data = smallCenter({ absences: [{ id: 'a1', teacherId: 't-dov', date: MONDAY, start: '09:00', end: '10:00' }] });
        const el = await renderDay(data);
        const token = await choose(el, 't-cara');
        // The cover saved and reloaded with no draft waiting (made by hand: the door would draft Cara's message).
        el.data = { ...data, covers: [{ id: 'c1', teacherId: 't-cara', roomId: 'r-pre', date: MONDAY, start: '09:00', end: '10:00' }] };
        el.saved = { token, ok: true, error: null };
        await flush();
        expect(q(el, '.day-status').textContent).toBe('');
        expect([q(el, '[data-action="to-send"]'), q(el, '[data-action="next-under"]')]).toEqual([null, null]);
        const refusedEl = await renderDay(under());
        const refused = await choose(refusedEl, 't-cara');
        refusedEl.saved = { token: refused, ok: false, error: 'No.' };
        await flush();
        expect([q(refusedEl, '[data-action="to-send"]'), q(refusedEl, '[data-action="next-under"]')]).toEqual([null, null]);
    });

    test('SHOW-203 the room\'s pop-up is given the day\'s plan, so it says where its stretch stands; a room not on the list opens nothing', async () => {
        const el = await renderDay(under());
        view(el).dispatchEvent(new CustomEvent('assigncover', { detail: { roomId: 'r-pre', start: '09:00', end: '10:00' } }));
        await flush();
        expect(q(el, 'c-kvell-room-popup').shadowRoot.querySelector('.kv-dialog-sub').textContent).toBe('9:00 AM to 10:00 AM, 0 of 1 teacher');
        el.shadowRoot.querySelector('c-kvell-room-popup').dispatchEvent(new CustomEvent('close'));
        await flush();
        view(el).dispatchEvent(new CustomEvent('assigncover', { detail: { roomId: 'r-gone', start: '09:00', end: '10:00' } }));
        await flush();
        expect(q(el, 'c-kvell-room-popup')).toBeNull();
    });

    test('SHOW-3 a room\'s name on the grid opens its week (U14)', async () => {
        const el = await renderDay(under());
        view(el).dispatchEvent(new CustomEvent('openroom', { detail: { roomId: 'r-tod' } }));
        await flush();
        const week = q(el, 'c-kvell-room-week');
        expect([week.roomId, q(el, '.title').textContent]).toEqual(['r-tod', 'Toddlers']);
    });
});

describe('Coverage: one view switch and one date (D89, D90)', () => {
    const $ = (el, selector) => el.shadowRoot.querySelector(selector);
    const tabs = (el) => [...el.shadowRoot.querySelectorAll('[role="tab"]')];
    const pick = async (el, key) => {
        $(el, `[data-view="${key}"]`).click();
        await flush();
    };
    const navWords = (el) => [...el.shadowRoot.querySelectorAll('[data-nav]')].map((b) => b.getAttribute('aria-label'));

    test('SHOW-40 three views in one shared tab list, Day, Week and Month, with no view by teacher (D184); the chosen tab is the one Tab stop', async () => {
        const el = await renderDay(smallCenter({ words: { rooms: 'classes', teachers: 'educators' } }));
        const list = $(el, '[role="tablist"]');
        expect([list.className, list.getAttribute('aria-label')]).toEqual(['kv-tabs', 'Coverage view']);
        const panel = $(el, '[role="tabpanel"]');
        expect(tabs(el).map((t) => [t.textContent, t.className, t.getAttribute('aria-selected'), t.getAttribute('tabindex'), t.getAttribute('aria-controls') === panel.id])).toEqual([
            ['Day', 'kv-tab kv-focus', 'true', '0', true],
            ['Week', 'kv-tab kv-focus', 'false', '-1', true],
            ['Month', 'kv-tab kv-focus', 'false', '-1', true]
        ]);
        expect([panel.id.startsWith('coverage-view'), panel.getAttribute('aria-label'), Boolean(view(el))]).toEqual([true, 'Day view', true]);
        expect([$(el, '[data-view="teachers"]'), $(el, 'c-kvell-teacher-day')]).toEqual([null, null]);
        // Arrow keys, Home and End move between the views, choosing as they go, and focus follows.
        const key = async (k) => {
            list.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));
            await flush();
        };
        await key('ArrowRight');
        expect([tabs(el)[1].getAttribute('aria-selected'), el.shadowRoot.activeElement, $(el, 'c-kvell-calendar').kind, view(el)]).toEqual(['true', tabs(el)[1], 'week', null]);
        await key('End');
        expect([el.shadowRoot.activeElement.dataset.view, $(el, 'c-kvell-calendar').kind]).toEqual(['month', 'month']);
        await key('ArrowRight');
        expect(el.shadowRoot.activeElement.dataset.view).toBe('rooms');
        await key('ArrowLeft');
        await key('ArrowLeft');
        expect([el.shadowRoot.activeElement.dataset.view, $(el, 'c-kvell-calendar').kind]).toEqual(['week', 'week']);
        await key('Home');
        await key('a');
        expect([el.shadowRoot.activeElement.dataset.view, Boolean(view(el))]).toEqual(['rooms', true]);
        // Choosing the view already shown changes nothing.
        await pick(el, 'rooms');
        expect(Boolean(view(el))).toBe(true);
    });

    test('SHOW-40 changing view keeps the date and closes Assign cover; a day opened from Week, Month or the home shows on Day', async () => {
        const el = await renderDay();
        nav(el, 'next').click();
        await flush();
        view(el).dispatchEvent(new CustomEvent('assigncover', { detail: { roomId: 'r-pre', start: '09:00', end: '10:00' } }));
        await flush();
        expect(Boolean($(el, 'c-kvell-room-popup'))).toBe(true);
        await pick(el, 'week');
        await pick(el, 'rooms');
        expect([view(el).plan.date, $(el, 'c-kvell-room-popup')]).toEqual([TUESDAY, null]);
        await pick(el, 'month');
        expect([$(el, 'c-kvell-calendar').date, $(el, '.day-status-row'), $(el, '.loading')]).toEqual([TUESDAY, null, null]);
        $(el, 'c-kvell-calendar').dispatchEvent(new CustomEvent('openday', { detail: { date: '2026-12-10' } }));
        await flush();
        expect([tabs(el)[0].getAttribute('aria-selected'), view(el).plan.date]).toEqual(['true', '2026-12-10']);
        // Coming back from the list of screens keeps the view chosen last.
        await pick(el, 'week');
        go(el, 'teachers');
        await flush();
        go(el, 'day');
        await flush();
        expect($(el, 'c-kvell-calendar').kind).toBe('week');
    });

    test('SHOW-41 D194 the arrows move the shared date by the view\'s unit, the date shown between them, "Back to today" only away from today', async () => {
        const el = await renderDay();
        const asked = jest.fn();
        el.addEventListener('needdata', asked);
        const date = () => $(el, '[data-action="choose-date"]').textContent;
        const group = () => $(el, '.date-nav').getAttribute('aria-label');
        expect([navWords(el), date(), group()]).toEqual([['Previous day', 'Next day'], 'Mon, Dec 7, 2026', 'Choose a day']);
        await pick(el, 'week');
        expect([navWords(el), date(), group()]).toEqual([['Previous week', 'Next week'], 'Dec 7 to 13, 2026', 'Choose a week']);
        nav(el, 'next').click();
        await flush();
        expect([navWords(el), date(), $(el, 'c-kvell-calendar').date, asked.mock.calls.at(-1)[0].detail]).toEqual([['Previous week', 'Next week', 'Back to today'], 'Dec 14 to 20, 2026', '2026-12-14', { date: '2026-12-14' }]);
        // The week shown holds today, even on another day of it: no mark.
        nav(el, 'previous').click();
        nav(el, 'previous').click();
        nav(el, 'next').click();
        await flush();
        await pick(el, 'rooms');
        nav(el, 'next').click();
        await flush();
        await pick(el, 'week');
        expect([date(), nav(el, 'today')]).toEqual(['Dec 7 to 13, 2026', null]);
        await pick(el, 'month');
        expect([navWords(el), date()]).toEqual([['Previous month', 'Next month'], 'December 2026']);
        nav(el, 'next').click();
        await flush();
        expect([date(), $(el, 'c-kvell-calendar').date, navWords(el)]).toEqual(['January 2027', '2027-01-08', ['Previous month', 'Next month', 'Back to today']]);
        nav(el, 'today').click();
        await flush();
        expect([date(), $(el, 'c-kvell-calendar').date]).toEqual(['December 2026', MONDAY]);
        // The new date carries to the day view: a month on, then Day, shows that day.
        nav(el, 'next').click();
        await flush();
        await pick(el, 'rooms');
        expect([date(), view(el).plan.date]).toEqual(['Thu, Jan 7, 2027', '2027-01-07']);
    });

    test('ACT-16 a cover answered while another Coverage view shows is not said there or on Day', async () => {
        const el = await renderDay();
        const sent = jest.fn();
        el.addEventListener('save', sent);
        view(el).dispatchEvent(new CustomEvent('assigncover', { detail: { roomId: 'r-pre', start: '09:00', end: '10:00' } }));
        await flush();
        placeIn($(el, 'c-kvell-room-popup'), 't-cara');
        await flush();
        await pick(el, 'week');
        el.saved = { token: sent.mock.calls[0][0].detail.change.token, ok: true, error: null };
        await flush();
        expect($(el, '.day-status')).toBeNull();
        await pick(el, 'rooms');
        expect($(el, '.day-status').textContent).toBe('');
    });

    test('SHOW-41 a month on keeps the day of the month, or the month\'s last day, across years', async () => {
        const el = createElement('c-kvell-app', { is: KvellApp });
        // Open every day, so the 31st (a Sunday) is where Coverage opens (SHOW-640).
        Object.assign(el, { data: smallCenter({ center: { ...smallCenter().center, openWeekdays: [1, 2, 3, 4, 5, 6, 7] } }), today: '2027-01-31' });
        document.body.appendChild(el);
        go(el, 'day');
        await flush();
        await pick(el, 'month');
        const shown = () => $(el, 'c-kvell-calendar').date;
        nav(el, 'next').click();
        await flush();
        expect(shown()).toBe('2027-02-28');
        nav(el, 'previous').click();
        nav(el, 'previous').click();
        await flush();
        expect(shown()).toBe('2026-12-28');
    });

    test('SHOW-44 SHOW-112 Calendar opens the school year setup; the list of screens shows counts, never descriptions', async () => {
        const el = await render();
        const items = el.shadowRoot.querySelector('c-kvell-nav').items;
        expect(items.some((i) => i.hint)).toBe(false);
        expect(items.filter((i) => ['day', 'calendar'].includes(i.key)).map((i) => [i.key, i.label])).toEqual([
            ['day', 'Coverage'],
            ['calendar', 'Calendar']
        ]);
        go(el, 'calendar');
        await flush();
        const year = $(el, 'c-kvell-school-year');
        expect([year.today, year.data === el.data, year.words, $(el, '.title').textContent, $(el, '[role="tablist"]'), $(el, 'c-kvell-calendar')]).toEqual([MONDAY, true, undefined, 'Calendar', null, null]);
        // Its events reach the frame as every screen's do.
        const saved = jest.fn();
        el.addEventListener('save', saved);
        year.dispatchEvent(new CustomEvent('save', { detail: { change: { type: 'saveRecord', kind: 'center', record: { id: 'c1' } } } }));
        expect(saved.mock.calls[0][0].detail.change.kind).toBe('center');
        year.dispatchEvent(new CustomEvent('navigate', { detail: { screen: 'setup' } }));
        await flush();
        expect($(el, '.title').textContent).toBe('Setup');
    });
});

describe('SETUP-180 MSG-60 the first setup takes Kvell\'s place until the center is set up', () => {
    const q = (el, selector) => el.shadowRoot.querySelector(selector);
    const CENTER = { id: 'ctr', name: 'New Center', openTime: '07:00', closeTime: '18:00', openWeekdays: [1, 2, 3, 4, 5], timeZone: 'America/New_York', specialDays: [] };
    const emptyCenter = (center = CENTER) => ({ center, ageGroups: [], rooms: [], teachers: [], usualBlocks: [], absences: [], covers: [], dailyCounts: [] });
    const first = (el) => q(el, 'c-kvell-first-setup');

    test('SETUP-180 SETUP-170 a new location opens on the first setup and nothing else; a return halfway lands on it again', async () => {
        const el = await render(emptyCenter({ absenceReasons: [], specialDays: [], setupDone: [] }), { onToday: false });
        await flush();
        expect([Boolean(first(el)), q(el, '.main'), q(el, 'c-kvell-nav')]).toEqual([true, null, null]);
        expect([first(el).data, first(el).today]).toEqual([el.data, MONDAY]);
        // Halfway: a center and a room, the center marked done.
        el.data = { ...emptyCenter({ ...CENTER, setupDone: ['center'] }), rooms: [{ id: 'r1', name: 'Wrens', childCount: 8, ageGroupIds: [] }] };
        await flush();
        expect(Boolean(first(el))).toBe(true);
    });

    test('MSG-60 every change sent while setting up is marked first setup; once finished, none is', async () => {
        const el = await render(emptyCenter(), { onToday: false });
        await flush();
        const saved = jest.fn();
        el.addEventListener('save', saved);
        first(el).dispatchEvent(new CustomEvent('save', { detail: { change: { type: 'saveRecord', kind: 'teacher', record: { name: 'Eli Newman' }, token: 'firstSetup-1' } } }));
        expect(saved.mock.calls[0][0].detail.change).toEqual({ type: 'saveRecord', kind: 'teacher', record: { name: 'Eli Newman' }, token: 'firstSetup-1', firstSetup: true });
        el.saved = { token: 'firstSetup-1', ok: true };
        await flush();
        expect(first(el).saved).toEqual({ token: 'firstSetup-1', ok: true });
        el.data = { ...smallCenter(), center: { ...smallCenter().center, id: 'ctr', setupDone: ['center', 'ageGroups', 'rooms', 'teachers'] } };
        await flush();
        expect(first(el)).toBeNull();
        go(el, 'home');
        await flush();
        q(el, 'c-kvell-home').dispatchEvent(new CustomEvent('save', { detail: { change: { type: 'saveRecord', kind: 'teacher', record: { name: 'Fay Rowe' } } } }));
        expect(saved.mock.calls[1][0].detail.change.firstSetup).toBeUndefined();
    });

    test('SETUP-180 SETUP-170 SHOW-638 FILE-9 finishing opens Coverage, as the fifth card says; Open a Kvell file steps aside to Setup\'s History, which holds Back up or move (D262), until another screen is asked for', async () => {
        const el = await render(emptyCenter({ ...CENTER, setupDone: ['center'] }), { onToday: false });
        await flush();
        first(el).dispatchEvent(new CustomEvent('openfile'));
        await flush();
        expect([first(el), q(el, '.title').textContent, q(el, 'c-kvell-setup').startSection]).toEqual([null, 'Setup', 'history']);
        // Backing out to another screen without opening a file: the first setup is back.
        el.shadowRoot.querySelector('c-kvell-nav').dispatchEvent(new CustomEvent('navigate', { detail: { screen: 'home' } }));
        await flush();
        expect(Boolean(first(el))).toBe(true);
        const other = await render({ ...smallCenter(), usualBlocks: [], center: { ...smallCenter().center, id: 'ctr', setupDone: ['center'] } }, { onToday: false });
        await flush();
        expect(Boolean(first(other))).toBe(true);
        // A first schedule placed: the records alone would count as set up, but the first setup, once open, stays until finished.
        other.data = { ...smallCenter(), center: { ...smallCenter().center, id: 'ctr', setupDone: ['center'] } };
        await flush();
        expect(Boolean(first(other))).toBe(true);
        // As the holders answer: the reload with all four marked comes first, the first setup gone before its save is answered.
        other.data = { ...other.data, center: { ...other.data.center, setupDone: ['center', 'ageGroups', 'rooms', 'teachers'] } };
        await flush();
        await flush(); // drawn on Today, where it opens, before the frame turns to Coverage
        expect([first(other), q(other, '.title').textContent, other.shadowRoot.activeElement === q(other, '.title')]).toEqual([null, 'Coverage', true]);
    });

    test('SETUP-180 SHOW-638 a center with rooms and teachers that never marked anything opens as any set-up center does, on Today', async () => {
        const el = await render(undefined, { onToday: false });
        await flush();
        expect([first(el), Boolean(el.shadowRoot.querySelector('c-kvell-home'))]).toEqual([null, true]);
    });

    test('SETUP-180 a location the first setup started, its records complete, opens on the first setup again after a reload', async () => {
        const el = await render({ ...smallCenter(), center: { ...smallCenter().center, id: 'ctr', setupDone: ['center', 'started'] } }, { onToday: false });
        await flush();
        expect([Boolean(first(el)), q(el, '.main')]).toEqual([true, null]);
    });

    test('SETUP-180 a center partly marked under the old Mark done, with rooms, teachers and schedules, opens on Today, never the first setup', async () => {
        const el = await render({ ...smallCenter(), center: { ...smallCenter().center, id: 'ctr', setupDone: ['center', 'rooms'] } }, { onToday: false });
        await flush();
        expect([first(el), q(el, '.title').textContent]).toEqual([null, 'This week']);
    });
});

describe('SHOW-107 SHOW-108 Coverage on a closed day (D104)', () => {
    test('SHOW-640 the Day view says why in one sentence and offers the next open day, which Coverage moves to; a closed today opens on it', async () => {
        const data = smallCenter({ center: { ...smallCenter().center, openWeekdays: [1, 2, 3, 4, 5], specialDays: [{ id: 's1', date: '2026-12-14', label: 'Staff training', closed: true }] } });
        const el = await renderDay(data);
        expect([view(el).closedText, view(el).nextOpenDay]).toEqual(['', null]);
        // Saturday: the weekday it never opens, and the next open day skips Monday's closed special day.
        for (let i = 0; i < 5; i++) nav(el, 'next').click();
        await flush();
        expect([view(el).plan.date, view(el).closedText, view(el).nextOpenDay]).toEqual(['2026-12-12', "Not open on Sat, Dec 12.", '2026-12-15']);
        view(el).dispatchEvent(new CustomEvent('opennextday', { detail: { date: view(el).nextOpenDay } }));
        await flush();
        expect([view(el).plan.date, view(el).closedText, el.shadowRoot.querySelector('[data-action="choose-date"]').textContent]).toEqual(['2026-12-15', '', 'Tue, Dec 15, 2026']);
        // SHOW-640: today closed, Coverage's "today" is the next open day: on it there is no Back mark; from
        // the closed today, an arrow back, the mark goes to that day and says so; "today" with the special day's name.
        el.today = '2026-12-14';
        await flush();
        expect(el.shadowRoot.querySelector('[data-nav="today"]')).toBeNull();
        nav(el, 'previous').click();
        await flush();
        const mark = el.shadowRoot.querySelector('[data-nav="today"]');
        expect([view(el).plan.date, view(el).closedText, view(el).nextOpenDay, mark.getAttribute('aria-label'), mark.title]).toEqual(['2026-12-14', 'Not open today. Staff training.', '2026-12-15', 'Back to Tue, Dec 15', 'Back to Tue, Dec 15']);
        mark.click();
        await flush();
        expect(view(el).plan.date).toBe('2026-12-15');
    });
});

describe('Kvell app shell, links between screens', () => {
    test('MSG-14 a failed message opened from Today reaches To send, which opens it on Sent and failed, chosen (U3)', async () => {
        const el = await render(smallCenter({ messages: [{ id: 'm5', teacherId: 't-ben', date: TUESDAY, status: 'failed', result: 'Bounced.' }] }));
        await flush();
        el.shadowRoot.querySelector('c-kvell-home').dispatchEvent(new CustomEvent('navigate', { detail: { screen: 'tosend', messageId: 'm5' } }));
        await flush();
        await flush();
        const toSend = el.shadowRoot.querySelector('c-kvell-to-send');
        expect([
            el.shadowRoot.querySelector('.title').textContent,
            toSend.shadowRoot.querySelector('[data-section="history"]').getAttribute('aria-selected'),
            toSend.shadowRoot.querySelector('.kv-panel-title')?.textContent.trim()
        ]).toEqual(['To send', 'true', 'Ben Sample']);
        // Chosen from the list of screens, To send opens with nothing chosen.
        go(el, 'home');
        await flush();
        go(el, 'tosend');
        await flush();
        expect(el.shadowRoot.querySelector('c-kvell-to-send').shadowRoot.querySelector('[data-panel="message"]')).toBeNull();
    });
});

describe('R5 a leaver on the days before they stopped (D153)', () => {

    test('R5 the search, a plain list, leaves out one inactive from today', async () => {
        const data = smallCenter();
        data.teachers = data.teachers.map((t) => (t.id === 't-ben' ? { ...t, inactiveFrom: MONDAY } : t));
        const el = await renderDay(data);
        // The search finds active ones only: as of today, Ben is not.
        expect(el.shadowRoot.querySelector('c-kvell-search.search').teachers.find((t) => t.id === 't-ben').active).toBe(false);
    });
});

describe('SHOW-295 D257 the week of the cycle in Coverage\'s top bar', () => {
    test('SHOW-295 drawn only where schedules repeat, so no empty piece takes a gap beside the date; never on the Month', async () => {
        const plain = await renderDay(smallCenter());
        expect(plain.shadowRoot.querySelector('c-kvell-cycle-week')).toBeNull();
        const base = smallCenter();
        const cycled = await renderDay({ ...base, center: { ...base.center, id: 'ctr', cycleWeeks: 2, weekMarks: [{ date: MONDAY, week: 1 }] } });
        expect(cycled.shadowRoot.querySelectorAll('c-kvell-cycle-week').length).toBeGreaterThan(0);
    });
});

test('Standalone preview can use roster coverage without a department directory', async () => {
    const el = await render();
    go(el, 'day');
    await flush();
    expect(view(el).roster).toBeUndefined();
    el.rosterCoverage = true;
    await flush();
    expect(view(el).roster.length).toBeGreaterThan(0);
    el.directory = { center: 'Center', active: 'camp', administration: [], departments: [{ key: 'camp', name: 'Camp', pages: ['day'] }] };
    await flush();
    expect(view(el).roster).toBeUndefined();
});
