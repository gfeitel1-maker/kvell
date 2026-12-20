// Autosave for one editor (D108). Every name here is invented.
import { start, resume, keptOf, madeFrom, typed, finish, answer, answerAway, merge, isWaiting, notSaved, heldReason, cancel, follow, handOff, takeOrphans, frameHeard, forgetOrphans, lineWords, SAVING, SAVED } from 'c/kvellAutosave';
import { NO_SAVES } from 'c/kvellSaveTracker';
import { edit, edited, keep, kept, forgetKept } from 'c/kvellDraft';

const ROOM = { id: 'r1', name: 'Pre-K', childCount: '12', napStart: '', napEnd: '' };
const check = (d) => (/^\d+$/.test(d.childCount) ? { errors: {}, record: { ...d, childCount: Number(d.childCount) } } : { errors: { childCount: 'A whole number.' }, record: null });
const opts = { check, change: (record) => ({ type: 'saveRecord', kind: 'room', record }), name: 'Pre-K', prefix: 'rooms' };

afterEach(() => {
    forgetKept();
    forgetOrphans();
});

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
        expect(refused.st.status).toBe("Pre-K wasn't saved.");
        expect(refused.st.ed.draft.childCount).toBe('14');
        expect(notSaved(refused.st)).toBe(true);
        expect(heldReason(refused.st)).toBe('refused');
        // Leaving never sends it again unchanged; a new edit, or Try again, does.
        expect(finish(refused.st, { ...opts, leaving: true }).change).toBeNull();
        expect(finish(refused.st, opts).change).toBeNull(); // a blur elsewhere doesn't send it either
        expect(finish(refused.st, { ...opts, byHand: true }).change.record.childCount).toBe(14);
        expect(finish(typed(refused.st, 'childCount', '15'), { ...opts, leaving: true }).change.record.childCount).toBe(15);
        const unnamed = finish(typed(start(ROOM), 'childCount', '3'), { ...opts, name: '' });
        expect(answer(unnamed.st, { token: unnamed.change.token, ok: false }).st.status).toBe("That change wasn't saved.");
    });

    test('follow: untyped fields follow the records; typed ones stay and are said; a waiting save is left alone', () => {
        const stored = { ...ROOM, napStart: '12:00', napEnd: '14:00' };
        expect(follow(start(ROOM), stored, 'Pre-K').ed.draft).toEqual(stored);
        const typedSt = finish(typed(start(ROOM), 'childCount', 'many'), opts).st;
        const followed = follow(typedSt, stored, 'Pre-K');
        expect(followed.ed.draft).toMatchObject({ childCount: 'many', napStart: '12:00' });
        expect(followed.status).toBe('Pre-K was changed elsewhere. Please check it before saving.');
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
        expect(no.status).toBe("Pre-K wasn't saved. Open it again to finish.");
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
        expect(finish(back, opts).change).toBeNull();
        expect(finish(back, { ...opts, byHand: true }).change.record.childCount).toBe(14); // Try again
        expect(finish(typed(back, 'childCount', '16'), { ...opts, leaving: true }).change.record.childCount).toBe(16);
        // Edited since the refusal: kept as an ordinary draft, sent when it comes back.
        expect(keptOf(typed(refusedSt, 'childCount', '16')).refused).toBeUndefined();
        expect(heldReason(resume(keptOf(start(ROOM))))).toBe('');
        // Refused after Close: kept refused too.
        expect(heldReason(resume(answerAway(out.st.saves, { token: out.change.token, ok: false }).kept))).toBe('refused');
    });

    test('a change finished while a save waits is not saved: kept with the baseline before that save', () => {
        const first = finish(typed(start(ROOM), 'childCount', '14'), opts);
        const queued = finish(typed(first.st, 'name', 'Pre-K Blue'), opts).st;
        expect(notSaved(first.st)).toBe(false);
        expect(notSaved(queued)).toBe(true);
        expect(keptOf(queued)).toEqual({ draft: { ...ROOM, childCount: '14', name: 'Pre-K Blue' }, baseline: ROOM });
    });

    test('answerAway: once the first is saved, the change kept after it is sent; invalid, it stays kept; a new record waits for the screen', () => {
        const first = finish(typed(start(ROOM), 'childCount', '14'), { ...opts, about: { key: 'rooms:room:r1' } });
        const queued = finish(typed(first.st, 'name', 'Pre-K Blue'), opts).st;
        keep('rooms:room:r1', keptOf(queued));
        const out = answerAway(queued.saves, { token: first.change.token, ok: true });
        expect(out.status).toBe(SAVING);
        expect(out.change.record).toMatchObject({ name: 'Pre-K Blue', childCount: 14 });
        expect(kept('rooms:room:r1')).toBeNull();
        expect(isWaiting({ saves: out.saves })).toBe(true);
        // Nothing kept after it: just "Saved."
        const lone = finish(typed(start(ROOM), 'childCount', '3'), { ...opts, about: { key: 'k2' } });
        expect(answerAway(lone.st.saves, { token: lone.change.token, ok: true })).toMatchObject({ status: SAVED, change: null });
        // A later change that can't be saved stays kept.
        const a = finish(typed(start(ROOM), 'childCount', '3'), { ...opts, about: { key: 'k3' } });
        keep('k3', keptOf(typed(a.st, 'childCount', 'x')));
        const held = answerAway(a.st.saves, { token: a.change.token, ok: true });
        expect([held.change, held.status, kept('k3').draft.childCount]).toEqual([null, "Your last change to Pre-K isn't saved yet. Open it again to finish.", 'x']);
        // A new one: the screen finds what it made first.
        const made = finish(typed(start(ROOM), 'childCount', '5'), { ...opts, about: { key: 'k4', isNew: true } });
        keep('k4', keptOf(typed(made.st, 'name', 'Later')));
        expect(answerAway(made.st.saves, { token: made.change.token, ok: true }).change).toBeNull();
        // Refused: the latest draft is kept, refused.
        const b = finish(typed(start(ROOM), 'childCount', '6'), { ...opts, about: { key: 'k5' } });
        keep('k5', keptOf(typed(b.st, 'name', 'Later')));
        expect(answerAway(b.st.saves, { token: b.change.token, ok: false }).kept).toEqual({ draft: { ...ROOM, childCount: '6', name: 'Later' }, baseline: ROOM, refused: true });
    });

    test('D93 a refusal follows the records: fields not typed take what someone else saved; Try again sends them', () => {
        const out = finish(typed(start(ROOM), 'name', 'Mine'), opts);
        const theirs = { ...ROOM, childCount: '15' };
        const no = answer(out.st, { token: out.change.token, ok: false, error: 'Jordan changed it.' }, theirs).st;
        expect(no.ed.draft).toMatchObject({ name: 'Mine', childCount: '15' });
        expect(finish(no, opts).change).toBeNull();
        expect(finish(no, { ...opts, byHand: true }).change.record).toMatchObject({ name: 'Mine', childCount: 15 });
        // Both changed the same field: said, held.
        const both = answer(out.st, { token: out.change.token, ok: false }, { ...ROOM, name: 'Theirs' }).st;
        expect([both.status, both.ed.draft.name, heldReason(both)]).toEqual(["Pre-K was changed elsewhere, so it wasn't saved. Please check it.", 'Mine', 'refused']);
    });

    test('D93 another admin changes a field typed here: held, said, not sent until edited again or Try again', () => {
        const st = typed(start(ROOM), 'childCount', '14');
        const followed = follow(st, { ...ROOM, childCount: '20' }, 'Pre-K');
        expect([followed.status, heldReason(followed), followed.ed.draft.childCount]).toEqual(['Pre-K was changed elsewhere. Please check it before saving.', 'refused', '14']);
        expect(finish(followed, opts).change).toBeNull();
        expect(finish(typed(followed, 'childCount', '16'), opts).change.record.childCount).toBe(16);
        expect(finish(followed, { ...opts, byHand: true }).change.record.childCount).toBe(14);
        // Undo (records back to old, nothing typed): the form follows and "Saved." goes.
        const savedSt = { ...start(ROOM), status: SAVED };
        expect(follow(savedSt, { ...ROOM, childCount: '9' }, 'Pre-K').status).toBe('');
    });

    test('a new record is made only by its press; its errors show as the admin works', () => {
        const blank = start({ id: null, name: '', childCount: '' });
        const st = typed(typed(blank, 'name', 'Garden'), 'childCount', '4');
        expect(finish(st, { ...opts, explicit: true }).change).toBeNull();
        expect(finish(st, { ...opts, explicit: true, byHand: true }).change.record).toMatchObject({ name: 'Garden', childCount: 4 });
        expect(finish(typed(blank, 'childCount', 'x'), { ...opts, explicit: true }).st.errors).toEqual({ childCount: 'A whole number.' });
        // A change finished while it is being made is queued, never dropped.
        const making = finish(st, { ...opts, explicit: true, byHand: true }).st;
        expect(finish(typed(making, 'name', 'Garden 2'), { ...opts, explicit: true }).st.again).toBe(true);
    });

    test('D93 a field another admin changed too goes only by its own edit or Try again; other fields go without it', () => {
        const st = typed(start(ROOM), 'childCount', '14');
        const held = follow(st, { ...ROOM, childCount: '20' }, 'Pre-K');
        // Another field edited: sent with the records' 20 in place of the 14 typed, the 14 still held.
        const other = finish(typed(held, 'name', 'Pre-K Blue'), opts);
        expect(other.change.record).toMatchObject({ name: 'Pre-K Blue', childCount: 20 });
        expect([other.st.ed.draft.childCount, heldReason(other.st), other.st.status]).toEqual(['14', 'refused', 'Pre-K was changed elsewhere. Please check it before saving.']);
        // Saved: the note stays while the field is unresolved.
        expect(answer(other.st, { token: other.change.token, ok: true }).st.status).toBe('Pre-K was changed elsewhere. Please check it before saving.');
        // That field edited: it goes.
        expect(finish(typed(held, 'childCount', '16'), opts).change.record.childCount).toBe(16);
        // Try again: the admin's value goes.
        expect(finish(held, { ...opts, byHand: true }).change.record.childCount).toBe(14);
        // Kept, it comes back held.
        expect(keptOf(held).refused).toBe(true);
    });

    test('SHOW-134 a new record still being made is kept with what finds it once made: it comes back as that record', () => {
        const blank = start({ id: null, name: '', childCount: '' });
        const pressed = finish(typed(typed(blank, 'name', 'Blue'), 'childCount', '10'), { ...opts, name: 'Blue', explicit: true, byHand: true, about: { isNew: true, known: new Set(['r1']), key: 'rooms:room:new' } });
        const keptEd = keptOf(typed(pressed.st, 'childCount', '11'));
        expect(keptEd.making).toEqual({ name: 'Blue', known: ['r1'] });
        expect(madeFrom(keptEd, [{ id: 'r1', name: 'Blue' }, { id: 'r2', name: 'Blue ' }])?.id).toBe('r2');
        expect(madeFrom(keptEd, [{ id: 'r1', name: 'Blue' }])).toBeNull();
        expect(madeFrom({ draft: {} }, [])).toBeNull();
        expect(madeFrom(keptEd, [{ id: 'a9', date: 'x' }], (r) => r.date === 'x').id).toBe('a9');
    });

    test('SHOW-134 saves handed to the frame when their screen goes are still answered: a later change sent, a refusal kept refused', () => {
        const first = finish(typed(start(ROOM), 'childCount', '14'), { ...opts, about: { key: 'rooms:room:r1' } });
        keep('rooms:room:r1', keptOf(typed(first.st, 'name', 'Later')));
        handOff(first.st.saves);
        expect(frameHeard({ token: 'other', ok: true })).toBeNull();
        const heard = frameHeard({ token: first.change.token, ok: true });
        expect(heard.change.record).toMatchObject({ name: 'Later', childCount: 14 });
        // Refused while the screen is gone: kept refused, so opening it again sends nothing.
        const two = finish(typed(start(ROOM), 'childCount', '7'), { ...opts, about: { key: 'rooms:room:r2' } });
        handOff(two.st.saves);
        frameHeard({ token: two.change.token, ok: false });
        expect(kept('rooms:room:r2').refused).toBe(true);
        expect(finish(resume(kept('rooms:room:r2')), opts).change).toBeNull();
        // A screen shown again takes back its own.
        const three = finish(typed(start(ROOM), 'childCount', '8'), { ...opts, about: { key: 'teachers:teacher:t1' } });
        handOff(three.st.saves);
        // (Rooms' later change, sent by the frame, waits there too.)
        expect(isWaiting({ saves: takeOrphans((key) => key.startsWith('rooms:')) })).toBe(true);
        expect(isWaiting({ saves: takeOrphans((key) => key.startsWith('rooms:')) })).toBe(false);
        expect(isWaiting({ saves: takeOrphans((key) => key.startsWith('teachers:')) })).toBe(true);
        expect(frameHeard({ token: three.change.token, ok: true })).toBeNull();
    });

    test('SHOW-134 an outcome that can\'t be told is never said as "wasn\'t saved"', () => {
        const out = finish(typed(start(ROOM), 'childCount', '14'), opts);
        const unknown = { token: out.change.token, ok: false, error: "That may not have saved. Please check before trying again." };
        expect(answer(out.st, unknown).st.status).toBe("Pre-K may not have saved. Please check before trying again.");
        expect(answerAway(out.st.saves, unknown).status).toBe("Pre-K may not have saved. Open it again to check.");
        // A new record whose outcome can't be told keeps what finds it.
        const made = finish(typed(start({ id: null, name: 'Blue', childCount: '' }), 'childCount', '3'), { ...opts, name: 'Blue', about: { isNew: true, known: new Set(['r1']) } });
        const st = answer(made.st, { ...unknown, token: made.change.token }).st;
        expect(st.making).toEqual({ name: 'Blue', known: ['r1'] });
        expect(madeFrom(st, [{ id: 'r9', name: 'Blue' }]).id).toBe('r9');
    });

    test('D93 a clear refusal of a new record made nothing: nothing is looked for, so a same-named record someone else makes is never adopted', () => {
        const made = finish(typed(start({ id: null, name: 'Blue', childCount: '' }), 'childCount', '3'), { ...opts, name: 'Blue', about: { isNew: true, known: new Set(['r1']), key: 'rooms:room:new' } });
        const st = answer(made.st, { token: made.change.token, ok: false, error: 'A room called Blue already exists.' }).st;
        expect(st.making).toBeUndefined();
        expect(madeFrom(st, [{ id: 'r9', name: 'Blue' }])).toBeNull();
        expect(answerAway(made.st.saves, { token: made.change.token, ok: false, error: 'No.' }).kept.making).toBeUndefined();
    });
});

describe('SHOW-134 D200 what a screen\'s status line shows: the answer to a save is the frame\'s to say, once', () => {
    test('SHOW-134 D200 never "Saved."; the refusal just answered goes, the frame saying it; what the frame doesn\'t say stays', () => {
        expect(lineWords(SAVED)).toBe('');
        expect(lineWords("Ana Example wasn't saved.", "Ana Example wasn't saved.")).toBe('');
        expect(lineWords('Ana Example may not have saved. Please check before trying again.', 'Ana Example may not have saved. Please check before trying again.')).toBe('');
        // Another save's failure, carried while this one was answered yes: the frame no longer says it.
        expect(lineWords("The block on Monday wasn't saved.", null)).toBe("The block on Monday wasn't saved.");
        for (const own of [SAVING, "Ana Example wasn't saved. Open it again to finish.", 'Ana Example was changed elsewhere. Please check it before saving.', 'Ana Example was changed elsewhere, so it wasn\'t saved. Please check it.', '']) {
            expect(lineWords(own, own)).toBe(own);
        }
        expect(lineWords(undefined)).toBe('');
    });
});
