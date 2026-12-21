import { resetPage, saves, flush } from 'kvell-test/testSupport';
import { render, $, rows, text, click, choose, panel, center, answer } from './leaveKit';
import { notApprovedChange, tabOf } from '../leaveRequests';
import { relatedRequest } from 'c/kvellRelated';
import { isNew } from 'c/kvellAcceptPlan';
import { describeChange } from 'c/kvellChangeWords';

// D199: Not approved on Time off, apart from Set aside. Every name and message here is invented.

afterEach(() => resetPage());

describe('LEAVE-81 Not approved, apart from Set aside', () => {
    test('LEAVE-81 a new or set-aside request offers Not approved; it saves the status alone, and the request is done', async () => {
        const el = render();
        const sent = saves(el);
        await choose(el, 'rq-1');
        expect(text($(el, '[data-panel="request"] [data-action="not-approved"]'))).toBe('Not approved');
        await click(el, '[data-panel="request"] [data-action="not-approved"]');
        expect(sent()).toEqual([expect.objectContaining({ type: 'saveRecord', kind: 'request', record: { id: 'rq-1', status: 'notApproved' } })]);
        // Said once, by the frame's saved line ("Not approved: Ana Example's request. Saved.", SHOW-134); only a refusal is said here.
        expect(notApprovedChange('rq-1').about).toEqual({ refusal: 'Not marked not approved' });
        // Set aside stays for duplicates and what isn't time off; a set-aside request can still be not approved.
        await click(el, '[role="tab"][data-tab="setAside"]');
        await choose(el, 'rq-3');
        expect($(el, '[data-panel="request"] [data-action="not-approved"]')).not.toBeNull();
        expect($(el, '[data-panel="request"] [data-action="set-aside"]')).not.toBeNull();
    });

    test('LEAVE-81 LEAVE-20 SHOW-134 Not approved answered: nothing said on the screen, and focus goes from the button gone to the request\'s heading', async () => {
        const data = center();
        const el = render(data);
        const sent = saves(el);
        await choose(el, 'rq-1');
        const button = $(el, '[data-panel="request"] [data-action="not-approved"]');
        button.focus();
        await click(el, '[data-panel="request"] [data-action="not-approved"]');
        el.data = { ...data, requests: data.requests.map((r) => (r.id === 'rq-1' ? { ...r, status: 'notApproved' } : r)) };
        await flush();
        await answer(el, sent()[0]);
        expect([$(el, '.note'), $(el, '[data-panel="request"] [data-action="not-approved"]'), el.shadowRoot.activeElement === panel(el, 'request')?.querySelector('h2')]).toEqual([null, null, true]);
        // A refusal is still said here, in Salesforce's words.
        await click(el, '[role="tab"][data-tab="new"]');
        await choose(el, 'rq-2');
        await click(el, '[data-panel="request"] [data-action="not-approved"]');
        await answer(el, sent()[1], false, 'Record locked.');
        expect(text($(el, '.note span'))).toBe('Not marked not approved: Record locked.');
    });

    test('LEAVE-81 LEAVE-77 one not approved is listed under Done, says so, and offers nothing more', async () => {
        const data = center();
        data.requests = data.requests.map((r) => (r.id === 'rq-1' ? { ...r, status: 'notApproved' } : r));
        expect(tabOf(data.requests[0])).toBe('done');
        expect(isNew(data.requests[0])).toBe(false);
        const el = render(data);
        await click(el, '[role="tab"][data-tab="done"]');
        expect(rows(el).map((r) => r.dataset.id)).toContain('rq-1');
        await choose(el, 'rq-1');
        expect(text($(el, '[data-note="notApproved"]'))).toBe('Not approved. No absence was recorded.');
        expect($(el, '[data-panel="request"] [data-action="not-approved"]')).toBeNull();
        expect($(el, '[data-panel="request"] [data-action="accept"]')).toBeNull();
        expect(panel(el, 'request')).not.toBeNull();
    });

    test('LEAVE-81 HIST-1 a request asked again after one not approved is new, not a change to it; History says it', async () => {
        const data = center();
        const earlier = { id: 'rq-8', teacherId: 't-ana', status: 'notApproved', text: 'Away Dec 9', startDate: '2026-12-09', added: '2026-12-01T10:00:00.000Z' };
        const again = { id: 'rq-9', teacherId: 't-ana', status: 'new', text: 'Away Dec 9 please', startDate: '2026-12-09', added: '2026-12-02T10:00:00.000Z' };
        expect(relatedRequest(again, [earlier, again])).toBeNull();
        expect(relatedRequest(again, [{ ...earlier, status: 'setAside' }, again])?.kind).toBe('change');
        const words = describeChange({ type: 'saveRecord', kind: 'request', record: { id: 'rq-1', status: 'notApproved' } }, data);
        expect(words.label).toBe("Not approved: Ana Example's request");
        await flush();
    });
});
