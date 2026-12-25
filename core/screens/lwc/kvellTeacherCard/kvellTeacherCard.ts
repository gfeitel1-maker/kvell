import type { Records, Id, DateText, Teacher, Room, UsualBlock, Center } from 'kvell/types';
import type { Editor, Kept, Answered } from 'c/kvellAutosave';
import type { Saves, Answer, About } from 'c/kvellSaveTracker';
import type { Session } from 'c/kvellEditorSession';
import type { Asking } from 'c/kvellAskFirst';
import type { Edited } from 'c/kvellDraft';
import type { FieldErrors } from 'c/kvellFieldErrors';
import type { CenterWords } from 'c/kvellWords';
import type { Plan, Fields, Errors } from 'c/kvellUsualSchedule';
import type { Settled } from 'c/kvellSaveTracker';
import type { Person, PersonWork } from 'c/kvellPersonDesk';
import { LightningElement, api } from 'lwc';
import { openWeekdays, repeatOf, datesOf, everyFewWeeks, hasLeft, startsOn, cycleWeeks, weekOfCycle, onRulesBack } from 'c/kvellRules';
import { heldDay } from 'c/coverageHeld';
import { whereWords, plannedAway } from 'c/kvellWhere';
import { startDay } from 'c/kvellRoundUp';
import { spoken, NO_NAME, weekDays, unworkableText } from 'c/kvellGrid';
import { comparePlaces } from 'c/coveragePlaces';
import { monthDay, shortDate, longDate, checkTimes, isDate, addDays, weekdayOf } from 'c/kvellDateTime';
import { word, Word, yearWord } from 'c/kvellWords';
import { ROLES as STORED_ROLES, sheetOf, hasPiece } from 'c/kvellKinds';
import { BUILT_CHANNELS, channelName, wayLabel } from 'c/kvellMessages';
import { planChange, canMove, currentBlocks, startedBefore, kindLabel, moveForm, sameBlock, repeatWords, onWords, planNotReturning, stopFrom, blockWhat, weeksOf, weekWords } from 'c/kvellUsualSchedule';
import { SAVING, SAVED, lineWords, start, resume, keptOf, madeFrom, typed, finish, merge, isWaiting, notSaved, heldReason, cancel, follow, handOff, latestRecords, NOT_SAVED_YET } from 'c/kvellAutosave';
import { NO_SESSION, arrive, hear, say, slot, inSlot, withAway, withActions, moved, failedAway } from 'c/kvellEditorSession';
import { edited, changedFields, hasChanges, keep, kept, letGo, keptKeys, sameValues } from 'c/kvellDraft';
import { NO_SAVES, send as track, settle, waiting, waitingFor, forget, idsOf, madeBy, failedWords } from 'c/kvellSaveTracker';
import { summaryWords, firstInError, fieldAria, emailError, lengthOf } from 'c/kvellFieldErrors';
import { ask, isAsked, escapeKeeps, NOT_ASKING } from 'c/kvellAskFirst';
import { isInactive, erasedLine, ERASED } from 'c/kvellErasePerson';

export { kindLabel };

const DAY_NAMES = ['', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const SHORT_DAYS = ['', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
// TEACH-660 (D211, D224): the card's open-and-close sections: Schedule open, Week, Contact and Role folded; a
// new teacher's Contact and Role open to begin with, since a new teacher has only those to fill in. TEACH-668: "Erase
// this person", last, folded. SHOW-851: "Also works in another department", after Role, folded.
const FOLDS = Object.freeze({ week: false, schedule: true, contact: false, role: false, also: false, erase: false });
const FOLDS_NEW = Object.freeze({ week: false, schedule: true, contact: true, role: true, also: false, erase: false });
// ROOMS-712 (D238): opened from the usual-rooms board, every section folded.
const FOLDS_SHUT = Object.freeze({ week: false, schedule: false, contact: false, role: false, also: false, erase: false });
// PRINT-3 (D248): on paper, every section of the chosen card open.
const FOLDS_PRINT = Object.freeze({ week: true, schedule: true, contact: true, role: true, also: false, erase: true });
// The roles Kvell stores; which of them the card offers is the department's sheet's (KIND-12).
const ROLES: readonly string[] = STORED_ROLES;
const KINDS = ['room', 'break', 'planning', 'onShift', 'available'];
// TEACH-56 (D154, D163): how a block repeats, as the Repeats list offers it: every week, or on chosen dates.
const REPEAT_CHOICES = [['weekly', 'Every week'], ['dates', 'On chosen dates']];
// What Salesforce holds (Name is Text(80), Email__c an Email field, Mobile__c a Phone field, Employee_Number__c, the ID number, Text(40)).
export const LIMITS = { name: 80, email: 80, mobile: 40, employeeNumber: 40 };
/** SHOW-854: the records whose day to be inactive from was typed as a last day, not made by unticking Active. */
const LAST_DAY_TYPED = new WeakSet<object>();
const NOT_A_DAY = 'Write a date, such as Sep 1, or leave it blank.';
const DRAG_START_PX = 4; // a press that moves less than this is a click, not a drag
let formKeys = 0; // each opened block form's own key, so an answer only reaches the form it was sent from
// The order of the teacher's fields and a block's, for focus on the first in error.
/**
 * TEACH-667, DATA-65, DATA-72: the door's words when an ID number is refused. The center's own word for a teacher may stand in the
 * second (KIND-13), so anything may: the word is never put into the pattern.
 */
const ID_NUMBER_REFUSAL = /( already has ID number .+\.|^Every .+ needs an ID number\.|^This ID number can't be changed here\. Nothing was saved\.)$/;
const TEACHER_ORDER = ['name', 'role', 'employeeNumber', 'firstDay', 'lastDay', 'email', 'mobile'];
const BLOCK_ORDER = ['weekday', 'kind', 'roomId', 'times', 'repeats', 'dates', 'weeks'];
// A block's start and end share one error, "times". Choosing how it repeats shows what that choice
// still needs, on the field at fault: the dates (TEACH-56).
const BLOCK_ERROR_OF: Readonly<Record<string, string | string[]>> = { start: 'times', end: 'times', repeats: ['repeats', 'dates', 'weeks'] };

/**
 * The errors worth showing while the admin is still filling a form in: only on the fields they have changed.
 * @param errorOf what error each field shows on; looked up only by
 *   a field's name, which no object's own name is
 */
function touchedOnly(errors: FieldErrors | null | undefined, ed: Edited, errorOf: Readonly<Record<string, string | string[]>> = {}): FieldErrors {
    const touched = new Set(changedFields(ed).flatMap((f) => errorOf[f] ?? f));
    return Object.fromEntries(Object.entries(errors ?? {}).filter(([key]) => touched.has(key)));
}

/** Where a teacher's draft is kept while the admin is away (kvellDraft). A refused one is kept refused (kvellAutosave's keptOf), and comes back refused (resume): nothing is sent until it is edited or Try again. */

const teacherKey: (id: Id | null | undefined) => string = (id) => `teachers:teacher:${id ?? 'new'}`;
/** A block as its form holds it (the shape a Change form opens with). */
const formOfBlock: (b: UsualBlock, key: number) => BlockForm = (b, key) => ({ key, id: b.id, day: weekdayNumber(b.weekday), weekday: String(b.weekday), kind: b.kind ?? '', roomId: b.roomId ?? '', start: b.start ?? '', end: b.end ?? '', ...repeatOfForm(b), weeks: weeksOf(b).join(',') });
/** TEACH-56: a block's repeat as its form holds it: the chosen dates as one text, separated by commas. */
const repeatOfForm: (b: UsualBlock) => { repeats: string, dates: string } = (b) => ({ repeats: repeatOf(b), dates: [...new Set(datesOf(b))].sort().join(',') });
/** The block a new block's draft made: on its day (or on chosen dates), of its kind and room, at its start. */
const madeOf: (draft: BlockForm) => (b: UsualBlock) => boolean = (draft) => (b) => (repeatOf(draft) === 'dates' ? repeatOf(b) === 'dates' : weekdayNumber(b.weekday) === weekdayNumber(draft.weekday))
    && b.kind === draft.kind && (b.roomId ?? '') === (draft.kind === 'room' ? draft.roomId ?? '' : '') && b.start === draft.start;
/** ... and a block form's: the block, or a new one on its day. */
/** Said when an action on the usual schedule waits for a save of it still under way. */
const SCHEDULE_SAVING = 'Still saving. Please try again in a moment.';

const blockKey: (teacherId: Id | null, form: { id?: Id | null, day?: number | string | null }) => string = (teacherId, form) => `teachers:block:${teacherId}:${form.id ?? `new-${form.day}`}`;

/** No editor open, with the block form's slot (kvellEditorSession). */
const NO_TEACHERS_SESSION = Object.freeze({ ...NO_SESSION, slots: { block: { key: '', editing: null } } });

/** a teacher as the editor holds them (draftOf) */
export type TeacherValues = { id: Id | null, name: string, role: string, qualifiedLead: boolean, email: string, mobile: string,
employeeNumber: string, preferredChannel: string, active: boolean, firstDay: string, lastDay: string };

/** a block as its form holds it (formOfBlock, startBlock); `mode` for Move… or Copy…; `weeks` (R45) the weeks ticked, "1,3" ('' every week, 'none' none) */
export type BlockForm = { key: number, id: Id | null, day: number | string | null | undefined, weekday: string, kind: string, roomId: Id, start: string,
end: string, repeats: string, dates: string, weeks?: string, mode?: 'move' | 'copy' };

/** the teacher's editor */
export type TeacherEditor = Editor & { ed: { draft: TeacherValues, baseline: TeacherValues } };

/** a block form's editor */
export type BlockEditor = Editor & { ed: { draft: BlockForm, baseline: BlockForm } };

/** where a dragged block would land */
export type Drop = { id: Id, day: number, copy: boolean, refused: string };

/** a block row being dragged */
export type RowDrag = { id: Id, pointerId: number, x: number, y: number, dragging: boolean };

/** what update changes: the editors as kvellAutosave gives them back */
export type Changes = Partial<Omit<State, 'teacher' | 'block'>> & { teacher?: Editor | null, block?: Editor | null };

/** `folds`: which of the card's sections the admin has open (TEACH-660); `byDay`: their week shown day by day, not as one row (TEACH-661) */
export type State = { data: Records | undefined, today: DateText | undefined, realToday: DateText | undefined, from: DateText | '',
chosenId: Id | null, session: Session, teacher: TeacherEditor | null, block: BlockEditor | null,
copying: boolean, copyingWeek?: boolean, shownWeek?: number | null, removing: Asking | null, drop: Drop | null, justSaved: Fields | null | undefined, status: string,
folds: { week: boolean, schedule: boolean, contact: boolean, role: boolean, also: boolean, erase: boolean }, byDay: boolean };

/** what an action (Move…, Copy…, a drop, Remove, Copy the first day) was sent with (sendAction) */
export type Action = { key?: number, blockId?: Id, failed?: string, closedFailed?: string, lands?: Fields };

/** a teacher's or block form's save answered, with what finishTeacher or finishBlock sent it with */
export type SaveAnswered = Answered & { kind: 'teacher' | 'block', isNew: boolean, key: string, name: string, known: Set<Id> | null,
draft: TeacherValues & BlockForm, teacherId?: Id, lands?: Fields, again?: boolean };

/**
 * A teacher's card (TEACH-660, D211): one piece that holds itself, shown in the Teachers screen's side
 * panel beside the list and in the Rooms screen's, chosen on the usual-rooms board (ROOMS-712, D225). At its top
 * their name and role, and Close; then the open-and-close sections, each the same (TEACH-660, D224): Week, their
 * week at a glance with "Open their week" (TEACH-665); Schedule, their usual schedule (blocks by weekday, added,
 * changed and removed; one row while every day is the same, TEACH-661); Contact; and Role; and, last and only for
 * someone who may erase (`canErase` in the records, ACCESS-52) on an inactive person's card, "Erase this person"
 * (TEACH-668, kvellErasePerson). Once a person's details were erased the card reads "Former teacher" with one line
 * under it saying so (focused when just erased here) and Schedule, Contact, Role and Erase gone (TEACH-670). It
 * carries its own look (the shared styles and its own), so it looks the same wherever it is put.
 *
 * Changes save themselves as the admin works (D108, SHOW-134, kvellAutosave): a teacher's field or a
 * block form's field, once finished (left, ticked or picked), is sent as the one change Save used to
 * send, with a token of its own; nothing is sent while it can't be saved (the errors show in place)
 * and the draft is kept, marked "Not saved yet", even when the admin closes it, chooses another
 * teacher or leaves the screen (kvellDraft's keep), coming back when the same teacher or block is
 * opened again. A new teacher or block is made the first time it can be saved, once, and its editor
 * then changes the record that arrived. Nothing ever asks about changes not saved; a removal still
 * asks first (SHOW-135). Move… and Copy… are actions, sent by their own button.
 *
 * A usual schedule that already applied before today is never edited: the old block ends the day
 * before today and the change starts today as a new block (spec, "Usual block"), so past days keep
 * what they were. What each save, move, copy or remove sends, its words and its refusals come from
 * the usual-schedule rules (kvellUsualSchedule); this card shows them and sends. Teachers are never deleted, only made inactive (ACCESS-3).
 *
 * The usual schedule is an editing list by weekday, not a time-down-the-left week (D69): it is where
 * blocks are added and changed. The week with time down the left is "Open their week".
 *
 * Inputs: `data` (the rules input, docs/data.md), `today`, `from` (the first day of a new school year
 * being prepared, TEACH-58, D153: while it is later than today the card shows the teacher as they stand on
 * that day, and every change to a usual week takes effect from it), `saved` { token, ok, error } (the answer
 * to a change sent with a token, once it and its reload are done; answers to other changes are let by),
 * `teacherId` (that teacher is opened as soon as they are in the records), and `focusBack`, a function the
 * page gives, `(teacherId) => element | null`: where focus goes back to when the card closes (the teacher's
 * row, the card's name on the board; with no teacher, the page's Add). `open(teacherId)` and `add()` open a
 * teacher or a new one, putting away what was open first.
 * Every change is sent with a token (kvellSaveTracker) and settled only by the answer to it.
 *
 * Events: `save` { change } with { type: 'saveRecord', kind: 'teacher' | 'usualBlock', record, token },
 * { type: 'removeRecord', kind: 'usualBlock', id, token }, or { type: 'saveRecords', changes, token }
 * when one action changes several blocks (one save, one reload; the new blocks first, so a refusal
 * part way leaves the old schedule standing); `navigate` { screen: 'teacher', teacherId }; `cardchange`
 * { teacherId, open, title, status, kept } whenever the teacher open, the card's title, its status line or
 * the drafts kept change: the page shows the status line and marks the teacher chosen.
 *
 * Types: written in TypeScript (`npm run types`), from core/types/kvell.d.ts.
 */
export default class KvellTeacherCard extends LightningElement {

    // session (kvellEditorSession): the chosen teacher's editor, the open block form's in its slot
    // `block`, the saves of editors closed while they waited, and the one status line, which says
    // "Saving…" while either editor waits and a failure until it is dealt with (SHOW-134). `teacher`,
    // `block` and `status` are read from it, set only through `update`.
    // today: the day the screen works from (a new school year's first day while one is prepared, TEACH-58); realToday: the center's.
    state: State = { data: undefined, today: undefined, realToday: undefined, from: '', chosenId: null, session: NO_TEACHERS_SESSION, teacher: null, block: null, copying: false, removing: NOT_ASKING, drop: null, justSaved: null, status: '', folds: FOLDS, byDay: false };
    view = cardView(this.state);
    rowDrag: RowDrag | null = null; // a block row being dragged: { id, pointerId, x, y, dragging }
    focusNext: string | (() => Element | null | undefined) | null | undefined = null; // where focus goes after the next render: a selector in the card, or somewhere the page names (focusBack)
    /**
     * Where focus goes back to on the page, given by the page (TEACH-660): the teacher's row or card name,
     * or with no teacher the page's Add; null when it isn't there.
     */
    @api focusBack: ((teacherId: Id | null) => Element | null | undefined) | undefined;
    /**
     * Where the card sits: "panel" in a screen's side panel (its drawer below 1180px), "week" beside their own
     * week (TEACH-664), where it stays: no Close, and no way to the week it is beside.
     */
    @api place = 'panel';
    /** SHOW-851, DATA-82: what is held of their other jobs (kvellPersonDesk). */
    @api person: Person | null | undefined;
    /** SHOW-852: whether the page can show two cards side by side; without it the card has no "Also works in another department". */
    @api compares = false;

    /** TEACH-664: beside their week the card stays open, so it offers neither Close nor "Open their week". */
    get closable() {
        return this.place !== 'week';
    }

    get weekLink() {
        return this.place !== 'week';
    }
    /** What the page was last told (cardchange). */
    told = '';
    wantedId: Id | null = null; // a teacher asked for by `teacherId`, chosen once they are in the records

    /** The card's own elements (its shadow root). */
    get root() {
        // The template is this component's shadow root (the cast).
        return this.template as ShadowRoot;
    }
    _saved: Answer | undefined;

    /** Saves of an editor closed or replaced while they waited: still answered here (SHOW-134), held by the session. */
    get away() {
        return this.state.session.away;
    }
    set away(saves: Saves) {
        this.take(withAway(this.state.session, saves));
    }

    /** The actions sent and not yet answered (Move…, Copy…, a drop, Remove, Copy the first day): the status line counts them. */
    get actions() {
        return this.state.session.actions ?? NO_SAVES;
    }
    set actions(saves: Saves) {
        this.take(withActions(this.state.session, saves));
    }

    /** The session as it now is, with what is read from it, and the view drawn again. */
    take(s: Session) {
        // The session's editor is the teacher's, on a teacher's draft (draftOf), and its block slot's the
        // block form's, on a block's form (formOfBlock, startBlock): put there only by update (the casts).
        this.state = { ...this.state, session: s, teacher: s.editing as TeacherEditor | null, block: slot(s, 'block').editing as BlockEditor | null, status: s.status };
        this.view = cardView(this.state);
        this.tell();
    }

    /**
     * The page told what it shows of the card (cardchange): the teacher open (chosen in its list), the card's
     * title (the panel's name), the status line, and the drafts kept (its "Not saved yet" marks), each time one changes.
     */
    tell() {
        const st = this.state.teacher;
        const detail = {
            teacherId: st ? this.state.chosenId : null,
            open: Boolean(st),
            title: this.view.editor?.title ?? '',
            // The answer to a save is the frame's to say, once (SHOW-134, D200).
            status: lineWords(this.state.status, this.answerSaid),
            kept: keptKeys('teachers:').join('\n')
        };
        const told = JSON.stringify(detail);
        if (told === this.told) return;
        this.told = told;
        this.dispatchEvent(new CustomEvent('cardchange', { detail }));
    }

    @api
    get data() {
        return this.state.data;
    }
    set data(value: Records | undefined) {
        // The page may hand the same records twice (set at once, then by its template): only new ones count.
        if (value === this.state.data) return;
        const changes: Changes = { data: value };
        const teachers = value?.teachers ?? [];
        // A block being dragged that the records no longer hold: the drag ends and its shading goes, said now
        // rather than on the drop, so that pointer moves and drops nothing more (TEACH-44).
        const drag = this.rowDrag;
        if (drag && !(value?.usualBlocks ?? []).some((x) => x.id === drag.id)) {
            this.rowDrag = null;
            const { drop } = this.state;
            if (drop) Object.assign(changes, { drop: null, status: `That block is no longer in the ${word('usualSchedule', value?.words)}. Nothing was ${drop.copy ? 'copied' : 'moved'}.` });
        }
        // A teacher or block that is no longer in the records can't be edited any more; say so rather than keep a stale form.
        const chosen = this.state.chosenId;
        const record = chosen && teachers.find((t) => t.id === chosen);
        if (chosen && !record) {
            Object.assign(changes, { chosenId: null, teacher: null, block: null, copying: false, status: `That ${word('teacher', value?.words)} is no longer on the list.` });
        } else {
            if (record && this.state.teacher) {
                const next = follow(this.state.teacher, draftOf(record, this.state.today), nameOf(record) === NO_NAME ? `This ${word('teacher', value?.words)}` : nameOf(record));
                if (next !== this.state.teacher) Object.assign(changes, { teacher: next, status: next.status });
            }
            const form = this.state.block?.ed.draft;
            if (form?.id && !isWaiting(this.state.block) && !waiting(this.actions, { key: form.key }) && !(value?.usualBlocks ?? []).some((x) => x.id === form.id)) {
                Object.assign(changes, { block: null, status: 'That block was changed elsewhere, so nothing was saved.' });
            }
        }
        this.update(changes);
        this.adoptMade();
        this.chooseWanted();
    }

    /**
     * A new teacher or block whose save was refused, or whose outcome can't be told, may still have
     * been made: looked for on every reload, and once in the records it is adopted, its editor then
     * changing it (and a change typed since going to it), so Add is never offered for a record that
     * exists (SHOW-134).
     */
    adoptMade() {
        const teacher = this.state.teacher;
        if (teacher?.making && !teacher.ed.draft.id && !isWaiting(teacher)) {
            // Just found making (the cast).
            const made = madeFrom(teacher, this.teachers(), (t) => nameOf(t) === (teacher.making as { name: string }).name);
            if (made) {
                letGo(teacherKey(null));
                const ed = { draft: adopting(teacher.ed.draft, made, this.state.today), baseline: draftOf(made, this.state.today) };
                this.update({ chosenId: made.id, teacher: { ...teacher, ed, held: '', making: undefined, refusedDraft: undefined, conflicts: [], status: SAVED }, status: SAVED });
                this.finishTeacher(true);
            }
        }
        const form = this.state.block;
        const draft = form?.ed.draft;
        if (form?.making && draft && !draft.id && !draft.mode && !isWaiting(form)) {
            // A block form is open only on a screen drawn, which has today (hasData) (the cast).
            const mine = currentBlocks(this.state.data, this.state.chosenId, this.state.today as DateText);
            const landed = madeFrom(form, mine, madeOf(draft));
            if (landed) {
                letGo(blockKey(this.state.chosenId, draft));
                const ed = { draft: { ...draft, id: landed.id }, baseline: formOfBlock(landed, draft.key) };
                this.update({ block: { ...form, ed, held: '', making: undefined, refusedDraft: undefined, conflicts: [], status: SAVED }, status: SAVED });
                this.finishBlock(true);
            }
        }
    }

    /**
     * The answer to a change sent with a token: { token, ok, error }. Each is settled only by the
     * answer to its own token, never by records that arrive for another change.
     */
    @api
    get saved() {
        return this._saved;
    }
    /** @param value nothing until a save is answered */
    set saved(value: Answer | undefined) {
        this._saved = value;
        if (!value) return;
        // TEACH-669: an erasure's answer is its section's (kvellErasePerson matches its own token); done, the card says
        // it in its one line under "Former teacher", with what more the door said, and that line takes the focus (TEACH-670).
        this.eraseSaved = value;
        if (this.erasing && value.token === this.erasing.token) {
            if (value.ok) this.erasedNow = { id: this.erasing.teacherId, line: erasedLine(value.said), focus: true };
            this.erasing = null;
        }
        // The session hears it for whichever editor's save it is (an Undo makes "Saved." stale, SHOW-134).
        const heard = hear(this.state.session, value, (key) => this.storedFor(key));
        this.update({ session: heard.session });
        // Every save the teacher's and block form's editors send carries what finishTeacher or finishBlock
        // give it (the cast).
        const { settled } = heard as { settled: SaveAnswered | null };
        if (!settled) this.answerAction(value);
        else if (heard.away) this.answerClosed(settled, heard.change);
        else if (heard.slot === 'block') this.answerBlockSave(settled);
        else this.answerTeacher(settled);
        // TEACH-667: the door's refusal over an ID number ("Jordan Lee already has ID number 12.") is also said under its box.
        const refusedNumber = value.ok === false && typeof value.error === 'string' && ID_NUMBER_REFUSAL.test(value.error);
        if (refusedNumber && this.state.teacher && !heard.away && heard.slot !== 'block') {
            this.update({ teacher: { ...this.state.teacher, errors: { ...this.state.teacher.errors, employeeNumber: String(value.error) } } });
        }
        // What a refusal just put on the line, which the frame says too (kvellAutosave's lineWords).
        this.answerSaid = value.ok === false ? this.state.status : null;
        this.tell();
    }

    /** What a refusal just answered put on the status line (SHOW-134), or null. */
    answerSaid = (null as string | null);

    /** the last answer, handed to "Erase this person", which settles only its own token */
    eraseSaved: Answer | undefined;

    /** the erasure sent, waiting for its answer */
    erasing: { token: unknown, teacherId: Id } | null = null;

    /** the erasure just done here: its line, and whether it still takes the focus */
    erasedNow: { id: Id, line: string, focus: boolean } | null = null;

    /** TEACH-670: the one line under "Former teacher" for someone erased; with the door's answer when it was just done here. */
    get erasedLine() {
        const id = this.view.erased ? this.state.teacher?.ed.draft.id : null;
        if (!id) return '';
        return this.erasedNow?.id === id ? this.erasedNow.line : ERASED;
    }

    /** SHOW-851: "Also works in another department", only where the page can compare two cards. */
    get showsAlso() {
        return Boolean(this.compares && this.person && this.view.also);
    }

    /** SHOW-851, DATA-82: what that section, or erasing them, asks for, passed on as asked. */
    passPersonWork(event: CustomEvent<PersonWork>) {
        event.stopPropagation();
        this.dispatchEvent(new CustomEvent('personwork', { detail: event.detail }));
    }

    /** SHOW-852: back from the two cards side by side, on what opened them. */
    @api
    focusAlso() {
        (this.root.querySelector('c-kvell-also-works') as HTMLElement | null)?.focus();
    }

    /** TEACH-669 (HIST-25): "Erase this person" pressed with the name typed: sent as a change of its own, with its token. */
    sendErase(event: CustomEvent<{ change: object }>) {
        event.stopPropagation();
        const change = event.detail.change as { token?: unknown, teacherId?: Id };
        if (change.teacherId) this.erasing = { token: change.token, teacherId: change.teacherId };
        this.send(event.detail.change);
    }

    /** The teacher (or block) open under `key`, as the records hold it now, in its editor's shape. */
    storedFor(key: string): TeacherValues | BlockForm | undefined {
        if (key === this.state.session.key) {
            const id = this.state.teacher?.ed.draft.id;
            const record = id && this.teachers().find((t) => t.id === id);
            return record ? draftOf(record, this.state.today) : undefined;
        }
        const held = this.state.block?.ed.draft;
        const stored = held?.id && !held.mode && this.blockById(held.id);
        return stored ? formOfBlock(stored, held.key) : undefined;
    }

    /**
     * The answer to a save of an editor closed (or replaced) while it waited: said by the session,
     * "Saved." or that it wasn't saved, and a refused draft kept as typed, so opening that teacher or
     * block again brings it back (SHOW-134).
     */
    answerClosed(settled: SaveAnswered, change: (object & { token: string }) | null) {
        // A change finished after it and kept: sent now that the first is saved (SHOW-134).
        if (change) this.send(change);
        // Kvell's own words for a new block, mid-sentence: "Your last change to the new block on …".
        if (settled.kind === 'block' && settled.isNew) {
            const later = `Your last change to ${settled.name} `;
            this.take(moved(this.state.session, settled.key, settled.key, (w) => w.replace(later, `Your last change to ${settled.name.replace(/^The /, 'the ')} `)));
        }
        if (settled.ok && settled.isNew) this.rekeyLater(settled);
        if (settled.ok && settled.lands) this.update({ justSaved: settled.lands });
    }

    /**
     * A new teacher or block made after its editor closed, with a change finished after it kept
     * under "new": kept from now on under the record that arrived, so opening it again saves that
     * change to it rather than add another.
     */
    rekeyLater(settled: SaveAnswered) {
        // What is kept under an editor's key is its draft, kept (keptOf) (the cast).
        const later = kept(settled.key) as Kept | null | undefined;
        if (!later) return;
        if (settled.kind === 'teacher') {
            const made = madeBy(this.teachers(), settled.known, (t) => nameOf(t) === settled.draft.name.trim());
            if (!made) return;
            letGo(settled.key);
            keep(teacherKey(made.id), { draft: adopting(later.draft, made, this.state.today), baseline: draftOf(made, this.state.today) });
            this.take(moved(this.state.session, settled.key, teacherKey(made.id)));
            return;
        }
        // A block's save names its teacher and where it lands (finishBlock); answered on a screen drawn,
        // which has today (the casts).
        const mine = currentBlocks(this.state.data, settled.teacherId, this.state.today as DateText);
        const landed = madeBy(mine, settled.known, (b) => sameBlock(b, settled.lands as Fields));
        if (!landed) return;
        letGo(settled.key);
        // What was kept is a block form's draft (the cast).
        const form = { ...(later.draft as BlockForm), id: landed.id };
        // Its teacher, named by finishBlock (the casts).
        keep(blockKey(settled.teacherId as Id, form), { draft: form, baseline: formOfBlock(landed, form.key) });
        this.take(moved(this.state.session, settled.key, blockKey(settled.teacherId as Id, form)));
    }

    /** An editor going while its save waits hands that save to the screen, which still answers it. */
    handAway(st: Editor | null) {
        // isWaiting says there is an editor (the cast).
        if (isWaiting(st)) this.away = merge(this.away, (st as Editor).saves);
    }

    /**
     * Opening a teacher or block again while its save, handed to the screen when its editor went,
     * still waits: the editor takes that save back, so it is answered there and nothing is sent
     * twice; a change finished meanwhile (`held`, the draft kept after it) goes once it is answered
     * (SHOW-134). Null when none of its saves waits. A new one still being made is taken back too, so
     * Add teacher (or Add to a day) pressed again only waits for it: never a second add.
     */
    takeBack(key: string, values: (TeacherValues & { key?: undefined }) | BlockForm, held: Kept | null | undefined): Editor | null {
        // Every save handed here carries its editor's key (finishTeacher, finishBlock) (the cast).
        const mine = forget(this.away, (about) => (about as { key?: string }).key !== key);
        if (!waiting(mine)) return null;
        this.away = forget(this.away, { key });
        // A block form's own key is the new form's, so its answer reaches it.
        const withKey: (draft: Readonly<Record<string, unknown>>) => Readonly<Record<string, unknown>> = (draft) => (values.key === undefined ? draft : { ...draft, key: values.key });
        // Just found waiting, each sent with its draft (the cast).
        const sent = withKey((waitingFor(mine).at(-1) as { draft: Readonly<Record<string, unknown>> }).draft);
        const ed = { draft: held ? withKey(held.draft) : sent, baseline: sent };
        return { ...start(values), ed, saves: mine, again: true, status: SAVING };
    }

    /** The answer to a teacher's autosave, heard: a new one that arrived becomes the teacher being changed. */
    answerTeacher(settled: SaveAnswered) {
        // Heard for the teacher's editor, so it is open (the cast).
        const st = this.state.teacher as TeacherEditor;
        if (!settled.isNew) {
            // Read again since it was sent, wherever the card was meanwhile.
            if (settled.ok && settled['records'] !== this.state.data) this.followDays(st);
            if (settled.again) this.finishTeacher();
            return;
        }
        // The teacher who arrived: new since the add was sent, with the name sent.
        const made = madeBy(this.teachers(), settled.known, (t) => nameOf(t) === settled.draft.name.trim());
        if (!made) {
            if (settled.ok) {
                // Saved, but not found by the name sent: the form closes rather than invite a second add.
                // That it was added is the frame's saved line's to say (SHOW-134).
                this.focusNext = this.backTo(null, true);
                letGo(teacherKey(null));
                this.update({ teacher: null, block: null, status: SAVED });
            }
            return;
        }
        // Typing since the add was sent stays, now aimed at the teacher who arrived; a new one
        // refused yet made (in part) is changed from now on, so it is never added twice.
        const draft = adopting(st.ed.draft, made, this.state.today);
        const baseline = settled.ok ? adopting(settled.draft, made, this.state.today) : draftOf(made, this.state.today);
        const next = follow({ ...st, ed: { draft, baseline } }, draftOf(made, this.state.today), nameOf(made));
        letGo(teacherKey(null));
        this.update({ chosenId: made.id, teacher: next, block: null, status: next.status });
        if (settled.again) this.finishTeacher();
    }

    /**
     * SHOW-854: Active, First day and Last day write the same of a record, so one saved may change another, and the records that say
     * so are read while the save still waits. Each not typed since takes what the records hold.
     */
    followDays(st: TeacherEditor) {
        const record = this.teachers().find((t) => t.id === st.ed.draft.id);
        if (!record) return;
        const held = draftOf(record, this.state.today);
        const { draft, baseline } = st.ed;
        const same = (['active', 'firstDay', 'lastDay'] as const).filter((k) => draft[k] === baseline[k]);
        const theirs = Object.fromEntries(same.map((k) => [k, held[k]]));
        this.update({ teacher: { ...st, ed: { draft: { ...draft, ...theirs }, baseline: { ...baseline, ...theirs } } } });
    }

    /** The answer to a block form's autosave, heard: the form stays open, now on the block the change landed on. */
    answerBlockSave(settled: SaveAnswered) {
        // Heard for the block form's editor, so it is open (the cast).
        const st = this.state.block as BlockEditor;
        const form = st.ed.draft;
        if (!settled.ok) {
            if (form.id && !this.blockById(form.id)) this.closeBlock('That block was changed elsewhere, so nothing was saved.');
            return;
        }
        // A block's save says where it lands (finishBlock); its form is open on a screen drawn, which has
        // today (the casts).
        const mine = currentBlocks(this.state.data, this.state.chosenId, this.state.today as DateText);
        const landed = mine.find((b) => b.id === form.id && sameBlock(b, settled.lands as Fields)) ?? madeBy(mine, settled.known, (b) => sameBlock(b, settled.lands as Fields));
        if (!landed) {
            // Saved, but not found where it was sent: the form closes, and the row it landed on says Saved.
            this.closeBlock(st.status, this.landedFocus(settled.lands), { justSaved: settled.lands });
            return;
        }
        const ed = { draft: { ...form, id: landed.id }, baseline: { ...st.ed.baseline, id: landed.id } };
        // The row it landed on says "Saved" (U7) once the form closes.
        this.update({ block: { ...st, ed }, status: st.status, justSaved: settled.lands });
        if (settled.again) this.finishBlock();
    }

    /** The answer to an action (Move…, Copy…, a drop, Remove, Copy the first day): said in words; a Move or Copy form closes on yes. */
    answerAction(value: Answer) {
        // Every action is sent by sendAction with an Action (the cast).
        const { saves, settled } = settle(this.actions, value) as { saves: Saves, settled: (Settled & Action) | null };
        if (!settled) return;
        this.actions = saves;
        // Done, the frame's saved line says what was done (SHOW-134, SHOW-790); refused, Salesforce's words (the cast).
        const words = settled.ok ? SAVED : failedWords(settled.failed as string, value.error);
        if (settled.key) {
            // That form was closed or replaced meanwhile: a refusal is still said, naming whose block (TEACH-44).
            if (this.state.block?.ed.draft.key !== settled.key) {
                // A Move… or Copy… (with a key) is sent with what it says if refused after its form closed (the cast).
                if (!settled.ok) this.update({ status: failedWords(settled.closedFailed as string, value.error) });
                return;
            }
            if (settled.ok) this.closeBlock(words, this.landedFocus(settled.lands), { justSaved: settled.lands });
            // Refused once its block is gone from the records: the form, no longer drawn, closes, as a block
            // form's does (answerBlockSave), so nothing lingers to be said again (TEACH-44).
            // A Move… or Copy… form (with a key) is opened on a block (the cast).
            else if (!this.blockById((this.state.block as BlockEditor).ed.draft.id as Id)) this.closeBlock(words);
            else this.update({ status: words });
            return;
        }
        this.update({ status: words, ...(settled.ok && settled.lands ? { justSaved: settled.lands } : {}) });
    }

    /** A Move… or Copy… form's button waits for the answer to its token: it can't be used meanwhile, but keeps focus. */
    get blockSaveWaiting() {
        const key = this.state.block?.ed.draft.key;
        return String(Boolean(key && waiting(this.actions, { key })));
    }

    @api
    get teacherId() {
        return this.wantedId ?? this.state.chosenId;
    }
    set teacherId(value: Id | null | undefined) {
        this.wantedId = value || null;
        this.chooseWanted();
    }

    /** Choose the teacher asked for by `teacherId` as soon as they are in the records. */
    chooseWanted() {
        const teacher = this.wantedId && this.teachers().find((t) => t.id === this.wantedId);
        if (!teacher) return;
        this.wantedId = null;
        this.state = { ...this.state, folds: FOLDS, byDay: false };
        this.openEditor(teacher.id, draftOf(teacher, this.state.today), '');
    }

    @api
    get today() {
        return this.state.realToday;
    }
    set today(value: DateText | undefined) {
        if (value === this.state.realToday) return;
        this.update({ realToday: value, today: workingDay(this.state.from, value) });
    }

    /** TEACH-58: a new school year's first day, from which this screen works while it is later than today. */
    @api
    get from() {
        return this.state.from;
    }
    set from(value: DateText | '' | null | undefined) {
        if ((value || '') === this.state.from) return;
        this.update({ from: value || '', today: workingDay(value, this.state.realToday) });
    }

    declare connected: boolean | undefined;

    /** Saves handed to the frame when this screen last went, still waiting: back here (SHOW-134). */
    connectedCallback() {
        this.connected = true;
        this.state = { ...this.state, session: arrive(this.state.session, 'teachers:') };
        // ACT-2: Week drawn again once the rules are back after a stop (heldDay said so meanwhile).
        this.stopRulesBack = onRulesBack(() => this.update({}));
        window.addEventListener('beforeprint', this.beforePrint);
        window.addEventListener('afterprint', this.afterPrint);
    }

    /** the sections open before the browser's Print opened them all (PRINT-3) */
    foldsBeforePrint: State['folds'] | null = null;

    /** PRINT-3 (D248): printing a chosen teacher, every section of their card opens, and closes again after. */
    beforePrint = () => {
        if (!this.state.teacher || this.foldsBeforePrint) return;
        this.foldsBeforePrint = this.state.folds;
        this.update({ folds: FOLDS_PRINT });
    };

    afterPrint = () => {
        if (!this.foldsBeforePrint) return;
        const folds = this.foldsBeforePrint;
        this.foldsBeforePrint = null;
        this.update({ folds });
    };

    stopRulesBack: (() => void) | undefined;
    /** the day whose records Week last asked for (ACT-2) */
    asked: DateText | null = null;

    /**
     * Leaving the screen: a draft that isn't saved is kept for when the admin comes back (D108), and
     * the saves still waiting go to the frame, which answers them (SHOW-134).
     */
    disconnectedCallback() {
        this.stopRulesBack?.();
        window.removeEventListener('beforeprint', this.beforePrint);
        window.removeEventListener('afterprint', this.afterPrint);
        this.connected = false;
        this.keepDrafts();
        handOff(merge(merge(this.away, this.state.teacher?.saves), this.state.block?.saves));
        this.away = NO_SAVES;
    }

    update(changes: Changes) {
        // The editors and the status line go into the session, which says what the line shows.
        const { session, teacher, block, status, ...rest } = changes;
        let s = session ?? this.state.session;
        // An editor given here is the teacher's, on a teacher's draft (draftOf), or null, never left out
        // when named (the casts).
        if ('teacher' in changes) s = { ...s, key: teacher ? teacherKey((teacher as TeacherEditor).ed.draft.id) : '', editing: teacher as Editor | null };
        if ('block' in changes) {
            // chosenId, when named, is an id or null; an editor given here is a block form's, on its form
            // (formOfBlock, startBlock), or null, never left out when named (the casts).
            const chosenId = ('chosenId' in changes ? changes.chosenId : this.state.chosenId) as Id | null;
            const key = block && !(block as BlockEditor).ed.draft.mode ? blockKey(chosenId, (block as BlockEditor).ed.draft) : '';
            s = inSlot(s, 'block', (v) => ({ ...v, key, editing: block as Editor | null }));
        }
        // A block's "Remove it?" is asked again; anything done meanwhile resets it.
        this.state = { ...this.state, removing: NOT_ASKING, ...rest };
        // A status named is words, never left out (the cast).
        this.take(say(s, 'status' in changes ? (status as string) : s.status));
    }

    /**
     * Each list shows the value being edited. Marking options "selected" isn't enough once the
     * options change or the admin has picked one before, so the value is set after every render.
     */
    renderedCallback() {
        // ACT-2: a day of Week outside the records held: its records are asked for, once.
        const unloaded = this.view.glance?.firstUnloaded ?? null;
        if (unloaded && unloaded !== this.asked) {
            this.asked = unloaded;
            this.dispatchEvent(new CustomEvent('needdata', { detail: { date: unloaded } }));
        }
        // The template is this component's shadow root; each list carries the value being edited
        // (data-value) (the casts).
        for (const select of (this.root.querySelectorAll('select[data-field]') as NodeListOf<HTMLSelectElement & { dataset: { value: string } }>)) {
            if (select.value !== select.dataset.value) select.value = select.dataset.value;
        }
        // Keyboard and screen reader users land where the work moved to: a form that opened, the
        // first field refused, or back on the button that opened a form that closed.
        if (this.focusNext) {
            // focusNext names a field, a button or a heading in the card, or is the page's own place (focusBack),
            // each focusable (the casts).
            const next = this.focusNext;
            const target = (typeof next === 'function' ? next() : this.root.querySelector(next)) as HTMLElement | null | undefined;
            this.focusNext = null;
            if (target) target.focus();
        }
        // TEACH-670: once the erasure done here is drawn, its line takes the focus (the section that had it is gone).
        if (this.erasedNow?.focus && this.erasedNow.id !== this.state.teacher?.ed.draft.id) this.erasedNow = { ...this.erasedNow, focus: false };
        const line = this.erasedNow?.focus && this.view.erased ? (this.root.querySelector('[data-erased]') as HTMLElement | null) : null;
        if (line && this.erasedNow) {
            this.erasedNow = { ...this.erasedNow, focus: false };
            line.focus();
        }
    }

    get words() {
        return this.state.data?.words;
    }

    // ---------- opening ----------

    /**
     * A teacher's card opened (their row chosen, their name on the board): what was open is put away first,
     * Schedule open and Week, Contact and Role folded (TEACH-660), or every section folded when the page asks
     * (`folded`, the Rooms board, ROOMS-712, D238), focus on their name, which also brings the card into view when it
     * sits below the list.
     */
    @api
    open(teacherId: Id, how: { folded?: boolean } = {}) {
        const teacher = this.teachers().find((t) => t.id === teacherId);
        if (!teacher) return;
        const status = this.putAway();
        this.focusNext = '[data-editor-title]';
        this.state = { ...this.state, folds: how.folded ? FOLDS_SHUT : FOLDS, byDay: false };
        this.openEditor(teacher.id, draftOf(teacher, this.state.today), status);
    }

    /** A new teacher's card: Contact and Role open, focus on the name (TEACH-6, TEACH-660). */
    @api
    add() {
        const status = this.putAway();
        // An assistant where the sheet has one, else its first role.
        const offered = sheetOf(this.state.data?.center).roles.map((r) => r.value as string);
        const role = offered.includes('assistant') ? 'assistant' : offered[0];
        const draft = { id: null, name: '', role, qualifiedLead: false, email: '', mobile: '', employeeNumber: '', preferredChannel: '', active: true, firstDay: '', lastDay: '' };
        this.state = { ...this.state, folds: FOLDS_NEW, byDay: false };
        this.openEditor(null, draft, status);
        this.focusNext = '[data-field="name"]';
    }

    /**
     * The page closes the card for something else (a room chosen in the same panel, D225): put away as Close does,
     * what can be saved sent and what can't kept and said, focus left to the page.
     */
    /** Focus on the card's title (their name), as a page brings the card into view (TEACH-664). */
    @api
    focusTitle() {
        // Drawn while a teacher is open (the cast).
        ((this.template as ShadowRoot).querySelector('[data-editor-title]') as HTMLElement | null)?.focus();
    }

    @api
    close() {
        if (!this.state.teacher) return;
        const status = this.putAway();
        this.update({ chosenId: null, teacher: null, block: null, copying: false, status: status || this.state.status });
    }

    /**
     * Where the page puts focus back (focusBack): the teacher's own place there, or with no teacher the page's
     * Add; `orAdd` falls back to Add when the teacher's place isn't there (a search hides their row).
     */
    backTo(teacherId: Id | null | undefined, orAdd: boolean): () => Element | null | undefined {
        return () => {
            const back = this.focusBack;
            if (!back) return null;
            return (teacherId ? back(teacherId) : null) ?? (orAdd || !teacherId ? back(null) : null);
        };
    }

    /** A teacher's editor (or a new one's), with their kept draft when one wasn't saved (D108). */
    openEditor(id: Id | null, values: TeacherValues, status: string) {
        // What is kept under a teacher's key is their editor's draft, kept (keptOf) (the cast). TEACH-670, HIST-29: nothing
        // is kept or sent for someone whose details were erased.
        const erased = Boolean(id && this.teachers().find((t) => t.id === id)?.erased);
        const held = erased ? null : (kept(teacherKey(id)) as Kept | null | undefined);
        letGo(teacherKey(id));
        const back = this.takeBack(teacherKey(id), values, held);
        if (back) {
            this.update({ chosenId: id, teacher: back, block: null, copying: false, status: SAVING });
            return;
        }
        // A new teacher whose Add was pressed before the admin left, made since: opened as that
        // teacher, what was typed after the press sent to them, never a second add (SHOW-134).
        // madeFrom asks this only of a kept draft being made, which has its name (the cast).
        const made = !id && madeFrom(held, this.teachers(), (t) => nameOf(t) === (held as { making: { name: string } }).making.name);
        if (made) {
            this.focusNext = '[data-editor-title]';
            // Found from what was kept (the cast).
            this.update({ chosenId: made.id, teacher: resume({ draft: adopting((held as Kept).draft, made, this.state.today), baseline: draftOf(made, this.state.today) }), block: null, copying: false, status: '' });
            this.finishTeacher(true);
            return;
        }
        this.update({ chosenId: id, teacher: held ? resume(held) : start(values), block: null, copying: false, status });
        if (held) this.finishTeacher(true);
    }

    /**
     * The open editor and block form put away, each finished first (a change that can be saved is
     * sent) and kept when it can't be saved yet, which is said in words.
     */
    putAway() {
        return [this.finishAndKeepBlock(), this.finishAndKeepTeacher()].filter(Boolean).join(' ');
    }

    finishAndKeepTeacher() {
        if (!this.state.teacher) return '';
        // Leaving never sends again a draft held (refused) and unchanged since (only an edit or Try again does).
        this.finishTeacher();
        const st = this.state.teacher;
        this.handAway(st);
        if (!notSaved(st)) {
            letGo(teacherKey(st.ed.draft.id));
            return '';
        }
        keep(teacherKey(st.ed.draft.id), keptOf(st));
        // Refused while open and now put away: not saved, for the line, until they are opened again (TEACH-4).
        if (heldReason(st) === 'refused') {
            const name = st.ed.draft.id ? st.ed.baseline.name.trim() || NO_NAME : `The new ${word('teacher', this.words)}`;
            this.take(failedAway(this.state.session, teacherKey(st.ed.draft.id), `${name} wasn't saved. Open it again to finish.`));
        }
        // Its Add already pressed and still being made: it goes on by itself, so nothing says to press again.
        if (!st.ed.draft.id && isWaiting(st)) return '';
        if (!st.ed.draft.id) return `The new ${word('teacher', this.words)} isn't added yet.`;
        return `Your changes to ${st.ed.baseline.name.trim() || NO_NAME} aren't saved yet.`;
    }

    finishAndKeepBlock() {
        const st = this.state.block;
        if (!st) return '';
        const form = st.ed.draft;
        // Move… and Copy… are actions, sent only by their own button: closing one sends nothing, said in words when something was typed.
        if (form.mode) {
            if (!hasChanges(st.ed)) return '';
            // Move… opens only on a block that can move, on a weekday (canMove) (the cast).
            return form.mode === 'copy' ? "The copy wasn't added." : `The block on ${DAY_NAMES[(weekdayNumber(st.ed.baseline.weekday) as number)]} wasn't moved.`;
        }
        this.finishBlock();
        // finishBlock keeps the form open (the cast).
        const next = this.state.block as BlockEditor;
        const making = isWaiting(next);
        this.handAway(next);
        if (!notSaved(next)) {
            letGo(blockKey(this.state.chosenId, form));
            return '';
        }
        keep(blockKey(this.state.chosenId, form), keptOf(next));
        // Refused while open and now put away: not saved, for the line, until it is opened again (TEACH-4).
        if (heldReason(next) === 'refused') {
            const words = `${blockName(form, weekdayNumber(next.ed.baseline.weekday ?? form.weekday))} wasn't saved. Open it again to finish.`;
            this.take(failedAway(this.state.session, blockKey(this.state.chosenId, form), words));
        }
        if (!form.id && making) return '';
        // A new block's day is the one whose Add opened it (startBlock) (the cast).
        if (!form.id) return `The new block on ${DAY_NAMES[(form.day as number)]} isn't added yet.`;
        const day = weekdayNumber(next.ed.baseline.weekday);
        return `Your change to the block ${isWeekday(day) ? `on ${DAY_NAMES[day]}` : "that isn't on a weekday"} isn't saved yet.`;
    }

    /** Drafts not saved, kept as they are, with nothing more sent (the screen is going). */
    keepDrafts() {
        const { teacher, block, chosenId } = this.state;
        if (teacher) {
            if (notSaved(teacher)) keep(teacherKey(teacher.ed.draft.id), keptOf(teacher));
            else letGo(teacherKey(teacher.ed.draft.id));
        }
        if (block && !block.ed.draft.mode) {
            if (notSaved(block)) keep(blockKey(chosenId, block.ed.draft), keptOf(block));
            else letGo(blockKey(chosenId, block.ed.draft));
        }
    }

    teachers() {
        return this.state.data?.teachers ?? [];
    }

    // ---------- the teacher's details ----------

    /**
     * A key typed: kept in the draft, and that field's error goes (S5); nothing is sent until the field is finished.
     * @param event a field of the teacher's (data-field)
     */
    typeField(event: { target: { dataset: { field: string }, type?: string, checked?: boolean, value: string } }) {
        const { field } = event.target.dataset;
        const value = event.target.type === 'checkbox' ? event.target.checked : event.target.value;
        // Its fields are shown only with the teacher's editor open (the cast).
        this.update({ teacher: typed(this.state.teacher as TeacherEditor, field, value) });
    }

    /**
     * A field finished (left, ticked or picked): saved when it can be (SHOW-134).
     * @param event a field of the teacher's (data-field)
     */
    editField(event: { target: { dataset: { field: string }, type?: string, checked?: boolean, value: string } }) {
        this.typeField(event);
        this.finishTeacher();
    }

    /** Enter in a text field: saved now, or focus on the first field that stops it. */
    fieldKey(event: KeyboardEvent & { target: HTMLInputElement }) {
        if (event.key !== 'Enter' || event.target.tagName !== 'INPUT' || event.target.type === 'checkbox') return;
        event.preventDefault();
        const st = this.finishTeacher(true, true);
        const first = firstInError(TEACHER_ORDER, st?.errors);
        if (first) this.focusNext = `[data-panel="details"] [data-field="${first}"]`;
    }

    /** A list (role, how they get messages) left: its choice saves, never each step through it (SHOW-134). */
    finishField() {
        // Focus passing through a list unchanged sends nothing (and leaves an open question as it is).
        if (hasChanges(this.state.teacher?.ed)) this.finishTeacher();
    }

    /**
     * The teacher's draft finished: sent when it differs from what is saved and can be saved; a
     * change finished while one waits goes once that one is answered. While the admin is still
     * filling it in, only the fields they changed show their errors; `all` shows every one.
     * `byHand` (Try again, Enter, Add teacher) sends a held draft again; a new teacher is made only
     * by its press (TEACH-6).
     */
    finishTeacher(all: boolean = false, byHand: boolean = false): Editor | null {
        const st = this.state.teacher;
        if (!st) return null;
        const draft = st.ed.draft;
        const isNew = !draft.id;
        const out = finish(st, {
            // The teacher's editor holds a draft in draftOf's shape (the cast).
            check: (d) => this.checkTeacher(d as TeacherValues, st.ed.baseline),
            change: (record) => this.teacherChange(record),
            about: { kind: 'teacher', isNew, id: draft.id, known: isNew ? idsOf(this.teachers()) : null, key: teacherKey(draft.id), records: this.state.data },
            prefix: 'teacher',
            name: draft.name.trim() || (isNew ? `The new ${word('teacher', this.words)}` : NO_NAME),
            byHand,
            // Made only by its press; once pressed and waiting, a change finished meanwhile goes after it.
            explicit: isNew && !isWaiting(st)
        });
        const next = all ? out.st : { ...out.st, errors: touchedOnly(out.st.errors, out.st.ed) };
        if (out.change) this.send(out.change);
        // The status changes only when this finish has something to say.
        this.update({ teacher: next, ...(next.status !== st.status ? { status: next.status } : {}) });
        return next;
    }

    /** TEACH-6: the teacher's fields checked in words, or the record to send. */
    checkTeacher(draft: TeacherValues, baseline: TeacherValues | null | undefined) {
        const name = draft.name.trim();
        const email = draft.email.trim();
        const mobile = draft.mobile.trim();
        const employeeNumber = draft.employeeNumber.trim();
        const errors: Record<string, string> & { name?: string, role?: string, email?: string, mobile?: string, employeeNumber?: string } = {};
        if (!name) errors.name = `Give the ${word('teacher', this.words)} a name.`;
        else if (lengthOf(name) > LIMITS.name) errors.name = `Use ${LIMITS.name} characters or fewer.`;
        // Salesforce needs a role; a blank one would be refused.
        if (!draft.role) errors.role = 'Choose a role.';
        if (emailError(email, LIMITS.email)) errors.email = emailError(email, LIMITS.email);
        if (lengthOf(mobile) > LIMITS.mobile) errors.mobile = `Use ${LIMITS.mobile} characters or fewer.`;
        if (lengthOf(employeeNumber) > LIMITS.employeeNumber) errors.employeeNumber = `Use ${LIMITS.employeeNumber} characters or fewer.`;
        else if (!employeeNumber && (baseline?.employeeNumber ?? '').trim()) errors.employeeNumber = `Every ${word('teacher', this.state.data?.words)} needs an ID number.`;
        const days = this.dayFields(draft, baseline, errors);
        if (Object.keys(errors).length) return { errors, record: null };
        const record: { id?: Id, name: string, role?: string, qualifiedLead: boolean, email: string | null, mobile: string | null, active: boolean, firstDay?: DateText | null, inactiveFrom?: DateText | null, preferredChannel?: string | null, employeeNumber?: string | null } = { name, qualifiedLead: Boolean(draft.qualifiedLead), email: email || null, mobile: mobile || null, active: Boolean(draft.active), ...this.activeFields(draft, baseline), ...days };
        // How they get messages (TEACH-25): written only when one is chosen, or one held is set back to the default.
        if (draft.preferredChannel || baseline?.preferredChannel) record.preferredChannel = draft.preferredChannel || null;
        // TEACH-667 (D235, D280): their ID number, written only when typed and different from the one held; a new teacher who leaves it empty gets the next (DATA-64).
        if (employeeNumber && employeeNumber !== (baseline?.employeeNumber ?? '').trim()) record.employeeNumber = employeeNumber;
        // A role Kvell doesn't know (as it came from Salesforce) is never written back: Salesforce only
        // takes its own roles, so the stored one is left as it is.
        if (ROLES.includes(draft.role)) record.role = draft.role;
        if (draft.id) record.id = draft.id;
        if ('inactiveFrom' in days && draft.active === (baseline?.active ?? true)) LAST_DAY_TYPED.add(record);
        return { errors: {}, record };
    }

    /**
     * SHOW-854 (DATA-68, DATA-44): what First day and Last day write, each only when it was changed: the last day they work is the
     * day before the one they are inactive from. What is wrong with either goes into `errors`.
     */
    dayFields(draft: TeacherValues, baseline: TeacherValues | null | undefined, errors: Record<string, string>): { firstDay?: DateText | null, inactiveFrom?: DateText | null } {
        const hasFirst = draft.firstDay !== (baseline?.firstDay ?? '');
        const hasLast = draft.lastDay !== (baseline?.lastDay ?? '');
        if (hasFirst && draft.firstDay && !isDate(draft.firstDay)) errors['firstDay'] = NOT_A_DAY;
        if (hasLast && draft.lastDay && !isDate(draft.lastDay)) errors['lastDay'] = NOT_A_DAY;
        if ((hasFirst || hasLast) && isDate(draft.firstDay) && isDate(draft.lastDay) && draft.lastDay < draft.firstDay) errors[hasLast ? 'lastDay' : 'firstDay'] = 'The first day must be on or before the last day.';
        if (errors['firstDay'] || errors['lastDay']) return {};
        return { ...(hasFirst ? { firstDay: draft.firstDay || null } : {}), ...(hasLast ? { inactiveFrom: draft.lastDay ? addDays(draft.lastDay, 1) : null } : {}) };
    }

    /**
     * TEACH-59 (R5, D153): what Active writes. Left as it was, the teacher's own Active stays as saved (a
     * stop already planned for a later day is kept). Unticked while a new school year is prepared, they
     * stay active now and are inactive from its first day (one who would only start then or later is made inactive, stopFrom); ticked, any planned stop is cleared.
     */
    activeFields(draft: TeacherValues, baseline: TeacherValues | null | undefined): { active?: boolean, inactiveFrom?: DateText | null } {
        const held = draft.id ? this.teachers().find((t) => t.id === draft.id) : null;
        if (!held) return {};
        const toggled = Boolean(draft.active) !== Boolean(baseline?.active ?? true);
        if (!toggled) return { active: held.active !== false };
        if (draft.active) return { active: true, inactiveFrom: null };
        if (this.state.today !== this.state.realToday) return { active: held.active !== false, ...stopFrom(held, this.state.today as DateText) };
        return { active: false };
    }

    /**
     * TEACH-59 (SETUP-110): unticking Active while a new school year is prepared does what "Who isn't
     * returning" does: their usual blocks end the day before its first day, in the one change with
     * their record, so both routes leave the same result. Anything else is the record alone.
     * @param record the teacher's record, as checkTeacher makes it
     */
    teacherChange(record: { id?: Id, active?: boolean, inactiveFrom?: DateText | null }): object {
        const { today, realToday } = this.state;
        // SHOW-854: a last day typed is a day of its own, and leaves their usual week as it is.
        if (LAST_DAY_TYPED.has(record)) return { type: 'saveRecord', kind: 'teacher', record };
        // Made inactive with no day (stopFrom), their week still ends with the new year's first day.
        const on = record.inactiveFrom ?? (record.active === false ? today : null);
        if (!record.id || !on || today === realToday) return { type: 'saveRecord', kind: 'teacher', record };
        // The editor is open only on a screen drawn, which has today (the cast).
        const plan = planNotReturning(this.state.data, realToday as DateText, on, [record.id]);
        // Every change carries its kind (the cast).
        const ends = plan.ok ? plan.change.changes.filter((c) => (c as { kind?: string }).kind !== 'teacher') : [];
        if (!ends.length) return { type: 'saveRecord', kind: 'teacher', record };
        return { type: 'saveRecords', changes: [...ends, { type: 'saveRecord', kind: 'teacher', record }], how: 'notReturning', startDate: on, teacherIds: [record.id] };
    }

    /** Try again, after Salesforce refused (or another admin changed it too): the draft sent again, with the records as now read. */
    retryTeacher() {
        this.finishTeacher(true, true);
    }

    /** "Add teacher" at the end of a new teacher's form: the one press that makes them (TEACH-6). */
    createTeacher() {
        const st = this.finishTeacher(true, true);
        const first = firstInError(TEACHER_ORDER, st?.errors);
        if (first) this.focusNext = `[data-panel="details"] [data-field="${first}"]`;
    }

    /** Cancel (offered only while something isn't saved): back to the teacher as saved, or no new teacher at all. */
    cancelTeacher() {
        // Cancel is shown only with the teacher's editor open (the casts, here and below).
        const { draft } = (this.state.teacher as TeacherEditor).ed;
        letGo(teacherKey(draft.id));
        if (!draft.id) {
            this.focusNext = this.backTo(null, true);
            this.update({ chosenId: null, teacher: null, block: null, status: '' });
            return;
        }
        // Back on their row in the list (their place on the page), or on the card's heading when the search hides the row.
        const back = this.backTo(draft.id, false);
        this.focusNext = () => back() ?? this.root.querySelector('[data-editor-title]');
        this.update({ teacher: cancel(this.state.teacher as TeacherEditor), status: '' });
    }

    /**
     * Close (or Escape anywhere in the card) puts the teacher away (D68: one panel pattern): a
     * change that can be saved is sent, one that can't is kept and said in words, and focus goes back
     * to their place on the page (focusBack: their row, or Add when the search hides the row, or for a
     * new teacher; on the board, their card's name).
     */
    closePanel() {
        // Close (and Escape in the panel, panelKey) acts only with the teacher's editor open (the cast).
        const { draft } = (this.state.teacher as TeacherEditor).ed;
        const status = this.putAway();
        // A save still waiting goes on saying "Saving…", and its answer is said here when it comes.
        const left = status || this.state.status;
        // Back on their row (their place on the page), or on Add when the search hides it, or for a new teacher.
        this.focusNext = this.backTo(draft.id, true);
        this.update({ chosenId: null, teacher: null, block: null, copying: false, status: left });
    }

    /** Escape in the card closes it, unless a question or block form inside took the key first. */
    panelKey(event: KeyboardEvent) {
        if (event.key === 'Escape' && this.state.teacher && this.closable) this.closePanel();
    }

    /** Their week, at once: what can be saved is sent first, and what can't is kept (D108). */
    openWeek(event: Event) {
        event.preventDefault(); // a button to another screen, never a page address
        const teacherId = this.state.chosenId;
        this.putAway();
        this.dispatchEvent(new CustomEvent('navigate', { detail: { screen: 'teacher', teacherId } }));
    }

    /**
     * TEACH-660 (D211, D224): one of the card's sections (Week, Schedule, Contact, Role) opened or closed. While a
     * section is held open (a block's form open in Schedule, a field's error in Contact or Role), its heading does
     * nothing, so what the admin is working on is never hidden.
     * @param event a section's heading (data-fold)
     */
    toggleFold(event: { currentTarget: { dataset: { fold: 'week' | 'schedule' | 'contact' | 'role' | 'also' | 'erase' } } }) {
        const { fold } = event.currentTarget.dataset;
        const shown = this.view.folds?.[fold];
        if (!shown || shown.held) return;
        this.update({ folds: { ...this.state.folds, [fold]: !shown.open } });
    }

    /** TEACH-661: their week, shown as one row while every day is the same, shown day by day to change one. */
    showByDay() {
        this.focusNext = '.day[data-day] [data-action="change"], .day[data-day] [data-action="add-block"]';
        this.update({ byDay: true });
    }

    // ---------- the usual schedule ----------

    /** A block form opened: its kept draft when one wasn't saved (D108), else `values`. */
    openBlock(values: BlockForm, focus: string, status: string) {
        // TEACH-661: a block opened shows their week day by day from then on, so where focus goes back stays drawn.
        this.state = { ...this.state, byDay: true };
        const key = values.mode ? null : blockKey(this.state.chosenId, values);
        // What is kept under a block's key is its form's draft, kept (keptOf) (the cast).
        const held = key && (kept(key) as Kept | null | undefined);
        if (key) letGo(key);
        // A block's key is never empty, so held is what was kept or nothing (the cast).
        const back = key && this.takeBack(key, values, held as Kept | null | undefined);
        if (back) {
            this.focusNext = focus;
            this.update({ block: back, copying: false, justSaved: null, status: SAVING });
            return;
        }
        // A new block whose save was sent before the admin left, made since: opened as that block,
        // what was typed after it sent as a change to it, never a second one (SHOW-134).
        // A block form opens only on a screen drawn, which has today; what is kept under a block's key is
        // its form's draft (the casts).
        const mine = currentBlocks(this.state.data, this.state.chosenId, this.state.today as DateText);
        const landed = !values.id && held && madeFrom(held, mine, madeOf(held.draft as BlockForm));
        if (landed) {
            const form = { ...held.draft, key: values.key, id: landed.id };
            this.focusNext = focus;
            this.update({ block: resume({ draft: form, baseline: formOfBlock(landed, values.key) }), copying: false, justSaved: null, status: '' });
            this.finishBlock(true);
            return;
        }
        const st = held ? resume({ ...held, draft: { ...held.draft, key: values.key }, baseline: { ...held.baseline, key: values.key } }) : start(values);
        this.focusNext = focus;
        this.update({ block: st, copying: false, justSaved: null, status });
        // A kept draft shows what stops it; a new one is never made just by opening it (only an edit does).
        if (held) this.finishBlock(true, false, !values.id);
    }

    /** @param event a day's Add (data-day) */
    startBlock(event: { currentTarget: { dataset: { day: string } } }) {
        const day = Number(event.currentTarget.dataset.day);
        const status = this.finishAndKeepBlock();
        this.openBlock({ key: ++formKeys, id: null, day, weekday: String(day), kind: 'room', roomId: '', start: '', end: '', repeats: 'weekly', dates: '', weeks: '' }, '[data-form] [data-field="kind"]', status);
    }

    /**
     * Change opens the block in place, under its row (U7, D79): its fields, Move…, Copy… and, set
     * apart at the end, Remove. Pressed again while open, it closes, as Close does.
     * @param event a block's Change (data-id)
     */
    changeBlock(event: { currentTarget: { dataset: { id: Id } } }) {
        // A row is drawn only for a block in the records (the cast).
        const b = this.blockById(event.currentTarget.dataset.id) as UsualBlock;
        if (this.state.block?.ed.draft.id === b.id) {
            this.closeBlockForm();
            return;
        }
        const status = this.finishAndKeepBlock();
        this.openBlock(formOfBlock(b, ++formKeys), '[data-form] [data-field="kind"]', status);
    }

    /**
     * Move… or Copy… (TEACH-44), from the block opened in place: the same small form as on a
     * teacher's week, with the day and times only, in the same place; sent by its own button.
     * @param event a block's Move… or Copy… (data-id, data-action)
     */
    startMove(event: { currentTarget: { dataset: { id: Id, action: string } } }) {
        const { id, action } = event.currentTarget.dataset;
        // A row is drawn only for a block in the records (the cast).
        const b = this.blockById(id) as UsualBlock;
        const status = this.finishAndKeepBlock();
        const values: BlockForm = { ...formOfBlock(b, ++formKeys), mode: action === 'copy-block' ? 'copy' : 'move' };
        this.openBlock(values, '[data-form] [data-field="weekday"]', status || this.state.status);
    }

    /**
     * A block's field changed: its error goes (S5). Start and end share one error; a new kind also
     * clears the room's, which only a room block needs. A field finished saves the block when it can.
     * @param event a field of the block form's (data-field)
     */
    editBlock(event: { target: { dataset: { field: string }, value: string } }) {
        this.typeBlock(event);
        this.finishBlock();
    }

    /**
     * A list in the block form changed: kept in the draft only, saved once the list is left (SHOW-134).
     * @param event a field of the block form's (data-field)
     */
    typeBlock(event: { target: { dataset: { field: string }, value: string } }) {
        const { field } = event.target.dataset;
        const groups = [['start', 'end', 'times'], ['kind', 'roomId'], ['repeats', 'dates', 'weeks']];
        // The block form's fields are shown only with it open (the cast).
        this.update({ block: typed(this.state.block as BlockEditor, field, event.target.value, groups) });
    }

    /**
     * TEACH-56: "Add a date" for a block on chosen dates: a date read is added to its dates (once, in
     * order), the box empties for the next, and the block saves as any finished field does. Text that
     * isn't a date stays in the box, said by the box, and adds nothing.
     * @param event the Add a date field's `change`
     */
    addBlockDate(event: { target: { value: string } }) {
        const date = event.target.value;
        if (!isDate(date)) return;
        event.target.value = '';
        // Add a date is shown only with the block form open (the casts).
        const dates = [...new Set([...datesOf({ dates: (this.state.block as BlockEditor).ed.draft.dates }), date])].sort().join(',');
        this.update({ block: typed(this.state.block as BlockEditor, 'dates', dates, [['repeats', 'dates']]) });
        this.finishBlock();
    }

    /**
     * TEACH-56: a chosen date's Remove takes it off the block's dates, and the block saves.
     * @param event a chosen date's Remove (data-date)
     */
    removeBlockDate(event: { currentTarget: { dataset: { date: DateText } } }) {
        const gone = event.currentTarget.dataset.date;
        // A chosen date's Remove is shown only with the block form open (the casts).
        const dates = datesOf({ dates: (this.state.block as BlockEditor).ed.draft.dates }).filter((d) => d !== gone).join(',');
        this.focusNext = '[data-form] [data-field="addDate"]';
        this.update({ block: typed(this.state.block as BlockEditor, 'dates', dates, [['repeats', 'dates']]) });
        this.finishBlock();
    }

    /**
     * TEACH-68 (R45): a week's tick in the block form: the block is in the weeks ticked, every week when
     * all are; saved as any finished field is.
     * @param event a week's tick (data-week)
     */
    tickBlockWeek(event: { target: { dataset: { week: string }, checked: boolean } }) {
        const cycle = cycleWeeks(this.state.data?.center);
        const week = Number(event.target.dataset.week);
        // The weeks are shown only with the block form open (the cast).
        const was = (this.state.block as BlockEditor).ed.draft.weeks ?? '';
        const all = Array.from({ length: cycle }, (_, i) => i + 1);
        const ticked = new Set(was === '' ? all : was === 'none' ? [] : weeksOf({ weeks: was }));
        if (event.target.checked) ticked.add(week);
        else ticked.delete(week);
        const weeks = ticked.size === 0 ? 'none' : all.every((w) => ticked.has(w)) ? '' : [...ticked].sort((a, b) => Number(a) - Number(b)).join(',');
        this.update({ block: typed(this.state.block as BlockEditor, 'weeks', weeks, [['repeats', 'dates', 'weeks']]) });
        this.finishBlock();
    }

    /**
     * TEACH-68: the week switch: the usual schedule shows that week of the cycle.
     * @param event a week's button (data-week)
     */
    chooseWeek(event: { currentTarget: { dataset: { week: string } } }) {
        const status = this.finishAndKeepBlock();
        this.update({ shownWeek: Number(event.currentTarget.dataset.week), block: null, copying: false, copyingWeek: false, status });
    }

    /** The arrow keys move between the weeks, as between any tabs, choosing the one moved to. */
    moveWeek(event: KeyboardEvent) {
        const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
        if (!step) return;
        event.preventDefault();
        const cycle = cycleWeeks(this.state.data?.center);
        // Moved only with the switch shown (the cast).
        const shown = (this.view.schedule as { weeks: { shown: number } }).weeks.shown;
        const next = ((shown - 1 + step + cycle) % cycle) + 1;
        this.focusNext = `[data-weeks] [data-week="${next}"]`;
        this.chooseWeek({ currentTarget: { dataset: { week: String(next) } } });
    }

    /** TEACH-69: "Copy week 2 to the other weeks" asks first. */
    askCopyWeek() {
        const note = this.finishAndKeepBlock();
        this.focusNext = '[data-action="copy-week-yes"]';
        this.update({ copyingWeek: true, copying: false, block: null, status: note });
    }

    cancelCopyWeek() {
        this.focusNext = '[data-action="copy-week"]';
        this.update({ copyingWeek: false });
    }

    /** Escape on the copy-week question cancels it. */
    copyWeekKey(event: KeyboardEvent) {
        if (escapeKeeps(event)) this.cancelCopyWeek();
    }

    /** TEACH-69: the week shown made every week's, from today on, with a token of its own. */
    copyWeek() {
        this.focusNext = '[data-action="copy-week"]';
        if (this.scheduleSaving()) {
            this.update({ copyingWeek: false, status: SCHEDULE_SAVING });
            return;
        }
        // Asked only with the schedule shown (the cast).
        const week = (this.view.schedule as { weeks: { shown: number } }).weeks.shown;
        // Asked only on a screen drawn, which has today, with a teacher chosen (the casts).
        const plan = planChange(this.state.data, this.state.today as DateText, { action: 'copyWeek', teacherId: this.state.chosenId as Id, week }, this.state.realToday as DateText);
        if (!plan.ok || !plan.change) {
            this.update({ copyingWeek: false, status: plan.ok ? 'Every week is already the same.' : plan.why });
            return;
        }
        this.sendAction(plan.change, { failed: "The copy wasn't made" });
        this.update({ copyingWeek: false, status: plan.said });
    }

    /** A list in the block form left: its choice saves. */
    finishBlockField() {
        // Focus passing through a list unchanged sends nothing (and leaves "Remove it?" asked).
        if (hasChanges(this.state.block?.ed)) this.finishBlock();
    }

    /**
     * The block form finished: sent as the one change its Save used to send, when it can be;
     * otherwise its errors show (only on the fields changed, unless `all`). Move… and Copy… wait for their button.
     * `byHand` (Try again) sends a held draft again.
     */
    finishBlock(all: boolean = false, byHand: boolean = false, noCreate: boolean = false): Editor | null {
        const st = this.state.block;
        if (!st || st.ed.draft.mode) return st;
        const form = st.ed.draft;
        // A block form is open only with a teacher chosen (the cast).
        const teacherId = this.state.chosenId as Id;
        // A block form is open only on a screen drawn, which has today (the cast).
        const today = this.state.today as DateText;
        // Planned against the records as they are when the change goes: this screen's while it is
        // shown, else the latest the frame holds (a change sent after the screen has gone, SHOW-134).
        const records = () => (this.connected === false ? latestRecords() ?? this.state.data : this.state.data);
        let lands: Fields | null | undefined = null; // where this change lands once saved: the block a later change goes to
        // The block a draft changes: its own while it still applies; once this save has ended it
        // and started a new one from today (a block that applied before today, TEACH-9), the new
        // one, so a change queued behind it never ends the old block again or makes another.
        const target: (draft: BlockForm, data: Records | undefined) => BlockForm = (draft, data) => {
            if (!draft.id || !lands) return draft;
            const mine = currentBlocks(data, teacherId, today);
            if (mine.some((b) => b.id === draft.id)) return draft;
            // Checked just above (the cast).
            const landed = mine.find((b) => sameBlock(b, lands as Fields));
            return landed ? { ...draft, id: landed.id } : draft;
        };
        const planOf: (draft: BlockForm) => Plan = (draft) => {
            const data = records();
            // Today's too, with the screen drawn (the cast).
            return planChange(data, today, { action: 'save', teacherId, block: target(draft, data) }, this.state.realToday as DateText);
        };
        const plan = planOf(form);
        // A refused plan lands nowhere (the cast).
        lands = (plan as { lands?: Fields }).lands;
        if (plan.ok && !plan.change) {
            // What the records already hold: nothing to send.
            const next: Editor = { ...st, ed: edited(form), errors: {}, held: '' };
            this.update({ block: next });
            return next;
        }
        const day = weekdayNumber(form.weekday);
        const out = finish(st, {
            // Planned from the draft given, so a change finished later and sent after the editor closed is planned again.
            check: (draft) => {
                // The block form's editor holds a form's draft (the cast).
                const p = sameValues(draft, form) ? plan : planOf(draft as BlockForm);
                return p.ok && p.change ? { errors: {}, record: p } : { errors: p.ok ? {} : p.errors, record: null };
            },
            // The record given is the plan check gave; a refused plan lands nowhere; the records are held on a
            // screen drawn (the casts).
            change: (p) => (p as { change: object }).change,
            about: { kind: 'block', isNew: !form.id, teacherId, formKey: form.key, lands: (plan as { lands?: Fields }).lands, known: idsOf((this.state.data as Records).usualBlocks), key: blockKey(teacherId, form) },
            prefix: 'block',
            name: blockName(form, day),
            byHand,
            // Opening a kept new block shows what stops it, and makes nothing.
            explicit: noCreate && !form.id
        });
        const next = all ? out.st : { ...out.st, errors: touchedOnly(out.st.errors, out.st.ed, BLOCK_ERROR_OF) };
        if (out.change) this.send(out.change);
        this.update({ block: next, ...(next.status !== st.status ? { status: next.status } : {}), ...(out.change ? { justSaved: null } : {}) });
        return next;
    }

    /** Try again, after Salesforce refused the block: sent again, or focus on what stops it. */
    retryBlock() {
        const st = this.finishBlock(true, true);
        // Try again is shown only with the block form open (the cast).
        if (firstInError(BLOCK_ORDER, (st as Editor).errors)) this.focusNext = '[data-form] [aria-invalid="true"], [data-form] [data-invalid="true"]';
    }

    /** Cancel: a Move… or Copy… form closes sending nothing; a block form is put back as saved, a new one dropped. */
    cancelBlock() {
        // Cancel is shown only with the block form open (the cast).
        const st = this.state.block as BlockEditor;
        const form = st.ed.draft;
        if (!form.mode) letGo(blockKey(this.state.chosenId, form));
        if (form.mode || !form.id) {
            this.closeBlock('', this.blockOpener());
            return;
        }
        this.update({ block: cancel(st), status: '' });
    }

    /** Close the form: what can be saved is sent, what can't is kept and said in words. */
    closeBlockForm() {
        const opener = this.blockOpener();
        const status = this.finishAndKeepBlock();
        this.closeBlock(status || this.state.status, opener);
    }

    /** Escape closes the form like Close. */
    blockFormKey(event: KeyboardEvent) {
        if (event.key !== 'Escape') return;
        event.stopPropagation(); // the form closes, not the whole panel
        this.closeBlockForm();
    }

    /** Where focus goes back to when the block's form closes: the block's Change, or its day's add button. */
    blockOpener() {
        // Asked only with the block form open (the cast).
        const form = (this.state.block as BlockEditor).ed.draft;
        if (!form.id) return `.day[data-day="${form.day}"] [data-action="add-block"]`;
        return `[data-block="${form.id}"] [data-action="change"]`;
    }

    /** After a save, focus lands on the Change of the row marked Saved, or on its day's add button. */
    landedFocus(lands: Fields | null | undefined): string | undefined {
        if (lands && repeatOf(lands) === 'dates') return '.day_dates .block_saved [data-action="change"]';
        return lands ?`[data-day="${lands.weekday}"] .block_saved [data-action="change"], .day[data-day="${lands.weekday}"] [data-action="add-block"]` : undefined;
    }

    /**
     * Close the block form, by default back on its day's add button (a block on no real day has none).
     * Asked only with the block form open (the cast in `focus`).
     */
    closeBlock(status: string, focus: string | undefined = `.day[data-day="${(this.state.block as BlockEditor).ed.draft.day}"] [data-action="add-block"]`, more: Partial<State> = {}) {
        this.focusNext = focus;
        this.update({ block: null, status, ...more });
    }

    /** Move… or Copy…'s button: refused in words by the field (TEACH-41), or sent as one change (TEACH-42). */
    saveMove(form: BlockForm & { mode: 'move' | 'copy', id: Id }) {
        if (waiting(this.actions, { key: form.key })) return; // still being saved: a second press sends nothing
        if (this.scheduleSaving(form.id)) {
            this.update({ status: SCHEDULE_SAVING });
            return;
        }
        const to = { weekday: form.weekday, start: form.start, end: form.end };
        // Move… and Copy… are open only on a screen drawn, which has today (the casts).
        const plan = planChange(this.state.data, this.state.today as DateText, { action: form.mode, blockId: form.id, to }, this.state.realToday as DateText);
        if (!plan.ok) {
            this.focusNext = '[data-form] [aria-invalid="true"], [data-form] [data-invalid="true"]';
            // Its form is open (the cast).
            this.update({ block: { ...(this.state.block as BlockEditor), errors: plan.errors } });
            return;
        }
        if (!plan.change) {
            this.closeBlock(plan.said, this.blockOpener());
            return;
        }
        this.sendAction(plan.change, { key: form.key, blockId: form.id, failed: plan.failed, closedFailed: this.closedFailed(form), lands: plan.lands });
        // Its form is open (the cast).
        this.update({ block: { ...(this.state.block as BlockEditor), errors: {} }, status: plan.said });
    }

    /** Move… or Copy…'s own button. */
    saveMoveForm() {
        // Move… or Copy…'s button is on its form, opened on a block (startMove) (the cast).
        this.saveMove((this.state.block as BlockEditor).ed.draft as BlockForm & { mode: 'move' | 'copy', id: Id });
    }

    /**
     * A save still waits that is about to change block `blockId` (its form's change, one handed to
     * the screen, or an action on it), or, with no block given (Copy the first day, which replaces
     * every day), any save to this teacher's usual schedule. An action planned now would be planned
     * against a block that save may end and replace (TEACH-9), so it sends nothing and says so.
     */
    scheduleSaving(blockId?: Id): boolean {
        const teacherId = this.state.chosenId;
        const about: (a: { kind?: unknown, teacherId?: unknown, draft?: { id?: unknown } } | null | undefined) => boolean = (a) => a?.kind === 'block' && a.teacherId === teacherId && (!blockId || a.draft?.id === blockId);
        const form = this.state.block;
        // isWaiting says there is a form (the cast).
        return (isWaiting(form) && (!blockId || (form as BlockEditor).ed.draft.id === blockId))
            // A save handed here carries its kind, teacher and draft (finishTeacher, finishBlock); an action its
            // block (sendAction) (the casts).
            || waiting(this.away, about as (a: About) => boolean)
            || waiting(this.actions, (a) => !blockId || (a as Action | undefined)?.blockId === blockId);
    }

    /** An action sent with a token of its own, settled only by the answer to it (answerAction). */
    sendAction(change: object, about: Action) {
        const out = track(this.actions, change, about, 'block');
        this.actions = out.saves;
        this.send(out.change);
    }

    // ---------- dragging a block to another day (TEACH-44) ----------

    /**
     * A block row pressed with a mouse or pen (not on one of its buttons) may be dragged; touch keeps Move… and Copy….
     * @param event a block's row (data-block)
     */
    pressBlock(event: PointerEvent & { target: Element, currentTarget: HTMLElement & { dataset: { block: Id } } }) {
        if (event.button !== 0 || event.pointerType === 'touch' || event.target.closest('button')) return;
        const id = event.currentTarget.dataset.block;
        // A row is drawn only for a block in the records, on a screen drawn, which has today (the casts).
        if (!canMove(this.blockById(id) as UsualBlock, this.state.today as DateText)) return;
        this.rowDrag = { id, pointerId: event.pointerId, x: event.clientX, y: event.clientY, dragging: false };
        event.currentTarget.setPointerCapture?.(event.pointerId);
    }

    /** Past a few pixels it is a drag: the day under the pointer is the drop target, shown with what dropping there would do. */
    dragBlock(event: PointerEvent) {
        const drag = this.rowDrag;
        if (!drag || event.pointerId !== drag.pointerId) return;
        if (!drag.dragging && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < DRAG_START_PX) return;
        drag.dragging = true;
        // A drag starts only on a block in the records, and a reload without it ends the drag (set data) (the cast).
        const b = this.blockById(drag.id) as UsualBlock;
        const copy = event.ctrlKey || event.metaKey;
        // The template is this component's shadow root; each day's section carries its number (the casts).
        const over = [...(this.root.querySelectorAll('.day[data-day]') as NodeListOf<HTMLElement & { dataset: { day?: string } }>)].find((section) => {
            const box = section.getBoundingClientRect();
            return section.dataset.day && event.clientY >= box.top && event.clientY < box.bottom;
        });
        const day = over ? Number(over.dataset.day) : null;
        // Over its own day a move goes nowhere; a copy there is checked like any other.
        if (!day || (day === weekdayNumber(b.weekday) && !copy)) {
            if (this.state.drop) this.update({ drop: null });
            return;
        }
        // A plan answered ok has no why (the cast).
        const drop = { id: b.id, day, copy, refused: (this.dropPlan(b, day, copy) as { why?: string }).why ?? '' };
        const was = this.state.drop;
        if (!was || was.day !== drop.day || was.copy !== drop.copy || was.refused !== drop.refused) this.update({ drop });
    }

    /** Dropped: saved as one change (TEACH-42), or refused in words with nothing sent (TEACH-41). */
    dropBlock(event: PointerEvent) {
        const drag = this.rowDrag;
        if (!drag || event.pointerId !== drag.pointerId) return;
        this.rowDrag = null;
        const { drop } = this.state;
        if (!drop) return;
        // A drop is shown only for a block in the records: a reload without it ends the drag (set data) (the cast).
        const b = this.blockById(drop.id) as UsualBlock;
        const plan = this.dropPlan(b, drop.day, drop.copy);
        if (!plan.ok) {
            this.update({ drop: null, status: `${plan.why} Nothing was ${drop.copy ? 'copied' : 'moved'}.` });
            return;
        }
        if (!plan.change) {
            this.update({ drop: null, status: plan.said });
            return;
        }
        // An open block form goes with the drop: what it holds is saved or kept, as Close does (none for this block's own form).
        const own = this.state.block?.ed.draft.id === b.id;
        const note = own ? '' : this.finishAndKeepBlock();
        // Its own form is open (the cast).
        if (own) letGo(blockKey(this.state.chosenId, (this.state.block as BlockEditor).ed.draft));
        if (this.scheduleSaving(b.id)) {
            this.update({ drop: null, block: null, status: [note, SCHEDULE_SAVING].filter(Boolean).join(' ') });
            return;
        }
        this.sendAction(plan.change, { blockId: b.id, failed: plan.failed, lands: plan.lands });
        this.update({ drop: null, block: null, status: [plan.said, note].filter(Boolean).join(' ') });
    }

    /** Block `b` dropped on another day, keeping its times: by the usual-schedule rules (TEACH-41, TEACH-42). */
    dropPlan(b: UsualBlock, day: number, copy: boolean): Plan {
        // Dragged only on a screen drawn, which has today (the casts).
        return planChange(this.state.data, this.state.today as DateText, { action: copy ? 'copy' : 'move', blockId: b.id, to: { weekday: day, start: b.start, end: b.end } }, this.state.realToday as DateText);
    }

    /** Pointer lost (cancelled, or its capture lost), or Escape while dragging: nothing is moved. */
    cancelDrag() {
        if (!this.rowDrag) return;
        this.rowDrag = null;
        if (this.state.drop) this.update({ drop: null });
    }

    dragKey(event: KeyboardEvent) {
        if (event.key === 'Escape' && this.rowDrag) {
            event.stopPropagation(); // the drag stops, not the whole panel
            this.cancelDrag();
        }
    }

    /**
     * Remove asks first ("Remove it?"), in the block's row, like every Remove in Kvell (SHOW-135).
     * @param event a block's Remove (data-id)
     */
    askRemove(event: { currentTarget: { dataset: { id: Id } } }) {
        this.focusNext = '[data-action="remove-yes"]';
        this.update({ removing: ask(event.currentTarget.dataset.id, 'Remove it?'), justSaved: null });
    }

    /** @param event a block's Keep (data-id) */
    keepBlock(event: { currentTarget: { dataset: { id: Id } } }) {
        this.keep(event.currentTarget.dataset.id);
    }

    /** A Move or Copy refused after its form closed: "Ana Example's block on Tuesday (Toddlers) wasn't moved". */
    closedFailed(form: BlockForm & { id: Id }): string {
        // Asked once its Move… or Copy… is planned, which needs the block in the records (the cast).
        const b = this.blockById(form.id) as UsualBlock;
        const teacher = this.teachers().find((t) => t.id === this.state.chosenId);
        const day = weekdayNumber(b.weekday);
        const on = isWeekday(day) ? `on ${DAY_NAMES[day]}` : "that isn't on a weekday";
        return `${nameOf(teacher)}'s block ${on} (${blockWhat(b, this.state.data)}) wasn't ${form.mode === 'copy' ? 'copied' : 'moved'}`;
    }

    /** Escape on "Remove it?" keeps the block, as Keep does. */
    removeKey(event: KeyboardEvent & { currentTarget: { dataset: { id: Id } } }) {
        const { id } = event.currentTarget.dataset;
        if (isAsked(this.state.removing, id) && escapeKeeps(event)) this.keep(id);
    }

    keep(id: Id) {
        this.focusNext = `[data-form] [data-action="remove"][data-id="${id}"]`;
        this.update({ removing: NOT_ASKING });
    }

    /**
     * Removed (after "Remove it?"), with a token of its own: said removed, or why not, once its answer comes (SHOW-135).
     * @param event a block's Yes, remove (data-id)
     */
    removeBlock(event: { currentTarget: { dataset: { id: Id } } }) {
        // A row is drawn only for a block in the records (the cast).
        const b = this.blockById(event.currentTarget.dataset.id) as UsualBlock;
        const open = this.state.block;
        const own = open?.ed.draft.id === b.id;
        // Its own form is open (the casts).
        if (own) letGo(blockKey(this.state.chosenId, (open as BlockEditor).ed.draft));
        const note = open && !own ? this.finishAndKeepBlock() : '';
        if (own && isWaiting(open)) this.away = merge(this.away, (open as BlockEditor).saves);
        if (this.scheduleSaving(b.id)) {
            this.update({ block: null, status: [note, SCHEDULE_SAVING].filter(Boolean).join(' ') });
            return;
        }
        // Asked only on a screen drawn, which has today; a removal is never refused and always sends (planRemove)
        // (the casts).
        const plan = planChange(this.state.data, this.state.today as DateText, { action: 'remove', blockId: b.id }, this.state.realToday as DateText) as { change: object, said: string };
        this.sendAction(plan.change, { blockId: b.id, failed: "The block wasn't removed" });
        // The Remove button goes with the block: land on its day's add button instead.
        this.focusNext = `.day[data-day="${weekdayNumber(b.weekday)}"] [data-action="add-block"]`;
        this.update({ block: null, status: [plan.said, note].filter(Boolean).join(' ') });
    }

    askCopy() {
        // Copy… is shown only on a teacher's schedule (the cast).
        const refused = (this.view.schedule as { copy: { refused: string } }).copy.refused;
        const note = this.finishAndKeepBlock();
        if (refused) {
            this.update({ copying: false, block: null, byDay: true, status: [note, refused].filter(Boolean).join(' ') });
            return;
        }
        this.focusNext = '[data-action="copy-yes"]';
        // TEACH-661: once copied every day may be the same; the week stays day by day, so Copy keeps its place for focus.
        this.update({ copying: true, block: null, byDay: true, status: note });
    }

    cancelCopy() {
        this.focusNext = '[data-action="copy"]';
        this.update({ copying: false });
    }

    /** Escape on the copy question cancels it, as Cancel does. */
    copyKey(event: KeyboardEvent) {
        if (escapeKeeps(event)) this.cancelCopy();
    }

    /** The first open weekday's blocks replace every other open weekday's, from today on, with a token of its own. */
    copyFirstDay() {
        // The records may have changed since the question was asked: checked again, nothing is sent
        // rather than empty the other days and then have Salesforce refuse the copies.
        this.focusNext = '[data-action="copy"]';
        if (this.scheduleSaving()) {
            this.update({ copying: false, status: SCHEDULE_SAVING });
            return;
        }
        // Asked only on a screen drawn, which has today, with a teacher chosen (the casts).
        const plan = planChange(this.state.data, this.state.today as DateText, { action: 'copyFirstDay', teacherId: this.state.chosenId as Id }, this.state.realToday as DateText);
        if (!plan.ok) {
            this.update({ copying: false, status: plan.why });
            return;
        }
        // A copy planned always sends (planCopyFirstDay) (the cast).
        this.sendAction(plan.change as object, { failed: "The copy wasn't made" });
        this.update({ copying: false, status: plan.said });
    }

    blockById(id: Id): UsualBlock | undefined {
        // Asked only on a screen drawn, which has the records, and they always hold the usual blocks
        // (kvellRecords) (the casts).
        return ((this.state.data as Records).usualBlocks as UsualBlock[]).find((b) => b.id === id);
    }

    send(change: object) {
        this.dispatchEvent(new CustomEvent('save', { detail: { change } }));
    }
}

// ---------- what the template shows ----------

/**
 * A draft typed while the teacher it made was arriving, now that teacher's: the ID number the door gave them is theirs when the
 * draft's was left empty (a new teacher's number is made by the door, DATA-64), so nothing typed is refused for it (TEACH-667).
 */
function adopting(draft: Readonly<Record<string, unknown>>, made: Teacher, today: DateText | undefined): TeacherValues {
    const typed = String(draft['employeeNumber'] ?? '');
    return { ...draft, id: made.id, employeeNumber: typed.trim() ? typed : draftOf(made, today).employeeNumber } as TeacherValues;
}

/** A teacher as the editor holds them; Active as of `on`, the day the card works from (R5, TEACH-59). */
function draftOf(t: Teacher, on: DateText | undefined): TeacherValues {
    return { id: t.id, name: t.name ?? '', role: t.role ?? '', qualifiedLead: Boolean(t.qualifiedLead), email: t.email ?? '', mobile: t.mobile ?? '', employeeNumber: t.employeeNumber ?? '', preferredChannel: t.preferredChannel ?? '', active: !hasLeft(t, on), firstDay: t.firstDay ?? '', lastDay: isDate(t.inactiveFrom) ? addDays(t.inactiveFrom as DateText, -1) : '' };
}

function weekdayNumber<T>(value: T): T | number {
    return typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value;
}

function isWeekday(n: unknown): n is number {
    // Number.isInteger says it is a number (the casts).
    return Number.isInteger(n) && (n as number) >= 1 && (n as number) <= 7;
}

/** A block form's name in what is said of its save: by its day, or its chosen dates (TEACH-56). */
function blockName(form: BlockForm, day: unknown): string {
    if (repeatOf(form) === 'dates') return form.id ? 'The block on chosen dates' : 'The new block on chosen dates';
    // A new block's day is the one whose Add opened it (startBlock) (the cast).
    if (!form.id) return `The new block on ${DAY_NAMES[(form.day as number)]}`;
    return `The block ${isWeekday(day) ? `on ${DAY_NAMES[day]}` : "that isn't on a weekday"}`;
}

export function roleLabel(role: string | null | undefined, words: CenterWords): string {
    // includes is asked of anything; a role it finds is one of the words (the casts).
    if (ROLES.includes(role as string)) return Word(role as string, words);
    return role ? String(role) : 'No role';
}

function nameOf(record: { name?: string } | null | undefined): string {
    return record?.name?.trim() || NO_NAME;
}


function timesOf(start: string | undefined, end: string | undefined): string {
    return checkTimes(start, end) === 'notATime' ? `${start || '?'} to ${end || '?'}` : spoken(start, end);
}

/** TEACH-58: the day the screen works from: a new school year's first day while it is later than today, else today. */
export function workingDay(from: DateText | '' | null | undefined, today: DateText | undefined): DateText | undefined {
    // isDate says it is a date (the casts).
    return isDate(from) && today && (from as DateText) > today ? (from as DateText) : today;
}

/** What the card's template shows: the teacher's editor, their usual schedule and the three sections. */
export function cardView(state: State) {
    const { data } = state;
    const words = data?.words;
    const rooms = data?.rooms ?? [];
    const roomsById = new Map(rooms.map((r) => [r.id, r]));
    const draft = state.teacher?.ed.draft;
    // TEACH-670 (D282): someone whose details were erased reads "Former teacher", with nothing that edits them.
    const record = draft?.id ? (data?.teachers ?? []).find((t) => t.id === draft.id) : undefined;
    const erased = Boolean(record?.erased);
    // In a center moved over (kvellPersonDesk's departmentsOf): the days for everyone there once it has several departments;
    // the other card only for someone who opens more than one.
    return {
        // SHOW-854: First day and Last day; SHOW-851: a card in another department.
        days: Boolean(data?.['severalDepartments']),
        also: Boolean(data?.['departments'] && record && !erased && state.realToday),
        editor: editorView(state, words, data?.center),
        activeHint: activeHint(state),
        // TEACH-4, TEACH-59, TEACH-667: Contact and Role edit the person, so are gone once they are erased.
        editable: !erased,
        // TEACH-670: said in one line under "Former teacher".
        erased,
        // TEACH-668 (ACCESS-52, D282): "Erase this person", last, only for someone who may erase, and only on the card of
        // someone inactive as the door means it (on the location's own today) and not erased yet; apart from everyday work.
        erase: Boolean(record && !erased && data?.['canErase'] === true && isInactive(record, state.realToday)),
        // Week, their week at a glance, once the records and today have come; kept for someone erased (TEACH-671).
        week: Boolean(draft?.id && data && state.today),
        // Only once the records and today have come is a teacher open (the page draws the card then); never for someone erased.
        schedule: draft?.id && data && state.today && !erased ? scheduleView(state, words, rooms, roomsById) : null,
        // D224: worked out only while Week is open.
        glance: draft?.id && data && state.today && state.folds.week ? glanceView(data, draft.id, state.today, state.realToday, words, roomsById) : null,
        folds: foldsView(state)
    };
}

/**
 * TEACH-665 (D224): the teacher's week at a glance, in Week: each day the center opens in the week of the day the
 * card works from (TEACH-58), with where they are that day as Coverage plans it: each place in turn (a break or
 * planning time left out of the places), from their first time there to their last; "Absent" when out all day,
 * "Not available" when that is all there is of it (R61), "Not scheduled".
 * A day the plan can't be had for says why as every screen does (ACT-2): "Loading…" while its records are asked
 * for (`firstUnloaded`), the opening hours to check, or the rules to reload.
 * @param today the day the card works from
 */
function glanceView(data: Records, teacherId: Id, today: DateText, realToday: DateText | undefined, words: CenterWords, roomsById: Map<Id, Room>) {
    // D214, SHOW-640: the week of the day the card works from, or of the next open day when that day is closed.
    const start = startDay(data, today);
    const monday = addDays(start, 1 - weekdayOf(start));
    let firstUnloaded: DateText | null = null;
    const days = weekDays(data.center).map((weekday) => {
        const date = addDays(monday, weekday - 1);
        const held = heldDay(data, date);
        const name = `${shortDate(date)}${date === realToday ? ' (today)' : ''}`;
        if (held.status === 'notLoaded') {
            firstUnloaded = firstUnloaded ?? date;
            return { key: date, date, name, text: 'Loading…' };
        }
        if (!held.plan) return { key: date, date, name, text: unworkableText(undefined, held, words) };
        // TEACH-820: a time they aren't available counts here only inside the hours the day opens, or where they're planned.
        const planned = plannedAway(held.plan, data).filter((p) => p.teacherId === teacherId);
        const hours = held.plan.hours;
        const segments = (held.plan.teachers.find((t) => t.teacherId === teacherId)?.segments ?? []).filter((s) =>
            s.place !== 'notHere' || planned.some((p) => p.start < s.end && p.end > s.start) || Boolean(hours && s.start < hours.close && s.end > hours.open));
        const shown = segments.filter((s) => s.place !== 'break' && s.place !== 'planning');
        // With nothing planned, only a day that is all such time is said to be; part of one leaves them not scheduled.
        const partOnly = !planned.length && shown.every((s) => s.place === 'notHere' && !(hours && s.start <= hours.open && s.end >= hours.close));
        if (!shown.length || partOnly) return { key: date, date, name, text: 'Not scheduled' };
        // whereWords reads only the stretch's place and room (the cast).
        const labels = shown.map((s) => whereWords(s as import('c/kvellWhere').Where, words, {
            name: (id) => nameOf(roomsById.get(id as Id))
        }).label);
        const places = labels.filter((l, i) => l !== labels[i - 1]).join(', ');
        // The times are those they are there, a break or planning time included: out or not available all day, only the word.
        const there = segments.filter((sg) => sg.place !== 'absent' && sg.place !== 'notHere');
        if (!there.length) return { key: date, date, name, text: places };
        return { key: date, date, name, text: `${places} · ${spoken(there[0].start, there[there.length - 1].end)}` };
    });
    return { label: `Week of ${monthDay(monday)}`, days, firstUnloaded };
}

/**
 * TEACH-59: under Active: that past days are kept, a stop planned for a later day, and while a new
 * school year is prepared, that unticking takes effect from its first day.
 */
function activeHint(state: State): string {
    const id = state.teacher?.ed.draft.id;
    const t = id ? (state.data?.teachers ?? []).find((x) => x.id === id) : null;
    const { today, realToday } = state;
    if (today && realToday && today !== realToday) {
        // Ticked as saved: unticking stops them at the first day. Unticked as saved: ticking takes effect today.
        const saved = state.teacher?.ed.baseline?.active ?? true;
        const schedule = word('usualSchedule', state.data?.words);
        if (saved) return `Unticked, nothing changes until ${longDate(today, realToday)}, the new ${yearWord(sheetOf(state.data?.center), state.data?.words)}'s first day: their ${schedule} ends the day before and they are inactive from then. Past days are kept.`;
        // One stopping on a day still ahead: ticking takes effect today, and an ended schedule stays ended.
        // isDate says it is a date (the cast).
        if (t && t.active !== false && isDate(t.inactiveFrom) && (t.inactiveFrom as DateText) > realToday) {
            return `Ticked, they are active again from today, not only from ${longDate(t.inactiveFrom, realToday)}. Their ${schedule} that was ended doesn't come back: Undo brings it back. Past days are kept.`;
        }
        return 'Past days are kept.';
    }
    // TEACH-672: a first day still to come is said first.
    const first = startsOn(t, today);
    const starts = first ? `Starts ${longDate(first, today)}. ` : '';
    if (t && !hasLeft(t, today) && isDate(t.inactiveFrom)) return `${starts}Inactive from ${longDate(t.inactiveFrom, today)}. Past days are kept.`;
    if (starts) return `${starts}Past days are kept.`;
    return 'Past days are kept.';
}

/**
 * TEACH-660 (D211, D224): the card's open-and-close sections, each the same: Week (closed unless opened),
 * Schedule (open unless the admin closed it, and held open while a block's form is open in it), Contact and Role
 * (closed unless opened, open to begin with for a new teacher, and held open while a field in them shows an error), and
 * last "Erase this person" (TEACH-668, closed unless opened).
 */
function foldsView(state: State) {
    const st = state.teacher;
    if (!st) return null;
    const errors = (st.errors ?? {}) as { email?: string, mobile?: string, name?: string, role?: string, employeeNumber?: string, firstDay?: string, lastDay?: string };
    const one: (chosen: boolean, held: boolean) => { open: boolean, held: boolean, hidden: boolean, expanded: string } = (chosen, held) => ({ open: chosen || held, held, hidden: !(chosen || held), expanded: String(chosen || held) });
    return {
        week: one(state.folds.week, false),
        schedule: one(state.folds.schedule, Boolean(state.block)),
        contact: one(state.folds.contact, Boolean(errors.email || errors.mobile)),
        role: one(state.folds.role, Boolean(errors.name || errors.role || errors.employeeNumber || errors.firstDay || errors.lastDay)),
        also: one(state.folds.also, false),
        erase: one(state.folds.erase, false)
    };
}

function editorView(state: State, words: CenterWords, center: Center | undefined) {
    const st = state.teacher;
    if (!st) return null;
    const { draft } = st.ed;
    const { errors } = st;
    const held = heldReason(st);
    const sheet = sheetOf(state.data?.center);
    const offered: string[] = sheet.roles.map((r) => r.value);
    const roles = offered.map((r) => ({ key: r, value: r, label: roleLabel(r, words), selected: draft.role === r }));
    // A role the sheet hasn't, or Kvell doesn't know (as it came from Salesforce), stays shown as it is, not swapped for another.
    if (!offered.includes(draft.role)) roles.unshift({ key: 'other', value: draft.role, label: roleLabel(draft.role, words), selected: true });
    const title = draft.id ? draft.name.trim() || NO_NAME : `New ${word('teacher', words)}`;
    return {
        // The card names the chosen teacher, with their role under it (D68: one panel header; TEACH-660, D211).
        title,
        kind: draft.id ? roleLabel(draft.role, words) : '',
        closeLabel: `Close ${title}`,
        // "Not saved yet", Cancel, and Try again after a refusal: only while changes are held (SHOW-134).
        notSavedYet: held ? NOT_SAVED_YET : '',
        refused: held === 'refused',
        // A new teacher is made only by "Add teacher" (TEACH-6); while that waits it can't be pressed again.
        isNew: !draft.id,
        createWaiting: String(isWaiting(st)),
        summary: summaryWords(errors),
        draft,
        roles,
        // No box on a sheet with no "Qualified as lead".
        qualifiedLabel: hasPiece(sheet, 'lead') ? `Qualified as ${word('lead', words)}` : '',
        limits: LIMITS,
        fields: Object.fromEntries(TEACHER_ORDER.map((key) => [key, fieldAria(errors, key)])),
        weekLabel: 'Open their week',
        // A new teacher's one press that makes them (TEACH-6), in the center's word.
        addLabel: `Add ${word('teacher', words)}`,
        ...channelView(draft, center, words)
    };
}

/**
 * TEACH-25: how this teacher gets messages (R19): the center's default, or one of the channels the
 * center has set up that Kvell can send by. One saved that isn't set up any more is shown as it is,
 * marked, so it is never quietly swapped (Kvell then uses the default, MSG-4).
 */
function channelView(draft: TeacherValues, center: Center | undefined, words: CenterWords) {
    const set = (center?.channels ?? []).filter((c) => BUILT_CHANNELS.includes(c));
    // includes finds only a channel the center has set up, so then it has a default (the casts).
    const fallback = set.includes(center?.defaultChannel as string) ? ((center as Center).defaultChannel as string) : 'copy';
    const chosen = draft.preferredChannel ?? '';
    // Every channel is named by the shared piece (channelName, MSG-800). A teacher's own may be a value
    // outside the list where the records keep any value, kept to it only by Kvell's own paths: it shows as
    // it is, as one like `constructor` does too (TEACH-25, follow-up 42).
    const channels = [
        { key: 'default', value: '', label: `The ${word('center', words)}'s default (${channelName(fallback)})`, selected: !chosen },
        ...set.map((c) => ({ key: c, value: c, label: channelName(c), selected: chosen === c }))
    ];
    // One kept that Kvell can't send by here says so in the shared words (MSG-800); one the center hasn't set up, so.
    if (chosen && !set.includes(chosen)) channels.push({ key: 'other', value: chosen, label: wayLabel(chosen) !== channelName(chosen) ? wayLabel(chosen) : `${channelName(chosen)} (not set up)`, selected: true });
    // TEACH-25: said only when it applies: the channel their messages would actually go by (their own
    // when the center has it set up, otherwise the default, MSG-4) is email, and there is no address.
    const byEmail = (set.includes(chosen) ? chosen : fallback) === 'email';
    return {
        channels,
        channelLabel: `How they get ${word('messages', words)}`,
        channelHint: byEmail && !String(draft.email ?? '').trim() ? 'Email needs an email address.' : ''
    };
}

function scheduleView(state: State, words: CenterWords, rooms: Room[], roomsById: Map<Id, Room>) {
    // Shown only with a teacher open, chosen on a screen drawn, which has today (the cast).
    const { data, today, chosenId, copying, drop, justSaved } = state as State & { today: DateText, chosenId: Id };
    const block = state.block?.ed.draft ?? null;
    const errors = state.block?.errors ?? {};
    // Block forms whose changes are kept, not saved yet (D108): marked on their row, or their day's Add.
    const keptBlocks = new Set(keptKeys(`teachers:block:${chosenId}:`).map((k) => k.slice(`teachers:block:${chosenId}:`.length)));
    // The days shown are a week's (every day when the center opens on none); a day it doesn't open says so (R34).
    const open = openWeekdays(data?.center);
    const shown = weekDays(data?.center);
    // TEACH-68 (R45): where schedules repeat over several weeks, one week of the cycle is shown at a time
    // (this week's, until another is chosen); a block every week, or on chosen dates, is in each.
    const cycle = cycleWeeks(data?.center);
    const week = cycle > 1 ? (state.shownWeek && state.shownWeek <= cycle ? state.shownWeek : weekOfCycle(data?.center, today) ?? 1) : null;
    const inWeek: (b: UsualBlock) => boolean = (b) => week === null || repeatOf(b) !== 'weekly' || !weeksOf(b).length || weeksOf(b).includes(week);
    const mine = currentBlocks(data, chosenId, today).filter(inWeek);
    const onDates: (b: UsualBlock) => boolean = (b) => repeatOf(b) === 'dates';
    const days = [...new Set([...shown, ...mine.filter((b) => !onDates(b)).map((b) => weekdayNumber(b.weekday)).filter(isWeekday)])].sort((a, b) => a - b);
    const rowOf = (b: UsualBlock, dayName: string) => {
        const what = b.kind === 'room' ? (b.roomId ? nameOf(roomsById.get(b.roomId)) : `No ${word('room', words)} chosen`) : kindLabel(b.kind, words);
        const notes = [];
        if (b.kind === 'room' && b.roomId && roomsById.get(b.roomId)?.active === false) notes.push(`${Word('room', words)} inactive`);
        // TEACH-56: how it repeats, when not every week.
        const repeat = repeatWords(b, today);
        if (repeat) notes.push(repeat);
        // TEACH-68: the weeks it is in, when not every week.
        const weeks = weekWords(b, data);
        if (weeks) notes.push(weeks);
        if (b.effectiveFrom && b.effectiveFrom > today) notes.push(`From ${monthDay(b.effectiveFrom)}`);
        if (b.effectiveUntil) notes.push(`Until ${monthDay(b.effectiveUntil)}`);
        const when = timesOf(b.start, b.end);
        const editing = block?.id === b.id;
        // Just saved: the row it landed on says so (U7), until the next thing is opened.
        const saved = Boolean(justSaved && !editing && sameBlock(b, justSaved));
        return {
            id: b.id,
            key: b.id,
            when,
            what,
            note: notes.join(' · '),
            editing,
            expanded: String(editing),
            saved,
            asking: isAsked(state.removing, b.id),
            unsaved: !editing && keptBlocks.has(b.id),
            // Move… and Copy… (TEACH-44) for a block that can go somewhere else; the row can be dragged too.
            movable: canMove(b, today),
            className: `block${canMove(b, today) ? ' block_movable' : ''}${editing ? ' kv-selected' : ''}${saved ? ' block_saved' : ''}${drop?.id === b.id ? ' block_dragging kv-dragging' : ''}`,
            // The day leads each name, so the same block on five days is never five identical buttons.
            changeLabel: `Change ${dayName}: ${what}, ${when}`,
            moveLabel: `Move ${dayName}: ${what}, ${when}`,
            copyLabel: `Copy ${dayName}: ${what}, ${when}`,
            removeLabel: `Remove ${dayName}: ${what}, ${when}${startedBefore(b, today) ? `, ${onWords(today, state.realToday)}` : ''}`
        };
    };
    const order: (a: UsualBlock, b: UsualBlock) => number = (a, b) => String(a.start).localeCompare(String(b.start)) || String(a.end).localeCompare(String(b.end)) || String(a.id).localeCompare(String(b.id));
    const sections = days.map((day) => {
        const blocks = mine.filter((b) => !onDates(b) && weekdayNumber(b.weekday) === day).sort(order).map((b) => rowOf(b, DAY_NAMES[day]));
        const items = withForm(blocks, Boolean(block && !block.id && block.day === day));
        // The day a dragged block would land on: shaded with a full outline when it can go there
        // (D73), and saying in words what dropping would do, or why it can't (TEACH-44).
        const target = drop?.day === day ? drop : null;
        let dropNote = '';
        if (target) {
            dropNote = target.refused
                ? `Can't ${target.copy ? 'copy' : 'move'} it here: ${target.refused}`
                : `${target.copy ? 'Copy' : 'Move'} to ${DAY_NAMES[day]}`;
        }
        return {
            key: `day-${day}`,
            day: String(day),
            className: `day${target ? ` day_drop${target.refused ? '' : ' kv-selected'}` : ''}`,
            dropNote,
            // Why it can't is said as a warning (the drawn ⚠ and blue words), never by colour alone.
            dropNoteClass: `kv-label drop-note${target?.refused ? ' kv-warning' : ''}`,
            name: DAY_NAMES[day],
            note: open.includes(day) ? '' : `The ${word('center', words)} is closed on this day.`,
            blocks,
            items,
            hasItems: items.length > 0,
            empty: 'Nothing scheduled.',
            addLabel: `Add to ${DAY_NAMES[day]}`,
            unsaved: keptBlocks.has(`new-${day}`) && !(block && !block.id && block.day === day),
            canAdd: !(block && !block.id && block.day === day)
        };
    });
    // TEACH-661 (D211): every day the same, their week is one row ("Mon–Fri") with its rooms, hours, breaks and
    // planning time, until the admin changes it day by day (byDay) or opens a block.
    const same = sameWeek(sections, open, Boolean(state.byDay || block || drop));
    const extra = [];
    // TEACH-56: blocks on chosen dates have no weekday: listed together after the week, only when there are any.
    const dated = mine.filter(onDates).sort((a, b) => String(datesOf(a).slice().sort()[0]).localeCompare(String(datesOf(b).slice().sort()[0])) || order(a, b)).map((b) => rowOf(b, 'On chosen dates'));
    if (dated.length) {
        const items = withForm(dated, false);
        // A day's drop note style, add label and unsaved mark are read only with a drop note or an Add, which
        // these never have (the casts, here and below).
        extra.push({ key: 'day-dates', day: '', className: 'day day_dates', dropNote: '', name: 'On chosen dates', note: '', blocks: dated, items, hasItems: true, empty: '', canAdd: false } as typeof sections[number]);
    }
    const odd = mine.filter((b) => !onDates(b) && !isWeekday(weekdayNumber(b.weekday))).sort(order).map((b) => rowOf(b, 'Not on a weekday'));
    if (odd.length) {
        const items = withForm(odd, false);
        extra.push({ key: 'day-odd', day: '', className: 'day', dropNote: '', name: 'Not on a weekday', note: 'These blocks need a day.', blocks: odd, items, hasItems: true, empty: '', canAdd: false } as typeof sections[number]);
    }
    // Copy the first day to the others: offered with why it can't be done yet, if it can't.
    // Its plan always names the first day and the others, whether refused or not (planCopyFirstDay) (the casts).
    const { source, targets, ok, why } = planChange(data, today, { action: 'copyFirstDay', teacherId: chosenId }, state.realToday as DateText) as { source: number, targets: number[], ok: boolean, why?: string };
    const refused = ok ? '' : why;
    return {
        // D224: "Schedule", one word, as Week, Contact and Role are.
        title: 'Schedule',
        same,
        sections: [...(same ? [] : sections), ...extra],
        // With a block's draft its form is open (the cast).
        form: block ? { ...blockForm(block, errors, words, rooms, roomsById, data, open, today), ...heldView(state.block as BlockEditor) } : null,
        // TEACH-68, TEACH-69: the week switch and "Copy week 2 to the other weeks", only with a cycle longer than a week.
        weeks: {
            any: week !== null,
            shown: week,
            label: `Week ${week} of ${cycle}`,
            choices: Array.from({ length: week === null ? 0 : cycle }, (_, i) => ({
                key: `week-${i + 1}`, value: String(i + 1), label: String(i + 1), name: `Week ${i + 1}`,
                pressed: String(i + 1 === week), tabIndex: i + 1 === week ? '0' : '-1'
            })),
            copyLabel: `Copy week ${week} to the other weeks`,
            asking: Boolean(state.copyingWeek),
            question: `Make every week like week ${week}, starting ${today === state.realToday ? 'today' : monthDay(today)}? Blocks only in other weeks are taken off.`
        },
        copy: {
            source,
            targets,
            shown: targets.length > 0 && !same,
            label: `Copy ${DAY_NAMES[source]} to the other weekdays`,
            refused,
            asking: copying,
            question: `Copy ${DAY_NAMES[source]} to ${targets.map((d) => DAY_NAMES[d]).join(', ')}${week === null ? '' : ', in every week'}, starting ${today === state.realToday ? 'today' : monthDay(today)}? This replaces what's there.`
        }
    };
}

/**
 * TEACH-661 (D211): their week as one row when every day shown is an open day with the same blocks (the same
 * rooms, hours, breaks and planning time, and the same notes): the days ("Mon–Fri", or "Mon, Wed, Fri" when
 * not one run), then each block, and Change to show it day by day. Null when the days differ or hold nothing,
 * when there is one day, or once the admin is working day by day.
 */
function sameWeek(sections: { day: string, blocks: { key: string, what: string, when: string, note: string, saved: boolean, unsaved: boolean }[], unsaved: boolean }[], open: number[], byDay: boolean) {
    if (byDay || sections.length < 2 || !sections[0].blocks.length) return null;
    const shape: (s: typeof sections[number]) => string = (s) => s.blocks.map((r) => `${r.what}|${r.when}|${r.note}`).join('\n');
    const first = sections[0];
    const alike = sections.every((s) => open.includes(Number(s.day)) && !s.unsaved && !s.blocks.some((r) => r.saved || r.unsaved) && shape(s) === shape(first));
    if (!alike) return null;
    const days = sections.map((s) => Number(s.day));
    const run = days.every((d, i) => i === 0 || d === days[i - 1] + 1);
    const label = run ? `${SHORT_DAYS[days[0]]}–${SHORT_DAYS[days[days.length - 1]]}` : days.map((d) => SHORT_DAYS[d]).join(', ');
    const spokenDays = run ? `${DAY_NAMES[days[0]]} to ${DAY_NAMES[days[days.length - 1]]}` : days.map((d) => DAY_NAMES[d]).join(', ');
    const rows = first.blocks.map((r) => ({ key: `same-${r.key}`, what: r.what, when: r.when, note: r.note }));
    return {
        label,
        spoken: spokenDays,
        rows,
        changeLabel: `Change ${spokenDays}, one day at a time`
    };
}

/** "Not saved yet", Cancel and Try again for a block form, only while its changes are held. */
function heldView(st: Editor) {
    const held = heldReason(st);
    return { notSavedYet: held ? NOT_SAVED_YET : '', refused: held === 'refused', summary: summaryWords(st.errors) };
}

/**
 * A day's list with the open block form in it (U7, D79): under the row of the block being changed,
 * or at the end for a new block. The form's item carries that block's Move…, Copy… and Remove.
 */
function withForm(rows: { id: Id, editing: boolean }[], addingHere: boolean) {
    const items: object[] = rows.flatMap((row) => (row.editing ? [row, { ...row, key: `form-${row.id}`, isForm: true, existing: true }] : [row]));
    if (addingHere) items.push({ key: 'form-new', isForm: true, existing: false });
    return items;
}

function blockForm(block: BlockForm, errors: Errors, words: CenterWords, rooms: Room[], roomsById: Map<Id, Room>, data: Records | undefined, open: number[], today: DateText) {
    const mode = block.mode ? moveForm(block, data, open) : null;
    const choices = rooms
        .filter((r) => r.active !== false || r.id === block.roomId)
        .sort(comparePlaces)
        .map((r) => ({ key: `room-${r.id}`, value: r.id, label: r.active === false ? `${nameOf(r)} (inactive)` : nameOf(r), selected: r.id === block.roomId }));
    if (block.roomId && !roomsById.has(block.roomId)) choices.unshift({ key: 'other', value: block.roomId, label: `${Word('room', words)} not on the list`, selected: true });
    const knownDay = isWeekday(weekdayNumber(block.weekday));
    const weekdays = DAY_NAMES.slice(1).map((name, i) => ({ key: String(i + 1), value: String(i + 1), label: name, selected: String(i + 1) === String(block.weekday) }));
    if (!knownDay) weekdays.unshift({ key: 'other', value: String(block.weekday), label: 'Choose a day', selected: true });
    const kinds = KINDS.map((k) => ({ key: k, value: k, label: kindLabel(k, words), selected: block.kind === k }));
    // A kind Kvell doesn't know stays shown as it is until the admin chooses another.
    if (!KINDS.includes(block.kind)) kinds.unshift({ key: 'other', value: String(block.kind), label: kindLabel(block.kind, words), selected: true });
    // A new block's day is the one whose Add opened it (startBlock) (the cast).
    const title = mode?.title ?? (block.id ? 'Change block' : `Add to ${DAY_NAMES[(block.day as number)]}`);
    return {
        title,
        // D180: the Change or Add form closes with the one small Close at its top; Move and Copy keep their own Cancel.
        showClose: !mode,
        closeLabel: `Close ${title}`,
        // Move…, Copy… and Remove sit under the Change form only, never under Move or Copy's own (U7).
        showMore: Boolean(block.id && !mode),
        block,
        // A new block's day is the one whose "Add to" opened it; only a block being changed can move.
        showDay: Boolean(block.id) && (Boolean(mode) || repeatOf(block) !== 'dates'),
        // Move… and Copy… ask only for the day and times (TEACH-43, TEACH-44).
        showKind: !mode,
        // Move… and Copy… are sent by their own button; a block form saves itself (SHOW-134).
        isMove: Boolean(mode),
        saveLabel: mode?.saveLabel ?? '',
        kinds,
        isRoom: !mode && block.kind === 'room',
        roomLabel: Word('room', words),
        roomPrompt: `Choose the ${word('room', words)}`,
        rooms: choices,
        weekdays: mode?.weekdays ?? weekdays,
        weekdayErrorId: 'block-weekday-error',
        weekdayError: errors.weekday ?? '',
        weekdayInvalid: errors.weekday ? 'true' : 'false',
        kindErrorId: 'block-kind-error',
        roomErrorId: 'block-room-error',
        timesErrorId: 'block-times-error',
        kindError: errors.kind ?? '',
        kindInvalid: errors.kind ? 'true' : 'false',
        roomError: errors.roomId ?? '',
        timesError: errors.times ?? '',
        roomInvalid: errors.roomId ? 'true' : 'false',
        timesInvalid: errors.times ? 'true' : 'false',
        startInvalid: Boolean(errors.times),
        ...(mode ? { showRepeats: false } : repeatForm(block, errors, today)),
        ...weeksForm(block, errors, data, Boolean(mode))
    };
}

/**
 * TEACH-68 (R45): the block form's weeks, one tick a week of the cycle, every one ticked for every week;
 * shown only for a weekly block, in a center whose schedules repeat over several weeks.
 */
function weeksForm(block: BlockForm, errors: Errors, data: Records | undefined, moving: boolean) {
    const cycle = cycleWeeks(data?.center);
    const shown = !moving && cycle > 1 && repeatOf(block) === 'weekly';
    const ticked = block.weeks === 'none' ? [] : block.weeks ? weeksOf({ weeks: block.weeks }) : null;
    return {
        showWeeks: shown,
        weekTicks: shown ? Array.from({ length: cycle }, (_, i) => ({ key: `tick-${i + 1}`, value: String(i + 1), label: `Week ${i + 1}`, checked: ticked === null || ticked.includes(i + 1) })) : [],
        weeksError: errors.weeks ?? '',
        weeksErrorId: 'block-weeks-error'
    };
}

/**
 * TEACH-56 (D154, D155, D163): the block form's Repeats list, Every week or On chosen dates, and only what
 * its choice needs: the dates chosen, each with its Remove, and "Add a date". A repeat Kvell doesn't know
 * stays shown as it is until another is chosen; TEACH-62: one once every 2, 3 or 4 weeks is shown so
 * ("Every 2 weeks (no longer used)"), its error on Repeats from the moment the form opens.
 */
function repeatForm(block: BlockForm, errors: Errors, today: DateText) {
    const repeat = repeatOf(block);
    const every = everyFewWeeks(block);
    const repeats = REPEAT_CHOICES.map(([value, label]) => ({ key: value, value, label, selected: repeat === value }));
    if (!REPEAT_CHOICES.some(([value]) => value === repeat)) {
        repeats.unshift({ key: 'other', value: String(repeat), label: every ? `Every ${every} weeks (no longer used)` : `Repeats "${repeat}"`, selected: true });
    }
    const oldRepeat = every ? `Kvell no longer repeats a block every ${every} weeks. Choose Every week or On chosen dates.` : '';
    const onDates = repeat === 'dates';
    const chosen = [...new Set(datesOf({ dates: block.dates }))].sort().map((d) => {
        const said = isDate(d) ? shortDate(d, today) : d;
        return { key: d, value: d, label: said, removeLabel: `Remove ${said}` };
    });
    return {
        showRepeats: true,
        repeats,
        repeatsError: errors.repeats ?? oldRepeat,
        repeatsInvalid: errors.repeats || oldRepeat ? 'true' : 'false',
        repeatsErrorId: 'block-repeats-error',
        // The dates carry their own errors, so focus goes to the field at fault.
        datesError: errors.dates ?? '',
        datesInvalid: errors.dates ? 'true' : 'false',
        showDates: onDates,
        chosenDates: chosen,
        hasChosenDates: chosen.length > 0,
        today: today ?? ''
    };
}
