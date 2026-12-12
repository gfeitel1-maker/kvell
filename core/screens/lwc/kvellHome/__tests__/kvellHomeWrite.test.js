// Today's Messages group offers Write a message (D116). Every name here is invented.
import KvellHome from 'c/kvellHome';
import { smallCenter, MONDAY } from 'kvell-test/testCenters';
import { flush, mount, resetPage, listen } from 'kvell-test/testSupport';

afterEach(resetPage);

describe('MSG-48 MSG-50 Today: Write a message opens To send with it; a message about no day has no "For"', () => {
    test('the Messages group\'s link while it is shown; with no messages waiting there is no group (SHOW-157), To send keeping its own', async () => {
        const data = { ...smallCenter(), center: { ...smallCenter().center, name: 'Sample Center' }, messages: [] };
        const el = mount('c-kvell-home', KvellHome, { data, today: MONDAY });
        const nav = listen(el, 'navigate');
        await flush();
        expect(el.shadowRoot.querySelector('[data-group="messages"]')).toBeNull();
        el.data = { ...data, messages: [{ id: 'w1', teacherId: 't-ana', date: null, status: 'draft', kind: 'written', body: 'Please update your contact sheet.' }] };
        await flush();
        const row = el.shadowRoot.querySelector('[data-group="messages"] .kv-row');
        expect(row.textContent).toBe('Ana ExamplePlease update your contact sheet.');
        const link = el.shadowRoot.querySelector('[data-group="messages"] [data-action="write-message"]');
        expect(link.textContent).toBe('Write a message');
        link.click();
        expect(nav.mock.calls[0][0].detail).toEqual({ screen: 'tosend', write: true });
    });
});
