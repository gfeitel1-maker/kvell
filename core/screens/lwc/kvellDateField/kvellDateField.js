// @ts-check
import { LightningElement, api } from 'lwc';
import { readDate, shortDate, fullDate, monthYear, localToday } from 'c/kvellDateTime';
import { fieldIds, shownError, describedBy, takeValue, typing, commit, focusInput } from 'c/kvellTypedField';

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const DAY_MS = 86400000;
const ISO = /^\d{4}-\d{2}-\d{2}$/;

const pad = (/** @type {number} */ n) => String(n).padStart(2, '0');
const iso = (/** @type {number} */ y, /** @type {number} */ m, /** @type {number} */ d) => `${y}-${pad(m)}-${pad(d)}`;
const asDate = (/** @type {string} */ value) => new Date(`${value}T00:00:00Z`);
const fromDate = (/** @type {Date} */ d) => d.toISOString().slice(0, 10);

/**
 * The date `n` days after "YYYY-MM-DD".
 * @param {string} value
 * @param {number} n
 * @returns {string}
 */
function addDays(value, n) {
    return fromDate(new Date(asDate(value).getTime() + n * DAY_MS));
}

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
    return iso(first.getUTCFullYear(), first.getUTCMonth() + 1, Math.min(d, last));
}

/**
 * Kvell's one date field (U5). A text box, one Tab stop with one name, that takes a date however it
 * is typed ("12/8", "Dec 8") and shows it the Kvell way ("Tue, Dec 8") once the admin leaves it or
 * presses Enter, with a month calendar to pick from: opened by the calendar button at the box's end,
 * by clicking the box, or by the Down arrow. In the calendar the arrow keys move a day or a week,
 * Page Up and Page Down a month, Home and End the week's ends; Enter picks, Escape closes it and
 * focus returns to the box. The calendar floats over the page (overlay plane), so a scrolling panel
 * never clips it; it closes when the page scrolls and follows the box when the window is resized.
 *
 * Inputs: `label`, `value` ("YYYY-MM-DD" or ''), `hint`, `error` (the screen's own, shown first),
 * `required`, `disabled`, `min`, `max`, `today` (the center's today, for "today" and the mark in the
 * calendar). It fires `change` (not bubbling) when the value changes; `event.target.value` and
 * `event.target.dataset` read as from a native box. Text it can't read is never taken as blank: the
 * value is the text as typed (no screen's check takes it as a date), `unreadable` is true, and it
 * says so. Escape while typing takes what is typed first.
 *
 * Types: written as comments the TypeScript checker reads (`npm run types`).
 */
export default class KvellDateField extends LightningElement {
    static delegatesFocus = true;

    /** @type {string} */
    @api label = '';
    /** @type {string} */
    @api hint = '';
    /** @type {string | undefined} */
    @api error = '';
    /** @type {boolean} */
    @api required = false;
    /** @type {boolean} */
    @api disabled = false;
    /** @type {string | undefined} */
    @api min = '';
    /** @type {string | undefined} */
    @api max = '';
    /** @type {string | null | undefined} */
    @api today = '';

    ids = fieldIds('kv-date');
    text = '';
    cantRead = false;

    /** What was typed can't be read as a date: the value is the text as typed, never blank. */
    @api
    get unreadable() {
        return this.cantRead;
    }
    open = false;
    month = ''; // the calendar's month, as its first day
    active = ''; // the calendar's focused day
    place = '';
    _value = '';
    editing = false;
    focusDay = false;
    closeOnScroll = () => this.close(false);
    placeOnResize = () => this.placeUnder();

    @api
    get value() {
        return this._value;
    }
    /** @param {unknown} v */
    set value(v) {
        // A value that isn't a date (typed text handed back, or a draft kept with it) shows as it is,
        // marked unreadable, never as a blank box: so it can be seen and fixed, and emptying the box
        // is a change (to no date) like any other.
        const raw = v ? String(v) : '';
        const isDate = ISO.test(raw);
        takeValue(this, raw, isDate ? shortDate(raw, this.base) : raw);
        if (!this.editing && raw && !isDate) this.cantRead = true;
    }

    @api
    focus() {
        focusInput(this);
    }

    /** @returns {string} */
    get base() {
        // The test checked today is a date.
        return /^\d{4}-\d{2}-\d{2}$/.test(this.today ?? '') ? /** @type {string} */ (this.today) : localToday();
    }
    get inputId() {
        return this.ids.inputId;
    }
    get hintId() {
        return this.ids.hintId;
    }
    get errorId() {
        return this.ids.errorId;
    }
    get dialogId() {
        return `${this.ids.uid}-calendar`;
    }
    /** @returns {string} */
    get shownError() {
        return shownError(this, 'Write a date such as 12/8 or Dec 8.');
    }
    get invalid() {
        return this.shownError ? 'true' : 'false';
    }
    get ariaRequired() {
        return this.required ? 'true' : 'false';
    }
    get expanded() {
        return this.open ? 'true' : 'false';
    }
    get describedBy() {
        return describedBy(this);
    }
    get calendarLabel() {
        return `Choose ${this.label ? this.label.replace(/\s*\(required\)$/, '').toLowerCase() : 'a date'} from a calendar`;
    }
    get monthName() {
        return monthYear(this.month);
    }
    get weekdays() {
        return WEEKDAYS.map((full) => ({ full, name: full.charAt(0) }));
    }
    /** @param {string} value */
    outside(value) {
        return (this.min && value < this.min) || (this.max && value > this.max);
    }
    /** The month's weeks, Monday first, each day a button (blank cells before the 1st and after the last). */
    get weeks() {
        const first = asDate(this.month);
        const lead = (first.getUTCDay() + 6) % 7;
        const days = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
        /** @type {(string | null)[]} */
        const cells = [...Array(lead).fill(null), ...Array.from({ length: days }, (_, i) => addDays(this.month, i))];
        while (cells.length % 7) cells.push(null);
        /** @type {{ key: string, days: object[] }[]} */
        const weeks = [];
        for (let i = 0; i < cells.length; i += 7) {
            weeks.push({
                key: `w${i}`,
                days: cells.slice(i, i + 7).map((value, j) => {
                    if (!value) return { key: `b${i + j}`, blank: true };
                    const chosen = value === this._value;
                    const isToday = value === this.base;
                    const off = Boolean(this.outside(value));
                    return {
                        key: value,
                        value,
                        number: Number(value.slice(8)),
                        tabindex: value === this.active ? '0' : '-1',
                        selected: chosen ? 'true' : 'false',
                        current: isToday ? 'date' : null,
                        disabled: off,
                        label: `${fullDate(value)}${isToday ? ', today' : ''}`,
                        className: `day kv-focus${chosen ? ' kv-selected' : ''}${isToday ? ' kv-today-number' : ''}`
                    };
                })
            });
        }
        return weeks;
    }

    /** @param {Event & { target: HTMLInputElement }} event */
    typing(event) {
        typing(this, event);
        if (this.open) this.close(false);
    }

    commit() {
        commit(this, (typedText) => readDate(typedText, { today: this.base }), (date) => shortDate(date, this.base));
    }

    /**
     * Take a value: show it the Kvell way and tell the screen when it changed.
     * @param {string} next
     * @param {boolean} always
     */
    set(next, always) {
        if (next) this.text = shortDate(next, this.base);
        // The template is this component's shadow root, and the box is always in it.
        const input = /** @type {HTMLInputElement} */ (/** @type {ShadowRoot} */ (this.template).querySelector('input'));
        input.value = this.text;
        if (next !== this._value || always) {
            this._value = next;
            this.dispatchEvent(new CustomEvent('change'));
        }
    }

    /** @param {KeyboardEvent} event */
    key(event) {
        if (event.key === 'Enter') {
            if (this.open) this.close(false);
            this.commit();
        } else if (event.key === 'ArrowDown') {
            event.preventDefault();
            this.show(true);
        } else if (event.key === 'Escape' && this.open) {
            event.stopPropagation();
            this.close(false);
        } else if (event.key === 'Escape' && this.editing) {
            // What is being typed is taken first; the Escape then goes on to whatever closes.
            this.commit();
        }
    }

    clickBox() {
        if (!this.open) this.show(false);
    }

    toggle() {
        if (this.open) this.close(true);
        else this.show(true);
    }

    /**
     * Open the calendar on the box's date (or today), under the box or above it when there's no room.
     * @param {boolean} toDay
     */
    show(toDay) {
        if (this.disabled) return;
        const start = readDate(this.text, { today: this.base }) || (ISO.test(this._value) ? this._value : '') || this.base;
        this.active = start;
        this.month = `${start.slice(0, 7)}-01`;
        this.placeUnder();
        this.open = true;
        this.focusDay = toDay;
        window.addEventListener('scroll', this.closeOnScroll, true);
        window.addEventListener('resize', this.placeOnResize);
    }

    /** Under the box, or above it when there's no room below; kept inside the window. */
    placeUnder() {
        // The template is this component's shadow root, and the box is always in it.
        const box = /** @type {HTMLElement} */ (/** @type {ShadowRoot} */ (this.template).querySelector('.field-box')).getBoundingClientRect();
        const height = 340;
        const below = box.bottom + 4;
        const top = below + height > window.innerHeight && box.top - height - 4 > 0 ? box.top - height - 4 : below;
        const left = Math.max(8, Math.min(box.left, window.innerWidth - 300));
        this.place = `top: ${Math.round(top)}px; left: ${Math.round(left)}px;`;
    }

    /** @param {boolean} toBox */
    close(toBox) {
        this.open = false;
        window.removeEventListener('scroll', this.closeOnScroll, true);
        window.removeEventListener('resize', this.placeOnResize);
        // The template is this component's shadow root.
        if (toBox) /** @type {ShadowRoot} */ (this.template).querySelector('input')?.focus();
    }

    disconnectedCallback() {
        window.removeEventListener('scroll', this.closeOnScroll, true);
        window.removeEventListener('resize', this.placeOnResize);
    }

    renderedCallback() {
        if (this.focusDay && this.open) {
            this.focusDay = false;
            // The template is this component's shadow root; a day is a button.
            /** @type {HTMLElement | null} */ (/** @type {ShadowRoot} */ (this.template).querySelector(`.day[data-value="${this.active}"]`))?.focus();
        }
    }

    /**
     * Clicks in the calendar keep focus where it is, so the calendar doesn't close under the click.
     * @param {Event} event
     */
    holdFocus(event) {
        event.preventDefault();
    }

    /**
     * Focus leaving the field and its calendar closes the calendar.
     * @param {FocusEvent} event
     */
    leave(event) {
        // Focus moves to an element, or to nothing.
        const to = /** @type {Node | null} */ (event.relatedTarget);
        // The template is this component's shadow root, and the field's wrapper is always in it.
        if (this.open && !(to && /** @type {HTMLElement} */ (/** @type {ShadowRoot} */ (this.template).querySelector('.date')).contains(to))) this.close(false);
    }

    /** @param {{ currentTarget: { dataset: { value: string } } }} event a day of the calendar (data-value) */
    pick(event) {
        const { value } = event.currentTarget.dataset;
        this.cantRead = false;
        this.editing = false;
        this.close(true);
        this.set(value, false);
    }

    /** @param {{ currentTarget: { dataset: { by: string } } }} event the previous or next month (data-by) */
    moveMonth(event) {
        this.goTo(addMonths(this.active, Number(event.currentTarget.dataset.by)), false);
    }

    /**
     * @param {string} value
     * @param {boolean} toDay
     */
    goTo(value, toDay) {
        this.active = value;
        this.month = `${value.slice(0, 7)}-01`;
        this.focusDay = toDay;
    }

    /** @param {KeyboardEvent} event */
    dayKey(event) {
        /** @type {Record<string, number>} */
        const moves = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
        const weekday = (asDate(this.active).getUTCDay() + 6) % 7;
        /** @type {string | null} */
        let next = null;
        if (event.key in moves) next = addDays(this.active, moves[event.key]);
        else if (event.key === 'PageUp') next = addMonths(this.active, -1);
        else if (event.key === 'PageDown') next = addMonths(this.active, 1);
        else if (event.key === 'Home') next = addDays(this.active, -weekday);
        else if (event.key === 'End') next = addDays(this.active, 6 - weekday);
        else if (event.key === 'Escape') {
            event.stopPropagation();
            this.close(true);
            return;
        }
        if (!next) return;
        event.preventDefault();
        this.goTo(next, true);
    }

    /** @param {KeyboardEvent} event */
    calendarKey(event) {
        if (event.key === 'Escape') {
            event.stopPropagation();
            this.close(true);
        }
    }
}
