import { LightningElement, api } from 'lwc';
import { addDays, isDate } from 'c/coverageRules';
import { word, count } from 'c/kvellWords';
import { longDate, monthDay } from 'c/kvellDateTime';
import { compareNames, nameOf } from 'c/coveragePlaces';
import { planNotReturning, currentBlocks } from 'c/kvellUsualSchedule';
import { NO_SAVES, send as track, settle, failedWords } from 'c/kvellSaveTracker';
import { escapeKeeps } from 'c/kvellAskFirst';

/** ["a", "b", "c"] as "a, b and c". */
const andList = (list) => (list.length > 1 ? `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}` : list[0] ?? '');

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
 */
export default class KvellNewYear extends LightningElement {
    @api data;
    @api today;
    @api from = '';
    dateError = '';
    ticked = [];
    asking = false;
    status = '';
    saves = NO_SAVES;
    focusNext = null;
    _saved;

    @api
    get saved() {
        return this._saved;
    }
    set saved(value) {
        this._saved = value;
        const { saves, settled } = settle(this.saves, value);
        if (!settled) return;
        this.saves = saves;
        if (!value.ok) {
            this.status = failedWords("Who isn't returning wasn't saved", value.error);
            return;
        }
        const names = andList(settled.names);
        this.ticked = [];
        this.status = settled.inactiveNow
            ? `${names} ${settled.names.length === 1 ? 'is' : 'are'} now inactive.`
            : `${names}: on no ${word('usualSchedule', this.words)} from ${monthDay(settled.from)}. On or after that day, tick them here again to make them inactive.`;
    }

    get words() {
        return this.data?.words;
    }

    /** The first day, when one is chosen and it is today or later. */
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

    /** SETUP-109: the day typed or picked: today or later, else said and not taken. */
    chooseDate(event) {
        const field = event.target;
        const value = field.value ?? '';
        if (!value) {
            this.dateError = '';
            this.dispatchEvent(new CustomEvent('newyear', { detail: { from: '' } }));
            return;
        }
        if (field.unreadable || !isDate(value)) {
            this.dateError = 'Write a date, such as Sep 1.';
            return;
        }
        if (value < this.today) {
            this.dateError = 'Choose today or a later day: the days before today stay as they were.';
            return;
        }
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
            .filter((t) => t.active !== false)
            .sort((a, b) => compareNames(nameOf(a), nameOf(b)) || (a.id < b.id ? -1 : 1))
            .map((t) => {
                // Their schedule already ends before the first day: said, so the admin sees what was done.
                const ending = currentBlocks(data, t.id, this.today).length > 0 && currentBlocks(data, t.id, on).length === 0;
                return {
                    id: t.id,
                    name: nameOf(t),
                    note: ending ? `On no ${schedule} from ${monthDay(on)}` : '',
                    checked: this.ticked.includes(t.id),
                    label: `${nameOf(t)} isn't returning`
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

    get plan() {
        return planNotReturning(this.data, this.today, this.on, this.ticked);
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

    /** The question, saying exactly what will happen and what won't. */
    get question() {
        const names = andList(this.ticked.map((id) => nameOf((this.data?.teachers ?? []).find((t) => t.id === id))));
        const schedule = word('usualSchedule', this.words);
        const on = this.on;
        if (on === this.today) return `${names}: make inactive from today? Their ${schedule} ends yesterday. Nobody is deleted, and Undo takes it back.`;
        return `${names}: not returning from ${longDate(on, this.today)}? Their ${schedule} ends on ${longDate(addDays(on, -1), this.today)}, so today's coverage stays as it is. Kvell can only make someone inactive from today: on or after ${monthDay(on)}, tick them here again to make them inactive. Nobody is deleted, and Undo takes it back.`;
    }

    get confirmLabel() {
        return this.on === this.today ? 'Make inactive' : 'End their schedule';
    }

    confirmLeavers() {
        const plan = this.plan;
        this.asking = false;
        if (!plan.ok) {
            this.status = plan.why;
            return;
        }
        const names = plan.change.teacherIds.map((id) => nameOf((this.data?.teachers ?? []).find((t) => t.id === id)));
        const out = track(this.saves, plan.change, { names, from: plan.change.startDate, inactiveNow: plan.inactiveNow }, 'new-year');
        this.saves = out.saves;
        this.status = plan.said;
        this.focusNext = '[data-action="leavers"]';
        this.dispatchEvent(new CustomEvent('save', { detail: { change: out.change } }));
    }

    cancelAsk() {
        this.asking = false;
        this.focusNext = '[data-action="leavers"]';
    }

    askKey(event) {
        if (escapeKeeps(event)) this.cancelAsk();
    }

    renderedCallback() {
        if (!this.focusNext) return;
        const target = this.template.querySelector(this.focusNext);
        this.focusNext = null;
        if (target) target.focus();
    }
}
