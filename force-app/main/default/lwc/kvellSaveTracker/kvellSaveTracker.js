/**
 * The saves a screen has sent and is waiting on, the same way on every editing screen. Each change
 * goes with a token of its own; only the answer carrying that token settles it, however many records
 * arrive meanwhile (HIST-3, D93). A refusal is worded once, here, and the record a save created is
 * found the same way everywhere: of its kind, not there before the save, matching what was sent.
 *
 * The saves waiting are a plain value, never changed in place, so a screen keeps them in a field
 * and redraws when they change:
 *
 *   NO_SAVES                            -> nothing waiting
 *   send(saves, change, about, prefix)  -> { saves, change }: `change` with its own token, to dispatch
 *                                          as `save` { change }; `about` is whatever the screen needs
 *                                          back when it is answered (what was sent, the ids known before)
 *   settle(saves, answer)               -> { saves, settled }: `answer` is the frame's `saved`
 *                                          { token, ok, error, said }; `settled` is null unless it
 *                                          answers one of these saves, else { ...about, token, ok,
 *                                          why, said } (`why`: Salesforce's words, '' when saved)
 *   waiting(saves, match?)              -> a save is waiting (one whose `about` matches, when given)
 *   waitingFor(saves, match?)           -> the `about` of each save waiting (that matches)
 *   forget(saves, match)                -> those saves no longer waited for
 *   merge(saves, other)                 -> both waited for (an editor closed hands its saves to
 *                                          the screen, which still answers them)
 *   aboutFor(saves, answer)             -> the `about` of the save `answer` answers, before settling
 *                                          it, or null
 *   reasonOf(error)                     -> Salesforce's words without their closing stop
 *   outcomeUnknown(error)               -> the answer says nobody can tell whether it was done
 *   failedWords(lead, error)            -> "<lead>: <Salesforce's words>."; an unknown outcome's own
 *                                          words alone, which a lead ("wasn't saved") would contradict
 *   notSavedWords(name, error)          -> "Pre-K wasn't saved: <Salesforce's words>.", the same way
 *   idsOf(list)                         -> the ids there before a save, for madeBy
 *   madeBy(list, known, match)          -> the record a save created: not in `known`, matching
 *
 * `match` is a function of `about`, or an object whose every key `about` must equal.
 * Plain JavaScript with no Salesforce import.
 */

let tokens = 0; // every save's own token, across every screen in the tab

export const NO_SAVES = Object.freeze({ waiting: Object.freeze([]) });

const matches = (match) => {
    if (!match) return () => true;
    if (typeof match === 'function') return match;
    return (about) => Object.entries(match).every(([k, v]) => about?.[k] === v);
};

export function send(saves, change, about = {}, prefix = 'save') {
    const token = `${prefix}-${++tokens}`;
    return {
        saves: { waiting: [...(saves?.waiting ?? []), { token, about }] },
        change: { ...change, token }
    };
}

export function settle(saves, answer) {
    const list = saves?.waiting ?? [];
    const found = answer?.token ? list.find((s) => s.token === answer.token) : null;
    if (!found) return { saves: saves ?? NO_SAVES, settled: null };
    const ok = answer.ok === true;
    return {
        saves: { waiting: list.filter((s) => s !== found) },
        settled: { ...found.about, token: found.token, ok, why: ok ? '' : reasonOf(answer.error), said: answer.said ?? null }
    };
}

export function waiting(saves, match) {
    return (saves?.waiting ?? []).some((s) => matches(match)(s.about));
}

export function waitingFor(saves, match) {
    return (saves?.waiting ?? []).filter((s) => matches(match)(s.about)).map((s) => s.about);
}

export function forget(saves, match) {
    const keep = (saves?.waiting ?? []).filter((s) => !matches(match)(s.about));
    return keep.length ? { waiting: keep } : NO_SAVES;
}

export function merge(saves, other) {
    const list = [...(saves?.waiting ?? []), ...(other?.waiting ?? [])];
    return list.length ? { waiting: list } : NO_SAVES;
}

export function aboutFor(saves, answer) {
    return (saves?.waiting ?? []).find((s) => answer?.token && s.token === answer.token)?.about ?? null;
}

/** Salesforce's own words for a refusal, without their closing full stop. */
export function reasonOf(error) {
    const words = typeof error === 'string' ? error.trim().replace(/[.!]+$/, '') : '';
    return words || 'please try again';
}

/** The frame's words for a change nobody can tell was done ("That may not have saved. …"). */
export function outcomeUnknown(error) {
    return /^That may not have (saved|been sent)/.test(String(error ?? ''));
}

/** "<lead>: <why>."; an unknown outcome is said alone, never as not done (SHOW-134). */
export function failedWords(lead, error) {
    return outcomeUnknown(error) ? `${reasonOf(error)}.` : `${lead}: ${reasonOf(error)}.`;
}

/** "Pre-K wasn't saved: <why>." */
export function notSavedWords(name, error) {
    return failedWords(`${name} wasn't saved`, error);
}

export function idsOf(list) {
    return new Set((list ?? []).map((r) => r.id));
}

/** The record a save created: one not known before it that matches (`match` a function of the record). */
export function madeBy(list, known, match = () => true) {
    return (list ?? []).find((r) => !known?.has(r.id) && match(r)) ?? null;
}
