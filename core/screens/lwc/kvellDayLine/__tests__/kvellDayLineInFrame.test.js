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
    test('SHOW-620 one day line on the Day view, under the bar and its saved line; none on Week or Month', async () => {
        const el = await render();
        q(el, 'c-kvell-nav').dispatchEvent(new CustomEvent('navigate', { detail: { screen: 'day' } }));
        await flush();
        const line = q(el, '.coverage c-kvell-day-line');
        expect(line).not.toBeNull();
        expect([q(el, 'c-kvell-early-breaks'), q(el, 'c-kvell-shift-switch')]).toEqual([null, null]); // only inside the day line
        expect([line.date, line.today]).toEqual([MONDAY, MONDAY]);
        // The bar, with the saved line in it (D194, D200), comes before the day line.
        const bar = q(el, '.coverage-head c-kvell-heading');
        expect(bar.compareDocumentPosition(line) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        expect(bar.shadowRoot.querySelector('[data-note="frame"]')).not.toBeNull();
        for (const view of ['week', 'month']) {
            q(el, `.coverage-head [data-view="${view}"]`).click();
            await flush();
            expect([view, q(el, 'c-kvell-day-line')]).toEqual([view, null]);
        }
        q(el, '.coverage-head [data-view="rooms"]').click();
        await flush();
        expect(q(el, 'c-kvell-day-line')).not.toBeNull();
    });
});
