import { createElement } from 'lwc';
import KvellApp from 'c/kvellApp';
import { smallCenter, MONDAY, TUESDAY } from 'kvell-test/testCenters';
import { flush, clearPage } from 'kvell-test/testSupport';

// Coverage's Print day: the Daily summary for the date shown, not only today (D131).

const q = (el, s) => el.shadowRoot.querySelector(s);
const button = (el) => q(el, '[data-action="print-day"]');
const absent = (start, end, extra = {}) => ({ id: `a-${start}`, teacherId: 't-ben', date: MONDAY, start, end, ...extra });

async function renderDay(data, today = TUESDAY) {
    const el = createElement('c-kvell-app', { is: KvellApp });
    el.data = data;
    el.today = today;
    document.body.appendChild(el);
    q(el, 'c-kvell-nav').dispatchEvent(new CustomEvent('navigate', { detail: { screen: 'day' } }));
    await flush();
    return el;
}

async function goTo(el, nav) {
    q(el, `[data-nav="${nav}"]`).click();
    await flush();
}

let print;
beforeEach(() => {
    print = jest.fn();
    window.print = print;
});

afterEach(() => {
    window.dispatchEvent(new Event('afterprint'));
    clearPage();
});

describe('SETUP-96 Print day on Coverage', () => {
    test('SETUP-96 on a past day it prints the Daily summary for the day shown, alone on paper, never on screen and never with a reason', async () => {
        const data = smallCenter({
            absences: [absent('09:00', '11:00', { reason: 'PRIVATE-REASON' })],
            requests: [{ id: 'q1', teacherId: 't-dov', status: 'new', startDate: MONDAY, text: 'PRIVATE-REQUEST' }]
        });
        const el = await renderDay(data);
        await goTo(el, 'previous');
        const b = button(el);
        expect([b.textContent, b.className, b.getAttribute('aria-disabled'), b.getAttribute('aria-label'), b.title]).toEqual(['Print day', 'kv-button kv-button_secondary kv-button_small kv-focus', 'false', 'Print day', 'The day on one page, with no absence reason.']);
        expect(q(el, 'c-kvell-print-plan')).toBeNull();
        b.click();
        await flush();
        const plan = q(el, 'c-kvell-print-plan');
        expect([plan.className, plan.which, plan.date, plan.today, plan.data]).toEqual(['print-plan', 'summary', MONDAY, TUESDAY, data]);
        expect(print).toHaveBeenCalledTimes(1);
        expect(q(el, 'main').className).toBe('main main_printing');
        const sheet = plan.shadowRoot;
        expect(sheet.querySelector('h1').textContent).toBe('Day summary · Monday, December 7');
        expect(sheet.querySelector('[data-part="out"] h2').textContent).toBe('Absent');
        expect(sheet.querySelector('[data-part="out"] p').textContent).toBe('Ben Sample');
        expect([...sheet.querySelectorAll('.day-rooms thead th')].map((th) => th.textContent)).toEqual(['Room', 'Needs', 'The day']);
        expect(sheet.innerHTML).not.toContain('PRIVATE');
        // Taken down after printing.
        window.dispatchEvent(new Event('afterprint'));
        await flush();
        expect([q(el, 'c-kvell-print-plan'), q(el, 'main').className]).toEqual([null, 'main']);
        const css = require('fs').readFileSync(require('path').join(__dirname, '..', 'kvellApp.css'), 'utf8');
        expect(css).toMatch(/@media print \{[\s\S]*\.main_printing > :not\(\.print-plan\) \{\s*display: none;/);
        expect(css).toMatch(/@media screen \{\s*\.print-plan \{\s*display: none;/);
        expect(css).toMatch(/@media print \{[\s\S]*\.side,\s*\.toolbar \{\s*display: none;/);
    });

    test('SETUP-96 offered on the Rooms and Teachers views only; on today it prints today\'s summary as Today does', async () => {
        const el = await renderDay(smallCenter({ absences: [absent('09:00', '11:00')] }), MONDAY);
        expect(button(el)).not.toBeNull();
        q(el, '[data-view="teachers"]').click();
        await flush();
        expect(button(el).getAttribute('aria-disabled')).toBe('false');
        button(el).click();
        await flush();
        const sheet = q(el, 'c-kvell-print-plan').shadowRoot;
        expect([sheet.querySelector('[data-part="out"] h2').textContent, sheet.querySelector('.day-rooms thead th:last-child').textContent]).toEqual(['Absent today', 'Today']);
        for (const view of ['week', 'month']) {
            q(el, `[data-view="${view}"]`).click();
            await flush();
            expect(button(el)).toBeNull();
        }
    });

    test('SETUP-96 unusable while the day shown isn\'t loaded; a closed day still prints, saying it was closed', async () => {
        const el = await renderDay({ ...smallCenter(), range: { from: TUESDAY, to: TUESDAY } });
        await goTo(el, 'previous');
        const b = button(el);
        expect([b.getAttribute('aria-disabled'), b.getAttribute('aria-label'), b.title]).toEqual(['true', "Print day. This day's records aren't loaded yet.", "This day's records aren't loaded yet."]);
        b.click();
        await flush();
        expect([q(el, 'c-kvell-print-plan'), print.mock.calls.length]).toEqual([null, 0]);

        const closed = await renderDay(smallCenter());
        for (let i = 0; i < 4; i++) await goTo(closed, 'next'); // Saturday, December 12
        expect(button(closed).getAttribute('aria-disabled')).toBe('false');
        button(closed).click();
        await flush();
        const sheet = q(closed, 'c-kvell-print-plan').shadowRoot;
        expect([sheet.querySelector('h1').textContent, sheet.querySelector('.note').textContent]).toEqual(['Day summary · Saturday, December 12', "Saturday, December 12 is a closed day. The center doesn't open on Saturdays."]);
        expect(print).toHaveBeenCalledTimes(1);
    });
    test("SETUP-96 unusable on a day that can't be worked out, saying why to the keyboard and screen reader too", async () => {
        const data = smallCenter();
        const el = await renderDay({ ...data, center: { ...data.center, openTime: 'early' } });
        const b = button(el);
        expect(b.getAttribute('aria-disabled')).toBe('true');
        expect(b.title).toMatch(/^Today can't be worked out: /);
        expect(b.getAttribute('aria-label')).toBe(`Print day. ${b.title}`);
        b.click();
        await flush();
        expect([q(el, 'c-kvell-print-plan'), print.mock.calls.length]).toEqual([null, 0]);
    });

    test('SETUP-96 a print the browser never says has ended is taken down on leaving the day views', async () => {
        const el = await renderDay(smallCenter());
        button(el).click();
        await flush();
        expect(q(el, 'c-kvell-print-plan')).not.toBeNull();
        q(el, '[data-view="week"]').click();
        await flush();
        expect([q(el, 'c-kvell-print-plan'), q(el, 'main').className, button(el)]).toEqual([null, 'main', null]);
        q(el, '[data-view="rooms"]').click();
        await flush();
        expect([q(el, 'c-kvell-print-plan'), q(el, 'main').className]).toEqual([null, 'main']);
    });
});
