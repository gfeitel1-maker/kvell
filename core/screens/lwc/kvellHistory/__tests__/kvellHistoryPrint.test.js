import { createElement } from 'lwc';
import KvellHistory from 'c/kvellHistory';
import { flush, clearPage } from 'kvell-test/testSupport';

// D248: Setup's History on paper.
function render() {
    const el = createElement('c-kvell-history', { is: KvellHistory });
    el.data = { center: { timeZone: 'America/New_York' }, words: {} };
    el.today = '2026-12-07';
    document.body.appendChild(el);
    return el;
}

const q = (el, s) => el.shadowRoot.querySelector(s);

afterEach(() => {
    clearPage();
});

describe('PRINT-1 History\'s area chips on paper', () => {
    test('PRINT-1 the area chosen prints as one plain line, following the choice', async () => {
        const el = render();
        await flush();
        expect(q(el, '[data-print-filter]').textContent).toBe('Show: All');
        const second = [...el.shadowRoot.querySelectorAll('[role="radio"]')][1];
        second.click();
        await flush();
        expect(q(el, '[data-print-filter]').textContent).toBe(`Show: ${second.textContent}`);
    });
});
