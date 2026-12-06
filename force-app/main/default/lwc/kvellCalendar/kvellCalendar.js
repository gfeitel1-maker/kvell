import { LightningElement, api } from 'lwc';
import { roundUp, emptyView } from 'c/kvellRoundUp';
import { addDays, weekdayOf } from 'c/coverageRules';

const MOVES = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };

/**
 * Coverage's Week and Month views (D58, D90): the week or the month holding `date`, each day in the
 * shared marks by its problems and in words (how many are out, how many rooms are under or "All
 * covered", special days named), so no legend is needed (D55). Coverage's own Previous / Today /
 * Next moves `date` (SHOW-41); choosing a day opens it.
 *
 * Inputs: `data`, `today`, `date` (the date Coverage shows; today when not given), `view` ('week',
 * the default, or 'month'). Events: `openday` { date }; `needdata` { date, to } with the first and
 * last date worked out when the records held don't cover them all (the frame passes it on), once each.
 */
export default class KvellCalendar extends LightningElement {
    view = emptyView();
    input = { data: undefined, today: undefined, date: undefined, kind: 'week' };
    asked = '';
    focusDate = null; // the month's one Tab stop (roving), once the admin has moved it
    focusAfter = false;

    @api
    get data() {
        return this.input.data;
    }
    set data(value) {
        this.change({ data: value });
    }

    @api
    get today() {
        return this.input.today;
    }
    set today(value) {
        this.change({ today: value });
    }

    /** The date Coverage shows: the week or month holding it is drawn. */
    @api
    get date() {
        return this.input.date;
    }
    set date(value) {
        this.focusDate = null;
        this.change({ date: value });
    }

    /** 'week' or 'month'. */
    @api
    get kind() {
        return this.input.kind;
    }
    set kind(value) {
        this.change({ kind: value === 'month' ? 'month' : 'week' });
    }

    /** The week and month holding the date, as offsets from today's for the round-up. */
    change(changes) {
        this.input = { ...this.input, ...changes };
        const { data, today } = this.input;
        const date = this.input.date || today;
        const monday = (d) => addDays(d, 1 - weekdayOf(d));
        const months = (d) => Number(d.slice(0, 4)) * 12 + Number(d.slice(5, 7));
        const weeks = date && today ? Math.round((Date.parse(monday(date)) - Date.parse(monday(today))) / (7 * 86400000)) : 0;
        this.view = roundUp({ data, today, calendar: true, weeks, months: date && today ? months(date) - months(today) : 0 });
    }

    get hasData() {
        return Boolean(this.input.data && this.input.today);
    }

    get isWeek() {
        return this.input.kind !== 'month';
    }

    get weekName() {
        return `Week, ${this.view.weekLabel}`;
    }

    get monthName() {
        return `Month, ${this.view.month.label}`;
    }

    renderedCallback() {
        if (this.focusAfter) {
            this.focusAfter = false;
            this.template.querySelector(`.month button[tabindex="0"]`)?.focus();
        }
        const shown = this.view.shown;
        const range = this.input.data?.range;
        if (!shown || !range || (shown.from >= range.from && shown.to <= range.to)) return;
        const key = `${shown.from}|${shown.to}`;
        if (key === this.asked) return;
        this.asked = key;
        this.dispatchEvent(new CustomEvent('needdata', { detail: { date: shown.from, to: shown.to } }));
    }

    /** The month's days: only one is a Tab stop, the one moved to, else the date shown, else today, else the first (U18). */
    get monthDays() {
        const days = this.view.month.days.filter((d) => d.number);
        const stop = days.find((d) => d.date === this.focusDate) ?? days.find((d) => d.date === this.input.date) ?? days.find((d) => d.today) ?? days[0];
        return this.view.month.days.map((d) => ({ ...d, tabIndex: stop && d.date === stop.date ? '0' : '-1' }));
    }

    /** Arrow keys move a day or a week within the month, Home and End to its first and last day. */
    moveInMonth(event) {
        const days = this.view.month.days.filter((d) => d.number).map((d) => d.date);
        const at = event.target.dataset?.date;
        if (!days.includes(at)) return;
        let next;
        if (MOVES[event.key]) next = addDays(at, MOVES[event.key]);
        else if (event.key === 'Home') next = days[0];
        else if (event.key === 'End') next = days[days.length - 1];
        else return;
        event.preventDefault();
        if (!days.includes(next)) return;
        this.focusDate = next;
        this.focusAfter = true;
    }

    openDay(event) {
        this.dispatchEvent(new CustomEvent('openday', { detail: { date: event.currentTarget.dataset.date } }));
    }
}
