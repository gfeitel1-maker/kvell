import { LightningElement, api } from 'lwc';
import { addDays, planDay, dayStatus, openWeekdays } from 'c/coverageRules';
import { NO_NAME, daySummary } from 'c/kvellGrid';
import { word, Word, aWord, count } from 'c/kvellWords';
import { readRequest, readableText, requestReason } from 'c/kvellDates';
import { isNew } from 'c/kvellRoundUp';
import { relatedRequest } from 'c/kvellRelated';
import { fileBytes, decodeText } from 'c/kvellSheets';
import { isDate } from 'c/kvellDateTime';
import { acceptPlan, alreadyAbsent, checkDraft, draftOf, draftRecord, isHeld, shortDate, timesText, timesPhrase, datesText, timeErrors } from 'c/kvellAcceptPlan';
import { start, resume, keptOf, madeFrom, typed as typedIn, finish, answer as answerSave, answerAway, merge, isWaiting, heldReason, cancel as cancelEditor, follow, handOff, takeOrphans, NOT_SAVED_YET, SAVING } from 'c/kvellAutosave';
import { hasChanges, keep, kept, letGo } from 'c/kvellDraft';
import { NO_SAVES, send as sendTracked, settle, waiting, waitingFor, forget, idsOf, madeBy } from 'c/kvellSaveTracker';
import { clearField, firstInError, summaryWords } from 'c/kvellFieldErrors';
import { NOT_ASKING, ask, isAsked } from 'c/kvellAskFirst';

const byName = new Intl.Collator('en', { numeric: true }).compare;
const STATUSES = [
    { key: 'new', label: 'New' },
    { key: 'setAside', label: 'Set aside' },
    { key: 'accepted', label: 'Accepted' },
    { key: 'replaced', label: 'Replaced' }
];
/** Where a request came from, in words; the teacher form in the center's word for teacher (D48). */
const sourceLabel = (source, words) => ({ email: 'Forwarded by email', paste: 'Pasted', upload: 'From a file', form: `${Word('teacher', words)} form` })[source] ?? 'Pasted';
const MAX_TEXT = 32000;
const MAX_FILE_BYTES = 1024 * 1024;
// Whatever holds the records loads them from a week before a date to 31 days after it
// (kvellSalesforceApp's BEFORE and AFTER): Earlier and Later ask for the dates just outside those held.
const HOLD_BEFORE = 7;
const HOLD_AFTER = 31;
const UNCHECKED = 'Read from the message, not checked yet';
const SCATTERED = 'More than one day is mentioned, not all in a row. Only the first is filled in; check the days.';
// The fields judged together: whole day and both times share the times' error.
const ERROR_GROUPS = [['wholeDay', 'start', 'end', 'times']];
// The order the fields come in each form, so Enter moves focus to the first one in error.
const REQUEST_ORDER = ['teacherId', 'startDate', 'endDate', 'times'];
const RECORD_ORDER = ['teacherId', 'date', 'times'];

/** A form's refusals ({ field, text }, field null for none) as one error per field, its texts joined; 'note' is about no field. */
function errorsOf(list) {
    const errors = {};
    for (const { field, text } of list) {
        const key = field ?? 'note';
        errors[key] = errors[key] ? `${errors[key]} ${text}` : text;
    }
    return errors;
}

/** How a filter's status reads in the count line above the list ("2 new requests", "1 request set aside"; All: "5 requests"). */
const STATUS_COUNT = { all: ['', ''], new: ['new ', ''], setAside: ['', ' set aside'], accepted: ['accepted ', ''], replaced: ['replaced ', ''] };
const statusLabel = (key) => STATUSES.find((s) => s.key === key)?.label ?? 'New';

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
 * Changes save themselves as the admin works (D108, SHOW-134): a request's teacher, days, times and
 * reason, and an absence once recorded, each sent when a field is finished (left, ticked or picked),
 * one save at a time, through kvellAutosave. Recording an absence is an action with consequences
 * (coverage, teachers' messages), so a new one is made only when "Record absence" is pressed, as
 * adding a request is only when "Read the message" is (LEAVE-16).
 * What can't be saved yet stays, marked "Not saved yet", and is kept while the admin is away
 * (kvellDraft's keep), so nothing typed is lost; nothing asks before moving on. Every change goes
 * with a token (kvellSaveTracker) and is said only once its own answer comes back.
 *
 * Inputs: `data` (the rules input, docs/data.md), `today`, `saved` { token, ok, error }, the
 * answer to a change sent with a token, `requestId` (a request to open on Requests) and `teacherId`
 * (a teacher to choose in Record absence).
 * Events: `save` { change } with { type: 'saveRecord', kind: 'absence' | 'request', record, token },
 * { type: 'saveRecords', changes, token } (Accept: its absences, then the request, saved in that
 * order) or { type: 'removeRecord', kind: 'absence', id, token }, each answered through `saved`; `openday`
 * { date }; `needdata` { date, to? } when a day to check lies outside the records held
 * (data.range), or Earlier or Later asks for other dates (`to`: the last day that must be held
 * with `date`).
 */
export default class KvellLeave extends LightningElement {
    _data;
    _today;
    section = 'requests';
    reasonFilter = 'all';
    statusFilter = 'new';
    chosenId = null;
    adding = false;
    req = null; // the chosen request's editor (kvellAutosave): its teacher, days, times and reason
    checked = [];
    note = null;
    add = { text: '', source: 'paste', fileName: '', error: '', errorField: 'text' };
    pendingText = null;
    knownIds = [];
    teacherFilter = '';
    rec = start(this.emptyForm()); // Record absence's editor (kvellAutosave)
    recordSearch = null; // what is typed in Record absence's teacher field, or null to show the teacher chosen
    asking = NOT_ASKING; // "Remove this absence?" (kvellAskFirst)
    actions = NO_SAVES; // the decisions sent and waiting for their answers: Accept, Set aside, Link, Add request, Remove
    away = NO_SAVES; // saves of an editor put away (closed, another chosen) while they waited: still answered here (SHOW-134)
    focusNote = false;
    focusRow = null; // { id, action }: the row button to focus after its editor closes
    focusNext = null; // a selector for what to focus after the next render (the first field refused)
    plan = null; // what a change's Accept (or Cancel the earlier request) will do, shown before it is done (LEAVE-27)
    acceptedHere = {}; // requests accepted here (answered yes), by id, as saved, until the next records arrive
    reading = 0; // counts file reads and openings of Add request, so only the latest read fills the box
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
        if (!this.activeTeachers.some((t) => t.id === id)) {
            if (this.editingId) this.stopEditing();
            this.recording = true;
            return;
        }
        this.leaveRecord();
        this.recording = true;
        // Chosen for the admin, not by them: nothing saves until they finish a field (or press Save).
        this.openRecord(null, { ...this.emptyForm(), date: this.form.date, teacherId: id }, { fresh: true });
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
        this.leaveRecord();
        Object.assign(this, { section: 'absences', note: null, recording: true, asking: NOT_ASKING, comboOpen: null });
        // The center's own entry, matched whatever its capitals or spaces (as Today matched it, SHOW-90).
        const wanted = String(asked.reason ?? '').trim().toLowerCase();
        const reason = this.reasons.find((r) => r.trim().toLowerCase() === wanted) ?? '';
        // A teacher found on Today (U8, SHOW-69): chosen when active, focus going on to the date.
        const found = asked.teacherId && this.activeTeachers.some((t) => t.id === asked.teacherId);
        this.openRecord(null, { ...this.emptyForm(), date: asked.date || this.form.date, reason, teacherId: found ? asked.teacherId : '' }, { fresh: true });
        this.focusNext = found ? null : '[data-panel="record"] [data-field="teacherId"]';
        this.focusDate = Boolean(found);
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
        // The absence being changed was removed (here or by someone else): the editor goes back to recording one.
        const editing = this.editingId && (value?.absences ?? []).find((a) => a.id === this.editingId);
        if (this.editingId && !editing && !isWaiting(this.rec)) this.stopEditing(false);
        // Untouched fields follow the records (Undo, or someone else's change); typed ones stay (SHOW-134).
        else if (editing) this.rec = follow(this.rec, this.absenceValues(editing), this.absenceName(this.absenceValues(editing)));
        // A reason taken out of the center's list (in Setup) can't be saved from Record absence.
        if (this.form.reason && !this.reasons.includes(this.form.reason)) this.rec = typedIn(this.rec, 'reason', '');
        this.followRequest();
        // Record absence waiting on its day's records (LEAVE-22) saves once they are here.
        if (this.rec.errors.note && this.recording && this.isHeld(this.form.date)) this.finishRecord({ submit: !this.editingId });
        if (this.rangeAsked && (value?.range?.from !== this.rangeAsked.from || value?.range?.to !== this.rangeAsked.to)) this.rangeAsked = null;
        this.takeWantedTeacher();
        this.takeWantedRecord();
        this.adoptMade();
    }

    /**
     * A new absence refused, or whose outcome couldn't be told, found in the records after all
     * (SHOW-134): adopted, never offered to record again. Open, Record absence becomes its Change
     * editor, anything changed since going to it; put away, the form starts afresh. Said either way.
     */
    adoptMade() {
        if (this.editingId || !this.rec?.making || isWaiting(this.rec)) return;
        const d = this.rec.ed.draft;
        const made = madeFrom({ making: this.rec.making }, this._data?.absences, (a) => a.teacherId === d.teacherId && a.date === d.date);
        if (!made) return;
        letGo(this.recordKey(null));
        const values = this.absenceValues(made);
        this.tell(`${this.absenceName(values)} is recorded after all; nothing more is recorded for it.`, made.date);
        if (!this.recording) {
            this.rec = start({ ...this.emptyForm(), date: d.date || this._today || '' });
            return;
        }
        this.editingId = made.id;
        this.rec = resume({ draft: { ...d }, baseline: values });
        if (hasChanges(this.rec.ed)) this.finishRecord({ leaving: true });
    }

    /**
     * The answer to a change sent with a token: { token, ok, error }. Each is settled only by the
     * answer to its own token, never by records that arrive for another change: an Accept, Set aside,
     * Link, Add request or Remove (`actions`), or an autosave of the request or of Record absence.
     * What the admin typed stays until a yes: a refusal keeps it to try again.
     */
    @api
    get saved() {
        return this._saved;
    }
    set saved(value) {
        this._saved = value;
        if (!value) return;
        const done = settle(this.actions, value);
        if (done.settled) {
            this.actions = done.saves;
            this.settleAction(done.settled);
            return;
        }
        if (this.req) {
            const r = this.chosenRequest;
            const out = answerSave(this.req, value, r ? this.draftOf(r) : undefined);
            if (out.settled) {
                this.req = out.st;
                this.settleRequest(out.settled);
                return;
            }
        }
        const editing = this.editingId && (this._data?.absences ?? []).find((a) => a.id === this.editingId);
        const out = answerSave(this.rec, value, editing ? this.absenceValues(editing) : undefined);
        if (out.settled) {
            this.rec = out.st;
            this.settleRecord(out.settled);
            return;
        }
        this.settleAway(value);
    }

    /**
     * The answer to a save of an editor put away while it waited (SHOW-134): still said, "Saved." (an
     * absence with what it does to its day, LEAVE-60), or that it wasn't saved, the draft as typed
     * kept so opening it again brings it back.
     */
    settleAway(value) {
        const back = answerAway(this.away, value);
        if (!back.settled) return;
        this.away = back.saves;
        const s = back.settled;
        // A change finished after it, kept when its editor went: sent now that this one is saved.
        if (back.change) this.send(back.change);
        const absence = s.prefix === 'absence';
        // A new absence made after its form went: a change made to it meanwhile goes to the absence
        // made (never a second one), or stays kept when it can't be saved (SHOW-134).
        if (absence && s.ok && !s.id && this.sendLaterToMade(s)) return;
        if (back.kept && absence && !s.id && !this.editingId && !hasChanges(this.rec.ed)) {
            // A new absence refused after its form was put away: the empty form shows it again, as typed.
            this.rec = resume(back.kept);
        } else if (back.kept) keep(absence ? this.recordKey(s.id) : this.requestKey(s.id), back.kept);
        if (!s.ok) {
            this.tell(back.status);
            return;
        }
        if (back.change) {
            if (!absence) this.markChecked(s.id);
            this.tell(back.status);
        } else if (absence) this.tell(`${s.id ? 'Changed' : 'Saved'}: ${s.what}. ${this.dayEffect(s.date)}`, s.date);
        else {
            this.markChecked(s.id);
            this.tell(back.status);
        }
    }

    /**
     * The change kept after a new absence's press (its form put away before the answer), now that
     * the absence is made: sent to it as a change, or kept under it to open again. True when there
     * was one.
     */
    sendLaterToMade(settled) {
        const from = this.recordKey(null);
        const later = kept(from);
        const made = madeBy(this._data?.absences, settled.known, (a) => a.teacherId === settled.draft.teacherId && a.date === settled.draft.date);
        if (!later || !made) return false;
        letGo(from);
        const ed = { draft: later.draft, baseline: this.absenceValues(made) };
        const f = later.draft;
        const what = `${this.teacherName(f.teacherId)}, ${shortDate(f.date)}, ${timesPhrase(f.wholeDay ? null : f.start, f.wholeDay ? null : f.end)}`;
        const out = finish(resume(ed), {
            check: (draft) => this.recordCheck(draft, made.id),
            change: (record) => ({ type: 'saveRecord', kind: 'absence', record }),
            about: { id: made.id, isNew: false, known: idsOf(this._data?.absences), what, date: f.date, prefix: 'absence', key: this.recordKey(made.id) },
            prefix: 'absence',
            name: this.absenceName(f),
            byHand: true
        });
        this.tell(`Saved: ${settled.what}. ${this.dayEffect(settled.date)}`, settled.date);
        if (!out.change) {
            keep(this.recordKey(made.id), ed);
            return true;
        }
        this.away = merge(this.away, out.st.saves);
        this.send(out.change);
        return true;
    }

    /** An editor put away while its save waits hands that save to the screen, which still answers it. */
    putAway(st) {
        if (isWaiting(st)) this.away = merge(this.away, st.saves);
    }

    /** A decision answered: said in words, a refusal with Salesforce's own words for what went wrong. */
    settleAction(a) {
        const why = a.why;
        if (a.kind === 'accept') {
            if (!a.ok) {
                this.say(`Not accepted: ${a.why === 'it could not be saved' ? 'not everything could be saved' : why}. Any days that did save are in the ${word('absence', this.words)} records; Accept again records the rest.`);
                if (a.id === this.chosenId) this.finishRequest(); // a change finished while the Accept saved goes now
                return;
            }
            // Shown as accepted even if the records can't be reloaded, so Accept isn't offered twice.
            this.acceptedHere = { ...this.acceptedHere, [a.id]: a.record };
            this.markChecked(a.id);
            // The form shows the request as saved, unless the admin typed more since it was sent.
            if (a.id === this.chosenId && this.req?.ed.draft === a.draft) this.req = start(this.draftOf(this.chosenRequest));
            this.say(a.done, a.date);
            this.finishRequest(); // a change finished while the Accept saved goes now
            return;
        }
        if (a.kind === 'add') {
            if (a.ok) return; // it opens here once it arrives (see `data`)
            this.pendingText = null;
            this.adding = true;
            this.add = { text: a.text, source: a.source, fileName: a.fileName, error: '', errorField: 'text' };
            this.say(`The request wasn't added: ${why}. What you pasted is still here.`);
            return;
        }
        if (!a.ok) {
            this.say(`${a.refusal}: ${why}.`);
            return;
        }
        this.say(a.saying);
    }

    @api
    get today() {
        return this._today;
    }
    set today(value) {
        this._today = value;
        if (!this.form.date && !hasChanges(this.rec.ed)) this.rec = start({ ...this.form, date: value ?? '' });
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
            const guess = readRequest(r.text, day, this.teachers.filter((t) => t.active !== false), this._data?.center?.closeTime, openWeekdays(this._data?.center), this.reasonNames);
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

    /** The chosen request's form as the admin has it (the draft of its editor). */
    get draft() {
        return this.req?.ed.draft ?? null;
    }

    draftOf(request) {
        return draftOf(request, this.reasonNames);
    }

    requestKey(id) {
        return `leave:request:${id}`;
    }

    /** "Ana Example's request" (or "The request" with no teacher matched), for the status line. */
    requestName(r) {
        return r?.teacherId ? `${this.teacherName(r.teacherId)}'s request` : 'The request';
    }

    /**
     * Open a request: its form as saved, or as the admin left it when it couldn't be saved yet
     * (kept while they were away, SHOW-134), which is then tried again.
     */
    choose(id) {
        this.leaveRequest();
        this.chosenId = id;
        this.plan = null;
        this.adding = false;
        this.draftSearch = null;
        const left = kept(this.requestKey(id));
        letGo(this.requestKey(id));
        this.req = left ? resume(left) : start(this.draftOf(this.chosenRequest));
        if (left) this.finishRequest({ leaving: true });
    }

    /** Moving away from the open request: what is finished is saved, and what can't be saved yet is kept. */
    leaveRequest() {
        if (!this.req || !this.chosenId) return;
        this.finishRequest({ leaving: true });
        keep(this.requestKey(this.chosenId), keptOf(this.req));
        this.putAway(this.req);
    }

    /** The records arrived: the open request's untouched fields follow them; typed ones stay. */
    followRequest() {
        if (!this.chosenId) return;
        const r = this.chosenRequest;
        if (!r) return;
        if (!this.req?.ed.draft) {
            this.req = start(this.draftOf(r));
            return;
        }
        this.req = follow(this.req, this.draftOf(r), this.requestName(r));
    }

    /**
     * A finished change to the request (a field left, a date or time picked, a teacher chosen) is
     * saved as Save changes did, marking what was read as checked (D85), unless it can't be saved
     * yet; not while its Accept saves, which sends the form as it is.
     */
    finishRequest({ submit = false, leaving = false } = {}) {
        if (!this.req?.ed.draft || this.acceptWaiting(this.chosenId)) return;
        const id = this.chosenId;
        const out = finish(this.req, {
            check: (draft) => this.requestCheck(draft, id),
            change: (record) => ({ type: 'saveRecord', kind: 'request', record }),
            about: { id, prefix: 'request', key: this.requestKey(id) },
            prefix: 'request',
            name: this.requestName(this.chosenRequest),
            // A change held (refused, or changed elsewhere too) goes again only by a new edit or Try again (SHOW-134).
            leaving,
            byHand: submit
        });
        this.req = out.st;
        if (out.change) this.send(out.change);
        if (submit) this.focusFirst('request', REQUEST_ORDER, this.req.errors);
    }

    /** The request as its form has it, or the problems; its status is left as it is (only Accept and Set aside change it). */
    requestCheck(draft, id) {
        const list = checkDraft(draft, { forAccept: false, words: this.words });
        // A name typed that matches no one isn't taken as clearing the teacher.
        if (!draft.teacherId && this.draftSearch?.trim()) list.unshift({ field: 'teacherId', text: `Choose the ${word('teacher', this.words)} it is from.` });
        if (list.length) return { errors: errorsOf(list), record: null };
        const record = draftRecord(id, draft, null);
        delete record.status;
        return { errors: {}, record };
    }

    /** The request's autosave answered: saved, it counts as checked (D85); again when the admin finished more meanwhile. */
    settleRequest(settled) {
        if (!settled.ok) return;
        this.markChecked(settled.id);
        if (settled.id === this.chosenId && settled.again) this.finishRequest();
    }

    /** Cancel: the request's form as saved again; nothing is sent. */
    cancelRequest() {
        this.req = { ...cancelEditor(this.req), status: '' };
        this.draftSearch = null;
        letGo(this.requestKey(this.chosenId));
        this.focusNext = '[data-panel="request"] h2';
    }

    tryRequestAgain() {
        this.finishRequest({ submit: true });
    }

    /** Choosing another request saves what is finished and keeps what can't be saved yet; nothing asks (D108). */
    chooseRequest(event) {
        const id = event.currentTarget.dataset.id;
        if (id === this.chosenId) {
            this.adding = false;
            this.focusIfDrawer('[data-panel="request"]');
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
     * it: New request closes (U20); a request is put away, its row focused, what is finished saved
     * and what can't be saved yet kept for when it is chosen again (D108); Record absence closes the
     * same way, focus back on the row's name or on Record absence.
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
        const id = this.chosenId;
        this.leaveRequest();
        this.chosenId = null;
        this.req = null;
        this.plan = null;
        this.focusNext = `.kv-row[data-id="${id}"]`;
    }

    /** Escape anywhere in a panel puts it away (the teacher field's own Escape closes only its list). */
    panelKey(event) {
        if (event.key !== 'Escape') return;
        // Escape on "Remove this absence?" keeps it, as Keep does (LEAVE-17, SHOW-135); otherwise the panel goes.
        if (this.askingRemove) this.keepAbsence();
        else this.closePanel();
    }

    get detail() {
        const r = this.chosenRequest;
        const d = this.draft;
        const status = STATUSES.some((s) => s.key === r.status) ? r.status : 'new';
        // The admin's check is saved on the request (Checked__c), so the mark doesn't come back after a reload.
        // While the admin is changing it (or it saves) the mark is hidden; it goes for good once a change saves.
        const changing = hasChanges(this.req.ed) || isWaiting(this.req);
        const guessed = !changing && r.source !== 'form' && status !== 'accepted' && r.checked !== true && !this.checked.includes(r.id);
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
            ...this.errorView(this.req.errors, ['teacherId', 'startDate', 'endDate', 'times']),
            // Changes save themselves (SHOW-134): the status line says so; "Not saved yet" only for what is held.
            status: this.req.status,
            ...this.heldView(this.req),
            saving: this.acceptWaiting(r.id),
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
            const record = { id: this.chosenId, replacesId: relatedRequest(this.chosenRequest, this.requests, this.draft.teacherId).request.id };
            this.sendAction({ type: 'saveRecord', kind: 'request', record }, {
                saying: 'Linked as a change to the earlier request. Accept shows what will change before anything is saved.',
                refusal: 'Not linked'
            });
            return;
        }
        const record = action === 'unlink' ? { id: this.chosenId, replacesId: null, separate: true } : { id: this.chosenId, separate: true };
        this.sendAction({ type: 'saveRecord', kind: 'request', record }, {
            saying: action === 'unlink' ? "Kept as a separate request. Accept records only this request's days." : 'Kept as a request of its own.',
            refusal: 'Not saved'
        });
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

    /** A field of the request picked or changed (each of them is finished as it changes): saved when it can be (SHOW-134). */
    editDraft(event) {
        this.pickDraft(event);
        this.finishRequest();
    }

    /** A choice in a list (the reason): kept in the draft; saved once focus leaves the list, so arrow keys never save each step. */
    pickDraft(event) {
        const field = event.target.dataset.field;
        const value = field === 'wholeDay' ? event.target.checked : event.target.value;
        this.req = typedIn(this.req, field, value, ERROR_GROUPS);
        this.plan = null; // what a change would do depends on what is here
    }

    draftListLeft() {
        this.finishRequest();
    }

    markChecked(id) {
        if (!this.checked.includes(id)) this.checked = [...this.checked, id];
    }

    /** An Accept of that request (of any, with no id) is still waiting for its answer. */
    acceptWaiting(id) {
        return waiting(this.actions, (a) => a.kind === 'accept' && (id === undefined || a.id === id));
    }

    /** Is this date inside the records held (all of them when the data doesn't say which). */
    isHeld(date) {
        return isHeld(this._data?.range, date);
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
        if (this.acceptWaiting()) {
            this.say('Still saving the last Accept. Press Accept again once it says it is done.');
            return;
        }
        const plan = this.acceptPlan(cancel);
        this.refuse(plan.errors);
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
        this.refuse(plan.errors);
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
     * What Accept (or Cancel the earlier request) will do, or the problems in words (kvellAcceptPlan);
     * when it needs days not held, they are asked for (LEAVE-22).
     */
    acceptPlan(cancel) {
        const plan = acceptPlan(this._data, this.chosenRequest, this.draft, { cancel, requests: this.requests });
        if (plan.need) this.dispatchEvent(new CustomEvent('needdata', { detail: plan.need }));
        return plan;
    }

    /** Send what an Accept will do as one change with its own token; said once it is answered (see `saved`). */
    sendPlan(plan) {
        this.say(plan.saying);
        // In the preview the answer comes at once.
        this.sendAction({ type: 'saveRecords', changes: plan.changes }, { kind: 'accept', id: plan.id, draft: this.draft, record: plan.record, done: plan.done, date: plan.date }, 'accept');
    }

    /**
     * A decision sent with its own token (SHOW-135): `about.saying` is said once its answer is yes,
     * `about.refusal` starts what is said when it is refused, with Salesforce's own words.
     */
    sendAction(change, about, prefix = 'leave') {
        const out = sendTracked(this.actions, change, about, prefix);
        this.actions = out.saves;
        this.send(out.change);
    }

    /**
     * Set aside (or Move back to new) changes only the status, sent with its own token and said once
     * answered. What was typed on the request stays as it is (saved as it was finished, or held).
     * Not while this request's Accept saves. A duplicate is set aside the same way (Set aside as a
     * duplicate): nothing is deleted (ACCESS-9).
     */
    setAside(event, duplicate = false) {
        if (this.acceptWaiting(this.chosenId)) return;
        const status = this.chosenRequest.status === 'setAside' ? 'new' : 'setAside';
        this.plan = null;
        this.sendAction({ type: 'saveRecord', kind: 'request', record: { id: this.chosenId, status } }, {
            saying: status === 'new' ? 'Moved back to new.' : `Set aside${duplicate ? ' as a duplicate' : ''}. Find it under Set aside.`,
            refusal: status === 'new' ? 'Not moved back to new' : 'Not set aside'
        });
    }

    // ---------- adding a request ----------

    /** Add request: what is finished on the open request is saved, and what can't be saved yet kept (D108). */
    startAdding() {
        this.leaveRequest();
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
        // Summed up as every editor's errors are (kvellFieldErrors): "One thing to fix before saving."
        return { hasError: Boolean(error), summary: summaryWords(error ? { [this.add.errorField]: error } : {}), textError: text, textInvalid: String(Boolean(text)), fileError: file, fileInvalid: String(Boolean(file)) };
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
                const text = decodeText(bytes); // UTF-8, UTF-16 or Windows-1252, without a byte-order mark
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
        const guess = readRequest(text, this._today, this.teachers.filter((t) => t.active !== false), this._data?.center?.closeTime, openWeekdays(this._data?.center), this.reasonNames);
        delete guess.scattered; // shown from the text, not saved
        const record = { source: this.add.source, status: 'new', text, ...guess };
        this.sendAction({ type: 'saveRecord', kind: 'request', record }, { kind: 'add', text: this.add.text, source: this.add.source, fileName: this.add.fileName });
        this.leaveRequest();
        this.req = null;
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
        this.asking = NOT_ASKING;
        this.dispatchEvent(new CustomEvent('needdata', { detail: { date: addDays(from, -(HOLD_AFTER + 1)) } }));
    }

    /** Ask for the dates just after those held: a load around that date starts the day after them. */
    showLater() {
        const { from, to } = this._data.range;
        this.rangeAsked = { from, to, earlier: false };
        this.asking = NOT_ASKING;
        this.dispatchEvent(new CustomEvent('needdata', { detail: { date: addDays(to, HOLD_BEFORE + 1) } }));
    }

    /** U9: the absence open in the editor can be removed there, a quiet button that asks first (LEAVE-17). */
    get showRemove() {
        return Boolean(this.editingId) && !this.askingRemove;
    }

    get askingRemove() {
        return Boolean(this.editingId) && isAsked(this.asking, this.editingId);
    }

    get removeLabel() {
        const a = (this._data?.absences ?? []).find((x) => x.id === this.editingId);
        return a ? `Remove ${this.teacherName(a.teacherId)}'s ${word('absence', this.words)} on ${shortDate(a.date)}` : '';
    }

    get removeQuestion() {
        return `Remove this ${word('absence', this.words)}?`;
    }

    // Removing still asks first (SHOW-135). The pressed button is replaced by others, so focus moves to the one now in its place.
    askRemove() {
        this.asking = ask(this.editingId, this.removeQuestion);
        this.focusNext = '[data-panel="record"] [data-action="remove"]';
    }

    keepAbsence() {
        this.asking = NOT_ASKING;
        this.focusNext = '[data-panel="record"] [data-action="ask-remove"]';
    }

    /**
     * Removed: sent with its own token, said once answered (or why not). The editor closes, focus
     * going to Record absence, since the row goes; anything not saved in it goes with the absence.
     */
    removeAbsence() {
        const id = this.editingId;
        const absence = Word('absence', this.words);
        this.sendAction({ type: 'removeRecord', kind: 'absence', id }, { saying: `${absence} removed.`, refusal: `${absence} not removed` });
        this.asking = NOT_ASKING;
        letGo(this.recordKey(id));
        this.putAway(this.rec);
        this.rec = start(this.rec.ed.baseline); // nothing typed on it is saved or kept now
        this.stopEditing();
        this.recording = false;
        this.focusNext = '[data-action="record"]';
    }

    get recordLabel() {
        return `Record ${word('absence', this.words)}`;
    }

    /** Record absence opens the editor empty, or as the admin left it (while one is being changed, starts a new one instead). Nothing is made until it is pressed in the form. */
    startRecording() {
        if (this.editingId) this.stopEditing();
        // A new absence pressed before the screen last went, its answer heard meanwhile: it comes back
        // as the absence made, with what was changed after the press sent to it, never as a second
        // absence (SHOW-134).
        if (this.resumeMade()) {
            this.recording = true;
            this.asking = NOT_ASKING;
            this.focusNext = '[data-panel="record"] h2';
            return;
        }
        // A new absence still being made comes back to its form, with what was changed after its press.
        const key = this.recordKey(null);
        if (waiting(forget(this.away, (about) => about.key !== key))) this.openRecord(null, { ...this.emptyForm(), date: this.form.date });
        this.recording = true;
        this.asking = NOT_ASKING;
        this.focusNext = '[data-panel="record"] h2';
    }

    /**
     * A kept new absence whose press was made and whose save no longer waits here: the absence made
     * (found again in the records) opens with the change kept after the press sent to it; not in the
     * records, it comes back held, to check before pressing again. True when it was one.
     */
    resumeMade() {
        const key = this.recordKey(null);
        const left = kept(key);
        if (!left?.making || waiting(forget(this.away, (about) => about.key !== key))) return false;
        letGo(key);
        const made = madeFrom(left, this._data?.absences, (a) => a.teacherId === left.draft.teacherId && a.date === left.draft.date);
        if (!made) {
            this.rec = resume({ draft: left.draft, baseline: left.baseline, refused: true });
            this.tell(`The new ${word('absence', this.words)} isn't in the list. Check the ${word('absences', this.words)} before you press ${this.recordLabel} again.`);
            return true;
        }
        this.putAway(this.rec);
        this.editingId = made.id;
        this.recordSearch = null;
        this.rec = resume({ draft: left.draft, baseline: this.absenceValues(made) });
        this.recording = true;
        this.finishRecord({ leaving: true });
        return true;
    }

    /** Choosing a row opens it in the editor beside the list, its teacher, day, times and reason ready to change (U19, U9). */
    changeAbsence(event) {
        const a = (this._data?.absences ?? []).find((x) => x.id === event.currentTarget.dataset.id);
        this.leaveRecord();
        this.recording = true;
        this.asking = NOT_ASKING;
        this.comboOpen = null;
        this.openRecord(a.id, this.absenceValues(a));
        this.focusNext = '[data-panel="record"] h2';
    }

    /** An absence as Record absence's form has it. */
    absenceValues(a) {
        return {
            teacherId: a.teacherId ?? '',
            date: a.date ?? '',
            wholeDay: !a.start && !a.end,
            start: a.start ?? '',
            end: a.end ?? '',
            reason: this.reasons.includes(a.reason) ? a.reason : ''
        };
    }

    recordKey(id) {
        return `leave:absence:${id ?? 'new'}`;
    }

    /**
     * Open Record absence on an absence (or a new one, id null) with `values`, or as the admin left it
     * when it couldn't be saved yet (kept while they were away, SHOW-134), which is then tried again.
     */
    openRecord(id, values, { fresh = false, takeBack = true } = {}) {
        this.editingId = id;
        this.recordSearch = null;
        this.putAway(this.rec);
        const key = this.recordKey(id);
        // Its save still waiting (the form put away before the answer): opened by the admin, the form
        // takes that save back, so it is answered here and nothing is made twice; otherwise what was
        // changed after it stays kept for that answer (SHOW-134).
        const mine = forget(this.away, (about) => about.key !== key);
        if (waiting(mine)) {
            if (!takeBack) {
                this.rec = start(values);
                return;
            }
            const left = kept(key);
            letGo(key);
            this.away = forget(this.away, { key });
            const last = waitingFor(mine).at(-1);
            this.rec = { ...start(values), ed: { draft: left?.draft ?? last.draft, baseline: last.draft }, saves: mine, again: true, status: SAVING };
            return;
        }
        const left = fresh ? null : kept(key);
        letGo(key);
        this.rec = left ? resume(left) : start(values);
        if (left) this.finishRecord({ leaving: true });
    }

    /**
     * Leaving the absence in the editor: a change to a recorded one that is finished is saved, and
     * what can't be saved yet is kept for later; a new one not recorded yet is kept as it is, never sent.
     */
    leaveRecord() {
        if (this.recording) this.finishRecord({ leaving: true });
        // A new absence already sent is in flight: only what was changed after the press is kept,
        // never a pressable form that could make it twice. Once it is made that change goes to it,
        // and a refusal brings everything typed back (settleAway, SHOW-134).
        if (!this.editingId && isWaiting(this.rec) && !hasChanges(this.rec.ed)) {
            letGo(this.recordKey(null));
            return;
        }
        keep(this.recordKey(this.editingId), keptOf(this.rec));
    }

    /** Back to recording a new absence, the form empty on the same date; what was left there is kept (D108). */
    stopEditing(leaving = true) {
        if (leaving) this.leaveRecord();
        this.comboOpen = null;
        // Not opened by the admin: a new absence still being made stays with its answer.
        this.openRecord(null, { ...this.emptyForm(), date: this.form.date }, { takeBack: false });
    }

    /** Record absence's form as the admin has it (the draft of its editor). */
    get form() {
        return this.rec.ed.draft;
    }

    /** What Record absence's teacher box shows: what is typed, or the teacher chosen (an inactive one said so). */
    get recordSearchShown() {
        if (this.recordSearch !== null) return this.recordSearch;
        const id = this.form.teacherId;
        // An absence held with no teacher shows as such, rather than as an empty box.
        if (!id) return this.editingId ? this.teacherName(id) : '';
        const inactive = this.teachers.some((t) => t.id === id && t.active === false);
        return `${this.teacherName(id)}${inactive ? ' (inactive)' : ''}`;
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
            return { search: this.recordSearchShown, chosen: f.teacherId, text: this.recordSearchShown, options: this.activeTeachers };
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
            ...this.errorView(this.rec.errors, ['teacherId', 'date', 'times']),
            status: this.rec.status,
            ...this.heldView(this.rec),
            // A new absence not made yet keeps Save, for a form filled in for the admin (from Today or a teacher's week).
            showSave: !this.editingId
        };
    }

    get filterView() {
        return { ...this.comboView('filter'), noMatchesText: `No ${word('teacher', this.words)} with ${aWord('absence', this.words)} here is called that.` };
    }

    /** A field of Record absence picked or changed: saved when it can be (SHOW-134). */
    editForm(event) {
        this.pickForm(event);
        this.finishRecord();
    }

    /** A choice in a list (the reason): kept; saved once focus leaves the list. */
    pickForm(event) {
        const field = event.target.dataset.field;
        const value = field === 'wholeDay' ? event.target.checked : event.target.value;
        this.rec = typedIn(this.rec, field, value, ERROR_GROUPS);
    }

    formListLeft() {
        this.finishRecord();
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
        if (name === 'record') {
            this.recordSearch = search;
            if (id !== this.form.teacherId) this.rec = typedIn(this.rec, 'teacherId', id);
        }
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

    /** Leaving a field closes its list (the filter goes back to showing who it filters by) and finishes it: a teacher field saves (SHOW-134). */
    closeTeachers(event) {
        this.comboOpen = null;
        const name = event.currentTarget.dataset.combo;
        if (name === 'filter') this.filterSearch = null;
        if (name === 'record') this.finishRecord();
        if (name === 'request') this.finishRequest();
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
        if (name === 'record') {
            this.recordSearch = null;
            this.rec = typedIn(this.rec, 'teacherId', id);
            this.comboOpen = null;
            this.finishRecord();
            return;
        }
        if (name === 'request') {
            this.draftSearch = null;
            this.setDraftTeacher(id);
            this.comboOpen = null;
            this.finishRequest();
            return;
        }
        if (name === 'filter') {
            this.filterSearch = null;
            this.setFilter(id);
        }
        this.comboOpen = null;
    }

    /** The request's teacher changed: a change saved once finished, as any other (LEAVE-12). */
    setDraftTeacher(id) {
        this.req = { ...this.req, errors: clearField(this.req.errors, 'teacherId') };
        if (id === this.draft.teacherId) return;
        this.req = typedIn(this.req, 'teacherId', id);
        this.plan = null;
    }

    setFilter(id) {
        this.teacherFilter = id;
        this.asking = NOT_ASKING;
    }

    /** A date as Kvell writes it ("Mon, Dec 7"), with the year when it isn't this year's; empty when there is none (U16). */
    dateEcho(date) {
        return isDate(date) ? shortDate(date, this._today) : '';
    }

    /** "Ben Sample's absence on Mon, Dec 7", for the status line. */
    absenceName(f) {
        const absence = word('absence', this.words);
        const day = isDate(f.date) ? ` on ${shortDate(f.date)}` : '';
        return f.teacherId ? `${this.teacherName(f.teacherId)}'s ${absence}${day}` : `The ${absence}${day}`;
    }

    /**
     * Record absence's checks (D37: no preview): an active teacher (an absence being changed may keep
     * the one it has), a date, times, the day's records held (LEAVE-22) and no clash. Returns the
     * absence to save, or the problems.
     */
    recordCheck(f, editing = this.editingId) {
        const errors = [];
        const add = (field, text) => errors.push({ field, text });
        const keeps = Boolean(editing) && (this._data?.absences ?? []).some((a) => a.id === editing && a.teacherId === f.teacherId);
        if (!keeps && !this.activeTeachers.some((t) => t.id === f.teacherId)) add('teacherId', `Choose who is ${word('absent', this.words)}.`);
        if (!isDate(f.date)) add('date', 'Enter the date.');
        if (!f.wholeDay) timeErrors(f.start, f.end).forEach((text) => add('times', text));
        const record = { ...(editing ? { id: editing } : {}), teacherId: f.teacherId, date: f.date, start: f.wholeDay ? null : f.start, end: f.wholeDay ? null : f.end, reason: f.reason || null };
        if (!errors.length && !this.isHeld(f.date)) {
            // Its day's records aren't held, so a clash couldn't be seen: ask for them, and check then.
            this.dispatchEvent(new CustomEvent('needdata', { detail: { date: f.date } }));
            add(null, `Kvell is loading the ${word('absence', this.words)} records for ${shortDate(f.date)} to check it against what is already recorded. It saves once they are here.`);
        }
        if (!errors.length && alreadyAbsent(this._data?.absences, record, editing)) {
            add('date', `${this.teacherName(f.teacherId)} is already ${word('absent', this.words)} at that time on ${shortDate(f.date)}.`);
        }
        return errors.length ? { errors: errorsOf(errors), record: null } : { errors: {}, record };
    }

    /**
     * Record absence: a new absence is made only when "Record absence" is pressed (`submit`, as Enter
     * does), since it changes the day's coverage and drafts messages (LEAVE-16); a form filled in for
     * the admin counts as filled. Once recorded, a finished change to it saves (SHOW-134), one save at
     * a time. `submit` (and Try again) moves focus to the first field in error; `leaving` never sends
     * again a change just refused and unchanged since.
     */
    finishRecord({ submit = false, leaving = false } = {}) {
        if (!this.recording && !submit) return;
        if (!this.editingId && !submit) return;
        let st = this.rec;
        const f = st.ed.draft;
        if (submit && !this.editingId && !hasChanges(st.ed)) st = { ...st, ed: { ...st.ed, baseline: {} } };
        const what = `${this.teacherName(f.teacherId)}, ${shortDate(f.date)}, ${timesPhrase(f.wholeDay ? null : f.start, f.wholeDay ? null : f.end)}`;
        const out = finish(st, {
            check: (draft) => this.recordCheck(draft),
            change: (record) => ({ type: 'saveRecord', kind: 'absence', record }),
            about: { id: this.editingId, isNew: !this.editingId, known: idsOf(this._data?.absences), what, date: f.date, prefix: 'absence', key: this.recordKey(this.editingId) },
            prefix: 'absence',
            name: this.absenceName(f),
            leaving,
            // Recording a new absence is a press (LEAVE-16); Try again and Enter are presses too.
            byHand: submit,
            explicit: !this.editingId
        });
        // Save pressed on a form nobody changed shows what is missing, but holds nothing as "Not saved yet".
        this.rec = submit && !this.editingId && !hasChanges(this.rec.ed) && !out.change ? { ...out.st, ed: this.rec.ed, held: '' } : out.st;
        if (out.change) {
            this.comboOpen = null;
            this.send(out.change);
        }
        if (submit) this.focusFirst('record', RECORD_ORDER, this.rec.errors);
    }

    saveAbsence() {
        this.finishRecord({ submit: true });
    }

    tryRecordAgain() {
        this.finishRecord({ submit: true });
    }

    /** Cancel: the absence as saved again (a new one not made yet: emptied); nothing is sent. */
    cancelRecord() {
        letGo(this.recordKey(this.editingId));
        this.rec = { ...cancelEditor(this.rec), status: '' };
        this.recordSearch = null;
        this.focusNext = '[data-panel="record"] h2';
    }

    /**
     * LEAVE-60: an absence saved says what it does to that day, counted in rooms (D83) from the
     * records now held: "Saved: Avery, Mon, Dec 7, whole day. 4 rooms are under on Mon, Dec 7.", with
     * Open Mon, Dec 7 in Coverage beside it, without taking focus from where the admin is working. A
     * new one becomes the absence the editor changes. A refusal keeps the form as typed (the status
     * line says so; the frame gives Salesforce's words).
     */
    settleRecord(settled) {
        if (!settled.ok) return;
        if (!settled.id) {
            const made = madeBy(this._data?.absences, settled.known, (a) => a.teacherId === settled.draft.teacherId && a.date === settled.draft.date);
            if (!made) {
                // Saved, but not found: the editor starts afresh rather than make it a second time.
                this.openRecord(null, { ...this.emptyForm(), date: settled.date });
                this.tell(`Saved: ${settled.what}. Choose it in the list to change it.`, settled.date);
                return;
            }
            this.editingId = made.id;
            this.rec = { ...this.rec, ed: { draft: this.rec.ed.draft, baseline: this.absenceValues(made) } };
        }
        this.tell(`${settled.id ? 'Changed' : 'Saved'}: ${settled.what}. ${this.dayEffect(settled.date)}`, settled.date);
        // Recorded: anything changed meanwhile now saves as a change to it.
        if (settled.again || !settled.id) this.finishRecord();
    }

    /** What a day now looks like, in rooms under (D83), from the records held. */
    dayEffect(date) {
        const w = (k) => word(k, this.words);
        const on = shortDate(date);
        const plan = planDay(this._data, date);
        if (dayStatus(plan) !== 'open') return `The center is closed on ${on}.`;
        const n = daySummary(plan).roomsUnder;
        if (!n) return `Every ${w('room')} is covered on ${on}.`;
        return `${count(n, 'room', this.words)} ${n === 1 ? 'is' : 'are'} ${w('under')} on ${on}.`;
    }

    // ---------- shared ----------

    /** Accept's refusals ({ field, text }) on the request's form, focus moving to the first field marked (LEAVE-24). */
    refuse(errors) {
        this.req = { ...this.req, errors: errorsOf(errors) };
        this.focusFirst('request', REQUEST_ORDER, this.req.errors);
    }

    /** Focus the first field in error in a form's own order; an error about no field leaves focus where it is. */
    focusFirst(panelKey, order, errors) {
        if (firstInError(order, errors)) this.focusNext = `[data-panel="${panelKey}"] [aria-invalid="true"]`;
    }

    /** "Not saved yet", Cancel and (after a refusal) Try again: shown only while changes are held (SHOW-134). */
    heldView(st) {
        const held = heldReason(st);
        return { held: Boolean(held), heldText: NOT_SAVED_YET, refused: held === 'refused' };
    }

    /**
     * Each field's error, beside it and describing it ({field}Error, {field}Invalid), and a short
     * summary to announce, as every editor words it (kvellFieldErrors: "One thing to fix before
     * saving."), and whatever is about no one field ('note').
     */
    errorView(byField, fields) {
        const errors = Object.entries(byField ?? {}).map(([key, text]) => ({ field: key === 'note' ? null : key, text }));
        const view = {};
        for (const field of fields) {
            const text = errors
                .filter((e) => e.field === field)
                .map((e) => e.text)
                .join(' ');
            view[`${field}Error`] = text;
            view[`${field}Invalid`] = String(Boolean(text));
        }
        const marked = summaryWords(Object.fromEntries(errors.filter((e) => e.field).map((e) => [e.field, e.text])));
        const summary = [
            ...(marked ? [{ key: 'fields', text: marked, fields: 'true' }] : []),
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

    /** Said in the same place, but focus stays where the admin is working (an autosave answered). */
    tell(text, date = null) {
        this.note = { text, date };
    }

    /** The screen goes (another screen chosen): nothing asks (D108); what can't be saved yet is kept for when the admin comes back. */
    disconnectedCallback() {
        if (this.req && this.chosenId) keep(this.requestKey(this.chosenId), keptOf(this.req));
        // A new absence in flight with nothing changed after its press: nothing to keep (its save goes
        // to the frame); otherwise what can't be saved yet, or was changed after the press, is kept.
        if (!this.editingId && isWaiting(this.rec) && !hasChanges(this.rec.ed)) letGo(this.recordKey(null));
        else keep(this.recordKey(this.editingId), keptOf(this.rec));
        // Saves still waiting go to the frame, which answers them (SHOW-134).
        handOff(merge(merge(this.away, this.req?.saves), this.rec?.saves));
        this.away = NO_SAVES;
    }

    /** A new absence left when it couldn't be saved yet comes back with the screen (SHOW-134). */
    connectedCallback() {
        // Saves handed to the frame when this screen last went, still waiting: back here.
        this.away = merge(this.away, takeOrphans((key) => key.startsWith('leave:')));
        const left = kept(this.recordKey(null));
        // One pressed before it went comes back when Record absence opens: still being made (its
        // save taken back) or made since (resumeMade), never as a fresh form to press twice.
        if (!left || left.making) return;
        letGo(this.recordKey(null));
        this.rec = resume(left);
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
