// @ts-check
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
 *   for a refusal are shown once, by the frame, and the draft keeps what was typed. What the frame
 *   says itself of the answer (its saved line's "Saved." with Undo, a refusal, an outcome that can't
 *   be told) a screen shows once, there: its own line keeps only what the frame doesn't say
 *   (lineWords, SHOW-134, D200).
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
 *   lineWords(status, answered?)       -> what the screen's line shows of its status: never "Saved.",
 *                                         nor the refusal just answered (`answered`), which the frame
 *                                         says itself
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
 *
 * Types: written as comments the TypeScript checker reads (`npm run types`), from core/types/kvell.d.ts.
 * @typedef {{ name: string, known: Id[] }} Making a new record being made: what finds it once made (madeFrom)
 * @typedef {Edited & { refused?: boolean, making?: Making }} Kept a draft kept while the admin is away (kvellDraft's keep)
 * @typedef {{ errors?: FieldErrors | null, record?: object | null }} Checked what a screen's check gives
 * @typedef {{ check(draft: Values): Checked, change(record: object): object, about: About, prefix: string, name: string }} Redo
 *   what sends again a change finished while one waits
 * @typedef {{ check(draft: Values): Checked, change(record: object): object, about?: About, prefix?: string, name?: string, byHand?: boolean, explicit?: boolean, touchedOnly?: boolean }} FinishOptions
 * @typedef {About & { key?: string, name: string, before: Values, draft: Values, redo: Redo, isNew?: boolean, known?: Set<Id> | null }} Sent
 *   what each save finish sends carries: name, before, draft and redo from finish; key, isNew and known
 *   from the screen's `about` (known from idsOf, or null)
 * @typedef {Settled & Partial<Sent>} Answered a save answered from a pool that also holds a screen's own
 *   saves (the frame's handed-off ones, a screen's away): one finish sent carries what Sent says; a
 *   screen's own (a Remove, a file's days) only its own about, so none of Sent's fields may be there
 * @typedef {'' | 'invalid' | 'refused'} Held why changes are held unsent
 * @typedef {{ ed: Edited, errors: FieldErrors, saves: Saves, again: boolean, status: string, held: Held, refusedDraft?: Values, touched?: string[], conflicts?: string[], making?: Making }} Editor
 */
/** @import { Id, Records } from 'kvell/types' */
/** @import { Values, Edited } from 'c/kvellDraft' */
/** @import { Saves, Answer, About, Settled } from 'c/kvellSaveTracker' */
/** @import { FieldErrors } from 'c/kvellFieldErrors' */
import { edited, edit, hasChanges, refused, putBack, sameValues, kept as keptDraft, keep, letGo, showDraftsOf, follow as followDraft } from 'c/kvellDraft';
import { NO_SAVES, send, settle, waiting, waitingFor, merge, forget, madeBy, outcomeUnknown } from 'c/kvellSaveTracker';
import { NO_ERRORS, clearField, hasErrors } from 'c/kvellFieldErrors';

export { merge };

export const SAVING = 'Saving…';
export const SAVED = 'Saved.';
export const NOT_SAVED_YET = 'Not saved yet';

/**
 * What a screen's status line shows of its status (SHOW-134, D200): the answer to a save is said once,
 * by the frame ("Changed Ana Example. Saved." with Undo, or the refusal in its own words), so the line
 * never says "Saved.", nor the refusal just answered (`answered`: what that answer put on the line):
 * "Ana Example wasn't saved.", "… may not have saved. Please check before trying again.". What the
 * frame doesn't say stays: "Saving…", a change made elsewhere, another save's failure not yet dealt
 * with, "Open it again to finish.".
 * @param {string | null | undefined} status
 * @param {string | null | undefined} [answered]
 * @returns {string}
 */
export function lineWords(status, answered) {
    const said = String(status ?? '');
    if (said === SAVED) return '';
    if (said !== answered) return said;
    return said.endsWith(" wasn't saved.") || said.endsWith(' may not have saved. Please check before trying again.') ? '' : said;
}

/**
 * An answer saying the frame's Undo went through: a screen's "Saved." no longer describes the records.
 * @param {Answer | null | undefined} value
 * @returns {boolean}
 */
export function undid(value) {
    return Boolean(value?.ok && String(value.token ?? '').startsWith('undo-'));
}

/**
 * The host's answer for a call whose outcome can't be told ("That may not have saved. …").
 * @type {(saved: Answer | null | undefined) => boolean}
 */
const unknownAnswer = (saved) => outcomeUnknown(saved?.error);

/** @type {(who: string) => string} */
const elsewhereWords = (who) => `${who} was changed elsewhere. Please check it before saving.`;

/**
 * @param {Values} values
 * @returns {Editor}
 */
export function start(values) {
    return { ed: edited(values), errors: NO_ERRORS, saves: NO_SAVES, again: false, status: '', held: '' };
}

/**
 * @param {Kept} ed
 * @returns {Editor}
 */
export function resume(ed) {
    const plain = { draft: ed.draft, baseline: ed.baseline };
    const making = ed.making ? { making: ed.making } : {};
    if (!ed.refused) return { ed: plain, errors: NO_ERRORS, saves: NO_SAVES, again: false, status: '', held: '', ...making };
    return { ed: plain, errors: NO_ERRORS, saves: NO_SAVES, again: false, status: '', held: 'refused', refusedDraft: ed.draft, ...making };
}

/**
 * @param {Editor} st
 * @returns {Kept}
 */
export function keptOf(st) {
    // Every save of an editor is sent by finish, so it carries what Sent says.
    const first = /** @type {Sent | undefined} */ (waitingFor(st.saves)[0]);
    /** @type {Kept} */
    let ed = first ? { draft: st.ed.draft, baseline: first.before } : st.ed;
    // A new record still being made: what finds it once made (madeFrom), so it comes back as that
    // record, never as a second Add.
    if (first?.isNew) ed = { ...ed, making: { name: first.name, known: [...(first.known ?? [])] } };
    else if (st.making) ed = { ...ed, making: st.making };
    const held = (st.held === 'refused' && sameValues(st.ed.draft, st.refusedDraft)) || (st.conflicts ?? []).length > 0;
    return held ? { ...ed, refused: true } : ed;
}

/**
 * A kept new draft whose record was made while the admin was away: that record, found among
 * `list` as kvellSaveTracker's madeBy finds it (not known before, matching by `match`, by default
 * the name sent), or null.
 * @template {{ id: Id, name?: unknown }} R
 * @param {{ making?: Making } | null | undefined} keptEd a kept draft or an open editor (of which only `making` is read)
 * @param {readonly R[] | null | undefined} list
 * @param {(record: R) => boolean} [match]
 * @returns {R | null}
 */
export function madeFrom(keptEd, list, match) {
    // An open editor (its `making`, after a refused or unknown create) is looked up the same way.
    if (!keptEd?.making) return null;
    const { name, known } = keptEd.making;
    return madeBy(list, new Set(known), match ?? ((r) => String(r?.name ?? '').trim() === name));
}

/**
 * @param {Editor} st
 * @param {string} field
 * @param {unknown} value
 * @param {string[][]} [groups]
 * @returns {Editor}
 */
export function typed(st, field, value, groups = []) {
    const together = groups.find((g) => g.includes(field)) ?? [field];
    const touched = [...new Set([...(st.touched ?? []), ...together])];
    return { ...st, ed: edit(st.ed, field, value), errors: clearField(st.errors, field, groups), touched };
}

/**
 * @param {Editor} st
 * @param {FinishOptions} options
 * @returns {{ st: Editor, change: (object & { token: string }) | null }}
 */
export function finish(st, options) {
    const { check, change, about = {}, prefix = 'save', name = '', byHand = false, explicit = false, touchedOnly = false } = options;
    // Back to what is saved: nothing to send, and nothing wrong.
    if (!hasChanges(st.ed)) return { st: st.again || st.held || hasErrors(st.errors) || st.conflicts?.length ? { ...st, again: false, held: '', errors: NO_ERRORS, conflicts: [] } : st, change: null };
    // Fields another admin changed too and not edited here since: only a press (or an edit of that
    // field) sends them; other fields' changes go with the records' values in their place.
    const open = byHand ? [] : (st.conflicts ?? []).filter((f) => sameValues(st.ed.draft[f], st.refusedDraft?.[f]));
    const sending = open.length ? { ...st.ed.draft, ...Object.fromEntries(open.map((f) => [f, st.ed.baseline?.[f]])) } : st.ed.draft;
    if (open.length && sameValues(sending, st.ed.baseline)) return { st: { ...st, conflicts: open }, change: null };
    // Held (refused) and not edited since: only a press sends it again.
    if (!open.length && !(st.conflicts ?? []).length && !byHand && st.held === 'refused' && sameValues(st.ed.draft, st.refusedDraft)) return { st, change: null };
    const { errors, record } = check(sending);
    if (hasErrors(errors) || !record) {
        // `touchedOnly`: only the fields the admin has changed show their errors, so leaving one
        // field never marks the next one, not reached yet. Nothing is sent either way.
        const shown = touchedOnly ? Object.fromEntries(Object.entries(errors ?? {}).filter(([k]) => (st.touched ?? []).includes(k))) : errors ?? NO_ERRORS;
        // A save still waiting keeps saying so until its answer comes; otherwise nothing is saved now.
        return { st: { ...st, errors: shown, status: waiting(st.saves) ? st.status : '', held: 'invalid' }, change: null };
    }
    // One save at a time: this goes once that one is answered. A press meanwhile (Try again) is the
    // admin's choice over a field changed elsewhere too, so it isn't held back then.
    if (waiting(st.saves)) return { st: { ...st, errors: NO_ERRORS, again: true, ...(byHand ? { conflicts: [], held: '' } : {}) }, change: null };
    // A new record is made only by its press (a change finished while it is being made goes after it, above).
    if (explicit && !byHand) return { st: { ...st, errors: NO_ERRORS, held: st.held === 'invalid' ? '' : st.held }, change: null };
    const before = st.ed.baseline;
    const ed = { draft: st.ed.draft, baseline: sending };
    // What to send again for a change finished while this one waits, even once the editor has gone.
    const redo = { check, change, about, prefix, name };
    const out = send(st.saves, change(record), { ...about, name, before, draft: sending, redo }, prefix);
    if (open.length) {
        // Sent without the fields both changed: those stay held, said, until edited or Try again.
        return { st: { ...st, ed, errors: NO_ERRORS, saves: out.saves, again: false, status: elsewhereWords(name || 'It'), held: 'refused', refusedDraft: st.ed.draft, conflicts: open }, change: out.change };
    }
    return { st: { ...st, ed, errors: NO_ERRORS, saves: out.saves, again: false, status: SAVING, held: '', conflicts: [] }, change: out.change };
}

/**
 * @param {Editor} st
 * @param {Answer | null | undefined} saved
 * @param {Values | null} [stored]
 * @returns {{ st: Editor, settled: (Settled & Sent & { again: boolean }) | null }}
 */
export function answer(st, saved, stored) {
    // Every save of an editor is sent by finish, so it carries what Sent says.
    const { saves, settled } = /** @type {{ saves: Saves, settled: (Settled & Sent) | null }} */ (settle(st.saves, saved));
    if (!settled) return { st, settled: null };
    const again = st.again;
    // Saved; fields both changed and still held keep their words until resolved.
    if (settled.ok) return { st: { ...st, saves, again: false, status: st.conflicts?.length ? st.status : SAVED }, settled: { ...settled, again } };
    const who = settled.name || 'That change';
    /** @type {Edited} */
    let ed = refused(st.ed, settled.before);
    // An outcome that can't be told is never said as "wasn't saved" (SHOW-134).
    let status = unknownAnswer(saved) ? `${who} may not have saved. Please check before trying again.` : `${who} wasn't saved.`;
    /** @type {string[]} */
    let conflicts = [];
    if (stored) {
        // Refused, perhaps over someone else's change: the fields not typed take what the records
        // hold now, so a later save never writes back old values; fields both changed are said.
        const out = followDraft(ed, stored);
        // Followed from a draft, it is one.
        ed = /** @type {Edited} */ (out.ed);
        conflicts = out.conflicts;
        if (out.conflicts.length) status = `${who} was changed elsewhere, so it wasn't saved. Please check it.`;
    }
    // A new record refused, or whose outcome can't be told, may still have been made: what finds it
    // on every reload (madeFrom), so it is adopted, never offered to Add again.
    // Only when the outcome can't be told: a clear refusal made nothing (the door is all or nothing),
    // so a same-named record someone else makes later is theirs, never adopted (D93).
    const making = settled.isNew && unknownAnswer(saved) ? { name: settled.name, known: [...(settled.known ?? [])] } : st.making;
    return {
        st: { ...st, saves, again: false, ed, status, held: 'refused', refusedDraft: ed.draft, conflicts, making },
        settled: { ...settled, again: false }
    };
}

/**
 * @param {Editor | null | undefined} st
 * @returns {boolean}
 */
export function isWaiting(st) {
    // Boolean(st) checked there is one (it doesn't narrow).
    return Boolean(st) && waiting(/** @type {Editor} */ (st).saves);
}

/**
 * @param {{ held?: Held } | null | undefined} st an editor (of which only `held` is read)
 * @returns {Held}
 */
export function heldReason(st) {
    return st?.held ?? '';
}

/**
 * @param {Editor | null | undefined} st
 * @returns {boolean}
 */
export function notSaved(st) {
    // Boolean(st) checked there is one (it doesn't narrow).
    return Boolean(st) && hasChanges(/** @type {Editor} */ (st).ed);
}

/**
 * @param {Editor} st
 * @returns {Editor}
 */
export function cancel(st) {
    return { ...st, ed: putBack(st.ed), errors: NO_ERRORS, again: false, held: '', conflicts: [] };
}

/**
 * The records brought `stored`. Untyped fields follow (an Undo too, which clears "Saved."); a typed
 * draft changed by someone else says so ("Pre-K was changed elsewhere. Please check it before saving."), and
 * when they changed a field typed here too it is held: nothing is sent until the admin edits it
 * again or presses Try again (D93).
 * @template {Editor | null | undefined} S
 * @param {S} st
 * @param {Values} stored
 * @param {string} who
 * @returns {S}
 */
export function follow(st, stored, who) {
    if (!st || waiting(st.saves)) return st;
    // Followed from a draft, it is one.
    const { ed, elsewhere, conflicts } = /** @type {{ ed: Edited, elsewhere: boolean, conflicts: string[] }} */ (followDraft(st.ed, stored));
    if (ed === st.ed) return st;
    if (conflicts.length) {
        const all = [...new Set([...(st.conflicts ?? []), ...conflicts])];
        return { ...st, ed, status: elsewhereWords(who), held: 'refused', refusedDraft: ed.draft, conflicts: all };
    }
    return { ...st, ed, status: elsewhere ? elsewhereWords(who) : '' };
}

/**
 * @param {Saves | null | undefined} saves
 * @param {Answer | null | undefined} saved
 * @returns {{ saves: Saves, settled: Answered | null, status: string, kept: Partial<Kept> | null, change: (object & { token: string }) | null }}
 *   `kept` has a draft and baseline only for a save finish sent
 */
export function answerAway(saves, saved) {
    // The pool may hold a screen's own saves as well as those finish sent, so what settles is
    // Answered: Sent's fields, each perhaps missing (the cast).
    const out = /** @type {{ saves: Saves, settled: Answered | null }} */ (settle(saves, saved));
    if (!out.settled) return { saves: out.saves, settled: null, status: '', kept: null, change: null };
    const { settled } = out;
    // A change finished after this one, kept when its editor went.
    // What is kept under an editor's key is its draft (kvellDraft's keep).
    const later = settled.key ? /** @type {Kept | null} */ (keptDraft(settled.key)) : null;
    const who = settled.name || 'That change';
    if (!settled.ok) {
        return {
            saves: out.saves,
            settled,
            status: unknownAnswer(saved) ? `${who} may not have saved. Open it again to check.` : `${who} wasn't saved. Open it again to finish.`,
            // isNew comes only in an editor's about, which finish sends with its name (the cast).
            kept: { draft: later?.draft ?? settled.draft, baseline: settled.before, refused: true, ...(settled.isNew && unknownAnswer(saved) ? { making: { name: /** @type {string} */ (settled.name), known: [...(settled.known ?? [])] } } : {}) },
            change: null
        };
    }
    if (!later || sameValues(later.draft, settled.draft)) {
        // A draft was found under the key, so there is one.
        if (later) letGo(/** @type {string} */ (settled.key));
        return { saves: out.saves, settled, status: SAVED, kept: null, change: null };
    }
    const laterWords = `Your last change to ${who} isn't saved yet. Open it again to finish.`;
    // A new record's later change waits for the screen to find the record it made.
    if (settled.isNew || !settled.redo) return { saves: out.saves, settled, status: laterWords, kept: null, change: null };
    // It has a redo, so finish sent it, with its draft (the cast).
    const next = finish(resume({ draft: later.draft, baseline: /** @type {Values} */ (settled.draft) }), { ...settled.redo, byHand: true });
    if (!next.change) {
        // A later draft was found under the key, so there is one; it has a redo, so finish sent it,
        // with its draft (the casts).
        keep(/** @type {string} */ (settled.key), { draft: later.draft, baseline: /** @type {Values} */ (settled.draft) });
        return { saves: out.saves, settled, status: laterWords, kept: null, change: null };
    }
    // A later draft was found under the key, so there is one.
    letGo(/** @type {string} */ (settled.key));
    return { saves: merge(out.saves, next.st.saves), settled, status: SAVING, kept: null, change: next.change };
}

// ---------- saves that outlive their screen ----------

/**
 * A screen that goes while saves wait hands them to the frame (handOff), which hears every answer
 * (frameHeard), so nothing waiting is lost with the screen: "Saved." sends a change kept after it;
 * a refusal keeps the draft as typed, marked refused, to open again. A screen shown again takes back
 * its own (takeOrphans). They last as long as the tab.
 * @type {Saves}
 */
let orphans = NO_SAVES;

/** @param {Saves | null | undefined} saves */
export function handOff(saves) {
    orphans = merge(orphans, saves);
}

/**
 * The saves handed off whose `about.key` passes `matchKey`, taken back from the frame.
 * @param {(key: string) => boolean} matchKey
 * @returns {Saves}
 */
export function takeOrphans(matchKey) {
    // A save finish sent carries its screen's key, text or missing; a screen's own carries none, so
    // it reads as '' (both casts: Partial<Sent> says just that).
    const mine = forget(orphans, (about) => !matchKey(/** @type {Partial<Sent>} */ (about)?.key ?? ''));
    orphans = forget(orphans, (about) => matchKey(/** @type {Partial<Sent>} */ (about)?.key ?? ''));
    return mine;
}

/**
 * The frame heard an answer: { change } to dispatch for a change kept after a handed-off save, or null when it isn't one of theirs.
 * @param {Answer | null | undefined} saved
 * @returns {{ change: (object & { token: string }) | null, status: string } | null}
 */
export function frameHeard(saved) {
    const out = answerAway(orphans, saved);
    if (!out.settled) return null;
    orphans = out.saves;
    // A save with a key is one finish sent (a screen's own carries none), so what is kept has its
    // draft and baseline (the cast).
    if (out.kept && out.settled.key) keep(out.settled.key, /** @type {Kept} */ (out.kept));
    return { change: out.change, status: out.status };
}

/** Every handed-off save forgotten (a test's fresh start). */
export function forgetOrphans() {
    orphans = NO_SAVES;
}

// ---------- the latest records the frame holds ----------

/**
 * The frame notes the records it holds on every change (noteRecords), so a change sent after its screen has gone is planned against them (latestRecords).
 * @type {Records | undefined}
 */
let latest;

/** @param {Records | undefined} data */
export function noteRecords(data) {
    latest = data;
}

/** @returns {Records | undefined} */
export function latestRecords() {
    return latest;
}

/**
 * A location's records are about to show (SHOW-137), whatever was shown last, even by a Kvell since
 * closed: when that was another, its kept drafts are set aside, and nothing the frame held for it
 * stands any more. Words its screens left are still said.
 * @param {string | null | undefined} id
 */
export function showLocation(id) {
    if (!showDraftsOf(id)) return;
    orphans = NO_SAVES;
    latest = undefined;
}

// ---------- words a screen leaves for the frame as it goes ----------

/** @type {string[]} */
let frameNotes = [];

/**
 * A screen going says something the admin must hear (a Send not made): the frame says it next.
 * @param {string | null | undefined} text
 */
export function tellFrame(text) {
    if (text) frameNotes = [...frameNotes, text];
}

/**
 * What screens that went left to say, taken by the frame.
 * @returns {string[]}
 */
export function takeFrameNotes() {
    const notes = frameNotes;
    frameNotes = [];
    return notes;
}
