import KvellHome from 'c/kvellHome';
import { smallCenter } from 'kvell-test/testCenters';
import { flush, resetPage, mount } from 'kvell-test/testSupport';

// D248: This week printed by the browser reads as it shows; its plan, drawn for Print, prints alone.

afterEach(() => {
    window.dispatchEvent(new Event('afterprint'));
    resetPage();
});

test('Ordinary browser print excludes the expanded plan controls and copy area', async () => {
    const el = mount('c-kvell-home', KvellHome, { data: smallCenter(), today: '2026-12-07' });
    await flush();
    const plan = el.shadowRoot.querySelector('[data-panel="plan"]');
    plan.querySelector('[aria-expanded]').click();
    await flush();
    expect(plan.querySelector('fieldset')).not.toBeNull();
    expect(plan.classList.contains('kv-screen-only')).toBe(true);
});

describe('PRINT-9 This week on paper', () => {
    test('PRINT-9 only while the plan is drawn for Print is the rest of This week left off paper, and the frame is told both ways', async () => {
        window.print = jest.fn();
        const el = mount('c-kvell-home', KvellHome, { data: smallCenter(), today: '2026-12-07' });
        const said = [];
        el.addEventListener('printplan', (e) => said.push(e.detail.on));
        await flush();
        const home = () => el.shadowRoot.querySelector('.home');
        expect(home().classList.contains('home_printing')).toBe(false);
        el.shadowRoot.querySelector('[data-panel="plan"] [data-action="print"]').click();
        await flush();
        expect([home().classList.contains('home_printing'), said]).toEqual([true, [true]]);
        window.dispatchEvent(new Event('afterprint'));
        await flush();
        expect([home().classList.contains('home_printing'), said]).toEqual([false, [true, false]]);
        const css = require('fs').readFileSync(require('path').join(__dirname, '..', 'kvellHome.css'), 'utf8');
        const print = css.slice(css.indexOf('@media print'));
        // The plan's choices only work on a screen; the rest (counts, days, rooms short) prints as it reads.
        expect(print).toMatch(/\.start-foot,\s*\.kv-scrim \{\s*display: none;/);
        expect(print).toMatch(/\.home_printing > :not\(\.print-plan\) \{\s*display: none;/);
        expect(print).not.toMatch(/\n\s*\.home > :not/);
    });
});
