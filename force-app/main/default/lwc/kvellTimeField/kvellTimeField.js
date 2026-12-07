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
 * handler reads `event.target.value` and `event.target.dataset` as from a native box. Text it can't
 * read is never taken as blank: the value is that text as typed (which no screen's check takes as a
 * time, so it is never saved), `unreadable` is true, and it says so under the box. Escape first
 * takes what is being typed, so a screen closing on Escape never loses it.
 */
export default class KvellTimeField extends LightningElement {
    static delegatesFocus = true;

    @api label = '';
    @api hint = '';
    @api error = '';
    @api required = false;
    @api disabled = false;
    /** What was typed can't be read as a time: the value is the text as typed, never blank. */
    @api
    get unreadable() {
        return this.cantRead;
    }
    // Marked wrong with no words of its own: one error shared by two boxes (Start and End) sits under the other.
    @api invalid = false;

    uid = `kv-time-${nextId++}`;
    text = '';
    cantRead = false;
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
            this.cantRead = false;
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
        return this.error || (this.cantRead ? 'Write a time such as 7:30 AM or 2:15 PM.' : '');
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
        this.cantRead = false;
    }

    commit() {
        this.editing = false;
        const typedText = String(this.text ?? '').trim();
        const read = typedText ? readTime(typedText) : '';
        this.cantRead = read === null;
        // Unreadable text stays the value, as typed: never a blank that would wipe a saved time.
        const next = read ?? typedText;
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
        } else if (event.key === 'Escape') {
            // What is being typed is taken first; the Escape then goes on to whatever closes.
            if (this.editing) this.commit();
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
