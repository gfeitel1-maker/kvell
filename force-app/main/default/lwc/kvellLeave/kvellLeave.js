import { LightningElement, api } from 'lwc';
import { addDays, weekdayOf, checkTimes, specialDaysOn, planDay } from 'c/coverageRules';
import { NO_NAME, spoken, daySummary } from 'c/kvellGrid';
import { word, Word, aWord } from 'c/kvellWords';
import { readRequest, readableText, requestReason } from 'c/kvellDates';
import { isNew } from 'c/kvellRoundUp';
import { relatedRequest } from 'c/kvellRelated';
import { fileBytes, utf8Decode } from 'c/kvellSheets';

const byName = new Intl.Collator('en', { numeric: true }).compare;
const STATUSES = [
    { key: 'new', label: 'New' },
    { key: 'setAside', label: 'Set aside' },
    { key: 'accepted', label: 'Accepted' },
    { key: 'replaced', label: 'Replaced' }
];
/** Where a request came from, in words; the teacher form in the center's word for teacher (D48). */
const sourceLabel = (source, words) => ({ email: 'Forwarded by email', paste: 'Pasted', upload: 'From a file', form: `${Word('teacher', words)} form` })[source] ?? 'Pasted';
const MAX_DAYS = 60;
const MAX_TEXT = 32000;
const MAX_FILE_BYTES = 1024 * 1024;
const UNCHECKED = 'Read from the message, not checked yet';
const SCATTERED = 'More than one day is mentioned, not all in a row. Only the first is filled in; check the days.';
// Whatever holds the records loads them from a week before a date to 31 days after it
// (kvellSalesforceApp's BEFORE and AFTER), so one load holds a request's days only up to its first day + 31.
const HOLD_BEFORE = 7;
const HOLD_AFTER = 31;
let tokens = 0; // each Accept's and Save changes' own token, so only the answer to it settles it

/** How a filter's status reads in the count line above the list ("2 new requests", "1 request set aside"; All: "5 requests"). */
const STATUS_COUNT = { all: ['', ''], new: ['new ', ''], setAside: ['', ' set aside'], accepted: ['accepted ', ''], replaced: ['replaced ', ''] };
const statusLabel = (key) => STATUSES.find((s) => s.key === key)?.label ?? 'New';

function isDate(value) {
    try {
        weekdayOf(value);
        return true;
    } catch {
        return false;
    }
}

/** "Wed, Dec 9", or the value as it came when it isn't a date ("No date" when there is none). */
function shortDate(date) {
    if (!isDate(date)) return date || 'No date';
    return new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric' }).format(new Date(`${date}T00:00:00Z`));
}

/** Times as said aloud ("9:00 AM to 11:00 AM"), "Whole day", or as stored when they can't be read. */
function timesText(start, end) {
    if (!start && !end) return 'Whole day';
    if (checkTimes(start, end) === 'notATime') return `${start || '?'} to ${end || '?'}`;
    return spoken(start, end);
}

/** The same inside a sentence: "whole day", or the times as they are. */
function timesPhrase(start, end) {
    return !start && !end ? 'whole day' : timesText(start, end);
}

function datesText(startDate, endDate) {
    if (!startDate) return endDate ? `First day not given, until ${shortDate(endDate)}` : 'No dates yet';
    return endDate && endDate !== startDate ? `${shortDate(startDate)} to ${shortDate(endDate)}` : shortDate(startDate);
}

/** Two stretches of one day overlap; a whole day overlaps everything. */
function overlaps(a, b) {
    if ((!a.start && !a.end) || (!b.start && !b.end)) return true;
    return a.start < b.end && b.start < a.end;
}

/**
 * The stretches already held cover the whole of the one wanted, together if need be (1-3pm and
 * 3-5pm cover 1-5pm): a whole day only by a whole day.
 */
function covers(held, wanted) {
    if (held.some((h) => !h.start && !h.end)) return true;
    if (!wanted.start && !wanted.end) return false;
    let reached = wanted.start;
    for (const h of [...held].sort((a, b) => String(a.start).localeCompare(String(b.start)))) {
        if (h.start <= reached && h.end > reached) reached = h.end;
    }
    return reached >= wanted.end;
}

/**
 * Time off (D84): time-off requests and absences (D65, D66, D25, D37). Two sections, each a list on the left with its
 * details or form beside it (D68, D72):
 * - Requests: time-off requests to process, filtered by reason (the center's own, D99) and status. The chosen one shows its
 *   message (only here, like a reason, D25) and the teacher, dates and times read from it, marked
 *   as not checked until a change to them or Accept is saved (D66, D85). Accept records one absence per
 *   open day; Set aside puts it away. Add request reads pasted text or a .txt or .eml file.
 * - Absences: those in the records held, newest first, with their reason (the only place reasons
 *   appear, D25); a form records one without a preview (D37); one can be removed.
 * Kvell never suggests who should cover (D23).
 *
 * Inputs: `data` (the rules input, docs/data.md), `today`, `saved` { token, ok, error }, the
 * answer to a change sent with a token, `requestId` (a request to open on Requests) and `teacherId`
 * (a teacher to choose in Record absence).
 * Events: `save` { change } with { type: 'saveRecord', kind: 'absence' | 'request', record },
 * { type: 'saveRecords', changes, token } (Accept: its absences, then the request, saved in that
 * order, answered through `saved`) or { type: 'removeRecord', kind: 'absence', id }; `openday`
 * { date }; `needdata` { date, to? } when a day to check lies outside the records held
 * (data.range), or Earlier or Later asks for other dates (`to`: the last day that must be held
 * with `date`).
 */
let absenceTokens = 0; // each absence save's own token, so only the answer to it settles it

export default class KvellLeave extends LightningElement {
    _data;
    _today;
    section = 'requests';
    reasonFilter = 'all';
    statusFilter = 'new';
    chosenId = null;
    adding = false;
    draft = null;
    dirty = false;
    checked = [];
    requestErrors = []; // { field, text }, as formErrors
    note = null;
    add = { text: '', source: 'paste', fileName: '', error: '', errorField: 'text' };
    pendingText = null;
    knownIds = [];
    teacherFilter = '';
    form = this.emptyForm();
    formErrors = []; // { field, text }: field is the control it is about, or null for none
    confirmRemoveId = null;
    focusNote = false;
    focusRow = null; // { id, action }: the row button to focus after its editor closes
    focusNext = null; // a selector for what to focus after the next render (the first field refused)
    pendingAccept = null; // an Accept sent and not yet answered: { id, token, draft, record, done, date }
    pendingSave = null; // a Save changes sent and not yet answered: { id, token, draft }
    pendingRecord = null; // an absence saved from Record absence, not yet answered: { token, date, done, what }
    plan = null; // what a change's Accept (or Cancel the earlier request) will do, shown before it is done (LEAVE-27)
    acceptedHere = {}; // requests accepted here (answered yes), by id, as saved, until the next records arrive
    reading = 0; // counts file reads and openings of Add request, so only the latest read fills the box
    leaveAsked = null; // the request chosen while changes here weren't saved, until it is chosen again
    rangeAsked = null; // the dates held when Earlier or Later was pressed, until other dates arrive
    scatter = { text: null, value: false }; // whether the chosen request's text lists separate days
    readings = new Map(); // forwarded emails as read here, by id, day and text (LEAVE-52); emptied when records arrive
    _saved;
    _requestId;
    _teacherId = null;
    wantedTeacherId = null; // the teacher sent here, chosen in Record absence once the records hold them
    focusDate = false;
    _recordAbsence = null;
    wantedRecord = null; // Today's ask for Record absence ({ date, reason }), taken once the records are here (SHOW-92)
    editingId = null; // the absence opened in the editor to change, or null when recording a new one
    comboOpen = null; // the teacher field whose list of matches is showing: 'record', 'request' or 'filter'
    activeOption = 0; // the match the arrow keys are on
    draftSearch = null; // what is typed in the request's teacher field, or null to show the teacher chosen
    filterSearch = null; // what is typed in the absences filter, or null to show the teacher chosen (or Everyone)
    addressCopied = ''; // said after Copy the address
    recording = false; // the absences panel is open: Record absence pressed, or an absence being changed

    @api
    get teacherId() {
        return this._teacherId;
    }
    set teacherId(value) {
        this._teacherId = value || null;
        this.wantedTeacherId = this._teacherId;
        this.takeWantedTeacher();
    }

    /** Open Record absence with the teacher sent here chosen (only an active one), on its Date field, and the list filtered to them. */
    takeWantedTeacher() {
        const id = this.wantedTeacherId;
        if (!id || !this._data) return;
        this.wantedTeacherId = null;
        this.section = 'absences';
        this.note = null;
        // Record absence opens; someone no longer active is not chosen in it (Save would refuse them).
        this.recording = true;
        if (!this.activeTeachers.some((t) => t.id === id)) return;
        this.editingId = null;
        this.form = { ...this.form, teacherId: id, search: this.teacherName(id) };
        this.teacherFilter = id;
        this.filterSearch = null;
        this.focusDate = true;
    }

    /**
     * Today's Record absence (SHOW-92): the absences shown with Record absence open on a new
     * absence, dated as asked (today), the reason handed on chosen when the center's list has it, and
     * the teacher found there chosen (focus on the date), else focus on the teacher field.
     */
    @api
    get recordAbsence() {
        return this._recordAbsence;
    }
    set recordAbsence(value) {
        this._recordAbsence = value || null;
        this.wantedRecord = this._recordAbsence;
        this.takeWantedRecord();
    }

    takeWantedRecord() {
        const asked = this.wantedRecord;
        if (!asked || !this._data) return;
        this.wantedRecord = null;
        Object.assign(this, { section: 'absences', note: null, recording: true, editingId: null, confirmRemoveId: null, formErrors: [], comboOpen: null });
        // The center's own entry, matched whatever its capitals or spaces (as Today matched it, SHOW-90).
        const wanted = String(asked.reason ?? '').trim().toLowerCase();
        const reason = this.reasons.find((r) => r.trim().toLowerCase() === wanted) ?? '';
        this.form = { ...this.emptyForm(), date: asked.date || this.form.date, reason };
        this.focusNext = '[data-panel="record"] [data-field="teacherId"]';
        // A teacher found on Today (U8, SHOW-69): chosen when active, focus going on to the date.
        if (asked.teacherId && this.activeTeachers.some((t) => t.id === asked.teacherId)) {
            this.form = { ...this.form, teacherId: asked.teacherId, search: this.teacherName(asked.teacherId) };
            this.focusNext = null;
            this.focusDate = true;
        }
    }

    @api
    get data() {
        return this._data;
    }
    set data(value) {
        this._data = value;
        this.readings = new Map(); // the teachers or the center's closing time may have changed
        const requests = value?.requests ?? [];
        // A request just added: choose it once it arrives with its id.
        if (this.pendingText !== null) {
            const added = requests.find((r) => r.text === this.pendingText && !this.knownIds.includes(r.id));
            if (added) {
                this.pendingText = null;
                this.choose(added.id);
            }
        }
        this.knownIds = requests.map((r) => r.id);
        // The first records after a request is accepted here speak for it again, whatever status they
        // show (someone may have moved it back meanwhile). Records arriving with the yes come before it.
        this.acceptedHere = {};
        // A reason taken out of the center's list (in Setup) can't be saved from Record absence.
        if (this.form.reason && !this.reasons.includes(this.form.reason)) this.form = { ...this.form, reason: '' };
        // The absence being changed was removed (here or by someone else): the editor goes back to recording one.
        if (this.editingId && !(value?.absences ?? []).some((a) => a.id === this.editingId)) this.stopEditing();
        if (this.chosenId && !this.dirty) this.resetDraft();
        if (this.rangeAsked && (value?.range?.from !== this.rangeAsked.from || value?.range?.to !== this.rangeAsked.to)) this.rangeAsked = null;
        this.takeWantedTeacher();
        this.takeWantedRecord();
    }

    /**
     * The answer to a change sent with a token: { token, ok, error }. An Accept or Save changes is
     * settled only by the answer to its own token, never by records that arrive for another change.
     * The admin's corrections stay in the form until it answers yes: a refusal keeps them to try again.
     */
    @api
    get saved() {
        return this._saved;
    }
    set saved(value) {
        this._saved = value;
        if (!value) return;
        // Salesforce's own words for what went wrong, without their closing full stop.
        const why = (fallback) => (typeof value.error === 'string' ? value.error.trim().replace(/[.!]+$/, '') : '') || fallback;
        const accept = this.pendingAccept;
        if (accept && value.token === accept.token) {
            this.pendingAccept = null;
            if (!value.ok) {
                this.say(`Not accepted: ${why('not everything could be saved')}. Any days that did save are in the ${word('absence', this.words)} records; Accept again records the rest.`);
                return;
            }
            // Shown as accepted even if the records can't be reloaded, so Accept isn't offered twice.
            this.acceptedHere = { ...this.acceptedHere, [accept.id]: accept.record };
            this.settle(accept);
            this.say(accept.done, accept.date);
            return;
        }
        const record = this.pendingRecord;
        if (record && value.token === record.token) {
            this.settleRecord(record, value, why);
            return;
        }
        const save = this.pendingSave;
        if (save && value.token === save.token) {
            this.pendingSave = null;
            if (!value.ok) {
                const kept = save.id === this.chosenId && this.dirty ? ' Your changes are still here; Save changes tries again.' : '';
                this.say(`Not saved: ${why('the changes could not be saved')}.${kept}`);
                return;
            }
            this.settle(save);
            this.say('Changes saved.');
        }
    }

    /**
     * A request's change saved: it counts as checked, and the form shows it as saved, unless the
     * admin has typed more since it was sent (that typing stays, still to save).
     */
    settle({ id, draft }) {
        this.markChecked(id);
        if (id !== this.chosenId || draft !== this.draft) return;
        this.dirty = false;
        this.resetDraft();
    }

    @api
    get today() {
        return this._today;
    }
    set today(value) {
        this._today = value;
        if (!this.form.date) this.form = { ...this.form, date: value ?? '' };
    }

    /** A request opened from the home's list (SHOW-17): chosen on Requests, under New. */
    @api
    get requestId() {
        return this._requestId;
    }
    set requestId(value) {
        this._requestId = value;
        if (!value) return;
        Object.assign(this, { section: 'requests', statusFilter: 'new', reasonFilter: 'all', note: null });
        this.choose(value);
    }

    emptyForm() {
        return { teacherId: '', search: '', date: this._today ?? '', wholeDay: true, start: '', end: '', reason: '' };
    }

    get hasData() {
        return Boolean(this._data);
    }

    get words() {
        return this._data?.words;
    }

    get teachers() {
        return this._data?.teachers ?? [];
    }

    teacherName(id) {
        return this.teachers.find((t) => t.id === id)?.name?.trim() || NO_NAME;
    }

    /** Active teachers by name, for choosing one. */
    get activeTeachers() {
        return this.teachers
            .filter((t) => t.active !== false)
            .map((t) => ({ id: t.id, name: t.name?.trim() || NO_NAME }))
            .sort((a, b) => byName(a.name, b.name));
    }

    // ---------- the two sections ----------

    get isRequests() {
        return this.section === 'requests';
    }

    get isAbsences() {
        return this.section === 'absences';
    }

    /**
     * The two sections are tabs (U5): they switch the whole view, so they look and read as tabs,
     * not as the filters under them. Only the chosen tab is in the Tab order; arrows move between them.
     */
    get requestsTab() {
        const waiting = this.requests.filter(isNew).length;
        // Its name says the count in words ("Requests, 3 new"), with no stray space before the comma.
        return { ...this.tab('requests'), count: waiting ? String(waiting) : '', name: waiting ? `Requests, ${waiting} new` : 'Requests' };
    }

    get absencesTab() {
        return { ...this.tab('absences'), label: `${Word('absence', this.words)} records` };
    }

    tab(key) {
        const on = this.section === key;
        // The shared tabs show the chosen one by aria-selected (raised white), never kv-selected, the chosen-item look.
        return { selected: String(on), tabIndex: on ? '0' : '-1', className: 'kv-tab kv-focus' };
    }

    showSection(event) {
        this.section = event.currentTarget.dataset.section;
        this.note = null;
    }

    /**
     * Arrow keys (and Home and End) move along a tab list or a row of filters and choose the one
     * they land on, as a tab list and a radio group do; Tab leaves the row.
     */
    moveChoice(event) {
        const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
        if (!step && event.key !== 'Home' && event.key !== 'End') return;
        event.preventDefault();
        const buttons = [...event.currentTarget.querySelectorAll('button')];
        const at = buttons.indexOf(event.target);
        const index = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 : (at + step + buttons.length) % buttons.length;
        buttons[index].click();
        buttons[index].focus();
    }

    // ---------- requests ----------

    /** LEAVE-72: the reason filter is All and the center's own reasons (D99); with no list there is no filter. */
    get reasonChips() {
        const shown = this.shownReasonFilter;
        return [{ key: 'all', label: 'All' }, ...this.reasonNames.map((r) => ({ key: r, label: r }))].map((k) => this.chip(k, shown === k.key));
    }

    get hasReasonFilter() {
        return this.reasonNames.length > 0;
    }

    /** The reason filtered by, or All once that reason is no longer in the center's list. */
    get shownReasonFilter() {
        return this.reasonNames.includes(this.reasonFilter) ? this.reasonFilter : 'all';
    }

    get reasonFilterLabel() {
        return Word('reason', this.words);
    }

    /** The center's absence reasons once each, trimmed, in its order: what a request's reason is chosen from (D99). */
    get reasonNames() {
        return [...new Set(this.reasons.map((r) => r.trim()))];
    }

    /**
     * LEAVE-71: a request's reason as Time off shows it: { reason, was }. One of the center's reasons
     * (named without regard to case) is it. Anything else saved on it (an old Sick, Vacation or Other,
     * the teacher form's kind, a reason since taken out of the list) shows as the closest of the
     * center's reasons by its words, or none, with `was` saying what it came as. Nothing is changed in
     * Salesforce until the admin saves changes or accepts.
     */
    reasonOf(request) {
        return requestReason(request, this.reasonNames);
    }

    /** A request's reason in a row's tag or a panel's kind line: "No reason yet" when there is none. */
    reasonTag(request) {
        return this.reasonOf(request).reason || `No ${word('reason', this.words)} yet`;
    }

    /** Status has All too, so every request can be seen at once (U17); New stays the first shown. */
    get statusChips() {
        return [{ key: 'all', label: 'All' }, ...STATUSES].map((s) => this.chip(s, this.statusFilter === s.key));
    }

    /** A filter in its row (a radio group): the shared filter chip (kv-chip), its tick drawn when chosen (D73), and only it is in the Tab order. */
    chip(item, on) {
        return { ...item, checked: String(on), tabIndex: on ? '0' : '-1', className: 'kv-chip kv-focus chip' };
    }

    filterReason(event) {
        this.reasonFilter = event.currentTarget.dataset.key;
    }

    filterStatus(event) {
        this.statusFilter = event.currentTarget.dataset.key;
    }

    /** The requests held, with any accepted here shown as accepted until the records say so. */
    get requests() {
        return (this._data?.requests ?? []).map((r) => this.withReading(r)).map((r) => (this.acceptedHere[r.id] ? { ...r, ...this.acceptedHere[r.id] } : r));
    }

    /**
     * A forwarded email arrives with only its text (Kvell's email address can't run the reading): it is
     * read here whenever it is shown, as pasted text is when added (its sender from the teacher's own
     * From line, teacher, days, times and reason), and stays unchecked (D66, LEAVE-52). Once anything on
     * it is saved (a change, Accept), what is saved speaks for it.
     */
    withReading(r) {
        const unread = r.source === 'email' && r.checked !== true && (r.status === 'new' || r.status === 'setAside');
        if (!unread || r.teacherId || r.startDate || r.endDate || r.start || r.end || r.reason || r.kind) return r;
        const day = this.readingDay(r);
        const key = `${r.id}\n${day}\n${this.reasonNames.join('\n')}\n${r.text}`;
        if (!this.readings.has(key)) {
            // Only an active teacher is matched (LEAVE-1); "to close" ends at the center's closing time (LEAVE-3);
            // the reason is the closest of the center's own (LEAVE-70).
            const guess = readRequest(r.text, day, this.teachers.filter((t) => t.active !== false), this._data?.center?.closeTime, undefined, this.reasonNames);
            delete guess.scattered; // shown from the text, as for pasted text
            this.readings.set(key, guess);
        }
        return { ...r, ...this.readings.get(key) };
    }

    /**
     * The day a request's words ("tomorrow") count from when its email gives no date: for a forwarded
     * email the day it arrived, in the center's time zone, so its reading never moves from day to day;
     * otherwise today.
     */
    readingDay(r) {
        if (r?.source !== 'email' || typeof r.added !== 'string') return this._today;
        if (isDate(r.added)) return r.added;
        const at = new Date(r.added);
        if (Number.isNaN(at.getTime())) return this._today;
        const day = (timeZone) => {
            const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(at).map((p) => [p.type, p.value]));
            return `${parts.year}-${parts.month}-${parts.day}`;
        };
        try {
            return day(this._data?.center?.timeZone || 'UTC');
        } catch {
            return day('UTC'); // a time zone Kvell can't read
        }
    }

    get chosenRequest() {
        return this.requests.find((r) => r.id === this.chosenId) ?? null;
    }

    /** The requests shown: undated first (they need reading), then by first day. */
    get requestRows() {
        return this.requests
            .filter((r) => this.statusFilter === 'all' || (this.statusFilter === 'new' ? isNew(r) : r.status === this.statusFilter))
            .filter((r) => this.shownReasonFilter === 'all' || this.reasonOf(r).reason === this.shownReasonFilter)
            .sort((a, b) => (a.startDate ? 1 : 0) - (b.startDate ? 1 : 0) || String(a.startDate ?? '').localeCompare(String(b.startDate ?? '')) || String(a.id).localeCompare(String(b.id)))
            .map((r) => {
                // While Add request is open, no request shows as chosen, so the new one isn't read as added to it (U18).
                const chosen = r.id === this.chosenId && !this.adding;
                return {
                    id: r.id,
                    who: this.whoOf(r),
                    when: `${datesText(r.startDate, r.endDate)}${r.start || r.end ? `, ${timesText(r.start, r.end)}` : ''}`,
                    tag: this.reasonTag(r),
                    source: sourceLabel(r.source, this.words),
                    pressed: String(chosen),
                    className: `kv-row kv-focus${chosen ? ' kv-selected' : ''}`
                };
            });
    }

    get hasRequestRows() {
        return this.requestRows.length > 0;
    }

    /** What the list is showing, above it: "2 new requests", "1 request set aside with the reason Sick". */
    get requestsCount() {
        const n = this.requestRows.length;
        const [before, after] = STATUS_COUNT[this.statusFilter];
        return `${n} ${before}${n === 1 ? 'request' : 'requests'}${after}${this.withReason}`;
    }

    get requestsEmpty() {
        const status = this.statusFilter === 'all' ? '' : statusLabel(this.statusFilter).toLowerCase();
        return `No ${[status, 'requests'].filter(Boolean).join(' ')}${this.withReason}.`;
    }

    /** " with the reason Sick" while a reason filters the list (the center's names as they are, never lowercased). */
    get withReason() {
        const shown = this.shownReasonFilter;
        return shown === 'all' ? '' : ` with the ${word('reason', this.words)} ${shown}`;
    }

    /**
     * What is true about the other ways in (LEAVE-53): forwarding emails to Kvell isn't set up yet (D101)
     * and the teacher form isn't turned on yet (D100), so for now a message is pasted or its file added.
     * Once Setup holds Kvell's address it is shown under this note with a Copy button (LEAVE-61).
     */
    get notBuilt() {
        const form = `The ${word('teacher', this.words)} form isn't turned on yet.`;
        if (this.kvellEmail) return `Forward ${aWord('teacher', this.words)}'s email to Kvell's own address, below, and it arrives here as a new request. ${form}`;
        return `Forwarding emails to Kvell isn't set up yet, and the ${word('teacher', this.words)} form isn't turned on yet. For now, paste a message or add its file in Add request.`;
    }

    /** The same note inside New request, where the message is pasted or its file added. */
    get notBuiltHere() {
        return this.notBuilt.replace(' in Add request.', ' here.');
    }

    get kvellEmail() {
        return this._data?.center?.kvellEmail?.trim() ?? '';
    }

    /** Copies Kvell's address, to paste as the "To" of a forwarded email (LEAVE-61). */
    async copyAddress() {
        try {
            await navigator.clipboard.writeText(this.kvellEmail);
            this.addressCopied = 'Copied.';
        } catch {
            this.addressCopied = "Couldn't copy here. Select the address and copy it.";
        }
    }

    /** The screen's name (Time off, D84) and its two tabs, in the center's word for absence. */
    get screenLabel() {
        return `Time off: requests and ${word('absence', this.words)} records`;
    }

    whoOf(request) {
        if (request.teacherId) return this.teacherName(request.teacherId);
        return request.from?.trim() ? `${request.from.trim()} (no ${word('teacher', this.words)} matched)` : `No ${word('teacher', this.words)} matched`;
    }

    /** The form shows the chosen request as saved, its teacher field showing its teacher. */
    resetDraft() {
        this.draft = this.draftOf(this.chosenRequest);
        this.draftSearch = null;
    }

    draftOf(request) {
        if (!request) return null;
        return {
            teacherId: request.teacherId ?? '',
            reason: this.reasonOf(request).reason,
            startDate: request.startDate ?? '',
            endDate: request.endDate ?? '',
            wholeDay: !request.start && !request.end,
            start: request.start ?? '',
            end: request.end ?? ''
        };
    }

    choose(id) {
        this.chosenId = id;
        this.plan = null;
        this.adding = false;
        this.dirty = false;
        this.leaveAsked = null;
        this.requestErrors = [];
        this.resetDraft();
    }

    /**
     * Choosing another request with changes here not saved says so first and stays; choosing it
     * again moves without them. Choosing the one already open keeps what was typed.
     */
    chooseRequest(event) {
        const id = event.currentTarget.dataset.id;
        if (id === this.chosenId) {
            this.adding = false;
            this.focusIfDrawer('[data-panel="request"]');
            return;
        }
        if (this.dirty && this.leaveAsked !== id) {
            this.leaveAsked = id;
            this.say("Some changes to this request aren't saved. Save changes first, or choose the other request again to leave without them.");
            return;
        }
        this.note = null;
        this.choose(id);
        this.focusIfDrawer('[data-panel="request"]');
    }

    get showDetail() {
        return Boolean(!this.adding && this.chosenRequest && this.draft);
    }

    get showPick() {
        return !this.adding && !this.showDetail;
    }

    /**
     * The panel beside a list (the shared side-panel rule): kv-panel is the sticky panel at wide
     * widths and, below 1180px, a drawer over the right side shown only while something is open
     * (kv-panel-open). The "Choose one…" card has no kv-panel-open, so a narrow window hides it.
     */
    panelClass(open) {
        return `kv-card kv-surface kv-panel${open ? ' kv-panel-open' : ''}`;
    }

    get openPanelClass() {
        return this.panelClass(true);
    }

    get placeholderClass() {
        return this.panelClass(false);
    }

    /**
     * Close (top right of every panel) or Escape puts the panel away, with focus back on what opened
     * it: New request closes (U20); a request is put away, its row focused, unless changes to
     * it aren't saved, which is said first (pressed again, it goes without them, as LEAVE-12); Record
     * absence closes, focus back on the row's name or on Record absence.
     */
    closePanel() {
        if (this.isAbsences) {
            const id = this.editingId;
            this.stopEditing();
            this.recording = false;
            if (id) this.focusRow = { id, action: 'change' };
            else this.focusNext = '[data-action="record"]';
            return;
        }
        if (this.adding) {
            this.cancelAdding();
            return;
        }
        if (this.dirty && this.leaveAsked !== 'close') {
            this.leaveAsked = 'close';
            this.say("Some changes to this request aren't saved. Save changes first, or press Close again to leave without them.");
            return;
        }
        const id = this.chosenId;
        this.chosenId = null;
        this.draft = null;
        this.dirty = false;
        this.plan = null;
        this.leaveAsked = null;
        this.requestErrors = [];
        this.focusNext = `.kv-row[data-id="${id}"]`;
    }

    /** Escape anywhere in a panel puts it away (the teacher field's own Escape closes only its list). */
    panelKey(event) {
        if (event.key !== 'Escape') return;
        // Escape on "Remove this absence?" keeps it, as Keep does (LEAVE-17); otherwise the panel goes.
        if (this.askingRemove) this.keepAbsence();
        else this.closePanel();
    }

    get detail() {
        const r = this.chosenRequest;
        const d = this.draft;
        const status = STATUSES.some((s) => s.key === r.status) ? r.status : 'new';
        // The admin's check is saved on the request (Checked__c), so the mark doesn't come back after a reload.
        // While the admin is changing it the mark is hidden; it goes for good only once a change saves.
        const guessed = !this.dirty && r.source !== 'form' && status !== 'accepted' && r.checked !== true && !this.checked.includes(r.id);
        const words = this.words;
        const editable = status === 'new' || status === 'setAside';
        const cancelsEarlier = editable && Boolean(r.replacesId) && !d.startDate && !d.endDate;
        return {
            who: this.whoOf(r),
            // The panel's kind line, under its title (U7): what it is, its reason and its status.
            kindLine: `Request · ${this.reasonTag(r)} · ${statusLabel(status)}`,
            closeLabel: `Close ${this.whoOf(r)}'s request`,
            source: sourceLabel(r.source, words),
            from: r.from?.trim() ? `From ${r.from.trim()}` : '',
            text: r.text?.trim() || 'There is no message text.',
            editable,
            accepted: status === 'accepted',
            acceptedText:
                r.replacesId && !r.startDate && !r.endDate
                    ? 'Accepted: it cancelled the earlier request.'
                    : `Accepted: ${datesText(r.startDate, r.endDate)}, ${timesPhrase(r.start, r.end)}. Its days are in the ${word('absence', words)} records.`,
            replaced: status === 'replaced',
            replacedText: this.replacedText(r),
            related: editable && !this.plan ? this.relatedView(r, d) : null,
            plan: this.plan?.id === r.id ? this.plan : null,
            showActions: editable && this.plan?.id !== r.id,
            cancelsEarlier,
            offersAccept: !cancelsEarlier,
            guessed,
            unmatched: !d.teacherId && Boolean(r.from?.trim()),
            unmatchedText: `No active ${word('teacher', words)} has the address ${r.from?.trim()}. Choose who it is from.`,
            teacherLabel: `${Word('teacher', words)} it is from (required)`,
            teacher: this.comboView('request'),
            startEcho: this.dateEcho(d.startDate),
            endEcho: this.dateEcho(d.endDate),
            ...this.reasonView(r, d),
            fieldsClass: `kv-fieldset kv-box fields${guessed ? ' fields_guessed' : ''}`,
            setAsideLabel: status === 'setAside' ? 'Move back to new' : 'Set aside',
            ...this.errorView(this.requestErrors, ['teacherId', 'startDate', 'endDate', 'times']),
            // Save changes shows only once something here has changed (or while it saves), so it isn't one more choice to puzzle over (U8).
            showSave: this.dirty || this.pendingSave?.id === r.id,
            saveDisabled: Boolean(this.pendingSave) || this.pendingAccept?.id === r.id,
            saving: this.pendingAccept?.id === r.id,
            scattered: guessed && this.listsSeparateDays(r.text, this.readingDay(r))
        };
    }

    // ---------- duplicates, redos and updates (LEAVE-25 to LEAVE-28) ----------

    /** The day a request was added ("Fri, Dec 4"), in the center's time zone; null when not known. */
    addedDay(added) {
        if (typeof added !== 'string' || !added) return null;
        if (isDate(added)) return shortDate(added);
        const at = new Date(added);
        if (Number.isNaN(at.getTime())) return null;
        const format = (timeZone) => new Intl.DateTimeFormat('en-US', { timeZone, weekday: 'short', month: 'short', day: 'numeric' }).format(at);
        try {
            return format(this._data?.center?.timeZone || 'UTC');
        } catch {
            return format('UTC'); // a time zone Kvell can't read
        }
    }

    /** "request from Fri, Dec 4 (Mon, Dec 14 to Wed, Dec 16, accepted)", or "earlier request (…)" with no day added. */
    earlierText(earlier) {
        const day = this.addedDay(earlier.added);
        const status = statusLabel(STATUSES.some((s) => s.key === earlier.status) ? earlier.status : 'new').toLowerCase();
        return `${day ? `request from ${day}` : 'earlier request'} (${datesText(earlier.startDate, earlier.endDate)}, ${status})`;
    }

    /**
     * The note on a request that may repeat or change an earlier one, with the admin's choices;
     * Kvell never decides alone. A request linked as a change says what it changes. Compared with
     * the teacher chosen here, so an unmatched request is compared once the admin chooses one.
     */
    relatedView(r, d) {
        const button = (key, label, primary) => ({ key, label, className: `kv-button${primary ? '' : ' kv-button_secondary'} kv-focus kv-button_small` });
        if (r.replacesId) {
            const earlier = this.requests.find((x) => x.id === r.replacesId);
            const what = earlier ? `${this.teacherName(earlier.teacherId)}'s ${this.earlierText(earlier)}` : 'an earlier request that is not in the records held';
            return { text: `This changes ${what}. Accept shows what will change before anything is saved.`, actions: [button('unlink', "It's a separate request")] };
        }
        if (r.separate || !isNew(r)) return null;
        const found = relatedRequest(r, this.requests, d.teacherId);
        if (!found) return null;
        if (found.kind === 'duplicate') {
            const day = this.addedDay(found.request.added);
            return {
                text: `This looks like the same message as ${day ? `the request added ${day}` : 'an earlier request'}.`,
                actions: [button('duplicate', 'Set aside as a duplicate', true), button('separate', 'Keep both')]
            };
        }
        return {
            text: `This may change ${this.teacherName(found.request.teacherId)}'s ${this.earlierText(found.request)}.`,
            actions: [button('link', 'Treat as a change', true), button('separate', "It's a separate request")]
        };
    }

    /** A replaced request says so, and which later one replaced it when that is held. */
    replacedText(r) {
        const by = this.requests.find((x) => x.replacesId === r.id && x.status === 'accepted');
        const later = by ? ` (${by.startDate || by.endDate ? datesText(by.startDate, by.endDate) : 'a cancellation'})` : '';
        return `Replaced by a later request${later}. Nothing more to do here.`;
    }

    /** The admin's answer to the note: set aside as a duplicate, treat as a change, or keep it separate. */
    answerRelated(event) {
        const action = event.currentTarget.dataset.action;
        if (action === 'duplicate') {
            this.setAside(null, true);
            return;
        }
        if (action === 'link') {
            this.send({ type: 'saveRecord', kind: 'request', record: { id: this.chosenId, replacesId: relatedRequest(this.chosenRequest, this.requests, this.draft.teacherId).request.id } });
            this.say('Linked as a change to the earlier request. Accept shows what will change before anything is saved.');
            return;
        }
        const record = action === 'unlink' ? { id: this.chosenId, replacesId: null, separate: true } : { id: this.chosenId, separate: true };
        this.send({ type: 'saveRecord', kind: 'request', record });
        this.say(action === 'unlink' ? "Kept as a separate request. Accept records only this request's days." : 'Kept as a request of its own.');
    }

    /**
     * The request's reason field (LEAVE-71): the center's reasons, labelled in its word for reason, with
     * a hint while it shows the closest to what the request came as, and where the list is kept when
     * there is none.
     */
    reasonView(r, d) {
        const words = this.words;
        const reason = word('reason', words);
        const shown = this.reasonOf(r);
        let reasonWas = '';
        if (shown.was && d.reason === shown.reason) {
            reasonWas = shown.reason
                ? `It came as "${shown.was}". Kvell chose the closest ${reason} on the center's list; check it.`
                : `It came as "${shown.was}", which isn't on the center's ${reason} list. Choose one.`;
        }
        return {
            reasonLabel: Word('reason', words),
            reasonOptions: this.reasonNames.map((name) => ({ key: name, label: name, selected: name === d.reason })),
            noReasonSelected: !d.reason,
            reasonWas,
            noReasons: this.reasonNames.length === 0,
            noReasonsText: `No ${reason} list is set up yet; it is kept in Setup.`
        };
    }

    /** The message lists days that aren't in a row ("Dec 9 and 11"): only the first was filled in. */
    listsSeparateDays(text, day) {
        if (this.scatter.text !== text || this.scatter.day !== day) this.scatter = { text, day, value: readRequest(text, day, []).scattered };
        return this.scatter.value;
    }

    get scatteredText() {
        return SCATTERED;
    }

    get unchecked() {
        return UNCHECKED;
    }

    get draftTimes() {
        return !this.draft.wholeDay;
    }

    get absenceWord() {
        return word('absence', this.words);
    }

    get reasonWord() {
        return word('reason', this.words);
    }

    editDraft(event) {
        const field = event.target.dataset.field;
        const value = field === 'wholeDay' ? event.target.checked : event.target.value;
        this.draft = { ...this.draft, [field]: value };
        this.dirty = true;
        this.leaveAsked = null;
        this.plan = null; // what a change would do depends on what is here
    }

    markChecked(id) {
        if (!this.checked.includes(id)) this.checked = [...this.checked, id];
    }

    /** The request as the draft has it, or the problems in words. */
    checkDraft({ forAccept }) {
        const d = this.draft;
        const errors = [];
        const add = (field, text) => errors.push({ field, text });
        if (forAccept && !d.teacherId) add('teacherId', `Choose the ${word('teacher', this.words)} it is from.`);
        if (forAccept && !d.startDate) add('startDate', 'Enter the first day.');
        if (d.startDate && !isDate(d.startDate)) add('startDate', 'The first day is not a date.');
        if (d.endDate && !isDate(d.endDate)) add('endDate', 'The last day is not a date.');
        if (isDate(d.startDate) && isDate(d.endDate) && d.endDate < d.startDate) add('endDate', 'The last day is before the first day.');
        if (isDate(d.startDate) && isDate(d.endDate) && d.endDate > addDays(d.startDate, MAX_DAYS - 1)) {
            add('endDate', `That is more than ${MAX_DAYS} days. Check the dates.`);
        }
        if (!d.wholeDay) this.timeErrors(d.start, d.end).forEach((text) => add('times', text));
        return errors;
    }

    timeErrors(start, end) {
        if (!start || !end) return ['Enter a start and an end time, or choose whole day.'];
        const refused = checkTimes(start, end);
        if (refused === 'notOnFiveMinutes') return ['Times must be on five-minute marks, like 9:05.'];
        if (refused === 'endNotAfterStart') return ['The end time must be after the start time.'];
        return refused ? ['Those times could not be read.'] : [];
    }

    draftRecord(status) {
        const d = this.draft;
        return {
            id: this.chosenId,
            teacherId: d.teacherId || null,
            reason: d.reason || null,
            startDate: d.startDate || null,
            endDate: d.endDate && d.endDate !== d.startDate ? d.endDate : null,
            start: d.wholeDay ? null : d.start,
            end: d.wholeDay ? null : d.end,
            status,
            checked: true
        };
    }

    /** Save changes: sent with its own token; the changes stay in the form until it is answered yes (see `saved`). */
    saveDraft() {
        if (this.pendingSave || this.pendingAccept?.id === this.chosenId) return;
        const errors = this.checkDraft({ forAccept: false });
        this.refuse('requestErrors', errors, 'request');
        if (errors.length) return;
        const token = `save-${++tokens}`;
        this.pendingSave = { id: this.chosenId, token, draft: this.draft };
        this.say('Saving…');
        this.send({ type: 'saveRecord', kind: 'request', record: this.draftRecord(this.chosenRequest.status ?? 'new'), token });
    }

    /** Is the center open that day: an open weekday, and not closed all day for everyone. */
    isOpen(date) {
        const center = this._data?.center ?? {};
        if (Array.isArray(center.openWeekdays) && !center.openWeekdays.includes(weekdayOf(date))) return false;
        return !specialDaysOn(center.specialDays, date).some((s) => s.closed && !(s.roomIds ?? []).length);
    }

    /** Is this date inside the records held (all of them when the data doesn't say which). */
    isHeld(date) {
        const range = this._data?.range;
        return !range?.from || !range?.to || (date >= range.from && date <= range.to);
    }

    /**
     * Accept: one absence per open day of the request that isn't already recorded, then the request
     * marked accepted, all sent as one change so the request is saved only after every absence has.
     * A request linked as a change shows what will happen first and waits for a yes (LEAVE-27).
     */
    accept() {
        this.startPlan(false);
    }

    /** Cancel the earlier request: for a change with no days, it asks first, then cancels (LEAVE-28). */
    cancelEarlier() {
        this.startPlan(true);
    }

    startPlan(cancel) {
        // Another request's Accept is still saving: one at a time, said in words.
        if (this.pendingAccept) {
            this.say('Still saving the last Accept. Press Accept again once it says it is done.');
            return;
        }
        const plan = this.acceptPlan(cancel);
        this.refuse('requestErrors', plan.errors, 'request');
        if (plan.errors.length) return;
        if (plan.earlier) {
            this.plan = plan;
            this.note = null;
            this.focusNext = '[data-plan]';
            return;
        }
        this.sendPlan(plan);
    }

    /**
     * The yes to what a change will do. Worked out again first: if the records changed since it was
     * shown, the new plan is shown instead, so nothing is done that the admin didn't see.
     */
    confirmPlan() {
        const shown = this.plan;
        const plan = this.acceptPlan(shown.cancel);
        this.refuse('requestErrors', plan.errors, 'request');
        if (plan.errors.length) {
            this.plan = null;
            return;
        }
        if (JSON.stringify(plan.changes) !== JSON.stringify(shown.changes)) {
            this.plan = plan;
            this.say('The records changed since this was shown. Check what will happen now.');
            return;
        }
        this.plan = null;
        this.sendPlan(plan);
    }

    /** Keep as it is: nothing is added, removed or marked. */
    keepPlan() {
        this.plan = null;
        this.say('Nothing was changed.');
    }

    /**
     * What Accept (or Cancel the earlier request) will do, or the problems in words:
     * { errors, changes, earlier, lines, heading, yesLabel, done, saying, date, record }.
     */
    acceptPlan(cancel) {
        const errors = cancel ? [] : this.checkDraft({ forAccept: true });
        const record = this.draftRecord('accepted');
        const words = this.words;
        const absence = word('absence', words);
        const days = [];
        const partly = [];
        const unheld = [];
        let closed = 0;
        let already = 0;
        const earlierId = this.chosenRequest.replacesId;
        const earlier = earlierId ? this.requests.find((r) => r.id === earlierId) ?? null : null;
        // A general problem is about the request's days as a whole, not one field: it shows in the summary.
        const general = (text) => errors.push({ field: null, text });
        if (earlierId && !earlier) general("Kvell can't find the earlier request this changes in the records held. Choose It's a separate request to accept this one on its own.");
        const teacher = this.teachers.find((t) => t.id === record.teacherId);
        if (!cancel && !errors.length && teacher?.active === false) {
            errors.push({ field: 'teacherId', text: `${this.teacherName(record.teacherId)} is no longer an active ${word('teacher', words)}. Choose who it is from.` });
        }
        let removed = [];
        if (!errors.length) {
            const last = record.endDate ?? record.startDate;
            let first = record.startDate;
            let end = last;
            // The earlier request's own absences are found by the request that recorded them; its days must be held to see them.
            if (earlier) {
                const from = earlier.startDate || earlier.endDate;
                const to = earlier.endDate || earlier.startDate;
                if (isDate(from) && isDate(to) && to >= from && to <= addDays(from, MAX_DAYS)) {
                    for (let date = from; date <= to; date = addDays(date, 1)) if (!this.isHeld(date)) unheld.push(date);
                    first = !first || from < first ? from : first;
                    end = !end || to > end ? to : end;
                }
                const linked = (this._data?.absences ?? []).filter((a) => a.requestId === earlier.id);
                // A change keeps an earlier absence only on a day it still asks for, with the same times.
                const same = (a) => !cancel && a.date >= record.startDate && a.date <= last && (a.start ?? null) === (record.start ?? null) && (a.end ?? null) === (record.end ?? null);
                removed = linked.filter((a) => !same(a)).sort((a, b) => String(a.date).localeCompare(String(b.date)));
            }
            const gone = new Set(removed.map((a) => a.id));
            const held = (this._data?.absences ?? []).filter((a) => a.teacherId === record.teacherId && !gone.has(a.id));
            for (let date = cancel ? null : record.startDate; date && date <= last; date = addDays(date, 1)) {
                const clashes = held.filter((a) => a.date === date && overlaps(a, record));
                if (!this.isOpen(date)) closed++;
                else if (!this.isHeld(date)) unheld.push(date);
                else if (covers(clashes, record)) already++;
                else if (clashes.length) partly.push({ date, held: clashes[0] });
                else days.push(date);
            }
            this.unheldErrors([...new Set(unheld)].sort(), first, end).forEach(general);
            // Names the row it clashes with, as the absence records list it, where Change and Remove are (U9).
            for (const p of partly) {
                general(
                    `${shortDate(p.date)}: part of this is already recorded (${this.teacherName(p.held.teacherId)}, ${timesPhrase(p.held.start, p.held.end)}). Change or remove that row in the ${absence} records first, or change the times here.`
                );
            }
            // Every open day already recorded (an Accept whose request alone failed, say): only the request is marked accepted.
            if (!cancel && !errors.length && !days.length && !already) general('The center is closed on every one of these days.');
        }
        // LEAVE-73 (D99): exactly the request's reason, as chosen here (or none given), with no mapping.
        const reason = record.reason;
        const changes = [
            ...removed.map((a) => ({ type: 'removeRecord', kind: 'absence', id: a.id })),
            ...days.map((date) => ({ type: 'saveRecord', kind: 'absence', record: { teacherId: record.teacherId, date, start: record.start, end: record.end, reason, requestId: this.chosenId } })),
            ...(earlier ? [{ type: 'saveRecord', kind: 'request', record: { id: earlier.id, status: 'replaced' } }] : []),
            { type: 'saveRecord', kind: 'request', record }
        ];
        const name = this.teacherName(record.teacherId);
        const count = `${days.length} ${days.length === 1 ? 'day' : 'days'}`;
        const skipped = [
            closed ? `${closed} closed ${closed === 1 ? 'day' : 'days'} skipped` : '',
            already ? `${already} ${already === 1 ? 'day' : 'days'} already recorded` : ''
        ].filter(Boolean);
        const recorded = days.length ? `Recorded for ${name} on ${count} (${datesText(days[0], days.at(-1))})` : `Nothing new to record for ${name}`;
        const removedDays = removed.map((a) => (a.start || a.end ? `${shortDate(a.date)} (${timesText(a.start, a.end)})` : shortDate(a.date))).join('; ');
        const removedCount = `${removed.length} ${removed.length === 1 ? 'day' : 'days'}`;
        let done = `Accepted. ${recorded}${skipped.length ? `; ${skipped.join(', ')}` : ''}.`;
        if (earlier && cancel) done = `Cancelled ${name}'s earlier request. ${removed.length ? `Removed ${removedCount} (${removedDays})` : 'Nothing recorded for it needed removing'}.`;
        else if (earlier) done = `${done.slice(0, -1)}${removed.length ? `; removed ${removedCount} from the earlier request` : ''}. The earlier request is marked replaced.`;
        const lines = earlier
            ? [
                  ...(cancel ? [] : [days.length ? `Record ${count}: ${datesText(days[0], days.at(-1))}${skipped.length ? ` (${skipped.join(', ')})` : ''}.` : 'Nothing new to record.']),
                  removed.length
                      ? `Remove the ${absence} records from the earlier request that ${cancel ? 'it no longer needs' : 'the new dates no longer cover'}: ${removedDays}.`
                      : 'Nothing recorded from the earlier request needs removing.',
                  `Mark the earlier request (${datesText(earlier.startDate, earlier.endDate)}) as replaced.`
              ].map((text, i) => ({ key: String(i), text }))
            : [];
        return {
            id: this.chosenId,
            cancel,
            errors,
            changes,
            earlier,
            record,
            lines,
            heading: cancel ? `Cancelling ${name}'s earlier request will:` : `Accepting this changes ${name}'s earlier request. It will:`,
            yesLabel: cancel ? 'Yes, cancel it' : 'Accept and update',
            done,
            saying: days.length ? `Saving ${count} for ${name}…` : 'Saving…',
            date: days[0] ?? null
        };
    }

    /** Send what an Accept will do as one change with its own token; said once it is answered (see `saved`). */
    sendPlan(plan) {
        const token = `accept-${++tokens}`;
        // In the preview the answer comes at once.
        this.pendingAccept = { id: plan.id, token, draft: this.draft, record: plan.record, done: plan.done, date: plan.date };
        this.say(plan.saying);
        this.send({ type: 'saveRecords', changes: plan.changes, token });
    }

    /**
     * Days of the request outside the records held can't be checked against absences already
     * recorded: the records from its first day to its last are asked for (one load holds them when
     * the last is at most 31 days after the first), and Accept is refused in words.
     */
    unheldErrors(unheld, startDate, last) {
        if (!unheld.length) return [];
        const absence = word('absence', this.words);
        const reach = addDays(startDate, HOLD_AFTER);
        if (last > reach) {
            return [
                `Kvell can't hold all of these days at once to check them against the ${absence} records (it can hold ${shortDate(startDate)} to ${shortDate(reach)}). Shorten this request to those dates and accept it, then add the rest as a request of its own.`
            ];
        }
        this.dispatchEvent(new CustomEvent('needdata', { detail: { date: startDate, to: last } }));
        const span = datesText(unheld[0], unheld.at(-1) === unheld[0] ? null : unheld.at(-1));
        return [`Kvell is loading the ${absence} records for ${span} to check them against what is already recorded. Press Accept again in a moment.`];
    }

    /**
     * Set aside (or Move back to new) changes only the status. With changes here not saved it says
     * so first and stays; pressed again, it goes ahead without them. Not while this request's Accept saves.
     * A duplicate is set aside the same way (Set aside as a duplicate): nothing is deleted (ACCESS-9).
     */
    setAside(event, duplicate = false) {
        if (this.pendingAccept?.id === this.chosenId) return;
        const status = this.chosenRequest.status === 'setAside' ? 'new' : 'setAside';
        if (this.dirty && this.leaveAsked !== 'set-aside') {
            this.leaveAsked = 'set-aside';
            this.say(`Some changes to this request aren't saved. Save changes first, or press ${status === 'new' ? 'Move back to new' : duplicate ? 'Set aside as a duplicate' : 'Set aside'} again to go ahead without them.`);
            return;
        }
        this.send({ type: 'saveRecord', kind: 'request', record: { id: this.chosenId, status } });
        this.dirty = false;
        this.leaveAsked = null;
        this.resetDraft();
        this.requestErrors = [];
        this.plan = null;
        this.say(status === 'new' ? 'Moved back to new.' : `Set aside${duplicate ? ' as a duplicate' : ''}. Find it under Set aside.`);
    }

    // ---------- adding a request ----------

    /**
     * With changes to the open request not saved, Add request says so first and stays, since the
     * request added would open in their place; pressed again, it goes on without them (LEAVE-12).
     */
    startAdding() {
        if (this.dirty && this.leaveAsked !== 'add') {
            this.leaveAsked = 'add';
            this.say("Some changes to this request aren't saved. Save changes first, or press Add request again to leave without them.");
            return;
        }
        if (this.dirty) {
            this.dirty = false;
            this.leaveAsked = null;
            this.resetDraft();
        }
        this.adding = true;
        this.note = null;
        this.reading++;
        this.add = { text: '', source: 'paste', fileName: '', error: '', errorField: 'text' };
        this.focusIfDrawer('[data-panel="add"]');
    }

    /** The file chooser itself is hidden; its button, styled as every other, opens it (U16). */
    openFilePicker() {
        this.template.querySelector('input[data-field="file"]').click();
    }

    get fileName() {
        return this.add.fileName || 'No file chosen';
    }

    /** Close or Escape closes New request; focus goes back to Add request, which opened it. */
    cancelAdding() {
        this.adding = false;
        this.reading++;
        this.focusNext = '[data-action="add"]';
    }

    addKey(event) {
        if (event.key === 'Escape') this.cancelAdding();
    }

    /** Refuse what was added, tied to the box ('text') or the file chooser ('file'), and move focus there. */
    addError(field, text) {
        this.add = { ...this.add, error: text, errorField: field };
        this.focusNext = '[data-panel="add"] [aria-invalid="true"]';
    }

    /** The add box's and file chooser's error, each tied to its control. */
    get addView() {
        const { error, errorField } = this.add;
        const text = error && errorField === 'text' ? error : '';
        const file = error && errorField === 'file' ? error : '';
        return { hasError: Boolean(error), textError: text, textInvalid: String(Boolean(text)), fileError: file, fileInvalid: String(Boolean(file)) };
    }

    editAddText(event) {
        this.reading++; // what is typed or pasted wins over a file still being read
        this.add = { ...this.add, text: event.target.value, error: '' };
    }

    /** A .txt or .eml file, read here in the browser; an email file shows only its readable part. */
    chooseFile(event) {
        const file = event.target.files?.[0];
        if (!file) return;
        if (!/\.(txt|eml)$/i.test(file.name)) {
            this.addError('file', 'Choose a .txt or .eml file.');
            return;
        }
        if (file.size > MAX_FILE_BYTES) {
            this.addError('file', 'That file is larger than 1 MB. Paste the message instead.');
            return;
        }
        // A read that finishes after Cancel, another file, a new Add request or typing is ignored.
        const mine = ++this.reading;
        fileBytes(file).then(
            (bytes) => {
                if (mine !== this.reading) return;
                const text = utf8Decode(bytes).replace(/^\uFEFF/, ''); // a byte-order mark isn't part of the message
                this.add = { text: readableText(text), source: 'upload', fileName: file.name, error: '', errorField: 'text' };
            },
            () => {
                if (mine !== this.reading) return;
                this.addError('file', "That file couldn't be read. Paste the message instead.");
            }
        );
    }

    get fileNote() {
        return this.add.fileName ? `Read from ${this.add.fileName}. You can change the text before adding it.` : '';
    }

    saveRequest() {
        const text = this.add.text.trim();
        if (!text) {
            this.addError('text', 'Paste the message, or choose its file.');
            return;
        }
        if (text.length > MAX_TEXT) {
            this.addError('text', `The message is longer than ${MAX_TEXT.toLocaleString('en-US')} characters. Paste only the part about the time off.`);
            return;
        }
        // Only an active teacher is matched to the sender (LEAVE-1); "to close" ends at the center's usual closing time (LEAVE-3).
        const guess = readRequest(text, this._today, this.teachers.filter((t) => t.active !== false), this._data?.center?.closeTime, undefined, this.reasonNames);
        delete guess.scattered; // shown from the text, not saved
        const record = { source: this.add.source, status: 'new', text, ...guess };
        this.send({ type: 'saveRecord', kind: 'request', record });
        this.pendingText = text;
        this.adding = false;
        this.chosenId = null;
        this.statusFilter = 'new';
        this.reasonFilter = 'all';
        this.say('Request added. It opens here when it has saved; check what was read from it.');
    }

    // ---------- absences ----------

    /** The teachers the absences filter offers: those with absences held, and the one chosen even with none. */
    get teacherFilterOptions() {
        const ids = new Set((this._data?.absences ?? []).map((a) => a.teacherId));
        // The teacher chosen stays in the list even with nothing recorded in these dates.
        if (this.teacherFilter) ids.add(this.teacherFilter);
        return this.teachers
            .filter((t) => ids.has(t.id))
            .map((t) => ({ id: t.id, name: t.name?.trim() || NO_NAME }))
            .sort((a, b) => byName(a.name, b.name));
    }

    get absenceHeads() {
        const words = this.words;
        return {
            teacher: Word('teacher', words),
            reason: Word('reason', words),
            // The list's head (U8): its name and how many it shows; the table's caption for screen readers (U24).
            title: `${Word('absence', words)} records · ${this.absenceRows.length}`,
            caption: `${Word('absence', words)} records, latest date first`,
            filterLabel: `Show ${word('absence', words)} records for`,
            choose: `Choose ${aWord('absence', words)} to change it, or record one.`
        };
    }

    /** Absences held, newest first, with their reason (the only place it shows, D25). */
    get absenceRows() {
        const inactive = new Set(this.teachers.filter((t) => t.active === false).map((t) => t.id));
        return (this._data?.absences ?? [])
            .filter((a) => !this.teacherFilter || a.teacherId === this.teacherFilter)
            .map((a) => ({ a, name: this.teacherName(a.teacherId) }))
            .sort((x, y) => String(y.a.date ?? '').localeCompare(String(x.a.date ?? '')) || byName(x.name, y.name) || String(x.a.start ?? '').localeCompare(String(y.a.start ?? '')))
            .map(({ a, name }) => {
                const when = shortDate(a.date);
                return {
                    id: a.id,
                    date: when,
                    teacher: inactive.has(a.teacherId) ? `${name} (inactive)` : name,
                    times: timesText(a.start, a.end),
                    reason: a.reason?.trim() || '—',
                    changeLabel: `Change ${name}'s ${word('absence', this.words)} on ${when}`,
                    editing: String(this.editingId === a.id),
                    className: this.editingId === a.id ? 'kv-selected' : ''
                };
            });
    }

    get hasAbsenceRows() {
        return this.absenceRows.length > 0;
    }

    get absencesEmpty() {
        return this.teacherFilter ? `No ${word('absence', this.words)} records for this ${word('teacher', this.words)} in these dates.` : `No ${word('absence', this.words)} records in these dates.`;
    }

    get rangeText() {
        const range = this._data?.range;
        if (!range?.from || !range?.to) return '';
        if (this.rangeAsked) return `Loading the ${word('absence', this.words)} records ${this.rangeAsked.earlier ? `before ${shortDate(range.from)}` : `after ${shortDate(range.to)}`}…`;
        return `Showing what is held from ${shortDate(range.from)} to ${shortDate(range.to)}.`;
    }

    /** Earlier and Later move the dates held (every absence can be reached, not only this month's). */
    get rangeMoves() {
        const range = this._data?.range;
        if (!isDate(range?.from) || !isDate(range?.to)) return null;
        const absence = word('absence', this.words);
        return {
            earlierLabel: `Show the ${absence} records before ${shortDate(range.from)}`,
            laterLabel: `Show the ${absence} records after ${shortDate(range.to)}`
        };
    }

    /** Ask for the dates just before those held: a load around that date ends the day before them. */
    showEarlier() {
        const { from, to } = this._data.range;
        this.rangeAsked = { from, to, earlier: true };
        this.confirmRemoveId = null;
        this.dispatchEvent(new CustomEvent('needdata', { detail: { date: addDays(from, -(HOLD_AFTER + 1)) } }));
    }

    /** Ask for the dates just after those held: a load around that date starts the day after them. */
    showLater() {
        const { from, to } = this._data.range;
        this.rangeAsked = { from, to, earlier: false };
        this.confirmRemoveId = null;
        this.dispatchEvent(new CustomEvent('needdata', { detail: { date: addDays(to, HOLD_BEFORE + 1) } }));
    }

    /** U9: the absence open in the editor can be removed there, a quiet button that asks first (LEAVE-17). */
    get showRemove() {
        return Boolean(this.editingId) && !this.askingRemove;
    }

    get askingRemove() {
        return Boolean(this.editingId) && this.confirmRemoveId === this.editingId;
    }

    get removeLabel() {
        const a = (this._data?.absences ?? []).find((x) => x.id === this.editingId);
        return a ? `Remove ${this.teacherName(a.teacherId)}'s ${word('absence', this.words)} on ${shortDate(a.date)}` : '';
    }

    get removeQuestion() {
        return `Remove this ${word('absence', this.words)}?`;
    }

    // The pressed button is replaced by others, so focus moves to the one now in its place.
    askRemove() {
        this.confirmRemoveId = this.editingId;
        this.focusNext = '[data-panel="record"] [data-action="remove"]';
    }

    keepAbsence() {
        this.confirmRemoveId = null;
        this.focusNext = '[data-panel="record"] [data-action="ask-remove"]';
    }

    /** Removed: the editor closes, focus going to Record absence, since the row is gone. */
    removeAbsence() {
        this.send({ type: 'removeRecord', kind: 'absence', id: this.editingId });
        this.confirmRemoveId = null;
        this.stopEditing();
        this.recording = false;
        this.focusNext = '[data-action="record"]';
        this.say(`${Word('absence', this.words)} removed.`);
    }

    get recordLabel() {
        return `Record ${word('absence', this.words)}`;
    }

    /** Record absence opens the editor empty (or, while one is being changed, starts a new one instead). */
    startRecording() {
        if (this.editingId) this.stopEditing();
        this.recording = true;
        this.confirmRemoveId = null;
        this.focusNext = '[data-panel="record"] h2';
    }

    /** Choosing a row opens it in the editor beside the list, its teacher, day, times and reason ready to change (U19, U9). */
    changeAbsence(event) {
        const a = (this._data?.absences ?? []).find((x) => x.id === event.currentTarget.dataset.id);
        const inactive = this.teachers.some((t) => t.id === a.teacherId && t.active === false);
        this.editingId = a.id;
        this.recording = true;
        this.confirmRemoveId = null;
        this.formErrors = [];
        this.comboOpen = null;
        this.form = {
            teacherId: a.teacherId ?? '',
            search: `${this.teacherName(a.teacherId)}${inactive ? ' (inactive)' : ''}`,
            date: a.date ?? '',
            wholeDay: !a.start && !a.end,
            start: a.start ?? '',
            end: a.end ?? '',
            reason: this.reasons.includes(a.reason) ? a.reason : ''
        };
        this.focusNext = '[data-panel="record"] h2';
    }

    /** Back to recording a new absence, the form empty on the same date. */
    stopEditing() {
        this.editingId = null;
        this.formErrors = [];
        this.comboOpen = null;
        this.form = { ...this.emptyForm(), date: this.form.date };
    }

    /** The center's absence reasons, as Record absence offers them. */
    get reasons() {
        return (this._data?.center?.absenceReasons ?? []).filter((r) => typeof r === 'string' && r.trim());
    }

    get formTimes() {
        return !this.form.wholeDay;
    }

    /**
     * The editor's head (U7): a new one is "Record absence"; one being changed is named by its
     * teacher, with what it is and its date on the kind line, as it is saved (not as being typed).
     */
    get recordHead() {
        const absence = word('absence', this.words);
        const a = this.editingId ? (this._data?.absences ?? []).find((x) => x.id === this.editingId) : null;
        if (!a) return { title: `Record ${absence}`, kindLine: '', closeLabel: `Close Record ${absence}` };
        const name = this.teacherName(a.teacherId);
        return { title: name, kindLine: `Change ${absence} · ${shortDate(a.date)}`, closeLabel: `Close ${name}'s ${absence}` };
    }

    // ---------- the teacher fields: one type-ahead (combobox) for each (U9, U19) ----------

    /**
     * What each teacher field holds: Record absence's ('record'), the request's "Teacher it is from"
     * ('request') and the absences filter ('filter', with Everyone as its cleared state). `text` is
     * what the box shows for the one chosen.
     */
    comboSource(name) {
        if (name === 'record') {
            const f = this.form;
            return { search: f.search, chosen: f.teacherId, text: this.teacherName(f.teacherId), options: this.activeTeachers };
        }
        if (name === 'request') {
            const id = this.draft?.teacherId ?? '';
            // A teacher no longer active still shows as chosen rather than vanishing.
            const inactive = this.teachers.some((t) => t.id === id && t.active === false);
            const text = id ? `${this.teacherName(id)}${inactive ? ' (inactive)' : ''}` : '';
            return { search: this.draftSearch ?? text, chosen: id, text, options: this.activeTeachers };
        }
        const text = this.teacherFilter ? this.teacherName(this.teacherFilter) : '';
        return { search: this.filterSearch ?? text, chosen: this.teacherFilter, text, options: [{ id: '', name: 'Everyone' }, ...this.teacherFilterOptions] };
    }

    /** The teachers whose name holds what is typed (all of them when it is empty or names the one chosen). */
    comboMatches(name) {
        const { search, chosen, text, options } = this.comboSource(name);
        const typed = search.trim().toLowerCase();
        const showingChosen = Boolean(chosen) && typed === text.toLowerCase();
        return options.filter((t) => showingChosen || !typed || t.name.toLowerCase().includes(typed));
    }

    /** One teacher field as the template shows it. */
    comboView(name) {
        const { search, chosen } = this.comboSource(name);
        const matches = this.comboMatches(name);
        const showing = this.comboOpen === name;
        const open = showing && matches.length > 0;
        const active = Math.min(this.activeOption, matches.length - 1);
        return {
            search,
            chosen,
            listClosed: !open,
            expanded: String(open),
            activeDescendant: open ? `${name}-option-${active}` : null,
            options: matches.map((t, i) => ({
                ...t,
                key: t.id || 'everyone',
                domId: `${name}-option-${i}`,
                selected: String(i === active),
                className: `option${i === active ? ' kv-selected' : ''}`
            })),
            noMatches: showing && matches.length === 0
        };
    }

    get formView() {
        const f = this.form;
        const words = this.words;
        const reasons = this.reasons;
        return {
            teacherLabel: `${Word('teacher', words)} (required)`,
            listLabel: Word('teacher', words),
            teacherHint: 'Type part of a name, then choose from the list.',
            teacher: this.comboView('record'),
            dateEcho: this.dateEcho(f.date),
            noMatchesText: `No active ${word('teacher', words)} is called that.`,
            reasonLabel: Word('reason', words),
            reasonOptions: reasons.map((r) => ({ key: r, label: r, selected: r === f.reason })),
            noReasonSelected: !f.reason,
            noReasons: reasons.length === 0,
            noReasonsText: `No ${word('reason', words)} list is set up yet; it is kept in Setup.`,
            ...this.errorView(this.formErrors, ['teacherId', 'date', 'times'])
        };
    }

    get filterView() {
        return { ...this.comboView('filter'), noMatchesText: `No ${word('teacher', this.words)} with ${aWord('absence', this.words)} here is called that.` };
    }

    editForm(event) {
        const field = event.target.dataset.field;
        const value = field === 'wholeDay' ? event.target.checked : event.target.value;
        this.form = { ...this.form, [field]: value };
    }

    /**
     * Typing in a teacher field lists the teachers whose name holds it; a name typed in full that
     * only one of them has chooses them, anything else chooses no one (Everyone, in the filter).
     */
    typeTeacher(event) {
        const name = event.target.dataset.combo;
        const search = event.target.value;
        const typed = search.trim().toLowerCase();
        const exact = this.comboSource(name).options.filter((t) => t.name.toLowerCase() === typed);
        const id = exact.length === 1 ? exact[0].id : '';
        if (name === 'record') this.form = { ...this.form, search, teacherId: id };
        if (name === 'request') {
            this.draftSearch = search;
            this.setDraftTeacher(id);
        }
        if (name === 'filter') {
            this.filterSearch = search;
            this.setFilter(id);
        }
        this.comboOpen = name;
        this.activeOption = 0;
    }

    openTeachers(event) {
        const name = event.currentTarget.dataset.combo;
        const { chosen } = this.comboSource(name);
        this.comboOpen = name;
        this.activeOption = Math.max(0, this.comboMatches(name).findIndex((t) => t.id === chosen));
    }

    /** Leaving a field closes its list; the filter goes back to showing who it filters by. */
    closeTeachers(event) {
        this.comboOpen = null;
        if (event.currentTarget.dataset.combo === 'filter') this.filterSearch = null;
    }

    /** Down and Up move through the matches (opening the list), Enter chooses, Escape closes the list. */
    teacherKey(event) {
        const name = event.currentTarget.dataset.combo;
        const matches = this.comboMatches(name);
        const open = this.comboOpen === name;
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            if (!open) {
                this.openTeachers(event);
                return;
            }
            const step = event.key === 'ArrowDown' ? 1 : -1;
            this.activeOption = (Math.min(this.activeOption, matches.length - 1) + step + matches.length) % matches.length;
            return;
        }
        if (event.key === 'Enter' && open && matches.length) {
            event.preventDefault();
            this.pickTeacher(name, matches[Math.min(this.activeOption, matches.length - 1)].id);
            return;
        }
        if (event.key === 'Escape' && open) {
            event.stopPropagation();
            this.comboOpen = null;
        }
    }

    /** A pointer press on a match keeps focus in the box, so the list doesn't close before the click lands. */
    holdFocus(event) {
        event.preventDefault();
    }

    chooseTeacher(event) {
        this.pickTeacher(event.currentTarget.dataset.combo, event.currentTarget.dataset.id);
    }

    pickTeacher(name, id) {
        if (name === 'record') this.form = { ...this.form, teacherId: id, search: this.teacherName(id) };
        if (name === 'request') {
            this.draftSearch = null;
            this.setDraftTeacher(id);
        }
        if (name === 'filter') {
            this.filterSearch = null;
            this.setFilter(id);
        }
        this.comboOpen = null;
    }

    /** The request's teacher changed: a change to save, as any other (LEAVE-12). */
    setDraftTeacher(id) {
        if (id === this.draft.teacherId) return;
        this.draft = { ...this.draft, teacherId: id };
        this.dirty = true;
        this.leaveAsked = null;
        this.plan = null;
    }

    setFilter(id) {
        this.teacherFilter = id;
        this.confirmRemoveId = null;
    }

    /** A date as Kvell writes it ("Mon, Dec 7"), with the year when it isn't this year's; empty when there is none (U16). */
    dateEcho(date) {
        if (!isDate(date)) return '';
        const year = date.slice(0, 4);
        return year === String(this._today ?? '').slice(0, 4) ? shortDate(date) : `${shortDate(date)}, ${year}`;
    }

    /** Record an absence: checked in words, then saved without a preview (D37). */
    saveAbsence() {
        const f = this.form;
        const errors = [];
        const add = (field, text) => errors.push({ field, text });
        // Only an active teacher can be chosen (one sent from an inactive teacher's week is not);
        // an absence being changed may keep the teacher it already has.
        const kept = Boolean(this.editingId) && (this._data?.absences ?? []).some((a) => a.id === this.editingId && a.teacherId === f.teacherId);
        if (!kept && !this.activeTeachers.some((t) => t.id === f.teacherId)) add('teacherId', `Choose who is ${word('absent', this.words)}.`);
        if (!isDate(f.date)) add('date', 'Enter the date.');
        if (!f.wholeDay) this.timeErrors(f.start, f.end).forEach((text) => add('times', text));
        const record = { ...(this.editingId ? { id: this.editingId } : {}), teacherId: f.teacherId, date: f.date, start: f.wholeDay ? null : f.start, end: f.wholeDay ? null : f.end, reason: f.reason || null };
        if (!errors.length && !this.isHeld(f.date)) {
            // Its day's records aren't held, so a clash couldn't be seen: ask for them, and check then.
            this.dispatchEvent(new CustomEvent('needdata', { detail: { date: f.date } }));
            add(null, `Kvell is loading the ${word('absence', this.words)} records for ${shortDate(f.date)} to check it against what is already recorded. Press Save again in a moment.`);
        }
        if (!errors.length && (this._data?.absences ?? []).some((a) => a.id !== this.editingId && a.teacherId === f.teacherId && a.date === f.date && overlaps(a, record))) {
            add('date', `${this.teacherName(f.teacherId)} is already ${word('absent', this.words)} at that time on ${shortDate(f.date)}.`);
        }
        this.refuse('formErrors', errors, 'record');
        if (errors.length) return;
        if (this.pendingRecord) {
            this.say('Still saving the last one…');
            return;
        }
        // Saved with a token (LEAVE-60): the form stays, Save unavailable, until the answer says what happened.
        const token = `absence-${++absenceTokens}`;
        const what = `${this.teacherName(f.teacherId)}, ${shortDate(f.date)}, ${timesPhrase(record.start, record.end)}`;
        this.pendingRecord = { token, date: f.date, done: `${this.editingId ? 'Changed' : 'Saved'}: ${what}.`, what };
        this.comboOpen = null;
        this.send({ type: 'saveRecord', kind: 'absence', record, token });
        this.say(`Saving: ${what}…`);
    }

    get savingAbsence() {
        return this.pendingRecord ? 'true' : null;
    }

    /**
     * LEAVE-60: an absence saved closes Record absence and says what it does to that day, counted in
     * rooms (D83) from the records now held: "Saved: Avery, Mon, Dec 7, whole day. 4 rooms are under
     * on Mon, Dec 7.", with Open Mon, Dec 7 in Coverage beside it. A refusal keeps the form as typed.
     */
    settleRecord(record, value, why) {
        this.pendingRecord = null;
        if (!value.ok) {
            this.say(`Not saved: ${why(`the ${word('absence', this.words)} could not be saved`)}. It is still in the form; Save tries again.`);
            return;
        }
        this.editingId = null;
        this.recording = false;
        this.formErrors = [];
        this.form = { ...this.emptyForm(), date: record.date };
        this.say(`${record.done} ${this.dayEffect(record.date)}`, record.date);
    }

    /** What a day now looks like, in rooms under (D83), from the records held. */
    dayEffect(date) {
        const w = (k) => word(k, this.words);
        const on = shortDate(date);
        const plan = planDay(this._data, date);
        if (plan.closed) return `The center is closed on ${on}.`;
        const n = daySummary(plan).roomsUnder;
        if (!n) return `Every ${w('room')} is covered on ${on}.`;
        return `${n} ${n === 1 ? w('room') : w('rooms')} ${n === 1 ? 'is' : 'are'} ${w('under')} on ${on}.`;
    }

    // ---------- shared ----------

    /**
     * Hold a form's refusals ({ field, text }) and, when one is about a field, move focus to the
     * first field marked wrong after the render; one about no field leaves focus where it is.
     */
    refuse(key, errors, panelKey) {
        this[key] = errors;
        if (errors.some((e) => e.field)) this.focusNext = `[data-panel="${panelKey}"] [aria-invalid="true"]`;
    }

    /**
     * Each field's error, beside it and describing it ({field}Error, {field}Invalid), and a short
     * summary to announce: "Check the marked field(s)" and whatever is about no one field.
     */
    errorView(errors, fields) {
        const view = {};
        for (const field of fields) {
            const text = errors
                .filter((e) => e.field === field)
                .map((e) => e.text)
                .join(' ');
            view[`${field}Error`] = text;
            view[`${field}Invalid`] = String(Boolean(text));
        }
        const marked = new Set(errors.filter((e) => e.field).map((e) => e.field)).size;
        const summary = [
            ...(marked ? [{ key: 'fields', text: marked === 1 ? 'Check the marked field.' : `Check the ${marked} marked fields.`, fields: 'true' }] : []),
            ...errors.filter((e) => !e.field).map((e, i) => ({ key: String(i), text: e.text, fields: 'false' }))
        ];
        return { ...view, hasErrors: summary.length > 0, errors: summary };
    }

    /**
     * Say what was done, where a screen reader announces it, and move focus there: the button just
     * pressed may be gone (a request accepted, a row removed), and focus must not drop to the page.
     */
    say(text, date = null) {
        this.note = { text, date };
        this.focusNote = true;
    }

    /** A textarea's text can't be bound in the template; keep the add box showing what is held. */
    renderedCallback() {
        const box = this.template.querySelector('textarea[data-field="text"]');
        if (box && box.value !== this.add.text) box.value = this.add.text;
        if (this.focusNote) {
            this.focusNote = false;
            this.template.querySelector('.note')?.focus();
        }
        if (this.focusNext) {
            const target = this.template.querySelector(this.focusNext);
            this.focusNext = null;
            target?.focus();
        }
        if (this.focusRow) {
            const { id, action } = this.focusRow;
            this.focusRow = null;
            const row = [...this.template.querySelectorAll('tr[data-id]')].find((tr) => tr.dataset.id === id);
            row?.querySelector(`[data-action="${action}"]`)?.focus();
        }
        if (this.focusDate) {
            this.focusDate = false;
            this.template.querySelector('[data-panel="record"] [data-field="date"]')?.focus();
        }
    }

    /**
     * Below 1180px a panel is a drawer over the list (the shared side-panel rule), so focus left on
     * the row chosen would sit behind it: focus moves to the drawer's heading. Beside the list (a
     * sticky panel, not a fixed one) focus stays on the row.
     */
    focusIfDrawer(selector) {
        // After the render this change brings (renders run first), or at once when nothing renders.
        Promise.resolve().then(() => {
            const panel = this.template.querySelector(selector);
            if (panel && getComputedStyle(panel).position === 'fixed') panel.querySelector('h2').focus();
        });
    }

    get noteText() {
        return this.note?.text ?? '';
    }

    get noteDate() {
        return this.note?.date ?? null;
    }

    get openDayLabel() {
        return `Open ${shortDate(this.note?.date)} in Coverage`;
    }

    openDay() {
        this.dispatchEvent(new CustomEvent('openday', { detail: { date: this.note.date } }));
    }

    send(change) {
        this.dispatchEvent(new CustomEvent('save', { detail: { change } }));
    }
}
