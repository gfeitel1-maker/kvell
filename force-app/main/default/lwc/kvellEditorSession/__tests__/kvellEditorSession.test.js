// One editing screen's editor session (SHOW-134). Every name here is invented.
import { NO_SESSION, arrive, leave, open, putAway, close, rekey, type, save, hear, follow, cancel, say } from 'c/kvellEditorSession';
import { SAVING, SAVED, forgetOrphans, isWaiting } from 'c/kvellAutosave';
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
        const gone = leave(type(session, 'name', 'Pre-K 2'));
        expect(gone.away).toEqual(arrive(NO_SESSION, 'other:').away);
        const back = arrive(NO_SESSION, 'rooms:');
        expect(hear(back, { token, ok: true }).away).toBe(true);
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
    });
});
