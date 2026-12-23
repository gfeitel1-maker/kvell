// MSG-800, MSG-801 (D276, D277): To send on a part that can't send email (Kvell on Cloudflare's own words,
// cloudflare/part.ts): Email offered greyed in the shared words, no "Email N", and a message kept by Email
// shown as Copy, said so, and saved as Copy only when the admin marks it sent.
import { createElement } from 'lwc';
import KvellToSend from 'c/kvellToSend';
import { smallCenter, MONDAY } from 'kvell-test/testCenters';
import { flushTask as flush, saves, resetPage, watchBar, barButton } from 'kvell-test/testSupport';

jest.mock('c/kvellPart', () => require('../../../../../cloudflare/part.ts'));

// Every name is invented.
const msg = (id, teacherId, extra = {}) => ({
    id, teacherId, date: MONDAY, status: 'draft', kind: 'new', channel: 'email', subject: 'A change', body: `Hi ${teacherId}`, kvellText: `Hi ${teacherId}`,
    before: '[]', edited: false, changedSinceEdit: false, sentAt: null, sentBy: null, result: '', ...extra
});
function centerWith(messages) {
    const data = smallCenter();
    return {
        ...data,
        // Set up before, on a part that sends email: kept as it is.
        center: { ...data.center, name: 'Sample Center', channels: ['email', 'copy'], defaultChannel: 'email', timeZone: 'America/New_York' },
        teachers: data.teachers.map((t) => ({ ...t, email: `${t.id}@example.invalid` })),
        messages
    };
}
function render(data) {
    const el = watchBar(createElement('c-kvell-to-send', { is: KvellToSend }));
    el.data = data;
    el.today = MONDAY;
    document.body.appendChild(el);
    return el;
}
const $ = (el, s) => el.shadowRoot.querySelector(s);
const $$ = (el, s) => [...el.shadowRoot.querySelectorAll(s)];
const text = (node) => node?.textContent.replace(/\s+/g, ' ').trim();

afterEach(() => resetPage());

test('MSG-800 MSG-801 a message kept by Email is listed and opened as Copy, said so; Email is offered greyed, not available now; no Email N', async () => {
    const el = render(centerWith([msg('m1', 't-ana'), msg('m2', 't-ben', { channel: 'copy' })]));
    await flush();
    expect($$(el, '[data-list="drafts"] .kv-row').map((r) => [r.dataset.id, text(r.querySelector('.kv-row-what span'))])).toEqual([
        ['m1', 'Copy it and send it yourself'], ['m2', 'Copy it and send it yourself']
    ]);
    expect(barButton(el, 'send-all')).toBeFalsy();
    $(el, '.kv-row[data-id="m1"]').click();
    await flush();
    expect($$(el, 'input[name="channel"]').map((i) => [i.value, i.checked, i.disabled, text(i.closest('label'))])).toEqual([
        ['email', false, true, 'Email (not available now)'], ['copy', true, false, 'Copy it and send it yourself']
    ]);
    expect(text($(el, '[id^="channel-hint"]'))).toBe("It was set to go by Email, which isn't available now, so it goes by Copy.");
    expect($(el, '[data-action="add-email"]')).toBeNull();
    expect($(el, '[data-action="mark-sent"]')).not.toBeNull();
    expect($(el, '[data-action="send"]')).toBeNull();
    // One already by Copy says only that Email isn't available now.
    $(el, '.kv-row[data-id="m2"]').click();
    await flush();
    expect(text($(el, '[id^="channel-hint"]'))).toBe("Email isn't available now.");
});

test('MSG-801 marking a message kept by Email as sent saves it as Copy first, then marks it sent; the part never tries email', async () => {
    const el = render(centerWith([msg('m1', 't-ana')]));
    const sent = saves(el);
    await flush();
    $(el, '.kv-row[data-id="m1"]').click();
    await flush();
    $(el, '[data-action="mark-sent"]').click();
    await flush();
    expect(sent()).toEqual([{ type: 'saveRecord', kind: 'message', record: { id: 'm1', channel: 'copy' }, token: expect.any(String) }]);
    expect(text($(el, '.status'))).toBe('Marking it as sent…');
    el.data = centerWith([msg('m1', 't-ana', { channel: 'copy' })]);
    el.saved = { token: sent()[0].token, ok: true };
    await flush();
    expect(sent()[1]).toEqual({ type: 'sendMessages', ids: ['m1'], token: expect.any(String) });
    el.data = centerWith([msg('m1', 't-ana', { channel: 'copy', status: 'sent' })]);
    el.saved = { token: sent()[1].token, ok: true };
    await flush();
    expect(text($(el, '.status'))).toBe('1 sent.');
    expect(sent()).toHaveLength(2);
});
