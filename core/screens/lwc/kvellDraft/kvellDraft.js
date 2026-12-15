// @ts-check
/**
 * One edited draft, the way every editing screen keeps it (D108): what the admin has typed (`draft`)
 * and what is saved, or sent to be saved (`baseline`). Autosave builds on it: a change the admin
 * finishes is sent when the draft differs from its baseline and can be saved, and the baseline
 * then moves to what was sent; a refusal puts the baseline back, so the draft shows as not saved.
 *
 * An edited draft is a plain value { draft, baseline }, never changed in place, so a screen keeps
 * it in a field and redraws when it changes. Values are compared as the admin sees them: text
 * trimmed, a list in any order, blank and missing alike.
 *
 * Plain JavaScript with no Salesforce import.
 *
 *   edited(values)                  -> a draft with nothing changed
 *   hasChanges(ed)                  -> the draft differs from its baseline
 *   changedFields(ed)               -> the fields that differ, in the draft's order
 *   edit(ed, field, value)          -> the draft with one field changed
 *   sent(ed)                        -> { ed, before }: the baseline moves to the draft; `before` is the
 *                                      baseline to put back if the save is refused
 *   refused(ed, before)             -> the baseline put back, so what was sent shows as not saved
 *   putBack(ed)                     -> the draft as saved (Cancel)
 *   follow(ed, stored)              -> { ed, elsewhere, conflicts }: the records brought `stored`; fields
 *                                      not typed in follow them, typed ones stay, `elsewhere` says that
 *                                      a typed draft was changed by someone else (TEACH-4, ROOMS-3), and
 *                                      `conflicts` names the fields both changed, to different values
 *   droppedWords({ name, isNew, kind }) -> what is said when typed changes go
 *   sameValues(a, b)                -> two values (or two drafts) hold the same thing
 *
 * Drafts kept while the admin is away (D108: leaving a screen never loses what was typed):
 *   keep(key, ed), kept(key), letGo(key), keptKeys(prefix), forgetKept()
 * A screen keeps a draft that isn't saved when it goes, and takes it back when it shows the same
 * record again. They last as long as the tab; nothing is stored anywhere else.
 *
 * Types: written as comments the TypeScript checker reads (`npm run types`).
 * @typedef {Readonly<Record<string, unknown>>} Values a record's fields as the admin edits them
 * @typedef {{ draft: Values, baseline: Values }} Edited
 */

/** @type {(v: unknown) => boolean} */
const blank = (v) => v === null || v === undefined || v === '';

/**
 * One value as the admin sees it: text trimmed, blank alike, a list in any order.
 * @param {unknown} value
 * @returns {string}
 */
function norm(value) {
    if (blank(value)) return '';
    if (typeof value === 'string') return value.trim();
    if (Array.isArray(value)) return JSON.stringify(value.map(norm).sort());
    if (typeof value === 'object') {
        // A draft's values are form text or records (blank took null), so an object here is a record whose fields can be read.
        return JSON.stringify(Object.keys(/** @type {Record<string, unknown>} */ (value)).sort().filter((k) => !blank(/** @type {Record<string, unknown>} */ (value)[k])).map((k) => [k, norm(/** @type {Record<string, unknown>} */ (value)[k])]));
    }
    return String(value);
}

/**
 * Two values (or two whole drafts) hold the same thing.
 * @param {unknown} a
 * @param {unknown} b
 * @returns {boolean}
 */
export function sameValues(a, b) {
    return norm(a) === norm(b);
}

/**
 * @param {Values} values
 * @returns {Edited}
 */
export function edited(values) {
    return { draft: values, baseline: values };
}

/**
 * @param {Edited | null | undefined} ed
 * @returns {boolean}
 */
export function hasChanges(ed) {
    // Boolean() doesn't tell the checker ed is there; the && does, at run time.
    return Boolean(ed?.draft) && !sameValues(/** @type {Edited} */ (ed).draft, /** @type {Edited} */ (ed).baseline);
}

/**
 * @param {Edited | null | undefined} ed
 * @returns {string[]}
 */
export function changedFields(ed) {
    if (!ed?.draft) return [];
    return Object.keys(ed.draft).filter((k) => !sameValues(ed.draft[k], ed.baseline?.[k]));
}

/**
 * @param {Edited} ed
 * @param {string} field
 * @param {unknown} value
 * @returns {Edited}
 */
export function edit(ed, field, value) {
    return { ...ed, draft: { ...ed.draft, [field]: value } };
}

/**
 * @param {Edited} ed
 * @returns {{ ed: Edited, before: Values }}
 */
export function sent(ed) {
    return { ed: { ...ed, baseline: ed.draft }, before: ed.baseline };
}

/**
 * @param {Edited} ed
 * @param {Values} before
 * @returns {Edited}
 */
export function refused(ed, before) {
    return { ...ed, baseline: before };
}

/**
 * @param {Edited} ed
 * @returns {Edited}
 */
export function putBack(ed) {
    return { ...ed, draft: ed.baseline };
}

/**
 * The records brought `stored` for the draft's record. Nothing changes when it is what the baseline
 * already holds. Otherwise fields the admin didn't type in follow the records, so a save never
 * quietly writes back old values; fields typed in stay. `elsewhere` is true when something was typed
 * and the record was changed by someone else, which the screen says in words.
 * @param {Edited | null | undefined} ed
 * @param {Values} stored
 * @returns {{ ed: Edited | null | undefined, elsewhere: boolean, conflicts: string[] }}
 */
export function follow(ed, stored) {
    if (!ed?.draft || sameValues(stored, ed.baseline)) return { ed, elsewhere: false, conflicts: [] };
    const typed = hasChanges(ed);
    const keys = new Set([...Object.keys(stored), ...Object.keys(ed.draft)]);
    const draft = Object.fromEntries([...keys].map((k) => [k, sameValues(ed.draft[k], ed.baseline?.[k]) ? stored[k] : ed.draft[k]]));
    // Fields both changed: typed here, changed in the records too, and not to the same value.
    const conflicts = [...keys].filter((k) => !sameValues(ed.draft[k], ed.baseline?.[k]) && !sameValues(stored[k], ed.baseline?.[k]) && !sameValues(ed.draft[k], stored[k]));
    return { ed: { draft, baseline: stored }, elsewhere: typed, conflicts };
}

/**
 * "Your changes to Pre-K weren't saved." or "The new room wasn't added."
 * @param {{ name?: string, isNew?: boolean, kind?: string }} words
 * @returns {string}
 */
export function droppedWords({ name, isNew, kind }) {
    if (isNew) return `The new ${kind} wasn't added.`;
    return `Your changes to ${name} weren't saved.`;
}

// ---------- drafts kept while the admin is away ----------

/** @type {Map<string, unknown>} */
let keptDrafts = new Map();

/**
 * Another location shown (D119, SHOW-137): its own kept drafts stand in for the last one's, which
 * wait for that location to be shown again, so nothing typed at one ever shows at another and
 * nothing is lost. draftsAt() names the location whose drafts stand now: null before there is one,
 * whose drafts go with the first there is (a center being set up).
 */
/** @type {string | null} */
let at = null;
/** @type {Map<string, Map<string, unknown>>} */
const draftsOf = new Map(); // a location's id -> its kept drafts

/** @returns {string | null} */
export function draftsAt() {
    return at;
}

/**
 * The location shown from now on; true when that is another than the last.
 * @param {string | null | undefined} id
 * @returns {boolean}
 */
export function showDraftsOf(id) {
    if (!id || id === at) return false;
    const another = at !== null;
    if (another) {
        // another says at isn't null.
        draftsOf.set(/** @type {string} */ (at), keptDrafts);
        keptDrafts = draftsOf.get(id) ?? new Map();
    }
    at = id;
    return another;
}

/**
 * @param {string} key
 * @param {Edited | null | undefined} ed
 */
export function keep(key, ed) {
    if (hasChanges(ed)) keptDrafts.set(key, ed);
    else keptDrafts.delete(key);
}

/**
 * Something else a screen holds for this location while it is away (an import's review, IMPORT-14): given back by kept.
 * @param {string} key
 * @param {unknown} value
 */
export function hold(key, value) {
    keptDrafts.set(key, value);
}

/**
 * What is kept under `key`: an edited draft, or what was held; null when nothing is.
 * @param {string} key
 * @returns {unknown}
 */
export function kept(key) {
    return keptDrafts.get(key) ?? null;
}

/**
 * @param {string} key
 */
export function letGo(key) {
    keptDrafts.delete(key);
}

/**
 * The keys kept that start with `prefix` ("rooms:"), so a list can mark the drafts not saved yet.
 * @param {string} [prefix]
 * @returns {string[]}
 */
export function keptKeys(prefix = '') {
    return [...keptDrafts.keys()].filter((k) => k.startsWith(prefix));
}

/** Every kept draft gone (a test's fresh start). */
export function forgetKept() {
    keptDrafts = new Map();
    at = null;
    draftsOf.clear();
}
