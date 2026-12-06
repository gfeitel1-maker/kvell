import { LightningElement, api } from 'lwc';

let nextId = 1;

/**
 * "13:05" as "1:05 PM", the way every Kvell screen writes a time; '' stays ''.
 */
export function timeLabel(value) {
    const m = /^(\d{1,2}):(\d{2})/.exec(value ?? '');
    if (!m) return '';
    const h = Number(m[1]);
    const suffix = h < 12 || h === 24 ? 'AM' : 'PM';
    const twelve = h % 12 === 0 ? 12 : h % 12;
    return `${twelve}:${m[2]} ${suffix}`;
}

/**
 * What the admin typed, as "HH:MM" (24-hour), or null when it isn't a time. Blank is ''.
 * Accepts "7:30", "730a", "7:30 PM", "7.30 p.m.", "14:00", "7", "noon" and "midnight".
 * A time written without AM or PM is read as a center's day runs (SETUP-77): 6 to 11 are the
 * morning, 12 is noon, and 1 to 5 are the afternoon; "0:30" and "13:00" up are read as written.
 */
export function readTime(text) {
    let s = String(text ?? '').trim().toLowerCase();
    if (!s) return '';
    if (s === 'noon') return '12:00';
    if (s === 'midnight') return '00:00';
    s = s.replace(/([ap])\.?\s*m\.?$/, '$1m').replace(/\./g, ':').replace(/\s+/g, '');
    const m = /^(\d{1,2})(?::?(\d{2}))?(a|am|p|pm)?$/.exec(s);
    if (!m) return null;
    let h = Number(m[1]);
    const min = Number(m[2] ?? 0);
    if (min > 59) return null;
    const half = m[3]?.charAt(0);
    if (half) {
        if (h < 1 || h > 12) return null;
        h = (h % 12) + (half === 'p' ? 12 : 0);
    } else if (h > 23) {
        return null;
    } else if (h >= 1 && h <= 5 && !m[1].startsWith('0')) {
        h += 12;
    }
    return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
}

/**
 * Kvell's one time field (U5). A plain text box, one Tab stop with one name, that takes a time
 * however it is typed ("7:30", "730a", "2:15 PM") and shows it the Kvell way ("7:30 AM") once the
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
            this.text = readable ? timeLabel(raw) : raw;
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
        if (read) this.text = timeLabel(read);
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
