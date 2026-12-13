/**
 * One editing screen's editor session (SHOW-134): the open editor (kvellAutosave), the saves of
 * editors closed while they waited, and the screen's status line, kept together so every screen
 * opens, puts away, closes, hears answers and leaves the same way. A session is a plain value,
 * never changed in place:
 *
 *   { key, editing, away, status, slots? }
 *
 * `key` is where the open editor's draft is kept (kvellDraft's keep), '' with none open; `editing`
 * the open editor (null with none); `away` the saves of editors closed while they waited, still
 * answered here; `status` the status line's words. A screen with more than one editor open at once
 * (a teacher and one of their blocks) keeps each other one in a named slot (`slots`: { name: { key,
 * editing } }); every editor shares `away` and the status line.
 *
 *   arrive(s, mine)              -> the screen is shown: its saves handed to the frame when it last
 *                                   went (keys starting with `mine`, or passing it as a test) come
 *                                   back, so an editor opened again takes its save back rather than
 *                                   send it twice
 *   leave(s)                     -> the screen goes: a draft not saved is kept, saves still waiting
 *                                   go to the frame, which answers them
 *   open(s, key, draft, made?)   -> { session, kept, waiting, adopted }: the editor for `key`. Its
 *                                   save still waiting comes back to it (`waiting`); else a kept draft
 *                                   comes back (`kept`); else `draft`, nothing changed. `made(kept)`
 *                                   finds the record a kept new draft made while the admin was away:
 *                                   { key, ed } to open instead (`adopted`, with `kept` null), never
 *                                   a second Add. Put the editor open before away first (its saves
 *                                   still waiting go to `away` either way).
 *   putAway(s)                   -> { session, kept }: the open editor goes (once the screen has
 *                                   sent what it can): a draft not saved is kept for when it opens
 *                                   again (`kept`: say so), a save still waiting moves to `away`
 *   close(s)                     -> no editor open; a save still waiting moves to `away`
 *   discard(s)                   -> no editor open, its record gone (removed): nothing it waits
 *                                   for is said, and a draft kept for it stays unless the screen
 *                                   lets it go
 *   rekey(s, key, editing, { keepDraft }?)
 *                                -> the open editor now changes another record (a new one, made);
 *                                   the draft kept for the old key goes, unless `keepDraft`
 *   type(s, field, value, groups?) -> one field typed (kvellAutosave's typed)
 *   save(s, options)             -> { session, change }: kvellAutosave's finish; the status says
 *                                   "Saving…" once sent, and stops saying "Saved." once an edit can't
 *                                   be saved. Dispatch `change` when there is one
 *   hear(s, saved, stored?)      -> { session, settled, away, change }: an answer to a save. An
 *                                   Undo makes "Saved." stale; the answer to a closed editor's save
 *                                   is said (`away`; a refusal keeps what was typed, `change` is a
 *                                   change kept after it, to dispatch); the open editor's is settled,
 *                                   `stored()` giving its record as the records now hold it
 *   follow(s, stored, who)       -> the records brought the open record: untyped fields follow,
 *                                   a change made elsewhere is said (kvellAutosave's follow)
 *   cancel(s)                    -> back to what is saved, the kept draft let go (a new record has
 *                                   nothing saved to go back to: the screen closes it instead)
 *   say(s, status)               -> the status line says `status`
 *   slot(s, name)                -> the session as the editor in slot `name` sees it: every call
 *                                   above works on it; put it back with `put` before any other call
 *   put(s, name, view)           -> `view` (from slot(s, name), after calls) back in its slot, its
 *                                   waiting saves and status line shared again
 *
 * Plain JavaScript with no Salesforce import.
 */
import { SAVING, SAVED, start, resume, keptOf, typed, finish, answer, answerAway, merge, follow as followEditor, cancel as cancelEditor, isWaiting, notSaved, handOff, takeOrphans, undid } from 'c/kvellAutosave';
import { keep, kept as keptDraft, letGo } from 'c/kvellDraft';
import { NO_SAVES, forget, waiting, waitingFor } from 'c/kvellSaveTracker';

export const NO_SESSION = Object.freeze({ key: '', editing: null, away: NO_SAVES, status: '' });

export function say(s, status) {
    return { ...s, status };
}

export function arrive(s, mine) {
    const matches = typeof mine === 'function' ? mine : (key) => key.startsWith(mine);
    return { ...s, away: merge(s.away, takeOrphans(matches)) };
}

export function leave(s) {
    const editors = [s, ...Object.values(s.slots ?? {})];
    for (const e of editors) if (notSaved(e.editing)) keep(e.key, keptOf(e.editing));
    handOff(editors.reduce((away, e) => merge(away, e.editing?.saves), s.away));
    return { ...s, away: NO_SAVES };
}

export function open(s, key, draft, made) {
    const kept = keptDraft(key);
    // The editor open before, if the screen didn't put it away: its saves waiting are still answered.
    const away = merge(s.away, s.editing?.saves);
    // Its save still waiting (from before it was closed): the editor takes it back, so it is
    // answered here and nothing is sent twice; a change kept after it goes once it is answered.
    const mine = forget(away, (about) => about.key !== key);
    if (waiting(mine)) {
        letGo(key);
        const last = waitingFor(mine).at(-1);
        const ed = { draft: kept?.draft ?? last.draft, baseline: last.draft };
        const editing = { ...start(draft), ed, saves: mine, again: true, status: SAVING };
        return { session: { key, editing, away: forget(away, { key }), status: SAVING }, kept: null, waiting: true, adopted: null };
    }
    // A new one being made when the admin left, made since: it comes back as that record.
    const adopted = kept?.making && made ? made(kept) : null;
    if (adopted) {
        letGo(key);
        return { session: { ...s, key: adopted.key, editing: resume(adopted.ed), away, status: '' }, kept: null, waiting: false, adopted };
    }
    return { session: { ...s, key, editing: kept ? resume(kept) : start(draft), away, status: '' }, kept: kept ?? null, waiting: false, adopted: null };
}

export function putAway(s) {
    if (!s.editing) return { session: s, kept: false };
    if (notSaved(s.editing)) keep(s.key, keptOf(s.editing));
    else letGo(s.key);
    // A save still waiting is answered by the screen, which says its answer and sends a change kept
    // after it, whether the editor closed or another one was chosen.
    if (isWaiting(s.editing)) return { session: { ...s, away: merge(s.away, s.editing.saves), editing: { ...s.editing, saves: NO_SAVES } }, kept: false };
    return { session: s, kept: notSaved(s.editing) };
}

export function close(s) {
    const away = isWaiting(s.editing) ? merge(s.away, s.editing.saves) : s.away;
    return { ...s, key: '', editing: null, away };
}

export function discard(s) {
    return { ...s, key: '', editing: null };
}

export function rekey(s, key, editing, { keepDraft = false } = {}) {
    if (!keepDraft) letGo(s.key);
    return { ...s, key, editing };
}

export function type(s, field, value, groups) {
    return { ...s, editing: typed(s.editing, field, value, groups) };
}

export function save(s, options) {
    if (!s.editing) return { session: s, change: null };
    const { st, change } = finish(s.editing, options);
    // "Saving…", or nothing once an edit can't be saved (a "Saved." from before no longer holds).
    const status = change || st.held === 'invalid' ? st.status : s.status;
    return { session: { ...s, editing: st, status }, change };
}

export function hear(s, saved, stored) {
    // An Undo makes "Saved." stale: it no longer describes the records.
    const now = undid(saved) && s.status === SAVED ? { ...s, status: '' } : s;
    const gone = answerAway(now.away, saved);
    if (gone.settled) {
        if (gone.kept) keep(gone.settled.key, gone.kept);
        return { session: { ...now, away: gone.saves, status: gone.status }, settled: gone.settled, away: true, change: gone.change };
    }
    if (!now.editing) return { session: now, settled: null, away: false, change: null };
    const { st, settled } = answer(now.editing, saved, typeof stored === 'function' ? stored() : stored);
    if (!settled) return { session: now, settled: null, away: false, change: null };
    return { session: { ...now, editing: st, status: st.status }, settled, away: false, change: null };
}

export function follow(s, stored, who) {
    if (!s.editing || !stored) return s;
    const editing = followEditor(s.editing, stored, who);
    return editing === s.editing ? s : { ...s, editing, status: editing.status };
}

export function cancel(s) {
    letGo(s.key);
    return { ...s, editing: cancelEditor(s.editing), status: '' };
}

export function slot(s, name) {
    const own = s.slots?.[name];
    return { ...s, key: own?.key ?? '', editing: own?.editing ?? null };
}

export function put(s, name, view) {
    return { ...view, key: s.key, editing: s.editing, slots: { ...s.slots, [name]: { key: view.key, editing: view.editing } } };
}
