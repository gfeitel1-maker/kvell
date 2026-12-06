import { createElement } from 'lwc';
import KvellApp from 'c/kvellApp';
import { smallCenter, MONDAY, TUESDAY } from '../../../../../../preview/testCenters';

function render(data = smallCenter({ absences: [{ id: 'a1', teacherId: 't-dov', date: MONDAY, start: '09:00', end: '10:00' }] })) {
    const el = createElement('c-kvell-app', { is: KvellApp });
    el.data = data;
    el.today = MONDAY;
    document.body.appendChild(el);
    return el;
}

/** The app opens on the home (D64); most tests start on the day grid. */
/** Choose a screen from the list on the left. */
function go(el, screen, extra = {}) {
    el.shadowRoot.querySelector('c-kvell-nav').dispatchEvent(new CustomEvent('navigate', { detail: { screen, ...extra } }));
}

async function renderDay(data) {
    const el = render(data);
    go(el, 'day');
    await Promise.resolve();
    return el;
}

const view = (el) => el.shadowRoot.querySelector('c-kvell-daily-view');
const nav = (el, which) => el.shadowRoot.querySelector(`[data-nav="${which}"]`);
const flush = () => Promise.resolve();

afterEach(() => {
    while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
});

describe('Kvell app shell', () => {
    test('ACT-1 opens on today and plans it', async () => {
        const el = await renderDay();
        expect(el.shadowRoot.querySelector('.date').textContent).toBe('Monday, December 7, 2026');
        expect(view(el).plan.date).toBe(MONDAY);
        expect(view(el).rooms).toHaveLength(2);
        expect(nav(el, 'today').disabled).toBe(true);
    });

    test('ACT-1 ACT-2 moving between days plans the new day and asks for its records', async () => {
        const el = await renderDay();
        const needed = jest.fn();
        el.addEventListener('needdata', needed);
        nav(el, 'next').click();
        await flush();
        expect(view(el).plan.date).toBe(TUESDAY);
        expect(nav(el, 'today').disabled).toBe(false);
        expect(needed.mock.calls[0][0].detail).toEqual({ date: TUESDAY });
        nav(el, 'previous').click();
        nav(el, 'previous').click();
        await flush();
        expect(view(el).plan.date).toBe('2026-12-06');
        nav(el, 'today').click();
        await flush();
        expect(view(el).plan.date).toBe(MONDAY);
    });

    test('ACT-5 ACT-6 choosing an under stretch opens Assign cover; choosing a teacher asks to save that cover', async () => {
        const el = await renderDay();
        const saved = jest.fn();
        el.addEventListener('save', saved);
        view(el).dispatchEvent(new CustomEvent('assigncover', { detail: { roomId: 'r-pre', start: '09:00', end: '10:00' } }));
        await flush();
        const panel = el.shadowRoot.querySelector('c-kvell-cover-panel');
        expect(panel.options.map((o) => o.name)).toEqual(['Ana Example', 'Ben Sample', 'Cara Float', 'Dov Test']);
        panel.dispatchEvent(new CustomEvent('choose', { detail: { teacherId: 't-cara' } }));
        await flush();
        expect(saved.mock.calls[0][0].detail).toEqual({
            change: { type: 'addCover', cover: { teacherId: 't-cara', roomId: 'r-pre', date: MONDAY, start: '09:00', end: '10:00' } }
        });
        expect(el.shadowRoot.querySelector('c-kvell-cover-panel')).toBeNull();
    });

    test('ACT-5 SHOW-15 closing the panel, or moving to another day, puts it away', async () => {
        const el = await renderDay();
        const saved = jest.fn();
        el.addEventListener('save', saved);
        view(el).dispatchEvent(new CustomEvent('assigncover', { detail: { roomId: 'r-pre', start: '09:00', end: '10:00' } }));
        await flush();
        el.shadowRoot.querySelector('c-kvell-cover-panel').dispatchEvent(new CustomEvent('close'));
        await flush();
        expect(el.shadowRoot.querySelector('c-kvell-cover-panel')).toBeNull();
        view(el).dispatchEvent(new CustomEvent('assigncover', { detail: { roomId: 'r-pre', start: '09:00', end: '10:00' } }));
        await flush();
        nav(el, 'next').click();
        await flush();
        expect(el.shadowRoot.querySelector('c-kvell-cover-panel')).toBeNull();
        expect(saved).not.toHaveBeenCalled();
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
    test('SHOW-16 Kvell opens on the round-up home, with the day one choice away', async () => {
        const el = render();
        const home = el.shadowRoot.querySelector('c-kvell-home');
        expect([Boolean(home), view(el), home.today]).toEqual([true, null, MONDAY]);
        expect(el.shadowRoot.querySelector('c-kvell-nav').items.find((i) => i.current).key).toBe('home');
        expect(nav(el, 'next')).toBeNull();
        go(el, 'day');
        await flush();
        expect([el.shadowRoot.querySelector('c-kvell-home'), view(el).plan.date]).toEqual([null, MONDAY]);
        go(el, 'home');
        await flush();
        expect(view(el)).toBeNull();
    });

    test('SHOW-17 choosing a stretch on the home opens its day with Assign cover; choosing a room opens its day at that room', async () => {
        const el = render();
        const needed = jest.fn();
        el.addEventListener('needdata', needed);
        el.shadowRoot.querySelector('c-kvell-home').dispatchEvent(new CustomEvent('openday', { detail: { date: MONDAY, roomId: 'r-pre', start: '09:00', end: '10:00' } }));
        await flush();
        expect(view(el).focusRoom).toBe('r-pre');
        expect(el.shadowRoot.querySelector('c-kvell-cover-panel').request).toEqual({ roomId: 'r-pre', start: '09:00', end: '10:00' });
        expect(needed.mock.calls[0][0].detail).toEqual({ date: MONDAY });
        go(el, 'home');
        await flush();
        el.shadowRoot.querySelector('c-kvell-home').dispatchEvent(new CustomEvent('openday', { detail: { date: TUESDAY } }));
        await flush();
        expect([view(el).plan.date, view(el).focusRoom, el.shadowRoot.querySelector('c-kvell-cover-panel')]).toEqual([TUESDAY, null, null]);
    });

    test('SHOW-16 coming back to the home returns to today and asks for its records', async () => {
        const el = await renderDay();
        const needed = jest.fn();
        el.addEventListener('needdata', needed);
        nav(el, 'next').click();
        await flush();
        go(el, 'home');
        await flush();
        expect(el.shadowRoot.querySelector('.date').textContent).toBe('Monday, December 7, 2026');
        expect(needed.mock.calls.at(-1)[0].detail).toEqual({ date: MONDAY });
        expect(el.shadowRoot.querySelector('c-kvell-home').today).toBe(MONDAY);
    });

    test('SHOW-21 the list of screens is on every screen; each screen opens with its title, and the current one is marked', async () => {
        const el = render(smallCenter({ absences: [{ id: 'a1', teacherId: 't-ben', date: MONDAY, start: '09:00', end: '11:00' }] }));
        const nav = () => el.shadowRoot.querySelector('c-kvell-nav');
        expect(nav().items.map((i) => i.key)).toEqual(['home', 'day', 'calendar', 'sep1', 'rooms', 'teachers', 'leave', 'sep2', 'setup']);
        expect(nav().items.find((i) => i.key === 'home').badge).toBe('1');
        const screens = [
            ['calendar', 'c-kvell-calendar', 'Calendar'],
            ['rooms', 'c-kvell-rooms', 'Rooms'],
            ['teachers', 'c-kvell-teachers', 'Teachers'],
            ['leave', 'c-kvell-leave', 'Leave requests'],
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

    test('TEACH-19 "Change usual schedule" on a teacher\'s week opens the Teachers screen with that teacher chosen', async () => {
        const el = render();
        go(el, 'teacher', { teacherId: 't-ben' });
        await flush();
        el.shadowRoot.querySelector('c-kvell-teacher-week').shadowRoot.querySelector('[data-action="schedule"]').click();
        await flush();
        const teachers = el.shadowRoot.querySelector('c-kvell-teachers');
        expect(teachers.teacherId).toBe('t-ben');
        expect(teachers.shadowRoot.querySelector('.row[data-id="t-ben"]').getAttribute('aria-pressed')).toBe('true');
        go(el, 'home');
        await flush();
        go(el, 'teachers'); // from the list of screens, nobody is chosen
        await flush();
        expect(el.shadowRoot.querySelector('c-kvell-teachers').shadowRoot.querySelector('[aria-pressed="true"]')).toBeNull();
    });

    test('TEACH-23 LEAVE-23 "Record an absence" on a teacher\'s week opens Leave on recording an absence, with that teacher chosen', async () => {
        const el = render();
        go(el, 'teacher', { teacherId: 't-ben' });
        await flush();
        el.shadowRoot.querySelector('c-kvell-teacher-week').shadowRoot.querySelector('[data-action="absence"]').click();
        await flush();
        const leave = el.shadowRoot.querySelector('c-kvell-leave');
        expect(leave.teacherId).toBe('t-ben');
        const record = leave.shadowRoot.querySelector('[data-panel="record"]');
        expect([leave.shadowRoot.querySelector('[data-section="absences"].switch').getAttribute('aria-pressed'), record.querySelector('select[data-field="teacherId"]').value]).toEqual(['true', 't-ben']);
        expect(leave.shadowRoot.querySelector('select[data-filter="teacher"]').value).toBe('t-ben');
        go(el, 'home');
        await flush();
        go(el, 'leave'); // from the list of screens, nobody is chosen and it opens on the requests
        await flush();
        const plain = el.shadowRoot.querySelector('c-kvell-leave');
        expect([plain.teacherId, Boolean(plain.shadowRoot.querySelector('[data-section="requests"].split'))]).toEqual([null, true]);
    });

    test('TEACH-16 a teacher\'s week asking for days not held is passed on to whatever holds the records', async () => {
        const el = render({ ...smallCenter(), range: { from: '2026-11-30', to: '2026-12-13' } });
        const asked = jest.fn();
        el.addEventListener('needdata', asked);
        go(el, 'teacher', { teacherId: 't-ana' });
        await flush();
        el.shadowRoot.querySelector('c-kvell-teacher-week').shadowRoot.querySelector('[data-nav="next"]').click();
        await flush();
        expect(asked.mock.calls.map((c) => c[0].detail)).toEqual([{ date: '2026-12-14' }]);
    });

    test('SHOW-21 a change from any screen is passed on to whatever holds the records', async () => {
        const el = render();
        const saved = jest.fn();
        el.addEventListener('save', saved);
        for (const [screen, tag] of [['rooms', 'c-kvell-rooms'], ['teachers', 'c-kvell-teachers'], ['leave', 'c-kvell-leave'], ['setup', 'c-kvell-setup']]) {
            go(el, screen);
            await flush();
            const change = { type: 'saveRecord', kind: 'room', record: { id: 'r-pre', name: screen } };
            el.shadowRoot.querySelector(tag).dispatchEvent(new CustomEvent('save', { detail: { change } }));
            expect(saved.mock.calls.at(-1)[0].detail).toEqual({ change });
        }
        go(el, 'calendar');
        await flush();
        el.shadowRoot.querySelector('c-kvell-calendar').dispatchEvent(new CustomEvent('openday', { detail: { date: TUESDAY } }));
        await flush();
        expect(view(el).plan.date).toBe(TUESDAY);
    });

    test('LEAVE-22 the leave screen\'s ask for a date\'s records is passed on, and that date becomes the one chosen', async () => {
        const el = render();
        const asked = jest.fn();
        el.addEventListener('needdata', asked);
        go(el, 'leave');
        await flush();
        el.shadowRoot.querySelector('c-kvell-leave').dispatchEvent(new CustomEvent('needdata', { detail: { date: '2027-01-20' } }));
        expect(asked.mock.calls.map((c) => c[0].detail)).toEqual([{ date: '2027-01-20' }]);
        // Back on the home, today is chosen again and its records asked for.
        go(el, 'home');
        expect(asked.mock.calls.at(-1)[0].detail).toEqual({ date: MONDAY });
        // With the last day that must be held with it, both are passed on.
        go(el, 'leave');
        await flush();
        el.shadowRoot.querySelector('c-kvell-leave').dispatchEvent(new CustomEvent('needdata', { detail: { date: '2027-01-20', to: '2027-02-01' } }));
        expect(asked.mock.calls.at(-1)[0].detail).toEqual({ date: '2027-01-20', to: '2027-02-01' });
    });

    test('LEAVE-11 the answer to a change sent with a token reaches the leave screen', async () => {
        const el = render();
        go(el, 'leave');
        await flush();
        el.saved = { token: 'accept-1', ok: true, error: null };
        await flush();
        expect(el.shadowRoot.querySelector('c-kvell-leave').saved).toEqual({ token: 'accept-1', ok: true, error: null });
    });
});
