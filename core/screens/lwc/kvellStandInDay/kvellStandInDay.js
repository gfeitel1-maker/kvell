// @ts-check
/** @import { Records, Id, DateText, Stretch } from 'kvell/types' */
import { LightningElement, api } from 'lwc';
import { standInFor } from 'c/kvellRules';
import { NO_NAME, spoken } from 'c/kvellGrid';
import { shortDate, toMinutes } from 'c/kvellDateTime';

/**
 * R38, R40, SHOW-161, SHOW-177 (D163, D175): who is in an absent teacher's place on Today, or could be.
 * A day of one shift, or one someone can take whole, is one stand-in (kvellStandIn). When nobody can take
 * the whole day, or each shift already has its own person, it shows each shift as its own stand-in, in
 * time order, so one person is put in, and taken out, for each.
 *
 * When a change sent from one of them redraws the other way (a second shift's Put in making one person's
 * day, or the day's Take out opening the shifts), what was done is still said, and focus goes to the new
 * heading (SHOW-161).
 *
 * Inputs: `data` (the rules input), `date`, `teacherId` (the absent teacher), `saved` (the frame's answer
 * to a change sent with a token, passed to each). Events: `save` { change }, passed on from each.
 */
export default class KvellStandInDay extends LightningElement {
    /** @type {Id | undefined} */
    @api teacherId;
    /** @type {DateText | undefined} */
    @api date;
    /** What was done, carried over a redraw; and the change it is waiting on. */
    carried = '';
    /** @type {{ token: unknown, mode: boolean, words: string, data: Records | undefined, ok: boolean } | null} */
    sent = null;
    focusNext = false;
    /** @type {Records | undefined} */
    records;
    /** @type {unknown} */
    answered;

    /** @type {Records | undefined} */
    @api
    get data() {
        return this.records;
    }
    set data(value) {
        this.records = value;
        this.carry();
    }

    @api
    get saved() {
        return this.answered;
    }
    set saved(value) {
        this.answered = value;
        const answer = /** @type {{ token?: unknown, ok?: boolean } | null | undefined} */ (value);
        if (this.sent && answer && answer.token === this.sent.token) this.sent = { ...this.sent, ok: Boolean(answer.ok) };
        this.carry();
    }

    get answer() {
        return this.records && this.date && this.teacherId ? standInFor(this.records, this.date, this.teacherId) : null;
    }

    /**
     * SHOW-177: a day of two shifts or more is taken shift by shift: with nobody in their place yet, when
     * nobody can take the whole day; with someone, unless one person is in for every shift (ACT-79).
     */
    get byShift() {
        const answer = this.answer;
        if (!answer?.allDay || answer.shifts.length < 2) return false;
        const covers = answer.covers;
        if (!covers.length) return answer.byShift;
        const people = new Set(covers.map((c) => c.teacherId));
        const overlaps = (/** @type {Stretch} */ c, /** @type {Stretch} */ p) => toMinutes(c.start) < toMinutes(p.end) && toMinutes(c.end) > toMinutes(p.start);
        const touches = (/** @type {{ pieces: readonly Stretch[] }} */ s) => covers.some((c) => s.pieces.some((p) => overlaps(c, p)));
        return people.size > 1 || !answer.shifts.every(touches);
    }

    get absentName() {
        return (this.records?.teachers ?? []).find((t) => t.id === this.teacherId)?.name?.trim() || NO_NAME;
    }

    get heading() {
        return `In ${this.absentName}'s place`;
    }

    get shiftsNote() {
        return this.answer?.covers.length
            ? `${this.absentName}'s day on ${shortDate(this.date)} is taken one shift at a time.`
            : `Nobody can take ${this.absentName}'s whole day on ${shortDate(this.date)}, so each shift can have its own person.`;
    }

    /** The shifts, one stand-in each, by their start. */
    get shiftPanels() {
        return (this.answer?.shifts ?? []).map((s) => ({ key: s.start, start: s.start }));
    }

    /** The whole day's stand-in is told what was done before it was drawn (SHOW-161). */
    get wholeSaid() {
        return this.byShift ? '' : this.carried;
    }

    /**
     * What a change says once done, as the stand-in that sent it would have said it.
     * @param {{ type?: string, teacherId?: Id, standIn?: { teacherId: Id, shift?: Stretch } } | undefined} change
     */
    wordsFor(change) {
        const name = (/** @type {Id} */ id) => (this.records?.teachers ?? []).find((t) => t.id === id)?.name?.trim() || NO_NAME;
        if (change?.type === 'standIn' && change.standIn) {
            const shift = change.standIn.shift ? `, ${spoken(change.standIn.shift.start, change.standIn.shift.end)}` : '';
            return `Put ${name(change.standIn.teacherId)} in for ${this.absentName}${shift}.`;
        }
        return `Took ${name(/** @type {Id} */ (change?.teacherId))} out of ${this.absentName}'s place.`;
    }

    /** @param {CustomEvent} event a stand-in sent a change: passed on as this one's */
    passSave(event) {
        const change = event.detail?.change;
        this.carried = '';
        this.sent = { token: change?.token, mode: this.byShift, words: this.wordsFor(change), data: this.records, ok: false };
        this.dispatchEvent(new CustomEvent('save', { detail: event.detail }));
    }

    /** SHOW-161: once the change is done and the records read again, a redraw the other way keeps its words. */
    carry() {
        const sent = this.sent;
        if (!sent?.ok) return;
        if (this.byShift !== sent.mode) {
            this.carried = sent.words;
            this.focusNext = true;
            this.sent = null;
        } else if (this.records !== sent.data) {
            this.sent = null;
        }
    }

    renderedCallback() {
        if (!this.focusNext) return;
        this.focusNext = false;
        const template = /** @type {ShadowRoot} */ (this.template);
        if (this.byShift) /** @type {HTMLElement | null} */ (template.querySelector('[data-focus="heading"]'))?.focus();
        else /** @type {{ focusHeading(): void } | null} */ (/** @type {unknown} */ (template.querySelector('c-kvell-stand-in')))?.focusHeading();
    }
}
