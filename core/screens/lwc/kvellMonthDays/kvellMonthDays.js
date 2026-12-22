// @ts-check
import { LightningElement, api } from 'lwc';
import { addDays, fullDate, monthYear } from 'c/kvellDateTime';

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

/**
 * The same day `n` months on, kept inside the month (Jan 31 + 1 month is Feb 28).
 * @param {string} value "YYYY-MM-DD"
 * @param {number} n
 * @returns {string}
 */
function addMonths(value, n) {
    const [y, m, d] = value.split('-').map(Number);
    const first = new Date(Date.UTC(y, m - 1 + n, 1));
    const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
    return `${first.getUTCFullYear()}-${String(first.getUTCMonth() + 1).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`;
}

/** @param {string} value "YYYY-MM-DD" @returns {number} Monday 0 to Sunday 6 */
const weekdayOf = (value) => (new Date(`${value}T00:00:00Z`).getUTCDay() + 6) % 7;

/**
 * Kvell's one month of days (A5, D277): the month's name with its two arrows over a grid of days, Monday
 * first, today a bold blue number, the chosen day shaded with a full outline (D73). Coverage's date
 * (`kvellMonth`) and every date field (`kvellDateField`) draw their calendar with it, so a change to how
 * a month looks or moves is made here once. It holds no dialog, place or Escape: whoever holds it does.
 * The arrow keys move a day or a week, Page Up and Page Down a month, Home and End the week's ends; the
 * month arrows change the month shown.
 *
 * Inputs: `value` (the chosen day, or ''), `today`, `start` (the day to open on and keep; without it the
 * month opens on `value`, else `today`), `min` and `max` (days outside them can't be picked).
 * Event: `pick` { value }.
 * Method: `focusDay()` puts focus on the day that takes it.
 *
 * Types: written as comments the TypeScript checker reads (`npm run types`).
 */
export default class KvellMonthDays extends LightningElement {
    /** @type {string} */
    @api today = '';
    /** @type {string | undefined} */
    @api min = '';
    /** @type {string | undefined} */
    @api max = '';
    _value = '';
    _start = '';
    month = ''; // the month shown, as its first day
    active = ''; // the day that takes focus
    focusing = false;

    /** @type {string} */
    @api
    get value() {
        return this._value;
    }
    set value(v) {
        this._value = v ?? '';
        const start = this._start || this._value || this.today;
        if (start) this.goTo(start, false);
    }

    /** @type {string} */
    @api
    get start() {
        return this._start;
    }
    set start(v) {
        this._start = v ?? '';
        if (this._start) this.goTo(this._start, false);
    }

    @api
    focusDay() {
        this.focusing = true;
        this.place();
    }

    renderedCallback() {
        this.place();
    }

    place() {
        if (!this.focusing) return;
        // The template is this component's shadow root; a day is a button.
        const day = /** @type {HTMLElement | null} */ (/** @type {ShadowRoot} */ (this.template).querySelector(`.day[data-value="${this.active}"]`));
        if (!day) return;
        this.focusing = false;
        day.focus();
    }

    get monthName() {
        return this.month ? monthYear(this.month) : '';
    }

    get weekdays() {
        return WEEKDAYS.map((full) => ({ full, name: full.charAt(0) }));
    }

    /** @param {string} value */
    outside(value) {
        return Boolean((this.min && value < this.min) || (this.max && value > this.max));
    }

    /** The month's weeks, Monday first, each day a button (blank cells before the 1st and after the last). */
    get weeks() {
        if (!this.month) return [];
        const lead = weekdayOf(this.month);
        const [y, m] = this.month.split('-').map(Number);
        const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
        /** @type {(string | null)[]} */
        const cells = [...Array(lead).fill(null), ...Array.from({ length: days }, (_, i) => addDays(this.month, i))];
        while (cells.length % 7) cells.push(null);
        /** @type {{ key: string, days: object[] }[]} */
        const weeks = [];
        for (let i = 0; i < cells.length; i += 7) {
            weeks.push({
                key: `w${i}`,
                days: cells.slice(i, i + 7).map((value, j) => {
                    if (!value) return { key: `b${i + j}` };
                    const chosen = value === this._value;
                    const isToday = value === this.today;
                    return {
                        key: value,
                        value,
                        number: Number(value.slice(8)),
                        tabindex: value === this.active ? '0' : '-1',
                        selected: chosen ? 'true' : 'false',
                        current: isToday ? 'date' : null,
                        disabled: this.outside(value),
                        label: `${fullDate(value)}${isToday ? ', today' : ''}`,
                        className: `day kv-focus${chosen ? ' kv-selected' : ''}${isToday ? ' kv-today-number' : ''}`
                    };
                })
            });
        }
        return weeks;
    }

    /**
     * @param {string} value
     * @param {boolean} focus
     */
    goTo(value, focus) {
        this.active = value;
        this.month = `${value.slice(0, 7)}-01`;
        if (focus) this.focusing = true;
    }

    /** @param {{ currentTarget: { dataset: { value: string } } }} event a day (data-value) */
    pick(event) {
        this.dispatchEvent(new CustomEvent('pick', { detail: { value: event.currentTarget.dataset.value } }));
    }

    /** @param {{ currentTarget: { dataset: { by: string } } }} event the previous or next month (data-by) */
    moveMonth(event) {
        this.goTo(addMonths(this.active, Number(event.currentTarget.dataset.by)), false);
    }

    /** @param {KeyboardEvent} event */
    dayKey(event) {
        /** @type {Record<string, number>} */
        const moves = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
        const weekday = weekdayOf(this.active);
        /** @type {string | null} */
        let next = null;
        if (event.key in moves) next = addDays(this.active, moves[event.key]);
        else if (event.key === 'PageUp') next = addMonths(this.active, -1);
        else if (event.key === 'PageDown') next = addMonths(this.active, 1);
        else if (event.key === 'Home') next = addDays(this.active, -weekday);
        else if (event.key === 'End') next = addDays(this.active, 6 - weekday);
        if (!next) return;
        event.preventDefault();
        this.goTo(next, true);
    }
}
