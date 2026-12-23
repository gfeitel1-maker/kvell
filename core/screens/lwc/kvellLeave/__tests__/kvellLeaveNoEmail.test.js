// MSG-803 (D276): Time off on a part where no email comes in (Kvell on Cloudflare's own words, cloudflare/part.ts):
// no address to forward requests to, even one kept from before.
import { leaveCenter } from 'kvell-test/testCenters';
import { resetPage } from 'kvell-test/testSupport';
import { render, $ } from './leaveKit';

jest.mock('c/kvellPart', () => require('../../../../../cloudflare/part.ts'));

afterEach(() => resetPage());

test('MSG-803 LEAVE-61 where no email comes in, Time off shows no address to forward to, even one kept from before', () => {
    const d = leaveCenter();
    d.center = { ...d.center, kvellEmail: 'kvell@requests.example.invalid' };
    const el = render(d);
    expect($(el, '[data-note="forward-to"]')).toBeNull();
    expect($(el, '[data-note="address"]')).toBeNull();
});
