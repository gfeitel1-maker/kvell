// @ts-check
/** @import { Records, Id, DateText, Stretch } from 'kvell/types' */
import { LightningElement, api } from 'lwc';
import { standInFor } from 'c/kvellRules';
import { NO_NAME } from 'c/kvellGrid';
import { shortDate, toMinutes } from 'c/kvellDateTime';

/**
 * R38, R40, SHOW-161, SHOW-177 (D163, D175): who is in an absent teacher's place on Today, or could be.
 * A day of one shift, or one someone can take whole, is one stand-in (kvellStandIn). When nobody can take
 * the whole day, or each shift already has its own person, it shows each shift as its own stand-in, in
 * time order, so one person is put in, and taken out, for each.
 *
 * Inputs: `data` (the rules input), `date`, `teacherId` (the absent teacher), `saved` (the frame's answer
 * to a change sent with a token, passed to each). Events: `save` { change }, passed on from each.
 */
export default class KvellStandInDay extends LightningElement {
    /** @type {Records | undefined} */
    @api data;
    /** @type {DateText | undefined} */
    @api date;
    /** @type {Id | undefined} */
    @api teacherId;
    /** @type {unknown} */
    @api saved;

    get answer() {
        return this.data && this.date && this.teacherId ? standInFor(this.data, this.date, this.teacherId) : null;
    }

    /**
     * SHOW-177: a day of two shifts or more is taken shift by shift: with nobody in their place yet, when
     * nobody can take the whole day; with someone, unless one person is in for every shift.
     */
    get byShift() {
        const answer = this.answer;
        if (!answer?.allDay || answer.shifts.length < 2) return false;
        const covers = answer.covers;
        if (!covers.length) return answer.byShift;
        const people = new Set(covers.map((c) => c.teacherId));
        const touches = (/** @type {Stretch} */ s) => covers.some((c) => toMinutes(c.start) < toMinutes(s.end) && toMinutes(c.end) > toMinutes(s.start));
        return people.size > 1 || !answer.shifts.every(touches);
    }

    get absentName() {
        return (this.data?.teachers ?? []).find((t) => t.id === this.teacherId)?.name?.trim() || NO_NAME;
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

    /** @param {CustomEvent} event a stand-in sent a change: passed on as this one's */
    passSave(event) {
        this.dispatchEvent(new CustomEvent('save', { detail: event.detail }));
    }
}
