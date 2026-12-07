// Autosave for one editor (D108). Every name here is invented.
import { start, resume, keptOf, typed, finish, answer, answerAway, merge, isWaiting, notSaved, heldReason, cancel, follow, SAVING, SAVED } from 'c/kvellAutosave';
import { NO_SAVES } from 'c/kvellSaveTracker';
import { edit, edited } from 'c/kvellDraft';

const ROOM = { id: 'r1', name: 'Pre-K', childCount: '12', napStart: '', napEnd: '' };
const check = (d) => (/^\d+$/.test(d.childCount) ? { errors: {}, record: { ...d, childCount: Number(d.childCount) } } : { errors: { childCount: 'A whole number.' }, record: null });
const opts = { check, change: (record) => ({ type: 'saveRecord', kind: 'room', record }), name: 'Pre-K', prefix: 'rooms' };

describe('SHOW-134 autosave for one editor', () => {
    test('a finished change that can be saved is sent once, as the one change Save sent', () => {
        let st = typed(start(ROOM), 'childCount', '14');
        const out = finish(st, opts);
        expect(out.change).toMatchObject({ type: 'saveRecord', kind: 'room', record: { childCount: 14 } });
        expect(out.change.token).toMatch(/^rooms-/);
        st = out.st;
        expect(st.status).toBe(SAVING);
        expect(isWaiting(st)).toBe(true);
        expect(notSaved(st)).toBe(false);
        // Finishing again with nothing new sends nothing.
        expect(finish(st, opts).change).toBeNull();
        const done = answer(st, { token: out.change.token, ok: true });
        expect(done.settled).toMatchObject({ ok: true, again: false, name: 'Pre-K' });
        expect(done.st.status).toBe(SAVED);
        expect(isWaiting(done.st)).toBe(false);
    });

    test('nothing changed: nothing sent', () => {
        expect(finish(start(ROOM), opts).change).toBeNull();
    });

    test('a draft that can\'t be saved sends nothing, shows its error and stays not saved', () => {
        const out = finish(typed(start(ROOM), 'childCount', 'many'), opts);
        expect(out.change).toBeNull();
        expect(out.st.errors).toEqual({ childCount: 'A whole number.' });
        expect(out.st.ed.draft.childCount).toBe('many');
        expect(notSaved(out.st)).toBe(true);
        expect(heldReason(out.st)).toBe('invalid');
        // Typing in that field clears its error but stays held until finished; cancel puts back what is saved.
        expect(typed(out.st, 'childCount', '1')).toMatchObject({ errors: {}, held: 'invalid' });
        expect(heldReason(finish(typed(out.st, 'childCount', '1'), opts).st)).toBe('');
        expect(heldReason(finish(typed(out.st, 'childCount', '12'), opts).st)).toBe(''); // typed back to what is saved
        const back = cancel(out.st);
        expect(back.ed.draft).toBe(ROOM);
        expect(back.errors).toEqual({});
        expect(heldReason(back)).toBe('');
        expect(heldReason(null)).toBe('');
    });

    test('touchedOnly shows only the errors of fields the admin changed; without it, every error', () => {
        const checkBoth = () => ({ errors: { name: 'Enter a name.', childCount: 'A whole number.', napStart: 'Both or neither.' }, record: null });
        const st = typed(typed(start(ROOM), 'childCount', 'x'), 'napEnd', '13:00', [['napStart', 'napEnd']]);
        expect(st.touched).toEqual(['childCount', 'napStart', 'napEnd']);
        expect(finish(st, { ...opts, check: checkBoth, touchedOnly: true }).st.errors).toEqual({ childCount: 'A whole number.', napStart: 'Both or neither.' });
        expect(Object.keys(finish(st, { ...opts, check: checkBoth }).st.errors)).toHaveLength(3);
        expect(finish({ ...typed(start(ROOM), 'name', ''), touched: undefined }, { ...opts, check: checkBoth, touchedOnly: true }).st.errors).toEqual({});
    });

    test('a check that gives no record and no errors sends nothing', () => {
        const out = finish(typed(start(ROOM), 'name', 'X'), { ...opts, check: () => ({ errors: undefined, record: null }) });
        expect(out.change).toBeNull();
        expect(out.st.errors).toEqual({});
    });

    test('a change finished while a save waits goes once that one is answered', () => {
        const first = finish(typed(start(ROOM), 'childCount', '14'), opts);
        // An error meanwhile doesn't take away "Saving…".
        expect(finish(typed(first.st, 'childCount', 'x'), opts).st).toMatchObject({ status: SAVING, held: 'invalid' });
        const second = finish(typed(first.st, 'name', 'Pre-K Blue'), opts);
        expect(second.change).toBeNull();
        expect(second.st.again).toBe(true);
        const done = answer(second.st, { token: first.change.token, ok: true });
        expect(done.settled.again).toBe(true);
        const third = finish(done.st, opts);
        expect(third.change.record).toMatchObject({ name: 'Pre-K Blue', childCount: 14 });
        // Again with nothing left to send just clears the flag.
        const idle = finish({ ...answer(third.st, { token: third.change.token, ok: true }).st, again: true }, opts);
        expect(idle).toMatchObject({ change: null, st: { again: false } });
    });

    test('a refusal keeps what was typed, not saved, and is said without repeating Salesforce\'s words', () => {
        const out = finish(typed(start(ROOM), 'childCount', '14'), opts);
        const other = answer(out.st, { token: 'covers-9', ok: false });
        expect(other.settled).toBeNull();
        const refused = answer(out.st, { token: out.change.token, ok: false, error: 'Too many.' });
        expect(refused.settled).toMatchObject({ ok: false, why: 'Too many', again: false });
        expect(refused.st.status).toBe("Pre-K wasn't saved. What you typed is still here.");
        expect(refused.st.ed.draft.childCount).toBe('14');
        expect(notSaved(refused.st)).toBe(true);
        expect(heldReason(refused.st)).toBe('refused');
        // Leaving never sends it again unchanged; a new edit, or Try again, does.
        expect(finish(refused.st, { ...opts, leaving: true }).change).toBeNull();
        expect(finish(refused.st, opts).change.record.childCount).toBe(14);
        expect(finish(typed(refused.st, 'childCount', '15'), { ...opts, leaving: true }).change.record.childCount).toBe(15);
        const unnamed = finish(typed(start(ROOM), 'childCount', '3'), { ...opts, name: '' });
        expect(answer(unnamed.st, { token: unnamed.change.token, ok: false }).st.status).toBe("That change wasn't saved. What you typed is still here.");
    });

    test('follow: untyped fields follow the records; typed ones stay and are said; a waiting save is left alone', () => {
        const stored = { ...ROOM, napStart: '12:00', napEnd: '14:00' };
        expect(follow(start(ROOM), stored, 'Pre-K').ed.draft).toEqual(stored);
        const typedSt = finish(typed(start(ROOM), 'childCount', 'many'), opts).st;
        const followed = follow(typedSt, stored, 'Pre-K');
        expect(followed.ed.draft).toMatchObject({ childCount: 'many', napStart: '12:00' });
        expect(followed.status).toBe('Pre-K was changed elsewhere; check before saving.');
        const same = start(ROOM);
        expect(follow(same, ROOM, 'Pre-K')).toBe(same);
        const sending = finish(typed(start(ROOM), 'childCount', '9'), opts).st;
        expect(follow(sending, stored, 'Pre-K')).toBe(sending);
        expect(follow(null, stored, 'x')).toBeNull();
    });

    test('resume takes back a kept draft as not saved', () => {
        const st = resume(edit(edited(ROOM), 'childCount', 'many'));
        expect(notSaved(st)).toBe(true);
        expect(isWaiting(null)).toBe(false);
        expect(notSaved(null)).toBe(false);
    });

    test('a save of an editor closed while it waited is still answered: "Saved.", or the draft kept to open again', () => {
        const one = finish(typed(start(ROOM), 'childCount', '14'), opts);
        const two = finish(typed(start(ROOM), 'childCount', '15'), opts);
        let away = merge(merge(NO_SAVES, one.st.saves), two.st.saves);
        expect(answerAway(away, { token: 'other' })).toMatchObject({ settled: null, status: '', kept: null });
        const ok = answerAway(away, { token: one.change.token, ok: true });
        expect([ok.status, ok.kept]).toEqual([SAVED, null]);
        away = ok.saves;
        const no = answerAway(away, { token: two.change.token, ok: false, error: 'No.' });
        expect(no.status).toBe("Pre-K wasn't saved. What you typed is kept; open it again to finish.");
        expect(no.kept).toEqual({ draft: { ...ROOM, childCount: '15' }, baseline: ROOM, refused: true });
        expect(isWaiting({ saves: no.saves })).toBe(false);
        const unnamed = finish(typed(start(ROOM), 'childCount', '3'), { ...opts, name: '' });
        expect(answerAway(unnamed.st.saves, { token: unnamed.change.token, ok: false }).status).toMatch(/^That change wasn't saved/);
    });

    test('a refused draft kept and opened again sends nothing until edited or Try again', () => {
        const out = finish(typed(start(ROOM), 'childCount', '14'), opts);
        const refusedSt = answer(out.st, { token: out.change.token, ok: false }).st;
        const keptEd = keptOf(refusedSt);
        expect(keptEd.refused).toBe(true);
        const back = resume(keptEd);
        expect([heldReason(back), back.ed.refused]).toEqual(['refused', undefined]);
        expect(finish(back, { ...opts, leaving: true }).change).toBeNull();
        expect(finish(back, opts).change.record.childCount).toBe(14); // Try again
        expect(finish(typed(back, 'childCount', '16'), { ...opts, leaving: true }).change.record.childCount).toBe(16);
        // Edited since the refusal: kept as an ordinary draft, sent when it comes back.
        expect(keptOf(typed(refusedSt, 'childCount', '16')).refused).toBeUndefined();
        expect(heldReason(resume(keptOf(start(ROOM))))).toBe('');
        // Refused after Close: kept refused too.
        expect(heldReason(resume(answerAway(out.st.saves, { token: out.change.token, ok: false }).kept))).toBe('refused');
    });
});
