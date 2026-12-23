// MSG-800, MSG-801 (D276, D277): Setup's ways to send on a part that can't send email (Kvell on Cloudflare's
// own words, cloudflare/part.ts): Email listed greyed with the ways not available now, in the shared words; a
// usual way kept from before shown as it is, marked, never changed by itself.
import { createElement } from 'lwc';
import KvellSetup from 'c/kvellSetup';
import { smallCenter, MONDAY } from 'kvell-test/testCenters';
import { flush, resetPage } from 'kvell-test/testSupport';

jest.mock('c/kvellPart', () => require('../../../../../cloudflare/part.ts'));

function render(extra) {
    const data = smallCenter();
    data.center = { ...data.center, id: 'ctr', name: 'Maple Street Early Learning', timeZone: 'America/New_York', ...extra };
    const el = createElement('c-kvell-setup', { is: KvellSetup });
    el.data = data;
    el.today = MONDAY;
    document.body.appendChild(el);
    return el;
}
const $ = (el, s) => el.shadowRoot.querySelector(s);
const $$ = (el, s) => [...el.shadowRoot.querySelectorAll(s)];

afterEach(() => resetPage());

test('MSG-800 Email is listed greyed, not available now, with the other ways; only Copy can be chosen and be the usual way', async () => {
    const el = render({ channels: ['copy'], defaultChannel: 'copy' });
    el.openSection('channels');
    await flush();
    expect($$(el, '[data-channel]').map((b) => [b.dataset.channel, b.checked, b.disabled, b.closest('label').textContent.trim()])).toEqual([
        ['email', false, true, 'Email (not available now)'], ['copy', true, false, 'Copy'], ['outlook', false, true, 'Outlook (not available now)'],
        ['vonage', false, true, 'Vonage (not available now)'], ['teams', false, true, 'Microsoft Teams (not available now)']
    ]);
    expect($(el, '[id^="channels-hint"]').textContent)
        .toBe("With Copy, you copy the text and send it yourself. Email, Outlook, Vonage and Microsoft Teams aren't available now.");
    expect($$(el, '[data-field="defaultChannel"] option').map((o) => [o.value, o.textContent, o.selected])).toEqual([['copy', 'Copy', true]]);
});

test('MSG-803 where no email comes in, Kvell\'s email address is shown greyed, not available now, kept as it is; no teachers-email tick', async () => {
    const el = render({ kvellEmail: 'kvell@requests.example.invalid' });
    el.openSection('center');
    await flush();
    const field = $(el, '[data-field="kvellEmail"]');
    expect([field.closest('.kv-field').querySelector('label').textContent, field.disabled, field.value, $(el, '[id^="kvellEmail-hint"]').textContent])
        .toEqual(["Kvell's email address (not available now)", true, 'kvell@requests.example.invalid', "Forwarding time-off emails to Kvell isn't available now."]);
    expect(field.getAttribute('aria-describedby')).toContain('kvellEmail-hint');
    expect($(el, '[data-field="teachersEmail"]')).toBeNull();
});

test('MSG-801 a usual way kept by Email from before is shown as it is, marked not available now, and nothing is saved by itself', async () => {
    const el = render({ channels: ['email', 'copy'], defaultChannel: 'email' });
    const saved = jest.fn();
    el.addEventListener('save', saved);
    el.openSection('channels');
    await flush();
    expect($$(el, '[data-channel]').slice(0, 2).map((b) => [b.dataset.channel, b.checked, b.disabled])).toEqual([['email', false, true], ['copy', true, false]]);
    expect($$(el, '[data-field="defaultChannel"] option').map((o) => [o.value, o.textContent, o.selected])).toEqual([
        ['copy', 'Copy', false], ['email', 'Email (not available now)', true]
    ]);
    expect(saved).not.toHaveBeenCalled();
});
