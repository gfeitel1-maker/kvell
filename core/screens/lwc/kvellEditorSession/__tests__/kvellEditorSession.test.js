// One editing screen's editor session (SHOW-134). Every name here is invented.
import { NO_SESSION, arrive, leave, open, putAway, close, discard, rekey, type, save, hear, follow, cancel, say, slot, inSlot, withAway, withActions, moved, failedAway, hearAway, sayDone, forgetFailed } from 'c/kvellEditorSession';
import { SAVING, SAVED, forgetOrphans, isWaiting, start, typed, keptOf } from 'c/kvellAutosave';
import { NO_SAVES, send as track } from 'c/kvellSaveTracker';
import { kept, keep, forgetKept } from 'c/kvellDraft';

const ROOM = { id: 'r1', name: 'Pre-K', childCount: '12' };
const KEY = 'rooms:room:r1';
const check = (d) => (/^\d+$/.test(d.childCount) ? { errors: {}, record: { ...d, childCount: Number(d.childCount) } } : { errors: { childCount: 'A whole number.' }, record: null });
const opts = { check, change: (record) => ({ type: 'saveRecord', kind: 'room', record }), name: 'Pre-K', prefix: 'rooms', about: { key: KEY } };

/** An open editor on Pre-K with 14 typed and sent: { session, token }. */
function sent() {
    const s = type(open(NO_SESSION, KEY, ROOM).session, 'childCount', '14');
    const out = save(s, opts);
    return { session: out.session, token: out.change.token };
}

afterEach(() => {
    forgetKept();
    forgetOrphans();
});

describe('SHOW-134 an editing screen\'s editor session', () => {
    test('a change saves: "Saving…", then "Saved." once its answer says so', () => {
        const { session, token } = sent();
        expect(session.status).toBe(SAVING);
        const heard = hear(session, { token, ok: true });
        expect([heard.settled.ok, heard.away, heard.session.status]).toEqual([true, false, SAVED]);
    });

    test('an Undo that goes through makes "Saved." stale; a refused one, or another line, stays', () => {
        const { session, token } = sent();
        const saved = hear(session, { token, ok: true }).session;
        expect(hear(saved, { token: 'undo-1', ok: false, error: 'Changed since.' }).session.status).toBe(SAVED);
        expect(hear(saved, { token: 'undo-2', ok: true }).session.status).toBe('');
        expect(hear(say(saved, 'Removed Pre-K.'), { token: 'undo-3', ok: true }).session.status).toBe('Removed Pre-K.');
    });

    test('an edit that can\'t be saved sends nothing and stops saying "Saved."', () => {
        const { session, token } = sent();
        const saved = hear(session, { token, ok: true }).session;
        const out = save(type(saved, 'childCount', 'lots'), opts);
        expect([out.change, out.session.status, out.session.editing.errors]).toEqual([null, '', { childCount: 'A whole number.' }]);
    });

    test('closed while its save waits: the answer is still said, and opening it again takes the save back', () => {
        const { session, token } = sent();
        const away = close(putAway(session).session);
        expect([away.editing, away.key, isWaiting({ saves: away.away })]).toEqual([null, '', true]);
        // Opened again before the answer: the save comes back to the editor, nothing sent twice.
        const again = open(away, KEY, ROOM);
        expect([again.waiting, again.session.status, isWaiting(again.session.editing)]).toEqual([true, SAVING, true]);
        // Or answered while closed: said in the status line.
        const heard = hear(away, { token, ok: true });
        expect([heard.away, heard.session.status]).toEqual([true, SAVED]);
    });

    test('a draft that can\'t be saved is kept when the editor goes, and comes back when it opens again', () => {
        const s = save(type(open(NO_SESSION, KEY, ROOM).session, 'childCount', 'lots'), opts).session;
        const out = putAway(s);
        expect(out.kept).toBe(true);
        expect(kept(KEY).draft.childCount).toBe('lots');
        const back = open(close(out.session), KEY, ROOM);
        expect([back.kept?.draft.childCount, back.session.editing.ed.draft.childCount]).toEqual(['lots', 'lots']);
    });

    test('a kept new draft whose record was made meanwhile opens as that record, never a second Add', () => {
        const NEW = 'rooms:room:new';
        keep(NEW, { draft: { name: 'Garden', childCount: '8' }, baseline: {}, making: { name: 'Garden', known: [] } });
        const made = (k) => ({ key: 'rooms:room:r9', ed: { draft: { ...k.draft, id: 'r9' }, baseline: { id: 'r9', name: 'Garden', childCount: '8' } } });
        const out = open(NO_SESSION, NEW, { name: '', childCount: '' }, made);
        expect([out.adopted?.key, out.session.key, out.session.editing.ed.draft.id, kept(NEW)]).toEqual(['rooms:room:r9', 'rooms:room:r9', 'r9', null]);
    });

    test('leaving the screen keeps what isn\'t saved and hands waiting saves to the frame; coming back takes them back', () => {
        const { session, token } = sent();
        leave(type(session, 'name', 'Pre-K 2'));
        expect(kept(KEY).draft.name).toBe('Pre-K 2');
        // Another screen's saves stay with the frame; this one's come back, by prefix or by test.
        expect(hear(arrive(NO_SESSION, 'other:'), { token, ok: true }).settled).toBeNull();
        const back = arrive(NO_SESSION, (key) => key === KEY);
        expect(hear(back, { token, ok: true }).away).toBe(true);
    });

    test('closed while its save waits, then refused: what was typed is kept refused, to open again', () => {
        const { session, token } = sent();
        const away = close(putAway(session).session);
        const heard = hear(away, { token, ok: false, error: 'Salesforce said no.' });
        expect([heard.away, heard.change, heard.session.status]).toEqual([true, null, "Pre-K wasn't saved. Open it again to finish."]);
        expect(kept(KEY)).toMatchObject({ draft: { childCount: '14' }, refused: true });
        const back = open(heard.session, KEY, ROOM);
        expect(back.session.editing.held).toBe('refused');
    });

    test('put away while its save waits: nothing is said as kept, and the save moves to the screen', () => {
        const { session } = sent();
        const out = putAway(type(session, 'name', 'Pre-K 2'));
        expect([out.kept, isWaiting(out.session.editing), isWaiting({ saves: out.session.away })]).toEqual([false, false, true]);
        expect(kept(KEY).draft.name).toBe('Pre-K 2');
    });

    test('opening another editor without putting this one away still answers its waiting save', () => {
        const { session, token } = sent();
        const other = open(session, 'rooms:room:r2', { id: 'r2', name: 'Toddlers', childCount: '6' }).session;
        expect(hear(other, { token, ok: true })).toMatchObject({ away: true, session: { status: SAVED } });
    });

    test('a record removed with its editor open: nothing its editor waits for is said', () => {
        const { session, token } = sent();
        const gone = discard(say(session, 'Removed Pre-K.'));
        const heard = hear(gone, { token, ok: true });
        expect([gone.editing, heard.settled, heard.session.status]).toEqual([null, null, 'Removed Pre-K.']);
    });

    test('a kept new draft whose record isn\'t found opens as kept; a refused answer reads the record as it now is', () => {
        const NEW = 'rooms:room:new';
        keep(NEW, { draft: { name: 'Garden', childCount: '8' }, baseline: {}, making: { name: 'Garden', known: [] } });
        const out = open(NO_SESSION, NEW, { name: '', childCount: '' }, () => null);
        expect([out.adopted, out.kept?.draft.name, out.session.key]).toEqual([null, 'Garden', NEW]);
        const { session, token } = sent();
        const stored = jest.fn(() => ({ ...ROOM, name: 'Pre-K North' }));
        const heard = hear(session, { token, ok: false, error: 'No.' }, stored);
        expect([stored.mock.calls.length, heard.session.editing.ed.draft.name, heard.session.editing.ed.draft.childCount]).toEqual([1, 'Pre-K North', '14']);
        expect(hear(NO_SESSION, { token: 'rooms-9', ok: true }, stored).settled).toBeNull();
        expect(stored.mock.calls.length).toBe(1);
    });

    test('a field typed here and changed elsewhere is held and said', () => {
        const s = type(open(NO_SESSION, KEY, ROOM).session, 'childCount', '14');
        const out = follow(s, { ...ROOM, childCount: '20' }, 'Pre-K');
        expect([out.editing.held, out.status]).toEqual(['refused', 'Pre-K was changed elsewhere. Please check it before saving.']);
    });

    test('the records bring a change made elsewhere: untyped fields follow, and it is said', () => {
        const s = open(NO_SESSION, KEY, ROOM).session;
        const out = follow(s, { ...ROOM, childCount: '20' }, 'Pre-K');
        expect([out.editing.ed.draft.childCount, out.status]).toEqual(['20', '']);
        expect(follow(s, undefined, 'Pre-K')).toBe(s);
    });

    test('cancel puts back what is saved and lets the kept draft go; rekey moves the editor to the record made', () => {
        keep(KEY, { draft: { ...ROOM, childCount: 'x' }, baseline: ROOM });
        const s = open(NO_SESSION, KEY, ROOM).session;
        const out = cancel(s);
        expect([out.editing.ed.draft.childCount, out.status, kept(KEY)]).toEqual(['12', '', null]);
        keep('rooms:room:new', { draft: ROOM, baseline: {} });
        const moved = rekey({ ...out, key: 'rooms:room:new' }, KEY, out.editing);
        expect([moved.key, kept('rooms:room:new')]).toEqual([KEY, null]);
        keep('rooms:room:new', { draft: ROOM, baseline: {} });
        rekey({ ...out, key: 'rooms:room:new' }, KEY, out.editing, { keepDraft: true });
        expect(kept('rooms:room:new')).not.toBeNull();
    });

    // A second editor open beside the first (Teachers: a teacher and one of their blocks), in a slot.
    const BLOCK = 'rooms:block:b1';
    const BLOCK_ROOM = { id: 'b1', name: 'Block', childCount: '3' };
    const blockOpts = { ...opts, name: 'the block', about: { key: BLOCK } };
    /** The first editor sent (as `sent`), then the block opened beside it with `count` typed and sent. */
    function both(count = '4') {
        const first = sent();
        let token = null;
        const session = inSlot(first.session, 'block', (v) => {
            const out = save(type(open(v, BLOCK, BLOCK_ROOM).session, 'childCount', count), blockOpts);
            token = out.change?.token ?? null;
            return out.session;
        });
        return { session, first: first.token, block: token };
    }

    test('a second editor in a slot: each saves and is answered wherever it is heard; one status line, "Saving…" while either waits', () => {
        const { session, first, block } = both();
        expect([session.key, session.editing.ed.draft.childCount, slot(session, 'block').key, slot(session, 'block').editing.ed.draft.childCount, session.status]).toEqual([KEY, '14', BLOCK, '4', SAVING]);
        // The block's answer, heard on the whole session, settles the block; the first editor still waits.
        const heardBlock = hear(session, { token: block, ok: true });
        expect([heardBlock.settled.ok, heardBlock.slot, isWaiting(heardBlock.session.editing), isWaiting(slot(heardBlock.session, 'block').editing), heardBlock.session.status]).toEqual([true, 'block', true, false, SAVING]);
        // "Saved." only once nothing waits.
        const heardFirst = hear(heardBlock.session, { token: first, ok: true });
        expect([heardFirst.settled.ok, heardFirst.slot, heardFirst.session.status]).toEqual([true, null, SAVED]);
        // A slot never opened is empty.
        expect([slot(NO_SESSION, 'block').key, slot(NO_SESSION, 'block').editing]).toEqual(['', null]);
    });

    test('a failure stays on the status line until its editor saves or is dealt with, whatever else saves', () => {
        const { session, first, block } = both();
        const refused = hear(session, { token: block, ok: false, error: 'Salesforce said no.' }).session;
        const afterFirst = hear(refused, { token: first, ok: true }).session;
        expect(afterFirst.status).toBe(slot(refused, 'block').editing.status);
        expect(afterFirst.status).not.toBe(SAVED);
        // Dealt with: the block put back as saved; then the line is free again.
        const dealt = inSlot(afterFirst, 'block', (v) => cancel(v));
        expect(dealt.status).not.toBe(slot(refused, 'block').editing.status);
    });

    test('a closed editor\'s failure stays on the line until it is opened again', () => {
        const { session, first, block } = both();
        const closed = inSlot(session, 'block', (v) => close(putAway(v).session));
        const refused = hear(closed, { token: block, ok: false, error: 'Salesforce said no.' });
        expect(refused.away).toBe(true);
        const afterFirst = hear(refused.session, { token: first, ok: true }).session;
        expect(afterFirst.status).toBe("the block wasn't saved. Open it again to finish.");
        const opened = inSlot(afterFirst, 'block', (v) => open(v, BLOCK, BLOCK_ROOM));
        expect(opened.session.status).not.toBe(afterFirst.status);
    });

    test('a closed editor\'s failure is dealt with once an editor is open on its record again, however the screen opened it', () => {
        const { session, first, block } = both();
        const closed = inSlot(session, 'block', (v) => close(putAway(v).session));
        const failed = hear(hear(closed, { token: block, ok: false, error: 'No.' }).session, { token: first, ok: true }).session;
        expect(failed.status).toBe("the block wasn't saved. Open it again to finish.");
        // A screen that builds its editors itself puts one in the slot under the same key.
        const reopened = inSlot(failed, 'block', (v) => ({ ...v, key: BLOCK, editing: start(BLOCK_ROOM) }));
        expect(reopened.status).not.toBe(failed.status);
        expect(inSlot(reopened, 'block', (v) => ({ ...v, key: '', editing: null })).status).not.toBe(failed.status);
    });

    test('a failure\'s words go once it is dealt with, even when the screen has said the line again meanwhile', () => {
        const { session, first, block } = both();
        const refused = hear(session, { token: block, ok: false, error: 'No.' }).session;
        const words = slot(refused, 'block').editing.status;
        const saved = hear(refused, { token: first, ok: true }).session;
        expect(saved.status).toBe(words);
        const again = say(saved, saved.status); // a screen carrying the line forward
        const cancelled = inSlot(again, 'block', (v) => cancel(v));
        expect(cancelled.status).not.toBe(words);
        const closed = inSlot(say(saved, saved.status), 'block', (v) => ({ ...v, key: '', editing: null }));
        expect(closed.status).not.toBe(words);
    });

    test('the screen\'s own sends (a Move, a Remove) count as waiting: "Saved." doesn\'t stand while one is unanswered', () => {
        const { session, first, block } = both();
        const moving = track(NO_SAVES, { type: 'saveRecord' }, {}, 'block');
        const withMove = withActions(session, moving.saves);
        const saved = hear(hear(withMove, { token: block, ok: true }).session, { token: first, ok: true }).session;
        expect(saved.status).toBe(SAVING);
        expect(withActions(saved, NO_SAVES).status).toBe(SAVED);
        // The screen's own words about the Move stand.
        expect(say(withActions(saved, moving.saves), 'Moving the block.').status).toBe('Moving the block.');
    });

    test('a closed editor\'s later change, kept and not sent, is not saved for the line: it stays until that record is opened, under its new key once made', () => {
        const { session, first, block } = both();
        const closed = inSlot(session, 'block', (v) => close(putAway(v).session));
        keep(BLOCK, keptOf(typed(start(BLOCK_ROOM), 'childCount', 'x')));
        const heard = hear(closed, { token: block, ok: true });
        const words = heard.session.status;
        expect(words).toMatch(/isn't saved yet\. Open it again to finish\./);
        expect(hear(heard.session, { token: first, ok: true }).session.status).toBe(words);
        const made = moved(hear(heard.session, { token: first, ok: true }).session, BLOCK, 'rooms:block:b9');
        expect(made.status).toBe(words);
        const opened = inSlot(made, 'block', (v) => ({ ...v, key: 'rooms:block:b9', editing: start(BLOCK_ROOM) }));
        expect(opened.status).not.toBe(words);
    });

    test('an editor closed while refused is not saved for the line, until its record is opened again', () => {
        const { session, first, block } = both();
        const words = "the block wasn't saved. Open it again to finish.";
        // A save still waiting is handed away when its editor closes, and still heard.
        expect(isWaiting({ saves: failedAway(session, BLOCK, words).away })).toBe(true);
        const refused = hear(session, { token: block, ok: false, error: 'No.' }).session;
        const closed = failedAway(refused, BLOCK, words);
        expect(slot(closed, 'block').editing).toBeNull();
        expect(hear(closed, { token: first, ok: true }).session.status).toBe(words);
        const opened = inSlot(closed, 'block', (v) => ({ ...v, key: BLOCK, editing: start(BLOCK_ROOM) }));
        expect(opened.status).not.toBe(words);
    });

    test('a quiet session (each editor shows its own status): nothing said stays blank but for a closed editor\'s failure, and "Saved." still never stands while something isn\'t', () => {
        const { session, first, block } = both();
        const quiet = say({ ...session, quiet: true }, '');
        expect(quiet.status).toBe('');
        const heard = hear(quiet, { token: block, ok: true }).session;
        expect(say(heard, '').status).toBe('');
        expect(say(heard, SAVED).status).toBe(SAVING);
        expect(say(hear(heard, { token: first, ok: true }).session, SAVED).status).toBe(SAVED);
        const closed = failedAway(quiet, BLOCK, 'The block wasn\'t saved.');
        expect(say(closed, '').status).toBe('The block wasn\'t saved.');
    });

    test('a screen\'s own words for a save done (sayDone) stand as "Saved." does: "Saving…" or a failure while one is, then back', () => {
        const { session, first, block } = both();
        const done = sayDone(session, 'Saved: the room.');
        expect(done.status).toBe(SAVING);
        const heard = hear(done, { token: block, ok: true }).session;
        expect(heard.status).toBe(SAVING);
        expect(hear(heard, { token: first, ok: true }).session.status).toBe('Saved: the room.');
        expect(say(session, 'Moving the block…').status).toBe('Moving the block…');
        const failed = failedAway({ ...NO_SESSION, slots: { block: { key: '', editing: null } } }, BLOCK, 'The block wasn\'t saved.');
        expect(sayDone(failed, 'Saved: the room.').status).toBe('The block wasn\'t saved.');
        expect(forgetFailed(sayDone(failed, 'Saved: the room.'), BLOCK).status).toBe('Saved: the room.');
    });

    test('hearAway answers only a save handed away, and leaves keeping its draft to the screen', () => {
        const { session, block } = both();
        const closed = inSlot(session, 'block', (v) => close(putAway(v).session));
        expect(hearAway(session, { token: block, ok: true }).settled).toBeNull();
        const refused = hearAway(closed, { token: block, ok: false, error: 'No.' });
        expect([refused.settled.ok, refused.kept.draft.childCount, kept(BLOCK)]).toEqual([false, '4', null]);
        expect(refused.status).toBe("the block wasn't saved. Open it again to finish.");
        expect(refused.session.status).toBe("the block wasn't saved. Open it again to finish.");
    });

    test('saves handed to the session after the fact are counted on the line at once', () => {
        const { session } = both();
        const quiet = withAway(inSlot(session, 'block', (v) => ({ ...v, key: '', editing: null })), NO_SAVES);
        const back = withAway(quiet, session.slots.block.editing.saves);
        expect(back.status).toBe(SAVING);
    });

    test('reopening the first editor while its save waits keeps every slot', () => {
        const { session } = both('lots');
        const away = close(putAway(session).session);
        const again = open(away, KEY, ROOM);
        expect(again.waiting).toBe(true);
        expect(slot(again.session, 'block').editing.ed.draft.childCount).toBe('lots');
        leave(again.session);
        expect(kept(BLOCK).draft.childCount).toBe('lots');
    });

    test('leaving the screen keeps what every editor hasn\'t saved, and hands every waiting save to the frame', () => {
        const { session, first } = both('lots');
        leave(session);
        expect(kept(BLOCK).draft.childCount).toBe('lots');
        expect(hear(arrive(NO_SESSION, 'rooms:'), { token: first, ok: true }).away).toBe(true);
    });

    test('a slot is changed in one call, so nothing heard meanwhile is lost; its editor keeps the screen\'s keys', () => {
        const { session, first } = both();
        const heard = hear(session, { token: first, ok: true }).session;
        const typed = inSlot(heard, 'block', (v) => type(v, 'name', 'Block 2'));
        expect([isWaiting(typed.editing), typed.editing.status, slot(typed, 'block').editing.ed.draft.name]).toEqual([false, SAVED, 'Block 2']);
        // Once the screen has arrived with its keys, a slot's editor must use them too, or arrive couldn't reclaim its saves.
        const here = arrive(NO_SESSION, 'rooms:');
        expect(() => inSlot(here, 'block', (v) => open(v, 'teachers:block:b1', BLOCK_ROOM).session)).toThrow(/rooms:/);
    });
});
