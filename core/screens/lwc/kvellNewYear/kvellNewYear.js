// @ts-check
/** @import { Records, Id, DateText } from 'kvell/types' */
/** @import { Saves, Answer, Settled } from 'c/kvellSaveTracker' */
import { LightningElement, api } from 'lwc';
import { activeOn } from 'c/kvellRules';
import { word, count } from 'c/kvellWords';
import { longDate, monthDay, addDays, isDate } from 'c/kvellDateTime';
import { compareNames, nameOf } from 'c/coveragePlaces';
import { planNotReturning, currentBlocks } from 'c/kvellUsualSchedule';
import { NO_SAVES, send as track, settle, failedWords } from 'c/kvellSaveTracker';
import { escapeKeeps } from 'c/kvellAskFirst';

/** ["a", "b", "c"] as "a, b and c". */
const andList = (/** @type {readonly string[]} */ list) => (list.length > 1 ? `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}` : list[0] ?? '');

/**
 * Setup's "New school year" (SETUP-109, SETUP-110, D153): the first day of the new school year, chosen
 * by the admin (today or later), and who isn't returning. While a day is chosen the whole frame works
 * toward it (the frame holds it, for this tab only): the import (IMPORT-39) and a change to a usual week
 * on Teachers (TEACH-58) take effect from that day, not today, so today's coverage stays as it is. This
 * section says so, and leads to both; it suggests nothing (D23): who goes where is the admin's.
 *
 * Who isn't returning: every active teacher in name order, each with a tick; nothing is saved until the
 * admin presses "Not returning…" and confirms. Then, as one change that Undo takes back, their usual
 * schedule ends the day before the first day (planNotReturning); when the first day is today they are
 * also made inactive. Kvell can only make someone inactive from now, so for a later day they stay
 * active until then, and this list marks them "On no usual schedule from Sep 1"; on or after that day,
 * ticked here again, they are made inactive. Nobody is ever deleted (ACCESS-3).
 *
 * Inputs: `data` (the rules input), `today`, `from` (the first day chosen, or ''), `saved` { token, ok, error }.
 * Events: `newyear` { from } (a day chosen, or '' to work from today again); `save` { change };
 * `navigate` { screen: 'teachers' }; `openimport` (Setup opens its import).
 *
 * Types: written as comments the TypeScript checker reads (`npm run types`), from core/types/kvell.d.ts.
 * @typedef {{ names: string[], from: DateText, inactiveNow: boolean, unchanged: Id[] }} Leavers what a save of who isn't returning needs back when answered
 * @typedef {{ type: string, changes: object[], how: string, startDate: DateText, teacherIds: Id[] }} LeaversChange
 * @typedef {{ ok: true, change: LeaversChange, said: string, inactiveNow: boolean, changed: Id[], unchanged: Id[], covers: { teacherId: Id, count: number }[], coversTo: DateText, why?: undefined }
 *   | { ok: false, why: string, unchanged: Id[], change?: undefined, said?: undefined, inactiveNow?: undefined, changed?: undefined, covers?: undefined, coversTo?: undefined }} LeaversPlan
 *   planNotReturning's answer, as its comment in kvellUsualSchedule gives it (that file isn't typed yet)
 */
export default class KvellNewYear extends LightningElement {
    /** @type {Records | undefined} */
    @api data;
    /** @type {DateText | undefined} */
    @api today;
    /** @type {DateText | ''} */
    @api from = '';
    dateError = '';
    /** @type {string | null} */
    typed = null; // a day typed that couldn't be taken, kept in the field while it is said why
    /** @type {Id[]} */
    ticked = [];
    asking = false;
    status = '';
    /** @type {Saves} */
    saves = NO_SAVES;
    /** @type {string | null} */
    focusNext = null;
    /** @type {Answer | undefined} */
    _saved;

    @api
    get saved() {
        return this._saved;
    }
    /** @param {Answer | undefined} value nothing until a save is answered */
    set saved(value) {
        this._saved = value;
        // The one save sent from here carries what confirmLeavers gave it (Leavers).
        const { saves, settled } = /** @type {{ saves: Saves, settled: (Settled & Leavers) | null }} */ (settle(this.saves, value));
        if (!settled) return;
        this.saves = saves;
        // Settled only by an answer to a save sent here, so there is one (both casts below).
        if (!(/** @type {Answer} */ (value)).ok) {
            this.status = failedWords("Who isn't returning wasn't saved", /** @type {Answer} */ (value).error);
            return;
        }
        // SETUP-110: only those changed are named; anyone who needed nothing is said apart.
        const names = andList(settled.names);
        const one = settled.names.length === 1;
        this.ticked = [];
        const done = settled.inactiveNow
            ? `${names} ${one ? 'is' : 'are'} now inactive.`
            : `${names} ${one ? 'is' : 'are'} on no ${word('usualSchedule', this.words)} and inactive from ${longDate(settled.from, this.today)}. Until then nothing changes.`;
        this.status = settled.unchanged.length ? `${done} ${this.unchangedWords(settled.unchanged)}` : done;
    }

    get words() {
        return this.data?.words;
    }

    /** What the date field shows: a day typed that couldn't be taken, else the day held. */
    get fieldValue() {
        return this.typed ?? this.from;
    }

    /**
     * "Nothing needed changing for Cara Float: already on no usual schedule and inactive from Jan 4."
     * @param {readonly Id[]} ids
     */
    unchangedWords(ids) {
        const names = andList(ids.map((id) => nameOf((this.data?.teachers ?? []).find((t) => t.id === id))));
        return `Nothing needed changing for ${names}: already on no ${word('usualSchedule', this.words)} and inactive from ${monthDay(this.on)}.`;
    }

    /**
     * The first day, when one is chosen and it is today or later.
     * @returns {DateText | ''}
     */
    get on() {
        return isDate(this.from) && this.today && this.from >= this.today ? this.from : '';
    }

    get hasFrom() {
        return Boolean(this.on);
    }

    /** SETUP-109: what the day means, said once, in plain words. */
    get plainText() {
        const on = this.on;
        if (on === this.today) return `Changes here are for the new school year, starting today, ${longDate(on, this.today)}.`;
        return `Changes here are for the new school year, starting ${longDate(on, this.today)}. Today's coverage is unaffected: who is in which ${word('room', this.words)} changes on that day.`;
    }

    get importLabel() {
        return `Import ${word('rooms', this.words)} and ${word('teachers', this.words)} for it`;
    }

    get teachersLabel() {
        return `Change a ${word('teacher', this.words)}'s ${word('usualSchedule', this.words)}`;
    }

    /**
     * SETUP-109: the day typed or picked: today or later, else said and not taken.
     * @param {{ target: { value?: string, unreadable?: boolean } }} event the date field's change (kvellDateField: value, unreadable)
     */
    chooseDate(event) {
        const field = event.target;
        const value = field.value ?? '';
        if (!value) {
            this.typed = null;
            this.dateError = '';
            this.dispatchEvent(new CustomEvent('newyear', { detail: { from: '' } }));
            return;
        }
        // SETUP-109: a day that can't be taken also stops the one held before, so it is never left in force unseen.
        // A missing today compares false, as before.
        if (field.unreadable || !isDate(value) || value < /** @type {DateText} */ (this.today)) {
            this.dateError = field.unreadable || !isDate(value) ? 'Write a date, such as Sep 1.' : 'Choose today or a later day: the days before today stay as they were.';
            this.typed = value;
            this.asking = false;
            if (this.from) this.dispatchEvent(new CustomEvent('newyear', { detail: { from: '' } }));
            return;
        }
        this.typed = null;
        this.dateError = '';
        this.asking = false;
        this.status = '';
        this.dispatchEvent(new CustomEvent('newyear', { detail: { from: value } }));
    }

    backToToday() {
        this.asking = false;
        this.ticked = [];
        this.status = '';
        this.dispatchEvent(new CustomEvent('newyear', { detail: { from: '' } }));
    }

    openImport() {
        this.dispatchEvent(new CustomEvent('openimport'));
    }

    openTeachers() {
        this.dispatchEvent(new CustomEvent('navigate', { detail: { screen: 'teachers' } }));
    }

    // ---------- who isn't returning (SETUP-110) ----------

    /** Every active teacher, in name order, never ranked (D23), each with a tick. */
    get people() {
        const on = this.on;
        const data = this.data;
        const schedule = word('usualSchedule', this.words);
        return (data?.teachers ?? [])
            .filter((t) => activeOn(t, this.today))
            .sort((a, b) => compareNames(nameOf(a), nameOf(b)) || (a.id < b.id ? -1 : 1))
            .map((t) => {
                // What was done already is said: inactive from a day (R5), or their schedule ending before the first day.
                // isDate checked it is a date (it answers a plain true or false, so it doesn't narrow).
                const leaving = isDate(t.inactiveFrom) && /** @type {DateText} */ (t.inactiveFrom) <= on;
                const ending = currentBlocks(data, t.id, this.today).length > 0 && currentBlocks(data, t.id, on).length === 0;
                const note = leaving ? `Inactive from ${monthDay(t.inactiveFrom)}` : ending ? `On no ${schedule} from ${monthDay(on)}` : '';
                return {
                    id: t.id,
                    name: nameOf(t),
                    note,
                    noteId: `note-${t.id}`,
                    describedBy: note ? `note-${t.id}` : null,
                    checked: this.ticked.includes(t.id)
                };
            });
    }

    get hasPeople() {
        return this.people.length > 0;
    }

    get noneText() {
        return `No active ${word('teachers', this.words)}.`;
    }

    get leaversHint() {
        return `Tick each ${word('teacher', this.words)} who isn't coming back. Nothing is saved until you confirm, and nobody is deleted.`;
    }

    /** @param {{ target: { dataset: { id: Id }, checked: boolean } }} event a teacher's tick (data-id) */
    tick(event) {
        const id = event.target.dataset.id;
        this.ticked = event.target.checked ? [...new Set([...this.ticked, id])] : this.ticked.filter((x) => x !== id);
        this.asking = false;
        this.status = '';
    }

    get leaversLabel() {
        return this.ticked.length ? `Not returning: ${count(this.ticked.length, 'teacher', this.words)}…` : 'Not returning…';
    }

    get noneTicked() {
        return String(this.ticked.length === 0);
    }

    /** @returns {LeaversPlan} */
    get plan() {
        // kvellUsualSchedule isn't typed yet: its answer read as its comment gives it.
        return /** @type {LeaversPlan} */ (planNotReturning(this.data, this.today, this.on, this.ticked));
    }

    askLeavers() {
        const plan = this.plan;
        if (!plan.ok) {
            this.status = plan.why;
            return;
        }
        this.asking = true;
        this.status = '';
        this.focusNext = '[data-action="leavers-yes"]';
    }

    /**
     * The question, saying exactly what will happen and what won't: who changes, their covers from the
     * first day on (kept: the admin's call), and anyone who needs nothing.
     */
    get question() {
        const plan = this.plan;
        if (!plan.ok) return '';
        const nameOfId = (/** @type {Id} */ id) => nameOf((this.data?.teachers ?? []).find((t) => t.id === id));
        const names = andList(plan.changed.map(nameOfId));
        const schedule = word('usualSchedule', this.words);
        const on = this.on;
        const parts = [
            on === this.today
                ? `${names}: make inactive from today? Their ${schedule} ends yesterday.`
                : `${names}: not returning from ${longDate(on, this.today)}? Their ${schedule} ends on ${longDate(addDays(on, -1), this.today)} and they are inactive from ${monthDay(on)}, so today's coverage stays as it is.`
        ];
        for (const c of plan.covers) {
            const covers = count(c.count, 'cover', this.words);
            parts.push(`${nameOfId(c.teacherId)} has ${covers} from ${monthDay(on)} to ${monthDay(plan.coversTo)}; ${c.count === 1 ? 'it stays' : 'they stay'} until you change ${c.count === 1 ? 'it' : 'them'}.`);
        }
        if (plan.unchanged.length) parts.push(this.unchangedWords(plan.unchanged));
        parts.push('Nobody is deleted, and Undo takes it back.');
        return parts.join(' ');
    }

    get confirmLabel() {
        return this.on === this.today ? 'Make inactive' : 'Not returning';
    }

    confirmLeavers() {
        const plan = this.plan;
        this.asking = false;
        if (!plan.ok) {
            this.status = plan.why;
            return;
        }
        const names = plan.change.teacherIds.map((id) => nameOf((this.data?.teachers ?? []).find((t) => t.id === id)));
        const out = track(this.saves, plan.change, { names, from: plan.change.startDate, inactiveNow: plan.inactiveNow, unchanged: plan.unchanged }, 'new-year');
        this.saves = out.saves;
        this.status = plan.said;
        this.focusNext = '[data-action="leavers"]';
        this.dispatchEvent(new CustomEvent('save', { detail: { change: out.change } }));
    }

    cancelAsk() {
        this.asking = false;
        this.focusNext = '[data-action="leavers"]';
    }

    /** @param {KeyboardEvent} event */
    askKey(event) {
        if (escapeKeeps(event)) this.cancelAsk();
    }

    renderedCallback() {
        if (!this.focusNext) return;
        // The template is this component's shadow root, and focusNext names one of its buttons.
        const target = /** @type {HTMLElement | null} */ (/** @type {ShadowRoot} */ (this.template).querySelector(this.focusNext));
        this.focusNext = null;
        if (target) target.focus();
    }
}
