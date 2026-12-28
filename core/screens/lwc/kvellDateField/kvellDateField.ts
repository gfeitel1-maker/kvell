import { LightningElement, api } from 'lwc';
import { readDate, shortDate, localToday } from 'c/kvellDateTime';
import { fieldIds, shownError, describedBy, takeValue, typing, commit, focusInput } from 'c/kvellTypedField';

const ISO = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Kvell's one date field (U5). A text box, one Tab stop with one name, that takes a date however it
 * is typed ("12/8", "Dec 8") and shows it the Kvell way ("Tue, Dec 8") once the admin leaves it or
 * presses Enter, with a month calendar to pick from (the shared month of days, `kvellMonthDays`, A5): opened by the calendar button at the box's end,
 * by clicking the box, or by the Down arrow. In the calendar the arrow keys move a day or a week,
 * Page Up and Page Down a month, Home and End the week's ends; Enter picks, Escape closes it and
 * focus returns to the box. The calendar floats over the page (overlay plane), so a scrolling panel
 * never clips it; it closes when the page scrolls and follows the box when the window is resized.
 *
 * Inputs: `label`, `value` ("YYYY-MM-DD" or ''), `hint`, `error` (the screen's own, shown first),
 * `calendarName` (what the calendar's button calls the date, where the label alone doesn't read well: "the first day"),
 * `required`, `disabled`, `min`, `max`, `today` (the center's today, for "today" and the mark in the
 * calendar). It fires `change` (not bubbling) when the value changes; `event.target.value` and
 * `event.target.dataset` read as from a native box. Text it can't read is never taken as blank: the
 * value is the text as typed (no screen's check takes it as a date), `unreadable` is true, and it
 * says so. Escape while typing takes what is typed first.
 *
 * Types: written in TypeScript (`npm run types`).
 */
export default class KvellDateField extends LightningElement {
    static delegatesFocus = true;

    @api label = '';
    @api calendarName = '';
    @api hint = '';
    @api error: string | undefined = '';
    @api required = false;
    @api disabled = false;
    @api min: string | undefined = '';
    @api max: string | undefined = '';
    @api today: string | null | undefined = '';

    ids = fieldIds('kv-date');
    text = '';
    cantRead = false;

    /** What was typed can't be read as a date: the value is the text as typed, never blank. */
    @api
    get unreadable() {
        return this.cantRead;
    }
    open = false;
    active = ''; // the day the calendar opens on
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
    set value(v: unknown) {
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

    get base(): string {
        // The test checked today is a date.
        return /^\d{4}-\d{2}-\d{2}$/.test(this.today ?? '') ? (this.today as string) : localToday();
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
    get shownError(): string {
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
        return `Choose ${this.calendarName || (this.label || '').replace(/\s*\((required|optional)\)$/, '').toLowerCase() || 'a date'} from a calendar`;
    }

    typing(event: Event & { target: HTMLInputElement }) {
        typing(this, event);
        if (this.open) this.close(false);
    }

    commit() {
        commit(this, (typedText) => readDate(typedText, { today: this.base }), (date) => shortDate(date, this.base));
    }

    /** Take a value: show it the Kvell way and tell the screen when it changed. */
    set(next: string, always: boolean) {
        if (next) this.text = shortDate(next, this.base);
        // The template is this component's shadow root, and the box is always in it.
        const input = (this.template as ShadowRoot).querySelector('input') as HTMLInputElement;
        input.value = this.text;
        if (next !== this._value || always) {
            this._value = next;
            this.dispatchEvent(new CustomEvent('change'));
        }
    }

    key(event: KeyboardEvent) {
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

    /** Open the calendar on the box's date (or today), under the box or above it when there's no room. */
    show(toDay: boolean) {
        if (this.disabled) return;
        const start = readDate(this.text, { today: this.base }) || (ISO.test(this._value) ? this._value : '') || this.base;
        this.active = start;
        this.placeUnder();
        this.open = true;
        this.focusDay = toDay;
        window.addEventListener('scroll', this.closeOnScroll, true);
        window.addEventListener('resize', this.placeOnResize);
    }

    /** Under the box, or above it when there's no room below; kept inside the window. */
    placeUnder() {
        // The template is this component's shadow root, and the box is always in it.
        const box = ((this.template as ShadowRoot).querySelector('.field-box') as HTMLElement).getBoundingClientRect();
        const height = 340;
        const below = box.bottom + 4;
        const top = below + height > window.innerHeight && box.top - height - 4 > 0 ? box.top - height - 4 : below;
        const left = Math.max(8, Math.min(box.left, window.innerWidth - 300));
        this.place = `top: ${Math.round(top)}px; left: ${Math.round(left)}px;`;
    }

    close(toBox: boolean) {
        this.open = false;
        window.removeEventListener('scroll', this.closeOnScroll, true);
        window.removeEventListener('resize', this.placeOnResize);
        // The template is this component's shadow root.
        if (toBox) (this.template as ShadowRoot).querySelector('input')?.focus();
    }

    disconnectedCallback() {
        window.removeEventListener('scroll', this.closeOnScroll, true);
        window.removeEventListener('resize', this.placeOnResize);
    }

    renderedCallback() {
        if (this.focusDay && this.open) {
            this.focusDay = false;
            // The template is this component's shadow root, and the month is in it while open.
            ((this.template as ShadowRoot).querySelector('c-kvell-month-days') as (HTMLElement & { focusDay(): void }) | null)?.focusDay();
        }
    }

    /** Clicks in the calendar keep focus where it is, so the calendar doesn't close under the click. */
    holdFocus(event: Event) {
        event.preventDefault();
    }

    /** Focus leaving the field and its calendar closes the calendar. */
    leave(event: FocusEvent) {
        // Focus moves to an element, or to nothing.
        const to = event.relatedTarget as Node | null;
        // The template is this component's shadow root, and the field's wrapper is always in it.
        if (this.open && !(to && ((this.template as ShadowRoot).querySelector('.date') as HTMLElement).contains(to))) this.close(false);
    }

    /**
     * @param event a day of the calendar
     */
    pick(event: { detail: { value: string } }) {
        const { value } = event.detail;
        this.cantRead = false;
        this.editing = false;
        this.close(true);
        this.set(value, false);
    }

    calendarKey(event: KeyboardEvent) {
        if (event.key === 'Escape') {
            event.stopPropagation();
            this.close(true);
        }
    }
}
