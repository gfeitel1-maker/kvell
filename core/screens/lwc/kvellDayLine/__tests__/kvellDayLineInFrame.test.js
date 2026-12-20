import { createElement } from 'lwc';
import KvellApp from 'c/kvellApp';
import { smallCenter, MONDAY } from 'kvell-test/testCenters';
import { flush, clearPage } from 'kvell-test/testSupport';

// D209: the day line in Coverage's frame, on a window wider than 900px. Invented names only.
function mockWide() {
    const wide = { matches: false, addEventListener: jest.fn(), removeEventListener: jest.fn() };
    window.matchMedia = jest.fn(() => wide);
}

async function render() {
    const el = createElement('c-kvell-app', { is: KvellApp });
    el.data = smallCenter({ messages: [] });
    el.today = MONDAY;
    document.body.appendChild(el);
    await flush();
    return el;
}

const q = (el, selector) => el.shadowRoot.querySelector(selector);

beforeEach(() => mockWide());
afterEach(() => {
    clearPage();
    delete window.matchMedia;
});

describe('SHOW-620 D209 the day line in Coverage', () => {
    test('SHOW-620 D253 the corner\'s Switch hours opens the day line\'s form; closing it puts focus back on the corner\'s icon', async () => {
        const el = await render();
        q(el, 'c-kvell-nav').dispatchEvent(new CustomEvent('navigate', { detail: { screen: 'day' } }));
        await flush();
        const corner = q(el, 'c-kvell-shift-switch[slot="corner"]');
        const board = q(el, 'c-kvell-daily-view');
        // The board's corner slot holds it, over the hours.
        expect(board.shadowRoot.querySelector('.corner slot[name="corner"]')).not.toBeNull();
        const icon = corner.shadowRoot.querySelector('[data-action="switch-hours"]');
        icon.click();
        await flush();
        const line = q(el, 'c-kvell-day-line').shadowRoot.querySelector('c-kvell-shift-switch');
        expect(line.shadowRoot.querySelector('.switch-form')).not.toBeNull();
        line.shadowRoot.querySelector('[data-action="switch-close"]').click();
        await flush();
        expect([line.shadowRoot.querySelector('.switch-form'), corner.shadowRoot.activeElement]).toEqual([null, icon]);
    });

    test('SHOW-620 one day line on the Day view, under the bar and its saved line; none on Week or Month', async () => {
        const el = await render();
        q(el, 'c-kvell-nav').dispatchEvent(new CustomEvent('navigate', { detail: { screen: 'day' } }));
        await flush();
        const line = q(el, '.coverage c-kvell-day-line');
        expect(line).not.toBeNull();
        expect(q(el, 'c-kvell-early-breaks')).toBeNull(); // only inside the day line
        // D253: the switch's own instance in the frame is the board's corner icon, slotted into the board.
        const corner = q(el, 'c-kvell-shift-switch');
        expect([corner.slot, corner.corner, corner.parentElement.tagName]).toEqual(['corner', true, 'C-KVELL-DAILY-VIEW']);
        expect([line.date, line.today]).toEqual([MONDAY, MONDAY]);
        // The bar, with the saved line in it (D194, D200), comes before the day line.
        const bar = q(el, '.screen-head c-kvell-heading');
        expect(bar.compareDocumentPosition(line) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        expect(bar.shadowRoot.querySelector('[data-note="frame"]')).not.toBeNull();
        for (const view of ['week', 'month']) {
            q(el, `.screen-head [data-view="${view}"]`).click();
            await flush();
            expect([view, q(el, 'c-kvell-day-line')]).toEqual([view, null]);
        }
        q(el, '.screen-head [data-view="rooms"]').click();
        await flush();
        expect(q(el, 'c-kvell-day-line')).not.toBeNull();
    });
});
