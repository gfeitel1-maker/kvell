import { createElement } from 'lwc';
import KvellToSend from 'c/kvellToSend';
import { frameHeard, takeFrameNotes } from 'c/kvellAutosave';
import { smallCenter, MONDAY, TUESDAY } from 'kvell-test/testCenters';
import { flushTask as flush, saves, resetPage, watchBar, barButton } from 'kvell-test/testSupport';

// Every name is invented. Ana has an address and gets email; Ben has none; Cara prefers Copy.
const msg = (id, teacherId, extra = {}) => ({
    id, teacherId, date: MONDAY, status: 'draft', kind: 'new', channel: 'email', subject: 'A change', body: `Hi ${teacherId}`, kvellText: `Hi ${teacherId}`,
    before: '[]', edited: false, changedSinceEdit: false, sentAt: null, sentBy: null, result: '', ...extra
});
function centerWith(messages, centerExtra = {}) {
    const data = smallCenter();
    return {
        ...data,
        center: { ...data.center, name: 'Sample Center', channels: ['email', 'copy'], defaultChannel: 'email', timeZone: 'America/New_York', ...centerExtra },
        teachers: data.teachers.map((t) => ({ ...t, email: t.id === 't-ben' ? undefined : `${t.id}@example.invalid` })),
        messages
    };
}
const standard = () => centerWith([
    msg('m1', 't-ana'),
    msg('m2', 't-ben', { channel: 'email' }),
    msg('m3', 't-cara', { channel: 'copy', date: TUESDAY }),
    msg('m4', 't-dov', { kind: 'update', edited: true, changedSinceEdit: true, body: 'My words', kvellText: 'Kvell words' }),
    msg('m5', 't-ana', { status: 'sent', sentAt: '2026-12-06T21:05:00.000Z', sentBy: 'Robin Admin', date: '2026-12-04' }),
    msg('m6', 't-dov', { status: 'failed', sentAt: '2026-12-06T22:00:00.000Z', result: 'Salesforce didn\'t send it: bounced.' }),
    msg('m7', 't-cara', { status: 'discarded' })
]);

let current; // the element rendered last, for $ and $$ given only a selector
function render(data = standard()) {
    const el = watchBar(createElement('c-kvell-to-send', { is: KvellToSend }));
    current = el;
    el.data = data;
    el.today = MONDAY;
    document.body.appendChild(el);
    return el;
}
// D218: Email N and Write a message are in the frame's top bar, said by the screen (kvellBar).
const BAR = { '[data-action="send-all"]': 'send-all', '[data-action="write"]': 'write' };
const $ = (el, sel) => {
    const [host, s] = typeof el === 'string' ? [current, el] : [el, sel];
    return BAR[s] ? barButton(host, BAR[s]) : host.shadowRoot.querySelector(s);
};
const $$ = (el, sel) => [...(typeof el === 'string' ? current : el).shadowRoot.querySelectorAll(typeof el === 'string' ? el : sel)];
const text = (node) => node?.textContent.replace(/\s+/g, ' ').trim();
const choose = async (el, id) => {
    $(el, `.kv-row[data-id="${id}"]`).click();
    await flush();
};
const click = async (el, sel) => {
    $(el, sel).click();
    await flush();
};

afterEach(() => {
    resetPage(); // the page, and the drafts and saves kept for the tab
    jest.restoreAllMocks();
});
/** Type in the message's text and, unless told not to, leave the box (which finishes it). */
/** The "Not saved yet" line, each control and word on its own. */
const held = () => {
    const line = $('[data-note="held"]');
    return line ? [...line.children].map(text) : null;
};
async function typeText(value, leave = true) {
    const area = $('textarea[data-field="body"]');
    area.value = value;
    area.dispatchEvent(new CustomEvent('input'));
    if (leave) area.dispatchEvent(new CustomEvent('change'));
    await flush();
}

describe('MSG-10 To send lists the drafts by date, and opens one in the panel', () => {
    test('a single undated group uses the tab total and keeps the list date accessible', async () => {
        const el = render(centerWith([msg('one','t-ana',{date:null})]));
        expect(el.barSaid.actions.find(a => a.key === 'send-all')).toMatchObject({label:'Email', name:'Email 1 message'});
        expect(text($('[data-queue="tabs"] [aria-selected="true"]'))).toBe('Waiting · 1');
        expect($('[data-queue="list"] [data-group]').getAttribute('aria-label')).toBe('No date');
        expect(text($('[data-list="drafts"]'))).not.toMatch(/No date|Waiting|· 1/);
        await click(el, '[data-section="history"]');
        expect(text($('[data-list="history"]'))).toContain('The last 30 days');
        expect(text($('[data-list="history"]'))).not.toContain('Sent and failed');
    });

    test('drafts grouped by date, each with its teacher, how it goes and its tag; sent, failed and discarded aren\'t here', async () => {
        const el = render();
        await flush();
        expect($$(el, '[data-group]').map((g) => g.dataset.group)).toEqual([MONDAY, TUESDAY]);
        expect($$(el, '[data-list="drafts"] .kv-row').map((r) => [r.dataset.id, text(r.querySelector('b')), text(r.querySelector('.kv-row-what span'))])).toEqual([
            ['m1', 'Ana Example', 't-ana@example.invalid'],
            ['m2', 'Ben Sample', 'Can\'t go by email'],
            ['m4', 'Dov Test', 't-dov@example.invalid'],
            ['m3', 'Cara Float', 'Copy it and send it yourself']
        ]);
        expect(text($('[data-id="m4"] .kv-tag'))).toBe('Changed since you edited it');
        expect($('[data-id="m4"] .kv-tag').className).toContain('kv-tag_problem');
        // U8: one name, read once as shown, never repeating the page title; the count beside the date.
        expect($$(el, '[role="tab"]').map((t) => [text(t), t.className, t.getAttribute('aria-label')])).toEqual([
            ['Waiting · 4', 'kv-tab', null], ['Sent and failed · 1 failed', 'kv-tab', null]
        ]);
        expect($('[role="tablist"]').className).toBe('kv-tabs');
        expect(text($('[data-list="drafts"]'))).not.toContain('Waiting');
        expect($('[role="tabpanel"]').getAttribute('aria-labelledby')).toBe($('[role="tab"][aria-selected="true"]').id);
        expect($$(el, '.kv-group-head').map((h) => [text(h.querySelector('h2')), h.querySelector('h2').getAttribute('aria-label'), text(h.querySelector('.kv-title-count'))])).toEqual([
            ['Mon, Dec 7 · 3', 'Mon, Dec 7, 3 messages', '· 3'], ['Tue, Dec 8 · 1', 'Tue, Dec 8, 1 message', '· 1']
        ]);
        // MSG-53: no summary in the right column (D155): the tabs and the list's own line say what waits.
        expect($('[data-panel="summary"]')).toBeNull();
        await choose(el, 'm1');
        expect($('[data-panel="none"]')).toBeNull();
    });

    test('choosing one opens it: its channel, its text, and Send; Escape and Close return to its row', async () => {
        const el = render();
        await choose(el, 'm1');
        expect($('.kv-row[data-id="m1"]').getAttribute('aria-pressed')).toBe('true');
        expect(text($('[data-panel-title]'))).toBe('Ana Example');
        expect(text($('.kv-panel-kind'))).toBe('Message for Mon, Dec 7');
        expect($$(el, 'input[name="channel"]').map((i) => [i.value, i.checked, i.disabled])).toEqual([['email', true, false], ['copy', false, false]]);
        expect($('textarea[data-field="body"]').value).toBe('Hi t-ana');
        expect($('[data-action="send"]').disabled).toBe(false);
        expect($('[data-action="send"]').getAttribute('aria-label')).toBe('Send the message to Ana Example');
        // U9: the actions sit in the panel's footer, which sticks to the bottom of the panel's own scroll.
        expect($('[data-panel="footer"] .kv-actions [data-action="send"]')).not.toBeNull();
        const css = require('fs').readFileSync(require('path').join(__dirname, '..', 'kvellToSend.css'), 'utf8');
        // U9: the shared sticky foot (kv-panel-foot), its actions in view however long the texts are.
        expect($('[data-panel="footer"]').className).toBe('kv-panel-foot');
        const shared = require('fs').readFileSync(require('path').join(__dirname, '..', '..', 'kvellStyles', 'kvellStyles.css'), 'utf8');
        expect(shared).toMatch(/\.kv-panel-foot \{\s*position: sticky;\s*bottom: 0;/);
        expect(css).not.toMatch(/\.panel-foot|\n\.panel \{/);
        $('aside').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        await flush();
        expect($('[data-panel="message"]')).toBeNull();
        expect(el.shadowRoot.activeElement).toBe($('.kv-row[data-id="m1"]'));
        await choose(el, 'm1');
        await click(el, '[data-action="close"]');
        expect($('[data-panel="message"]')).toBeNull();
    });

    test('MSG-35 nothing to send says so, once; the panel shuts when its message leaves the list', async () => {
        render(centerWith([]));
        await flush();
        expect(text($('.kv-empty'))).toBe('No messages to send.');
        // Said once: no line over the empty list (U8).
        expect([$('.intro'), $('[data-list="drafts"]').textContent.match(/No messages to send/g)]).toEqual([null, ['No messages to send']]);
        expect($('[data-action="send-all"]')).toBeNull();
        const full = render();
        await choose(full, 'm1');
        full.data = centerWith([]);
        await flush();
        expect($(full, '[data-panel="message"]')).toBeNull();
    });

    test('MSG-15 words are the center\'s; the line under the head says only the counts', async () => {
        const data = { ...standard(), words: { message: 'note', messages: 'notes', teacher: 'educator' } };
        render(data);
        await flush();
        expect(text($('[data-action="send-all"]'))).toBe('Email 1 note');
        expect(text($('.intro'))).toBe('2 to copy yourself. 1 to review first.');
    });
});

describe('MSG-501 a room message waits in To send with the others', () => {
    test('MSG-501 it is listed by its teacher and day, and its panel says it is about a cover in their room', async () => {
        const el = render(centerWith([msg('m1', 't-ana'), msg('n1', 't-dov', { kind: 'room', subject: "Who's in your room on Mon, Dec 7" })]));
        await flush();
        expect($$(el, '.kv-row[data-id]').map((row) => row.dataset.id)).toEqual(['m1', 'n1']);
        // Tagged, so it is told apart from a message about the teacher's own day in the list.
        expect($$(el, '.kv-row[data-id]').map((row) => text(row.querySelector('.kv-tag')) ?? '')).toEqual(['', 'Their room']);
        await choose(el, 'n1');
        expect(text($('.kv-panel-kind'))).toBe('Message for Mon, Dec 7, about a cover in their room');
    });
});

describe('MSG-5 the text can be changed; Kvell\'s newer text sits beside the admin\'s', () => {
    test('SHOW-134 MSG-42 a changed text saves itself when left, marked edited; an empty one is held with its error, kept while away, and Cancel drops it', async () => {
        const el = render();
        const sent = saves(el);
        await choose(el, 'm1');
        // Typing alone sends nothing; leaving the box saves it, once.
        await typeText('Hi Ana, new words ', false);
        expect(sent()).toEqual([]);
        $('textarea[data-field="body"]').dispatchEvent(new CustomEvent('change'));
        await flush();
        const [change] = sent();
        expect(change).toMatchObject({ type: 'saveRecord', kind: 'message', record: { id: 'm1', body: 'Hi Ana, new words', edited: true, changedSinceEdit: false }, token: expect.stringMatching(/^message-\d+$/) });
        expect(text($('.status'))).toBe('Saving…');
        el.saved = { token: 'someone-else', ok: true };
        await flush();
        expect(text($('.status'))).toBe('Saving…');
        el.data = centerWith(standard().messages.map((m) => (m.id === 'm1' ? { ...m, body: 'Hi Ana, new words', edited: true } : m)));
        el.saved = { token: change.token, ok: true };
        await flush();
        expect([text($('.status')), $('[data-note="held"]')]).toEqual(['Saved.', null]);
        // An empty text can't be saved: said beside the box, tied to it, held, and nothing sent.
        await typeText('   ');
        const area = $('textarea[data-field="body"]');
        const error = area.parentElement.querySelector('.kv-error');
        expect([sent().length, area.getAttribute('aria-invalid'), area.getAttribute('aria-describedby') === error.id, text(error), held()])
            .toEqual([1, 'true', true, "A message can't be empty.", ['Cancel', 'Not saved yet']]);
        // Left for another message and back, it is still there.
        await choose(el, 'm2');
        await choose(el, 'm1');
        expect([$('textarea[data-field="body"]').value.trim(), held()]).toEqual(['', ['Cancel', 'Not saved yet']]);
        await click(el, '[data-action="cancel-text"]');
        expect([text($('.status')), $('textarea[data-field="body"]').value.trim(), $('[data-note="held"]'), sent().length]).toEqual(['Changes discarded.', 'Hi Ana, new words', null, 1]);
    });

    test('MSG-42 FILE-4 a text longer than Salesforce keeps is held with its error, never sent, so a moved location takes it whole', async () => {
        const el = render();
        const sent = saves(el);
        await choose(el, 'm1');
        await typeText('x'.repeat(32769));
        const area = $('textarea[data-field="body"]');
        expect([sent(), text(area.parentElement.querySelector('.kv-error')), held()]).toEqual([[], 'Keep the text shorter.', ['Cancel', 'Not saved yet']]);
        // The longest Salesforce keeps saves.
        await typeText('x'.repeat(32768));
        expect(sent()).toMatchObject([{ type: 'saveRecord', kind: 'message', record: { id: 'm1', body: 'x'.repeat(32768) } }]);
    });

    test('SHOW-134 MSG-42 a refused text keeps what was typed, with Try again; Undo takes back a saved one', async () => {
        const el = render();
        const sent = saves(el);
        await choose(el, 'm1');
        await typeText('New words');
        el.saved = { token: sent()[0].token, ok: false, error: 'Locked.' };
        await flush();
        expect([text($('.status')), $('textarea[data-field="body"]').value, held()])
            .toEqual(["The message to Ana Example wasn't saved.", 'New words', ['Try again', 'Cancel', 'Not saved yet']]);
        // SHOW-190: a refused text in the warning's look, and quiet again once it is saved.
        const look = () => [...$('.status').classList].sort();
        expect(look()).toEqual(['kv-status', 'kv-warning', 'status']);
        await click(el, '[data-action="try-again"]');
        expect(sent()[1].record.body).toBe('New words');
        el.data = centerWith(standard().messages.map((m) => (m.id === 'm1' ? { ...m, body: 'New words', edited: true } : m)));
        el.saved = { token: sent()[1].token, ok: true };
        await flush();
        expect([text($('.status')), look()]).toEqual(['Saved.', ['kv-label', 'kv-status', 'status']]);
        // Undo (in the frame) puts the old text back: its reload reaches the box.
        el.data = standard();
        await flush();
        expect([$('textarea[data-field="body"]').value, $('[data-note="held"]'), sent()]).toEqual(['Hi t-ana', null, [sent()[0], sent()[1]]]);
    });

    test('changed since edited shows both texts; Use Kvell\'s text and Keep mine save the choice', async () => {
        const el = render();
        const sent = saves(el);
        await choose(el, 'm4');
        expect(text($('[data-note="changed-since-edit"] .kv-message-text'))).toBe('Kvell words');
        // U9: Kvell's text shows its first lines until asked for in full; Send stays in the panel's footer.
        const kvell = () => [$('[data-field="kvell-text"]').className, $('[data-action="show-kvell"]').getAttribute('aria-expanded'), text($('[data-action="show-kvell"]'))];
        expect(kvell()).toEqual(['kv-box kv-message-text text-block_short', 'false', "Show Kvell's text"]);
        await click(el, '[data-action="show-kvell"]');
        expect(kvell()).toEqual(['kv-box kv-message-text', 'true', 'Show less']);
        expect($('[data-panel="footer"] [data-action="send"]')).not.toBeNull();
        await choose(el, 'm4');
        expect(kvell()[1]).toBe('false');
        expect($('textarea[data-field="body"]').value).toBe('My words');
        expect(text($('.kv-panel-kind'))).toBe('Message for Mon, Dec 7, an update');
        await click(el, '[data-action="use-kvell"]');
        el.saved = { token: sent()[0].token, ok: false, error: 'Salesforce said no' };
        await flush();
        expect(text($('.status'))).toBe('Not saved: Salesforce said no');
        // SHOW-190: a failure in the warning's look, never the status line's small grey words.
        expect([...$('.status').classList].sort()).toEqual(['kv-status', 'kv-warning', 'status']);
        await click(el, '[data-action="keep-mine"]');
        expect(sent().map((c) => c.record)).toEqual([
            { id: 'm4', body: 'Kvell words', edited: false, changedSinceEdit: false, editedBy: null },
            { id: 'm4', changedSinceEdit: false }
        ]);
    });

    test('SHOW-134 MSG-42 Send and Mark as sent send what is saved: a text being typed saves first and the message goes after it; one that can\'t be saved holds them', async () => {
        const el = render();
        const sent = saves(el);
        await choose(el, 'm1');
        await typeText('Other words', false);
        await click(el, '[data-action="send"]');
        expect(sent().map((c) => c.type)).toEqual(['saveRecord']);
        expect(text($('.status'))).toBe('Sending the message to Ana Example…');
        el.saved = { token: sent()[0].token, ok: true };
        await flush();
        expect(sent()[1]).toEqual({ type: 'sendMessages', ids: ['m1'], token: expect.stringMatching(/^message-\d+$/) });
        el.saved = { token: sent()[1].token, ok: true };
        await flush();
        // Refused, the text holds the message back: nothing is sent.
        await choose(el, 'm3');
        await typeText('Copy words', false);
        await click(el, '[data-action="mark-sent"]');
        el.saved = { token: sent()[2].token, ok: false, error: 'No.' };
        await flush();
        expect(text($('.status'))).toBe("The message to Cara Float wasn't saved. Nothing was sent.");
        expect(sent()).toHaveLength(3);
        await typeText('');
        await click(el, '[data-action="mark-sent"]');
        expect(text($('.status'))).toBe('Please fix the text first, or cancel your changes.');
        expect(sent()).toHaveLength(3);
    });
});

describe('MSG-42 SHOW-134 a Send goes only after its own message\'s text is saved; nothing typed is lost', () => {
    const sends = (sent) => sent().filter((c) => c.type === 'sendMessages');

    test('MSG-42 Ana\'s text refused after the admin moved to Ben, then Ben\'s saved: nothing is sent to Ana, and it is said', async () => {
        const el = render();
        const sent = saves(el);
        await choose(el, 'm1');
        await typeText('New words for Ana', false);
        await click(el, '[data-action="send"]');
        const anaSave = sent()[0].token;
        await choose(el, 'm2');
        expect(text($('.status'))).toBe("The message to Ana Example wasn't sent because it was still saving. Please send it again.");
        el.saved = { token: anaSave, ok: false, error: 'No.' };
        await flush();
        await typeText('Words for Ben');
        el.saved = { token: sent().at(-1).token, ok: true };
        await flush();
        expect(sends(sent)).toEqual([]);
    });

    test('MSG-42 the admin moves on while the text saves: the save succeeds, and still nothing is sent', async () => {
        const el = render();
        const sent = saves(el);
        await choose(el, 'm1');
        await typeText('New words for Ana', false);
        await click(el, '[data-action="send"]');
        await click(el, '[data-action="close"]');
        el.saved = { token: sent()[0].token, ok: true };
        await flush();
        expect([sends(sent), text($('.status'))]).toEqual([[], 'Saved.']);
    });

    test('MSG-42 SHOW-134 the screen goes while the text saves: nothing is sent when the answer comes, and the frame says so', async () => {
        const el = render();
        const sent = saves(el);
        await choose(el, 'm1');
        await typeText('New words for Ana', false);
        takeFrameNotes();
        await click(el, '[data-action="send"]');
        document.body.removeChild(el);
        // Said through the frame, never silently dropped.
        expect(takeFrameNotes()).toEqual(["The message to Ana Example wasn't sent because it was still saving. Please send it again."]);
        el.saved = { token: sent()[0].token, ok: true };
        await flush();
        expect(sends(sent)).toEqual([]);
    });

    test('MSG-42 a change made while the text saves goes before the Send; the Send waits for it', async () => {
        const el = render();
        const sent = saves(el);
        await choose(el, 'm1');
        await typeText('First', false);
        await click(el, '[data-action="send"]');
        // Typed again while the Send waits for the text: that change goes first.
        await typeText('Second');
        el.saved = { token: sent()[0].token, ok: true };
        await flush();
        expect(sent()[1].record.body).toBe('Second');
        expect(sends(sent)).toEqual([]);
        el.saved = { token: sent()[1].token, ok: true };
        await flush();
        expect(sends(sent)).toEqual([expect.objectContaining({ ids: ['m1'] })]);
    });

    test('SHOW-134 a refused text is not sent again by leaving it or opening it again; it is kept, and Try again sends it', async () => {
        const el = render();
        const sent = saves(el);
        await choose(el, 'm1');
        await typeText('New words');
        el.saved = { token: sent()[0].token, ok: false, error: 'No.' };
        await flush();
        await choose(el, 'm2');
        expect(sent()).toHaveLength(1);
        await choose(el, 'm1');
        expect([sent().length, $('textarea[data-field="body"]').value, held()]).toEqual([1, 'New words', ['Try again', 'Cancel', 'Not saved yet']]);
        await click(el, '[data-action="try-again"]');
        expect(sent()[1].record.body).toBe('New words');
    });

    test('SHOW-134 a change finished while the text saves is not lost when the admin moves on: it is sent once the first is answered', async () => {
        const el = render();
        const sent = saves(el);
        await choose(el, 'm1');
        await typeText('First');
        await typeText('Second');
        await choose(el, 'm2');
        expect(sent()).toHaveLength(1);
        el.saved = { token: sent()[0].token, ok: true };
        await flush();
        expect(sent()[1].record).toMatchObject({ id: 'm1', body: 'Second' });
        expect(text($('.status'))).toBe('Saving…');
        // Refused after that: kept, refused, and back as typed on m1.
        el.saved = { token: sent()[1].token, ok: false, error: 'No.' };
        await flush();
        expect(text($('.status'))).toBe("The message to Ana Example wasn't saved. Open it again to finish.");
        expect([...$('.status').classList].sort()).toEqual(['kv-status', 'kv-warning', 'status']);
        await choose(el, 'm1');
        expect([$('textarea[data-field="body"]').value, sent().length]).toEqual(['Second', 2]);
    });

    test('SHOW-134 a refusal follows the records: the text someone else saved shows, not the old one written back', async () => {
        const el = render();
        const sent = saves(el);
        await choose(el, 'm2');
        await typeText('Mine');
        // Someone else changed it meanwhile: the records arrive, then the refusal.
        el.data = centerWith(standard().messages.map((m) => (m.id === 'm2' ? { ...m, body: 'Theirs', edited: true } : m)));
        await flush();
        el.saved = { token: sent()[0].token, ok: false, error: 'Changed since.' };
        await flush();
        expect(text($('.status'))).toBe("The message to Ben Sample was changed elsewhere, so it wasn't saved. Please check it.");
        expect([...$('.status').classList].sort()).toEqual(['kv-status', 'kv-warning', 'status']);
        expect($('textarea[data-field="body"]').value).toBe('Mine');
        // Leaving the box again sends nothing; Try again is the admin's informed choice.
        $('textarea[data-field="body"]').dispatchEvent(new CustomEvent('change'));
        await flush();
        expect(sent()).toHaveLength(1);
    });

    test('MSG-42 "Email N" never sends a draft whose changed text isn\'t saved: refused and kept, or being typed', async () => {
        const el = render(centerWith([msg('m1', 't-ana'), msg('m2', 't-cara')]));
        const sent = saves(el);
        await choose(el, 'm1');
        await typeText('New words');
        el.saved = { token: sent()[0].token, ok: false, error: 'No.' };
        await flush();
        await choose(el, 'm2');
        expect(text($('[data-action="send-all"]'))).toBe('Email 1 message');
        // Cara's text being typed isn't counted; left, it saves, and nothing can be emailed meanwhile.
        await typeText('Cara words', false);
        expect($('[data-action="send-all"]').disabled).toBe(true);
        await typeText('Cara words');
        expect($('[data-action="send-all"]').disabled).toBe(true);
        el.data = centerWith([msg('m1', 't-ana'), msg('m2', 't-cara', { body: 'Cara words', edited: true })]);
        el.saved = { token: sent()[1].token, ok: true };
        await flush();
        await click(el, '[data-action="send-all"]');
        await click(el, '[data-action="send-all-yes"]');
        expect(sent()[2]).toEqual(expect.objectContaining({ type: 'sendMessages', ids: ['m2'] }));
    });

    test('SHOW-134 a text that can\'t be saved, and an Undo reaching the box, clear "Saved."', async () => {
        const el = render();
        const sent = saves(el);
        await choose(el, 'm1');
        await typeText('New words');
        el.data = centerWith(standard().messages.map((m) => (m.id === 'm1' ? { ...m, body: 'New words', edited: true } : m)));
        el.saved = { token: sent()[0].token, ok: true };
        await flush();
        expect(text($('.status'))).toBe('Saved.');
        // SHOW-134: a refused Undo leaves "Saved."; one that goes through clears it before the records reload.
        el.saved = { token: 'undo-1', ok: false, error: 'Someone changed it since.' };
        await flush();
        expect(text($('.status'))).toBe('Saved.');
        el.saved = { token: 'undo-2', ok: true, said: 'Undone: changed a message.' };
        await flush();
        expect(text($('.status'))).toBe('');
        el.data = standard();
        await flush();
        expect([text($('.status')), $('textarea[data-field="body"]').value]).toEqual(['', 'Hi t-ana']);
        await typeText('Again');
        el.data = centerWith(standard().messages.map((m) => (m.id === 'm1' ? { ...m, body: 'Again', edited: true } : m)));
        el.saved = { token: sent()[1].token, ok: true };
        await flush();
        await typeText('');
        expect(text($('.status'))).toBe('');
    });
});

describe('MSG-4 R19 the channel can be changed in the panel', () => {
    test('choosing Copy saves it once focus leaves the choices; arrow steps save nothing; the one it has sends nothing', async () => {
        const el = render();
        const sent = saves(el);
        await choose(el, 'm1');
        const [email, copy] = $$(el, 'input[name="channel"]');
        const group = $(el, 'fieldset');
        // Arrow keys step through the choices, each a change: nothing is saved while focus stays in them.
        copy.checked = true;
        copy.dispatchEvent(new CustomEvent('change'));
        email.checked = true;
        email.dispatchEvent(new CustomEvent('change'));
        group.dispatchEvent(new FocusEvent('focusout', { relatedTarget: copy }));
        copy.checked = true;
        copy.dispatchEvent(new CustomEvent('change'));
        await flush();
        expect(sent()).toEqual([]);
        group.dispatchEvent(new FocusEvent('focusout', { relatedTarget: null }));
        await flush();
        expect(sent().map((c) => c.record)).toEqual([{ id: 'm1', channel: 'copy' }]);
        // Back to the one it has, then away: nothing more.
        email.checked = true;
        email.dispatchEvent(new CustomEvent('change'));
        group.dispatchEvent(new FocusEvent('focusout', { relatedTarget: null }));
        await flush();
        expect(sent()).toHaveLength(1);
    });
});

describe('MSG-42 SHOW-134 Send right after typing or picking a channel', () => {
    const sends = (sent) => sent().filter((c) => c.type === 'sendMessages');
    const sendButton = () => $('[data-action="send"]');

    test('MSG-42 the text left, its save waiting: Send stays usable, and a click sends once that save is answered yes', async () => {
        const el = render();
        const sent = saves(el);
        await choose(el, 'm1');
        await typeText('New words for Ana');
        expect(sent()).toHaveLength(1);
        // The click lands after the box was left: Send must not have greyed out under it.
        expect(sendButton().disabled).toBe(false);
        await click(el, '[data-action="send"]');
        expect(sends(sent)).toEqual([]);
        expect(text($('.status'))).toBe('Sending the message to Ana Example…');
        el.saved = { token: sent()[0].token, ok: true };
        await flush();
        expect(sends(sent)).toEqual([expect.objectContaining({ type: 'sendMessages', ids: ['m1'] })]);
    });

    test('MSG-42 the channel picked, its save waiting: Send stays usable, and a click says why nothing was sent', async () => {
        const el = render();
        const sent = saves(el);
        await choose(el, 'm1');
        const copy = $$(el, 'input[name="channel"]')[1];
        copy.checked = true;
        copy.dispatchEvent(new CustomEvent('change'));
        $(el, 'fieldset').dispatchEvent(new FocusEvent('focusout', { relatedTarget: null }));
        await flush();
        expect(sent().map((c) => c.record)).toEqual([{ id: 'm1', channel: 'copy' }]);
        expect(sendButton().disabled).toBe(false);
        await click(el, '[data-action="send"]');
        expect(sends(sent)).toEqual([]);
        expect(text($('.status'))).toBe("Not sent yet. Please check whether it's email or copy, then send again.");
    });

    test('MSG-42 SHOW-134 the screen goes while a text saves: back, the message takes that save back, never sent twice; a Send waiting for it never goes', async () => {
        const el = render();
        const sent = saves(el);
        await choose(el, 'm1');
        await typeText('New words for Ana', false);
        await click(el, '[data-action="send"]');
        expect(sent()).toHaveLength(1);
        document.body.removeChild(el);
        const back = render();
        const sentBack = saves(back);
        await choose(back, 'm1');
        expect([$(back, 'textarea[data-field="body"]').value, sentBack()]).toEqual(['New words for Ana', []]);
        back.saved = { token: sent()[0].token, ok: true };
        await flush();
        expect([sends(sentBack), sends(sent)]).toEqual([[], []]);
        // Heard by the frame instead (To send gone again): still no send.
        await typeText('Newer words', true);
        const token = sentBack().at(-1).token;
        document.body.removeChild(back);
        expect(frameHeard({ token, ok: true })).toEqual(expect.objectContaining({ change: null }));
    });

    test('SHOW-134 a text refused while the screen was gone comes back refused: nothing sent on opening it', async () => {
        const el = render();
        const sent = saves(el);
        await choose(el, 'm1');
        await typeText('New words for Ana');
        document.body.removeChild(el);
        frameHeard({ token: sent()[0].token, ok: false, error: 'No.' });
        const back = render();
        const sentBack = saves(back);
        await choose(back, 'm1');
        expect([$(back, 'textarea[data-field="body"]').value, sentBack()]).toEqual(['New words for Ana', []]);
    });
});

describe('MSG-9 a message that can\'t go by email', () => {
    test('no address: Email can\'t be chosen, Send is unavailable, it says why and links to the teacher', async () => {
        const el = render();
        const went = jest.fn();
        el.addEventListener('navigate', went);
        await choose(el, 'm2');
        expect($$(el, 'input[name="channel"]').map((i) => i.disabled)).toEqual([true, false]);
        expect(text($('[id^="channel-hint"]'))).toBe('Ben Sample has no email address.');
        expect($('[data-note="problem"]')).toBeNull(); // said once
        expect($('[data-action="send"]').disabled).toBe(true);
        await click(el, '[data-action="add-email"]');
        expect(went.mock.calls[0][0].detail).toEqual({ screen: 'teachers', teacherId: 't-ben' });
    });

    test('Email not set up for the center: only Copy, said so', async () => {
        const el = render(centerWith([msg('m1', 't-ana')], { channels: ['copy'] }));
        await choose(el, 'm1');
        expect(text($('[id^="channel-hint"]'))).toBe("Email isn't set up yet.");
        expect($('[data-action="add-email"]')).toBeNull();
    });

    test('Copy: copy the text, then mark it sent; a browser that can\'t copy says so', async () => {
        const el = render();
        const sent = saves(el);
        await choose(el, 'm3');
        Object.defineProperty(navigator, 'clipboard', { value: { writeText: jest.fn().mockResolvedValue() }, configurable: true });
        await click(el, '[data-action="copy"]');
        await flush();
        expect(navigator.clipboard.writeText).toHaveBeenCalledWith('Hi t-cara');
        expect(text($('[data-panel="message"] [role="status"]'))).toBe('Copied.');
        navigator.clipboard.writeText = jest.fn().mockRejectedValue(new Error('no'));
        await click(el, '[data-action="copy"]');
        await flush();
        expect(text($('[data-panel="message"] [role="status"]'))).toBe("Couldn't copy here. Select the text above and copy it.");
        await click(el, '[data-action="mark-sent"]');
        expect(sent()).toEqual([{ type: 'sendMessages', ids: ['m3'], token: expect.any(String) }]);
        expect(text($('.status'))).toBe('Marking it as sent…');
    });
});

describe('MSG-12 MSG-14 sending one, and what came of it', () => {
    test('Send asks the holder to send it; the answer counts what was sent from the records', async () => {
        const el = render();
        const sent = saves(el);
        await choose(el, 'm1');
        await click(el, '[data-action="send"]');
        const [change] = sent();
        expect(change).toEqual({ type: 'sendMessages', ids: ['m1'], token: expect.any(String) });
        expect(text($('.status'))).toBe('Sending the message to Ana Example…');
        const data = standard();
        el.data = { ...data, messages: data.messages.map((m) => (m.id === 'm1' ? { ...m, status: 'sent' } : m)) };
        el.saved = { token: change.token, ok: true };
        await flush();
        expect(text($('.status'))).toBe('1 sent.');
        expect($('[data-panel="message"]')).toBeNull();
    });

    test('a failure is counted and pointed to; a refusal is said; nothing back says nothing went', async () => {
        const el = render();
        const sent = saves(el);
        await choose(el, 'm1');
        await click(el, '[data-action="send"]');
        const data = standard();
        el.data = { ...data, messages: data.messages.map((m) => (m.id === 'm1' ? { ...m, status: 'failed' } : m)) };
        el.saved = { token: sent()[0].token, ok: true };
        await flush();
        expect(text($('.status'))).toBe("1 didn't send; see Sent and failed for why.");
        el.data = standard();
        await flush();
        await choose(el, 'm1');
        await click(el, '[data-action="send"]');
        el.saved = { token: sent()[1].token, ok: false, error: '' };
        await flush();
        expect(text($('.status'))).toBe('Nothing was sent: it was refused.');
        await click(el, '[data-action="send"]');
        el.saved = { token: sent()[2].token, ok: true };
        await flush();
        expect(text($('.status'))).toBe('Nothing was sent.');
    });

    test('MSG-42 SHOW-134 a Send whose outcome can\'t be told is said as such, never as "Nothing was sent", and nothing is sent again by itself', async () => {
        const el = render();
        const sent = saves(el);
        const UNKNOWN = "That may not have been sent. Please check Sent before sending again.";
        await choose(el, 'm1');
        await click(el, '[data-action="send"]');
        el.saved = { token: sent()[0].token, ok: false, error: UNKNOWN };
        await flush();
        expect(text($('.status'))).toBe(UNKNOWN);
        expect(text($('.status'))).not.toMatch(/Nothing was sent|Not sent/);
        el.data = standard();
        await flush();
        await flush();
        expect(sent()).toHaveLength(1);
        // "Email N messages" the same way.
        await click(el, '[data-action="send-all"]');
        await click(el, '[data-action="send-all-yes"]');
        el.saved = { token: sent()[1].token, ok: false, error: UNKNOWN };
        await flush();
        expect(text($('.status'))).toBe(UNKNOWN);
        expect(sent()).toHaveLength(2);
    });
});

describe('MSG-14 Sent and failed shows the last 30 days, with why one failed and Retry', () => {
    test('newest first; a failed one with its reason, a problem tag and Retry; Retry sends it again', async () => {
        const el = render();
        const sent = saves(el);
        await click(el, '[data-section="history"]');
        expect($$(el, '.history-row').map((r) => [text(r.querySelector('b')), text(r.querySelector('.kv-tag')), Boolean(r.querySelector('.retry'))])).toEqual([
            ['Dov Test', 'Failed', true],
            ['Ana Example', 'Sent', false]
        ]);
        expect(text($('.history-row .result'))).toBe('Salesforce didn\'t send it: bounced.');
        expect(text($$(el, '.history-row')[1].querySelector('.kv-row-what span'))).toBe('For Fri, Dec 4 · By email Dec 6, 4:05 PM by Robin Admin');
        expect(text($$(el, '[role="tab"]')[1])).toBe('Sent and failed · 1 failed');
        await click(el, '.retry');
        expect(sent()).toEqual([{ type: 'sendMessages', ids: ['m6'], token: expect.any(String) }]);
    });

    test('a sent one opens read only; a failed one opens to fix, with Retry; Retry that would fail again opens it instead', async () => {
        const data = standard();
        data.messages.push(msg('m8', 't-ben', { status: 'failed', sentAt: '2026-12-05T10:00:00.000Z', result: '' }));
        data.messages.push(msg('m9', 't-cara', { status: 'sent', channel: 'copy', sentAt: 'not a date' }));
        const el = render(data);
        const sent = saves(el);
        await click(el, '[data-section="history"]');
        await choose(el, 'm5');
        expect(text($('[data-field="sent-text"]'))).toBe('Hi t-ana');
        expect(text($('[data-note="sent"]'))).toBe('Sent Dec 6, 4:05 PM by Robin Admin, by email.');
        expect($('.history-row.kv-selected .kv-row').dataset.id).toBe('m5');
        await choose(el, 'm9');
        expect(text($('[data-note="sent"]'))).toBe('Sent, copied.');
        await choose(el, 'm6');
        expect(text($('[data-note="failed"]'))).toBe("It didn't send: Salesforce didn't send it: bounced.");
        expect(text($('[data-action="send"]'))).toBe('Try again');
        const ben = $$(el, '.history-row').find((r) => r.querySelector('[data-id="m8"]'));
        expect(text(ben.querySelector('.result'))).toBe("It didn't send.");
        ben.querySelector('.retry').click();
        await flush();
        expect(sent()).toEqual([]);
        expect(text($('[data-panel-title]'))).toBe('Ben Sample');
        await click(el, '[data-section="drafts"]');
        expect($('[data-panel="message"]')).toBeNull();
    });

    test('MSG-801 Try again on a failed message kept by a way not available here, or by none, opens it as Copy saying why, and never marks it sent', async () => {
        const data = standard();
        data.messages.push(msg('m8', 't-ben', { status: 'failed', channel: 'vonage', sentAt: '2026-12-05T10:00:00.000Z', result: '' }));
        data.messages.push(msg('m9', 't-cara', { status: 'failed', channel: null, sentAt: '2026-12-05T11:00:00.000Z', result: '' }));
        const el = render(data);
        const sent = saves(el);
        await click(el, '[data-section="history"]');
        await click(el, '.history-row .retry[data-id="m8"]');
        expect(sent()).toEqual([]);
        expect(text($('[data-panel-title]'))).toBe('Ben Sample');
        expect(text($('.status'))).toBe("It was set to go by Vonage, which isn't available now, so it goes by Copy.");
        expect($$(el, 'input[name="channel"]').map((i) => [i.value, i.checked])).toEqual([['email', false], ['copy', true]]);
        await click(el, '[data-section="history"]');
        await click(el, '.history-row .retry[data-id="m9"]');
        expect(sent()).toEqual([]);
        expect(text($('.status'))).toBe('It had no way to send set, so it goes by Copy.');
    });

    test('Retry that opens a message instead opens its own text, as choosing it does, with nothing open before', async () => {
        const data = standard();
        data.messages.push(msg('m8', 't-ben', { status: 'failed', sentAt: '2026-12-05T10:00:00.000Z', result: '' }));
        const el = render(data);
        const sent = saves(el);
        await click(el, '[data-section="history"]');
        await click(el, '.history-row .retry[data-id="m8"]');
        expect(sent()).toEqual([]);
        expect(text($('[data-panel-title]'))).toBe('Ben Sample');
        expect($('textarea[data-field="body"]').value).toBe('Hi t-ben');
        await typeText('Hi Ben, new words');
        expect(sent()).toMatchObject([{ type: 'saveRecord', kind: 'message', record: { id: 'm8', body: 'Hi Ben, new words', edited: true } }]);
    });

    test('Retry that opens a message instead leaves the one open as choosing another does: its text saved, never shown or saved as the new one\'s', async () => {
        const data = standard();
        data.messages.push(msg('m8', 't-ben', { status: 'failed', sentAt: '2026-12-05T10:00:00.000Z', result: '' }));
        const el = render(data);
        const sent = saves(el);
        await click(el, '[data-section="history"]');
        await choose(el, 'm6');
        await typeText('Hi Dov, my words', false);
        await click(el, '.history-row .retry[data-id="m8"]');
        expect(sent()).toMatchObject([{ type: 'saveRecord', kind: 'message', record: { id: 'm6', body: 'Hi Dov, my words' } }]);
        expect(text($('[data-panel-title]'))).toBe('Ben Sample');
        expect($('textarea[data-field="body"]').value).toBe('Hi t-ben');
        await typeText('Edited');
        expect(sent().slice(1)).toMatchObject([{ type: 'saveRecord', kind: 'message', record: { id: 'm8', body: 'Edited' } }]);
    });

    test('Retry that opens a message instead still says a Send left waiting on the one open before never went (MSG-42)', async () => {
        const data = standard();
        data.messages.push(msg('m8', 't-ben', { status: 'failed', sentAt: '2026-12-05T10:00:00.000Z', result: '' }));
        const el = render(data);
        const sent = saves(el);
        await click(el, '[data-section="history"]');
        await choose(el, 'm6');
        await typeText('Hi Dov, my words', false);
        await click(el, '[data-action="send"]');
        expect(sent()).toMatchObject([{ type: 'saveRecord', kind: 'message', record: { id: 'm6', body: 'Hi Dov, my words' } }]);
        await click(el, '.history-row .retry[data-id="m8"]');
        expect(text($('.status'))).toBe("The message to Dov Test wasn't sent because it was still saving. Please send it again. Ben Sample has no email address.");
        expect([...$('.status').classList].sort()).toEqual(['kv-status', 'kv-warning', 'status']);
        expect(sent()).toHaveLength(1);
    });

    test('a time zone the browser doesn\'t know still shows when; what was given can be read back', async () => {
        const data = centerWith([msg('m5', 't-ana', { status: 'sent', sentAt: '2026-12-06T21:05:00.000Z' })], { timeZone: 'Nowhere/Else' });
        const el = render(data);
        el.saved = { token: 'x', ok: true };
        expect([el.data, el.saved]).toEqual([data, { token: 'x', ok: true }]);
        await click(el, '[data-section="history"]');
        expect(text($('.history-row .kv-row-what span'))).toMatch(/^For Friday|^For Mon, Dec 7 · By email Dec 6, \d+:05 PM$/);
    });

    test('nothing lately says so', async () => {
        const el = render(centerWith([]));
        await click(el, '[data-section="history"]');
        expect(text($('.kv-empty'))).toBe('No messages sent in the last 30 days.');
    });

    test('arrow keys, Home and End move between the tabs; other keys do nothing', async () => {
        const el = render();
        await flush();
        const tabs = $('.kv-tabs');
        $$(el, '.kv-tab')[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
        await flush();
        expect($('[data-list="history"]')).not.toBeNull();
        expect($('[role="tabpanel"]').getAttribute('aria-labelledby')).toMatch(/^tab-history/);
        $$(el, '.kv-tab')[1].dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }));
        await flush();
        expect($('[data-list="drafts"]')).not.toBeNull();
        $$(el, '.kv-tab')[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }));
        await flush();
        expect($('[data-list="history"]')).not.toBeNull();
        tabs.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' }));
        await flush();
        expect($('[data-list="history"]')).not.toBeNull();
    });
});

describe('MSG-15 "Email 2 messages" sends only what can go by email, and asks first', () => {
    test('it counts what can go, asks, keeps them on Keep or Escape, then sends those', async () => {
        const fresh = standard();
        const el = render({ ...fresh, messages: fresh.messages.map((m) => (m.id === 'm4' ? { ...m, changedSinceEdit: false } : m)) });
        const sent = saves(el);
        await flush();
        expect(text($('[data-action="send-all"]'))).toBe('Email 2 messages');
        expect(text($('[id^="send-all-hint"]'))).toBe('2 to copy yourself.');
        // SHOW-742: the bar's button says the same line after its name.
        expect(el.barSaid.actions.find((x) => x.key === 'send-all').hint).toBe('2 to copy yourself.');
        await click(el, '[data-action="send-all"]');
        expect(text($('.confirm p'))).toBe('Send 2 messages?');
        expect(el.shadowRoot.activeElement).toBe($('[data-action="send-all-yes"]'));
        await click(el, '[data-action="send-all-no"]');
        expect($('.confirm')).toBeNull();
        await click(el, '[data-action="send-all"]');
        $('.confirm').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        await flush();
        expect($('.confirm')).toBeNull();
        // Focus goes back to Email N, in the frame's top bar.
        expect(el.barFocused).toBe('send-all');
        await click(el, '[data-action="send-all"]');
        $('.confirm').dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab' }));
        await click(el, '[data-action="send-all-yes"]');
        expect(sent()).toEqual([{ type: 'sendMessages', ids: ['m1', 'm4'], token: expect.any(String) }]);
        expect(text($('.status'))).toBe('Sending 2 messages…');
        expect($('[data-action="send-all"]').disabled).toBe(true);
        const data = standard();
        el.data = { ...data, messages: data.messages.map((m) => (m.id === 'm1' ? { ...m, status: 'sent' } : m.id === 'm4' ? { ...m, status: 'failed' } : m)) };
        el.saved = { token: sent()[0].token, ok: true };
        await flush();
        expect(text($('.status'))).toBe("1 sent. 1 didn't send; see Sent and failed for why.");
    });

    test('none can go by email: Send all is unavailable and says so; one left reads in the singular', async () => {
        render(centerWith([msg('m2', 't-ben'), msg('m3', 't-cara', { channel: 'copy' })]));
        await flush();
        expect($('[data-action="send-all"]').disabled).toBe(true);
        expect(text($('[data-action="send-all"]'))).toBe('Email messages');
        expect(text($('[id^="send-all-hint"]'))).toBe('None of these can go by email.');
        const one = render(centerWith([msg('m1', 't-ana'), msg('m3', 't-cara', { channel: 'copy' })]));
        await flush();
        expect(text(barButton(one, 'send-all'))).toBe('Email 1 message');
        expect(text(one.shadowRoot.querySelector('[id^="send-all-hint"]'))).toBe('1 to copy yourself.');
        const all = render(centerWith([msg('m1', 't-ana')]));
        await flush();
        // All can go: no line.
        expect(all.shadowRoot.querySelector('[id^="send-all-hint"]')).toBeNull();
    });
});

describe('MSG-32 a message changed since it was edited waits for the admin to choose its text (U2)', () => {
    test('Send and Send and open next are unavailable, described by the hint, and send nothing until a text is chosen', async () => {
        const data = standard();
        const el = render(data);
        const sent = saves(el);
        await choose(el, 'm4');
        // The note is led by the list's own tag.
        expect(text($('[data-note="changed-since-edit"] .kv-tag_problem'))).toBe('Changed since you edited it');
        const hint = $('[data-note="choose-first"]');
        expect(text(hint)).toBe('Please choose which text to send.');
        for (const action of ['send', 'send-next']) {
            const button = $(`[data-action="${action}"]`);
            expect(button.getAttribute('aria-disabled')).toBe('true');
            expect(button.getAttribute('aria-describedby')).toBe(hint.id);
            await click(el, `[data-action="${action}"]`);
        }
        expect(sent()).toEqual([]);
        expect(text($('.status'))).toBe('Please choose which text to send.');
        // Once a text is chosen (the reload brings it back without the mark), Send works again.
        el.data = { ...data, messages: data.messages.map((m) => (m.id === 'm4' ? { ...m, changedSinceEdit: false } : m)) };
        await flush();
        expect($('[data-action="send"]').getAttribute('aria-disabled')).toBeNull();
        expect($('[data-action="send"]').getAttribute('aria-describedby')).toBeNull();
        expect($('[data-note="choose-first"]')).toBeNull();
        await click(el, '[data-action="send"]');
        expect(sent()).toEqual([{ type: 'sendMessages', ids: ['m4'], token: expect.any(String) }]);
    });

    test('Mark as sent waits too; Retry on the line opens it instead; "Email 2 messages" leaves it out and says so', async () => {
        const el = render(centerWith([
            msg('m1', 't-ana'),
            msg('m3', 't-cara', { channel: 'copy', changedSinceEdit: true, edited: true, kvellText: 'Kvell words' }),
            msg('m4', 't-dov', { changedSinceEdit: true, edited: true, kvellText: 'Kvell words' }),
            msg('m6', 't-dov', { status: 'failed', changedSinceEdit: true, edited: true, date: TUESDAY, sentAt: '2026-12-06T22:00:00.000Z' })
        ]));
        const sent = saves(el);
        await flush();
        expect(text($('[data-action="send-all"]'))).toBe('Email 1 message');
        expect(text($('[id^="send-all-hint"]'))).toBe('1 to copy yourself. 1 to review first.');
        await choose(el, 'm3');
        expect($('[data-action="mark-sent"]').getAttribute('aria-disabled')).toBe('true');
        await click(el, '[data-action="mark-sent"]');
        expect(sent()).toEqual([]);
        await click(el, '[data-section="history"]');
        await click(el, '.retry');
        expect(sent()).toEqual([]);
        expect(text($('.kv-panel-title'))).toBe('Dov Test');
        expect(text($('.status'))).toBe('Please choose which text to send.');
        // Every one able to go by email waits for its text: nothing is ready, and it says why, not "none can go".
        const none = render(centerWith([msg('m4', 't-dov', { changedSinceEdit: true }), msg('m3', 't-cara', { channel: 'copy' })]));
        await flush();
        expect(barButton(none, 'send-all').disabled).toBe(true);
        expect(text(none.shadowRoot.querySelector('[id^="send-all-hint"]'))).toBe('1 to copy yourself. 1 to review first.');
    });
});

describe('MSG-14 a failed message asked for by Today opens on Sent and failed, chosen (U3)', () => {
    test('MSG-14 asked before or after the records arrive, it opens on its own tab; one not held, or discarded, opens nothing', async () => {
        const early = createElement('c-kvell-to-send', { is: KvellToSend });
        early.messageId = 'm6';
        expect(early.messageId).toBe('m6');
        early.data = standard();
        document.body.appendChild(early);
        await flush();
        expect([$(early, '[data-section="history"]').getAttribute('aria-selected'), text($(early, '.kv-panel-title')), early.shadowRoot.activeElement === $(early, '[data-panel-title]')]).toEqual(['true', 'Dov Test', true]);
        expect(early.messageId).toBeNull();
        const late = render();
        late.messageId = 'm1';
        await flush();
        expect([$(late, '[data-section="drafts"]').getAttribute('aria-selected'), text($(late, '.kv-panel-title'))]).toEqual(['true', 'Ana Example']);
        const none = render();
        none.messageId = 'm7';
        none.messageId = 'gone';
        await flush();
        expect([$(none, '[data-panel="message"]'), none.messageId]).toEqual([null, 'gone']);
        none.messageId = null;
        expect(none.messageId).toBeNull();
    });
});

describe('MSG-16 Don\'t send asks first and marks the message discarded', () => {
    test('Keep or Escape keeps it; Don\'t send it saves it as discarded and closes the panel', async () => {
        const el = render();
        const sent = saves(el);
        await choose(el, 'm1');
        await click(el, '[data-action="discard"]');
        expect(text($('.confirm p'))).toBe("Don't send this message?");
        await click(el, '[data-action="discard-no"]');
        expect(el.shadowRoot.activeElement).toBe($('[data-action="discard"]'));
        await click(el, '[data-action="discard"]');
        $('.confirm').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        await flush();
        expect($('.confirm')).toBeNull();
        await click(el, '[data-action="discard"]');
        await click(el, '[data-action="discard-yes"]');
        expect(sent()).toEqual([{ type: 'saveRecord', kind: 'message', record: { id: 'm1', status: 'discarded' }, token: expect.any(String) }]);
        el.saved = { token: sent()[0].token, ok: true };
        await flush();
        expect(text($('.status'))).toBe("The message won't be sent.");
        expect($('[data-panel="message"]')).toBeNull();
        await choose(el, 'm1');
        await click(el, '[data-action="discard"]');
        await click(el, '[data-action="close"]');
        expect($('.confirm')).toBeNull();
    });
});

describe('MSG-53 MSG-15 SHOW-742 SHOW-743 D155 D218 To send: the tabs alone in a card, Email N then Write a message in the top bar, and no side panel until something is chosen', () => {
    test('nothing in a side panel repeats what the tabs and the list say; Email N is first and solid, Write a message outlined; a message chosen opens in the panel', async () => {
        const el = render();
        await flush();
        expect([Boolean($('.views-card [role="tablist"]')), $('[data-panel="summary"]'), $('[data-summary]'), $('.kv-side .kv-card')]).toEqual([true, null, null, null]);
        expect(el.barSaid.actions.map((a) => [a.key, Boolean(a.main)])).toEqual([['send-all', true], ['write', false]]);
        // Nothing to send from the list's head: it is the top bar's.
        expect($('[data-list="drafts"] .kv-list-head button')).toBeNull();
        // Email N belongs to the Waiting tab: on Sent and failed it isn't offered, nor its question.
        $('[data-action="send-all"]').click();
        await flush();
        $('[data-section="history"]').click();
        await flush();
        expect([$('[data-action="send-all"]'), $('[data-action="send-all-yes"]'), Boolean($('[data-action="write"]'))]).toEqual([null, null, true]);
        $('[data-section="drafts"]').click();
        await flush();
        expect(Boolean($('[data-action="send-all"]'))).toBe(true);
        await choose(el, 'm1');
        expect([$('[data-panel="summary"]'), Boolean($('[data-panel="message"]'))]).toEqual([null, true]);
    });
});
