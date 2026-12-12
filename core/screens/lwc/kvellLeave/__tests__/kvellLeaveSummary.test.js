import { render, $, text, panel, click, REASON } from './leaveKit';

describe('SHOW-152 D151 Time off: Add request and Record absence head the right column, then time off at a glance', () => {
    test('each count opens its list: new and set aside on Requests, the next 7 days on Absence records; never a reason', async () => {
        const el = render();
        const summary = panel(el, 'summary');
        expect([...summary.querySelectorAll('button[data-summary]')].map((b) => b.dataset.summary)).toEqual(['new', 'set-aside', 'soon']);
        expect(text(summary)).not.toContain(REASON);
        await click(el, '[data-summary="set-aside"]');
        expect([$(el, '[data-filter="status"][data-key="setAside"]').getAttribute('aria-checked'), $(el, '[role="tab"][data-section="requests"]').getAttribute('aria-selected')]).toEqual(['true', 'true']);
        await click(el, '[data-summary="soon"]');
        expect($(el, '[role="tab"][data-section="absences"]').getAttribute('aria-selected')).toBe('true');
        await click(el, '[data-panel="actions"] [data-action="record"]');
        expect([panel(el, 'summary'), panel(el, 'record') !== null]).toEqual([null, true]);
    });
});
