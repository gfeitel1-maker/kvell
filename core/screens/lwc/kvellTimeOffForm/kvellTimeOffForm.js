// @ts-check
/** @import { DateText, TimeText } from 'kvell/types' */
/** @import { CenterWords } from 'c/kvellWords' */
import { LightningElement, api } from 'lwc';
import { word } from 'c/kvellWords';
import { lengthOf } from 'c/kvellFieldErrors';

/**
 * The teacher's time-off form (D65, docs/protocol/form.md): a public page with no login. It loads
 * nothing and shows no staff names, schedules or center data (FORM-2); it asks only for the fields
 * below (FORM-1) and hands them to sendRequest, which the host supplies (kvellTimeOffPage calls
 * Kvell's Apex; the preview pretends). The server checks every field again (FORM-4).
 *
 * Types: written as comments the TypeScript checker reads (`npm run types`), from core/types/kvell.d.ts.
 * @typedef {{ email: string, kind: string, firstDay: DateText, lastDay: DateText, wholeDay: boolean, start: TimeText, end: TimeText, note: string, extra: string }} TimeOffForm
 *   the form as the teacher has it: '' for a field not filled in
 * @typedef {{ email?: string, kind?: string, firstDay?: string, lastDay?: string, times?: string, note?: string, [field: string]: string | undefined }} FormErrors
 *   each field's error, keyed as the server keys them (FORM-4)
 * @typedef {{ email: string, kind: string, firstDay: DateText, lastDay: DateText, wholeDay: boolean, startTime: TimeText | null, endTime: TimeText | null, note: string, extra: string, elapsedMs: number }} SentRequest
 *   what is handed to sendRequest
 * @typedef {{ outcome?: string, errors?: FormErrors, message?: string | null }} SendAnswer the server's answer: 'sent', 'check' (with errors),
 *   'refused' (FORM-23, with the words to say) or one of PROBLEMS
 */

export const MAX_NOTE = 1000;
const MAX_EMAIL = 254;
const DAYS_BACK = 7;
const DAYS_AHEAD = 366;
const MAX_SPAN_DAYS = 60;
const ADDRESS = /^[^\s@<>()[\],;:"\\]+@[^\s@<>()[\],;:"\\]+\.[A-Za-z]{2,}$/;
/** @type {readonly (keyof TimeOffForm | 'times')[]} */
const ORDER = ['email', 'kind', 'firstDay', 'lastDay', 'times', 'note'];

/** What the page says when a request isn't taken. One sentence each, the same for any address (FORM-5). */
export const PROBLEMS = Object.freeze({
    tooMany: 'We already have 3 requests from this email today. Please contact the office.',
    full: "The form can't take more requests today. Please contact the office.",
    closed: "The form isn't taking requests right now. Please contact the office.",
    failed: "It didn't send. Check your connection and try again."
});

// FORM-21 (D99): still these three, never the center's own reason list, so the public page reads
// nothing (FORM-2). Time off shows the closest of the center's reasons when the request is opened
// (LEAVE-71) and Accept records the one the admin keeps.
const KINDS = [
    { key: 'sick', label: 'Sick' },
    { key: 'vacation', label: 'Vacation' },
    { key: 'other', label: 'Other' }
];

/**
 * yyyy-mm-dd for a date in the browser's own day.
 * @param {Date} date
 * @returns {DateText}
 */
function isoDay(date) {
    const pad = (/** @type {number} */ n) => String(n).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/**
 * Days from a to b, both yyyy-mm-dd; NaN if either isn't a real date.
 * @param {string | null | undefined} a
 * @param {string | null | undefined} b
 * @returns {number}
 */
function daysBetween(a, b) {
    const at = (/** @type {string | null | undefined} */ s) => {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(s ?? '')) return NaN;
        const d = new Date(`${s}T00:00:00Z`);
        return d.toISOString().slice(0, 10) === s ? d.getTime() : NaN;
    };
    return Math.round((at(b) - at(a)) / 86400000);
}

/**
 * Minutes after midnight for hh:mm on a 5-minute mark (R11), or null.
 * @param {string | null | undefined} value
 * @returns {number | null}
 */
function minutes(value) {
    const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value ?? '');
    if (!m || Number(m[2]) % 5 !== 0) return null;
    return Number(m[1]) * 60 + Number(m[2]);
}

/**
 * The fields to fix, in plain words, keyed as the server keys them (FORM-4). Empty means it can go.
 * @param {Readonly<TimeOffForm>} form
 * @param {DateText} today
 * @returns {FormErrors}
 */
export function checkForm(form, today) {
    /** @type {FormErrors} */
    const errors = {};
    const email = (form.email ?? '').trim();
    if (!email) errors.email = 'Enter your email address.';
    else if (lengthOf(email) > MAX_EMAIL || !ADDRESS.test(email)) errors.email = 'Enter an email address like name@example.org.';
    if (!KINDS.some((k) => k.key === form.kind)) errors.kind = 'Choose sick, vacation or other.';
    const fromToday = daysBetween(today, form.firstDay);
    if (!form.firstDay || Number.isNaN(fromToday)) errors.firstDay = 'Enter the first day off.';
    else if (fromToday < -DAYS_BACK || fromToday > DAYS_AHEAD) errors.firstDay = 'Enter a first day from a week ago to a year from now.';
    if (form.lastDay) {
        const span = daysBetween(form.firstDay, form.lastDay);
        if (Number.isNaN(daysBetween(today, form.lastDay))) errors.lastDay = 'Enter the last day as a date, or leave it empty.';
        else if (span < 0) errors.lastDay = "The last day can't be before the first day.";
        else if (span > MAX_SPAN_DAYS) errors.lastDay = `Ask for up to ${MAX_SPAN_DAYS} days at a time.`;
    }
    if (!form.wholeDay) {
        const start = minutes(form.start);
        const end = minutes(form.end);
        if (start === null || end === null) errors.times = 'Enter both times, on a 5-minute mark, or choose whole day.';
        else if (end <= start) errors.times = 'The end time must be after the start time.';
    }
    if (lengthOf((form.note ?? '').trim()) > MAX_NOTE) errors.note = `Use ${MAX_NOTE} characters or fewer.`;
    return errors;
}

const EMPTY = Object.freeze({ email: '', kind: '', firstDay: '', lastDay: '', wholeDay: true, start: '', end: '', note: '', extra: '' });

export default class KvellTimeOffForm extends LightningElement {
    /**
     * (request) => Promise<{ outcome, errors }>: sends one request (KvellTimeOffForm.send).
     * @type {((request: SentRequest) => Promise<SendAnswer | null | undefined>) | undefined}
     */
    @api sendRequest;
    /**
     * The center's words, if a host has them; the public page has none, so Kvell's own are used.
     * @type {CenterWords}
     */
    @api words;
    /**
     * Today as yyyy-mm-dd; the browser's own day when not given.
     * @type {DateText | undefined}
     */
    @api today;

    /** @type {TimeOffForm} */
    form = { ...EMPTY };
    /** @type {FormErrors} */
    errors = {};
    problem = '';
    status = '';
    sending = false;
    sent = false;
    openedAt = Date.now();
    focusTitle = false;

    get todayValue() {
        return this.today || isoDay(new Date());
    }

    get heading() {
        // FORM-5: the same words whoever sent it.
        return this.sent ? 'Thanks, your request was sent.' : `Ask for ${word('timeOff', this.words)}`;
    }

    get leadText() {
        return `Your request goes to your ${word('center', this.words)}'s office.`;
    }

    get emailHint() {
        return `The one your ${word('center', this.words)} has on file`;
    }

    get againLabel() {
        return `Ask for more ${word('timeOff', this.words)}`;
    }

    get kinds() {
        return KINDS.map((k) => ({ ...k, checked: this.form.kind === k.key }));
    }

    get hasErrors() {
        return Object.keys(this.errors).length > 0;
    }

    get showTimes() {
        return !this.form.wholeDay;
    }

    get emailInvalid() { return String(Boolean(this.errors.email)); }
    get kindInvalid() { return String(Boolean(this.errors.kind)); }
    // The days and times are Kvell's own fields (U5), which mark themselves wrong from their error.
    get timesWrong() { return Boolean(this.errors.times); }
    get noteInvalid() { return String(Boolean(this.errors.note)); }

    renderedCallback() {
        if (!this.focusTitle) return;
        this.focusTitle = false;
        // The form uses shadow DOM, so its template is there.
        /** @type {ShadowRoot} */ (this.template).querySelector('h1')?.focus();
    }

    /** @param {{ target: { dataset: { field: keyof TimeOffForm }, type: string, checked: boolean, value: string } }} event a field (data-field) */
    edit(event) {
        const { field } = event.target.dataset;
        const value = event.target.type === 'checkbox' ? event.target.checked : event.target.value;
        this.form = { ...this.form, [field]: value };
        // Once an error is shown, it goes as soon as its field is right.
        if (this.hasErrors) {
            const now = checkForm(this.form, this.todayValue);
            this.errors = Object.fromEntries(Object.entries(this.errors).filter(([key]) => now[key]).map(([key]) => [key, now[key]]));
        }
    }

    /** @param {{ target: { value: string } }} event one of the kinds */
    chooseKind(event) {
        this.form = { ...this.form, kind: event.target.value };
        if (this.errors.kind) this.errors = Object.fromEntries(Object.entries(this.errors).filter(([key]) => key !== 'kind'));
    }

    /** @param {Event} event the form's submit */
    async submit(event) {
        event.preventDefault();
        if (this.sending) return;
        this.problem = '';
        this.errors = checkForm(this.form, this.todayValue);
        if (this.hasErrors) {
            this.focusFirstError();
            return;
        }
        const f = this.form;
        const request = {
            email: f.email.trim(),
            kind: f.kind,
            firstDay: f.firstDay,
            lastDay: f.lastDay || '',
            wholeDay: f.wholeDay,
            startTime: f.wholeDay ? null : f.start,
            endTime: f.wholeDay ? null : f.end,
            note: f.note.trim(),
            extra: f.extra,
            elapsedMs: Date.now() - this.openedAt
        };
        this.sending = true;
        this.status = 'Sending your request…';
        try {
            // Every host gives one (kvellTimeOffPage, the preview); with none, the call throws and is caught below as not sent.
            const answer = await /** @type {(request: SentRequest) => Promise<SendAnswer | null | undefined>} */ (this.sendRequest)(request);
            if (answer?.outcome === 'sent') {
                this.sent = true;
                this.focusTitle = true;
                this.status = '';
            } else if (answer?.outcome === 'check' && Object.keys(answer.errors ?? {}).length) {
                this.errors = { ...answer.errors };
                this.status = '';
                this.focusFirstError();
            } else if (answer?.outcome === 'refused' && typeof answer.message === 'string' && answer.message.trim()) {
                // FORM-23 (R47): a fact about the dates, in the server's words; what was typed stays, to change the dates.
                this.problem = answer.message.trim();
                this.status = '';
            } else {
                // Looked up by name: an outcome not listed (or none) gives undefined, so failed.
                this.problem = /** @type {Record<string, string>} */ (PROBLEMS)[/** @type {string} */ (answer?.outcome)] ?? PROBLEMS.failed;
                this.status = '';
            }
        } catch {
            this.problem = PROBLEMS.failed;
            this.status = '';
        } finally {
            this.sending = false;
        }
    }

    focusFirstError() {
        const first = ORDER.find((key) => this.errors[key]);
        // The form uses shadow DOM, so its template is there. A field is the email box, a kind's radio, a date
        // or time field or the note; each kind is marked as the kind's field: focus goes to the one chosen, or
        // with none chosen to the first, as Tab would reach the group (FORM-4).
        Promise.resolve().then(() => {
            /** @type {(HTMLElement & { checked?: boolean })[]} */
            const fields = [.../** @type {ShadowRoot} */ (this.template).querySelectorAll(`[data-error-for="${first}"]`)].filter((f) => f instanceof HTMLElement);
            (fields.find((f) => f.checked) ?? fields[0])?.focus();
        });
    }

    startAgain() {
        this.form = { ...EMPTY };
        this.errors = {};
        this.problem = '';
        this.sent = false;
        this.openedAt = Date.now();
        this.focusTitle = true;
    }
}
