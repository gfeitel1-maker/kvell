import { createElement } from 'lwc';
import KvellApp from 'c/kvellApp';
import KvellRoomWeek from 'c/kvellRoomWeek';
import KvellPrintPlan from 'c/kvellPrintPlan';
import KvellTeacherWeek from 'c/kvellTeacherWeek';
import { roundUp } from 'c/kvellRoundUp';
import { summarySheet, planText } from 'c/kvellPrintDay';
import { smallCenter, MONDAY, TUESDAY } from 'kvell-test/testCenters';
import { clearPage } from 'kvell-test/testSupport';

// Every name here is invented (core/preview/testCenters). The center's opening time can't be read as a
// time, so every held day is unworkable: the rules can't plan it (ACT-2).
const RANGE = { from: '2026-12-01', to: '2027-01-07' };
const broken = () => {
    const data = smallCenter();
    return { ...data, center: { ...data.center, openTime: 'early' }, range: RANGE };
};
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
const texts = (el, selector) => [...el.shadowRoot.querySelectorAll(selector)].map((n) => n.textContent.trim());

afterEach(() => {
    clearPage();
});

describe('ACT-2 a held day the rules can not plan says so on every screen, never as loading', () => {
    test("ACT-2 Today and the printed plan: \"Today can't be planned yet\"", async () => {
        expect(roundUp({ data: broken(), today: MONDAY }).todayNote).toBe(`Today can't be planned yet. Check the center's opening hours in Setup.`);
        const print = mount('c-kvell-print-plan', KvellPrintPlan, { data: broken(), today: MONDAY });
        await flush();
        expect(print.shadowRoot.querySelector('.note').textContent).toBe(`Today can't be planned yet. Check the center's opening hours in Setup.`);
    });

    test("ACT-2 SETUP-76 the printed day summary says it, today or another day, on paper and as text, never \"still loading\"", async () => {
        const why = "can't be planned yet. Check the center's opening hours in Setup.";
        const print = mount('c-kvell-print-plan', KvellPrintPlan, { data: broken(), today: MONDAY, which: 'summary' });
        await flush();
        expect(print.shadowRoot.querySelector('.note').textContent).toBe(`Today ${why}`);
        expect(summarySheet(broken(), TUESDAY, MONDAY).note).toBe(`This day ${why}`);
        expect(planText(broken(), MONDAY, 'summary').text).toBe(`Day summary · Mon, Dec 7\nMon, Dec 7, 2026\n\nToday ${why}`);
    });

    test("ACT-2 Coverage's day view says it, today or another day, never \"Loading…\"", async () => {
        const el = mount('c-kvell-app', KvellApp, { data: broken(), today: MONDAY });
        el.shadowRoot.querySelector('c-kvell-nav').dispatchEvent(new CustomEvent('navigate', { detail: { screen: 'day' } }));
        await flush();
        const said = () => texts(el, 'p.loading');
        expect(said()).toEqual([`Today can't be planned yet. Check the center's opening hours in Setup.`]);
        el.shadowRoot.querySelector('[data-nav="next"]').click();
        await flush();
        expect(said()).toEqual([`This day can't be planned yet. Check the center's opening hours in Setup.`]);
    });

    test('ACT-2 the week and the month say it briefly in each day, never "Not loaded yet"', () => {
        const view = roundUp({ data: broken(), today: MONDAY, calendar: true });
        const monday = view.week.find((d) => d.date === MONDAY);
        expect(monday.facts.map((f) => f.text)).toEqual(["Check hours"]);
        expect(monday.label).toBe(`Mon 7 Today, Mon, Dec 7: Check the center's opening hours in Setup.`);
        const cell = view.month.days.find((d) => d.date === MONDAY);
        expect(cell.facts.map((f) => f.text)).toEqual(["Check hours"]);
        expect(cell.label).toContain(`Check the center's opening hours in Setup.`);
        expect(JSON.stringify(view.week) + JSON.stringify(view.month)).not.toMatch(/not loaded/i);
    });

    test("ACT-2 a room's week and a teacher's week say it in each day, and ask for nothing", async () => {
        const room = mount('c-kvell-room-week', KvellRoomWeek, { data: broken(), today: MONDAY, roomId: 'r-tod' });
        const needdata = jest.fn();
        room.addEventListener('needdata', needdata);
        await flush();
        expect(texts(room, '.unloaded')).toEqual(Array(5).fill("Check hours"));
        expect(texts(room, '.day-needs')).toEqual(Array(5).fill(`Check the center's opening hours in Setup.`));
        expect(room.shadowRoot.textContent).not.toMatch(/not loaded/i);
        expect(needdata).not.toHaveBeenCalled();
        const teacher = mount('c-kvell-teacher-week', KvellTeacherWeek, { data: broken(), today: MONDAY, teacherId: 't-ana' });
        await flush();
        expect(texts(teacher, '.seg-label')).toContain(`Check the center's opening hours in Setup.`);
        expect(teacher.shadowRoot.textContent).not.toMatch(/not loaded/i);
    });
});
