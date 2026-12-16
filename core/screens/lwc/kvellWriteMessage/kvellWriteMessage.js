// @ts-check
/** @import { Records, Id, DateText } from 'kvell/types' */
/** @import { Saves, Answer, Settled } from 'c/kvellSaveTracker' */
/** @import { FieldErrors } from 'c/kvellFieldErrors' */
import { LightningElement, api } from 'lwc';
import { word, Word, aWord, count } from 'c/kvellWords';
import { longDate } from 'c/kvellDateTime';
import {
    FIELDS, ownMessages, fieldsIn, isField, formFields, checkWriting, checkWritten, writeMessages, teachersInRoom, fill, fillLine, standardValues
} from 'c/kvellMessages';
import { readyMade } from 'c/kvellChangeWords';
import { sortPlaces, NO_NAME } from 'c/coveragePlaces';
import { keep, kept, letGo } from 'c/kvellDraft';
import { NO_SAVES, send, settle, waiting, failedWords } from 'c/kvellSaveTracker';
import { hasErrors, summaryWords, keepLength } from 'c/kvellFieldErrors';
import { activeOn } from 'c/kvellRules';

const KEY = 'write:message';
const BLANK = '';

/**
 * Write a message (D116; docs/protocol/messages.md MSG-48, MSG-49): the admin writes a message for
 * anything to any teachers, from one of the center's ready-made messages or a blank one. They choose
 * the teachers (each by name, everyone, or a room's teachers), change the subject and text (with the
 * fill-in fields as chips), fill a box for each fill-in field the text uses beyond first name, the day
 * and the center (and the day, when the text says {Day}), and see it filled for the first teacher
 * chosen as they type. "Create 3 messages" makes one draft per teacher, through the frame with a
 * token of its own; they then wait in To send and on Today, reviewed and sent like Kvell's drafts.
 * Nothing is sent here (D30). Creating is a press (D108); what was written is kept while the admin is
 * away, until it is created or closed with nothing in it.
 *
 * Inputs: `data` (the rules input), `today`, `saved` { token, ok, error }.
 * Events: `save` { change: { type: 'saveRecords', written: true, name, changes, token } };
 * `done` { status, count } once they are made; `close` when the admin closes it.
 *
 * Types: written as comments the TypeScript checker reads (`npm run types`), from core/types/kvell.d.ts.
 * @typedef {{ templateId: Id | '', teacherIds: Id[], date: string, subject: string, body: string, values: Record<string, string> }} Form
 *   what is written: the ready-made message started from (or a blank one), the teachers, the day as the date
 *   field gives it (text as typed while it can't be read), the subject, the text, and each fill-in field's value
 * @typedef {{ id: Id, name?: string | null, kind: string, subject?: string | null, body?: string | null }} Template
 *   one of the center's ready-made messages (docs/data.md, messageTemplates), as ownMessages gives them (kvellMessages isn't typed yet)
 * @typedef {{ field: string, start: number, end: number }} Caret where the cursor last was in the subject or the text
 */
export default class KvellWriteMessage extends LightningElement {
    keepLength = keepLength; // each field's limit, counted as Salesforce counts (keepLength)
    /** @type {DateText | undefined} */
    _today;
    /** @type {Records | undefined} */
    records;

    /** The center's today: the day {Day} starts on, until another is chosen. */
    @api
    get today() {
        return this._today;
    }
    /** @param {DateText | undefined} value */
    set today(value) {
        this._today = value;
        if (this.form && !this.form.date && value) this.form = { ...this.form, date: value };
    }

    /** @type {Answer | undefined} */
    _saved;
    /** @type {Form | null} */
    form = null;
    /** @type {FieldErrors & { day?: string }} */
    errors = {};
    /** @type {Saves} */
    saves = NO_SAVES;
    status = '';
    /** @type {Caret | null} */
    caret = null;
    /** @type {string | null} */
    focusNext = '[data-write-title]';

    @api
    get data() {
        return this.records;
    }
    /** @param {Records | undefined} value */
    set data(value) {
        this.records = value;
        // Only disconnectedCallback keeps anything under this key: the form, as written (the cast).
        if (!this.form) this.form = /** @type {{ draft: Form } | null} */ (kept(KEY))?.draft ?? this.blank();
        if (!this.form.date && this._today) this.form = { ...this.form, date: this._today };
        // A teacher no longer listed (or made inactive) is no longer chosen.
        const active = new Set(this.teachers.map((t) => t.id));
        if (this.form.teacherIds.some((id) => !active.has(id))) this.form = { ...this.form, teacherIds: this.form.teacherIds.filter((id) => active.has(id)) };
    }

    @api
    get saved() {
        return this._saved;
    }
    /** @param {Answer | undefined} value nothing until a save is answered */
    set saved(value) {
        this._saved = value;
        // The one save sent from here carries how many messages it makes (create).
        const { saves, settled } = /** @type {{ saves: Saves, settled: (Settled & { count: number }) | null }} */ (settle(this.saves, value));
        if (!settled) return;
        this.saves = saves;
        if (!settled.ok) {
            this.status = failedWords(`The ${word('messages', this.words)} weren't created`, settled.why);
            return;
        }
        const n = settled.count;
        // Said of the ones just made, never as Waiting's total, which may hold others.
        const status = `Created ${count(n, 'message', this.words)}, ready to send.`;
        letGo(KEY);
        this.form = this.blank();
        this.status = status;
        this.dispatchEvent(new CustomEvent('done', { detail: { status, count: n } }));
    }

    /** @returns {Form} */
    blank() {
        return { templateId: BLANK, teacherIds: [], date: this.today ?? '', subject: '', body: '', values: {} };
    }

    disconnectedCallback() {
        // What was written stays for when the admin comes back (D108), unless it is empty or made.
        if (this.form && this.hasWriting) keep(KEY, { draft: this.form, baseline: this.blank() });
    }

    renderedCallback() {
        // The template is this component's shadow root, and the selector names a textarea (the casts).
        const box = /** @type {HTMLTextAreaElement | null} */ (/** @type {ShadowRoot} */ (this.template).querySelector('textarea[data-field="body"]'));
        if (box && this.form && box.value !== this.form.body) box.value = this.form.body;
        if (!this.focusNext) return;
        // The template is this component's shadow root, and focusNext names a title, a field or a list
        // of ticks, each focusable (the casts).
        const target = /** @type {HTMLElement | null} */ (/** @type {ShadowRoot} */ (this.template).querySelector(this.focusNext));
        this.focusNext = null;
        target?.focus();
    }

    get hasWriting() {
        const f = this.form;
        return Boolean(f && (f.teacherIds.length || f.subject.trim() || f.body.trim() || f.templateId));
    }

    // ---------- what is shown ----------

    get words() {
        return this.records?.words;
    }

    get hasData() {
        return Boolean(this.records && this.form);
    }

    get title() {
        return `Write ${aWord('message', this.words)}`;
    }

    get closeLabel() {
        return `Close ${this.title}`;
    }

    get teachers() {
        return (this.records?.teachers ?? []).filter((t) => activeOn(t, this.today)).sort((a, b) => String(a.name ?? '').localeCompare(String(b.name ?? '')));
    }

    get startChoices() {
        // Drawn only with a form (hasData), so there is one (the cast).
        const chosen = /** @type {Form} */ (this.form).templateId;
        return [
            { value: BLANK, label: `A blank ${word('message', this.words)}`, selected: chosen === BLANK },
            ...ownMessages(this.records).map((/** @type {Template} */ t) => ({ value: t.id, label: String(t.name ?? '').trim() || NO_NAME, selected: chosen === t.id }))
        ];
    }

    get startLabel() {
        return `Start from a ${readyMade(this.words, false)}`;
    }

    get teachersLegend() {
        return `${Word('teachers', this.words)} (required)`;
    }

    get teacherRows() {
        // Drawn only with a form (hasData) (the cast).
        const on = new Set(/** @type {Form} */ (this.form).teacherIds);
        return this.teachers.map((t) => ({ id: t.id, name: String(t.name ?? '').trim() || NO_NAME, checked: on.has(t.id) }));
    }

    get chosenLine() {
        // Drawn only with a form (hasData) (the cast).
        const n = /** @type {Form} */ (this.form).teacherIds.length;
        return n ? `${n} chosen` : 'None chosen yet';
    }

    get everyoneLabel() {
        return `Every ${word('teacher', this.words)}`;
    }

    get roomChoices() {
        const rooms = sortPlaces((this.records?.rooms ?? []).filter((r) => r.active !== false));
        return [{ value: '', label: `Add a ${word('room', this.words)}'s ${word('teachers', this.words)}…` }, ...rooms.map((r) => ({ value: r.id, label: String(r.name ?? '').trim() || NO_NAME }))];
    }

    get roomLabel() {
        return `By ${word('room', this.words)}`;
    }

    get usesDay() {
        // Read only with a form: drawn with one (hasData), and by addRoom and create, fired from what is drawn (the casts).
        return isField(FIELDS.day, fieldsIn(`${/** @type {Form} */ (this.form).subject}\n${/** @type {Form} */ (this.form).body}`));
    }

    /** One box for each fill-in field the text uses beyond first name, the day and the center (MSG-48). */
    get formBoxes() {
        // Drawn only with a form (hasData) (the casts, here and below).
        return formFields(/** @type {Form} */ (this.form).subject, /** @type {Form} */ (this.form).body).map((label, i) => {
            const error = this.errors[`field:${label}`] ?? '';
            return { key: label, id: `write-field-${i}`, errorId: `write-field-${i}-error`, label: `${label} (required)`, field: label, value: /** @type {Form} */ (this.form).values[label] ?? '', error, invalid: error ? 'true' : 'false', describedBy: error ? `write-field-${i}-error` : null };
        });
    }

    get hasBoxes() {
        return this.formBoxes.length > 0;
    }

    get chips() {
        // Drawn only with a form (hasData) (the casts).
        return [FIELDS.firstName, FIELDS.day, FIELDS.center, ...formFields(/** @type {Form} */ (this.form).subject, /** @type {Form} */ (this.form).body)].map((label) => ({ key: label, label, token: `{${label}}`, aria: `Put in the fill-in field ${label}` }));
    }

    get chipsLabel() {
        return 'Fill-in fields, or type {Any name} for your own';
    }

    /** @param {string} key */
    err(key) {
        const error = this.errors[key] ?? '';
        return { error, invalid: error ? 'true' : 'false', describedBy: error ? `write-${key}-error` : null };
    }

    get teachersError() {
        return this.err('teachers');
    }

    get subjectError() {
        return this.err('subject');
    }

    get bodyError() {
        const e = this.err('body');
        return { ...e, describedBy: ['write-chips', e.describedBy].filter(Boolean).join(' ') };
    }

    get dayError() {
        return this.errors.day ?? '';
    }

    get dayInvalid() {
        return this.errors.day ? 'true' : 'false';
    }

    get errorSummary() {
        return summaryWords(this.errors);
    }

    get hasErrorSummary() {
        return hasErrors(this.errors);
    }

    /** The message filled for the first teacher chosen (an example name before any is), as it is typed (MSG-48). */
    get preview() {
        // Drawn only with a form (hasData) (the cast).
        const f = /** @type {Form} */ (this.form);
        const first = this.teachers.find((t) => f.teacherIds.includes(t.id));
        const teacher = first ?? { name: 'Ana Example' };
        const values = { ...f.values, ...standardValues(this.records, teacher, f.date) };
        // SHOW-8: a teacher with no name is "(no name)", as in the list of teachers.
        return { who: first ? String(first.name ?? '').trim() || NO_NAME : '', subject: fillLine(f.subject, values), body: fill(f.body, values) };
    }

    get previewLabel() {
        const { who } = this.preview;
        return who ? `Preview for ${who}` : 'Example';
    }

    get createLabel() {
        // Drawn only with a form (hasData) (the cast).
        const n = /** @type {Form} */ (this.form).teacherIds.length;
        return n ? `Create ${count(n, 'message', this.words)}` : `Create ${word('messages', this.words)}`;
    }

    get busy() {
        return waiting(this.saves);
    }

    get sendNote() {
        return 'You can review before sending.';
    }

    // ---------- writing ----------

    /** @param {Partial<Form>} changes */
    set(changes) {
        // Called only from what the panel draws, so with a form (hasData) (the cast).
        this.form = { .../** @type {Form} */ (this.form), ...changes };
        const cleared = { ...this.errors };
        for (const k of Object.keys(changes)) delete cleared[k === 'teacherIds' ? 'teachers' : k === 'date' ? 'day' : k];
        this.errors = cleared;
    }

    /** @param {{ target: { value: Id | '' } }} event the start choice: a ready-made message's id, or '' for a blank one */
    chooseStart(event) {
        const id = event.target.value;
        const t = ownMessages(this.records).find((/** @type {Template} */ x) => x.id === id);
        // A ready-made message's subject and text come in; its own fields are boxes to fill (MSG-48).
        // MSG-49: a ready-made message with no subject of its own starts with its name as the subject.
        this.set({ templateId: id, subject: t ? String(t.subject ?? '').trim() || String(t.name ?? '').trim() : '', body: t ? t.body ?? '' : '', values: {} });
        this.errors = {};
    }

    /** @param {{ target: { dataset: { id: Id }, checked: boolean } }} event a teacher's tick */
    toggleTeacher(event) {
        const id = event.target.dataset.id;
        // Fired only from the panel, drawn with a form (hasData) (the cast).
        const ids = /** @type {Form} */ (this.form).teacherIds.filter((x) => x !== id);
        this.set({ teacherIds: event.target.checked ? [...ids, id] : ids });
    }

    chooseEveryone() {
        this.set({ teacherIds: this.teachers.map((t) => t.id) });
        this.status = `${this.teachers.length} chosen.`;
    }

    chooseNoOne() {
        this.set({ teacherIds: [] });
        this.status = 'None chosen.';
    }

    /**
     * A room's teachers added, keeping any chosen already (MSG-48): those its usual schedule places
     * there on the day {Day} reads, or with no day, in effect today.
     * @param {{ target: { value: Id | '' } }} event the room choice: a room's id, or '' for the prompt
     */
    addRoom(event) {
        const roomId = event.target.value;
        if (!roomId) return;
        // Fired only from the panel, drawn with a form (hasData) (the casts in this method).
        const day = this.usesDay && /** @type {Form} */ (this.form).date ? /** @type {Form} */ (this.form).date : null;
        const ids = teachersInRoom(this.records, roomId, { day, today: this.today });
        const room = String((this.records?.rooms ?? []).find((r) => r.id === roomId)?.name ?? '').trim() || NO_NAME;
        const added = ids.filter((/** @type {Id} */ id) => !/** @type {Form} */ (this.form).teacherIds.includes(id));
        this.set({ teacherIds: [.../** @type {Form} */ (this.form).teacherIds, ...added] });
        const when = day ? ` on ${longDate(day)}` : '';
        this.status = ids.length
            ? `Added ${count(added.length, 'teacher', this.words)} from ${room}${when}.`
            : `No ${word('teachers', this.words)} are usually in ${room}${when}.`;
        event.target.value = '';
    }

    /** @param {{ target: { dataset: { field: 'subject' | 'body' }, value: string } }} event the subject or the text */
    typeText(event) {
        this.set({ [event.target.dataset.field]: event.target.value });
    }

    /** @param {{ target: { value: string } }} event the date field's change */
    chooseDay(event) {
        this.set({ date: event.target.value ?? '' });
    }

    /** @param {{ target: { dataset: { fill: string }, value: string } }} event a fill-in field's box */
    typeValue(event) {
        const field = event.target.dataset.fill;
        // Fired only from the panel, drawn with a form (hasData) (the casts).
        this.form = { .../** @type {Form} */ (this.form), values: { .../** @type {Form} */ (this.form).values, [field]: event.target.value } };
        const cleared = { ...this.errors };
        delete cleared[`field:${field}`];
        this.errors = cleared;
    }

    /** @param {{ target: { dataset: { field: string }, selectionStart: number | null, selectionEnd: number | null, value: string } }} event the subject or the text, left */
    noteCaret(event) {
        const box = event.target;
        this.caret = { field: box.dataset.field, start: box.selectionStart ?? box.value.length, end: box.selectionEnd ?? box.value.length };
    }

    /**
     * A chip: its field goes where the cursor was in the subject or the text (the text's end otherwise).
     * @param {{ currentTarget: { dataset: { token: string } } }} event
     */
    putField(event) {
        const token = event.currentTarget.dataset.token;
        const field = this.caret?.field === 'subject' ? 'subject' : 'body';
        // Fired only from the panel, drawn with a form (hasData) (the cast).
        const now = /** @type {Form} */ (this.form)[field];
        const at = this.caret?.field === field ? Math.min(this.caret.start, now.length) : now.length;
        const end = this.caret?.field === field ? Math.min(this.caret.end, now.length) : now.length;
        const value = `${now.slice(0, at)}${token}${now.slice(end)}`;
        this.set({ [field]: value });
        this.caret = { field, start: at + token.length, end: at + token.length };
        Promise.resolve().then(() => {
            // The template is this component's shadow root, and the field is the subject's box or the text's (the casts).
            const box = /** @type {HTMLInputElement | HTMLTextAreaElement | null} */ (/** @type {ShadowRoot} */ (this.template).querySelector(`[data-field="${field}"]`));
            if (!box) return;
            box.value = value;
            box.focus();
            box.setSelectionRange?.(at + token.length, at + token.length);
        });
    }

    /** Create: one draft per teacher, through the frame with its own token; nothing is sent (MSG-49). */
    create() {
        if (this.busy) return;
        // Pressed only in the panel, drawn with a form (hasData) (the cast).
        const f = /** @type {Form} */ (this.form);
        const errors = checkWriting({ ...f, date: this.usesDay ? f.date : '' }, this.words);
        this.errors = errors;
        if (hasErrors(errors)) {
            this.status = '';
            this.focusNext = '[aria-invalid="true"], [data-invalid="true"]';
            return;
        }
        const records = writeMessages({ data: this.records, subject: f.subject, body: f.body, teacherIds: f.teacherIds, date: this.usesDay ? f.date : null, values: f.values });
        // MSG-49: filled for each teacher, a subject or text longer than Salesforce keeps is refused here, naming them.
        const tooLong = checkWritten(records, this.records, this.words);
        if (hasErrors(tooLong)) {
            this.errors = tooLong;
            this.status = '';
            this.focusNext = '[aria-invalid="true"]';
            return;
        }
        // HIST-20: named by its ready-made message, or by its subject when nothing in it is filled in; else by the count alone.
        const template = ownMessages(this.records).find((/** @type {Template} */ t) => t.id === f.templateId)?.name;
        const name = template ?? (fieldsIn(f.subject).length ? '' : f.subject);
        const change = { type: 'saveRecords', written: true, name: String(name ?? '').trim(), changes: records.map((record) => ({ type: 'saveRecord', kind: 'message', record })) };
        const out = send(this.saves, change, { count: records.length }, 'write');
        this.saves = out.saves;
        this.status = 'Creating…';
        this.dispatchEvent(new CustomEvent('save', { detail: { change: out.change } }));
    }

    close() {
        if (!this.hasWriting) letGo(KEY);
        this.dispatchEvent(new CustomEvent('close'));
    }

    /** @param {KeyboardEvent} event */
    key(event) {
        if (event.key === 'Escape') {
            event.stopPropagation();
            this.close();
        }
    }

    get dayLabel() {
        return 'Day (required)';
    }
}
