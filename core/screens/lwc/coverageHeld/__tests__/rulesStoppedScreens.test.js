import { createElement } from 'lwc';
import KvellApp from 'c/kvellApp';
import KvellRoomWeek from 'c/kvellRoomWeek';
import KvellTeacherWeek from 'c/kvellTeacherWeek';
import KvellCalendar from 'c/kvellCalendar';
import { smallCenter, MONDAY } from 'kvell-test/testCenters';
import { clearPage } from 'kvell-test/testSupport';

// Every name here is invented (core/preview/testCenters). While `mockStopped` is set, every plan asked
// of the rules fails as the rules themselves stopping does; the screens told the rules are back are kept.
let mockStopped = false;
const mockBack = new Set();
jest.mock('c/kvellRules', () => {
    const actual = jest.requireActual('c/kvellRules');
    return {
        ...actual,
        planDay: (data, date) => {
            if (mockStopped) throw Object.assign(new Error('The rules stopped working (x).'), { stopped: true });
            return actual.planDay(data, date);
        },
        onRulesBack: (draw) => {
            mockBack.add(draw);
            return () => mockBack.delete(draw);
        }
    };
});

const STOPPED = "Kvell's rules stopped working. Reload the page.";
const RANGE = { from: '2026-12-01', to: '2027-01-07' };
const data = () => ({ ...smallCenter(), range: RANGE });
// Its own strength (four microtasks), not testSupport's flush: a screen inside the app renders after the app does.
const flush = async () => {
    for (let i = 0; i < 4; i++) await Promise.resolve();
};
function mount(tag, is, props) {
    const el = createElement(tag, { is });
    Object.assign(el, props);
    document.body.appendChild(el);
    return el;
}
const said = (el) => el.shadowRoot.textContent;

afterEach(() => {
    mockStopped = false;
    clearPage();
});

describe('ACT-2 the rules stopping is said as such, and the screens are drawn again once they are back', () => {
    test('ACT-2 Coverage, a room\'s week, a teacher\'s week and the week say to reload, then show the day once the rules are back', async () => {
        mockStopped = true;
        const app = mount('c-kvell-app', KvellApp, { data: data(), today: MONDAY });
        app.shadowRoot.querySelector('c-kvell-nav').dispatchEvent(new CustomEvent('navigate', { detail: { screen: 'day' } }));
        const room = mount('c-kvell-room-week', KvellRoomWeek, { data: data(), today: MONDAY, roomId: 'r-tod' });
        const teacher = mount('c-kvell-teacher-week', KvellTeacherWeek, { data: data(), today: MONDAY, teacherId: 't-ana' });
        const week = mount('c-kvell-calendar', KvellCalendar, { data: data(), today: MONDAY, date: MONDAY, kind: 'week' });
        await flush();
        const screens = { app, room, teacher };
        for (const [name, el] of Object.entries(screens)) {
            expect([name, said(el).includes(STOPPED)]).toEqual([name, true]);
            expect([name, said(el).includes('opening hours')]).toEqual([name, false]);
        }
        expect(said(week)).toContain('Reload page');
        expect(said(week)).not.toContain('Check hours');
        expect(mockBack.size).toBeGreaterThanOrEqual(4);

        mockStopped = false;
        for (const draw of [...mockBack]) draw();
        await flush();
        for (const [name, el] of Object.entries({ ...screens, week })) {
            expect([name, said(el).includes(STOPPED) || said(el).includes('Reload page')]).toEqual([name, false]);
        }
        expect(app.shadowRoot.querySelector('p.loading')).toBeNull();
    });

    test('ACT-2 a screen gone is told nothing', async () => {
        const before = mockBack.size;
        const room = mount('c-kvell-room-week', KvellRoomWeek, { data: data(), today: MONDAY, roomId: 'r-tod' });
        await flush();
        expect(mockBack.size).toBe(before + 1);
        document.body.removeChild(room);
        expect(mockBack.size).toBe(before);
    });
});
