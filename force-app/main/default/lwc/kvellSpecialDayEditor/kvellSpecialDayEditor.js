import { LightningElement, api } from 'lwc';
import { Word, word } from 'c/kvellWords';
import { sortPlaces, nameOf } from 'c/coveragePlaces';
import { specialDayProblems, specialDayRecord, otherSpecialDays, closedLabel, repeatChoice, repeats } from 'c/kvellCalendarRules';

const TIMES = ['openTime', 'closeTime'];
const shortDate = (date) => new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric' }).format(new Date(`${date}T00:00:00Z`));
const snapshot = (d) => JSON.stringify([d.date, d.label, d.closed, d.openTime, d.closeTime, [...d.roomIds].sort(), d.repeats, d.repeatUntil]);

/**
 * The one special-day editor (D109): Setup and the Calendar show this same box, with the same fields,
 * checks (SETUP-6, SETUP-13, SETUP-70, kvellCalendarRules) and behaviour. Its host keeps the list
 * around it, the status line and the save itself.
 *
 * Inputs: `draft` (specialDayDraft, with a `token` of the host's for each opening; a new token
 * starts the editor afresh), `data`, `words` (the center's words), `today`, `dateFixed` (the date is
 * the day in context, as on the Calendar, so no date field: a date problem is said at the top),
 * `sent` (new special days sent from elsewhere and not yet in the records, which the checks count,
 * SETUP-7) and `saving` (its save is waiting for its answer: Save says it is unavailable; a press is
 * still checked and passed on, for the host to say it is still saving).
 * Events: `draftchange` { draft } on every change, the host keeping it as the new `draft`;
 * `save` { draft, record } when Save is pressed and nothing is wrong; `refused` { errors } when
 * something is (each field says what, and focus goes to the first); `cancel` from Cancel, or from
 * Escape while nothing has changed since it opened.
 * Methods: `changed` (anything changed since it opened), `focusOn('first' | 'save')`.
 */
export default class KvellSpecialDayEditor extends LightningElement {
    @api data;
    @api words;
    @api today;
    @api dateFixed = false;
    @api sent = [];
    @api saving = false;
    _draft;
    start = null; // what the draft held when it opened
    errors = {};
    focusAfter = null;

    @api
    get draft() {
        return this._draft;
    }
    set draft(value) {
        if (value?.token !== this._draft?.token) {
            this.start = value ? snapshot(value) : null;
            this.errors = {};
        }
        this._draft = value;
    }

    /** Whether anything was changed since it opened (Escape closes it only unchanged). */
    @api
    get changed() {
        return Boolean(this._draft) && snapshot(this._draft) !== this.start;
    }

    /** Focus its first field (the date, or the name when the date is fixed) or its Save. */
    @api
    focusOn(what) {
        const target = what === 'save' ? '[data-save="special"]' : this.dateFixed ? '[data-special="label"]' : '[data-special="date"]';
        this.template.querySelector(target)?.focus();
    }

    get d() {
        return this._draft;
    }

    get title() {
        return this.d.id ? `Change ${this.d.original}` : 'Add special day';
    }

    get dateField() {
        return !this.dateFixed;
    }

    get dateError() {
        return this.dateFixed ? this.errors.date : '';
    }

    get hoursOpen() {
        return !this.d.closed;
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
        return this.d.id && repeats(held) ? `Changes it on every day it repeats, from ${shortDate(this.d.date)}.` : '';
    }

    get roomsLegend() {
        return Word('rooms', this.words);
    }

    get roomsHint() {
        return `Tick the ${word('rooms', this.words)} it applies to. None ticked means the whole center.`;
    }

    /** The rooms in use, in display order; a room no longer in use (or gone) stays listed while ticked, so it can be unticked. */
    get rooms() {
        const all = this.data?.rooms ?? [];
        const chosen = new Set(this.d.roomIds);
        const active = sortPlaces(all.filter((r) => r.active !== false)).map((r) => r.id);
        const others = [...chosen].filter((id) => !active.includes(id));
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
        const ids = (k) => (this.errors[k] ? `special-${k}-error` : null);
        return { label: ids('label'), change: ids('change') };
    }

    get hasErrors() {
        return Object.keys(this.errors).length > 0;
    }

    get errorSummary() {
        const n = Object.keys(this.errors).length;
        return n === 1 ? 'One thing to fix before saving.' : `${n} things to fix before saving.`;
    }

    get savingAttr() {
        return this.saving ? 'true' : null;
    }

    /** The draft changed: the host keeps it; the errors it may have fixed go (Save checks everything again). */
    edit(changes, clears) {
        this._draft = { ...this._draft, ...changes };
        if (clears.some((k) => k in this.errors)) this.errors = Object.fromEntries(Object.entries(this.errors).filter(([k]) => !clears.includes(k)));
        this.dispatchEvent(new CustomEvent('draftchange', { detail: { draft: this._draft } }));
    }

    editField(event) {
        const { special } = event.target.dataset;
        // Times are judged together and with what the day changes; the date also decides what it changes.
        const clears = TIMES.includes(special) ? [...TIMES, 'change'] : special === 'date' ? ['date', 'change', 'repeatUntil'] : [special];
        this.edit({ [special]: event.target.value }, clears);
    }

    chooseClosed(event) {
        this.edit({ closed: event.target.value === 'closed' }, [...TIMES, 'change']);
    }

    toggleRepeat(event) {
        this.edit({ repeats: event.target.checked }, ['repeatUntil']);
    }

    /** A room ticked or unticked: what it changes, and whether the date already closes those rooms, are judged again. */
    toggleRoom(event) {
        const { id } = event.target.dataset;
        const rooms = this.d.roomIds.filter((r) => r !== id);
        this.edit({ roomIds: event.target.checked ? [...rooms, id] : rooms }, ['rooms', 'change', 'date']);
    }

    /** Escape closes it only while nothing has changed; once something has, Cancel is there to throw it away. */
    editorKey(event) {
        if (event.key === 'Escape' && !this.changed) this.cancel();
    }

    cancel() {
        this.errors = {};
        this.dispatchEvent(new CustomEvent('cancel'));
    }

    save() {
        const d = this.d;
        const held = (this.data?.center?.specialDays ?? []).find((x) => x.id === d.id);
        const errors = specialDayProblems(d, { data: this.data ?? {}, words: this.words, others: otherSpecialDays(d, this.data, this.sent ?? []) });
        this.errors = errors;
        if (Object.keys(errors).length) {
            this.focusAfter = '[aria-invalid="true"], [data-invalid="true"], .focus-error';
            this.dispatchEvent(new CustomEvent('refused', { detail: { errors } }));
            return;
        }
        this.dispatchEvent(new CustomEvent('save', { detail: { draft: d, record: specialDayRecord(d, held) } }));
    }

    renderedCallback() {
        if (!this.focusAfter) return;
        const target = this.template.querySelector(this.focusAfter);
        this.focusAfter = null;
        if (target) target.focus();
    }
}
