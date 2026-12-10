import { LightningElement, api } from 'lwc';
import { word, Word, aWord, count } from 'c/kvellWords';
import { longDate } from 'c/kvellDateTime';
import {
    FIELDS, ownMessages, fieldsIn, isField, formFields, checkWriting, checkWritten, writeMessages, teachersInRoom, fill, fillLine, standardValues
} from 'c/kvellMessages';
import { readyMade } from 'c/kvellChangeWords';
import { sortPlaces } from 'c/coveragePlaces';
import { keep, kept, letGo } from 'c/kvellDraft';
import { NO_SAVES, send, settle, waiting } from 'c/kvellSaveTracker';
import { hasErrors, summaryWords } from 'c/kvellFieldErrors';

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
 */
export default class KvellWriteMessage extends LightningElement {
    _today;
    records;

    /** The center's today: the day {Day} starts on, until another is chosen. */
    @api
    get today() {
        return this._today;
    }
    set today(value) {
        this._today = value;
        if (this.form && !this.form.date && value) this.form = { ...this.form, date: value };
    }

    _saved;
    form = null;
    errors = {};
    saves = NO_SAVES;
    status = '';
    caret = null;
    focusNext = '[data-write-title]';

    @api
    get data() {
        return this.records;
    }
    set data(value) {
        this.records = value;
        if (!this.form) this.form = kept(KEY)?.draft ?? this.blank();
        if (!this.form.date && this._today) this.form = { ...this.form, date: this._today };
        // A teacher no longer listed (or made inactive) is no longer chosen.
        const active = new Set(this.teachers.map((t) => t.id));
        if (this.form.teacherIds.some((id) => !active.has(id))) this.form = { ...this.form, teacherIds: this.form.teacherIds.filter((id) => active.has(id)) };
    }

    @api
    get saved() {
        return this._saved;
    }
    set saved(value) {
        this._saved = value;
        const { saves, settled } = settle(this.saves, value);
        if (!settled) return;
        this.saves = saves;
        if (!settled.ok) {
            this.status = `The ${word('messages', this.words)} weren't created: ${settled.why}. What you wrote is still here.`;
            return;
        }
        const n = settled.count;
        // Said of the ones just made, never as Waiting's total, which may hold others.
        const status = `Created ${count(n, 'message', this.words)}. ${n === 1 ? 'It waits' : 'They wait'} in Waiting until you send ${n === 1 ? 'it' : 'them'}.`;
        letGo(KEY);
        this.form = this.blank();
        this.status = status;
        this.dispatchEvent(new CustomEvent('done', { detail: { status, count: n } }));
    }

    blank() {
        return { templateId: BLANK, teacherIds: [], date: this.today ?? '', subject: '', body: '', values: {} };
    }

    disconnectedCallback() {
        // What was written stays for when the admin comes back (D108), unless it is empty or made.
        if (this.form && this.hasWriting) keep(KEY, { draft: this.form, baseline: this.blank() });
    }

    renderedCallback() {
        const box = this.template.querySelector('textarea[data-field="body"]');
        if (box && this.form && box.value !== this.form.body) box.value = this.form.body;
        if (!this.focusNext) return;
        const target = this.template.querySelector(this.focusNext);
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
        return (this.records?.teachers ?? []).filter((t) => t.active !== false).sort((a, b) => String(a.name ?? '').localeCompare(String(b.name ?? '')));
    }

    get startChoices() {
        const chosen = this.form.templateId;
        return [
            { value: BLANK, label: `A blank ${word('message', this.words)}`, selected: chosen === BLANK },
            ...ownMessages(this.records).map((t) => ({ value: t.id, label: String(t.name ?? '').trim() || '(no name)', selected: chosen === t.id }))
        ];
    }

    get startLabel() {
        return `Start from a ${readyMade(this.words, false)}`;
    }

    get teachersLegend() {
        return `${Word('teachers', this.words)} (required)`;
    }

    get teacherRows() {
        const on = new Set(this.form.teacherIds);
        return this.teachers.map((t) => ({ id: t.id, name: String(t.name ?? '').trim() || '(no name)', checked: on.has(t.id) }));
    }

    get chosenLine() {
        const n = this.form.teacherIds.length;
        return n ? `${n} chosen` : 'None chosen yet';
    }

    get everyoneLabel() {
        return `Every ${word('teacher', this.words)}`;
    }

    get roomChoices() {
        const rooms = sortPlaces((this.records?.rooms ?? []).filter((r) => r.active !== false));
        return [{ value: '', label: `Add a ${word('room', this.words)}'s ${word('teachers', this.words)}…` }, ...rooms.map((r) => ({ value: r.id, label: String(r.name ?? '').trim() || '(no name)' }))];
    }

    get roomLabel() {
        return `By ${word('room', this.words)}`;
    }

    get usesDay() {
        return isField(FIELDS.day, fieldsIn(`${this.form.subject}\n${this.form.body}`));
    }

    /** One box for each fill-in field the text uses beyond first name, the day and the center (MSG-48). */
    get formBoxes() {
        return formFields(this.form.subject, this.form.body).map((label, i) => {
            const error = this.errors[`field:${label}`] ?? '';
            return { key: label, id: `write-field-${i}`, errorId: `write-field-${i}-error`, label: `${label} (required)`, field: label, value: this.form.values[label] ?? '', error, invalid: error ? 'true' : 'false', describedBy: error ? `write-field-${i}-error` : null };
        });
    }

    get hasBoxes() {
        return this.formBoxes.length > 0;
    }

    get chips() {
        return [FIELDS.firstName, FIELDS.day, FIELDS.center, ...formFields(this.form.subject, this.form.body)].map((label) => ({ key: label, label, token: `{${label}}`, aria: `Put in the fill-in field ${label}` }));
    }

    get chipsLabel() {
        return 'Fill-in fields: choose one to put it where the cursor is. Type {Any name} for a field of your own.';
    }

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

    get teachersWord() {
        return word('teachers', this.words);
    }

    get errorSummary() {
        return summaryWords(this.errors);
    }

    get hasErrorSummary() {
        return hasErrors(this.errors);
    }

    /** The message filled for the first teacher chosen (an example name before any is), as it is typed (MSG-48). */
    get preview() {
        const f = this.form;
        const first = this.teachers.find((t) => f.teacherIds.includes(t.id));
        const teacher = first ?? { name: 'Ana Example' };
        const values = { ...f.values, ...standardValues(this.records, teacher, f.date) };
        const who = first ? `For ${String(first.name).trim()}` : `An example, until you choose a ${word('teacher', this.words)}`;
        return { who, subject: fillLine(f.subject, values), body: fill(f.body, values) };
    }

    get previewLabel() {
        const more = this.form.teacherIds.length - 1;
        return `Preview: ${this.preview.who}${more > 0 ? ` (and ${more} more, each with their own name)` : ''}`;
    }

    get createLabel() {
        const n = this.form.teacherIds.length;
        return n ? `Create ${count(n, 'message', this.words)}` : `Create ${word('messages', this.words)}`;
    }

    get busy() {
        return waiting(this.saves);
    }

    get sendNote() {
        return `Nothing is sent: each one waits in To send for you to check and send.`;
    }

    // ---------- writing ----------

    set(changes) {
        this.form = { ...this.form, ...changes };
        const cleared = { ...this.errors };
        for (const k of Object.keys(changes)) delete cleared[k === 'teacherIds' ? 'teachers' : k === 'date' ? 'day' : k];
        this.errors = cleared;
    }

    chooseStart(event) {
        const id = event.target.value;
        const t = ownMessages(this.records).find((x) => x.id === id);
        // A ready-made message's subject and text come in; its own fields are boxes to fill (MSG-48).
        // MSG-49: a ready-made message with no subject of its own starts with its name as the subject.
        this.set({ templateId: id, subject: t ? String(t.subject ?? '').trim() || String(t.name ?? '').trim() : '', body: t ? t.body ?? '' : '', values: {} });
        this.errors = {};
    }

    toggleTeacher(event) {
        const id = event.target.dataset.id;
        const ids = this.form.teacherIds.filter((x) => x !== id);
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
     */
    addRoom(event) {
        const roomId = event.target.value;
        if (!roomId) return;
        const day = this.usesDay && this.form.date ? this.form.date : null;
        const ids = teachersInRoom(this.records, roomId, { day, today: this.today });
        const room = String((this.records?.rooms ?? []).find((r) => r.id === roomId)?.name ?? '').trim();
        const added = ids.filter((id) => !this.form.teacherIds.includes(id));
        this.set({ teacherIds: [...this.form.teacherIds, ...added] });
        const when = day ? ` on ${longDate(day)}` : '';
        this.status = ids.length
            ? `Added ${count(added.length, 'teacher', this.words)} from ${room}${when}.`
            : `No ${word('teachers', this.words)} work in ${room}${when} on their ${word('usualSchedule', this.words)}.`;
        event.target.value = '';
    }

    typeText(event) {
        this.set({ [event.target.dataset.field]: event.target.value });
    }

    chooseDay(event) {
        this.set({ date: event.target.value ?? '' });
    }

    typeValue(event) {
        const field = event.target.dataset.fill;
        this.form = { ...this.form, values: { ...this.form.values, [field]: event.target.value } };
        const cleared = { ...this.errors };
        delete cleared[`field:${field}`];
        this.errors = cleared;
    }

    noteCaret(event) {
        const box = event.target;
        this.caret = { field: box.dataset.field, start: box.selectionStart ?? box.value.length, end: box.selectionEnd ?? box.value.length };
    }

    /** A chip: its field goes where the cursor was in the subject or the text (the text's end otherwise). */
    putField(event) {
        const token = event.currentTarget.dataset.token;
        const field = this.caret?.field === 'subject' ? 'subject' : 'body';
        const now = this.form[field];
        const at = this.caret?.field === field ? Math.min(this.caret.start, now.length) : now.length;
        const end = this.caret?.field === field ? Math.min(this.caret.end, now.length) : now.length;
        const value = `${now.slice(0, at)}${token}${now.slice(end)}`;
        this.set({ [field]: value });
        this.caret = { field, start: at + token.length, end: at + token.length };
        Promise.resolve().then(() => {
            const box = this.template.querySelector(`[data-field="${field}"]`);
            if (!box) return;
            box.value = value;
            box.focus();
            box.setSelectionRange?.(at + token.length, at + token.length);
        });
    }

    /** Create: one draft per teacher, through the frame with its own token; nothing is sent (MSG-49). */
    create() {
        if (this.busy) return;
        const f = this.form;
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
        const template = ownMessages(this.records).find((t) => t.id === f.templateId)?.name;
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

    key(event) {
        if (event.key === 'Escape') {
            event.stopPropagation();
            this.close();
        }
    }

    get dayLabel() {
        return 'Day (required: the text says {Day})';
    }

    get dayHint() {
        return this.form.date ? `{Day} reads "${longDate(this.form.date)}".` : '';
    }
}
