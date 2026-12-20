import { createElement } from 'lwc';
import KvellApp from 'c/kvellApp';
import KvellRoomWeek from 'c/kvellRoomWeek';
import KvellTeacherWeek from 'c/kvellTeacherWeek';
import KvellCalendar from 'c/kvellCalendar';
import KvellPrintPlan from 'c/kvellPrintPlan';
import KvellTeacherCard from 'c/kvellTeacherCard';
import { summarySheet, planText } from 'c/kvellPrintDay';
import { smallCenter, MONDAY, TUESDAY } from 'kvell-test/testCenters';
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
    test('ACT-2 SETUP-76 the Daily summary drawn while the rules have stopped says to reload, never that it is loading or to check the hours', async () => {
        mockStopped = true;
        const print = mount('c-kvell-print-plan', KvellPrintPlan, { data: data(), today: MONDAY, which: 'summary' });
        await flush();
        expect(print.shadowRoot.querySelector('.note').textContent).toBe(STOPPED);
        expect(summarySheet(data(), TUESDAY, MONDAY).note).toBe(STOPPED);
        expect(planText(data(), MONDAY, 'summary').text).toBe(`Day summary · Mon, Dec 7\nMon, Dec 7, 2026\n\n${STOPPED}`);
    });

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

    // Rust-plan follow-up 12: the plan printed from Today (every room, or the Daily summary) and Coverage's
    // Print day redrew only when their records changed, so "stopped" stayed on them once the rules were back.
    test.each([
        ['the all-rooms plan', { which: 'all' }],
        ['the Daily summary', { which: 'summary' }],
        ['Coverage\'s Daily summary for another day', { which: 'summary', date: TUESDAY }]
    ])('ACT-2 SETUP-76 %s that said the rules stopped is drawn again once they are back', async (name, props) => {
        mockStopped = true;
        const before = mockBack.size;
        const print = mount('c-kvell-print-plan', KvellPrintPlan, { data: data(), today: MONDAY, ...props });
        await flush();
        expect([name, said(print).includes(STOPPED)]).toEqual([name, true]);
        expect([name, mockBack.size]).toEqual([name, before + 1]);
        mockStopped = false;
        for (const draw of [...mockBack]) draw();
        await flush();
        expect([name, said(print).includes(STOPPED), said(print).includes('Toddlers')]).toEqual([name, false, true]);
        document.body.removeChild(print);
        expect([name, mockBack.size]).toEqual([name, before]);
    });

    test('TEACH-665 ACT-2 the teacher card\'s Week says to reload while the rules have stopped, then is drawn again once they are back', async () => {
        mockStopped = true;
        const before = mockBack.size;
        const card = mount('c-kvell-teacher-card', KvellTeacherCard, { data: data(), today: MONDAY });
        card.open('t-ana');
        await flush();
        card.shadowRoot.querySelector('[data-fold="week"]').click();
        await flush();
        const lines = () => [...card.shadowRoot.querySelectorAll('[data-glance-day] .kv-row-what span')].map((s) => s.textContent);
        // Every open day of the week says it, never that it is loading or to check the hours.
        expect(lines().length).toBe(5);
        expect(new Set(lines())).toEqual(new Set([STOPPED]));
        expect(mockBack.size).toBeGreaterThan(before);
        mockStopped = false;
        for (const draw of [...mockBack]) draw();
        await flush();
        expect(lines().some((l) => l === STOPPED || l === 'Loading…' || l.includes('opening hours'))).toBe(false);
        expect(lines()[0]).toContain('Toddlers');
        // Gone from the page, it is told nothing more.
        document.body.removeChild(card);
        expect(mockBack.size).toBe(before);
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
