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
 * editing } }), changed only through `inSlot`; every editor shares `away` and the status line. A slot's
 * keys start as the screen's own (`arrive`'s `mine`), so its saves come back when the screen does.
 *
 * With slots, the one status line speaks for every editor (SHOW-134, honest saves): "Saved." never
 * stands while something isn't. While any editor's save waits it says "Saving…"; an editor's failure
 * (refused, or not known to have saved) comes back in place of "Saved." until that editor saves or is
 * dealt with (cancelled, opened again). Other words the screen says about what just happened stand. A
 * `quiet` session (its editors show their own status, the line being only the screen's note) stays
 * blank while nothing is said, but for a closed editor's failure. A session without slots says what
 * the last call said, as it always has.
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
 *   hear (above), with slots     -> the answer goes to whichever editor's save it is: the first
 *                                   editor, a slot's (`slot` in the result names which), or one away;
 *                                   `stored(key)` gives that editor's record
 *   slot(s, name)                -> the session as the editor in slot `name` sees it, to read
 *   inSlot(s, name, call)        -> `call(view)` changes the editor in slot `name` with the calls
 *                                   above (open, type, save, cancel…), in one go, and its answer comes
 *                                   back with the session as a whole in place of the view
 *   withAway(s, saves)           -> for a screen that hands saves away itself: they are the session's
 *   sayDone(s, words)            -> the screen's own words for a save done, standing as "Saved." does
 *   forgetFailed(s, key)         -> a closed editor's failure is over (sent after all, or found saved)
 *   hearAway(s, saved)           -> for a screen that keeps drafts itself: the answer to a save
 *                                   handed away, its draft to keep given back (`kept`), not kept
 *   withActions(s, saves)        -> the screen's own sends not yet answered, counted by the line
 *   failedAway(s, key, words)    -> the refused editor under `key` closed: not saved for the line
 *                                   until its record is opened again
 *   moved(s, from, to, words?)   -> a closed record's failure follows it to its new key once made,
 *                                   in the screen's words(old) when given
 *
 * Plain JavaScript with no Salesforce import.
 */
import { SAVING, SAVED, start, resume, keptOf, typed, finish, answer, answerAway, merge, follow as followEditor, cancel as cancelEditor, isWaiting, notSaved, heldReason, handOff, takeOrphans, undid } from 'c/kvellAutosave';
import { keep, kept as keptDraft, letGo } from 'c/kvellDraft';
import { NO_SAVES, forget, waiting, waitingFor } from 'c/kvellSaveTracker';

export const NO_SESSION = Object.freeze({ key: '', editing: null, away: NO_SAVES, status: '' });

const slotted = (s) => Object.keys(s.slots ?? {}).length > 0;

/**
 * The status line with slots. Words the screen has just said about what happened (a refusal, "Moving
 * …", "Still saving…") stand; but "Saved." (or nothing) never stands while a save waits ("Saving…"),
 * the screen's own sends included, or an editor's failure isn't dealt with (its words).
 */
function line(s, said) {
    if (!slotted(s)) return said;
    // The screen's own words for a save done (sayDone) are "Saved." in its words, and wait as it does.
    const done = said === SAVED || (Boolean(said) && said === s.done);
    if (said && said !== SAVING && !done) return said;
    // A quiet session's editors show their own status: with nothing said, its line is only a closed
    // editor's failure.
    if (!said && s.quiet) return s.failed?.length ? s.failed.at(-1).status : said;
    const editors = [s.editing, ...Object.values(s.slots).map((x) => x.editing)].filter(Boolean);
    if (waiting(s.away) || waiting(s.actions ?? NO_SAVES) || editors.some(isWaiting)) return SAVING;
    const failed = editors.find((e) => heldReason(e) === 'refused');
    if (failed) return failed.status;
    if (s.failed?.length) return s.failed.at(-1).status;
    return said;
}
/**
 * With slots, `status` is the line shown and `said` the words last said: a status that differs from
 * the line last shown is new words; the same is the line carried forward, which says nothing new, so
 * a failure's words never outlive it. A closed editor's failure is dealt with once an editor is open
 * on its record again (its words go too).
 */
function shown(s) {
    if (!slotted(s)) return s;
    let said = s.status !== s.shownAs ? s.status : s.said ?? s.status;
    // "Saved." after the screen's own words for a save done says nothing more: those words stay.
    if (said === SAVED && s.done && s.said === s.done) said = s.done;
    const open = new Set([s.key, ...Object.values(s.slots).map((x) => x.key)].filter(Boolean));
    const dealt = (s.failed ?? []).filter((f) => open.has(f.key));
    if (dealt.some((f) => f.status === said)) said = '';
    const now = dealt.length ? { ...s, failed: s.failed.filter((f) => !open.has(f.key)) } : s;
    const status = line(now, said);
    return { ...now, said, status, shownAs: status };
}

export function say(s, status) {
    return shown({ ...s, status });
}

/**
 * With slots: the screen's own words for a save done ("Saved: Ana Example, Mon, Dec 7."), which the
 * line treats as "Saved.": "Saving…" or a failure stands in their place while something isn't saved,
 * and they come back once nothing waits or failed.
 */
export function sayDone(s, words) {
    return shown({ ...s, status: words, done: words });
}

/** With slots: a closed editor's failure under `key` is over (what wasn't saved has been sent or found saved). */
export function forgetFailed(s, key) {
    return shown({ ...s, failed: (s.failed ?? []).filter((f) => f.key !== key) });
}

/** With slots: the saves of editors closed while they waited, set by a screen that handles them itself; the line counts them. */
export function withAway(s, saves) {
    return shown({ ...s, away: saves });
}

/** With slots: the screen's own sends (a Move, a Remove) not yet answered; the line counts them as waiting. */
export function withActions(s, saves) {
    return shown({ ...s, actions: saves });
}

/**
 * The editor open under `key`, refused, closed (its draft kept by the screen): not saved for the line,
 * in `words`, until its record is opened again.
 */
export function failedAway(s, key, words) {
    // A save of it still waiting is handed away, so its answer is still heard.
    const editor = s.key === key ? s.editing : Object.values(s.slots ?? {}).find((x) => x.key === key)?.editing;
    const away = isWaiting(editor) ? merge(s.away, editor.saves) : s.away;
    const slots = Object.fromEntries(Object.entries(s.slots ?? {}).map(([n, x]) => [n, x.key === key ? { key: '', editing: null } : x]));
    const closed = s.key === key ? { ...s, key: '', editing: null, slots } : { ...s, slots };
    return shown({ ...closed, away, failed: [...(s.failed ?? []).filter((f) => f.key !== key), { key, status: words }] });
}

/**
 * A closed editor's record made under a new key (a new one that arrived): its failure moves with it;
 * `words(old)`, when given, gives the screen's own words for it.
 */
export function moved(s, from, to, words = (w) => w) {
    const was = (s.failed ?? []).find((f) => f.key === from);
    if (!was) return s;
    const now = { ...s, failed: s.failed.map((f) => (f === was ? { ...f, key: to, status: words(f.status) } : f)) };
    return shown(s.said === was.status ? { ...now, status: words(was.status) } : now);
}

export function arrive(s, mine) {
    const matches = typeof mine === 'function' ? mine : (key) => key.startsWith(mine);
    return { ...s, away: merge(s.away, takeOrphans(matches)), mine };
}

export function leave(s) {
    const editors = [s, ...Object.values(s.slots ?? {})];
    for (const e of editors) if (notSaved(e.editing)) keep(e.key, keptOf(e.editing));
    handOff(editors.reduce((away, e) => merge(away, e.editing?.saves), s.away));
    return { ...s, away: NO_SAVES };
}

export function open(s, key, draft, made) {
    const { mine } = s;
    if (s.inSlot && mine && !(typeof mine === 'function' ? mine(key) : key.startsWith(mine))) {
        throw new Error(`A slot's editor keeps the screen's keys${typeof mine === 'string' ? ` (${mine}…)` : ''}, so its saves come back with the screen: ${key}`);
    }
    const out = openEditor({ ...s, failed: (s.failed ?? []).filter((f) => f.key !== key) }, key, draft, made); // opened again: dealt with
    return { ...out, session: shown(out.session) };
}

function openEditor(s, key, draft, made) {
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
        return { session: { ...s, key, editing, away: forget(away, { key }), status: SAVING }, kept: null, waiting: true, adopted: null };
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
    if (isWaiting(s.editing)) return { session: shown({ ...s, away: merge(s.away, s.editing.saves), editing: { ...s.editing, saves: NO_SAVES } }), kept: false };
    return { session: s, kept: notSaved(s.editing) };
}

export function close(s) {
    const away = isWaiting(s.editing) ? merge(s.away, s.editing.saves) : s.away;
    return shown({ ...s, key: '', editing: null, away });
}

export function discard(s) {
    return shown({ ...s, key: '', editing: null });
}

export function rekey(s, key, editing, { keepDraft = false } = {}) {
    if (!keepDraft) letGo(s.key);
    return shown({ ...s, key, editing });
}

export function type(s, field, value, groups) {
    return shown({ ...s, editing: typed(s.editing, field, value, groups) });
}

export function save(s, options) {
    if (!s.editing) return { session: s, change: null };
    const { st, change } = finish(s.editing, options);
    // "Saving…", or nothing once an edit can't be saved (a "Saved." from before no longer holds).
    const status = change || st.held === 'invalid' ? st.status : s.status;
    return { session: shown({ ...s, editing: st, status }), change };
}

/**
 * The answer to a save handed away (its editor closed while it waited), for a screen that keeps that
 * draft itself: { session, settled, change, kept, status } as answerAway's, `status` being what this
 * answer says and the session's line what it shows; `settled` null when the answer isn't to one of them.
 */
export function hearAway(s, saved) {
    const gone = answerAway(s.away, saved);
    if (!gone.settled) return { session: s, settled: null, change: null, kept: null, status: null };
    const failed = (s.failed ?? []).filter((f) => f.key !== gone.settled.key);
    // Refused, or saved with a later change kept and not sent: not saved, for the line.
    if (gone.status !== SAVED && gone.status !== SAVING) failed.push({ key: gone.settled.key, status: gone.status });
    return { session: shown({ ...s, away: gone.saves, status: gone.status, failed }), settled: gone.settled, change: gone.change, kept: gone.kept, status: gone.status };
}

export function hear(s, saved, stored) {
    // An Undo makes "Saved." stale: it no longer describes the records.
    const now = undid(saved) && s.status === SAVED ? { ...s, status: '' } : s;
    const record = (key) => (typeof stored === 'function' ? stored(key) : stored);
    const gone = hearAway(now, saved);
    if (gone.settled) {
        if (gone.kept) keep(gone.settled.key, gone.kept);
        return { session: gone.session, settled: gone.settled, away: true, change: gone.change, slot: null };
    }
    if (now.editing) {
        const { st, settled } = answer(now.editing, saved, record(now.key));
        if (settled) return { session: shown({ ...now, editing: st, status: st.status }), settled, away: false, change: null, slot: null };
    }
    for (const [name, own] of Object.entries(now.slots ?? {})) {
        if (!own.editing) continue;
        const { st, settled } = answer(own.editing, saved, record(own.key));
        if (settled) return { session: shown({ ...now, slots: { ...now.slots, [name]: { ...own, editing: st } }, status: st.status }), settled, away: false, change: null, slot: name };
    }
    return { session: now, settled: null, away: false, change: null, slot: null };
}

export function follow(s, stored, who) {
    if (!s.editing || !stored) return s;
    const editing = followEditor(s.editing, stored, who);
    return editing === s.editing ? s : shown({ ...s, editing, status: editing.status });
}

export function cancel(s) {
    letGo(s.key);
    return shown({ ...s, editing: cancelEditor(s.editing), status: '' });
}

export function slot(s, name) {
    const own = s.slots?.[name];
    return { ...s, key: own?.key ?? '', editing: own?.editing ?? null };
}

export function inSlot(s, name, call) {
    const own = s.slots?.[name];
    const { slots, ...shared } = s;
    const out = call({ ...shared, key: own?.key ?? '', editing: own?.editing ?? null, inSlot: true });
    const isSession = out && 'editing' in out && 'away' in out;
    const { inSlot: ignore, key, editing, ...after } = isSession ? out : out.session; // eslint-disable-line no-unused-vars
    const whole = shown({ ...after, key: s.key, editing: s.editing, slots: { ...slots, [name]: { key, editing } } });
    return isSession ? whole : { ...out, session: whole };
}
