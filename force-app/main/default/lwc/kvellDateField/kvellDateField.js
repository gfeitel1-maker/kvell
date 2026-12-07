import { LightningElement, api } from 'lwc';

let nextId = 1;
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const DAY_MS = 86400000;

const pad = (n) => String(n).padStart(2, '0');
const iso = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`;
const asDate = (value) => new Date(`${value}T00:00:00Z`);
const fromDate = (d) => d.toISOString().slice(0, 10);
const realDate = (y, m, d) => m >= 1 && m <= 12 && d >= 1 && fromDate(new Date(Date.UTC(y, m - 1, d))) === iso(y, m, d);

/** The date `n` days after "YYYY-MM-DD". */
function addDays(value, n) {
    return fromDate(new Date(asDate(value).getTime() + n * DAY_MS));
}

/** The same day `n` months on, kept inside the month (Jan 31 + 1 month is Feb 28). */
function addMonths(value, n) {
    const [y, m, d] = value.split('-').map(Number);
    const first = new Date(Date.UTC(y, m - 1 + n, 1));
    const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
    return iso(first.getUTCFullYear(), first.getUTCMonth() + 1, Math.min(d, last));
}

/** Today in this computer's own calendar, as "YYYY-MM-DD". */
function localToday() {
    const now = new Date();
    return iso(now.getFullYear(), now.getMonth() + 1, now.getDate());
}

/**
 * "2026-12-08" as "Tue, Dec 8", the way Kvell writes a day everywhere, with the year added when it
 * isn't the year of `today` ("Fri, Jun 11, 2027"). '' stays ''.
 */
export function dateLabel(value, today) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value ?? '')) return '';
    const sameYear = (today ?? '').slice(0, 4) === value.slice(0, 4);
    return new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric', ...(sameYear ? {} : { year: 'numeric' }) }).format(asDate(value));
}

/**
 * What the admin typed, as "YYYY-MM-DD", or null when it isn't a date. Blank is ''.
 * Accepts "2026-12-08", "12/8", "12/8/26", "12-8-2026", "Dec 8", "Tue, Dec 8, 2026", "8 December",
 * "today" and "tomorrow" (month before day, as US centers write it). A date written without a year
 * is the next one from two months before `today` on (SETUP-77): in December, "Jun 11" is next June
 * and "Nov 30" last week; "2/29" is the next leap day.
 */
export function readDate(text, today) {
    const s = String(text ?? '').trim().toLowerCase().replace(/(\d)(st|nd|rd|th)\b/g, '$1');
    if (!s) return '';
    const base = /^\d{4}-\d{2}-\d{2}$/.test(today ?? '') ? today : localToday();
    if (s === 'today') return base;
    if (s === 'tomorrow') return addDays(base, 1);
    let y;
    let m;
    let d;
    let match = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
    if (match) {
        [y, m, d] = match.slice(1).map(Number);
    } else if ((match = /^(\d{1,2})[/-](\d{1,2})(?:[/-](\d{2}|\d{4}))?$/.exec(s))) {
        [m, d] = [Number(match[1]), Number(match[2])];
        if (match[3]) y = match[3].length === 2 ? 2000 + Number(match[3]) : Number(match[3]);
    } else {
        // Words: an optional weekday, then "Dec 8" or "8 Dec", then an optional year.
        const words = s.replace(/,/g, ' ').split(/\s+/).filter((w) => !/^(mon|tue|wed|thu|fri|sat|sun)[a-z]*\.?$/.test(w));
        const month = (w) => MONTHS.indexOf(w.replace(/\.$/, '').slice(0, 3)) + 1;
        if (words.length >= 2 && words.length <= 3 && month(words[0]) && /^\d{1,2}$/.test(words[1])) [m, d] = [month(words[0]), Number(words[1])];
        else if (words.length >= 2 && words.length <= 3 && /^\d{1,2}$/.test(words[0]) && month(words[1])) [m, d] = [month(words[1]), Number(words[0])];
        else return null;
        if (words[2]) {
            if (!/^\d{4}$/.test(words[2])) return null;
            y = Number(words[2]);
        }
    }
    if (y === undefined) {
        // The next such date from two months ago on: dates are mostly typed ahead, a few just past.
        const cutoff = addDays(base, -61);
        const year = Number(base.slice(0, 4));
        for (let c = year - 1; c <= year + 4; c++) if (realDate(c, m, d) && iso(c, m, d) >= cutoff) return iso(c, m, d);
        return null;
    }
    return realDate(y, m, d) ? iso(y, m, d) : null;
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
 * `event.target.dataset` read as from a native box. Text it can't read gives '' and says so.
 */
export default class KvellDateField extends LightningElement {
    static delegatesFocus = true;

    @api label = '';
    @api hint = '';
    @api error = '';
    @api required = false;
    @api disabled = false;
    @api min = '';
    @api max = '';
    @api today = '';

    uid = `kv-date-${nextId++}`;
    text = '';
    unreadable = false;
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
    set value(v) {
        this._value = /^\d{4}-\d{2}-\d{2}$/.test(v ?? '') ? v : '';
        if (!this.editing) {
            this.text = dateLabel(this._value, this.base);
            this.unreadable = false;
        }
    }

    @api
    focus() {
        this.template.querySelector('input')?.focus();
    }

    get base() {
        return /^\d{4}-\d{2}-\d{2}$/.test(this.today ?? '') ? this.today : localToday();
    }
    get inputId() {
        return `${this.uid}-input`;
    }
    get hintId() {
        return `${this.uid}-hint`;
    }
    get errorId() {
        return `${this.uid}-error`;
    }
    get dialogId() {
        return `${this.uid}-calendar`;
    }
    get shownError() {
        return this.error || (this.unreadable ? 'Write a date such as 12/8 or Dec 8.' : '');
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
        return [this.hint ? this.hintId : '', this.shownError ? this.errorId : ''].filter(Boolean).join(' ') || null;
    }
    get calendarLabel() {
        return `Choose ${this.label ? this.label.replace(/\s*\(required\)$/, '').toLowerCase() : 'a date'} from a calendar`;
    }
    get monthName() {
        return new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'long', year: 'numeric' }).format(asDate(this.month));
    }
    get weekdays() {
        return WEEKDAYS.map((full) => ({ full, name: full.charAt(0) }));
    }
    outside(value) {
        return (this.min && value < this.min) || (this.max && value > this.max);
    }
    /** The month's weeks, Monday first, each day a button (blank cells before the 1st and after the last). */
    get weeks() {
        const first = asDate(this.month);
        const lead = (first.getUTCDay() + 6) % 7;
        const days = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
        const cells = [...Array(lead).fill(null), ...Array.from({ length: days }, (_, i) => addDays(this.month, i))];
        while (cells.length % 7) cells.push(null);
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
                        label: `${new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }).format(asDate(value))}${isToday ? ', today' : ''}`,
                        className: `day kv-focus${chosen ? ' chosen' : ''}${isToday ? ' is-today' : ''}`
                    };
                })
            });
        }
        return weeks;
    }

    typing(event) {
        // The box's own input event stays inside: the screen hears one change, with the date read.
        event.stopPropagation();
        this.editing = true;
        this.text = event.target.value;
        this.unreadable = false;
        if (this.open) this.close(false);
    }

    commit() {
        this.editing = false;
        const read = readDate(this.text, this.base);
        this.unreadable = read === null;
        this.set(read ?? '', read === null);
    }

    /** Take a value: show it the Kvell way and tell the screen when it changed. */
    set(next, always) {
        if (next) this.text = dateLabel(next, this.base);
        const input = this.template.querySelector('input');
        input.value = this.text;
        if (next !== this._value || always) {
            this._value = next;
            this.dispatchEvent(new CustomEvent('change'));
        }
    }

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
        }
    }

    clickBox() {
        if (!this.open) this.show(false);
    }

    toggle() {
        if (this.open) this.close(true);
        else this.show(true);
    }

    /** Open the calendar on the box's date (or today), under the box or above it when there's no room. */
    show(toDay) {
        if (this.disabled) return;
        const start = readDate(this.text, this.base) || this._value || this.base;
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
        const box = this.template.querySelector('.box').getBoundingClientRect();
        const height = 340;
        const below = box.bottom + 4;
        const top = below + height > window.innerHeight && box.top - height - 4 > 0 ? box.top - height - 4 : below;
        const left = Math.max(8, Math.min(box.left, window.innerWidth - 300));
        this.place = `top: ${Math.round(top)}px; left: ${Math.round(left)}px;`;
    }

    close(toBox) {
        this.open = false;
        window.removeEventListener('scroll', this.closeOnScroll, true);
        window.removeEventListener('resize', this.placeOnResize);
        if (toBox) this.template.querySelector('input')?.focus();
    }

    disconnectedCallback() {
        window.removeEventListener('scroll', this.closeOnScroll, true);
        window.removeEventListener('resize', this.placeOnResize);
    }

    renderedCallback() {
        if (this.focusDay && this.open) {
            this.focusDay = false;
            this.template.querySelector(`.day[data-value="${this.active}"]`)?.focus();
        }
    }

    /** Clicks in the calendar keep focus where it is, so the calendar doesn't close under the click. */
    holdFocus(event) {
        event.preventDefault();
    }

    /** Focus leaving the field and its calendar closes the calendar. */
    leave(event) {
        const to = event.relatedTarget;
        if (this.open && !(to && this.template.querySelector('.date').contains(to))) this.close(false);
    }

    pick(event) {
        const { value } = event.currentTarget.dataset;
        this.unreadable = false;
        this.editing = false;
        this.close(true);
        this.set(value, false);
    }

    moveMonth(event) {
        this.goTo(addMonths(this.active, Number(event.currentTarget.dataset.by)), false);
    }

    goTo(value, toDay) {
        this.active = value;
        this.month = `${value.slice(0, 7)}-01`;
        this.focusDay = toDay;
    }

    dayKey(event) {
        const moves = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
        const weekday = (asDate(this.active).getUTCDay() + 6) % 7;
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

    calendarKey(event) {
        if (event.key === 'Escape') {
            event.stopPropagation();
            this.close(true);
        }
    }
}
