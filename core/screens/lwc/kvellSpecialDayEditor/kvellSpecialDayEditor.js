// @ts-check
/** @import { Records, Id, DateText, SpecialDay } from 'kvell/types' */
/** @import { CenterWords } from 'c/kvellWords' */
/** @import { SpecialDayDraft, SpecialDayRecord, SpecialDayErrors } from 'c/kvellCalendarRules' */
/** @import { Editor, Kept, Sent, Held, Making } from 'c/kvellAutosave' */
/** @import { Saves, Answer, Settled } from 'c/kvellSaveTracker' */
/** @import { Values } from 'c/kvellDraft' */
import { LightningElement, api } from 'lwc';
import { word, Word } from 'c/kvellWords';
import { sortPlaces, nameOf } from 'c/coveragePlaces';
import { specialDayProblems, specialDayRecord, specialDayDraft, otherSpecialDays, closedLabel, repeatChoice, repeats } from 'c/kvellCalendarRules';
import { clock, shortDate } from 'c/kvellDateTime';
import { NOT_SAVED_YET, SAVING, start, resume, finish, answer, follow, isWaiting, madeFrom } from 'c/kvellAutosave';
import { kept, letGo } from 'c/kvellDraft';
import { idsOf, madeBy, aboutFor, waitingFor, forget, waiting } from 'c/kvellSaveTracker';
import { NO_ERRORS, hasErrors, summaryWords } from 'c/kvellFieldErrors';

const TIMES = ['openTime', 'closeTime'];

/**
 * The checks every special day gets, on Setup and the Calendar alike (SETUP-6, SETUP-13, SETUP-70):
 * { errors, record }, `record` null while anything is wrong. `sent` are new special days sent from
 * elsewhere and not yet in the records, which count (SETUP-7).
 * @param {SpecialDayDraft} d
 * @param {{ data?: Records | null, words?: CenterWords, sent?: SpecialDay[] }} context
 * @returns {{ errors: SpecialDayErrors, record: SpecialDayRecord | null }}
 */
export function checkSpecialDay(d, { data, words, sent = [] }) {
    const errors = specialDayProblems(d, { data: data ?? {}, words, others: otherSpecialDays(d, data, sent) });
    if (hasErrors(errors)) return { errors, record: null };
    const held = (data?.center?.specialDays ?? []).find((x) => x.id === d.id);
    return { errors: NO_ERRORS, record: specialDayRecord(d, held) };
}

// ---------- the host's side: one special day saved as the admin works, the same on both screens ----------

/** @type {(list: readonly Id[] | null | undefined) => Id[]} */
const sorted = (list) => [...(list ?? [])].sort();
/** @type {(a: readonly Id[] | null | undefined, b: readonly Id[] | null | undefined) => boolean} */
const sameList = (a, b) => JSON.stringify(sorted(a)) === JSON.stringify(sorted(b));
/** @type {(data: Records | null | undefined) => SpecialDay[]} */
const daysIn = (data) => data?.center?.specialDays ?? [];

/**
 * Where a special day's draft is kept while the admin is away (kvellDraft): by its id, or a new one by where it was added.
 * @param {{ id?: Id } | null | undefined} draft
 * @param {string} [where]
 * @returns {string}
 */
export function specialKey(draft, where = '') {
    return `specialDay:${draft?.id ?? `new${where ? `:${where}` : ''}`}`;
}

/**
 * An editor opened again while its save, handed to the screen (`saves`) when it closed, still waits
 * (SHOW-134): that save comes back into the editor, answered there, so nothing is sent twice (nor a new
 * record made twice); a change kept after it is the draft, and goes once the save is answered. `key`
 * is where the editor's draft is kept; `fresh` the draft it would otherwise open on. Returns
 * { saves, st }: `st` null when none of the screen's saves is this editor's.
 * @param {Saves | null | undefined} saves
 * @param {string} key
 * @param {Values} fresh
 * @returns {{ saves: Saves | null | undefined, st: Editor | null }}
 */
export function takeBack(saves, key, fresh) {
    // An editor's save carries the screen's `key` in its about; a screen's own save carries none, so
    // it is never this editor's (the cast: Partial<Sent> says just that).
    const mine = forget(saves, (about) => /** @type {Partial<Sent>} */ (about)?.key !== key);
    if (!waiting(mine)) return { saves, st: null };
    // What is kept under an editor's key is its draft (keep, in kvellAutosave), never something a
    // screen holds (the cast).
    const back = /** @type {Kept | null} */ (kept(key));
    letGo(key);
    // One waits (just checked), under this editor's key, so finish sent it and it carries what Sent
    // says (the cast).
    const last = /** @type {Sent} */ (waitingFor(mine).at(-1));
    const ed = { draft: back?.draft ?? last.draft, baseline: last.draft };
    return { saves: forget(saves, { key }), st: { ...start(fresh), ed, saves: mine, again: true, status: SAVING } };
}

/**
 * A new special day whose press was made before the admin left (kept with what finds it, SHOW-134):
 * { st, lost }. `st`, the editor on the day made since, found again in the records (its label sent,
 * not known before), with what was typed after the press, to send now; null when there is none.
 * `lost`: the press was made but the day isn't in the records (refused, or its answer missed), said
 * so the admin checks the list before pressing again.
 * @param {string} where
 * @param {Records | null | undefined} data
 * @returns {{ st: Editor | null, lost: boolean }}
 */
export function madeSpecial(where, data) {
    const key = specialKey(null, where);
    // What is kept under an editor's key is its draft (keep, in kvellAutosave) (the cast).
    const back = /** @type {Kept | null} */ (kept(key));
    if (!back?.making) return { st: null, lost: false };
    // Its making was checked just above, and madeFrom asks this at once (the cast).
    const made = madeFrom(back, daysIn(data), (x) => (x.label ?? '').trim() === /** @type {Making} */ (back.making).name);
    if (!made) return { st: null, lost: true };
    letGo(key);
    const stored = specialDayDraft(made);
    return { st: resume({ draft: { ...back.draft, id: made.id, original: stored.original }, baseline: stored }), lost: false };
}

/**
 * The editor opened on `held` (or a new day on `date`): a draft kept from before comes back as it was.
 * @param {SpecialDay | null | undefined} held
 * @param {DateText | ''} date
 * @param {string} [where]
 * @returns {Editor}
 */
export function openSpecial(held, date, where = '') {
    const draft = specialDayDraft(held ?? null, date);
    // What is kept under an editor's key is its draft (keep, in kvellAutosave) (the cast).
    const back = /** @type {Kept | null} */ (kept(specialKey(draft, where)));
    return back ? resume(back) : start(draft);
}

/**
 * A change finished in the editor: checked (checkSpecialDay) and, when it can be saved, the one
 * change to send, with its token. A new day is made only by its press, Add special day (`byHand`);
 * it carries the ids known before it, so the day it made is found (SETUP-7: never made twice).
 * `byHand` (a press: Add special day, Try again, Enter on a saved day) also sends a draft held over
 * a refusal or a change made elsewhere.
 * @param {SpecialEditor} st
 * @param {{ data?: Records | null, words?: CenterWords, sent?: SpecialDay[], key?: string, byHand?: boolean }} context
 * @returns {{ st: Editor, change: (object & { token: string }) | null }}
 */
export function finishSpecial(st, { data, words, sent, key, byHand = false }) {
    const d = st.ed.draft;
    return finish(st, {
        byHand,
        // Once its press has sent it, changes finished while it is being made go after it (one save at a time).
        explicit: !d.id && !isWaiting(st),
        // finish checks the editor's own draft, a special day's (the cast).
        check: (draft) => checkSpecialDay(/** @type {SpecialDayDraft} */ (draft), { data, words, sent }),
        change: (record) => ({ type: 'saveRecord', kind: 'specialDay', record }),
        // `key`: where its draft is kept, so a refusal answered after the editor closed keeps it there.
        about: { isNew: !d.id, known: idsOf(daysIn(data)), key: key ?? specialKey(d), specialDay: true },
        name: d.label?.trim() || d.original || 'The special day',
        prefix: 'special'
    });
}

/**
 * The records hold the day as it was sent: by its id, or a new one by what it is.
 * @param {Records | null | undefined} data
 * @param {{ known?: Set<Id> | null, record: SpecialDayRecord }} about
 * @returns {boolean}
 */
function holds(data, about) {
    const record = about.record;
    return daysIn(data).some((x) => (record.id ? x.id === record.id : !about.known?.has(x.id))
        && x.date === record.date && (x.label ?? '').trim() === record.label && Boolean(x.closed) === record.closed
        && (x.openTime ?? null) === record.openTime && (x.closeTime ?? null) === record.closeTime && (x.noNewTimeOff === true) === Boolean(record.noNewTimeOff)
        && sameList(x.roomIds, record.roomIds) && (x.repeatUntil ?? null) === (record.repeatUntil ?? null));
}

/**
 * The answer to one of the editor's saves (SETUP-7, SETUP-42): saved only when Salesforce said yes
 * and the reloaded records hold it. A new day once made (even in part, a room refused) is the one
 * the editor changes from then on, keeping what was typed. `settled` is null for anyone else's answer.
 * @param {SpecialEditor} st
 * @param {Answer | null | undefined} value
 * @param {Records | null | undefined} data
 * @returns {{ st: Editor, settled: (Settled & Sent & { again: boolean }) | null }}
 */
export function answerSpecial(st, value, data) {
    // The editor's saves are all finishSpecial's, so each carries what SpecialSent says (the cast).
    const waited = /** @type {SpecialSent | null} */ (aboutFor(st?.saves, value));
    if (!waited) return { st, settled: null };
    // What was sent, as the records should now hold it.
    const about = { ...waited, record: specialDayRecord(waited.draft) };
    const confirmed = confirmSpecial(waited, value, data);
    // Refused: the day as the records now hold it, so fields not typed take what someone else saved (D93).
    const id = st.ed.draft.id;
    const held = id && daysIn(data).find((x) => x.id === id);
    const out = answer(st, confirmed, held ? specialDayDraft(held) : undefined);
    // answer keeps the editor on its own draft, a special day's (the cast).
    if (!about.isNew || /** @type {SpecialEditor} */ (out.st).ed.draft.id) return out;
    const record = about.record;
    const made = madeBy(daysIn(data), about.known, (x) => x.date === record.date && (x.label ?? '').trim() === record.label);
    if (!made) return out;
    const original = record.label || 'Special day';
    const { draft, baseline } = out.st.ed;
    return { ...out, st: { ...out.st, ed: { draft: { ...draft, id: made.id, original }, baseline: { ...baseline, id: made.id, original } } } };
}

/**
 * SETUP-7, SETUP-42: an answer of yes to a special day's save counts only once the reloaded records
 * hold what was sent; otherwise it is answered as not confirmed.
 * @param {{ draft: SpecialDayDraft, known?: Set<Id> | null }} about
 * @param {Answer | null | undefined} value
 * @param {Records | null | undefined} data
 * @returns {Answer | null | undefined}
 */
export function confirmSpecial(about, value, data) {
    if (!value?.ok || holds(data, { ...about, record: specialDayRecord(about.draft) })) return value;
    return { ...value, ok: false, error: "Salesforce didn't confirm it" };
}

/**
 * SETUP-7, SETUP-93: the new special days sent and not yet in the records, from any of a screen's
 * saves still waiting (an editor's, one since closed, or a file's days being added: `about.newDays`),
 * each with a stand-in id, so the checks count them and the same day is never sent twice. Only
 * special days' saves count: the Calendar's new programs and placings wait among them too.
 * @param {readonly (Saves | null | undefined)[]} saveLists
 * @param {Records | null | undefined} data
 * @returns {SpecialDay[]}
 */
export function sentDays(saveLists, data) {
    /** @type {SpecialDay[]} */
    const out = [];
    let n = 0;
    for (const saves of saveLists) {
        // Read as an editor's save (SpecialSent, marked specialDay) or a file's days being added (newDays);
        // any other save, such as a new program's or placing's on the Calendar, has neither (the cast).
        for (const about of /** @type {Partial<SpecialSent & { newDays: SpecialDayRecord[] }>[]} */ (waitingFor(saves))) {
            n++;
            const records = about?.newDays ?? (about?.specialDay && about.isNew && about.draft ? [specialDayRecord(about.draft)] : []);
            records.forEach((record, i) => {
                if (!holds(data, { known: about.known ?? new Set(), record })) out.push({ ...record, id: `sent:${n}:${i}` });
            });
        }
    }
    return out;
}

/**
 * A new day whose save was refused, or whose outcome can't be told, may have been made all the
 * same: looked for on every reload (by the label sent, not known before) and, once there, adopted.
 * The editor then changes it, held no more, its Add special day gone (SHOW-134); `adopted` tells the
 * screen to send a change typed since.
 * @param {SpecialEditor | null | undefined} st
 * @param {Records | null | undefined} data
 * @returns {SpecialEditor | null | undefined}
 */
export function adoptSpecial(st, data) {
    if (!st?.making || st.ed?.draft?.id) return st;
    // Its making was checked just above, and madeFrom asks this at once (the cast).
    const made = madeFrom(st, daysIn(data), (x) => (x.label ?? '').trim() === /** @type {Making} */ (st.making).name);
    if (!made) return st;
    const stored = specialDayDraft(made);
    return {
        ...st,
        ed: { draft: { ...st.ed.draft, id: made.id, original: stored.original }, baseline: stored },
        held: '',
        refusedDraft: undefined,
        conflicts: [],
        making: undefined,
        status: '',
        adopted: true
    };
}

/**
 * The records brought the day being changed: fields not typed in follow them (SHOW-134); a new one made meanwhile is adopted.
 * @param {SpecialEditor | null | undefined} st
 * @param {Records | null | undefined} data
 * @returns {SpecialEditor | null | undefined}
 */
export function followSpecial(st, data) {
    st = adoptSpecial(st, data);
    const id = st?.ed?.draft?.id;
    const held = id && daysIn(data).find((x) => x.id === id);
    if (!held) return st;
    return follow(st, specialDayDraft(held), held.label?.trim() || 'Special day');
}

/**
 * What a field's change may have fixed, so those errors go (SETUP-11, SETUP-93).
 * @param {string} field
 * @returns {string[]}
 */
export function clearsFor(field) {
    if (TIMES.includes(field)) return [...TIMES, 'change'];
    if (field === 'date') return ['date', 'change', 'repeatUntil'];
    if (field === 'closed' || field === 'noNewTimeOff') return [...TIMES, 'change'];
    if (field === 'repeats') return ['repeatUntil'];
    if (field === 'roomIds') return ['rooms', 'change', 'date'];
    return [field];
}

/**
 * The one special-day editor (D109): Setup and the Calendar show this same box, with the same fields,
 * checks (checkSpecialDay) and behaviour. It saves as the admin works (D108, SHOW-134): its host
 * keeps the draft, its errors and its save (kvellAutosave), the list around it and the status line.
 *
 * Inputs: `draft`, `errors` (the host's, from checkSpecialDay), `held` ('' | 'invalid' | 'refused':
 * changes held unsent, shown "Not saved yet" with Cancel, and Try again when refused), `data`,
 * `words`, `today`, `dateFixed` (the date is the day in context, as on the Calendar, so no date
 * field: a date problem is said at the top).
 * Events: `draftchange` { draft, clears } on every key and change (the host keeps it as the new
 * `draft`, clearing the errors in `clears`); `finish` { focus, byHand } when the admin finishes a
 * change (leaves the name, ticks a room, leaves the What changes choice, reads a date or time; Enter
 * and Try again ask for focus on the first thing to fix); `byHand` is a press: Add special day (a
 * new day is made only by it), Try again, or Enter on a saved day; `cancel` from Cancel; `close` from
 * Close or Escape.
 * Methods: `focusOn('first' | 'error')`.
 *
 * Types: written as comments the TypeScript checker reads (`npm run types`), from core/types/kvell.d.ts.
 * @typedef {Editor & { ed: { draft: SpecialDayDraft }, adopted?: boolean }} SpecialEditor the editor's state (kvellAutosave's) on a special day's draft (openSpecial); `adopted` once a new day made meanwhile is found
 * @typedef {Sent & { draft: SpecialDayDraft, isNew: boolean, known: Set<Id>, key: string, specialDay: true }} SpecialSent
 *   what each of the editor's saves carries: finish's (Sent), and finishSpecial's about
 * @typedef {'date' | 'label' | 'openTime' | 'closeTime' | 'repeatUntil'} TextField a field typed or chosen as text (data-special)
 */
export default class KvellSpecialDayEditor extends LightningElement {
    /** @type {Records | undefined} */
    @api data;
    /** @type {CenterWords | undefined} */
    @api words;
    /** @type {DateText | undefined} */
    @api today;
    @api dateFixed = false;
    /** @type {Held} */
    @api held = '';
    /** @type {SpecialDayDraft | undefined} */
    @api draft;
    /** @type {SpecialDayErrors} */
    _errors = NO_ERRORS;

    /** @returns {SpecialDayErrors} */
    @api
    get errors() {
        return this._errors;
    }
    /** @param {SpecialDayErrors | null | undefined} value */
    set errors(value) {
        this._errors = value ?? NO_ERRORS;
    }

    /**
     * Focus its first field (the date, or the name when the date is fixed), or the first thing to fix.
     * @param {'first' | 'error'} what
     */
    @api
    focusOn(what) {
        const target = what === 'error'
            ? '[aria-invalid="true"], [data-invalid="true"], .focus-error'
            : this.dateFixed ? '[data-special="label"]' : '[data-special="date"]';
        // The template is this component's shadow root, and the selectors name fields and an error
        // line, each focusable (the casts).
        /** @type {HTMLElement | null} */ (/** @type {ShadowRoot} */ (this.template).querySelector(target))?.focus();
    }

    get d() {
        // The hosts draw the editor only with a draft (the cast).
        return /** @type {SpecialDayDraft} */ (this.draft);
    }

    get title() {
        return this.d.id ? `Change ${this.d.original}` : 'Add special day';
    }

    get closeLabel() {
        return this.d.id ? `Close ${this.d.original}` : 'Close the new special day';
    }

    get dateField() {
        return !this.dateFixed;
    }

    get dateError() {
        return this.dateFixed ? this.errors.date : '';
    }

    get hoursOpen() {
        return !this.d.closed && !this.d.usual;
    }

    /** SETUP-186 (R47): "Open as usual" is offered once the day takes no new time off (or is held so). */
    get offersUsual() {
        return Boolean(this.d.noNewTimeOff || this.d.usual);
    }

    get usualChosen() {
        return !this.d.closed && Boolean(this.d.usual);
    }

    get usualOpen() {
        return this.usualTime('openTime');
    }

    get usualClose() {
        return this.usualTime('closeTime');
    }

    /**
     * What a blank time stands for: the center's, or its rooms' own; "Usual time" when those differ.
     * @param {'openTime' | 'closeTime'} key
     */
    usualTime(key) {
        const usual = this.data?.center?.[key];
        const rooms = this.data?.rooms ?? [];
        // With none chosen it is for the whole center: every room in use, with its own hours (R24).
        const chosen = this.d.roomIds.length ? rooms.filter((r) => this.d.roomIds.includes(r.id)) : rooms.filter((r) => r.active !== false);
        const times = new Set(chosen.length ? chosen.map((r) => r[key] || usual) : [usual]);
        const [time] = times;
        return times.size === 1 && time ? clock(time) : 'Usual time';
    }

    get closedChoice() {
        return closedLabel();
    }

    /** SETUP-70: "Repeats every Friday" (its first date's weekday), and a change to a repeat says it changes every day. */
    get repeatLabel() {
        return repeatChoice(this.d.date);
    }

    get repeatNote() {
        const held = (this.data?.center?.specialDays ?? []).find((x) => x.id === this.d.id);
        return this.d.id && repeats(held) ? `Changes every repeat from ${shortDate(this.d.date, this.today)}.` : '';
    }

    get roomsLegend() {
        return Word('rooms', this.words);
    }

    get roomsHint() {
        return `Leave all unticked for the whole ${word('center', this.words)}.`;
    }

    /** The rooms in use, in display order; a room no longer in use (or gone) stays listed while ticked, so it can be unticked. */
    get rooms() {
        const all = this.data?.rooms ?? [];
        const chosen = new Set(this.d.roomIds);
        const active = sortPlaces(all.filter((r) => r.active !== false)).map((r) => r.id);
        const others = [...chosen].filter((id) => !active.includes(id));
        /** @type {(id: Id) => string} */
        const name = (id) => nameOf(all.find((r) => r.id === id));
        // The group's error marks its first box, so focus lands there and the error is read with it.
        return [...active, ...others].map((id, i) => ({
            id,
            name: active.includes(id) ? name(id) : `${name(id)} (not in use)`,
            checked: chosen.has(id),
            invalid: this.errors.rooms && i === 0 ? 'true' : null,
            describedBy: this.errors.rooms && i === 0 ? 'special-rooms-error' : null
        }));
    }

    get invalid() {
        return Object.fromEntries(Object.keys(this.errors).map((k) => [k, 'true']));
    }

    /** aria-describedby for the name and the change: its error, if any (time and date fields hold their own). */
    get described() {
        /** @type {(k: keyof SpecialDayErrors) => string | null} */
        const ids = (k) => (this.errors[k] ? `special-${k}-error` : null);
        return { label: ids('label'), change: ids('change') };
    }

    get hasErrors() {
        return hasErrors(this.errors);
    }

    get errorSummary() {
        return summaryWords(this.errors);
    }

    get notSavedYet() {
        return this.held ? NOT_SAVED_YET : '';
    }

    get refused() {
        return this.held === 'refused';
    }

    /** A new day is made only by its press (SHOW-134). */
    get isNew() {
        return !this.d.id;
    }

    /**
     * The draft changed: the host keeps it and drops the errors it may have fixed.
     * @param {keyof SpecialDayDraft} field
     * @param {unknown} value
     */
    edit(field, value) {
        this.dispatchEvent(new CustomEvent('draftchange', { detail: { draft: { ...this.d, [field]: value }, clears: clearsFor(field) } }));
    }

    /**
     * @param {boolean} [focus]
     * @param {boolean} [byHand]
     */
    finish(focus = false, byHand = false) {
        this.dispatchEvent(new CustomEvent('finish', { detail: { focus, byHand } }));
    }

    /** @param {{ target: { dataset: { special: 'label' }, value: string } }} event a key typed in the name: kept, not sent */
    typeField(event) {
        this.edit(event.target.dataset.special, event.target.value);
    }

    /** @param {{ target: { dataset: { special: TextField }, value: string } }} event the name left (its change), or a date or time read: the change is finished */
    finishField(event) {
        const { special } = event.target.dataset;
        if (event.target.value !== this.d[special]) this.edit(special, event.target.value);
        this.finish();
    }

    /** @param {{ target: { value: 'closed' | 'hours' | 'usual' } }} event closed, other hours, or open as usual: kept as the choice moves (arrow keys step through it); saved once the choice is left */
    chooseClosed(event) {
        const { value } = event.target;
        this.dispatchEvent(new CustomEvent('draftchange', { detail: { draft: { ...this.d, closed: value === 'closed', usual: value === 'usual' }, clears: clearsFor('closed') } }));
    }

    /** @param {{ target: { checked: boolean } }} event SETUP-186 (R47): the "No new time off" tick */
    toggleNoNewTimeOff(event) {
        this.edit('noNewTimeOff', event.target.checked);
        this.finish();
    }

    /** @param {{ currentTarget: Node, relatedTarget: Node | null }} event focus leaving the What changes choice, to an element or to nothing */
    leaveChange(event) {
        if (event.currentTarget.contains(event.relatedTarget)) return;
        this.finish();
    }

    /** @param {{ target: { checked: boolean } }} event the repeat tick */
    toggleRepeat(event) {
        this.edit('repeats', event.target.checked);
        this.finish();
    }

    /** @param {{ target: { dataset: { id: Id }, checked: boolean } }} event a room ticked or unticked: what it changes, and whether the date already closes those rooms, are judged again */
    toggleRoom(event) {
        const { id } = event.target.dataset;
        const rooms = this.d.roomIds.filter((r) => r !== id);
        this.edit('roomIds', event.target.checked ? [...rooms, id] : rooms);
        this.finish();
    }

    /**
     * Enter in the name finishes it at once, focus going to anything left to fix.
     * @param {KeyboardEvent} event
     */
    nameKey(event) {
        if (event.key !== 'Enter') return;
        event.preventDefault();
        this.finish(true, !this.isNew);
    }

    /**
     * Escape (no list or calendar open inside) closes it, as Close does: what can be saved is, the rest kept.
     * @param {KeyboardEvent} event
     */
    editorKey(event) {
        if (event.key !== 'Escape') return;
        event.stopPropagation();
        this.close();
    }

    tryAgain() {
        this.finish(true, true);
    }

    /** Add special day: the new day is made now, or focus goes to what to fix. */
    add() {
        this.finish(true, true);
    }

    cancel() {
        this.dispatchEvent(new CustomEvent('cancel'));
    }

    close() {
        this.dispatchEvent(new CustomEvent('close'));
    }
}
