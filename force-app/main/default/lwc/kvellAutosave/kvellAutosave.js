/**
 * Autosave for one editor (D108): changes save themselves as the admin works, and nothing ever asks
 * about changes not saved. Built on the edited draft (kvellDraft), the save tracker
 * (kvellSaveTracker) and the field errors (kvellFieldErrors), so every editing screen saves the same
 * way:
 *
 * - A change is saved when the admin finishes it (leaves a field, ticks a box, picks an option), not
 *   on every key: `typed` keeps each key in the draft, `finish` sends. What is sent is the one
 *   change a Save press would have sent, one change through the frame, so Undo takes it back.
 * - Nothing is sent while the draft can't be saved: the errors show in place and the draft stays
 *   (the screen keeps it while the admin is away, kvellDraft's keep), marked "Not saved yet".
 * - One save at a time per editor: a change finished while one waits is sent once that one is
 *   answered (`again`), so a new record is never created twice.
 * - The status line says "Saving…", then "Saved.", or that it wasn't saved; Salesforce's own words
 *   for a refusal are shown once, by the frame, and the draft keeps what was typed.
 *
 * An editor is a plain value, never changed in place:
 *   { ed, errors, saves, again, status, held }
 * `held` says why changes are held unsent: '' (none), 'invalid' (they can't be saved yet: errors
 * shown) or 'refused' (Salesforce refused them). While held, the editor shows "Not saved yet" with
 * Cancel, and Try again when refused; typing keeps it held until the next finish.
 *
 *   start(values)                      -> an editor with nothing changed
 *   resume(ed)                         -> an editor around a kept draft; one kept refused comes back
 *                                         refused, so nothing is sent until the admin edits it or
 *                                         presses Try again
 *   keptOf(st)                         -> the draft to keep (kvellDraft's keep) while the admin is
 *                                         away, marked when it was refused
 *   typed(st, field, value, groups?)   -> one field changed (and counted as touched, with its
 *                                         group); its errors (and its group's) gone
 *   finish(st, { check, change, about, prefix, name, leaving })
 *                                      -> { st, change }: `change` is null (nothing to send: no
 *                                         changes, errors shown, or one save still waits) or the
 *                                         change to dispatch, already given its token. `check(draft)`
 *                                         is the screen's own check: { errors, record }; `change(record)`
 *                                         builds the change; `about` is kept with the save (for a new
 *                                         record: `known`, the ids before, kvellSaveTracker's idsOf).
 *                                         `leaving` (closing, choosing another, leaving the screen)
 *                                         never sends again a draft just refused and unchanged since:
 *                                         only a new edit or Try again does. `touchedOnly` shows only
 *                                         the errors of fields the admin has changed (as they work);
 *                                         without it every error shows (Enter, Try again, coming back)
 *   answer(st, saved)                  -> { st, settled }: `settled` null when the answer isn't to
 *                                         this editor's save; otherwise { ...about, ok, why, said,
 *                                         again } and the status says so. `again` means a change was
 *                                         finished meanwhile: call finish once the screen has
 *                                         settled (a new record found, kvellSaveTracker's madeBy)
 *   isWaiting(st)                      -> a save of this editor waits
 *   heldReason(st)                     -> '' | 'invalid' | 'refused'
 *   notSaved(st)                       -> changes held that aren't saved (nor waiting): the
 *                                         "Not saved yet" marker, Cancel and keeping the draft
 *   cancel(st)                         -> the draft as saved, errors gone
 *   follow(st, stored, who)            -> the records brought `stored`; typed fields stay (no change
 *                                         while a save waits: its answer settles it)
 *   answerAway(saves, saved)           -> { saves, settled, status, kept }: the answer to a save of an
 *                                         editor since closed (its saves handed to the screen with
 *                                         kvellSaveTracker's merge). `status` is "Saved." or that it
 *                                         wasn't saved; `kept` (refused only) is the draft as typed, to
 *                                         keep (kvellDraft's keep) so opening it again brings it back
 *
 * Plain JavaScript with no Salesforce import.
 */
import { edited, edit, hasChanges, sent, refused, putBack, sameValues, follow as followDraft } from 'c/kvellDraft';
import { NO_SAVES, send, settle, waiting } from 'c/kvellSaveTracker';
export { merge } from 'c/kvellSaveTracker';
import { NO_ERRORS, clearField, hasErrors } from 'c/kvellFieldErrors';

export const SAVING = 'Saving…';
export const SAVED = 'Saved.';
export const NOT_SAVED_YET = 'Not saved yet';

export function start(values) {
    return { ed: edited(values), errors: NO_ERRORS, saves: NO_SAVES, again: false, status: '', held: '' };
}

export function resume(ed) {
    const plain = { draft: ed.draft, baseline: ed.baseline };
    if (!ed.refused) return { ed: plain, errors: NO_ERRORS, saves: NO_SAVES, again: false, status: '', held: '' };
    return { ed: plain, errors: NO_ERRORS, saves: NO_SAVES, again: false, status: '', held: 'refused', refusedDraft: ed.draft };
}

export function keptOf(st) {
    return st.held === 'refused' && sameValues(st.ed.draft, st.refusedDraft) ? { ...st.ed, refused: true } : st.ed;
}

export function typed(st, field, value, groups = []) {
    const together = groups.find((g) => g.includes(field)) ?? [field];
    const touched = [...new Set([...(st.touched ?? []), ...together])];
    return { ...st, ed: edit(st.ed, field, value), errors: clearField(st.errors, field, groups), touched };
}

export function finish(st, { check, change, about = {}, prefix = 'save', name = '', leaving = false, touchedOnly = false }) {
    // Back to what is saved: nothing to send, and nothing wrong.
    if (!hasChanges(st.ed)) return { st: st.again || st.held || hasErrors(st.errors) ? { ...st, again: false, held: '', errors: NO_ERRORS } : st, change: null };
    const { errors, record } = check(st.ed.draft);
    if (hasErrors(errors) || !record) {
        // `touchedOnly`: only the fields the admin has changed show their errors, so leaving one
        // field never marks the next one, not reached yet. Nothing is sent either way.
        const shown = touchedOnly ? Object.fromEntries(Object.entries(errors ?? {}).filter(([k]) => (st.touched ?? []).includes(k))) : errors ?? NO_ERRORS;
        // A save still waiting keeps saying so until its answer comes.
        return { st: { ...st, errors: shown, status: waiting(st.saves) ? st.status : '', held: 'invalid' }, change: null };
    }
    if (leaving && st.held === 'refused' && sameValues(st.ed.draft, st.refusedDraft)) return { st, change: null };
    if (waiting(st.saves)) return { st: { ...st, errors: NO_ERRORS, again: true }, change: null };
    const { ed, before } = sent(st.ed);
    const out = send(st.saves, change(record), { ...about, name, before, draft: st.ed.draft }, prefix);
    return { st: { ...st, ed, errors: NO_ERRORS, saves: out.saves, again: false, status: SAVING, held: '' }, change: out.change };
}

export function answer(st, saved) {
    const { saves, settled } = settle(st.saves, saved);
    if (!settled) return { st, settled: null };
    const again = st.again;
    if (settled.ok) return { st: { ...st, saves, again: false, status: SAVED }, settled: { ...settled, again } };
    const who = settled.name || 'That change';
    return {
        st: { ...st, saves, again: false, ed: refused(st.ed, settled.before), status: `${who} wasn't saved. What you typed is still here.`, held: 'refused', refusedDraft: st.ed.draft },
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
    return Boolean(st) && hasChanges(st.ed) && !waiting(st.saves);
}

export function cancel(st) {
    return { ...st, ed: putBack(st.ed), errors: NO_ERRORS, again: false, held: '' };
}

/** The records brought `stored`; a typed draft changed by someone else says so ("Pre-K was changed elsewhere; check before saving."). */
export function follow(st, stored, who) {
    if (!st || waiting(st.saves)) return st;
    const { ed, elsewhere } = followDraft(st.ed, stored);
    if (ed === st.ed) return st;
    return { ...st, ed, status: elsewhere ? `${who} was changed elsewhere; check before saving.` : st.status };
}

export function answerAway(saves, saved) {
    const out = settle(saves, saved);
    if (!out.settled) return { saves: out.saves, settled: null, status: '', kept: null };
    const { settled } = out;
    if (settled.ok) return { saves: out.saves, settled, status: SAVED, kept: null };
    const who = settled.name || 'That change';
    return {
        saves: out.saves,
        settled,
        status: `${who} wasn't saved. What you typed is kept; open it again to finish.`,
        kept: { draft: settled.draft, baseline: settled.before, refused: true }
    };
}
