import { LightningElement, api } from 'lwc';
import { addDays, weekdayOf, checkTimes } from 'c/coverageRules';
import { NO_NAME, spoken } from 'c/kvellGrid';
import { word, Word } from 'c/kvellWords';
import { readRequest, readableText } from 'c/kvellDates';
import { isNew } from 'c/kvellRoundUp';
import { relatedRequest } from 'c/kvellRelated';

const byName = new Intl.Collator('en', { numeric: true }).compare;
const KINDS = [
    { key: 'sick', label: 'Sick' },
    { key: 'vacation', label: 'Vacation' },
    { key: 'other', label: 'Other' }
];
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

/** A filter is the shared small button, shaded with a full outline when chosen (D73); `hook` only names it. */
const toggleClass = (hook, on) => `kv-button kv-button_secondary kv-focus kv-button_small ${hook}${on ? ' kv-selected' : ''}`;
/** How a filter's status reads in the count line above the list ("2 new requests", "1 request set aside"). */
const STATUS_COUNT = { new: ['new ', ''], setAside: ['', ' set aside'], accepted: ['accepted ', ''], replaced: ['replaced ', ''] };
const kindLabel = (key) => KINDS.find((k) => k.key === key)?.label ?? 'Other';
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
 * Leave requests and absences (D65, D66, D25, D37). Two sections, each a list on the left with its
 * details or form beside it (D68, D72):
 * - Requests: time-off requests to process, filtered by kind and status. The chosen one shows its
 *   message (only here, like a reason, D25) and the teacher, dates and times read from it, marked
 *   as not checked until the admin changes or confirms them (D66). Accept records one absence per
 *   open day; Set aside puts it away. Add a request reads pasted text or a .txt or .eml file.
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
export default class KvellLeave extends LightningElement {
    _data;
    _today;
    section = 'requests';
    kindFilter = 'all';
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
    focusRow = null; // { id, action }: the row button to focus after Remove asks or Keep answers
    focusNext = null; // a selector for what to focus after the next render (the first field refused)
    pendingAccept = null; // an Accept sent and not yet answered: { id, token, draft, record, done, date }
    pendingSave = null; // a Save changes sent and not yet answered: { id, token, draft }
    plan = null; // what a change's Accept (or Cancel the earlier request) will do, shown before it is done (LEAVE-27)
    acceptedHere = {}; // requests accepted here (answered yes), by id, as saved, until the next records arrive
    reading = 0; // counts file reads and openings of Add a request, so only the latest read fills the box
    leaveAsked = null; // the request chosen while changes here weren't saved, until it is chosen again
    rangeAsked = null; // the dates held when Earlier or Later was pressed, until other dates arrive
    scatter = { text: null, value: false }; // whether the chosen request's text lists separate days
    _saved;
    _requestId;
    _teacherId = null;
    wantedTeacherId = null; // the teacher sent here, chosen in Record absence once the records hold them
    focusDate = false;
    editingId = null; // the absence opened in the editor to change, or null when recording a new one
    teacherListOpen = false; // the teacher field's list of matches is showing
    activeOption = 0; // the match the arrow keys are on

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
        if (!this.activeTeachers.some((t) => t.id === id)) return;
        this.editingId = null;
        this.form = { ...this.form, teacherId: id, search: this.teacherName(id) };
        this.teacherFilter = id;
        this.focusDate = true;
    }

    @api
    get data() {
        return this._data;
    }
    set data(value) {
        this._data = value;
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
        if (this.chosenId && !this.dirty) this.draft = this.draftOf(this.chosenRequest);
        if (this.rangeAsked && (value?.range?.from !== this.rangeAsked.from || value?.range?.to !== this.rangeAsked.to)) this.rangeAsked = null;
        this.takeWantedTeacher();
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
        this.draft = this.draftOf(this.chosenRequest);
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
        Object.assign(this, { section: 'requests', statusFilter: 'new', kindFilter: 'all', note: null });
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
        return { ...this.tab('requests'), count: waiting ? String(waiting) : '', countWords: waiting ? `, ${waiting} new` : '' };
    }

    get absencesTab() {
        return { ...this.tab('absences'), label: `${Word('absence', this.words)} records` };
    }

    tab(key) {
        const on = this.section === key;
        return { selected: String(on), tabIndex: on ? '0' : '-1', className: `tab kv-focus${on ? ' kv-selected' : ''}` };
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

    get kindChips() {
        return [{ key: 'all', label: 'All' }, ...KINDS].map((k) => this.chip(k, this.kindFilter === k.key));
    }

    get statusChips() {
        return STATUSES.map((s) => this.chip(s, this.statusFilter === s.key));
    }

    /** A filter in its row (a radio group): chosen says so, with a check mark and a shade (D73), and only it is in the Tab order. */
    chip(item, on) {
        return { ...item, checked: String(on), on, tabIndex: on ? '0' : '-1', className: toggleClass('chip', on) };
    }

    filterKind(event) {
        this.kindFilter = event.currentTarget.dataset.key;
    }

    filterStatus(event) {
        this.statusFilter = event.currentTarget.dataset.key;
    }

    /** The requests held, with any accepted here shown as accepted until the records say so. */
    get requests() {
        return (this._data?.requests ?? []).map((r) => (this.acceptedHere[r.id] ? { ...r, ...this.acceptedHere[r.id] } : r));
    }

    get chosenRequest() {
        return this.requests.find((r) => r.id === this.chosenId) ?? null;
    }

    /** The requests shown: undated first (they need reading), then by first day. */
    get requestRows() {
        return this.requests
            .filter((r) => (this.statusFilter === 'new' ? isNew(r) : r.status === this.statusFilter))
            .filter((r) => this.kindFilter === 'all' || (KINDS.some((k) => k.key === r.kind) ? r.kind : 'other') === this.kindFilter)
            .sort((a, b) => (a.startDate ? 1 : 0) - (b.startDate ? 1 : 0) || String(a.startDate ?? '').localeCompare(String(b.startDate ?? '')) || String(a.id).localeCompare(String(b.id)))
            .map((r) => {
                // While Add a request is open, no request shows as chosen, so the new one isn't read as added to it (U18).
                const chosen = r.id === this.chosenId && !this.adding;
                return {
                    id: r.id,
                    who: this.whoOf(r),
                    when: `${datesText(r.startDate, r.endDate)}${r.start || r.end ? `, ${timesText(r.start, r.end)}` : ''}`,
                    tag: kindLabel(r.kind),
                    source: sourceLabel(r.source, this.words),
                    pressed: String(chosen),
                    className: `kv-row kv-focus${chosen ? ' kv-selected' : ''}`
                };
            });
    }

    get hasRequestRows() {
        return this.requestRows.length > 0;
    }

    /** What the list is showing, above it: "2 new requests", "1 sick request set aside". */
    get requestsCount() {
        const n = this.requestRows.length;
        const [before, after] = STATUS_COUNT[this.statusFilter];
        const kind = this.kindFilter === 'all' ? '' : `${kindLabel(this.kindFilter).toLowerCase()} `;
        return `${n} ${before}${kind}${n === 1 ? 'request' : 'requests'}${after}`;
    }

    get requestsEmpty() {
        const status = statusLabel(this.statusFilter).toLowerCase();
        return this.kindFilter === 'all' ? `No ${status} requests.` : `No ${status} ${kindLabel(this.kindFilter).toLowerCase()} requests.`;
    }

    get notBuilt() {
        return `Forwarding emails to Kvell and the ${word('teacher', this.words)} form are not built yet. For now, paste the email or choose its file.`;
    }

    /** The screen's name, in the center's word for absence, as its switch says it. */
    get screenLabel() {
        return `Leave requests and ${word('absence', this.words)} records`;
    }

    whoOf(request) {
        if (request.teacherId) return this.teacherName(request.teacherId);
        return request.from?.trim() ? `${request.from.trim()} (no ${word('teacher', this.words)} matched)` : `No ${word('teacher', this.words)} matched`;
    }

    draftOf(request) {
        if (!request) return null;
        return {
            teacherId: request.teacherId ?? '',
            kind: KINDS.some((k) => k.key === request.kind) ? request.kind : 'other',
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
        this.draft = this.draftOf(this.chosenRequest);
    }

    /**
     * Choosing another request with changes here not saved says so first and stays; choosing it
     * again moves without them. Choosing the one already open keeps what was typed.
     */
    chooseRequest(event) {
        const id = event.currentTarget.dataset.id;
        if (id === this.chosenId) {
            this.adding = false;
            this.reveal('[data-panel="request"]');
            return;
        }
        if (this.dirty && this.leaveAsked !== id) {
            this.leaveAsked = id;
            this.say("Some changes to this request aren't saved. Save changes first, or choose the other request again to leave without them.");
            return;
        }
        this.note = null;
        this.choose(id);
        this.reveal('[data-panel="request"]');
    }

    get showDetail() {
        return Boolean(!this.adding && this.chosenRequest && this.draft);
    }

    get showPick() {
        return !this.adding && !this.showDetail;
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
        const teacherOptions = this.activeTeachers.map((t) => ({ ...t, selected: t.id === d.teacherId }));
        // A teacher no longer active still shows as chosen rather than vanishing.
        if (d.teacherId && !teacherOptions.some((t) => t.id === d.teacherId)) {
            teacherOptions.unshift({ id: d.teacherId, name: `${this.teacherName(d.teacherId)} (inactive)`, selected: true });
        }
        return {
            who: this.whoOf(r),
            kind: kindLabel(r.kind),
            status: statusLabel(status),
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
            teacherLabel: `Who it is from (${word('teacher', words)})`,
            teacherOptions,
            noTeacherSelected: !d.teacherId,
            kindOptions: KINDS.map((k) => ({ ...k, selected: k.key === d.kind })),
            fieldsClass: `fields${guessed ? ' fields_guessed' : ''}`,
            setAsideLabel: status === 'setAside' ? 'Move back to new' : 'Set aside',
            ...this.errorView(this.requestErrors, ['teacherId', 'startDate', 'endDate', 'times']),
            // Save changes shows only once something here has changed (or while it saves), so it isn't one more choice to puzzle over (U8).
            showSave: this.dirty || this.pendingSave?.id === r.id,
            saveDisabled: Boolean(this.pendingSave) || this.pendingAccept?.id === r.id,
            saving: this.pendingAccept?.id === r.id,
            scattered: guessed && this.listsSeparateDays(r.text)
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

    /** The message lists days that aren't in a row ("Dec 9 and 11"): only the first was filled in. */
    listsSeparateDays(text) {
        if (this.scatter.text !== text) this.scatter = { text, value: readRequest(text, this._today, []).scattered };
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

    markChecked(id = this.chosenId) {
        if (!this.checked.includes(id)) this.checked = [...this.checked, id];
    }

    confirmGuess() {
        this.markChecked();
        this.send({ type: 'saveRecord', kind: 'request', record: { id: this.chosenId, checked: true } });
        this.say('Marked as checked.');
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
            kind: d.kind,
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
        return !(center.specialDays ?? []).some((s) => s.date === date && s.closed && !(s.roomIds ?? []).length);
    }

    /** Is this date inside the records held (all of them when the data doesn't say which). */
    isHeld(date) {
        const range = this._data?.range;
        return !range?.from || !range?.to || (date >= range.from && date <= range.to);
    }

    /** The reason an accepted request's absences get: the center's own when one matches the kind, else the kind. */
    reasonFor(kind) {
        const label = kindLabel(kind).toLowerCase();
        const reasons = (this._data?.center?.absenceReasons ?? []).filter((r) => typeof r === 'string' && r.trim()).map((r) => r.trim());
        return reasons.find((r) => r.toLowerCase() === label) ?? reasons.find((r) => r.toLowerCase().startsWith(label)) ?? kindLabel(kind);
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
        const reason = this.reasonFor(record.kind);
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
        this.draft = this.draftOf(this.chosenRequest);
        this.requestErrors = [];
        this.plan = null;
        this.say(status === 'new' ? 'Moved back to new.' : `Set aside${duplicate ? ' as a duplicate' : ''}. Find it under Set aside.`);
    }

    // ---------- adding a request ----------

    /**
     * With changes to the open request not saved, Add a request says so first and stays, since the
     * request added would open in their place; pressed again, it goes on without them (LEAVE-12).
     */
    startAdding() {
        if (this.dirty && this.leaveAsked !== 'add') {
            this.leaveAsked = 'add';
            this.say("Some changes to this request aren't saved. Save changes first, or choose Add a request again to leave without them.");
            return;
        }
        if (this.dirty) {
            this.dirty = false;
            this.leaveAsked = null;
            this.draft = this.draftOf(this.chosenRequest);
        }
        this.adding = true;
        this.note = null;
        this.reading++;
        this.add = { text: '', source: 'paste', fileName: '', error: '', errorField: 'text' };
    }

    /** Cancel or Escape closes Add a request; focus goes back to the button that opened it. */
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
        // A read that finishes after Cancel, another file, a new Add a request or typing is ignored.
        const mine = ++this.reading;
        const reader = new FileReader();
        reader.onload = () => {
            if (mine !== this.reading) return;
            this.add = { text: readableText(String(reader.result ?? '')), source: 'upload', fileName: file.name, error: '', errorField: 'text' };
        };
        reader.onerror = () => {
            if (mine !== this.reading) return;
            this.addError('file', "That file couldn't be read. Paste the message instead.");
        };
        reader.readAsText(file);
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
        const guess = readRequest(text, this._today, this.teachers.filter((t) => t.active !== false), this._data?.center?.closeTime);
        delete guess.scattered; // shown from the text, not saved
        const record = { source: this.add.source, status: 'new', text, ...guess };
        this.send({ type: 'saveRecord', kind: 'request', record });
        this.pendingText = text;
        this.adding = false;
        this.chosenId = null;
        this.statusFilter = 'new';
        this.kindFilter = 'all';
        this.say('Request added. It opens here when it has saved; check what was read from it.');
    }

    // ---------- absences ----------

    get teacherFilterOptions() {
        const ids = new Set((this._data?.absences ?? []).map((a) => a.teacherId));
        // The teacher chosen stays in the list even with nothing recorded in these dates.
        if (this.teacherFilter) ids.add(this.teacherFilter);
        return this.teachers
            .filter((t) => ids.has(t.id))
            .map((t) => ({ id: t.id, name: t.name?.trim() || NO_NAME, selected: t.id === this.teacherFilter }))
            .sort((a, b) => byName(a.name, b.name));
    }

    get allTeachersSelected() {
        return !this.teacherFilter;
    }

    filterTeacher(event) {
        this.teacherFilter = event.target.value;
        this.confirmRemoveId = null;
    }

    get absenceHeads() {
        return { teacher: Word('teacher', this.words), reason: Word('reason', this.words) };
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
                    confirming: this.confirmRemoveId === a.id,
                    removeLabel: `Remove ${name}'s ${word('absence', this.words)} on ${when}`,
                    changeLabel: `Change ${name}'s ${word('absence', this.words)} on ${when}`,
                    editing: String(this.editingId === a.id),
                    className: this.confirmRemoveId === a.id || this.editingId === a.id ? 'kv-selected' : ''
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

    // The pressed button is replaced by others, so focus moves to the one now in its place.
    askRemove(event) {
        this.confirmRemoveId = event.currentTarget.dataset.id;
        this.focusRow = { id: this.confirmRemoveId, action: 'remove' };
    }

    keepAbsence() {
        this.focusRow = { id: this.confirmRemoveId, action: 'ask-remove' };
        this.confirmRemoveId = null;
    }

    /** Escape on "Remove it?" keeps the absence, as Keep does, with focus back on its Remove. */
    removeKey(event) {
        if (event.key === 'Escape' && this.confirmRemoveId === event.currentTarget.dataset.id) this.keepAbsence();
    }

    removeAbsence(event) {
        const id = event.currentTarget.dataset.id;
        this.send({ type: 'removeRecord', kind: 'absence', id });
        this.confirmRemoveId = null;
        if (id === this.editingId) this.stopEditing();
        this.say(`${Word('absence', this.words)} removed.`);
    }

    /** Change opens a row in the editor beside the list, its teacher, day, times and reason ready to change (U19). */
    changeAbsence(event) {
        const a = (this._data?.absences ?? []).find((x) => x.id === event.currentTarget.dataset.id);
        const inactive = this.teachers.some((t) => t.id === a.teacherId && t.active === false);
        this.editingId = a.id;
        this.confirmRemoveId = null;
        this.formErrors = [];
        this.teacherListOpen = false;
        this.form = {
            teacherId: a.teacherId ?? '',
            search: `${this.teacherName(a.teacherId)}${inactive ? ' (inactive)' : ''}`,
            date: a.date ?? '',
            wholeDay: !a.start && !a.end,
            start: a.start ?? '',
            end: a.end ?? '',
            reason: this.reasons.includes(a.reason) ? a.reason : ''
        };
        this.reveal('[data-panel="record"]');
        this.focusNext = '[data-panel="record"] .kv-title';
    }

    /** Back to recording a new absence, the form empty on the same date. */
    stopEditing() {
        this.editingId = null;
        this.formErrors = [];
        this.teacherListOpen = false;
        this.form = { ...this.emptyForm(), date: this.form.date };
    }

    /** Cancel: a change is left as it was, focus back on its row's Change; a new one's form is emptied. */
    cancelForm() {
        const id = this.editingId;
        this.stopEditing();
        if (id) this.focusRow = { id, action: 'change' };
    }

    /** The center's absence reasons, as Record absence offers them. */
    get reasons() {
        return (this._data?.center?.absenceReasons ?? []).filter((r) => typeof r === 'string' && r.trim());
    }

    get formTimes() {
        return !this.form.wholeDay;
    }

    get recordTitle() {
        return `${this.editingId ? 'Change' : 'Record'} ${word('absence', this.words)}`;
    }

    /** The active teachers whose name holds what is typed in the teacher field (all of them when it is empty or names the one chosen). */
    get teacherMatches() {
        const f = this.form;
        const search = f.search.trim().toLowerCase();
        const chosen = Boolean(f.teacherId) && this.teacherName(f.teacherId).toLowerCase() === search;
        return this.activeTeachers.filter((t) => chosen || !search || t.name.toLowerCase().includes(search));
    }

    get formView() {
        const f = this.form;
        const words = this.words;
        const reasons = this.reasons;
        const matches = this.teacherMatches;
        const open = this.teacherListOpen && matches.length > 0;
        const active = Math.min(this.activeOption, matches.length - 1);
        return {
            teacherLabel: Word('teacher', words),
            teacherHint: 'Type part of a name, then choose from the list.',
            listClosed: !open,
            expanded: String(open),
            activeDescendant: open ? `teacher-option-${active}` : null,
            teacherOptions: matches.map((t, i) => ({
                ...t,
                domId: `teacher-option-${i}`,
                selected: String(i === active),
                className: `option${i === active ? ' kv-selected' : ''}`
            })),
            noMatches: this.teacherListOpen && matches.length === 0,
            noMatchesText: `No active ${word('teacher', words)} is called that.`,
            reasonLabel: Word('reason', words),
            reasonOptions: reasons.map((r) => ({ key: r, label: r, selected: r === f.reason })),
            noReasonSelected: !f.reason,
            noReasons: reasons.length === 0,
            noReasonsText: `No ${word('reason', words)} list is set up yet; it is kept in Setup.`,
            ...this.errorView(this.formErrors, ['teacherId', 'date', 'times'])
        };
    }

    editForm(event) {
        const field = event.target.dataset.field;
        const value = field === 'wholeDay' ? event.target.checked : event.target.value;
        this.form = { ...this.form, [field]: value };
    }

    /**
     * The teacher field is one type-ahead box (U19): typing shows the active teachers whose name
     * holds it; a name typed in full that only one active teacher has chooses them, anything else
     * waits for a choice from the list.
     */
    typeTeacher(event) {
        const search = event.target.value;
        const exact = this.activeTeachers.filter((t) => t.name.toLowerCase() === search.trim().toLowerCase());
        this.form = { ...this.form, search, teacherId: exact.length === 1 ? exact[0].id : '' };
        this.teacherListOpen = true;
        this.activeOption = 0;
    }

    openTeachers() {
        this.teacherListOpen = true;
        this.activeOption = Math.max(0, this.teacherMatches.findIndex((t) => t.id === this.form.teacherId));
    }

    closeTeachers() {
        this.teacherListOpen = false;
    }

    /** Down and Up move through the matches (opening the list), Enter chooses, Escape closes the list. */
    teacherKey(event) {
        const matches = this.teacherMatches;
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            if (!this.teacherListOpen) {
                this.openTeachers();
                return;
            }
            const step = event.key === 'ArrowDown' ? 1 : -1;
            this.activeOption = (Math.min(this.activeOption, matches.length - 1) + step + matches.length) % matches.length;
            return;
        }
        if (event.key === 'Enter' && this.teacherListOpen && matches.length) {
            event.preventDefault();
            this.pickTeacher(matches[Math.min(this.activeOption, matches.length - 1)].id);
            return;
        }
        if (event.key === 'Escape' && this.teacherListOpen) {
            event.stopPropagation();
            this.teacherListOpen = false;
        }
    }

    /** A pointer press on a match keeps focus in the box, so the list doesn't close before the click lands. */
    holdFocus(event) {
        event.preventDefault();
    }

    chooseTeacher(event) {
        this.pickTeacher(event.currentTarget.dataset.id);
    }

    pickTeacher(id) {
        this.form = { ...this.form, teacherId: id, search: this.teacherName(id) };
        this.teacherListOpen = false;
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
        this.send({ type: 'saveRecord', kind: 'absence', record });
        this.say(`${this.editingId ? 'Changed' : 'Saved'}: ${this.teacherName(f.teacherId)}, ${shortDate(f.date)}, ${timesPhrase(record.start, record.end)}.`, f.date);
        this.editingId = null;
        this.teacherListOpen = false;
        this.form = { ...this.emptyForm(), date: f.date };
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
     * On a narrow screen the details sit under the whole list, so a row chosen there would change
     * nothing in view (U6): its panel is scrolled into view. Beside the list it is already in view.
     */
    reveal(selector) {
        // After the render this change brings (renders run first), or at once when nothing renders.
        Promise.resolve().then(() => this.revealIfUnder(this.template.querySelector(selector)));
    }

    revealIfUnder(panel) {
        const list = this.template.querySelector('.split .list');
        if (!panel || !list) return;
        const listBox = list.getBoundingClientRect();
        if (listBox.height > 0 && panel.getBoundingClientRect().top >= listBox.bottom) panel.scrollIntoView({ block: 'start', behavior: 'smooth' });
    }

    get noteText() {
        return this.note?.text ?? '';
    }

    get noteDate() {
        return this.note?.date ?? null;
    }

    get openDayLabel() {
        return `Open ${shortDate(this.note?.date)} in the grid`;
    }

    openDay() {
        this.dispatchEvent(new CustomEvent('openday', { detail: { date: this.note.date } }));
    }

    send(change) {
        this.dispatchEvent(new CustomEvent('save', { detail: { change } }));
    }
}
