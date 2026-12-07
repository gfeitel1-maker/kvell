/**
 * Autosave for one editor (D108): changes save themselves as the admin works, and nothing ever asks
 * about changes not saved. Built on the edited draft (kvellDraft), the save tracker
 * (kvellSaveTracker) and the field errors (kvellFieldErrors), so every editing screen saves the same
 * way:
 *
 * - A change is saved when the admin finishes it (leaves a field, ticks a box, picks an option), not
 *   on every key: `typed` keeps each key in the draft, `finish` sends. What is sent is the one
 *   change a Save press would have sent, one change through the frame, so Undo takes it back.
 * - A new record is made only by a press (Add room, Add teacher…): `explicit` finishes check it and
 *   show its errors but send only `byHand`. Once made, its edits autosave.
 * - Nothing is sent while the draft can't be saved: the errors show in place and the draft stays
 *   (the screen keeps it while the admin is away, kvellDraft's keep), marked "Not saved yet".
 * - One save at a time per editor: a change finished while one waits is sent once that one is
 *   answered (`again`), even when the editor has closed meanwhile (answerAway).
 * - Held: a draft Salesforce refused, or one whose fields another admin changed too, is not sent
 *   again as it is: only a new edit, or a press (Try again, Enter: `byHand`), sends it, then with
 *   the records as now read, an informed choice (D93).
 * - The status line says "Saving…", then "Saved.", or that it wasn't saved; Salesforce's own words
 *   for a refusal are shown once, by the frame, and the draft keeps what was typed.
 *
 * An editor is a plain value, never changed in place:
 *   { ed, errors, saves, again, status, held, refusedDraft }
 * `held` says why changes are held unsent: '' (none), 'invalid' (they can't be saved yet: errors
 * shown) or 'refused' (Salesforce refused them, or another admin changed the same fields: the
 * status says which). While held, the editor shows "Not saved yet" with Cancel, and Try again when
 * refused; `refusedDraft` is the draft as it was held, so a new edit is told from none.
 *
 *   start(values)                      -> an editor with nothing changed
 *   resume(ed)                         -> an editor around a kept draft; one kept refused comes back
 *                                         refused, so nothing is sent until the admin edits it or
 *                                         presses Try again
 *   keptOf(st)                         -> the draft to keep (kvellDraft's keep) while the admin is
 *                                         away: marked when refused; with a save still waiting, its
 *                                         baseline is what was saved before that save, so nothing it
 *                                         sent is taken as saved until its answer says so
 *   typed(st, field, value, groups?)   -> one field changed (and counted as touched, with its
 *                                         group); its errors (and its group's) gone
 *   finish(st, { check, change, about, prefix, name, byHand, explicit, touchedOnly })
 *                                      -> { st, change }: `change` is null (nothing to send: no
 *                                         changes, errors shown, held, a press needed, or one save
 *                                         still waits) or the change to dispatch, already given its
 *                                         token. `check(draft)` is the screen's own check: { errors,
 *                                         record }; `change(record)` builds the change; `about` is kept
 *                                         with the save (`key`: where its draft is kept; for a new
 *                                         record `isNew` and `known`, the ids before, kvellSaveTracker's
 *                                         idsOf). `byHand`: a press (Try again, Enter, Add …).
 *                                         `explicit`: a new record, sent only byHand. `touchedOnly`
 *                                         shows only the errors of fields the admin has changed (as
 *                                         they work); without it every error shows
 *   answer(st, saved, stored?)         -> { st, settled }: `settled` null when the answer isn't to
 *                                         this editor's save; otherwise { ...about, ok, why, said,
 *                                         again } and the status says so. `stored` (the record as the
 *                                         records now hold it) is followed after a refusal, so fields
 *                                         not typed take what someone else saved. `again` means a
 *                                         change was finished meanwhile: call finish once the screen
 *                                         has settled (a new record found, kvellSaveTracker's madeBy)
 *   isWaiting(st)                      -> a save of this editor waits
 *   heldReason(st)                     -> '' | 'invalid' | 'refused'
 *   notSaved(st)                       -> changes not saved: held, or finished while a save waits;
 *                                         what is kept when the editor goes
 *   cancel(st)                         -> the draft as saved, errors gone
 *   follow(st, stored, who)            -> the records brought `stored`; typed fields stay (no change
 *                                         while a save waits: its answer settles it); fields both
 *                                         changed hold the draft, said in words
 *   answerAway(saves, saved)           -> { saves, settled, status, kept, change }: the answer to a
 *                                         save of an editor since closed (its saves handed to the
 *                                         screen with merge). "Saved." sends the change finished after
 *                                         it and kept (`change`, to dispatch), unless it was a new
 *                                         record (the screen finds it first); a refusal returns the
 *                                         draft as typed (`kept`, refused) to keep, so opening it again
 *                                         brings it back
 *
 * Plain JavaScript with no Salesforce import.
 */
import { edited, edit, hasChanges, sent, refused, putBack, sameValues, kept as keptDraft, keep, letGo, follow as followDraft } from 'c/kvellDraft';
import { NO_SAVES, send, settle, waiting, waitingFor, merge } from 'c/kvellSaveTracker';
import { NO_ERRORS, clearField, hasErrors } from 'c/kvellFieldErrors';

export { merge };

export const SAVING = 'Saving…';
export const SAVED = 'Saved.';
export const NOT_SAVED_YET = 'Not saved yet';

const elsewhereWords = (who) => `${who} was changed elsewhere; check before saving.`;

export function start(values) {
    return { ed: edited(values), errors: NO_ERRORS, saves: NO_SAVES, again: false, status: '', held: '' };
}

export function resume(ed) {
    const plain = { draft: ed.draft, baseline: ed.baseline };
    if (!ed.refused) return { ed: plain, errors: NO_ERRORS, saves: NO_SAVES, again: false, status: '', held: '' };
    return { ed: plain, errors: NO_ERRORS, saves: NO_SAVES, again: false, status: '', held: 'refused', refusedDraft: ed.draft };
}

export function keptOf(st) {
    const first = waitingFor(st.saves)[0];
    const ed = first ? { draft: st.ed.draft, baseline: first.before } : st.ed;
    return st.held === 'refused' && sameValues(st.ed.draft, st.refusedDraft) ? { ...ed, refused: true } : ed;
}

export function typed(st, field, value, groups = []) {
    const together = groups.find((g) => g.includes(field)) ?? [field];
    const touched = [...new Set([...(st.touched ?? []), ...together])];
    return { ...st, ed: edit(st.ed, field, value), errors: clearField(st.errors, field, groups), touched };
}

export function finish(st, options) {
    const { check, change, about = {}, prefix = 'save', name = '', byHand = false, explicit = false, touchedOnly = false } = options;
    // Back to what is saved: nothing to send, and nothing wrong.
    if (!hasChanges(st.ed)) return { st: st.again || st.held || hasErrors(st.errors) ? { ...st, again: false, held: '', errors: NO_ERRORS } : st, change: null };
    // Held (refused, or changed elsewhere too) and not edited since: only a press sends it again.
    if (!byHand && st.held === 'refused' && sameValues(st.ed.draft, st.refusedDraft)) return { st, change: null };
    const { errors, record } = check(st.ed.draft);
    if (hasErrors(errors) || !record) {
        // `touchedOnly`: only the fields the admin has changed show their errors, so leaving one
        // field never marks the next one, not reached yet. Nothing is sent either way.
        const shown = touchedOnly ? Object.fromEntries(Object.entries(errors ?? {}).filter(([k]) => (st.touched ?? []).includes(k))) : errors ?? NO_ERRORS;
        // A save still waiting keeps saying so until its answer comes; otherwise nothing is saved now.
        return { st: { ...st, errors: shown, status: waiting(st.saves) ? st.status : '', held: 'invalid' }, change: null };
    }
    if (waiting(st.saves)) return { st: { ...st, errors: NO_ERRORS, again: true }, change: null };
    // A new record is made only by its press (a change finished while it is being made goes after it, above).
    if (explicit && !byHand) return { st: { ...st, errors: NO_ERRORS, held: st.held === 'invalid' ? '' : st.held }, change: null };
    const { ed, before } = sent(st.ed);
    // What to send again for a change finished while this one waits, even once the editor has gone.
    const redo = { check, change, about, prefix, name };
    const out = send(st.saves, change(record), { ...about, name, before, draft: st.ed.draft, redo }, prefix);
    return { st: { ...st, ed, errors: NO_ERRORS, saves: out.saves, again: false, status: SAVING, held: '' }, change: out.change };
}

export function answer(st, saved, stored) {
    const { saves, settled } = settle(st.saves, saved);
    if (!settled) return { st, settled: null };
    const again = st.again;
    if (settled.ok) return { st: { ...st, saves, again: false, status: SAVED }, settled: { ...settled, again } };
    const who = settled.name || 'That change';
    let ed = refused(st.ed, settled.before);
    let status = `${who} wasn't saved. What you typed is still here.`;
    if (stored) {
        // Refused, perhaps over someone else's change: the fields not typed take what the records
        // hold now, so a later save never writes back old values; fields both changed are said.
        const out = followDraft(ed, stored);
        ed = out.ed;
        if (out.conflicts.length) status = `${who} wasn't saved: it was changed elsewhere; check before saving.`;
    }
    return {
        st: { ...st, saves, again: false, ed, status, held: 'refused', refusedDraft: ed.draft },
        settled: { ...settled, again: false }
    };
}

export function isWaiting(st) {
    return Boolean(st) && waiting(st.saves);
}

export function heldReason(st) {
    return st?.held ?? '';
}

export function notSaved(st) {
    return Boolean(st) && hasChanges(st.ed);
}

export function cancel(st) {
    return { ...st, ed: putBack(st.ed), errors: NO_ERRORS, again: false, held: '' };
}

/**
 * The records brought `stored`. Untyped fields follow (an Undo too, which clears "Saved."); a typed
 * draft changed by someone else says so ("Pre-K was changed elsewhere; check before saving."), and
 * when they changed a field typed here too it is held: nothing is sent until the admin edits it
 * again or presses Try again (D93).
 */
export function follow(st, stored, who) {
    if (!st || waiting(st.saves)) return st;
    const { ed, elsewhere, conflicts } = followDraft(st.ed, stored);
    if (ed === st.ed) return st;
    if (conflicts.length) return { ...st, ed, status: elsewhereWords(who), held: 'refused', refusedDraft: ed.draft };
    return { ...st, ed, status: elsewhere ? elsewhereWords(who) : '' };
}

export function answerAway(saves, saved) {
    const out = settle(saves, saved);
    if (!out.settled) return { saves: out.saves, settled: null, status: '', kept: null, change: null };
    const { settled } = out;
    // A change finished after this one, kept when its editor went.
    const later = settled.key ? keptDraft(settled.key) : null;
    const who = settled.name || 'That change';
    if (!settled.ok) {
        return {
            saves: out.saves,
            settled,
            status: `${who} wasn't saved. What you typed is kept; open it again to finish.`,
            kept: { draft: later?.draft ?? settled.draft, baseline: settled.before, refused: true },
            change: null
        };
    }
    if (!later || sameValues(later.draft, settled.draft)) {
        if (later) letGo(settled.key);
        return { saves: out.saves, settled, status: SAVED, kept: null, change: null };
    }
    const laterWords = `Saved. A later change to ${who} isn't saved yet; open it again to finish.`;
    // A new record's later change waits for the screen to find the record it made.
    if (settled.isNew || !settled.redo) return { saves: out.saves, settled, status: laterWords, kept: null, change: null };
    const next = finish(resume({ draft: later.draft, baseline: settled.draft }), { ...settled.redo, byHand: true });
    if (!next.change) {
        keep(settled.key, { draft: later.draft, baseline: settled.draft });
        return { saves: out.saves, settled, status: laterWords, kept: null, change: null };
    }
    letGo(settled.key);
    return { saves: merge(out.saves, next.st.saves), settled, status: SAVING, kept: null, change: next.change };
}
