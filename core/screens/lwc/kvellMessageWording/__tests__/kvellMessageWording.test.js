// The center's message wording in Setup (D116). Every name here is invented.
import KvellMessageWording from 'c/kvellMessageWording';
import { KVELL_WORDING } from 'c/kvellMessages';
import { smallCenter, MONDAY } from 'kvell-test/testCenters';
import { testHost } from 'kvell-test/testHost';
import { flush, mount, resetPage } from 'kvell-test/testSupport';

const center = (templates = []) => {
    const data = smallCenter();
    return { ...data, center: { ...data.center, name: 'Sample Center', timeZone: 'America/New_York', channels: ['email'], defaultChannel: 'email' }, messages: [], messageTemplates: templates };
};
const staff = { id: 'own-1', kind: 'own', name: 'Staff meeting', subject: 'Staff meeting on {Day}', body: 'Hi {First name}, we meet at {Meeting time}.', fields: ['Meeting time'] };

function setUp(templates = []) {
    const el = mount('c-kvell-message-wording', KvellMessageWording, { today: MONDAY });
    const host = testHost(el, center(templates));
    return { el, host };
}
const $ = (el, sel) => el.shadowRoot.querySelector(sel);
const $$ = (el, sel) => [...el.shadowRoot.querySelectorAll(sel)];
const text = (el, sel) => $(el, sel)?.textContent ?? '';
const templates = (host) => host.data().messageTemplates;
const untokened = (change) => Object.fromEntries(Object.entries(change).filter(([k]) => k !== 'token'));

async function type(el, field, value) {
    const box = $(el, `[data-field="${field}"]`);
    box.value = value;
    box.dispatchEvent(new CustomEvent('input'));
    box.dispatchEvent(new CustomEvent('change'));
    await flush();
}

afterEach(resetPage);

describe('MSG-44 how Kvell\'s messages start: each kind, its wording, chips and a preview; changes save themselves', () => {
    test('MSG-502 SHOW-762 each kind is listed with its first line, sample words filled in as the preview fills them; one opens on Kvell\'s wording with its chips and a filled preview', async () => {
        const { el } = setUp();
        await flush();
        const rows = $$(el, '[data-list="kinds"] .kv-row');
        expect(rows.map((r) => r.textContent)).toEqual([
            "A change to a dayThere's a change to your day on Mon, Dec 7.",
            'Another change, after one was sentAnother change to your day on Mon, Dec 7.',
            'A day back to how it wasYour day on Mon, Dec 7 is back to how it was. Nothing has changed after all.',
            "A cover in their roomThere's a change to who's in your room on Mon, Dec 7.",
            // MSG-66: time off approved or not, used once the center turns on telling the teacher.
            'Time off approvedYour time off on Mon, Dec 7 is approved.',
            "Time off not approvedYour time off on Mon, Dec 7 can't be approved. Please talk to the office."
        ]);
        // SHOW-761: nothing chosen, the card takes the width; no side panel.
        expect([$(el, '.wording').className, $(el, '.kv-side')]).toEqual(['wording', null]);
        rows[0].click();
        await flush();
        // SHOW-761: chosen, its wording opens in the shared side panel beside the card, its row marked chosen.
        expect([$(el, '.wording').className, Boolean($(el, '.wording > .kv-side > aside.kv-panel.kv-panel-open > .kv-panel-card.editor'))]).toEqual(['wording kv-split', true]);
        expect(text(el, '[data-editor-title]')).toBe('A change to a day');
        expect(text(el, '.kv-panel-kind')).toBe("Kvell's wording");
        expect($(el, '[data-field="body"]').value).toBe(KVELL_WORDING.change.body);
        expect($$(el, '[data-token]').map((c) => c.textContent)).toEqual(['First name', 'Day', 'What changed', 'Where they are', 'Center']);
        expect(text(el, '[data-preview="subject"]')).toBe('A change to your day on Mon, Dec 7');
        expect(text(el, '[data-preview="body"]')).toMatch(/^Hi Ana,\n\nThere's a change to your day on Mon, Dec 7\.\n\nWhat changed:\n- 9:00 AM to 12:00 PM: now covering Toddlers/);
        expect(text(el, '[data-preview="body"]')).toMatch(/Thank you,\nSample Center$/);
        expect($(el, '[data-action="back-to-kvell"]')).toBeNull();
        // MSG-502: a cover in their room has its own field, filled in the preview.
        $$(el, '[data-list="kinds"] .kv-row')[3].click();
        await flush();
        expect($$(el, '[data-token]').map((c) => c.textContent)).toEqual(['First name', 'Day', 'Covers in their room', 'Center']);
        expect(text(el, '[data-preview="subject"]')).toBe("Who's in your room on Mon, Dec 7");
        expect(text(el, '[data-preview="body"]')).toMatch(/^Hi Ana,\n\nThere's a change to who's in your room on Mon, Dec 7\.\n\nSam Example will be in Toddlers.* from 9:00 to 11:00 AM\./);
        // A day back to how it was has no subject and fewer fields.
        $$(el, '[data-list="kinds"] .kv-row')[2].click();
        await flush();
        expect($(el, '[data-field="subject"]')).toBeNull();
        expect($$(el, '[data-token]').map((c) => c.textContent)).toEqual(['First name', 'Day', 'Center']);
    });

    test('a change saves itself when the box is left: the center\'s wording is made once, tagged Changed, and later edits change it', async () => {
        const { el, host } = setUp();
        await flush();
        $$(el, '[data-list="kinds"] .kv-row')[0].click();
        await flush();
        await type(el, 'body', 'Hello {First name},\n\n{What changed}\n\n{Center}');
        expect(host.sent.map(untokened)).toEqual([{ type: 'saveRecord', kind: 'messageTemplate', record: { kind: 'change', body: 'Hello {First name},\n\n{What changed}\n\n{Center}', name: 'A change', subject: 'A change to your day on {Day}' } }]);
        await host.settle();
        expect(templates(host)).toHaveLength(1);
        expect(text(el, '[data-list="kinds"] .kv-row .kv-tag')).toBe('Changed');
        expect(text(el, '.kv-panel-kind')).toBe("The center's wording");
        expect(text(el, '.kv-status')).toBe('Saved.');
        // SHOW-134: a refused Undo leaves "Saved."; one that goes through makes it stale.
        el.saved = { token: 'undo-1', ok: false, error: 'Someone changed it since.' };
        await flush();
        expect(text(el, '.kv-status')).toBe('Saved.');
        el.saved = { token: 'undo-2', ok: true };
        await flush();
        expect(text(el, '.kv-status')).toBe('');
        await type(el, 'subject', '{Day}: a change');
        await host.settle();
        expect(templates(host)).toEqual([expect.objectContaining({ kind: 'change', subject: '{Day}: a change', body: 'Hello {First name},\n\n{What changed}\n\n{Center}' })]);
        expect(host.door.history.map((h) => h.label)).toEqual(['Changed the wording of messages about a change', 'Changed the wording of messages about a change']);
    });

    test('a chip puts its field where the cursor was, and saves', async () => {
        const { el, host } = setUp();
        await flush();
        $$(el, '[data-list="kinds"] .kv-row')[0].click();
        await flush();
        const subject = $(el, '[data-field="subject"]');
        subject.setSelectionRange(0, 0);
        subject.dispatchEvent(new CustomEvent('focusout'));
        $$(el, '[data-token]')[0].click();
        await flush();
        expect(host.sent[0].record.subject).toBe('{First name}A change to your day on {Day}');
        await host.settle();
        expect(templates(host)[0].subject).toBe('{First name}A change to your day on {Day}');
    });

    test('an empty text, or a field the kind doesn\'t know, is said at its box and not saved', async () => {
        const { el, host } = setUp();
        await flush();
        $$(el, '[data-list="kinds"] .kv-row')[2].click();
        await flush();
        await type(el, 'body', 'Hi {First name}, {Meeting time}');
        expect(host.sent).toEqual([]);
        expect(text(el, '[data-error="body"]')).toBe("{Meeting time} isn't a fill-in field. Use the fill-in fields above the box.");
        expect($(el, '[data-field="body"]').getAttribute('aria-invalid')).toBe('true');
        await type(el, 'body', '   ');
        expect(host.sent).toEqual([]);
        expect(text(el, '[data-error="body"]')).toMatch(/can't be empty/);
        expect(text(el, '.kv-actions .kv-label')).toBe('Not saved yet');
    });
});

describe('MSG-45 Use Kvell\'s wording asks first; Undo brings the center\'s back', () => {
    test('Keep and Escape keep it; yes removes the center\'s wording through the door, and Kvell\'s shows again', async () => {
        const mine = { id: 'w-1', kind: 'update', name: 'Another change', subject: 'Again', body: 'Hi {First name}, again.' };
        const { el, host } = setUp([mine]);
        await flush();
        expect($$(el, '[data-list="kinds"] .kv-row')[1].textContent).toBe('Another change, after one was sentHi Ana, again.Changed');
        $$(el, '[data-list="kinds"] .kv-row')[1].click();
        await flush();
        $(el, '[data-action="back-to-kvell"]').click();
        await flush();
        expect(text(el, '.kv-ask p')).toBe("Replace your wording with Kvell's?");
        $(el, '[data-action="ask-keep"]').click();
        await flush();
        expect($(el, '.kv-ask')).toBeNull();
        $(el, '[data-action="back-to-kvell"]').click();
        await flush();
        $(el, '.kv-ask').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        await flush();
        expect($(el, '.kv-ask')).toBeNull();
        expect(host.sent).toEqual([]);
        $(el, '[data-action="back-to-kvell"]').click();
        await flush();
        $(el, '[data-action="ask-yes"]').click();
        await host.settle();
        expect(host.sent.map(untokened)).toEqual([{ type: 'removeRecord', kind: 'messageTemplate', id: 'w-1' }]);
        expect(templates(host)).toEqual([]);
        expect($(el, '[data-field="body"]').value).toBe(KVELL_WORDING.update.body);
        expect($(el, '[data-action="back-to-kvell"]')).toBeNull();
        expect(host.door.history.map((h) => h.label)).toEqual(["Put back Kvell's wording for messages about another change, after one was sent"]);
        // Undo (as the frame's Undo sends it) brings it back, and the editor follows.
        el.dispatchEvent(new CustomEvent('save', { detail: { change: { type: 'undo' } } }));
        await host.settle();
        expect(templates(host)).toEqual([expect.objectContaining({ kind: 'update', body: 'Hi {First name}, again.' })]);
        expect($(el, '[data-field="body"]').value).toBe('Hi {First name}, again.');
    });
});

describe('MSG-46 MSG-47 ready-made messages: made by a press, then saved as the admin works; removing asks first', () => {
    test('a new one is made only by Add message, once; its edits then save themselves', async () => {
        const { el, host } = setUp();
        await flush();
        expect(text(el, '[data-list="own"] .kv-empty')).toBe('No ready-made messages yet.');
        $(el, '[data-action="add-own"]').click();
        await flush();
        expect(text(el, '[data-editor-title]')).toBe('New ready-made message');
        await type(el, 'name', 'Staff meeting');
        await type(el, 'body', 'Hi {First name}, we meet at {Meeting time}.');
        expect(host.sent).toEqual([]);
        // A field it doesn't define yet is said, and Add makes nothing.
        $(el, '[data-action="add-new"]').click();
        await flush();
        expect(text(el, '[data-error="body"]')).toBe("{Meeting time} isn't a fill-in field. Add it to the fill-in fields below, or change it.");
        expect(host.sent).toEqual([]);
        await type(el, 'fields', 'Meeting time');
        expect($$(el, '[data-token]').map((c) => c.textContent)).toEqual(['First name', 'Day', 'Center', 'Meeting time']);
        expect(host.sent).toEqual([]);
        $(el, '[data-action="add-new"]').click();
        await host.settle();
        expect(host.sent.map(untokened)).toEqual([{ type: 'saveRecord', kind: 'messageTemplate', record: { kind: 'own', body: 'Hi {First name}, we meet at {Meeting time}.', name: 'Staff meeting', subject: '', fields: ['Meeting time'] } }]);
        expect(templates(host)).toEqual([expect.objectContaining({ kind: 'own', name: 'Staff meeting', fields: ['Meeting time'] })]);
        expect(text(el, '[data-list="own"] .kv-row')).toBe('Staff meetingHi Ana, we meet at {Meeting time}. · Fill in: Meeting time');
        expect(text(el, '[data-editor-title]')).toBe('Staff meeting');
        expect($(el, '[data-action="add-new"]')).toBeNull();
        await type(el, 'subject', 'Meeting {Day}');
        await host.settle();
        expect(templates(host)).toHaveLength(1);
        expect(templates(host)[0].subject).toBe('Meeting {Day}');
        expect(host.door.history.map((h) => h.label)).toEqual(['Added a ready-made message, Staff meeting', 'Changed the ready-made message Staff meeting']);
    });

    test('a name another message has is refused in words', async () => {
        const { el, host } = setUp([staff]);
        await flush();
        $(el, '[data-action="add-own"]').click();
        await flush();
        await type(el, 'name', 'staff MEETING');
        await type(el, 'body', 'Hello');
        $(el, '[data-action="add-new"]').click();
        await flush();
        expect(text(el, '[data-error="name"]')).toBe("There's already a message called staff MEETING.");
        expect(host.sent).toEqual([]);
    });

    test('Remove asks first; Keep keeps it; yes removes it through the door, and Undo brings it back', async () => {
        const { el, host } = setUp([staff]);
        await flush();
        $(el, '[data-list="own"] .kv-row').click();
        await flush();
        $(el, '[data-action="remove-own"]').click();
        await flush();
        expect(text(el, '.kv-ask p')).toBe('Remove Staff meeting?');
        $(el, '[data-action="ask-keep"]').click();
        await flush();
        expect(host.sent).toEqual([]);
        $(el, '[data-action="remove-own"]').click();
        await flush();
        $(el, '[data-action="ask-yes"]').click();
        await host.settle();
        expect(templates(host)).toEqual([]);
        expect($(el, '[data-editor-title]')).toBeNull();
        expect(text(el, '.kv-status')).toBe('Removed Staff meeting.');
        expect(host.door.history.map((h) => h.label)).toEqual(['Removed the ready-made message Staff meeting']);
        el.dispatchEvent(new CustomEvent('save', { detail: { change: { type: 'undo' } } }));
        await host.settle();
        expect(templates(host)).toEqual([expect.objectContaining({ name: 'Staff meeting', fields: ['Meeting time'] })]);
    });
});
