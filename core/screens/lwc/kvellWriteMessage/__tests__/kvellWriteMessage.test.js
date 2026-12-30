// Write a message (D116). Every name here is invented.
import KvellWriteMessage from 'c/kvellWriteMessage';
import KvellToSend from 'c/kvellToSend';
import { smallCenter, MONDAY } from 'kvell-test/testCenters';
import { testHost } from 'kvell-test/testHost';
import { flush, mount, resetPage, listen } from 'kvell-test/testSupport';

const staff = { id: 'own-1', kind: 'own', name: 'Staff meeting', subject: 'Staff meeting on {Day}', body: 'Hi {First name},\n\nWe meet at {Meeting time}.\n\n{Center}', fields: ['Meeting time'] };
const center = () => {
    const data = smallCenter();
    return {
        ...data,
        center: { ...data.center, name: 'Sample Center', timeZone: 'America/New_York', channels: ['email', 'copy'], defaultChannel: 'email' },
        teachers: data.teachers.map((t) => ({ ...t, email: t.id === 't-ben' ? undefined : `${t.id}@example.invalid` })),
        messages: [],
        messageTemplates: [staff]
    };
};
const $ = (el, sel) => el.shadowRoot.querySelector(sel);
const $$ = (el, sel) => [...el.shadowRoot.querySelectorAll(sel)];
const text = (el, sel) => $(el, sel)?.textContent ?? '';

async function setValue(el, sel, value, event = 'input') {
    const box = $(el, sel);
    box.value = value;
    box.dispatchEvent(new CustomEvent(event));
    await flush();
}

afterEach(resetPage);

describe('MSG-48 Write a message: a ready-made message or a blank one, teachers, the form and a preview', () => {
    test('starting from a ready-made message brings its subject and text, and a box for its own field; the preview follows', async () => {
        const el = mount('c-kvell-write-message', KvellWriteMessage, { today: MONDAY });
        testHost(el, center());
        await flush();
        expect(text(el, '[data-write-title]')).toBe('Write a message');
        expect($$(el, 'select[data-field="templateId"] option').map((o) => o.textContent)).toEqual(['A blank message', 'Staff meeting']);
        await setValue(el, 'select[data-field="templateId"]', 'own-1', 'change');
        expect($(el, '[data-field="subject"]').value).toBe('Staff meeting on {Day}');
        expect($(el, '[data-field="body"]').value).toBe(staff.body);
        expect($$(el, '[data-fill]').map((b) => b.dataset.fill)).toEqual(['Meeting time']);
        expect($(el, 'c-kvell-date-field')).not.toBeNull();
        expect($$(el, '[data-token]').map((c) => c.textContent)).toEqual(['First name', 'Day', 'Center', 'Meeting time']);
        // An example until a teacher is chosen; then the first one chosen, filled.
        expect(text(el, '.preview .kv-label')).toBe('Example');
        $$(el, '.who input')[2].click(); // Cara Float, by name
        await setValue(el, '[data-fill="Meeting time"]', '3:30 PM');
        expect(text(el, '.preview .kv-label')).toBe('Preview for Cara Float');
        expect(text(el, '[data-preview="subject"]')).toBe('Staff meeting on Mon, Dec 7');
        expect(text(el, '[data-preview="body"]')).toBe('Hi Cara,\n\nWe meet at 3:30 PM.\n\nSample Center');
        await setValue(el, '[data-field="subject"]', 'Hello');
        await setValue(el, '[data-field="body"]', 'Hello {First name} and {Room}');
        expect($$(el, '[data-fill]').map((b) => b.dataset.fill)).toEqual(['Room']);
        expect($(el, 'c-kvell-date-field')).toBeNull();
    });

    test('teachers by name, every teacher, none, or a room\'s teachers (said in words)', async () => {
        const el = mount('c-kvell-write-message', KvellWriteMessage, { today: MONDAY });
        testHost(el, center());
        await flush();
        expect($$(el, '.who label').map((l) => l.textContent)).toEqual(['Ana Example', 'Ben Sample', 'Cara Float', 'Dov Test']);
        $(el, '[data-action="everyone"]').click();
        await flush();
        expect(text(el, '[data-note="chosen"]')).toBe('4 chosen');
        $(el, '[data-action="no-one"]').click();
        await flush();
        expect(text(el, '[data-note="chosen"]')).toBe('None chosen yet');
        await setValue(el, '[data-action="by-room"]', 'r-tod', 'change');
        expect($$(el, '.who input').map((i) => i.checked)).toEqual([true, true, false, false]);
        expect(text(el, '.kv-status')).toBe('Added 2 teachers from Toddlers.');
        expect($(el, '[data-action="by-room"]').value).toBe('');
    });
});

describe('SHOW-8 MSG-48 Write a message says a teacher or a room with no name as "(no name)", as its lists do', () => {
    const nameless = () => {
        const data = center();
        data.teachers = data.teachers.map((t) => (t.id === 't-ana' ? { ...t, name: undefined } : t.id === 't-ben' ? { ...t, name: '  ' } : t));
        data.rooms = [...data.rooms.map((r) => (r.id === 'r-tod' ? { ...r, name: '' } : r)), { id: 'r-empty', name: '   ', displayOrder: 3, active: true, childCount: 4, ageGroupIds: ['pre'] }];
        return data;
    };

    test('the lists, By room\'s words for a room with teachers and for one with none', async () => {
        const el = mount('c-kvell-write-message', KvellWriteMessage, { today: MONDAY });
        testHost(el, nameless());
        await flush();
        expect($$(el, '.who label').map((l) => l.textContent).filter((n) => n === '(no name)')).toHaveLength(2);
        expect($$(el, 'select[data-action="by-room"] option').map((o) => o.textContent).filter((n) => n === '(no name)')).toHaveLength(2);
        await setValue(el, '[data-action="by-room"]', 'r-tod', 'change');
        expect(text(el, '.kv-status')).toBe('Added 2 teachers from (no name).');
        await setValue(el, '[data-action="by-room"]', 'r-empty', 'change');
        expect(text(el, '.kv-status')).toBe('No teachers are usually in (no name).');
    });

    test.each([['t-ana', 'no name at all'], ['t-ben', 'a name of only spaces']])('the preview for %s (%s) is "Preview for (no name)"', async (id) => {
        const el = mount('c-kvell-write-message', KvellWriteMessage, { today: MONDAY });
        testHost(el, nameless());
        await flush();
        $(el, `.who input[data-id="${id}"]`).click();
        await flush();
        expect(text(el, '.preview .kv-label')).toBe('Preview for (no name)');
    });
});

describe('MSG-49 Add makes one draft per teacher, through the door; nothing is sent', () => {
    test('with nothing chosen and no text, nothing is made and each is said', async () => {
        const el = mount('c-kvell-write-message', KvellWriteMessage, { today: MONDAY });
        const host = testHost(el, center());
        await flush();
        await setValue(el, 'select[data-field="templateId"]', 'own-1', 'change');
        $(el, '[data-action="create"]').click();
        await flush();
        expect(host.sent).toEqual([]);
        expect(text(el, '#write-teachers-error, .teachers .kv-error')).toBe('Choose at least one teacher.');
        expect($$(el, '.kv-error').map((e) => e.textContent)).toContain('Fill in Meeting time.');
    });

    test('one draft each, filled for each teacher, by their channel, kind written; said, and the drafts wait in To send', async () => {
        const el = mount('c-kvell-write-message', KvellWriteMessage, { today: MONDAY });
        const host = testHost(el, center());
        const done = listen(el, 'done');
        await flush();
        await setValue(el, 'select[data-field="templateId"]', 'own-1', 'change');
        $$(el, '.who input')[0].click();
        $$(el, '.who input')[1].click();
        await setValue(el, '[data-fill="Meeting time"]', '3:30 PM');
        expect(text(el, '[data-action="create"]')).toBe('Add 2 messages');
        $(el, '[data-action="create"]').click();
        await host.settle();
        const [change] = host.sent;
        expect(change).toMatchObject({ type: 'saveRecords', written: true, name: 'Staff meeting' });
        expect(change.changes.map((c) => c.record)).toEqual([
            expect.objectContaining({ teacherId: 't-ana', date: MONDAY, kind: 'written', channel: 'email', subject: 'Staff meeting on Mon, Dec 7', body: 'Hi Ana,\n\nWe meet at 3:30 PM.\n\nSample Center', status: 'draft' }),
            expect.objectContaining({ teacherId: 't-ben', kind: 'written', channel: 'copy', body: 'Hi Ben,\n\nWe meet at 3:30 PM.\n\nSample Center' })
        ]);
        const made = host.data().messages;
        expect(made.map((m) => [m.teacherId, m.status, m.kind])).toEqual([['t-ana', 'draft', 'written'], ['t-ben', 'draft', 'written']]);
        expect(host.door.history.map((h) => [h.label, h.area, h.action])).toEqual([['Wrote 2 messages: Staff meeting', 'Messages', 'Added']]);
        expect(done.mock.calls[0][0].detail).toEqual({ status: 'Added 2 messages, ready to send.', count: 2 });
        // Writing them is not offered to Undo: messages are never deleted.
        el.dispatchEvent(new CustomEvent('save', { detail: { change: { type: 'undo' } } }));
        await host.settle();
        expect(host.data().messages).toHaveLength(2);
    });
});

describe('MSG-48 MSG-50 in To send: Write a message in the panel; a message about no day in its own group', () => {
    test('Write a message opens in the panel; once made, the drafts are listed, the one about no day last', async () => {
        const el = mount('c-kvell-to-send', KvellToSend, { today: MONDAY });
        const data = center();
        data.messages = [{ id: 'm1', teacherId: 't-dov', date: MONDAY, status: 'draft', kind: 'new', channel: 'email', subject: 'S', body: 'Hi Dov', kvellText: 'Hi Dov' }];
        const host = testHost(el, data);
        await flush();
        el.barAction('write'); // Write a message, in the top bar (D218)
        await flush();
        const writer = $(el, 'c-kvell-write-message');
        expect(writer).not.toBeNull();
        expect($(el, '[data-panel="none"]')).toBeNull();
        $$(writer, '.who input')[0].click();
        await setValue(writer, '[data-field="subject"]', 'Contact sheet');
        await setValue(writer, '[data-field="body"]', 'Please update your contact sheet.');
        $(writer, '[data-action="create"]').click();
        await host.settle();
        expect($(el, 'c-kvell-write-message')).toBeNull();
        expect(text(el, '.status')).toBe('Added 1 message, ready to send.');
        expect($$(el, '[data-group]').map((g) => g.dataset.group)).toEqual([MONDAY, '~']);
        expect(text(el, '[data-group="~"] h2')).toBe('No date · 1');
        const row = el.shadowRoot.querySelector('[data-group="~"] .kv-row');
        expect([...row.querySelectorAll('.kv-row-what b, .kv-row-what span')].map(n => n.textContent)).toEqual(['Ana Example', 't-ana@example.invalid']);
        row.click();
        await flush();
        expect(text(el, '.kv-panel-kind')).toBe('Message you wrote');
    });

    test('asked for by Today (write), it opens at once', async () => {
        const el = mount('c-kvell-to-send', KvellToSend, { today: MONDAY, write: true });
        testHost(el, center());
        await flush();
        const writer = $(el, 'c-kvell-write-message');
        expect(writer).not.toBeNull();
        // The day {Day} reads starts on the center's today, whatever order To send hands things over.
        await setValue(writer, 'select[data-field="templateId"]', 'own-1', 'change');
        expect($(writer, 'c-kvell-date-field').value).toBe(MONDAY);
        writer.dispatchEvent(new CustomEvent('close'));
        await flush();
        expect($(el, 'c-kvell-write-message')).toBeNull();
    });
});

describe('MSG-48 MSG-49 HIST-20 MSG-50 the subject, lengths, a room by day, the history name, an emptied written message', () => {
    const plain = { id: 'own-2', kind: 'own', name: 'Snow day', subject: '', body: 'Hi {First name}, closed on {Day}.', fields: [] };
    const withPlain = () => ({ ...center(), messageTemplates: [staff, plain] });

    test('a ready-made message with no subject starts with its name; a blank message needs one', async () => {
        const el = mount('c-kvell-write-message', KvellWriteMessage, { today: MONDAY });
        const host = testHost(el, withPlain());
        await flush();
        await setValue(el, 'select[data-field="templateId"]', 'own-2', 'change');
        expect($(el, '[data-field="subject"]').value).toBe('Snow day');
        await setValue(el, 'select[data-field="templateId"]', '', 'change');
        $$(el, '.who input')[0].click();
        await setValue(el, '[data-field="body"]', 'Hello');
        $(el, '[data-action="create"]').click();
        await flush();
        expect(host.sent).toEqual([]);
        expect($$(el, '.kv-error').map((e) => e.textContent)).toContain('Write a subject.');
    });

    test('a subject too long once filled for a teacher is refused, naming them, and nothing is made', async () => {
        const el = mount('c-kvell-write-message', KvellWriteMessage, { today: MONDAY });
        const host = testHost(el, center());
        await flush();
        $$(el, '.who input')[0].click();
        await setValue(el, '[data-field="subject"]', `${'y'.repeat(60)} {Topic}`);
        await setValue(el, '[data-field="body"]', 'Hi');
        await setValue(el, '[data-fill="Topic"]', 'z'.repeat(200)); // a box takes 200 (SHOW-178); filled, the subject is 261
        $(el, '[data-action="create"]').click();
        await flush();
        expect(host.sent).toEqual([]);
        expect($$(el, '.kv-error').map((e) => e.textContent)).toContain("The subject is too long for Ana Example. Please shorten it.");
    });

    test('by room uses the day {Day} reads: its weekday and the blocks in effect then', async () => {
        const el = mount('c-kvell-write-message', KvellWriteMessage, { today: MONDAY });
        testHost(el, center());
        await flush();
        await setValue(el, '[data-field="subject"]', 'On {Day}');
        const day = $(el, 'c-kvell-date-field');
        day.value = '2026-12-08';
        day.dispatchEvent(new CustomEvent('change'));
        await flush();
        await setValue(el, '[data-action="by-room"]', 'r-tod', 'change');
        expect(text(el, '.kv-status')).toBe('No teachers are usually in Toddlers on Tue, Dec 8.');
        expect($$(el, '.who input').every((i) => !i.checked)).toBe(true);
    });

    test('the history names a blank message by its subject only when nothing in it is filled in', async () => {
        const el = mount('c-kvell-write-message', KvellWriteMessage, { today: MONDAY });
        const host = testHost(el, center());
        await flush();
        $$(el, '.who input')[0].click();
        await setValue(el, '[data-field="subject"]', 'Your day {Day}');
        await setValue(el, '[data-field="body"]', 'Hi');
        $(el, '[data-action="create"]').click();
        await host.settle();
        expect(host.door.history.map((h) => h.label)).toEqual(['Wrote 1 message']);
    });

    test('an emptied written message says to write something or not send it, never to use Kvell\'s text', async () => {
        const el = mount('c-kvell-to-send', KvellToSend, { today: MONDAY });
        const data = center();
        data.messages = [{ id: 'w1', teacherId: 't-ana', date: null, status: 'draft', kind: 'written', channel: 'email', subject: 'S', body: 'Hi Ana', kvellText: 'Hi Ana' }];
        testHost(el, data);
        await flush();
        $(el, '.kv-row[data-id="w1"]').click();
        await flush();
        const box = $(el, 'textarea[data-field="body"]');
        box.value = '  ';
        box.dispatchEvent(new CustomEvent('input'));
        box.dispatchEvent(new CustomEvent('change'));
        await flush();
        expect($$(el, '.kv-error').map((e) => e.textContent)).toContain("A message can't be empty.");
    });
});
