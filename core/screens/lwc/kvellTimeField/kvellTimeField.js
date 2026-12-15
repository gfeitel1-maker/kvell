// @ts-check
import { LightningElement, api } from 'lwc';
import { readTime, clock } from 'c/kvellDateTime';
import { fieldIds, shownError, describedBy, takeValue, typing, commit, focusInput } from 'c/kvellTypedField';

/**
 * Kvell's one time field (U5). A plain text box, one Tab stop with one name, that takes a time
 * however it is typed ("7:30", "730a", "2:15 PM"; kvellDateTime's readTime, SETUP-77) and shows it the Kvell way ("7:30 AM") once the
 * admin leaves it or presses Enter. The arrow keys move it by 5 minutes. Its label, hint and error
 * sit inside it, so they describe the box for screen readers (a label outside a shadow root can't).
 *
 * Inputs: `label`, `value` ("HH:MM" or ''), `hint`, `placeholder` (what a blank one stands for), `error` (the screen's own error, shown first),
 * `required`, `disabled`, `invalid` (marked wrong, its words elsewhere), `sharedError` (the words of
 * an error shown under the other box of a pair, read with this one too but not shown twice). It fires `change` (not bubbling) when the value changes, so a screen's
 * handler reads `event.target.value` and `event.target.dataset` as from a native box. Text it can't
 * read is never taken as blank: the value is that text as typed (which no screen's check takes as a
 * time, so it is never saved), `unreadable` is true, and it says so under the box. Escape first
 * takes what is being typed, so a screen closing on Escape never loses it.
 *
 * Types: written as comments the TypeScript checker reads (`npm run types`).
 */
export default class KvellTimeField extends LightningElement {
    static delegatesFocus = true;

    /** @type {string} */
    @api label = '';
    /** @type {string} */
    @api hint = '';
    /**
     * What a blank box stands for, shown faintly inside it ("7:00 AM").
     * @type {string}
     */
    @api placeholder = '';
    /** @type {string} */
    @api error = '';
    /** @type {boolean} */
    @api required = false;
    /** @type {boolean} */
    @api disabled = false;
    /** What was typed can't be read as a time: the value is the text as typed, never blank. */
    @api
    get unreadable() {
        return this.cantRead;
    }
    // Marked wrong with no words of its own: one error shared by two boxes (Start and End) sits under the other.
    /** @type {boolean} */
    @api invalid = false;
    // Those shared words, so a screen reader on this box hears why too (an id can't reach into the other box).
    /** @type {string} */
    @api sharedError = '';

    ids = fieldIds('kv-time');
    text = '';
    cantRead = false;
    /** @type {string | null | undefined} */
    _value = '';
    editing = false;

    @api
    get value() {
        return this._value;
    }
    /** @param {unknown} v */
    set value(v) {
        // A stored time Kvell can't read ("7am" in an old record) shows as it is, so it can be seen and fixed.
        const raw = v ? String(v) : '';
        const readable = /^\d{1,2}:\d{2}/.test(raw);
        takeValue(this, readable ? raw.slice(0, 5) : raw, readable ? clock(raw) : raw);
    }

    /** Focus the box itself, as a screen does after a refused save. */
    @api
    focus() {
        focusInput(this);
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
    /** @returns {string} */
    get shownError() {
        return shownError(this, 'Write a time such as 7:30 AM or 2:15 PM.');
    }
    get ariaInvalid() {
        return this.shownError || this.invalid ? 'true' : 'false';
    }
    get ariaRequired() {
        return this.required ? 'true' : 'false';
    }
    get sharedErrorId() {
        return `${this.ids.uid}-shared`;
    }
    get sharedShown() {
        return this.shownError ? '' : this.sharedError;
    }
    get describedBy() {
        return [describedBy(this), this.sharedShown ? this.sharedErrorId : ''].filter(Boolean).join(' ') || null;
    }

    /** @param {Event & { target: HTMLInputElement }} event */
    typing(event) {
        typing(this, event);
    }

    commit() {
        commit(this, readTime, clock);
    }

    /** @param {KeyboardEvent} event */
    key(event) {
        if (event.key === 'Enter') {
            this.commit();
        } else if (event.key === 'Escape') {
            // What is being typed is taken first; the Escape then goes on to whatever closes.
            if (this.editing) this.commit();
        } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
            event.preventDefault();
            const now = readTime(this.text) || this._value || readTime(this.placeholder) || '07:00';
            const [h, m] = now.split(':').map(Number);
            // To the next 5-minute mark up or down (7:32 goes to 7:35 or 7:30), round the clock.
            const total = h * 60 + m;
            const moved = event.key === 'ArrowUp' ? Math.floor(total / 5) * 5 + 5 : Math.ceil(total / 5) * 5 - 5;
            const minutes = (moved + 1440) % 1440;
            this.text = `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}`;
            this.commit();
        }
    }
}
