import { LightningElement, api } from 'lwc';
import { word, Word, Plural, count } from 'c/kvellWords';
import { readRequest, readableText } from 'c/kvellDates';
import { relatedRequest } from 'c/kvellRelated';
import { fileBytes, decodeText } from 'c/kvellSheets';
import { isHeld } from 'c/coverageHeld';
import { acceptPlan, draftOf, isNew, shortDate } from 'c/kvellAcceptPlan';
import { start, resume, keptOf, madeFrom, typed as typedIn, finish, answer as answerSave, merge, isWaiting, cancel as cancelEditor, follow, handOff, heldReason, SAVING, undid } from 'c/kvellAutosave';
import { NO_SESSION, arrive, say, sayDone, inSlot, withAway, withActions, hearAway, failedAway, forgetFailed, moved } from 'c/kvellEditorSession';

// Where new absences not saved wait when Record absence opened afresh over them (SHOW-134).
const EARLIER = 'leave:absence:earlier';
import { hasChanges, keep, kept, letGo } from 'c/kvellDraft';
import { NO_SAVES, send as sendTracked, settle, waiting, waitingFor, forget, idsOf, madeBy, outcomeUnknown, failedWords } from 'c/kvellSaveTracker';
import { clearField } from 'c/kvellFieldErrors';
import { NOT_ASKING, ask, isAsked } from 'c/kvellAskFirst';
import { moveChoice as moveAlong } from 'c/kvellChoiceKeys';
import { ERROR_GROUPS, REQUEST_ORDER, RECORD_ORDER, errorsOf, teacherName, activeTeachers, centerReasons, tabView, panelClass, firstErrorSelector } from './leaveShared';
import {
    UNCHECKED,
    SCATTERED,
    EMPTY_ADD,
    requestKey,
    reasonNamesOf,
    readFrom,
    isUnread,
    readingDay,
    requestName,
    requestRows,
    tabOf,
    requestsCount,
    requestsEmpty,
    requestCheck,
    relatedAnswer,
    requestDetail,
    setAsideChange,
    addView,
    fileProblem,
    textProblem
} from './leaveRequests';
import {
    earlierDate,
    laterDate,
    emptyForm,
    recordKey,
    absenceValues,
    absenceName,
    absenceWhat,
    recordCheck,
    dayEffect,
    teacherFilterOptions,
    absenceRows,
    absenceHeads,
    absencesEmpty,
    rangeText,
    rangeMoves,
    removeLabel,
    recordHead,
    recordSearchShown,
    recordFormView,
    filterNoMatches
} from './leaveAbsences';
import { activeOn } from 'c/kvellRules';

/** Said while a pasted request saves; it goes once the request opens. */
const ADDING = 'Adding the request…';

/**
 * Time off (D84): time-off requests and absences (D65, D66, D25, D37). One switcher, New · Set aside · Done ·
 * Absences (D155), each a list on the left with its details or form beside it (D68, D72):
 * - New, Set aside and Done: the time-off requests with that status (Done: accepted or replaced). The chosen one shows its
 *   message (only here, like a reason, D25) and the teacher, dates and times read from it, marked
 *   as not checked until a change to them or Accept is saved (D66, D85). Accept records one absence per
 *   open day; Set aside puts it away. Add request reads pasted text or a .txt or .eml file.
 * - Absences: those in the records held, newest first, with their reason (the only place reasons
 *   appear, D25); a form records one without a preview (D37); one can be removed.
 * Kvell never suggests who should cover (D23).
 *
 * This class holds the screen's state and decides what happens; what each part shows and checks
 * is worked out by plain functions beside it: `leaveRequests.js` (requests and Add request),
 * `leaveAbsences.js` (absence records and Record absence) and `leaveShared.js` (what both use).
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
    statusFilter = 'new'; // the requests' tab: new, setAside or done (D155)
    adding = false;
    checked = [];
    add = { ...EMPTY_ADD };
    pendingText = null;
    knownIds = [];
    teacherFilter = '';
    recordSearch = null; // what is typed in Record absence's teacher field, or null to show the teacher chosen
    asking = NOT_ASKING; // "Remove this absence?" (kvellAskFirst)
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
    draftSearch = null; // what is typed in the request's teacher field, or null to show the teacher chosen
    filterSearch = null; // what is typed in the absences filter, or null to show the teacher chosen (or Everyone)
    addressCopied = ''; // said after Copy the address

    // The editor session (kvellEditorSession, quiet: each form shows its own status): the chosen
    // request's editor, Record absence's in the slot `record` while its panel is open, the saves of
    // editors put away while they waited, the decisions sent and not yet answered, and the note's
    // words. The note never says "Saved." while a save waits or was refused and isn't dealt with
    // (SHOW-134). The fields below are read from it and set through it.
    session = { ...NO_SESSION, quiet: true, slots: { record: { key: '', editing: null } } };
    _chosenId = null;
    _req = null;
    _rec = start(this.emptyForm());
    _editingId = null;
    _recording = false;
    keptAbsences = []; // new absences not saved, kept when Record absence opened afresh over them: Bring it back opens the latest (SHOW-134)
    closedKeys = new Set(); // records refused and put away: never back in the session until the admin opens them (SHOW-134)
    noteDay = null; // the day the note's words are about (Open … in Coverage), with the words it came with
    noteSaid = '';

    /** The chosen request's id. */
    get chosenId() {
        return this._chosenId;
    }
    set chosenId(id) {
        this._chosenId = id;
        this.syncSession();
    }

    /** The chosen request's editor (kvellAutosave): its teacher, days, times and reason. */
    get req() {
        return this._req;
    }
    set req(st) {
        this._req = st;
        this.syncSession();
    }

    /** Record absence's editor (kvellAutosave). */
    get rec() {
        return this._rec;
    }
    set rec(st) {
        this._rec = st;
        this.syncSession();
    }

    /** The absence opened in the editor to change, or null when recording a new one. */
    get editingId() {
        return this._editingId;
    }
    set editingId(id) {
        this._editingId = id;
        this.syncSession();
    }

    /** The absences panel is open: Record absence pressed, or an absence being changed. */
    get recording() {
        return this._recording;
    }
    set recording(open) {
        this._recording = open;
        this.syncSession();
    }

    /** Saves of an editor put away (closed, another chosen) while they waited: still answered here (SHOW-134). */
    get away() {
        return this.session.away;
    }
    set away(saves) {
        this.session = withAway(this.session, saves);
    }

    /** The decisions sent and waiting for their answers: Accept, Set aside, Link, Add request, Remove. */
    get actions() {
        return this.session.actions ?? NO_SAVES;
    }
    set actions(saves) {
        this.session = withActions(this.session, saves);
    }

    /**
     * The note: { text, date } or null. Its words are the session's line; its day goes with the words
     * it came with. Set with `done`, the words say a save was done, so they wait while another save
     * does or isn't saved (SHOW-134).
     */
    get note() {
        const text = this.session.status;
        if (!text) return null;
        return { text, date: text === this.noteSaid ? this.noteDay : null };
    }
    set note(value) {
        const text = value?.text ?? '';
        this.session = value?.done ? sayDone(this.session, text) : say(this.session, text);
        // A plain "Saved." after words for a save done leaves those words (and their day) standing.
        if (this.session.said !== text) return;
        this.noteSaid = text;
        this.noteDay = value?.date ?? null;
    }

    /**
     * The editors into the session, each under the key its drafts and saves are kept by. The screen's
     * fields are the editors' one source: the session's copy is drawn from them at every change, never
     * written back. A record refused and put away stays out of it until the admin opens it (open), so
     * a field set on the way to another record never counts as opening it again.
     */
    syncSession() {
        const shown = (key, editing) => (key && editing && !this.closedKeys.has(key) ? { key, editing } : { key: '', editing: null });
        const request = shown(this._req ? requestKey(this._chosenId) : '', this._req);
        const record = shown(this._recording ? recordKey(this._editingId) : '', this._rec);
        this.session = inSlot({ ...this.session, ...request }, 'record', (v) => ({ ...v, ...record }));
    }

    /** The admin opens the record under `key`: a refusal of it put away is dealt with (SHOW-134). */
    open(key) {
        this.closedKeys.delete(key);
    }

    /** An editor refused and put away (its draft kept): until it is opened again, the note says it wasn't saved (SHOW-134). */
    refusedAway(st, key, name) {
        if (heldReason(st) !== 'refused' || isWaiting(st)) return;
        this.closedKeys.add(key);
        this.session = failedAway(this.session, key, `${name} wasn't saved. Open it again to finish.`);
    }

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
        this.keepEarlier(this.openRecord(null, { ...this.emptyForm(), date: this.form.date, teacherId: id }, { fresh: true }));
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
        Object.assign(this, { section: 'absences', note: null, recording: true, asking: NOT_ASKING });
        // The center's own entry, matched whatever its capitals or spaces (as Today matched it, SHOW-90).
        const wanted = String(asked.reason ?? '').trim().toLowerCase();
        const reason = this.reasons.find((r) => r.trim().toLowerCase() === wanted) ?? '';
        // A teacher found on Today (U8, SHOW-69): chosen when active, focus going on to the date.
        // R5: active on the day asked for (D153).
        const found = asked.teacherId && activeTeachers(this.teachers, asked.date || this.form.date || this._today).some((t) => t.id === asked.teacherId);
        this.keepEarlier(this.openRecord(null, { ...this.emptyForm(), date: asked.date || this.form.date, reason, teacherId: found ? asked.teacherId : '' }, { fresh: true }));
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
        this.session = forgetFailed(this.session, this.recordKey(null));
        const values = this.absenceValues(made);
        this.tellDone(`${this.absenceName(values)} was recorded.`, made.date);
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
        if (undid(value) && this.note?.text.startsWith('Saved: ')) this.note = null; // SHOW-134: an Undo makes "Saved: …" stale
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
        const back = hearAway(this.session, value);
        if (!back.settled) return;
        this.session = back.session;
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
        } else if (absence) this.tellDone(`${s.id ? 'Changed' : 'Saved'}: ${s.what}. ${this.dayEffect(s.date)}`, s.date);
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
        const what = absenceWhat(f, this.teachers);
        const out = finish(resume(ed), {
            check: (draft) => this.recordCheck(draft, made.id),
            change: (record) => ({ type: 'saveRecord', kind: 'absence', record }),
            about: { id: made.id, isNew: false, known: idsOf(this._data?.absences), what, date: f.date, prefix: 'absence', key: this.recordKey(made.id) },
            prefix: 'absence',
            name: this.absenceName(f),
            byHand: true
        });
        this.tellDone(`Saved: ${settled.what}. ${this.dayEffect(settled.date)}`, settled.date);
        if (!out.change) {
            // Kept, not sent: still not saved, now under the absence made.
            keep(this.recordKey(made.id), ed);
            this.session = moved(this.session, from, this.recordKey(made.id));
            return true;
        }
        this.session = forgetFailed(this.session, from); // sent now: waiting, no longer not saved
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
        // An outcome that can't be told is said in the host's own words alone: it may have saved (SHOW-134).
        const unknown = outcomeUnknown(why);
        if (a.kind === 'accept') {
            if (!a.ok) {
                this.say(unknown ? `${why}.` : `Not accepted: ${why}.`);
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
            if (a.ok) {
                // It opens here once it arrives (see `data`).
                if (this.note?.text === ADDING) this.note = null;
                return;
            }
            this.pendingText = null;
            this.adding = true;
            this.add = { text: a.text, source: a.source, fileName: a.fileName, error: '', errorField: 'text' };
            this.say(failedWords("The request wasn't added", why));
            return;
        }
        if (!a.ok) {
            this.say(failedWords(a.refusal, why));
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

    /** A request opened from the home's list (SHOW-17): chosen under the tab holding it, New for one not held yet (LEAVE-77). */
    @api
    get requestId() {
        return this._requestId;
    }
    set requestId(value) {
        this._requestId = value;
        if (!value) return;
        const held = (this._data?.requests ?? []).find((r) => r.id === value);
        Object.assign(this, { section: 'requests', statusFilter: held ? tabOf(held) : 'new', note: null });
        this.choose(value);
    }

    emptyForm() {
        return emptyForm(this._today);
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
        return teacherName(this.teachers, id);
    }

    /** Active teachers by name, for choosing one. */
    /** R5: those active on the day being recorded, else today (D153). */
    get activeTeachers() {
        return activeTeachers(this.teachers, this.form?.date || this._today);
    }

    // ---------- the switcher (D155) ----------

    get isRequests() {
        return this.section === 'requests';
    }

    get isAbsences() {
        return this.section === 'absences';
    }

    /**
     * LEAVE-77: one switcher, New · Set aside · Done · Absences, in the shared tabs (U5): it switches the
     * whole view, so it looks and reads as tabs. Only the chosen tab is in the Tab order; arrows move
     * between them. New carries how many requests wait, said in words in its name ("New, 3 requests").
     */
    get tabs() {
        const waiting = this.requests.filter(isNew).length;
        const on = this.isAbsences ? 'absences' : this.statusFilter;
        return [
            { key: 'new', section: 'requests', label: 'New', count: waiting ? String(waiting) : '', name: waiting ? `New, ${count(waiting, 'request', this.words)}` : null },
            { key: 'setAside', section: 'requests', label: 'Set aside', count: '', name: null },
            { key: 'done', section: 'requests', label: 'Done', count: '', name: null },
            { key: 'absences', section: 'absences', label: Plural('absence', this.words), count: '', name: null }
        ].map((t) => ({ ...t, ...tabView(t.key === on), id: `tab-${t.key}`, controls: t.section === 'requests' ? 'panel-requests' : 'panel-absences' }));
    }

    /** The tab labelling the requests' panel: the one chosen among New, Set aside and Done. */
    get requestsTabId() {
        return `tab-${this.statusFilter}`;
    }

    chooseTab(event) {
        const key = event.currentTarget.dataset.tab;
        if (key === 'absences') this.section = 'absences';
        else Object.assign(this, { section: 'requests', statusFilter: key });
        this.note = null;
    }

    /** D151: the right column's Add request, from any tab, opens it on the requests. */
    addFromSide() {
        if (!this.isRequests) this.section = 'requests';
        this.startAdding();
    }

    /** D151: the right column's Record absence, from any tab, opens it on Absences. */
    recordFromSide() {
        if (!this.isAbsences) this.section = 'absences';
        this.startRecording();
    }

    /** Arrow keys (and Home and End) move along the tabs and choose the one they land on; Tab leaves the row. */
    moveChoice(event) {
        moveAlong(event);
    }

    // ---------- requests (their views and checks: leaveRequests.js) ----------

    /** What the requests' views read: { teachers, words, reasonNames, requests, timeZone }. */
    get requestCtx() {
        return { teachers: this.teachers, words: this.words, reasonNames: this.reasonNames, requests: this.requests, timeZone: this._data?.center?.timeZone };
    }

    /** The center's absence reasons once each, trimmed, in its order: what a request's reason is chosen from (D99). */
    get reasonNames() {
        return reasonNamesOf(this.reasons);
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
        if (!isUnread(r)) return r;
        const day = this.readingDay(r);
        const reasonNames = this.reasonNames;
        const key = `${r.id}\n${day}\n${reasonNames.join('\n')}\n${r.text}`;
        if (!this.readings.has(key)) this.readings.set(key, readFrom(r.text, day, this._data, reasonNames));
        return { ...r, ...this.readings.get(key) };
    }

    readingDay(r) {
        return readingDay(r, this._today, this._data?.center?.timeZone);
    }

    get chosenRequest() {
        return this.requests.find((r) => r.id === this.chosenId) ?? null;
    }

    get requestRows() {
        return requestRows(this.requestCtx, { statusFilter: this.statusFilter, chosenId: this.chosenId, adding: this.adding });
    }

    get hasRequestRows() {
        return this.requestRows.length > 0;
    }

    get requestsCount() {
        return requestsCount(this.requestRows.length, this.statusFilter);
    }

    get requestsEmpty() {
        return requestsEmpty(this.statusFilter);
    }

    get kvellEmail() {
        return this._data?.center?.kvellEmail?.trim() ?? '';
    }

    /** LEAVE-61: under the main buttons, unless Add request (which shows it itself) is open. */
    get sideAddress() {
        return Boolean(this.kvellEmail) && !this.adding;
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

    /** The chosen request's form as the admin has it (the draft of its editor). */
    get draft() {
        return this.req?.ed.draft ?? null;
    }

    draftOf(request) {
        return draftOf(request, this.reasonNames);
    }

    requestKey(id) {
        return requestKey(id);
    }

    /**
     * Open a request: its form as saved, or as the admin left it when it couldn't be saved yet
     * (kept while they were away, SHOW-134), which is then tried again.
     */
    choose(id) {
        this.leaveRequest();
        this.open(this.requestKey(id));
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
        this.refusedAway(this.req, this.requestKey(this.chosenId), requestName(this.chosenRequest, this.teachers));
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
        this.req = follow(this.req, this.draftOf(r), requestName(r, this.teachers));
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
            check: (draft) => requestCheck(draft, id, this.words, this.draftSearch),
            change: (record) => ({ type: 'saveRecord', kind: 'request', record }),
            about: { id, prefix: 'request', key: this.requestKey(id) },
            prefix: 'request',
            name: requestName(this.chosenRequest, this.teachers),
            // A change held (refused, or changed elsewhere too) goes again only by a new edit or Try again (SHOW-134).
            leaving,
            byHand: submit
        });
        this.req = out.st;
        if (out.change) this.send(out.change);
        if (submit) this.focusFirst('request', REQUEST_ORDER, this.req.errors);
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

    get openPanelClass() {
        return panelClass(true);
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
        return requestDetail(r, this.draft, this.requestCtx, {
            req: this.req,
            plan: this.plan,
            checked: this.checked,
            teacher: this.comboSource('request'),
            saving: this.acceptWaiting(r.id),
            separateDays: () => this.listsSeparateDays(r.text, this.readingDay(r))
        });
    }

    /** The admin's answer to the note: set aside as a duplicate, treat as a change, or keep it separate. */
    answerRelated(event) {
        const action = event.currentTarget.dataset.action;
        if (action === 'duplicate') {
            this.setAside(null, true);
            return;
        }
        const earlierId = action === 'link' ? relatedRequest(this.chosenRequest, this.requests, this.draft.teacherId).request.id : undefined;
        const { record, about } = relatedAnswer(action, this.chosenId, earlierId);
        this.sendAction({ type: 'saveRecord', kind: 'request', record }, about);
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
            this.say('Still saving. Please try again in a moment.');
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
            this.say('The records have changed. Please review this again.');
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
        const { record, about } = setAsideChange(this.chosenId, this.chosenRequest.status, duplicate);
        this.plan = null;
        this.sendAction({ type: 'saveRecord', kind: 'request', record }, about);
    }

    // ---------- adding a request ----------

    /** Add request: what is finished on the open request is saved, and what can't be saved yet kept (D108). */
    startAdding() {
        this.leaveRequest();
        this.adding = true;
        this.note = null;
        this.reading++;
        this.add = { ...EMPTY_ADD };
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

    get addView() {
        return addView(this.add);
    }

    editAddText(event) {
        this.reading++; // what is typed or pasted wins over a file still being read
        this.add = { ...this.add, text: event.target.value, error: '' };
    }

    /** A .txt or .eml file, read here in the browser; an email file shows only its readable part. */
    chooseFile(event) {
        const file = event.target.files?.[0];
        if (!file) return;
        const problem = fileProblem(file);
        if (problem) {
            this.addError('file', problem);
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

    saveRequest() {
        const text = this.add.text.trim();
        const problem = textProblem(text);
        if (problem) {
            this.addError('text', problem);
            return;
        }
        const record = { source: this.add.source, status: 'new', text, ...readFrom(text, this._today, this._data, this.reasonNames) };
        this.sendAction({ type: 'saveRecord', kind: 'request', record }, { kind: 'add', text: this.add.text, source: this.add.source, fileName: this.add.fileName });
        this.leaveRequest();
        this.req = null;
        this.pendingText = text;
        this.adding = false;
        this.chosenId = null;
        this.statusFilter = 'new';
        this.say(ADDING);
    }

    // ---------- absences (their views and checks: leaveAbsences.js) ----------

    get absences() {
        return this._data?.absences ?? [];
    }

    /** The absence open in the editor, as held, or undefined. */
    get editingAbsence() {
        return this.absences.find((x) => x.id === this.editingId);
    }

    get absenceHeads() {
        return absenceHeads(this.words, this.absenceRows.length);
    }

    get absenceRows() {
        return absenceRows(this.absences, this.teachers, { teacherFilter: this.teacherFilter, editingId: this.editingId, words: this.words, data: this.data });
    }

    get hasAbsenceRows() {
        return this.absenceRows.length > 0;
    }

    get absencesEmpty() {
        return absencesEmpty(this.teacherFilter, this.words);
    }

    get rangeText() {
        return rangeText(this._data?.range, this.rangeAsked);
    }

    get rangeMoves() {
        return rangeMoves(this._data?.range, this.words);
    }

    /** Ask for the dates just before those held: a load around that date ends the day before them. */
    showEarlier() {
        const { from, to } = this._data.range;
        this.rangeAsked = { from, to, earlier: true };
        this.asking = NOT_ASKING;
        this.dispatchEvent(new CustomEvent('needdata', { detail: { date: earlierDate(this._data.range) } }));
    }

    /** Ask for the dates just after those held: a load around that date starts the day after them. */
    showLater() {
        const { from, to } = this._data.range;
        this.rangeAsked = { from, to, earlier: false };
        this.asking = NOT_ASKING;
        this.dispatchEvent(new CustomEvent('needdata', { detail: { date: laterDate(this._data.range) } }));
    }

    /** U9: the absence open in the editor can be removed there, a quiet button that asks first (LEAVE-17). */
    get showRemove() {
        return Boolean(this.editingId) && !this.askingRemove;
    }

    get askingRemove() {
        return Boolean(this.editingId) && isAsked(this.asking, this.editingId);
    }

    get removeLabel() {
        return removeLabel(this.editingAbsence, this.teachers, this.words);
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
        this.open(this.recordKey(null));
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
            this.tell(`The new ${word('absence', this.words)} may not have been added. Please check before adding it again.`);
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
        const a = this.absences.find((x) => x.id === event.currentTarget.dataset.id);
        this.leaveRecord();
        this.recording = true;
        this.asking = NOT_ASKING;
        this.openRecord(a.id, this.absenceValues(a));
        this.focusNext = '[data-panel="record"] h2';
    }

    absenceValues(a) {
        return absenceValues(a, this.reasons);
    }

    recordKey(id) {
        return recordKey(id);
    }

    /**
     * Open Record absence on an absence (or a new one, id null) with `values`, or as the admin left it
     * when it couldn't be saved yet (kept while they were away, SHOW-134), which is then tried again.
     * Opened `fresh`, a new absence kept there with changes is taken out of the form and given back, to keep.
     */
    openRecord(id, values, { fresh = false, takeBack = true } = {}) {
        if (takeBack) this.open(this.recordKey(id));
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
        const dropped = fresh ? kept(key) : null;
        letGo(key);
        this.rec = left ? resume(left) : start(values);
        if (left) this.finishRecord({ leaving: true });
        return dropped && hasChanges(dropped) ? dropped : null;
    }

    /**
     * A new absence typed and not saved, taken out of Record absence when it opened afresh for the admin
     * (a teacher sent here, Today's Record absence): kept, and said on the note until Bring it back
     * opens it again (SHOW-134, D108).
     */
    keepEarlier(draft) {
        if (!draft) return;
        this.keptAbsences = [...this.keptAbsences, draft];
        this.session = failedAway(this.session, `${EARLIER}:${this.keptAbsences.length}`, this.keptWords(draft));
    }

    keptWords(draft) {
        return `${this.absenceName(draft.draft)} isn't recorded yet. Bring it back to finish it.`;
    }

    get hasKeptAbsence() {
        return this.keptAbsences.length > 0;
    }

    /** Bring it back sits beside its own words only, never beside other news. */
    get bringBackShown() {
        return this.hasKeptAbsence && this.noteText === this.keptWords(this.keptAbsences.at(-1));
    }

    /** A new absence in the form being recorded: Bring it back waits for its answer, so nothing is swapped out from under its save. */
    get bringBackWaits() {
        return !this.editingId && isWaiting(this.rec);
    }

    /** Bring it back: the latest absence kept opens in Record absence; a new one there with changes of its own changes places with it. */
    bringBack() {
        const back = this.keptAbsences.at(-1);
        if (!back || this.bringBackWaits) return;
        this.session = forgetFailed(this.session, `${EARLIER}:${this.keptAbsences.length}`);
        this.keptAbsences = this.keptAbsences.slice(0, -1);
        this.section = 'absences';
        if (this.editingId) this.stopEditing();
        const mine = !this.editingId && hasChanges(this.rec.ed) && !isWaiting(this.rec) ? keptOf(this.rec) : null;
        // Its teacher's absences in the list, so its row shows once it is recorded.
        this.teacherFilter = back.draft.teacherId ?? '';
        this.filterSearch = null;
        if (back.making) {
            // Pressed before the screen last went: brought back as Record absence brings one back
            // (the absence made, or its save taken back), never as a fresh form to press twice.
            if (mine) letGo(this.recordKey(null));
            keep(this.recordKey(null), back);
            this.startRecording();
        } else {
            this.recording = true;
            this.asking = NOT_ASKING;
            this.open(this.recordKey(null));
            this.rec = resume(back);
            this.focusNext = '[data-panel="record"] h2';
        }
        this.keepEarlier(mine);
    }

    /**
     * Leaving the absence in the editor: a change to a recorded one that is finished is saved, and
     * what can't be saved yet is kept for later; a new one not recorded yet is kept as it is, never sent.
     */
    leaveRecord() {
        // Nothing open and nothing typed: whatever is kept for a new absence stays kept (SHOW-134).
        if (!this.recording && !hasChanges(this.rec.ed) && !isWaiting(this.rec)) return;
        if (this.recording) this.finishRecord({ leaving: true });
        // A new absence already sent is in flight: only what was changed after the press is kept,
        // never a pressable form that could make it twice. Once it is made that change goes to it,
        // and a refusal brings everything typed back (settleAway, SHOW-134).
        if (!this.editingId && isWaiting(this.rec) && !hasChanges(this.rec.ed)) {
            letGo(this.recordKey(null));
            return;
        }
        keep(this.recordKey(this.editingId), keptOf(this.rec));
        this.refusedAway(this.rec, this.recordKey(this.editingId), this.absenceName(this.form));
    }

    /** Back to recording a new absence, the form empty on the same date; what was left there is kept (D108). */
    stopEditing(leaving = true) {
        if (leaving) this.leaveRecord();
        // Not opened by the admin: a new absence still being made stays with its answer.
        this.openRecord(null, { ...this.emptyForm(), date: this.form.date }, { takeBack: false });
    }

    /** Record absence's form as the admin has it (the draft of its editor). */
    get form() {
        return this.rec.ed.draft;
    }

    get recordSearchShown() {
        return recordSearchShown(this.recordSearch, this.form.teacherId, this.editingId, this.teachers, this.form.date || this._today);
    }

    /** The center's absence reasons, as Record absence offers them. */
    get reasons() {
        return centerReasons(this._data);
    }

    get formTimes() {
        return !this.form.wholeDay;
    }

    get recordHead() {
        return recordHead(this.editingId ? this.editingAbsence ?? null : null, this.teachers, this.words);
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
            const inactive = this.teachers.some((t) => t.id === id && !activeOn(t, this.draft?.startDate || this._today));
            const text = id ? `${this.teacherName(id)}${inactive ? ' (inactive)' : ''}` : '';
            // R5: those active on the request's first day (D153).
            return { search: this.draftSearch ?? text, chosen: id, text, options: activeTeachers(this.teachers, this.draft?.startDate || this._today) };
        }
        const text = this.teacherFilter ? this.teacherName(this.teacherFilter) : '';
        return { search: this.filterSearch ?? text, chosen: this.teacherFilter, text, options: [{ id: '', name: 'Everyone' }, ...teacherFilterOptions(this.absences, this.teachers, this.teacherFilter)] };
    }

    get formView() {
        return recordFormView(this.form, this.rec, { reasons: this.reasons, words: this.words, teacher: this.comboSource('record'), editingId: this.editingId });
    }

    get filterView() {
        return { ...this.comboSource('filter'), noMatchesText: filterNoMatches(this.words) };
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
     * Typing in a teacher field (kvellTeacherPicker lists the matches): a name typed in full that
     * only one teacher has chooses them, anything else chooses no one (Everyone, in the filter).
     */
    typeTeacher(event) {
        const name = event.currentTarget.dataset.combo;
        const { search, id } = event.detail;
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
    }

    /** Leaving a field (its list closes): the filter goes back to showing who it filters by, and a teacher field saves (SHOW-134). */
    closeTeachers(event) {
        const name = event.currentTarget.dataset.combo;
        if (name === 'filter') this.filterSearch = null;
        if (name === 'record') this.finishRecord();
        if (name === 'request') this.finishRequest();
    }

    /** A teacher chosen from a field's matches (Enter or a click). */
    pickTeacher(event) {
        const name = event.currentTarget.dataset.combo;
        const { id } = event.detail;
        if (name === 'record') {
            this.recordSearch = null;
            this.rec = typedIn(this.rec, 'teacherId', id);
            this.finishRecord();
        }
        if (name === 'request') {
            this.draftSearch = null;
            this.setDraftTeacher(id);
            this.finishRequest();
        }
        if (name === 'filter') {
            this.filterSearch = null;
            this.setFilter(id);
        }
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

    absenceName(f) {
        return absenceName(f, this.teachers, this.words);
    }

    /** Record absence's checks (leaveAbsences' recordCheck); a day not held is asked for. */
    recordCheck(f, editing = this.editingId) {
        return recordCheck(f, editing, {
            data: this._data,
            words: this.words,
            isHeld: (date) => this.isHeld(date),
            need: (date) => this.dispatchEvent(new CustomEvent('needdata', { detail: { date } }))
        });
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
        const what = absenceWhat(f, this.teachers);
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
        if (out.change) this.send(out.change);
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
                this.tellDone(`Saved: ${settled.what}.`, settled.date);
                return;
            }
            this.editingId = made.id;
            this.rec = { ...this.rec, ed: { draft: this.rec.ed.draft, baseline: this.absenceValues(made) } };
        }
        this.tellDone(`${settled.id ? 'Changed' : 'Saved'}: ${settled.what}. ${this.dayEffect(settled.date)}`, settled.date);
        // Recorded: anything changed meanwhile now saves as a change to it.
        if (settled.again || !settled.id) this.finishRecord();
    }

    dayEffect(date) {
        return dayEffect(this._data, date, this.words);
    }

    // ---------- shared ----------

    /** Accept's refusals ({ field, text }) on the request's form, focus moving to the first field marked (LEAVE-24). */
    refuse(errors) {
        this.req = { ...this.req, errors: errorsOf(errors) };
        this.focusFirst('request', REQUEST_ORDER, this.req.errors);
    }

    /** Focus the first field in error in a form's own order; an error about no field leaves focus where it is. */
    focusFirst(panelKey, order, errors) {
        const selector = firstErrorSelector(panelKey, order, errors);
        if (selector) this.focusNext = selector;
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

    /** Said as tell is, for a save done: "Saving…" or what isn't saved stands in its place until nothing is (SHOW-134). */
    tellDone(text, date = null) {
        this.note = { text, date, done: true };
    }

    /** The screen goes (another screen chosen): nothing asks (D108); what can't be saved yet is kept for when the admin comes back. */
    disconnectedCallback() {
        if (this.req && this.chosenId) keep(this.requestKey(this.chosenId), keptOf(this.req));
        // A new absence in flight with nothing changed after its press: nothing to keep (its save goes
        // to the frame); otherwise what can't be saved yet, or was changed after the press, is kept.
        if (!this.editingId && isWaiting(this.rec) && !hasChanges(this.rec.ed)) letGo(this.recordKey(null));
        else keep(this.recordKey(this.editingId), keptOf(this.rec));
        // Saves still waiting go to the frame, which answers them (SHOW-134).
        this.keptAbsences.forEach((d, i) => keep(`${EARLIER}:${i + 1}`, d));
        handOff(merge(merge(this.away, this.req?.saves), this.rec?.saves));
        this.away = NO_SAVES;
    }

    /** A new absence left when it couldn't be saved yet comes back with the screen (SHOW-134). */
    connectedCallback() {
        // Saves handed to the frame when this screen last went, still waiting: back here.
        this.session = arrive(this.session, 'leave:');
        for (let i = 1; kept(`${EARLIER}:${i}`); i++) {
            const d = kept(`${EARLIER}:${i}`);
            letGo(`${EARLIER}:${i}`);
            this.keepEarlier(d);
        }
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
