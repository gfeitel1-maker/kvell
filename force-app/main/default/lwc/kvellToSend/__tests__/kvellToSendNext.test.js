import { createElement } from 'lwc';
import KvellToSend from 'c/kvellToSend';
import { forgetKept } from 'c/kvellDraft';
import { forgetOrphans } from 'c/kvellAutosave';
import { smallCenter, MONDAY, TUESDAY } from '../../../../../../preview/testCenters';

// Every name is invented. Ana and Dov have addresses; Cara prefers Copy.
const msg = (id, teacherId, extra = {}) => ({
    id, teacherId, date: MONDAY, status: 'draft', kind: 'new', channel: 'email', subject: 'A change', body: `Hi ${teacherId}`, kvellText: `Hi ${teacherId}`,
    before: '[]', edited: false, changedSinceEdit: false, sentAt: null, sentBy: null, result: '', ...extra
});
function centerWith(messages, extra = {}) {
    const data = smallCenter();
    return {
        ...data,
        center: { ...data.center, name: 'Sample Center', channels: ['email', 'copy'], defaultChannel: 'email', timeZone: 'America/New_York' },
        teachers: data.teachers.map((t) => ({ ...t, email: `${t.id}@example.invalid` })),
        messages,
        ...extra
    };
}
function render(data) {
    const el = createElement('c-kvell-to-send', { is: KvellToSend });
    el.data = data;
    el.today = MONDAY;
    document.body.appendChild(el);
    return el;
}
const $ = (el, sel) => el.shadowRoot.querySelector(sel);
const text = (node) => node?.textContent.replace(/\s+/g, ' ').trim();
const flush = () => new Promise((r) => setTimeout(r, 0));
const saves = (el) => {
    const handler = jest.fn();
    el.addEventListener('save', handler);
    return () => handler.mock.calls.map((c) => c[0].detail.change);
};
const click = async (el, sel) => {
    $(el, sel).click();
    await flush();
};

afterEach(() => {
    forgetKept();
    forgetOrphans();
    while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
});

describe('MSG-30 Send and open next, so a run of messages goes in one pass', () => {
    test('MSG-30 Send and open next sends this one, then opens the next draft in list order; the last one has no such button', async () => {
        const messages = [msg('m1', 't-ana'), msg('m2', 't-dov'), msg('m3', 't-cara', { channel: 'copy', date: TUESDAY })];
        const el = render(centerWith(messages));
        const sent = saves(el);
        await click(el, '.kv-row[data-id="m1"]');
        expect(text($(el, '[data-action="send-next"]'))).toBe('Send and open next');
        await click(el, '[data-action="send-next"]');
        expect(sent()).toEqual([{ type: 'sendMessages', ids: ['m1'], token: expect.any(String) }]);
        // Sent: the records hold it as sent, and the answer opens Dov's.
        el.data = centerWith([{ ...messages[0], status: 'sent' }, messages[1], messages[2]]);
        el.saved = { token: sent()[0].token, ok: true };
        await flush();
        expect(text($(el, '[data-panel-title]'))).toBe('Dov Test');
        expect(el.shadowRoot.activeElement).toBe($(el, '[data-panel-title]'));
        expect(text($(el, '.status'))).toBe("1 sent. Now Dov Test's message.");
        // Dov's is followed by Cara's (Tuesday), a copy: Mark as sent and open next.
        await click(el, '.kv-row[data-id="m3"]');
        expect($(el, '[data-action="send-next"]')).toBeNull(); // the last in the list
        await click(el, '.kv-row[data-id="m2"]');
        el.data = centerWith([{ ...messages[0], status: 'sent' }, { ...messages[1], channel: 'copy' }, messages[2]]);
        await flush();
        expect(text($(el, '[data-action="send-next"]'))).toBe('Mark as sent and open next');
        await click(el, '[data-action="send-next"]');
        expect(sent()[1]).toEqual({ type: 'sendMessages', ids: ['m2'], token: expect.any(String) });
        el.data = centerWith([{ ...messages[0], status: 'sent' }, { ...messages[1], channel: 'copy', status: 'sent' }, messages[2]]);
        el.saved = { token: sent()[1].token, ok: true };
        await flush();
        expect(text($(el, '[data-panel-title]'))).toBe('Cara Float');
    });

    test('MSG-30 when the message didn\'t go, or the next one is gone meanwhile, nothing else opens; a text that can\'t be saved holds it', async () => {
        const messages = [msg('m1', 't-ana'), msg('m2', 't-dov')];
        const el = render(centerWith(messages));
        const sent = saves(el);
        await click(el, '.kv-row[data-id="m1"]');
        const area = $(el, 'textarea[data-field="body"]');
        area.value = ' ';
        area.dispatchEvent(new CustomEvent('input'));
        await flush();
        await click(el, '[data-action="send-next"]');
        expect(sent()).toEqual([]);
        await click(el, '[data-action="cancel-text"]');
        await click(el, '[data-action="send-next"]');
        el.data = centerWith([{ ...messages[0], status: 'failed', result: 'Bounced.' }, messages[1]]);
        el.saved = { token: sent()[0].token, ok: true };
        await flush();
        expect(text($(el, '[data-panel-title]'))).toBe('Ana Example');
        // Retried and sent, but Dov's was sent elsewhere meanwhile: the panel closes.
        el.data = centerWith([{ ...messages[0], status: 'draft' }, messages[1]]);
        await flush();
        await click(el, '[data-action="send-next"]');
        el.data = centerWith([{ ...messages[0], status: 'sent' }, { ...messages[1], status: 'sent' }]);
        el.saved = { token: sent()[1].token, ok: true };
        await flush();
        expect($(el, '[data-panel-title]')).toBeNull();
        // A copy with an empty text can't be marked sent until the text is fixed (SHOW-134).
        const copy = render(centerWith([msg('c1', 't-cara', { channel: 'copy' }), msg('c2', 't-dov')]));
        const copySent = saves(copy);
        await click(copy, '.kv-row[data-id="c1"]');
        const box = $(copy, 'textarea[data-field="body"]');
        box.value = '';
        box.dispatchEvent(new CustomEvent('input'));
        await flush();
        await click(copy, '[data-action="send-next"]');
        expect(copySent()).toEqual([]);
        expect(text($(copy, '.status'))).toBe('Fix the text first, or cancel your changes, so the record matches what you sent.');
    });
});

describe('MSG-31 the changed-since tag names who edited when two admins work', () => {
    const edited = (extra) => msg('m4', 't-dov', { kind: 'update', edited: true, changedSinceEdit: true, body: 'My words', kvellText: 'Kvell words', ...extra });

    test('MSG-31 "since you edited it" for the signed-in admin (or with one admin only), "since Dana edited it" for another, "since it was edited" when unknown', async () => {
        const mine = render(centerWith([edited({ editedBy: 'u-me', editedByName: 'Robin' })], { me: 'u-me' }));
        expect(text($(mine, '.kv-row[data-id="m4"] .kv-tag'))).toBe('Changed since you edited it');
        await click(mine, '.kv-row[data-id="m4"]');
        expect(text($(mine, '[data-note="changed-since-edit"] .kv-tag_problem'))).toBe('Changed since you edited it');
        const theirs = render(centerWith([edited({ editedBy: 'u-dana', editedByName: 'Dana' })], { me: 'u-me' }));
        expect(text($(theirs, '.kv-row[data-id="m4"] .kv-tag'))).toBe('Changed since Dana edited it');
        const nameless = render(centerWith([edited({ editedBy: 'u-x' })], { me: 'u-me' }));
        expect(text($(nameless, '.kv-row[data-id="m4"] .kv-tag'))).toBe('Changed since another admin edited it');
        const unknown = render(centerWith([edited({})], { me: 'u-me' }));
        expect(text($(unknown, '.kv-row[data-id="m4"] .kv-tag'))).toBe('Changed since it was edited');
        // With no one signed in (the preview, one admin only), an edit is always the admin's own.
        const alone = render(centerWith([edited({ editedBy: 'u-x', editedByName: 'Dana' })]));
        expect(text($(alone, '.kv-row[data-id="m4"] .kv-tag'))).toBe('Changed since you edited it');
    });

    test('MSG-31 saving one\'s own text records who edited it; using Kvell\'s text clears it', async () => {
        const el = render(centerWith([msg('m1', 't-ana'), edited({ editedBy: 'u-dana', editedByName: 'Dana' })], { me: 'u-me' }));
        const sent = saves(el);
        await click(el, '.kv-row[data-id="m1"]');
        const area = $(el, 'textarea[data-field="body"]');
        area.value = 'My own words';
        area.dispatchEvent(new CustomEvent('input'));
        area.dispatchEvent(new CustomEvent('change'));
        await flush();
        expect(sent()[0].record).toEqual({ id: 'm1', body: 'My own words', edited: true, changedSinceEdit: false, editedBy: 'u-me' });
        el.saved = { token: sent()[0].token, ok: true };
        await flush();
        await click(el, '.kv-row[data-id="m4"]');
        await click(el, '[data-action="use-kvell"]');
        expect(sent()[1].record).toEqual({ id: 'm4', body: 'Kvell words', edited: false, changedSinceEdit: false, editedBy: null });
    });
});
