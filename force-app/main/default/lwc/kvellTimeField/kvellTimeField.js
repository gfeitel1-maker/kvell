import { LightningElement, api } from 'lwc';
import { readTime, clock } from 'c/kvellDateTime';

let nextId = 1;

/**
 * Kvell's one time field (U5). A plain text box, one Tab stop with one name, that takes a time
 * however it is typed ("7:30", "730a", "2:15 PM"; kvellDateTime's readTime, SETUP-77) and shows it the Kvell way ("7:30 AM") once the
 * admin leaves it or presses Enter. The arrow keys move it by 5 minutes. Its label, hint and error
 * sit inside it, so they describe the box for screen readers (a label outside a shadow root can't).
 *
 * Inputs: `label`, `value` ("HH:MM" or ''), `hint`, `error` (the screen's own error, shown first),
 * `required`, `disabled`, `invalid` (marked wrong, its words elsewhere). It fires `change` (not bubbling) when the value changes, so a screen's
 * handler reads `event.target.value` and `event.target.dataset` as from a native box; text it can't
 * read gives the value '' and says so under the box.
 */
export default class KvellTimeField extends LightningElement {
    static delegatesFocus = true;

    @api label = '';
    @api hint = '';
    @api error = '';
    @api required = false;
    @api disabled = false;
    // Marked wrong with no words of its own: one error shared by two boxes (Start and End) sits under the other.
    @api invalid = false;

    uid = `kv-time-${nextId++}`;
    text = '';
    unreadable = false;
    _value = '';
    editing = false;

    @api
    get value() {
        return this._value;
    }
    set value(v) {
        // A stored time Kvell can't read ("7am" in an old record) shows as it is, so it can be seen and fixed.
        const raw = v ? String(v) : '';
        const readable = /^\d{1,2}:\d{2}/.test(raw);
        this._value = readable ? raw.slice(0, 5) : raw;
        if (!this.editing) {
            this.text = readable ? clock(raw) : raw;
            this.unreadable = false;
        }
    }

    /** Focus the box itself, as a screen does after a refused save. */
    @api
    focus() {
        this.template.querySelector('input')?.focus();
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
    get shownError() {
        return this.error || (this.unreadable ? 'Write a time such as 7:30 AM or 2:15 PM.' : '');
    }
    get ariaInvalid() {
        return this.shownError || this.invalid ? 'true' : 'false';
    }
    get ariaRequired() {
        return this.required ? 'true' : 'false';
    }
    get describedBy() {
        return [this.hint ? this.hintId : '', this.shownError ? this.errorId : ''].filter(Boolean).join(' ') || null;
    }

    typing(event) {
        // The box's own input event stays inside: the screen hears one change, with the time read.
        event.stopPropagation();
        this.editing = true;
        this.text = event.target.value;
        this.unreadable = false;
    }

    commit() {
        this.editing = false;
        const read = readTime(this.text);
        const next = read ?? '';
        this.unreadable = read === null;
        if (read) this.text = clock(read);
        this.template.querySelector('input').value = this.text;
        if (next !== this._value || read === null) {
            this._value = next;
            this.dispatchEvent(new CustomEvent('change'));
        }
    }

    key(event) {
        if (event.key === 'Enter') {
            this.commit();
        } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
            event.preventDefault();
            const now = readTime(this.text) || this._value || '07:00';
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
