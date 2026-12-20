import { createElement } from 'lwc';
import KvellApp from 'c/kvellApp';
import { smallCenter, MONDAY } from 'kvell-test/testCenters';
import { flush, clearPage } from 'kvell-test/testSupport';

// D248: what the frame does for paper. How the page is laid out is the print styles' (scripts/print.test.js)
// and the screen check's, which prints in a real browser.

const q = (el, s) => el.shadowRoot.querySelector(s);

async function render(screen, today = MONDAY) {
    const el = createElement('c-kvell-app', { is: KvellApp });
    el.data = smallCenter({ absences: [{ id: 'a-1', teacherId: 't-ben', date: MONDAY, start: '09:00', end: '11:00' }] });
    el.today = today;
    document.body.appendChild(el);
    q(el, 'c-kvell-nav').dispatchEvent(new CustomEvent('navigate', { detail: { screen } }));
    await flush();
    return el;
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

describe('PRINT-5 a printed screen is headed by its name and its date', () => {
    test('PRINT-5 Coverage says its date, This week its week, Teachers its name alone; never shown on screen', async () => {
        const day = await render('day');
        const line = q(day, '[data-print-title]');
        expect([line.tagName, line.className, line.textContent]).toEqual(['P', 'print-title', 'Coverage · Mon, Dec 7, 2026']);
        expect(q(day, '.screen').firstElementChild).toBe(line);
        clearPage();
        const teachers = await render('teachers');
        expect(q(teachers, '[data-print-title]').textContent).toBe('Teachers');
        const css = require('fs').readFileSync(require('path').join(__dirname, '..', 'kvellApp.css'), 'utf8');
        expect(css).toMatch(/@media screen \{\s*\.print-plan,\s*\.print-title \{\s*display: none;/);
        expect(css).toMatch(/@media print \{[\s\S]*\.print-title \{\s*display: block;/);
    });

    test('PRINT-5 PRINT-9 while This week\'s plan is drawn for Print, the frame\'s line stays off it, and comes back after', async () => {
        const el = await render('home');
        expect(q(el, '[data-print-title]').textContent).toMatch(/^This week · /);
        const home = q(el, 'c-kvell-home');
        home.dispatchEvent(new CustomEvent('printplan', { detail: { on: true } }));
        await flush();
        expect(q(el, 'main').className).toBe('main main_plan');
        home.dispatchEvent(new CustomEvent('printplan', { detail: { on: false } }));
        await flush();
        expect(q(el, 'main').className).toBe('main');
        const css = require('fs').readFileSync(require('path').join(__dirname, '..', 'kvellApp.css'), 'utf8');
        expect(css).toMatch(/@media print \{[\s\S]*\.main_plan \.print-title \{\s*display: none;/);
    });
});

describe('PRINT-7 the browser\'s Print on Coverage\'s Day view prints the day on one page', () => {
    test('PRINT-7 on the Day view the browser\'s Print draws the Daily summary for the date shown, without opening another print', async () => {
        const el = await render('day');
        expect(q(el, 'c-kvell-print-plan')).toBeNull();
        window.dispatchEvent(new Event('beforeprint'));
        await flush();
        const plan = q(el, 'c-kvell-print-plan');
        expect([plan.which, plan.date, q(el, 'main').className, print.mock.calls.length]).toEqual(['summary', MONDAY, 'main main_printing', 0]);
        window.dispatchEvent(new Event('afterprint'));
        await flush();
        expect([q(el, 'c-kvell-print-plan'), q(el, 'main').className]).toEqual([null, 'main']);
    });

    test('PRINT-7 on the Week and Month views, and on every other screen, the browser prints the screen itself', async () => {
        const el = await render('day');
        for (const view of ['week', 'month']) {
            q(el, `[data-view="${view}"]`).click();
            await flush();
            window.dispatchEvent(new Event('beforeprint'));
            await flush();
            expect([view, q(el, 'c-kvell-print-plan'), q(el, 'main').className]).toEqual([view, null, 'main']);
            window.dispatchEvent(new Event('afterprint'));
        }
        clearPage();
        const teachers = await render('teachers');
        window.dispatchEvent(new Event('beforeprint'));
        await flush();
        expect(q(teachers, 'c-kvell-print-plan')).toBeNull();
    });
});
