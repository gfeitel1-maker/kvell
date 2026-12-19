// @ts-check
/** @import { Records, Id, DateText, TimeText, Hours, Segment, Cover, Problem, UsualBlock, Message, DayPlan, PlannedTeacher, Frozen, DayChange } from 'kvell/types' */
/** @import { Saves, Answer, Settled } from 'c/kvellSaveTracker' */
/** @import { Asking } from 'c/kvellAskFirst' */
/** @import { CenterWords } from 'c/kvellWords' */
/** @import { HeldDay } from 'c/coverageHeld' */
/** @import { Place } from 'c/coveragePlaces' */
/** @import { Where } from 'c/kvellWhere' */
/** @import { Errors as MoveErrors } from 'c/kvellUsualSchedule' */
import { LightningElement, api } from 'lwc';
import { blockAppliesOn, everyFewWeeks, problemSubjects, openWeekdays, dayStatus, coverFor, groupCoverOptions, activeOn, onRulesBack } from 'c/kvellRules';
import { heldDay } from 'c/coverageHeld';
import { PX_PER_MINUTE, NO_NAME, hourMarks, spoken, coverRemovedText, takenOutText, weekDays, closedDayText, unworkableText } from 'c/kvellGrid';
import { takeOutChange, takeOutWords } from 'c/kvellCoverSession';
import { placesById, placeName, coverPlaceId, coverPlaceFields, inPlaceOrder } from 'c/coveragePlaces';
import { canMove, planChange, blockWhat, moveForm } from 'c/kvellUsualSchedule';
import { word, Word, aWord, closedDaySentence } from 'c/kvellWords';
import { whereWords, factLines, effectText, lostTimes, absentText } from 'c/kvellWhere';
import { oneTimeAbsenceText } from 'c/kvellAcceptPlan';
import { nameList } from 'c/kvellCalendarRules';
import { weekLabel, longDate, shortDate, timeWords, addDays, weekdayOf, toMinutes, toTime, checkTimes, todayIn, isDate } from 'c/kvellDateTime';
import { NO_SAVES, send as track, settle, waiting, failedWords, notSavedWords } from 'c/kvellSaveTracker';
import { ask, escapeKeeps, NOT_ASKING } from 'c/kvellAskFirst';

// Every role, said in the center's words (TEACH-61: admin, D163, as substitute).
const ROLES = ['lead', 'assistant', 'float', 'substitute', 'admin'];
const LABEL_MIN_PX = 18; // a stretch shorter than this leaves its words to hover and screen readers
/** @type {[TimeText, TimeText]} */
const DEFAULT_HOURS = ['07:00', '18:00'];
const DAY_NAMES = ['', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const USUAL_PLACES = ['room', 'break', 'planning', 'onShift'];
const DRAG_START_PX = 4; // a press that moves less than this is a click, not a drag
const SNAP_MINUTES = 5;

/**
 * One teacher's week (D42), like Shoresh's Activity view: the days of the week containing today
 * across the top, time down the left with a line at each hour and half hour (D56, D69). Each day
 * shows where the teacher is, as the coverage rules worked it out (planDay's teacher segments): in
 * a room, covering, on a break, in planning time, on shift, absent (never the reason, D25) or
 * double-booked, each in words, never by colour alone. A day's problems for this teacher (a usual
 * block in an inactive room, an inactive teacher's schedule) are said under its heading, so a blank
 * day says why. D216 (TEACH-663): Coverage's bar across the top: the way back to all teachers, their name
 * as the title with their role beside it, the week between Coverage's arrows (its dates a button opening a
 * month, a mark back to today's week on another), and the search at the right end; then the everyday actions,
 * Record absence and Assign cover, for an active teacher only. Beside the week, their card (TEACH-664,
 * kvellTeacherCard): their usual schedule, Contact and Role (Active there, D211), changed and saved in place. A cover block
 * offers Remove, asked first ("Remove this cover?" Remove / Keep), ACT-18. Assign as cover opens a small
 * form for the day, place and times, with the facts for them (TEACH-21); under the week, their
 * messages about its days, each opening in To send (TEACH-22).
 *
 * Inputs: `data` (the rules input, docs/data.md, with the `range` of dates it holds records for),
 * `today`, `teacherId`, `saved` { token, ok, error } (the answer to a change sent with a token, once
 * it and its reload are done; the card hears it too), `head` (what the frame's heading shows, for the bar:
 * words, teachers, rooms, absence, undo, the saved line's note, locations; none at 900px and narrower, where
 * the frame's title row has the title and the search). A date outside the range says "Not loaded yet" rather than showing a plan
 * made without its absences and covers, and the first such day of the week shown is asked for, as
 * on one room's week (ROOMS-11), so a holder that loads only dates outside what it holds still
 * loads the whole week.
 *
 * A usual block (room, break, planning time, on shift) still on the schedule can be dragged with a
 * mouse or pen to another time or day of the week shown, snapping to 5 minutes, Ctrl (Cmd on a Mac)
 * copying instead (TEACH-40); a preview shows where it lands, or why it can't (TEACH-41), and the
 * drop saves at once as one change by the usual-schedule rules (TEACH-42), so Undo takes it back.
 * Choosing the block instead offers Move… and Copy…, the same small form as on the Teachers screen
 * (TEACH-43). Covers and absences are dated records, never dragged.
 *
 * A break or planning time, on today or a later day, can also be changed for that day only (D195, R43,
 * TEACH-65): its block's menu offers "Change for this day only…" (new times, the day kept) and "Skip for
 * this day"; one already changed for the day offers the same, and "Back to usual". The usual week is never
 * touched. The week's one-day changes are listed under it, each with "Back to usual" (TEACH-66), so a
 * skipped break, which shows no block, can be put back too.
 *
 * Events: `navigate` { screen: 'leave' | 'teachers' | 'tosend', teacherId?, messageId? }; `openday` { date } when a day's
 * heading is chosen; `needdata` { date }, once per date, with the first day of the week shown that
 * the records don't cover (the frame passes it on); the heading's `choose`, `undo`, `location`, `overview` and
 * `query`, passed on as the frame's heading sends them; `save` { change } from the card (its own token), or
 * { change: { type: 'removeRecord', kind: 'cover', id, token } } or a cover assigned ({ type: 'addCover', cover, token }, TEACH-21) or a usual block moved or copied ({ type: 'saveRecord' | 'saveRecords', …, how: 'move' | 'copy', token },
 * TEACH-42; `how` names it "Moved" or "Copied" in the history, HIST-6), each settled when `saved` answers its token.
 *
 * Types: written as comments the TypeScript checker reads (`npm run types`), from core/types/kvell.d.ts.
 * @typedef {{ data: Records | undefined, today: DateText | undefined, teacherId: Id | undefined, offset: number }} Input
 *   what the week is drawn from: the inputs, and how many weeks from the one containing today
 * @typedef {{ coverId?: Id, recordId?: Id, recordKind?: string, meetingId?: Id }} ProblemNames
 *   what a problem this screen says names (docs/rules.md, "Problem kinds"): its cover, or its record and that record's kind
 * @typedef {Segment | Frozen<Segment>} Seg a stretch of the teacher's day, as the plan gives it
 * @typedef {{ weekday: number, date: DateText, state: string, segments: readonly Seg[], hours: Hours | Frozen<Hours> | null,
 *   held?: HeldDay, programs?: boolean, problems?: string[] }} Day
 *   a day of the week shown: open, closed, not loaded or unworkable (its held day), with the teacher's stretches
 * @typedef {{ key: string, className: string, style: string, label: string, said?: string, title?: string, hidden?: boolean,
 *   coverId?: Id, removeHint?: string, blockId?: Id, moveHint?: string, dayChangeId?: Id, dayBlockId?: Id }} Bar a stretch drawn in a day's column
 * @typedef {{ className: string, labelClass: string, style: string, label: string }} Preview where a dragged block would land
 * @typedef {{ key: string, date: DateText, name: string, isToday: boolean, ariaCurrent: string | null, headClass: string,
 *   headHint: string, listLabel: string, state: string, hours: Hours | Frozen<Hours> | null, problemsLabel: string,
 *   problems: { key: string, text: string }[], segments: Bar[], note: string, preview?: Preview | null }} Column a day's column
 * @typedef {{ date: DateText, weekday: number, start: TimeText, end: TimeText }} To where a dragged block goes
 * @typedef {{ blockId: Id, segKey: string, pointerId: number, x: number, y: number, dragging: boolean, to?: To, copy?: boolean,
 *   refused?: string }} Drag a block being dragged
 * @typedef {{ weekday: string, start: TimeText, end: TimeText }} MoveValues Move… or Copy…'s day and times
 * @typedef {{ blockId: Id, segKey: string, mode: null | 'move' | 'copy', form: MoveValues, errors: MoveErrors }} Menu a block chosen
 * @typedef {{ date: DateText, placeId: Id | '', start: TimeText, end: TimeText, errors: AssignErrors }} Assigning Assign as cover open
 * @typedef {{ segKey: string, date: DateText, kind: string, usualStart: TimeText | null, usualEnd: TimeText | null, id: Id | null,
 *   mode: null | 'times', form: { start: TimeText, end: TimeText }, error: string }} DayEdit
 *   a break or planning time being changed for one day only (TEACH-65): its usual times (none for one added
 *   for the day), the day change already saved for it, if any, and the times typed
 * @typedef {{ id: Id, key: string, text: string, button: string, label: string, canAct: boolean }} DayChangeRow a one-day change listed under the week (TEACH-66)
 * @typedef {{ date?: string, placeId?: string, times?: string }} AssignErrors each of Assign as cover's fields' refusal, in words
 * @typedef {{ teacher: string, room: string, on: string, start: TimeText, end: TimeText }} RemovePending a cover being removed, for its words
 * @typedef {{ teacher: string, absent: string, on: string }} TakeOutPending a stand-in being taken out, for its words
 * @typedef {{ id: Id, question: string, closeLabel: string, segKey: string, date: DateText, label: string, button: string,
 *   takeOut?: Cover, pending: RemovePending & Partial<TakeOutPending> | TakeOutPending & Partial<RemovePending> }} Removing
 *   the cover whose Remove (or Take out) is being asked about (kvellAskFirst)
 * @typedef {{ what: 'move', done: string, failed: string }
 *   | { what: 'cover', teacher: string, place: string, date: DateText, start: TimeText, end: TimeText, form: Assigning }
 *   | { what: 'takeOut' } & TakeOutPending | { what: 'remove' } & RemovePending} About what each change is sent with, to say its answer
 * @typedef {{ words?: CenterWords, teachers: unknown[], rooms: unknown[], absence: string, undoShown: boolean, undoDisabled: string,
 *   undoTitle: string, note: string, locations: unknown[], location?: unknown, overview: boolean, leaving: boolean }} Head
 *   what the frame's heading shows, for the bar (D216)
 * @typedef {HTMLElement & { focusSearch(): void, clearSearch(): void, focusTitle(): void, focusLocationButton(): void }} HeadingCard kvellHeading, by its @api
 * @typedef {HTMLElement & { open(id: Id): void, data: Records | undefined, today: DateText | undefined, saved: Answer | undefined }} TeacherCard
 *   kvellTeacherCard, by its @api
 */
/**
 * What choosing a cover block does, said to a screen reader: remove it, or take a stand-in out (ACT-77).
 * @param {Records} data
 * @param {Id | null | undefined} coverId
 * @param {CenterWords} words
 * @returns {string}
 */
function removeHintOf(data, coverId, words) {
    const record = (data?.covers ?? []).find((c) => c.id === coverId);
    return record?.standsInFor ? ` ${takeOutWords(data, record).label}.` : ` Remove this ${word('cover', words)}.`;
}

export default class KvellTeacherWeek extends LightningElement {
    /** @type {Input} */
    input = { data: undefined, today: undefined, teacherId: undefined, offset: 0 };
    view = buildWeek(this.input);
    monthOpen = false; // D216: the month opened from the week's dates
    focusMonth = false; // the month just opened: focus on the day shown once it is drawn
    /** @type {Id | null} */
    cardShows = null; // the teacher the card was last opened on
    /** @type {Head | null} */
    @api head = null;
    status = '';
    /** @type {string | string[] | null} */
    focusNext = null; // where focus goes after the next render
    /** @type {DateText | null} */
    asked = null; // the last date asked for, so each is asked for once
    // A cover assigned or removed and a block moved or copied, each sent with its own token and
    // settled only by the answer to it (kvellSaveTracker): { what: 'remove' | 'move' | 'cover' | 'takeOut', ... }.
    /** @type {Saves} */
    saves = NO_SAVES;
    /** @type {Asking | null} */
    removing = NOT_ASKING; // the cover whose Remove is being asked about (kvellAskFirst): { id, question, segKey, date, label, pending }
    /** @type {Drag | null} */
    drag = null; // a block being dragged: { blockId, segKey, pointerId, x, y, dragging, to?, copy?, refused? }
    /** @type {Menu | null} */
    menu = null; // a block chosen: { blockId, segKey, date, mode: null | 'move' | 'copy', form: { weekday, start, end }, errors }
    /** @type {Assigning | null} */
    assigning = null; // Assign as cover open: { date, placeId, start, end, errors }
    /** @type {DayEdit | null} */
    dayEdit = null; // a break or planning time being changed for one day (TEACH-65)
    clickAfterDrag = false; // the click a drop sends is not a choice
    /** @type {Answer | undefined} */
    _saved;

    renderedCallback() {
        const date = this.view.firstUnloaded;
        if (date && date !== this.asked) {
            this.asked = date;
            this.dispatchEvent(new CustomEvent('needdata', { detail: { date } }));
        }
        // The day list shows the day being chosen, whatever the options were before.
        // The template is this component's shadow root, and the selector names the forms' day and place
        // lists, each with its data-value, the value chosen (the casts).
        for (const select of /** @type {NodeListOf<HTMLSelectElement & { dataset: { value: string } }>} */ (/** @type {ShadowRoot} */ (this.template).querySelectorAll('select[data-move-field], select[data-assign-field]'))) {
            if (select.value !== select.dataset.value) select.value = select.dataset.value;
        }
        if (this.focusMonth) {
            this.focusMonth = false;
            // The month is drawn while open (the cast).
            /** @type {HTMLElement & { focusDay(): void } | null} */ (/** @type {ShadowRoot} */ (this.template).querySelector('c-kvell-month'))?.focusDay();
        }
        // TEACH-664: their card beside the week, on this teacher (drawn for a teacher on the list).
        const card = this.card;
        if (card && this.input.teacherId && this.cardShows !== this.input.teacherId) {
            this.cardShows = this.input.teacherId;
            card.open(this.input.teacherId);
        }
        if (this.focusNext) {
            // One selector, or several in order of preference.
            // The template is this component's shadow root, and focusNext names buttons, boxes and headings,
            // each focusable (the casts).
            const target = [this.focusNext].flat().map((selector) => /** @type {HTMLElement | null} */ (/** @type {ShadowRoot} */ (this.template).querySelector(selector))).find(Boolean);
            this.focusNext = null;
            if (target) target.focus();
        }
    }

    @api
    get data() {
        return this.input.data;
    }
    /** @param {Records | undefined} value */
    set data(value) {
        this.change({ data: value });
        if (this.card) this.card.data = value;
        // A chosen block that is no longer in the records can't be moved; say so rather than keep a stale form.
        if (this.menu && !this.blockById(this.menu.blockId)) {
            this.menu = null;
            this.status = 'That block was changed elsewhere, so nothing was moved.';
        }
        // A block being dragged that the records no longer hold: the drag ends and its preview goes, said
        // now, so that pointer moves and drops nothing more (TEACH-40).
        if (this.drag && !this.blockById(this.drag.blockId)) {
            if (this.drag.dragging) this.status = `That block was changed elsewhere, so nothing was ${this.drag.copy ? 'copied' : 'moved'}.`;
            this.drag = null;
        }
    }

    /**
     * The answer to a change this week sent (a cover assigned or removed, a block moved or copied), once it and
     * its reload are done, said in the status; an answer to its card's save goes to the card (TEACH-664).
     */
    @api
    get saved() {
        return this._saved;
    }
    /** @param {Answer | undefined} value nothing until a save is answered */
    set saved(value) {
        this._saved = value;
        // The card answers its own saves (their token); every answer goes to it.
        if (this.card) this.card.saved = value;
        // Every change is sent by send() with one of About's (the cast).
        const { saves, settled } = /** @type {{ saves: Saves, settled: (Settled & About) | null }} */ (settle(this.saves, value));
        if (!settled) return;
        this.saves = saves;
        if (settled.what === 'move') {
            // Settled only by an answer to its token, so there is one (the casts, here and below).
            this.status = /** @type {Answer} */ (value).ok ? settled.done : failedWords(settled.failed, /** @type {Answer} */ (value).error);
            return;
        }
        if (settled.what === 'cover') {
            const { teacher, place, date, start, end } = settled;
            const words = this.input.data?.words;
            if (/** @type {Answer} */ (value).ok) {
                this.status = `${teacher} is now ${word('covering', words)} ${place} on ${longDate(date)}, ${spoken(start, end)}.`;
                if (this.assigning === settled.form) this.closeAssign();
            } else this.status = notSavedWords(`${Word('cover', words)} for ${teacher} in ${place} on ${longDate(date)}`, /** @type {Answer} */ (value).error);
            return;
        }
        if (settled.what === 'takeOut') {
            this.status = takenOutText(settled, /** @type {Answer} */ (value));
            return;
        }
        this.status = coverRemovedText(settled, /** @type {Answer} */ (value), this.input.data?.words);
    }

    @api
    get today() {
        return this.input.today;
    }
    /** @param {DateText | undefined} value */
    set today(value) {
        this.change({ today: value });
        if (this.card) this.card.today = value;
    }

    /** TEACH-60 (D153): a new school year's first day while one is prepared; this screen still works from today. */
    @api from = '';

    /** TEACH-60: said while a new school year is prepared, since changes here start today, not on its first day. */
    get newYearNote() {
        const { today } = this.input;
        return typeof this.from === 'string' && today && this.from > today
            ? `Changes here start today. To change who is where from ${longDate(this.from, today)}, use ${Word('teachers', this.input.data?.words)}.`
            : '';
    }

    @api
    get teacherId() {
        return this.input.teacherId;
    }
    /** @param {Id | undefined} value */
    set teacherId(value) {
        // Another teacher starts again at the week containing today.
        this.assigning = null;
        this.status = '';
        this.saves = NO_SAVES;
        this.removing = NOT_ASKING;
        this.menu = null;
        this.dayEdit = null;
        this.drag = null;
        this.monthOpen = false;
        this.change({ teacherId: value, offset: 0 });
    }

    // ACT-2: drawn again once the rules are back after a stop (heldDay said so meanwhile).
    connectedCallback() {
        this.stopRulesBack = onRulesBack(() => this.change({}));
    }

    disconnectedCallback() {
        this.stopRulesBack?.();
    }

    /** @param {Partial<Input>} changes */
    change(changes) {
        this.input = { ...this.input, ...changes };
        this.view = buildWeek(this.input);
    }

    previousWeek() {
        this.leaveWeek();
        this.change({ offset: this.input.offset - 1 });
    }

    nextWeek() {
        this.leaveWeek();
        this.change({ offset: this.input.offset + 1 });
    }

    /** D216: back to the week containing today; the mark goes, so focus goes to the week's dates, as on Coverage (D194). */
    backToToday() {
        this.leaveWeek();
        this.change({ offset: 0 });
        this.focusNext = '[data-action="choose-date"]';
    }

    /** Another week than today's shows: the mark after the arrow goes back to it (D194). */
    get awayFromToday() {
        return this.input.offset !== 0;
    }

    get monthExpanded() {
        return String(this.monthOpen);
    }

    /** The week's dates, said with what choosing them does. */
    get dateButtonLabel() {
        return `${this.view.weekLabel}. Choose a week`;
    }

    /** As on Coverage (D194): the week's dates open a month with today marked; chosen again, it closes. */
    toggleMonth() {
        this.monthOpen = !this.monthOpen;
        this.focusMonth = this.monthOpen;
    }

    /** Escape in the month: it closes, focus back on the week's dates. */
    closeMonth() {
        this.monthOpen = false;
        this.focusNext = '[data-action="choose-date"]';
    }

    /**
     * A day chosen in the month: the week holding it.
     * @param {CustomEvent<{ value: DateText }>} event
     */
    pickWeek(event) {
        this.monthOpen = false;
        // The month is drawn only on a week shown, which is drawn from today (the cast).
        const today = /** @type {DateText} */ (this.input.today);
        const monday = (/** @type {DateText} */ date) => addDays(date, 1 - weekdayOf(date));
        const days = (Date.parse(`${monday(event.detail.value)}T00:00:00Z`) - Date.parse(`${monday(today)}T00:00:00Z`)) / 86400000;
        this.leaveWeek();
        this.change({ offset: Math.round(days / 7) });
        this.focusNext = '[data-action="choose-date"]';
    }

    /**
     * Focus leaving the week's dates and their month closes the month.
     * @param {FocusEvent} event
     */
    leaveMonth(event) {
        const to = /** @type {Node | null} */ (event.relatedTarget);
        // The handler is on the dates' own wrapper (the cast).
        if (this.monthOpen && !(to && /** @type {HTMLElement} */ (event.currentTarget).contains(to))) this.monthOpen = false;
    }

    /** The bar's card at 900px and wider, the card's own week bar narrower (D216). */
    get weekClass() {
        return this.head ? 'week week_bar kv-enter' : 'week kv-enter';
    }

    // ---------- the bar's heading (D216): the frame's own calls, and what it sends, passed on ----------

    /** @returns {HeadingCard | null} */
    get heading() {
        // The template is this component's shadow root; the heading is drawn at 900px and wider (the casts).
        return /** @type {HeadingCard | null} */ (/** @type {ShadowRoot} */ (this.template).querySelector('c-kvell-heading'));
    }

    @api
    focusSearch() {
        this.heading?.focusSearch();
    }

    @api
    clearSearch() {
        this.heading?.clearSearch();
    }

    @api
    focusTitle() {
        this.heading?.focusTitle();
    }

    @api
    focusLocationButton() {
        this.heading?.focusLocationButton();
    }

    /** @param {CustomEvent} event */
    passChoose(event) {
        this.dispatchEvent(new CustomEvent('choose', { detail: event.detail }));
    }

    passUndo() {
        this.dispatchEvent(new CustomEvent('undo'));
    }

    /** @param {CustomEvent} event */
    passLocation(event) {
        this.dispatchEvent(new CustomEvent('location', { detail: event.detail }));
    }

    passOverview() {
        this.dispatchEvent(new CustomEvent('overview'));
    }

    /** @param {CustomEvent} event */
    passQuery(event) {
        this.dispatchEvent(new CustomEvent('query', { detail: event.detail }));
    }

    // ---------- their card beside the week (TEACH-664) ----------

    /** @returns {TeacherCard | null} */
    get card() {
        // The template is this component's shadow root; the card is drawn for a teacher on the list (the casts).
        return /** @type {TeacherCard | null} */ (/** @type {ShadowRoot} */ (this.template)?.querySelector('c-kvell-teacher-card') ?? null);
    }

    /** The card's save, sent as this screen's, with the card's own token (the frame answers it through saved). */
    /** @param {CustomEvent} event */
    passCardSave(event) {
        event.stopPropagation();
        this.dispatchEvent(new CustomEvent('save', { detail: event.detail }));
    }

    /** @param {CustomEvent} event */
    passNavigate(event) {
        event.stopPropagation();
        this.dispatchEvent(new CustomEvent('navigate', { detail: event.detail }));
    }

    /** Another week: a question, a chosen block or a drag on this one goes. */
    leaveWeek() {
        this.assigning = null;
        this.removing = NOT_ASKING;
        this.menu = null;
        this.dayEdit = null;
        this.drag = null;
    }

    /**
     * The days drawn: the cover being asked about or the block chosen marked as the one chosen (D73),
     * the block being dragged faded where it was, and the preview where it would land (TEACH-40).
     */
    get columns() {
        // A cover's Remove is asked with what askRemoveCover gave it (the cast).
        const chosen = /** @type {Removing | null} */ (this.removing)?.segKey ?? this.menu?.segKey ?? this.dayEdit?.segKey;
        const drag = this.drag?.dragging ? this.drag : null;
        if (!chosen && !drag) return this.view.columns;
        // A cover or block is chosen, or dragged, only on a week shown, which has its columns (the cast).
        return /** @type {Column[]} */ (this.view.columns).map((c) => ({
            ...c,
            // Only a drag with where it goes lands on a day (the cast).
            preview: drag?.to?.date === c.date ? this.previewOf(/** @type {Drag & { to: To }} */ (drag)) : null,
            segments: c.segments.map((s) => {
                if (s.key === chosen) return { ...s, className: `${s.className} kv-selected` };
                if (s.key === drag?.segKey) return { ...s, className: `${s.className} seg_dragging` };
                return s;
            })
        }));
    }

    /**
     * Where a dragged block would land, in words: blue-50 with a blue outline, or why it can't go there.
     * @param {Drag & { to: To }} drag a drag under way, which has where it goes
     * @returns {Preview}
     */
    previewOf(drag) {
        // A block is dragged only on a week shown, which has the hours drawn (the cast).
        const { rangeStart, rangeEnd } = /** @type {{ rangeStart: number, rangeEnd: number }} */ (this.view);
        const from = Math.max(toMinutes(drag.to.start), rangeStart);
        const to = Math.min(toMinutes(drag.to.end), rangeEnd);
        const day = DAY_NAMES[drag.to.weekday];
        const label = drag.refused ? `Can't drop here: ${drag.refused}` : `${drag.copy ? 'Copy' : 'Move'} to ${day}, ${spoken(drag.to.start, drag.to.end)}`;
        return {
            className: `seg seg_preview${drag.refused ? ' seg_refused' : ''}`,
            labelClass: `seg-label kv-on-mark${drag.refused ? ' kv-warning' : ''}`,
            style: `top:${(from - rangeStart) * PX_PER_MINUTE}px;height:${Math.max(to - from, 0) * PX_PER_MINUTE}px`,
            label
        };
    }

    /**
     * @param {Id} id
     * @returns {UsualBlock | undefined}
     */
    blockById(id) {
        return (this.input.data?.usualBlocks ?? []).find((b) => b.id === id);
    }

    /**
     * Block `b` moved or copied to `to` by the usual-schedule rules: refused in words, nothing to do, or the change to send.
     * @param {UsualBlock} b
     * @param {To | MoveValues} to
     * @param {boolean} copy
     */
    plan(b, to, copy) {
        // A block is moved only on a week shown, which is drawn from today (the cast).
        return planChange(this.input.data, /** @type {DateText} */ (this.input.today), { action: copy ? 'copy' : 'move', blockId: b.id, to });
    }

    // ---------- dragging a usual block (TEACH-40 to TEACH-42) ----------

    /** A usual block pressed with a mouse or pen may be dragged; touch keeps the block's Move… and Copy…. */
    /** @param {PointerEvent & { currentTarget: HTMLElement & { dataset: { blockId: Id, segKey: string } } }} event a movable block (data-block-id, data-seg-key) */
    pressBlock(event) {
        this.clickAfterDrag = false;
        if (event.button !== 0 || event.pointerType === 'touch') return;
        const { blockId, segKey } = event.currentTarget.dataset;
        this.drag = { blockId, segKey, pointerId: event.pointerId, x: event.clientX, y: event.clientY, dragging: false };
        event.currentTarget.setPointerCapture?.(event.pointerId);
    }

    /**
     * Past a few pixels it is a drag: up and down moves the time in 5-minute steps, the day under the
     * pointer is the day it goes to, and Ctrl (Cmd on a Mac) held copies instead.
     */
    /** @param {PointerEvent} event */
    dragBlock(event) {
        const drag = this.drag;
        if (!drag || event.pointerId !== drag.pointerId) return;
        if (!drag.dragging && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < DRAG_START_PX) return;
        // A drag starts on its block's segment, drawn only while the block is in the records, and a reload
        // without it ends the drag (set data) (the cast).
        const b = /** @type {UsualBlock} */ (this.blockById(drag.blockId));
        const length = toMinutes(b.end) - toMinutes(b.start);
        const moved = Math.round((event.clientY - drag.y) / PX_PER_MINUTE / SNAP_MINUTES) * SNAP_MINUTES;
        // It stays within the hours drawn, the way a dragged item stays on its board.
        // A block is dragged only on a week shown, which has the hours drawn (the cast).
        const { rangeStart, rangeEnd } = /** @type {{ rangeStart: number, rangeEnd: number }} */ (this.view);
        const start = Math.max(Math.min(toMinutes(b.start) + moved, rangeEnd - length), rangeStart);
        // The template is this component's shadow root, and the selector names the days' columns, each
        // with its data-date (the casts).
        const over = [.../** @type {NodeListOf<HTMLElement & { dataset: { date: DateText } }>} */ (/** @type {ShadowRoot} */ (this.template).querySelectorAll('.column[data-date]'))].find((column) => {
            const box = column.getBoundingClientRect();
            return event.clientX >= box.left && event.clientX < box.right;
        });
        const date = over?.dataset.date ?? drag.to?.date ?? drag.segKey.slice(0, 10);
        const to = { date, weekday: weekdayOf(date), start: toTime(start), end: toTime(start + length) };
        const copy = event.ctrlKey || event.metaKey;
        // Read only once dragging, when the drag has where it goes (the cast).
        const was = /** @type {To} */ (drag.to);
        if (drag.dragging && was.date === to.date && was.start === to.start && drag.copy === copy) return;
        this.drag = { ...drag, dragging: true, to, copy, refused: this.dropRefusal(b, to, copy) };
    }

    /**
     * Why a block can't be dropped at `to` on the week shown (TEACH-41): a day not open on the week
     * (closed, not loaded, can't be worked out), the usual-schedule rules (kvellUsualSchedule), and the
     * hours drawn for that day, so the grey of closed time is never a place to drop.
     */
    /**
     * @param {UsualBlock} b
     * @param {To} to
     * @param {boolean} copy
     * @returns {string}
     */
    dropRefusal(b, to, copy) {
        // A drop goes to a day of the week shown (the day under the pointer, or the block's own), so its
        // column is there, drawn from the records (the casts).
        const column = /** @type {Column} */ (/** @type {Column[]} */ (this.view.columns).find((c) => c.date === to.date));
        if (column.state === 'closed') return closedDaySentence(column.listLabel, /** @type {Records} */ (this.input.data).words);
        if (column.state !== 'open') return `${column.listLabel} isn't loaded yet.`;
        const plan = this.plan(b, to, copy);
        if (!plan.ok) return plan.why;
        // An open day has its hours (the cast).
        const { open, close } = /** @type {Hours} */ (column.hours);
        if (toMinutes(to.start) < toMinutes(open) || toMinutes(to.end) > toMinutes(close)) {
            return `That's outside the hours on ${column.listLabel}, ${spoken(open, close)}.`;
        }
        return '';
    }

    /**
     * Dropped: saved at once as one change (TEACH-42), or refused in words with nothing sent (TEACH-41).
     * @param {PointerEvent} event
     */
    dropBlock(event) {
        const drag = this.drag;
        if (!drag || event.pointerId !== drag.pointerId) return;
        this.drag = null;
        if (!drag.dragging) return; // a press without a drag is a click: the block's actions open
        this.clickAfterDrag = true;
        const verb = drag.copy ? 'copied' : 'moved';
        if (drag.refused) {
            this.status = `${drag.refused} Nothing was ${verb}.`;
            return;
        }
        // A reload without its block ends the drag (set data), so the block is in the records; once dragging
        // it has where it goes and whether it copies (the casts).
        this.save(/** @type {UsualBlock} */ (this.blockById(drag.blockId)), /** @type {To} */ (drag.to), /** @type {boolean} */ (drag.copy), null); // a pointer drop leaves focus where it is
    }

    /** Pointer lost (cancelled, or its capture lost), or Escape while dragging: nothing is moved. */
    cancelDrag() {
        this.drag = null;
    }

    /** @param {KeyboardEvent} event */
    blockKey(event) {
        if (event.key === 'Escape' && this.drag) {
            event.stopPropagation();
            this.cancelDrag();
        }
    }

    /**
     * One change through the door, with its own token, said in words now and settled by its answer.
     * @param {UsualBlock} b
     * @param {To | MoveValues} to
     * @param {boolean} copy
     * @param {string | string[] | null} focus
     */
    save(b, to, copy, focus) {
        const moved = this.plan(b, to, copy);
        this.menu = null;
        this.focusNext = focus;
        if (!moved.ok) {
            // Checked before it is sent (dropRefusal, saveMove), so only records changed meanwhile reach here.
            this.status = `${moved.why} Nothing was ${copy ? 'copied' : 'moved'}.`;
            return;
        }
        if (!moved.change) {
            this.status = moved.said;
            return;
        }
        this.status = moved.said;
        // A plan with a change to send says what it did and how it failed (the casts).
        this.send({ ...moved.change, how: copy ? 'copy' : 'move' }, { what: 'move', done: /** @type {string} */ (moved.done), failed: /** @type {string} */ (moved.failed) });
    }

    // ---------- a block's Move… and Copy… (TEACH-43), the route without dragging ----------

    /** Choosing a usual block (a click or Enter) shades it and offers Move… and Copy… above the week. */
    /** @param {{ currentTarget: { dataset: { blockId: Id, segKey: string } } }} event a movable block (data-block-id, data-seg-key) */
    chooseBlock(event) {
        if (this.clickAfterDrag) {
            this.clickAfterDrag = false;
            return;
        }
        const { blockId, segKey } = event.currentTarget.dataset;
        // Chosen on its segment, drawn only while the block is in the records (the cast).
        const b = /** @type {UsualBlock} */ (this.blockById(blockId));
        this.removing = NOT_ASKING;
        this.assigning = null;
        this.dayEdit = null;
        this.status = '';
        this.menu = { blockId, segKey, mode: null, form: { weekday: String(b.weekday), start: b.start, end: b.end }, errors: {} };
        // A block that can't be moved (TEACH-65: a break on chosen dates) offers its day's changes only.
        this.focusNext = ['[data-action="block-move"]', '[data-action="block-day-times"]'];
    }

    /** What the block's actions and its form show. */
    get menuView() {
        const menu = this.menu;
        if (!menu) return null;
        // A block's menu is open only on a week shown, from the records; one whose block goes is closed
        // when the records arrive (set data) (the casts).
        const data = /** @type {Records} */ (this.input.data);
        const b = /** @type {UsualBlock} */ (this.blockById(menu.blockId));
        const what = blockWhat(b, data);
        const day = DAY_NAMES[Number(b.weekday)];
        const form = menu.mode ? moveForm({ ...b, weekday: menu.form.weekday, mode: menu.mode }, data, openWeekdays(data.center)) : null;
        /** @type {(field: keyof MoveErrors) => string} */
        const error = (field) => menu.errors[field] ?? '';
        const date = menu.segKey.slice(0, 10);
        return {
            movable: canMove(b, /** @type {DateText} */ (this.input.today)),
            // TEACH-65: a break or planning time on today or a later day can be changed for that day only.
            dayOnly: (b.kind === 'break' || b.kind === 'planning') && date >= /** @type {DateText} */ (this.input.today),
            dayTimesLabel: `Change ${word(b.kind === 'planning' ? 'planning' : 'break', data.words)} for ${longDate(date)} only`,
            daySkipLabel: `Skip ${word(b.kind === 'planning' ? 'planning' : 'break', data.words)} on ${longDate(date)}`,
            label: `${what}, ${day}`,
            question: `${what}, ${day}, ${spoken(b.start, b.end)}`,
            moveLabel: `Move ${what}, ${day}`,
            closeLabel: `Close ${what}, ${day}`,
            copyLabel: `Copy ${what}, ${day}`,
            form: form && {
                ...form,
                values: menu.form,
                weekdayError: error('weekday'),
                weekdayInvalid: String(Boolean(error('weekday'))),
                timesError: error('times'),
                timesInvalid: String(Boolean(error('times')))
            }
        };
    }

    /**
     * Move… or Copy…: the same small form, the day and times only, with the block's own as they are.
     * @param {{ currentTarget: { dataset: { action: string } } }} event Move… or Copy… (data-action)
     */
    chooseMode(event) {
        // Move… and Copy… are shown only in a block's menu (the cast).
        this.menu = { .../** @type {Menu} */ (this.menu), mode: event.currentTarget.dataset.action === 'block-copy' ? 'copy' : 'move', errors: {} };
        this.focusNext = '[data-move-field="weekday"]';
    }

    /**
     * A field changed: its error goes (start and end share one).
     * @param {{ target: { dataset: { moveField: keyof MoveValues }, value: string } }} event a field of the form (data-move-field)
     */
    editMove(event) {
        const field = event.target.dataset.moveField;
        // The form's fields are shown only in a block's menu (the casts).
        const errors = { .../** @type {Menu} */ (this.menu).errors };
        delete errors[field === 'weekday' ? 'weekday' : 'times'];
        this.menu = { .../** @type {Menu} */ (this.menu), form: { .../** @type {Menu} */ (this.menu).form, [field]: event.target.value }, errors };
    }

    /** The form's Save: refused in words by its field (TEACH-41), or sent as one change (TEACH-42). */
    saveMove() {
        // Save is shown only in a block's menu, closed when its block goes (the casts).
        const { blockId, segKey, mode, form } = /** @type {Menu} */ (this.menu);
        const b = /** @type {UsualBlock} */ (this.blockById(blockId));
        const copy = mode === 'copy';
        const plan = this.plan(b, form, copy);
        if (!plan.ok) {
            // Still in the block's menu (the cast).
            this.menu = { .../** @type {Menu} */ (this.menu), errors: plan.errors };
            this.focusNext = '[data-move-field][aria-invalid="true"]';
            return;
        }
        // Focus goes back to the block's place on the week (the moved block arrives with the reload).
        this.save(b, form, copy, [`[data-seg-key="${segKey}"]`, `.day-head[data-date="${segKey.slice(0, 10)}"]`]);
    }

    /** Close, Cancel or Escape: nothing is sent, and focus goes back to the block. */
    closeMenu() {
        // Close and Cancel are shown only in a block's menu (the cast).
        this.focusNext = `[data-seg-key="${/** @type {Menu} */ (this.menu).segKey}"]`;
        this.menu = null;
    }

    /** @param {KeyboardEvent} event */
    menuKey(event) {
        if (event.key === 'Escape') this.closeMenu();
    }

    // ---------- a break or planning time for one day only (TEACH-65, TEACH-66; D195, R43) ----------

    /**
     * The one-day change already saved for this teacher's break or planning time at these usual times on a date.
     * @param {DateText} date
     * @param {string} kind
     * @param {TimeText | null} usualStart
     * @param {TimeText | null} usualEnd
     * @returns {DayChange | undefined}
     */
    dayChangeFor(date, kind, usualStart, usualEnd) {
        return (this.input.data?.dayChanges ?? []).find((d) => d.teacherId === this.input.teacherId && d.date === date && d.kind === kind
            && (d.usualStart ?? null) === usualStart && (d.usualEnd ?? null) === usualEnd);
    }

    /**
     * From a usual block's menu: what is changed for its day.
     * @returns {DayEdit}
     */
    dayEditFromMenu() {
        // Offered only in a break or planning block's menu, closed when its block goes (the casts).
        const { blockId, segKey } = /** @type {Menu} */ (this.menu);
        const b = /** @type {UsualBlock} */ (this.blockById(blockId));
        const date = segKey.slice(0, 10);
        const kind = /** @type {string} */ (b.kind);
        const held = this.dayChangeFor(date, kind, b.start, b.end);
        return { segKey, date, kind, usualStart: b.start, usualEnd: b.end, id: held?.id ?? null, mode: null, form: { start: b.start, end: b.end }, error: '' };
    }

    /** "Change for this day only…" in a block's menu: its times for that day. */
    dayTimesFromMenu() {
        this.dayEdit = { ...this.dayEditFromMenu(), mode: 'times' };
        this.menu = null;
        this.focusNext = '[data-day-field="start"]';
    }

    /** "Skip for this day" in a block's menu: saved at once; Undo takes it back. */
    daySkipFromMenu() {
        const edit = this.dayEditFromMenu();
        this.menu = null;
        this.saveDay(edit, null, null);
    }

    /**
     * A break or planning time already changed for its day, chosen: its own menu.
     * @param {{ currentTarget: { dataset: { dayChangeId: Id, segKey: string } } }} event (data-day-change-id, data-seg-key)
     */
    chooseDayChange(event) {
        const { dayChangeId, segKey } = event.currentTarget.dataset;
        const d = (this.input.data?.dayChanges ?? []).find((x) => x.id === dayChangeId);
        if (!d) return;
        this.removing = NOT_ASKING;
        this.assigning = null;
        this.menu = null;
        this.status = '';
        const times = { start: /** @type {TimeText} */ (d.start), end: /** @type {TimeText} */ (d.end) };
        this.dayEdit = { segKey, date: d.date, kind: d.kind, usualStart: d.usualStart ?? null, usualEnd: d.usualEnd ?? null, id: d.id, mode: null, form: times, error: '' };
        this.focusNext = '[data-action="day-times"]';
    }

    /** What the one-day menu and its form show. */
    get dayView() {
        const edit = this.dayEdit;
        if (!edit) return null;
        const words = this.input.data?.words;
        const away = word(edit.kind === 'planning' ? 'planning' : 'break', words);
        const day = longDate(edit.date);
        const usual = edit.usualStart && edit.usualEnd ? `, usually ${spoken(edit.usualStart, edit.usualEnd)}` : '';
        return {
            label: `${Word(edit.kind === 'planning' ? 'planning' : 'break', words)}, ${day}`,
            question: `${Word(edit.kind === 'planning' ? 'planning' : 'break', words)} on ${day}, ${spoken(edit.form.start, edit.form.end)}, for this day only${usual}.`,
            closeLabel: `Close ${away}, ${day}`,
            timesLabel: `Change ${away} for ${day} only`,
            // A skip keeps the usual times it names; one added for the day is removed instead.
            skipText: edit.usualStart ? 'Skip for this day' : 'Remove',
            skipLabel: edit.usualStart ? `Skip ${away} on ${day}` : `Remove the ${away} added on ${day}`,
            canGoBack: Boolean(edit.usualStart && edit.id),
            backLabel: `Put ${away} on ${day} back to usual`,
            form: edit.mode === 'times' && {
                title: `${Word(edit.kind === 'planning' ? 'planning' : 'break', words)} on ${day} only`,
                values: edit.form,
                error: edit.error,
                invalid: String(Boolean(edit.error)),
                saveLabel: `Save for ${shortDate(edit.date)}`
            }
        };
    }

    /** "Change for this day only…" on a break already changed for its day. */
    dayTimes() {
        // Shown only in the one-day menu (the cast).
        this.dayEdit = { .../** @type {DayEdit} */ (this.dayEdit), mode: 'times', error: '' };
        this.focusNext = '[data-day-field="start"]';
    }

    /**
     * A time typed in the one-day form: its error goes.
     * @param {{ target: { dataset: { dayField: 'start' | 'end' }, value: string } }} event (data-day-field)
     */
    editDay(event) {
        // The form is shown only while a day is edited (the casts).
        const edit = /** @type {DayEdit} */ (this.dayEdit);
        this.dayEdit = { ...edit, form: { ...edit.form, [event.target.dataset.dayField]: event.target.value }, error: '' };
    }

    /** The form's Save: times refused in words (R11), else sent for that day only. */
    saveDayTimes() {
        // Save is shown only in the one-day form (the cast).
        const edit = /** @type {DayEdit} */ (this.dayEdit);
        const { start, end } = edit.form;
        const refused = !start || !end ? 'notATime' : checkTimes(start, end);
        if (refused) {
            this.dayEdit = { ...edit, error: refused === 'notOnFiveMinutes' ? 'Use times on 5-minute marks.' : refused === 'endNotAfterStart' ? 'The end must be after the start.' : 'Enter a start and an end.' };
            this.focusNext = '[data-day-field="start"]';
            return;
        }
        this.saveDay(edit, start, end);
    }

    /** "Skip for this day" (or Remove, for one added for the day) on a break already changed for its day. */
    daySkip() {
        // Shown only in the one-day menu (the cast).
        this.saveDay(/** @type {DayEdit} */ (this.dayEdit), null, null);
    }

    /** "Back to usual": the one-day change removed. */
    dayBack() {
        // Shown only in the one-day menu, for a saved change (the casts).
        const edit = /** @type {DayEdit} */ (this.dayEdit);
        this.dayEdit = null;
        this.sendDayRemove(/** @type {Id} */ (edit.id), edit.kind, edit.date);
    }

    /**
     * TEACH-66: "Back to usual" on a one-day change listed under the week.
     * @param {{ currentTarget: { dataset: { dayChangeId: Id } } }} event (data-day-change-id)
     */
    backToUsual(event) {
        const d = (this.input.data?.dayChanges ?? []).find((x) => x.id === event.currentTarget.dataset.dayChangeId);
        if (d) this.sendDayRemove(d.id, d.kind, d.date);
    }

    /**
     * @param {Id} id
     * @param {string} kind
     * @param {DateText} date
     */
    sendDayRemove(id, kind, date) {
        const away = word(kind === 'planning' ? 'planning' : 'break', this.input.data?.words);
        this.focusNext = `.day-head[data-date="${date}"]`;
        this.status = `Putting ${this.view.name}'s ${away} back to usual.`;
        this.send({ type: 'removeRecord', kind: 'dayChange', id }, { what: 'move', done: `${this.view.name}'s ${away} on ${longDate(date)} is back to usual.`, failed: `${away} on ${longDate(date)}` });
    }

    /**
     * One day's break or planning time saved: new times, or skipped (null times). One added for the day
     * (no usual times) and skipped is removed. The usual week is never touched (R43).
     * @param {DayEdit} edit
     * @param {TimeText | null} start
     * @param {TimeText | null} end
     */
    saveDay(edit, start, end) {
        const words = this.input.data?.words;
        const away = word(edit.kind === 'planning' ? 'planning' : 'break', words);
        const day = longDate(edit.date);
        this.dayEdit = null;
        this.focusNext = `.day-head[data-date="${edit.date}"]`;
        if (!start && !edit.usualStart) {
            if (edit.id) this.sendDayRemove(edit.id, edit.kind, edit.date);
            return;
        }
        // The usual times again: nothing to keep for the day.
        if (start && start === edit.usualStart && end === edit.usualEnd) {
            if (edit.id) this.sendDayRemove(edit.id, edit.kind, edit.date);
            else this.status = `That is the usual time of ${this.view.name}'s ${away}.`;
            return;
        }
        const record = {
            ...(edit.id ? { id: edit.id } : {}),
            teacherId: this.input.teacherId, date: edit.date, kind: edit.kind, usualStart: edit.usualStart, usualEnd: edit.usualEnd, start, end
        };
        const done = start && end ? `${this.view.name}'s ${away} on ${day} is now ${spoken(start, end)}, for that day only.` : `${this.view.name} skips their ${away} on ${day}.`;
        this.status = start ? `Changing ${this.view.name}'s ${away}.` : `Skipping ${this.view.name}'s ${away}.`;
        this.send({ type: 'saveRecord', kind: 'dayChange', record }, { what: 'move', done, failed: `${away} on ${day}` });
    }

    /** Close, Cancel or Escape in the one-day menu: nothing is sent, and focus goes back to the block. */
    closeDay() {
        // Shown only while a day is edited (the cast).
        this.focusNext = `[data-seg-key="${/** @type {DayEdit} */ (this.dayEdit).segKey}"]`;
        this.dayEdit = null;
    }

    /** @param {KeyboardEvent} event */
    dayKey(event) {
        if (event.key === 'Escape') this.closeDay();
    }

    /**
     * A cover block chosen: Remove asks first, above the week (ACT-18).
     * @param {{ currentTarget: { dataset: { coverId: Id, segKey: string } } }} event a cover block (data-cover-id, data-seg-key)
     */
    askRemoveCover(event) {
        const { coverId, segKey } = event.currentTarget.dataset;
        // A cover block is drawn only on a week shown, from the records (the cast).
        const data = /** @type {Records} */ (this.input.data);
        const cover = (data.covers ?? []).find((c) => c.id === coverId);
        if (!cover) return;
        const words = data.words;
        const room = placeName(data, coverPlaceId(cover));
        const day = longDate(cover.date);
        const what = word('cover', words);
        this.menu = null;
        this.dayEdit = null;
        this.assigning = null;
        // ACT-77 (D163): a stand-in's cover takes that person out of the teacher's place for the day, on any date.
        if (cover.standsInFor) {
            const { label, question } = takeOutWords(data, cover);
            this.removing = ask(coverId, question, {
                segKey,
                date: cover.date,
                label,
                button: 'Take out',
                takeOut: cover,
                // A week shown has the teacher's name (the cast, here and below).
                pending: { teacher: /** @type {string} */ (this.view.name), absent: (data.teachers ?? []).find((t) => t.id === cover.standsInFor)?.name?.trim() || NO_NAME, on: ` on ${day}` }
            });
            this.status = '';
            this.focusNext = '[data-action="cover-remove"]';
            return;
        }
        this.removing = ask(coverId, `Remove this ${what}? ${this.view.name} ${word('covering', words)} ${room}, ${day}, ${spoken(cover.start, cover.end)}.`, {
            segKey,
            date: cover.date,
            label: `Remove this ${what}`,
            button: 'Remove',
            pending: { teacher: /** @type {string} */ (this.view.name), room, on: ` on ${day}`, start: cover.start, end: cover.end }
        });
        this.status = '';
        this.focusNext = '[data-action="cover-remove"]';
    }

    /** Keep sends nothing, and focus goes back to the cover block. */
    keepCover() {
        // Keep is shown only while a cover's Remove is asked, with what askRemoveCover gave it (the cast).
        this.focusNext = `[data-seg-key="${/** @type {Removing} */ (this.removing).segKey}"]`;
        this.removing = NOT_ASKING;
    }

    /**
     * Escape on the Remove question answers Keep.
     * @param {KeyboardEvent} event
     */
    coverKey(event) {
        if (escapeKeeps(event)) this.keepCover();
    }

    /**
     * Remove answered: sent with a token and settled on its own answer, "Removed: …" or the refusal
     * in Salesforce's words. The block goes with the reload, so focus goes to its day's heading.
     */
    removeCover() {
        // Remove is shown only while a cover's Remove is asked, with what askRemoveCover gave it (the cast).
        const { id: coverId, date, pending, takeOut } = /** @type {Removing} */ (this.removing);
        this.removing = NOT_ASKING;
        if (takeOut) {
            this.status = `Taking ${pending.teacher} out of ${pending.absent}'s place.`;
            this.focusNext = `.day-head[data-date="${date}"]`;
            // A stand-in's cover is asked about with who is taken out of whose place (the cast).
            this.send(takeOutChange(this.input.data, takeOut), { what: 'takeOut', .../** @type {TakeOutPending} */ (pending) });
            return;
        }
        this.status = `Removing ${pending.teacher}'s ${word('cover', this.input.data?.words)}.`;
        this.focusNext = `.day-head[data-date="${date}"]`;
        // Any other cover is asked about with its teacher, place and times (the cast).
        this.send({ type: 'removeRecord', kind: 'cover', id: coverId }, { what: 'remove', .../** @type {RemovePending} */ (pending) });
    }

    /**
     * A change sent with a token of its own (kvellSaveTracker), settled only by the answer to it (`saved`).
     * @param {object} change
     * @param {About} about
     */
    send(change, about) {
        const out = track(this.saves, change, about, 'teacher-week');
        this.saves = out.saves;
        this.dispatchEvent(new CustomEvent('save', { detail: { change: out.change } }));
    }

    // ---------- Assign as cover (TEACH-21) ----------

    /** The days it may be for: the days of the week shown that are open and loaded. */
    get coverDays() {
        return (this.view.columns ?? []).filter((c) => c.state === 'open');
    }

    get canAssign() {
        return Boolean(this.view.canRecordAbsence && this.coverDays.length);
    }

    openAssign() {
        // Already open: the button goes to it, and keeps what was filled in.
        if (this.assigning) {
            // The template is this component's shadow root, and the form open has its day list (the casts).
            /** @type {HTMLElement} */ (/** @type {ShadowRoot} */ (this.template).querySelector('[data-assign-field="date"]')).focus();
            return;
        }
        this.menu = null;
        this.dayEdit = null;
        this.removing = NOT_ASKING;
        this.status = '';
        const days = this.coverDays;
        const day = days.find((c) => c.isToday) ?? days[0];
        this.assigning = { date: day.date, placeId: '', start: '', end: '', errors: {} };
        this.focusNext = '[data-assign-field="date"]';
    }

    closeAssign() {
        this.assigning = null;
        this.focusNext = '[data-action="assign"]';
    }

    /** @param {KeyboardEvent} event */
    assignKey(event) {
        if (escapeKeeps(event)) this.closeAssign();
    }

    /**
     * A field changed: its error goes (start and end share one).
     * @param {{ target: { dataset: { assignField: 'date' | 'placeId' | 'start' | 'end' }, value: string } }} event a field of the form (data-assign-field)
     */
    editAssign(event) {
        const field = event.target.dataset.assignField;
        // The form's fields are shown only while it is open (the cast, here and below).
        const errors = { .../** @type {Assigning} */ (this.assigning).errors };
        delete errors[field === 'start' || field === 'end' ? 'times' : field];
        // A time box gives seconds in some browsers; Kvell's times are "HH:MM".
        const value = field === 'start' || field === 'end' ? event.target.value.slice(0, 5) : event.target.value;
        this.assigning = { .../** @type {Assigning} */ (this.assigning), [field]: value, errors };
    }

    /** Where a cover may be on `date`: the rooms open that day and the special programs running, in the order every screen shows them. */
    /**
     * @param {DateText} date
     * @returns {{ id: Id, name: string }[]}
     */
    placesOn(date) {
        const data = this.input.data;
        const { plan } = heldDay(data, date);
        return inPlaceOrder((plan?.rooms ?? []).filter((r) => r.hours), placesById(data)).map((r) => ({ id: r.roomId, name: placeName(data, r.roomId) }));
    }

    /**
     * Why the form can't be assigned yet, by field; {} when it can.
     * @returns {AssignErrors}
     */
    assignErrors() {
        // Asked only from Assign, shown while the form is open (the cast).
        const { date, placeId, start, end } = /** @type {Assigning} */ (this.assigning);
        /** @type {AssignErrors} */
        const errors = {};
        if (!this.coverDays.some((c) => c.date === date)) errors.date = 'Choose a day.';
        else if (!placeId || !this.placesOn(date).some((p) => p.id === placeId)) errors.placeId = `Choose ${aWord('room', this.input.data?.words)}.`;
        const refused = checkTimes(start, end);
        // Every refusal checkTimes gives has its words (the cast).
        if (refused) errors.times = /** @type {string} */ (timeWords(refused));
        return errors;
    }

    /** What the form shows, with the facts for what is chosen: where they are then, and what it would take or do (D23, R14). */
    get assignView() {
        const form = this.assigning;
        if (!form || !this.view.canRecordAbsence) return null;
        // Assign as cover is offered only on a week shown, from the records (the cast).
        const data = /** @type {Records} */ (this.input.data);
        const words = data.words;
        /** @type {(field: keyof AssignErrors) => string} */
        const error = (field) => form.errors[field] ?? '';
        /** @type {(value: string, label: string, chosen: string) => { key: string, value: string, label: string, selected: boolean }} */
        const option = (value, label, chosen) => ({ key: value || 'none', value, label, selected: value === chosen });
        /** @type {string[]} */
        let facts = [];
        /** @type {string[]} */
        let warnings = [];
        const cover = this.coverDays.some((c) => c.date === form.date) ? coverFor(data, form.date, form.placeId, form.start, form.end) : null;
        if (cover && !cover.refused) {
            const mine = cover.options.filter((o) => o.teacherId === this.input.teacherId);
            const [{ options: [o] } = { options: [] }] = groupCoverOptions(mine);
            if (o) {
                /** @type {(id: Id | null | undefined) => string} */
                const name = (id) => placeName(data, id);
                const here = word(placesById(data).get(form.placeId)?.kind === 'program' ? 'program' : 'room', words);
                facts = factLines(o.facts, o.partial, words, { name, here });
                warnings = [
                    ...lostTimes(o.facts, words).map((l) => `${l.text}${l.when}${l.after}`),
                    ...o.effects.map((e) => effectText(e, words, name)).map((e) => `${e.text}${e.when}`),
                    absentText(o.facts, words)
                ].filter(Boolean);
            }
        }
        return {
            title: this.assignLabel,
            days: this.coverDays.map((c) => option(c.date, c.listLabel, form.date)),
            places: [option('', `Choose ${aWord('room', words)}`, form.placeId), ...this.placesOn(form.date).map((p) => option(p.id, p.name, form.placeId))],
            placeLabel: Word('room', words),
            values: form,
            dateError: error('date'),
            dateInvalid: String(Boolean(error('date'))),
            placeError: error('placeId'),
            placeInvalid: String(Boolean(error('placeId'))),
            timesError: error('times'),
            timesInvalid: String(Boolean(error('times'))),
            facts: facts.map((text, i) => ({ key: `f${i}`, text })),
            warnings: warnings.map((text, i) => ({ key: `w${i}`, text })),
            saveLabel: `Assign ${word('cover', words)}`,
            busy: String(waiting(this.saves, { what: 'cover' }))
        };
    }

    get assignLabel() {
        return `Assign ${word('cover', this.input.data?.words)}`; // One name for the action everywhere (SHOW-182)
    }

    /** Assign: refused in words by its field, or sent with its own token; the form closes once it has saved. */
    assign() {
        if (waiting(this.saves, { what: 'cover' })) return;
        const errors = this.assignErrors();
        if (Object.keys(errors).length) {
            // Assign is shown only while the form is open (the cast, here and below).
            this.assigning = { .../** @type {Assigning} */ (this.assigning), errors };
            this.focusNext = '[data-assign-field][aria-invalid="true"]';
            return;
        }
        const data = this.input.data;
        const { teacherId } = this.input;
        const { date, placeId, start, end } = /** @type {Assigning} */ (this.assigning);
        this.status = 'Saving…';
        this.send(
            { type: 'addCover', cover: { teacherId, date, start, end, ...coverPlaceFields(data, placeId) } },
            // A week shown has the teacher's name (the cast).
            { what: 'cover', teacher: /** @type {string} */ (this.view.name), place: placeName(data, placeId), date, start, end, form: /** @type {Assigning} */ (this.assigning) }
        );
    }

    // ---------- their messages (TEACH-22) ----------

    /**
     * Their messages about a day of the week shown; one about no day shows with the week it was sent
     * in, or with this week while it waits. Never an absence reason (D25): the subject alone.
     */
    get messages() {
        const { data, teacherId, today, offset } = this.input;
        const words = data?.words;
        // Their messages are shown only on a week shown, which is drawn from today (the casts).
        const first = addDays(/** @type {DateText} */ (today), 1 - weekdayOf(/** @type {DateText} */ (today)) + 7 * offset);
        /** @type {(date: DateText | null | undefined) => boolean} */
        // Boolean(date) checked there is one (it doesn't narrow) (the casts).
        const inWeek = (date) => Boolean(date) && /** @type {DateText} */ (date) >= first && /** @type {DateText} */ (date) <= addDays(first, 6);
        /**
         * Looked up by a message's status, a restricted picklist (draft, sent, failed, discarded), so never
         * by a name every object has.
         * @type {Readonly<Record<string, string>>}
         */
        const tags = { draft: 'Waiting', sent: 'Sent', failed: 'Failed' };
        // Asked only of the records' messages, so there are records, and a week shown has today (the casts).
        /** @type {(m: Message) => DateText} */
        const about = (m) => m.date ?? (m.status === 'draft' ? /** @type {DateText} */ (today) : sentOn(m.sentAt, /** @type {Records} */ (data).center?.timeZone));
        return (data?.messages ?? [])
            // A message with no status finds no tag, as one with a status Kvell doesn't list (the cast).
            .filter((m) => m.teacherId === teacherId && tags[/** @type {string} */ (m.status)] && inWeek(about(m)))
            .sort((a, b) => about(a).localeCompare(about(b)) || a.id.localeCompare(b.id))
            .map((m) => ({
                id: m.id,
                subject: m.subject?.trim() || Word('message', words),
                about: m.date ? longDate(m.date) : 'No date',
                // Kept above only with a tag (the cast).
                tag: tags[/** @type {string} */ (m.status)],
                tagClass: m.status === 'failed' ? 'kv-tag kv-tag_problem' : 'kv-tag'
            }));
    }

    get hasDayChanges() {
        return Boolean(this.view.dayChanges?.length);
    }

    get hasMessages() {
        return this.messages.length > 0;
    }

    get messagesTitle() {
        return Word('messages', this.input.data?.words);
    }

    /** @param {{ currentTarget: { dataset: { messageId: Id } } }} event a message (data-message-id) */
    openMessage(event) {
        this.dispatchEvent(new CustomEvent('navigate', { detail: { screen: 'tosend', messageId: event.currentTarget.dataset.messageId } }));
    }

    recordAbsence() {
        this.dispatchEvent(new CustomEvent('navigate', { detail: { screen: 'leave', teacherId: this.input.teacherId } }));
    }

    /** Back to the Teachers screen, with this teacher chosen when they are on the list. */
    backToTeachers() {
        const detail = this.view.unknown ? { screen: 'teachers' } : { screen: 'teachers', teacherId: this.input.teacherId };
        this.dispatchEvent(new CustomEvent('navigate', { detail }));
    }

    /** @param {{ currentTarget: { dataset: { date: DateText } } }} event a day's heading (data-date) */
    openDay(event) {
        this.dispatchEvent(new CustomEvent('openday', { detail: { date: event.currentTarget.dataset.date } }));
    }
}

/**
 * The day a message went, on the center's clock; '' when that can't be told.
 * @param {string | null | undefined} sentAt
 * @param {string | null | undefined} timeZone
 * @returns {DateText}
 */
function sentOn(sentAt, timeZone) {
    // A message not sent has no time, which reads as NaN, said as '' below (the cast).
    const at = Date.parse(/** @type {string} */ (sentAt));
    if (Number.isNaN(at)) return '';
    try {
        return todayIn(timeZone, at);
    } catch {
        return todayIn(undefined, at);
    }
}

/**
 * @param {{ name?: string } | null | undefined} record
 * @returns {string}
 */
function nameOf(record) {
    return record?.name?.trim() || NO_NAME;
}

/**
 * Where the teacher is in one stretch, shown and said in the center's words, as every screen says it (kvellWhere).
 * @param {Seg} seg
 * @param {CenterWords} words
 * @param {Map<Id, Place>} roomsById
 * @param {readonly { id: Id, name?: string | null }[]} [meetings] R44: a meeting is named by its own name
 */
function placeOf(seg, words, roomsById, meetings = []) {
    // TEACH-54: time in a special program is named for it, and said to be one.
    // whereWords only reads the stretch; a place with no id finds nothing in the map (the casts).
    return whereWords(/** @type {Where} */ (seg), words, {
        name: (id) => nameOf(roomsById.get(/** @type {Id} */ (id))), isProgram: (id) => roomsById.get(/** @type {Id} */ (id))?.kind === 'program',
        meeting: (id) => meetings.find((m) => m.id === id)?.name ?? ''
    });
}

/**
 * The usual block a stretch of the teacher's day comes from: theirs, repeating onto that date (R36),
 * of the stretch's kind (and room), holding the stretch's start; null for a cover, an
 * absence, a double-booking or time in no block.
 * @param {Seg} seg
 * @param {Records} data
 * @param {Id | undefined} teacherId
 * @param {DateText} date
 * @returns {UsualBlock | null}
 */
function usualBlockOf(seg, data, teacherId, date) {
    // R43: a break or planning time changed for the day is that change's, not a usual block's.
    if (seg.coverId || seg.dayChangeId || !USUAL_PLACES.includes(seg.place)) return null;
    const at = toMinutes(seg.start);
    return (data.usualBlocks ?? []).find((b) => b.teacherId === teacherId && b.kind === seg.place
        && (seg.place !== 'room' || b.roomId === seg.roomId) && blockAppliesOn(b, date, data.center)
        && !checkTimes(b.start, b.end) && toMinutes(b.start) <= at && at < toMinutes(b.end)) ?? null;
}

/**
 * A problem the coverage rules found for this teacher, in the center's words; null for any other kind.
 * @param {(Problem | Frozen<Problem>) & ProblemNames} p
 * @param {Records} data
 * @param {CenterWords} words
 * @param {Map<Id, Place>} roomsById
 * @returns {string | null}
 */
function problemText(p, data, words, roomsById) {
    const schedule = word('usualSchedule', words);
    // R39 (TEACH-64): an absence with only one of its two times, said on the day it counts.
    if (p.kind === 'oneTimeAbsence') return `${oneTimeAbsenceText(p, words)} Confirm or fix its times in ${Word('timeOff', words)}.`;
    if (p.kind === 'inactiveTeacher') return p.coverId ? `Inactive, so their ${word('cover', words)} doesn't count.` : `Inactive, so their ${schedule} doesn't count.`;
    // SHOW-130: a cover naming a special program on a day it doesn't run, or naming a room too, staffs nothing.
    if (p.kind === 'programNotRunning' || p.kind === 'twoPlaces') {
        const cover = (data.covers ?? []).find((c) => c.id === (p.coverId ?? p.recordId));
        // A cover not found, or naming no program or room, finds nothing in the map (the casts).
        const program = nameOf(roomsById.get(/** @type {Id} */ (cover?.programId)));
        return p.kind === 'twoPlaces'
            ? `Their ${word('cover', words)} names both ${nameOf(roomsById.get(/** @type {Id} */ (cover?.roomId)))} and ${program}, so it doesn't count.`
            : `Their ${word('cover', words)} in ${program} doesn't count: the ${word('program', words)} doesn't run that day.`;
    }
    // TEACH-62 (D163): a block once set to every 2, 3 or 4 weeks counts on no day until it is changed.
    if (p.kind === 'badRepeat') {
        // The rules found the block the problem names in the records (the cast).
        const block = /** @type {UsualBlock} */ ((data.usualBlocks ?? []).find((b) => b.id === p.recordId));
        const every = everyFewWeeks(block);
        return every ? `A block of their ${schedule} repeats every ${every} weeks, which Kvell no longer does, so it isn't counted. Change it to every week or chosen dates in ${Word('teachers', words)}.` : null;
    }
    // R45 (D197): a block in a week the center's cycle doesn't have counts on no day until it is changed.
    if (p.kind === 'badWeeks') return `A block of their ${schedule} is in a week the center's schedules don't have, so it isn't counted. Change its weeks in ${Word('teachers', words)}.`;
    // R44 (D195): a cover during one of their meetings puts them in two places.
    if (p.kind === 'coverOverMeeting') {
        const name = (data.meetings ?? []).find((m) => m.id === p.meetingId)?.name?.trim();
        return `Their ${word('cover', words)} is during ${name ? `"${name}"` : aWord('meeting', words)}, so they'd be in two places at once.`;
    }
    // TEACH-66 (R43): a change for one day that no longer matches their usual week counts for nothing.
    if (p.kind === 'dayChangeKind') return `A change for this day only isn't to a ${word('break', words)} or ${word('planning', words)}, so it doesn't count. Remove it below.`;
    if (p.kind === 'dayChangeNoBlock') {
        const d = (data.dayChanges ?? []).find((x) => x.id === p.recordId);
        // R46: hours switched for the day that are no longer theirs count for nothing.
        if (d?.kind === 'hours') return `Their hours switched for this day no longer match their ${schedule}, so the switch doesn't count. Put it back on Coverage, then switch again.`;
        const away = word(d?.kind === 'planning' ? 'planning' : 'break', words);
        return `A change to their ${away} for this day only no longer matches their ${schedule}, so it doesn't count. Put it back to usual below, then change it again.`;
    }
    if (p.kind !== 'inactiveRoom') return null;
    // The rules found the record the problem names in the list it names, so the list and the record are
    // there (the casts); a record naming no room finds nothing in the map.
    const record = /** @type {Cover | UsualBlock} */ (/** @type {(Cover | UsualBlock)[]} */ (p.recordKind === 'cover' ? data.covers : data.usualBlocks).find((r) => r.id === p.recordId));
    const room = roomsById.get(/** @type {Id} */ (record.roomId));
    const what = p.recordKind === 'cover' ? word('cover', words) : schedule;
    if (!room) return `The ${word('room', words)} their ${what} names isn't on the list, so it doesn't count.`;
    return `${nameOf(room)} is inactive, so their ${what} there doesn't count.`;
}

/**
 * Everything the template draws, from the inputs.
 * @param {Input} input
 */
export function buildWeek({ data, today, teacherId, offset }) {
    if (!data || !today) return { ready: false };
    const words = data.words;
    const teacher = (data.teachers ?? []).find((t) => t.id === teacherId);
    if (!teacher) {
        return {
            ready: true,
            unknown: true,
            known: false,
            title: Word('teacher', words),
            weekAria: `One ${word('teacher', words)}'s week`,
            unknownText: `This ${word('teacher', words)} isn't on the list.`,
            backLabel: `All ${word('teachers', words)}`
        };
    }
    const roomsById = placesById(data); // rooms, and special programs (R27)
    const weekStart = addDays(today, 1 - weekdayOf(today) + 7 * offset);
    // The center's open days, as one room's week shows them (every day, each closed, when it opens on none).
    const open = weekDays(data.center);
    // TEACH-55: a day the center doesn't open is shown too when this teacher covers a special program
    // running on it (R30), so a Saturday program is on their week.
    /** @type {(weekday: number) => boolean} */
    const inProgram = (weekday) => {
        const { plan } = heldDay(data, addDays(weekStart, weekday - 1));
        // Boolean(plan) checked there is one (it doesn't narrow) (the casts).
        return Boolean(plan) && dayStatus(/** @type {Frozen<DayPlan>} */ (plan)) === 'programsOnly' && (/** @type {Frozen<DayPlan>} */ (plan).teachers.find((t) => t.teacherId === teacherId)?.segments.length ?? 0) > 0;
    };
    const weekdays = [1, 2, 3, 4, 5, 6, 7].filter((weekday) => open.includes(weekday) || inProgram(weekday));

    const days = weekdays.map(/** @returns {Day} */ (weekday) => {
        const date = addDays(weekStart, weekday - 1);
        /** @type {Day} */
        const day = { weekday, date, state: 'open', segments: [], hours: null };
        const held = heldDay(data, date);
        if (held.status !== 'planned') return { ...day, state: held.status, held };
        // A planned day has its plan (the cast).
        const { plan } = /** @type {{ plan: Frozen<DayPlan> }} */ (held);
        const mine = plan.teachers.find((t) => t.teacherId === teacherId);
        // A closed day stays closed for moving blocks (TEACH-41); with this teacher in a special program
        // that day, their time there is still drawn (TEACH-55).
        const status = dayStatus(plan);
        if (status === 'closed' || (status === 'programsOnly' && !mine?.segments.length)) return { ...day, state: 'closed' };
        // The plan has every teacher in the records (plan.rs), so this one, found above (the casts, here and
        // below); with none of their stretches that day, it returned above.
        if (status === 'programsOnly') return { ...day, state: 'closed', programs: true, hours: plan.hours, segments: /** @type {PlannedTeacher} */ (mine).segments, problems: [] };
        // The texts kept are those Boolean finds, never null (the cast).
        const problems = /** @type {string[]} */ (plan.problems
            .filter((p) => problemSubjects(p, data).teacherIds.includes(/** @type {Id} */ (teacherId)))
            .map((p) => problemText(p, data, words, roomsById))
            .filter(Boolean));
        return { ...day, hours: plan.hours, segments: /** @type {Frozen<PlannedTeacher>} */ (mine).segments, problems: [...new Set(problems)] };
    });

    // The span to draw: the center's hours on any open day, stretched to show the teacher working
    // outside them; absences don't stretch it (a whole-day absence runs midnight to midnight).
    let start = Infinity;
    let end = -Infinity;
    /** @type {(from: TimeText, to: TimeText) => void} */
    const take = (from, to) => {
        start = Math.min(start, toMinutes(from));
        end = Math.max(end, toMinutes(to));
    };
    for (const day of days) {
        if (day.hours) take(day.hours.open, day.hours.close);
        for (const s of day.segments) if (s.place !== 'absent') take(s.start, s.end);
    }
    if (start === Infinity) take(...DEFAULT_HOURS);
    const range = { start: Math.floor(start / 60) * 60, end: Math.ceil(end / 60) * 60 };
    const height = (range.end - range.start) * PX_PER_MINUTE;
    /** @type {(from: number, to: number) => string} */
    const at = (from, to) => `top:${(from - range.start) * PX_PER_MINUTE}px;height:${(to - from) * PX_PER_MINUTE}px`;

    const columns = days.map((day) => {
        const fullDate = longDate(day.date);
        const isToday = day.date === today;
        /** @type {Column} */
        const column = {
            key: day.date,
            date: day.date,
            // "Mon, Dec 7", as one room's week heads its days (one week frame for both, U13).
            name: shortDate(day.date),
            isToday,
            ariaCurrent: isToday ? 'date' : null,
            // A link to that day on the grid, as on a room's week (U13).
            headClass: 'day-head kv-link kv-focus',
            // Said after the visible words, so the button's name starts with what is shown (WCAG 2.5.3).
            headHint: day.programs ? `, ${closedDayText(data, day.date)} Open this day in Coverage.` : `, ${fullDate}: open this day in Coverage`,
            listLabel: fullDate,
            // What a drop there meets (TEACH-41).
            state: day.state,
            hours: day.hours,
            problemsLabel: `${fullDate}: ${word('problem', words)} notes`,
            problems: (day.problems ?? []).map((text, i) => ({ key: `${day.date}-p${i}`, text })),
            segments: [],
            // TEACH-55: a closed day drawn for a special program says so at the top of its column, on the
            // grey of closed time (in the body, so a long heading never widens the days' heads).
            note: day.programs ? Word('closedDay', words) : ''
        };
        /** @type {(kind: string, text: string) => void} */
        const whole = (kind, text) => {
            column.segments.push({ key: `${day.date}-${kind}`, className: `seg seg_whole kv-mark-${kind === 'notLoaded' ? 'unknown' : 'closed'}`, style: at(range.start, range.end), label: text, said: `${fullDate}: ${text}` });
        };
        if (day.state === 'closed' && !day.programs) {
            // The center's word on the mark; the whole sentence, with why, on hover and to a screen reader (D104).
            whole('closed', Word('closedDay', words));
            const sentence = closedDayText(data, day.date);
            Object.assign(column.segments[0], { said: sentence, title: sentence });
        }
        else if (day.state === 'notLoaded') whole('notLoaded', 'Not loaded yet');
        else if (day.state === 'unworkable') whole('unworkable', unworkableText(undefined, day.held));
        else {
            // Before opening and after closing: the grey of closed time, as on the grid and a room's week (U13).
            // An open day has its hours (the casts).
            const open = Math.max(toMinutes(/** @type {Hours} */ (day.hours).open), range.start);
            const close = Math.min(toMinutes(/** @type {Hours} */ (day.hours).close), range.end);
            // Grey alone, no word printed in it, as on the grid (D103).
            /** @type {(key: string, from: number, to: number) => Bar} */
            const band = (key, from, to) => ({ key: `${day.date}-${key}`, className: 'seg kv-mark-closed', style: at(from, to), hidden: true, label: '' });
            if (open > range.start) column.segments.push(band('before', range.start, open));
            if (close < range.end) column.segments.push(band('after', close, range.end));
            for (const s of day.segments) {
                const from = Math.max(toMinutes(s.start), range.start);
                const to = Math.min(toMinutes(s.end), range.end);
                const place = placeOf(s, words, roomsById, data.meetings);
                // A stretch from a usual block still on the schedule can be dragged or chosen to move (TEACH-40, TEACH-43).
                const usual = usualBlockOf(s, data, teacherId, day.date);
                const movable = usual && canMove(usual, today) ? usual : null;
                // TEACH-65: a break or planning time changed for this day only, on today or later, opens its own menu.
                // A break moved by a shift switch (R46) is the switch's, put back on Coverage: not opened here.
                const fromSwitch = (data.dayChanges ?? []).some((d) => d.id === s.dayChangeId && d.kind === 'hours');
                const dayChangeId = s.dayChangeId && day.date >= today && !fromSwitch ? s.dayChangeId : undefined;
                // TEACH-65: a break or planning time from a block that can't be moved, on today or later, can still be changed for its day.
                const away = s.place === 'break' || s.place === 'planning';
                const dayBlockId = usual && !movable && away && day.date >= today ? usual.id : undefined;
                // A stretch from midnight to midnight (a whole-day absence) is read as all day (SHOW-10).
                const when = s.start === '00:00' && s.end === '24:00' ? 'all day' : spoken(s.start, s.end);
                const said = `${fullDate}, ${when}: ${place.said}.`;
                const cover = place.kind === 'cover';
                column.segments.push({
                    key: `${day.date}-${s.start}`,
                    className: `seg seg_${place.kind} ${place.mark}${cover || movable || dayChangeId || dayBlockId ? ' kv-target kv-focus' : ''}${movable ? ' seg_movable' : ''}`,
                    style: at(from, to),
                    label: (to - from) * PX_PER_MINUTE >= LABEL_MIN_PX ? place.label : '',
                    said,
                    title: said,
                    // A cover block is a button: choosing it asks to remove it (ACT-18).
                    coverId: cover ? s.coverId : undefined,
                    removeHint: cover ? removeHintOf(data, s.coverId, words) : undefined,
                    blockId: movable?.id,
                    moveHint: movable ? ` Move or copy this block of the ${word('usualSchedule', words)}${away && day.date >= today ? ', or change it for this day only' : ''}.` : dayBlockId ? ' Change it for this day only.' : undefined,
                    dayChangeId,
                    dayBlockId,
                    ...(dayChangeId ? { moveHint: ' Changed for this day only. Change it, skip it or put it back to usual.' } : {})
                });
            }
            if (!column.segments.some((s) => !s.hidden) && !column.problems.length) column.note = 'Not scheduled';
        }
        return column;
    });

    // TEACH-66: the week's one-day changes to this teacher's breaks and planning time, each with Back to usual.
    const shown = new Set(days.map((d) => d.date));
    /** @type {DayChangeRow[]} */
    const dayChanges = (data.dayChanges ?? [])
        .filter((d) => d.teacherId === teacherId && shown.has(d.date))
        .sort((a, b) => (a.date + (a.usualStart ?? a.start ?? '')).localeCompare(b.date + (b.usualStart ?? b.start ?? '')))
        .map((d) => {
            // TEACH-70 (R46): their hours switched for the day, with whom; put back on Coverage, as one switch.
            if (d.kind === 'hours') {
                const others = (data.dayChanges ?? []).filter((x) => x.kind === 'hours' && x.switchKey && x.switchKey === d.switchKey && x.id !== d.id)
                    .map((x) => (data.teachers ?? []).find((t) => t.id === x.teacherId)?.name?.trim() || 'someone');
                const usual = d.usualStart && d.usualEnd ? ` (usually ${spoken(d.usualStart, d.usualEnd)})` : '';
                const text = `${shortDate(d.date, today)}: hours ${d.start && d.end ? spoken(d.start, d.end) : ''}${others.length ? `, switched with ${nameList(others)}` : ''}${usual}.${d.date >= today ? ' Put back on Coverage.' : ''}`;
                return { id: d.id, key: d.id, text, button: '', label: text, canAct: false };
            }
            const away = word(d.kind === 'planning' ? 'planning' : 'break', words);
            const usual = d.usualStart && d.usualEnd ? spoken(d.usualStart, d.usualEnd) : '';
            const now = d.start && d.end ? spoken(d.start, d.end) : '';
            const text = `${shortDate(d.date, today)}: ${!now ? `${away} skipped (usually ${usual})` : usual ? `${away} ${now}, for this day only (usually ${usual})` : `${away} added, ${now}`}`;
            const button = usual ? 'Back to usual' : 'Remove';
            // A day gone by is said, not changed.
            return { id: d.id, key: d.id, text, button, label: `${button}: ${text}`, canAct: d.date >= today };
        });
    const marks = hourMarks(range);
    // The headings and the days are two grids: the same least width keeps them in line when they scroll.
    const columnsTemplate = `grid-template-columns:64px repeat(${columns.length}, minmax(120px, 1fr));min-width:${64 + columns.length * 120}px`;
    // A missing role is in no list, so includes says false (the casts).
    const role = ROLES.includes(/** @type {string} */ (teacher.role)) ? Word(/** @type {string} */ (teacher.role), words) : teacher.role ? String(teacher.role) : 'No role';
    const facts = [role];
    // "qualified as lead" only when the role isn't lead, as the Teachers list says it (TEACH-1, U17).
    if (teacher.qualifiedLead && teacher.role !== 'lead') facts.push(`qualified as ${word('lead', words)}`);
    // R5 (D153): as of today; one stopping on a later day is still active now, and that day is said.
    const active = activeOn(teacher, today);
    const stops = active && isDate(teacher.inactiveFrom) ? `Inactive from ${shortDate(teacher.inactiveFrom, today)}` : '';
    const named = teacher.name?.trim();
    return {
        ready: true,
        unknown: false,
        known: true,
        name: nameOf(teacher),
        // D216: their name is the bar's title, their role beside it.
        title: nameOf(teacher),
        cardLabel: `${nameOf(teacher)}'s card`,
        firstDay: days[0].date,
        backLabel: `All ${word('teachers', words)}`,
        firstUnloaded: days.find((day) => day.state === 'notLoaded')?.date,
        weekAria: named ? `${named}'s week` : `One ${word('teacher', words)}'s week`,
        actionsLabel: `Actions for ${nameOf(teacher)}`,
        hasProblems: columns.some((c) => c.problems.length),
        // No plural is made by adding "s" to the center's word (TEACH-24): "notes" carries it.
        problemsWord: `${Word('problem', words)} notes`,
        facts: facts.join(' · '),
        inactiveNote: !active ? 'Inactive' : stops,
        // Named by the days it shows, first to last ("Dec 7 to 11, 2026"), as one room's week (U17).
        weekLabel: weekLabel(days[0].date, days[days.length - 1].date),
        // Leave refuses an inactive teacher, so the button isn't offered for one (TEACH-17).
        canRecordAbsence: active,
        absenceLabel: `Record ${word('absence', words)}`,
        columns,
        dayChanges,
        dayChangesTitle: `Changed for one day only`,
        rangeStart: range.start,
        rangeEnd: range.end,
        hourLabels: marks.labels,
        hourLines: marks.lines,
        gridStyle: columnsTemplate,
        bodyStyle: `${columnsTemplate};height:${height}px`
    };
}
