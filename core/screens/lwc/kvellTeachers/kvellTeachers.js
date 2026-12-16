import { LightningElement, api } from 'lwc';
import { openWeekdays, repeatOf, datesOf, everyFewWeeks, activeOn, teachersAsOf } from 'c/kvellRules';
import { spoken, NO_NAME, weekDays } from 'c/kvellGrid';
import { comparePlaces, compareNames } from 'c/coveragePlaces';
import { monthDay, shortDate, longDate, checkTimes, isDate } from 'c/kvellDateTime';
import { word, Word, count } from 'c/kvellWords';
import { BUILT_CHANNELS, CHANNEL_NAMES } from 'c/kvellMessages';
import { planChange, canMove, currentBlocks, startedBefore, kindLabel, moveForm, sameBlock, repeatWords, onWords, planNotReturning, blockWhat } from 'c/kvellUsualSchedule';
import { SAVING, SAVED, start, resume, keptOf, madeFrom, typed, finish, merge, isWaiting, notSaved, heldReason, cancel, follow, handOff, latestRecords, NOT_SAVED_YET } from 'c/kvellAutosave';
import { NO_SESSION, arrive, hear, say, slot, inSlot, withAway, withActions, moved, failedAway } from 'c/kvellEditorSession';
import { edited, changedFields, hasChanges, keep, kept, letGo, keptKeys, sameValues } from 'c/kvellDraft';
import { NO_SAVES, send as track, settle, waiting, waitingFor, forget, idsOf, madeBy, failedWords } from 'c/kvellSaveTracker';
import { summaryWords, firstInError, fieldAria, emailError, keepLength, lengthOf } from 'c/kvellFieldErrors';
import { ask, isAsked, escapeKeeps, NOT_ASKING } from 'c/kvellAskFirst';
import { teachersSummary, listed } from 'c/kvellSummary';
import { plain } from 'c/kvellSearch';

export { kindLabel };

const DAY_NAMES = ['', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
// TEACH-61 (D163): admin is a fifth role.
const ROLES = ['lead', 'assistant', 'float', 'substitute', 'admin'];
const KINDS = ['room', 'break', 'planning', 'onShift', 'available'];
// TEACH-56 (D154, D163): how a block repeats, as the Repeats list offers it: every week, or on chosen dates.
const REPEAT_CHOICES = [['weekly', 'Every week'], ['dates', 'On chosen dates']];
// What Salesforce holds (Name is Text(80), Email__c an Email field, Mobile__c a Phone field).
export const LIMITS = { name: 80, email: 80, mobile: 40 };
const DRAG_START_PX = 4; // a press that moves less than this is a click, not a drag
let formKeys = 0; // each opened block form's own key, so an answer only reaches the form it was sent from
// The order of the teacher's fields and a block's, for focus on the first in error.
const TEACHER_ORDER = ['name', 'role', 'email', 'mobile'];
const BLOCK_ORDER = ['weekday', 'kind', 'roomId', 'times', 'repeats', 'dates'];
// A block's start and end share one error, "times". Choosing how it repeats shows what that choice
// still needs, on the field at fault: the dates (TEACH-56).
const BLOCK_ERROR_OF = { start: 'times', end: 'times', repeats: ['repeats', 'dates'] };

/** The errors worth showing while the admin is still filling a form in: only on the fields they have changed. */
function touchedOnly(errors, ed, errorOf = {}) {
    const touched = new Set(changedFields(ed).flatMap((f) => errorOf[f] ?? f));
    return Object.fromEntries(Object.entries(errors ?? {}).filter(([key]) => touched.has(key)));
}

/** Where a teacher's draft is kept while the admin is away (kvellDraft). A refused one is kept refused (kvellAutosave's keptOf), and comes back refused (resume): nothing is sent until it is edited or Try again. */

const teacherKey = (id) => `teachers:teacher:${id ?? 'new'}`;
/** A block as its form holds it (the shape a Change form opens with). */
const formOfBlock = (b, key) => ({ key, id: b.id, day: weekdayNumber(b.weekday), weekday: String(b.weekday), kind: b.kind ?? '', roomId: b.roomId ?? '', start: b.start ?? '', end: b.end ?? '', ...repeatOfForm(b) });
/** TEACH-56: a block's repeat as its form holds it: the chosen dates as one text, separated by commas. */
const repeatOfForm = (b) => ({ repeats: repeatOf(b), dates: [...new Set(datesOf(b))].sort().join(',') });
/** The block a new block's draft made: on its day (or on chosen dates), of its kind and room, at its start. */
const madeOf = (draft) => (b) => (repeatOf(draft) === 'dates' ? repeatOf(b) === 'dates' : weekdayNumber(b.weekday) === weekdayNumber(draft.weekday))
    && b.kind === draft.kind && (b.roomId ?? '') === (draft.kind === 'room' ? draft.roomId ?? '' : '') && b.start === draft.start;
/** ... and a block form's: the block, or a new one on its day. */
/** Said when an action on the usual schedule waits for a save of it still under way. */
const SCHEDULE_SAVING = 'Still saving. Please try again in a moment.';

const blockKey = (teacherId, form) => `teachers:block:${teacherId}:${form.id ?? `new-${form.day}`}`;

/** No editor open, with the block form's slot (kvellEditorSession). */
const NO_TEACHERS_SESSION = Object.freeze({ ...NO_SESSION, slots: { block: { key: '', editing: null } } });

/**
 * The Teachers screen (D76): every teacher in a list on the left, with their usual rooms, their role
 * and, when the role doesn't say it, whether they are qualified as lead (a separate thing, D74),
 * their contact details in the editor beside it; those with no
 * room on their usual schedule gathered as "Not placed in rooms", like the tray of the unplaced on
 * Melding's staff board. Choosing one shows them beside the list to change (the house pattern, D72),
 * with their usual schedule below: blocks by weekday, added, changed and removed.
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
 * the usual-schedule rules (kvellUsualSchedule); this screen shows them and sends. Teachers are never deleted, only made inactive (ACCESS-3). Nothing is suggested
 * (D23): the list is in name order.
 *
 * The usual schedule is an editing list by weekday, not a time-down-the-left week (D69): it is where
 * blocks are added and changed. The week with time down the left is "Open their week".
 *
 * Inputs: `data` (the rules input, docs/data.md), `today`, `saved` { token, ok, error } (the answer
 * to a change sent with a token, once it and its reload are done), `teacherId` (optional: that
 * teacher is chosen when the screen opens, as when a teacher's week sends the admin here), and
 * `from`: the first day of a new school year being prepared (TEACH-58, D153). While it is later than
 * today the screen shows the teachers and their usual weeks as they stand on that day, and every
 * change to a usual week takes effect from it, as if it were today; "Back to today" fires
 * `newyear` { from: '' }.
 * Every change is sent with a token (kvellSaveTracker) and settled only by the answer to it.
 *
 * Events: `save` { change } with { type: 'saveRecord', kind: 'teacher' | 'usualBlock', record, token },
 * { type: 'removeRecord', kind: 'usualBlock', id, token }, or { type: 'saveRecords', changes, token }
 * when one action changes several blocks (one save, one reload; the new blocks first, so a refusal
 * part way leaves the old schedule standing); `navigate` { screen: 'teacher', teacherId }.
 */
export default class KvellTeachers extends LightningElement {
    keepLength = keepLength; // each field's limit, counted as Salesforce counts (keepLength)
    // session (kvellEditorSession): the chosen teacher's editor, the open block form's in its slot
    // `block`, the saves of editors closed while they waited, and the one status line, which says
    // "Saving…" while either editor waits and a failure until it is dealt with (SHOW-134). `teacher`,
    // `block` and `status` are read from it, set only through `update`.
    // today: the day the screen works from (a new school year's first day while one is prepared, TEACH-58); realToday: the center's.
    state = { data: undefined, today: undefined, realToday: undefined, from: '', query: '', chosenId: null, session: NO_TEACHERS_SESSION, teacher: null, block: null, copying: false, removing: NOT_ASKING, drop: null, justSaved: null, status: '' };
    view = buildView(this.state);
    rowDrag = null; // a block row being dragged: { id, pointerId, x, y, dragging }
    focusNext = null; // where focus goes after the next render
    wantedId = null; // a teacher asked for by `teacherId`, chosen once they are in the records
    _saved;

    /** Saves of an editor closed or replaced while they waited: still answered here (SHOW-134), held by the session. */
    get away() {
        return this.state.session.away;
    }
    set away(saves) {
        this.take(withAway(this.state.session, saves));
    }

    /** The actions sent and not yet answered (Move…, Copy…, a drop, Remove, Copy the first day): the status line counts them. */
    get actions() {
        return this.state.session.actions ?? NO_SAVES;
    }
    set actions(saves) {
        this.take(withActions(this.state.session, saves));
    }

    /** The session as it now is, with what is read from it, and the view drawn again. */
    take(s) {
        this.state = { ...this.state, session: s, teacher: s.editing, block: slot(s, 'block').editing, status: s.status };
        this.view = buildView(this.state);
    }

    @api
    get data() {
        return this.state.data;
    }
    set data(value) {
        const changes = { data: value };
        const teachers = value?.teachers ?? [];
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
            const made = madeFrom(teacher, this.teachers(), (t) => nameOf(t) === teacher.making.name);
            if (made) {
                letGo(teacherKey(null));
                const ed = { draft: { ...teacher.ed.draft, id: made.id }, baseline: draftOf(made, this.state.today) };
                this.update({ chosenId: made.id, teacher: { ...teacher, ed, held: '', making: undefined, refusedDraft: undefined, conflicts: [], status: SAVED }, status: SAVED });
                this.finishTeacher(true);
            }
        }
        const form = this.state.block;
        const draft = form?.ed.draft;
        if (form?.making && draft && !draft.id && !draft.mode && !isWaiting(form)) {
            const mine = currentBlocks(this.state.data, this.state.chosenId, this.state.today);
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
    set saved(value) {
        this._saved = value;
        if (!value) return;
        // The session hears it for whichever editor's save it is (an Undo makes "Saved." stale, SHOW-134).
        const heard = hear(this.state.session, value, (key) => this.storedFor(key));
        this.update({ session: heard.session });
        const { settled } = heard;
        if (!settled) this.answerAction(value);
        else if (heard.away) this.answerClosed(settled, heard.change);
        else if (heard.slot === 'block') this.answerBlockSave(settled);
        else this.answerTeacher(settled);
    }

    /** The teacher (or block) open under `key`, as the records hold it now, in its editor's shape. */
    storedFor(key) {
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
    answerClosed(settled, change) {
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
    rekeyLater(settled) {
        const later = kept(settled.key);
        if (!later) return;
        if (settled.kind === 'teacher') {
            const made = madeBy(this.teachers(), settled.known, (t) => nameOf(t) === settled.draft.name.trim());
            if (!made) return;
            letGo(settled.key);
            keep(teacherKey(made.id), { draft: { ...later.draft, id: made.id }, baseline: draftOf(made, this.state.today) });
            this.take(moved(this.state.session, settled.key, teacherKey(made.id)));
            return;
        }
        const mine = currentBlocks(this.state.data, settled.teacherId, this.state.today);
        const landed = madeBy(mine, settled.known, (b) => sameBlock(b, settled.lands));
        if (!landed) return;
        letGo(settled.key);
        const form = { ...later.draft, id: landed.id };
        keep(blockKey(settled.teacherId, form), { draft: form, baseline: formOfBlock(landed, form.key) });
        this.take(moved(this.state.session, settled.key, blockKey(settled.teacherId, form)));
    }

    /** An editor going while its save waits hands that save to the screen, which still answers it. */
    handAway(st) {
        if (isWaiting(st)) this.away = merge(this.away, st.saves);
    }

    /**
     * Opening a teacher or block again while its save, handed to the screen when its editor went,
     * still waits: the editor takes that save back, so it is answered there and nothing is sent
     * twice; a change finished meanwhile (`held`, the draft kept after it) goes once it is answered
     * (SHOW-134). Null when none of its saves waits. A new one still being made is taken back too, so
     * Add teacher (or Add to a day) pressed again only waits for it: never a second add.
     */
    takeBack(key, values, held) {
        const mine = forget(this.away, (about) => about.key !== key);
        if (!waiting(mine)) return null;
        this.away = forget(this.away, { key });
        // A block form's own key is the new form's, so its answer reaches it.
        const withKey = (draft) => (values.key === undefined ? draft : { ...draft, key: values.key });
        const sent = withKey(waitingFor(mine).at(-1).draft);
        const ed = { draft: held ? withKey(held.draft) : sent, baseline: sent };
        return { ...start(values), ed, saves: mine, again: true, status: SAVING };
    }

    /** The answer to a teacher's autosave, heard: a new one that arrived becomes the teacher being changed. */
    answerTeacher(settled) {
        const st = this.state.teacher;
        if (!settled.isNew) {
            if (settled.again) this.finishTeacher();
            return;
        }
        // The teacher who arrived: new since the add was sent, with the name sent.
        const made = madeBy(this.teachers(), settled.known, (t) => nameOf(t) === settled.draft.name.trim());
        if (!made) {
            if (settled.ok) {
                // Saved, but not found by the name sent: the form closes rather than invite a second add.
                this.focusNext = '[data-action="add"]';
                letGo(teacherKey(null));
                this.update({ teacher: null, block: null, status: `Added ${settled.name}.` });
            }
            return;
        }
        // Typing since the add was sent stays, now aimed at the teacher who arrived; a new one
        // refused yet made (in part) is changed from now on, so it is never added twice.
        const draft = { ...st.ed.draft, id: made.id };
        const baseline = settled.ok ? { ...settled.draft, id: made.id } : draftOf(made, this.state.today);
        const next = follow({ ...st, ed: { draft, baseline } }, draftOf(made, this.state.today), nameOf(made));
        letGo(teacherKey(null));
        this.update({ chosenId: made.id, teacher: next, block: null, status: next.status });
        if (settled.again) this.finishTeacher();
    }

    /** The answer to a block form's autosave, heard: the form stays open, now on the block the change landed on. */
    answerBlockSave(settled) {
        const st = this.state.block;
        const form = st.ed.draft;
        if (!settled.ok) {
            if (form.id && !this.blockById(form.id)) this.closeBlock('That block was changed elsewhere, so nothing was saved.');
            return;
        }
        const mine = currentBlocks(this.state.data, this.state.chosenId, this.state.today);
        const landed = mine.find((b) => b.id === form.id && sameBlock(b, settled.lands)) ?? madeBy(mine, settled.known, (b) => sameBlock(b, settled.lands));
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
    answerAction(value) {
        const { saves, settled } = settle(this.actions, value);
        if (!settled) return;
        this.actions = saves;
        const words = settled.ok ? settled.done : failedWords(settled.failed, value.error);
        if (settled.key) {
            // That form was closed or replaced meanwhile: a refusal is still said, naming whose block (TEACH-44).
            if (this.state.block?.ed.draft.key !== settled.key) {
                if (!settled.ok) this.update({ status: failedWords(settled.closedFailed, value.error) });
                return;
            }
            if (settled.ok) this.closeBlock(words, this.landedFocus(settled.lands), { justSaved: settled.lands });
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
    set teacherId(value) {
        this.wantedId = value || null;
        this.chooseWanted();
    }

    /** Choose the teacher asked for by `teacherId` as soon as they are in the records. */
    chooseWanted() {
        const teacher = this.wantedId && this.teachers().find((t) => t.id === this.wantedId);
        if (!teacher) return;
        this.wantedId = null;
        this.openEditor(teacher.id, draftOf(teacher, this.state.today), '');
    }

    @api
    get today() {
        return this.state.realToday;
    }
    set today(value) {
        this.update({ realToday: value, today: workingDay(this.state.from, value) });
    }

    /** TEACH-58: a new school year's first day, from which this screen works while it is later than today. */
    @api
    get from() {
        return this.state.from;
    }
    set from(value) {
        this.update({ from: value || '', today: workingDay(value, this.state.realToday) });
    }

    /** TEACH-58: back to working from today: the frame stops preparing the new school year. */
    backToToday() {
        this.dispatchEvent(new CustomEvent('newyear', { detail: { from: '' } }));
    }

    /** Saves handed to the frame when this screen last went, still waiting: back here (SHOW-134). */
    connectedCallback() {
        this.connected = true;
        this.state = { ...this.state, session: arrive(this.state.session, 'teachers:') };
    }

    /**
     * Leaving the screen: a draft that isn't saved is kept for when the admin comes back (D108), and
     * the saves still waiting go to the frame, which answers them (SHOW-134).
     */
    disconnectedCallback() {
        this.connected = false;
        this.keepDrafts();
        handOff(merge(merge(this.away, this.state.teacher?.saves), this.state.block?.saves));
        this.away = NO_SAVES;
    }

    update(changes) {
        // The editors and the status line go into the session, which says what the line shows.
        const { session, teacher, block, status, ...rest } = changes;
        let s = session ?? this.state.session;
        if ('teacher' in changes) s = { ...s, key: teacher ? teacherKey(teacher.ed.draft.id) : '', editing: teacher };
        if ('block' in changes) {
            const chosenId = 'chosenId' in changes ? changes.chosenId : this.state.chosenId;
            const key = block && !block.ed.draft.mode ? blockKey(chosenId, block.ed.draft) : '';
            s = inSlot(s, 'block', (v) => ({ ...v, key, editing: block }));
        }
        // A block's "Remove it?" is asked again; anything done meanwhile resets it.
        this.state = { ...this.state, removing: NOT_ASKING, ...rest };
        this.take(say(s, 'status' in changes ? status : s.status));
    }

    /**
     * Each list shows the value being edited. Marking options "selected" isn't enough once the
     * options change or the admin has picked one before, so the value is set after every render.
     */
    renderedCallback() {
        for (const select of this.template.querySelectorAll('select[data-field]')) {
            if (select.value !== select.dataset.value) select.value = select.dataset.value;
        }
        // Keyboard and screen reader users land where the work moved to: a form that opened, the
        // first field refused, or back on the button that opened a form that closed.
        if (this.focusNext) {
            const target = this.template.querySelector(this.focusNext);
            this.focusNext = null;
            if (target) target.focus();
        }
    }

    get words() {
        return this.state.data?.words;
    }

    // ---------- the list ----------

    /** What is typed in the screen's one search (D155): the list keeps the teachers it names (TEACH-3). */
    @api
    get query() {
        return this.state.query;
    }
    set query(value) {
        this.update({ query: value ?? '' });
    }

    choose(event) {
        const teacher = this.teachers().find((t) => t.id === event.currentTarget.dataset.id);
        const status = this.putAway();
        // Their editor's heading takes focus, which also brings it into view when it sits below the list.
        this.focusNext = '[data-editor-title]';
        this.openEditor(teacher.id, draftOf(teacher, this.state.today), status);
    }

    addTeacher() {
        const status = this.putAway();
        const draft = { id: null, name: '', role: 'assistant', qualifiedLead: false, email: '', mobile: '', preferredChannel: '', active: true };
        this.openEditor(null, draft, status);
        this.focusNext = '[data-field="name"]';
    }

    /** A teacher's editor (or a new one's), with their kept draft when one wasn't saved (D108). */
    openEditor(id, values, status) {
        const held = kept(teacherKey(id));
        letGo(teacherKey(id));
        const back = this.takeBack(teacherKey(id), values, held);
        if (back) {
            this.update({ chosenId: id, teacher: back, block: null, copying: false, status: SAVING });
            return;
        }
        // A new teacher whose Add was pressed before the admin left, made since: opened as that
        // teacher, what was typed after the press sent to them, never a second add (SHOW-134).
        const made = !id && madeFrom(held, this.teachers(), (t) => nameOf(t) === held.making.name);
        if (made) {
            this.focusNext = '[data-editor-title]';
            this.update({ chosenId: made.id, teacher: resume({ draft: { ...held.draft, id: made.id }, baseline: draftOf(made, this.state.today) }), block: null, copying: false, status: '' });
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
            return form.mode === 'copy' ? "The copy wasn't added." : `The block on ${DAY_NAMES[weekdayNumber(st.ed.baseline.weekday)]} wasn't moved.`;
        }
        this.finishBlock();
        const next = this.state.block;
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
        if (!form.id) return `The new block on ${DAY_NAMES[form.day]} isn't added yet.`;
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

    /** A key typed: kept in the draft, and that field's error goes (S5); nothing is sent until the field is finished. */
    typeField(event) {
        const { field } = event.target.dataset;
        const value = event.target.type === 'checkbox' ? event.target.checked : event.target.value;
        this.update({ teacher: typed(this.state.teacher, field, value) });
    }

    /** A field finished (left, ticked or picked): saved when it can be (SHOW-134). */
    editField(event) {
        this.typeField(event);
        this.finishTeacher();
    }

    /** Enter in a text field: saved now, or focus on the first field that stops it. */
    fieldKey(event) {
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
    finishTeacher(all = false, byHand = false) {
        const st = this.state.teacher;
        if (!st) return null;
        const draft = st.ed.draft;
        const isNew = !draft.id;
        const out = finish(st, {
            check: (d) => this.checkTeacher(d, st.ed.baseline),
            change: (record) => this.teacherChange(record),
            about: { kind: 'teacher', isNew, id: draft.id, known: isNew ? idsOf(this.teachers()) : null, key: teacherKey(draft.id) },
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
    checkTeacher(draft, baseline) {
        const name = draft.name.trim();
        const email = draft.email.trim();
        const mobile = draft.mobile.trim();
        const errors = {};
        if (!name) errors.name = `Give the ${word('teacher', this.words)} a name.`;
        else if (lengthOf(name) > LIMITS.name) errors.name = `Keep the name to ${LIMITS.name} characters.`;
        // Salesforce needs a role; a blank one would be refused.
        if (!draft.role) errors.role = 'Choose a role.';
        if (emailError(email, LIMITS.email)) errors.email = emailError(email, LIMITS.email);
        if (lengthOf(mobile) > LIMITS.mobile) errors.mobile = `Keep the mobile number to ${LIMITS.mobile} characters.`;
        if (Object.keys(errors).length) return { errors, record: null };
        const record = { name, qualifiedLead: Boolean(draft.qualifiedLead), email: email || null, mobile: mobile || null, active: Boolean(draft.active), ...this.activeFields(draft, baseline) };
        // How they get messages (TEACH-25): written only when one is chosen, or one held is set back to the default.
        if (draft.preferredChannel || baseline?.preferredChannel) record.preferredChannel = draft.preferredChannel || null;
        // A role Kvell doesn't know (as it came from Salesforce) is never written back: Salesforce only
        // takes its own roles, so the stored one is left as it is.
        if (ROLES.includes(draft.role)) record.role = draft.role;
        if (draft.id) record.id = draft.id;
        return { errors: {}, record };
    }

    /**
     * TEACH-59 (R5, D153): what Active writes. Left as it was, the teacher's own Active stays as saved (a
     * stop already planned for a later day is kept). Unticked while a new school year is prepared, they
     * stay active now and are inactive from its first day; ticked, any planned stop is cleared.
     */
    activeFields(draft, baseline) {
        const held = draft.id ? this.teachers().find((t) => t.id === draft.id) : null;
        if (!held) return {};
        const toggled = Boolean(draft.active) !== Boolean(baseline?.active ?? true);
        if (!toggled) return { active: held.active !== false };
        if (draft.active) return { active: true, inactiveFrom: null };
        if (this.state.today !== this.state.realToday) return { active: held.active !== false, inactiveFrom: this.state.today };
        return { active: false };
    }

    /**
     * TEACH-59 (SETUP-110): unticking Active while a new school year is prepared does what "Who isn't
     * returning" does: their usual blocks end the day before its first day, in the one change with
     * their record, so both routes leave the same result. Anything else is the record alone.
     */
    teacherChange(record) {
        const { today, realToday } = this.state;
        if (!record.id || !record.inactiveFrom || today === realToday) return { type: 'saveRecord', kind: 'teacher', record };
        const plan = planNotReturning(this.state.data, realToday, record.inactiveFrom, [record.id]);
        const ends = plan.ok ? plan.change.changes.filter((c) => c.kind !== 'teacher') : [];
        if (!ends.length) return { type: 'saveRecord', kind: 'teacher', record };
        return { type: 'saveRecords', changes: [...ends, { type: 'saveRecord', kind: 'teacher', record }], how: 'notReturning', startDate: record.inactiveFrom, teacherIds: [record.id] };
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
        const { draft } = this.state.teacher.ed;
        letGo(teacherKey(draft.id));
        if (!draft.id) {
            this.focusNext = '[data-action="add"]';
            this.update({ chosenId: null, teacher: null, block: null, status: '' });
            return;
        }
        // Back on their row in the list (first in the page's order), or on the name when the search hides the row.
        this.focusNext = `.kv-row[data-id="${draft.id}"], [data-field="name"]`;
        this.update({ teacher: cancel(this.state.teacher), status: '' });
    }

    /**
     * Close (or Escape anywhere in the panel) puts the teacher away (D68: one panel pattern): a
     * change that can be saved is sent, one that can't is kept and said in words, and focus goes back
     * to their row (or to Add when the search hides the row, or for a new teacher).
     */
    closePanel() {
        const { draft } = this.state.teacher.ed;
        const status = this.putAway();
        // A save still waiting goes on saying "Saving…", and its answer is said here when it comes.
        const left = status || this.state.status;
        const listed = this.view.groups.some((g) => g.rows.some((r) => r.id === draft.id));
        this.focusNext = listed && draft.id ? `.kv-row[data-id="${draft.id}"]` : '[data-action="add"]';
        this.update({ chosenId: null, teacher: null, block: null, copying: false, status: left });
    }

    /** Escape in the panel closes it, unless a question or block form inside took the key first. */
    panelKey(event) {
        if (event.key === 'Escape' && this.state.teacher) this.closePanel();
    }

    /** Their week, at once: what can be saved is sent first, and what can't is kept (D108). */
    openWeek(event) {
        event.preventDefault(); // a link to another screen, never to a page address
        const teacherId = this.state.chosenId;
        this.putAway();
        this.dispatchEvent(new CustomEvent('navigate', { detail: { screen: 'teacher', teacherId } }));
    }

    // ---------- the usual schedule ----------

    /** A block form opened: its kept draft when one wasn't saved (D108), else `values`. */
    openBlock(values, focus, status) {
        const key = values.mode ? null : blockKey(this.state.chosenId, values);
        const held = key && kept(key);
        if (key) letGo(key);
        const back = key && this.takeBack(key, values, held);
        if (back) {
            this.focusNext = focus;
            this.update({ block: back, copying: false, justSaved: null, status: SAVING });
            return;
        }
        // A new block whose save was sent before the admin left, made since: opened as that block,
        // what was typed after it sent as a change to it, never a second one (SHOW-134).
        const mine = currentBlocks(this.state.data, this.state.chosenId, this.state.today);
        const landed = !values.id && held && madeFrom(held, mine, madeOf(held.draft));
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

    startBlock(event) {
        const day = Number(event.currentTarget.dataset.day);
        const status = this.finishAndKeepBlock();
        this.openBlock({ key: ++formKeys, id: null, day, weekday: String(day), kind: 'room', roomId: '', start: '', end: '', repeats: 'weekly', dates: '' }, '[data-form] [data-field="kind"]', status);
    }

    /**
     * Change opens the block in place, under its row (U7, D79): its fields, Move…, Copy… and, set
     * apart at the end, Remove. Pressed again while open, it closes, as Close does.
     */
    changeBlock(event) {
        const b = this.blockById(event.currentTarget.dataset.id);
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
     */
    startMove(event) {
        const { id, action } = event.currentTarget.dataset;
        const b = this.blockById(id);
        const status = this.finishAndKeepBlock();
        const values = { ...formOfBlock(b, ++formKeys), mode: action === 'copy-block' ? 'copy' : 'move' };
        this.openBlock(values, '[data-form] [data-field="weekday"]', status || this.state.status);
    }

    /**
     * A block's field changed: its error goes (S5). Start and end share one error; a new kind also
     * clears the room's, which only a room block needs. A field finished saves the block when it can.
     */
    editBlock(event) {
        this.typeBlock(event);
        this.finishBlock();
    }

    /** A list in the block form changed: kept in the draft only, saved once the list is left (SHOW-134). */
    typeBlock(event) {
        const { field } = event.target.dataset;
        const groups = [['start', 'end', 'times'], ['kind', 'roomId'], ['repeats', 'dates']];
        this.update({ block: typed(this.state.block, field, event.target.value, groups) });
    }

    /**
     * TEACH-56: "Add a date" for a block on chosen dates: a date read is added to its dates (once, in
     * order), the box empties for the next, and the block saves as any finished field does. Text that
     * isn't a date stays in the box, said by the box, and adds nothing.
     */
    addBlockDate(event) {
        const date = event.target.value;
        if (!isDate(date)) return;
        event.target.value = '';
        const dates = [...new Set([...datesOf({ dates: this.state.block.ed.draft.dates }), date])].sort().join(',');
        this.update({ block: typed(this.state.block, 'dates', dates, [['repeats', 'dates']]) });
        this.finishBlock();
    }

    /** TEACH-56: a chosen date's Remove takes it off the block's dates, and the block saves. */
    removeBlockDate(event) {
        const gone = event.currentTarget.dataset.date;
        const dates = datesOf({ dates: this.state.block.ed.draft.dates }).filter((d) => d !== gone).join(',');
        this.focusNext = '[data-form] [data-field="addDate"]';
        this.update({ block: typed(this.state.block, 'dates', dates, [['repeats', 'dates']]) });
        this.finishBlock();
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
    finishBlock(all = false, byHand = false, noCreate = false) {
        const st = this.state.block;
        if (!st || st.ed.draft.mode) return st;
        const form = st.ed.draft;
        const teacherId = this.state.chosenId;
        const today = this.state.today;
        // Planned against the records as they are when the change goes: this screen's while it is
        // shown, else the latest the frame holds (a change sent after the screen has gone, SHOW-134).
        const records = () => (this.connected === false ? latestRecords() ?? this.state.data : this.state.data);
        let lands = null; // where this change lands once saved: the block a later change goes to
        // The block a draft changes: its own while it still applies; once this save has ended it
        // and started a new one from today (a block that applied before today, TEACH-9), the new
        // one, so a change queued behind it never ends the old block again or makes another.
        const target = (draft, data) => {
            if (!draft.id || !lands) return draft;
            const mine = currentBlocks(data, teacherId, today);
            if (mine.some((b) => b.id === draft.id)) return draft;
            const landed = mine.find((b) => sameBlock(b, lands));
            return landed ? { ...draft, id: landed.id } : draft;
        };
        const planOf = (draft) => {
            const data = records();
            return planChange(data, today, { action: 'save', teacherId, block: target(draft, data) }, this.state.realToday);
        };
        const plan = planOf(form);
        lands = plan.lands;
        if (plan.ok && !plan.change) {
            // What the records already hold: nothing to send.
            const next = { ...st, ed: edited(form), errors: {}, held: '' };
            this.update({ block: next });
            return next;
        }
        const day = weekdayNumber(form.weekday);
        const out = finish(st, {
            // Planned from the draft given, so a change finished later and sent after the editor closed is planned again.
            check: (draft) => {
                const p = sameValues(draft, form) ? plan : planOf(draft);
                return p.ok && p.change ? { errors: {}, record: p } : { errors: p.ok ? {} : p.errors, record: null };
            },
            change: (p) => p.change,
            about: { kind: 'block', isNew: !form.id, teacherId, formKey: form.key, lands: plan.lands, known: idsOf(this.state.data.usualBlocks), key: blockKey(teacherId, form) },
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
        if (firstInError(BLOCK_ORDER, st.errors)) this.focusNext = '[data-form] [aria-invalid="true"], [data-form] [data-invalid="true"]';
    }

    /** Cancel: a Move… or Copy… form closes sending nothing; a block form is put back as saved, a new one dropped. */
    cancelBlock() {
        const st = this.state.block;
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
    blockFormKey(event) {
        if (event.key !== 'Escape') return;
        event.stopPropagation(); // the form closes, not the whole panel
        this.closeBlockForm();
    }

    /** Where focus goes back to when the block's form closes: the block's Change, or its day's add button. */
    blockOpener() {
        const form = this.state.block.ed.draft;
        if (!form.id) return `.day[data-day="${form.day}"] [data-action="add-block"]`;
        return `[data-block="${form.id}"] [data-action="change"]`;
    }

    /** After a save, focus lands on the Change of the row marked Saved, or on its day's add button. */
    landedFocus(lands) {
        if (lands && repeatOf(lands) === 'dates') return '.day_dates .block_saved [data-action="change"]';
        return lands ?`[data-day="${lands.weekday}"] .block_saved [data-action="change"], .day[data-day="${lands.weekday}"] [data-action="add-block"]` : undefined;
    }

    /** Close the block form, by default back on its day's add button (a block on no real day has none). */
    closeBlock(status, focus = `.day[data-day="${this.state.block.ed.draft.day}"] [data-action="add-block"]`, more = {}) {
        this.focusNext = focus;
        this.update({ block: null, status, ...more });
    }

    /** Move… or Copy…'s button: refused in words by the field (TEACH-41), or sent as one change (TEACH-42). */
    saveMove(form) {
        if (waiting(this.actions, { key: form.key })) return; // still being saved: a second press sends nothing
        if (this.scheduleSaving(form.id)) {
            this.update({ status: SCHEDULE_SAVING });
            return;
        }
        const to = { weekday: form.weekday, start: form.start, end: form.end };
        const plan = planChange(this.state.data, this.state.today, { action: form.mode, blockId: form.id, to }, this.state.realToday);
        if (!plan.ok) {
            this.focusNext = '[data-form] [aria-invalid="true"], [data-form] [data-invalid="true"]';
            this.update({ block: { ...this.state.block, errors: plan.errors } });
            return;
        }
        if (!plan.change) {
            this.closeBlock(plan.said, this.blockOpener());
            return;
        }
        this.sendAction(plan.change, { key: form.key, blockId: form.id, done: plan.done, failed: plan.failed, closedFailed: this.closedFailed(form), lands: plan.lands });
        this.update({ block: { ...this.state.block, errors: {} }, status: plan.said });
    }

    /** Move… or Copy…'s own button. */
    saveMoveForm() {
        this.saveMove(this.state.block.ed.draft);
    }

    /**
     * A save still waits that is about to change block `blockId` (its form's change, one handed to
     * the screen, or an action on it), or, with no block given (Copy the first day, which replaces
     * every day), any save to this teacher's usual schedule. An action planned now would be planned
     * against a block that save may end and replace (TEACH-9), so it sends nothing and says so.
     */
    scheduleSaving(blockId) {
        const teacherId = this.state.chosenId;
        const about = (a) => a?.kind === 'block' && a.teacherId === teacherId && (!blockId || a.draft?.id === blockId);
        const form = this.state.block;
        return (isWaiting(form) && (!blockId || form.ed.draft.id === blockId))
            || waiting(this.away, about)
            || waiting(this.actions, (a) => !blockId || a?.blockId === blockId);
    }

    /** An action sent with a token of its own, settled only by the answer to it (answerAction). */
    sendAction(change, about) {
        const out = track(this.actions, change, about, 'block');
        this.actions = out.saves;
        this.send(out.change);
    }

    // ---------- dragging a block to another day (TEACH-44) ----------

    /** A block row pressed with a mouse or pen (not on one of its buttons) may be dragged; touch keeps Move… and Copy…. */
    pressBlock(event) {
        if (event.button !== 0 || event.pointerType === 'touch' || event.target.closest('button')) return;
        const id = event.currentTarget.dataset.block;
        if (!canMove(this.blockById(id), this.state.today)) return;
        this.rowDrag = { id, pointerId: event.pointerId, x: event.clientX, y: event.clientY, dragging: false };
        event.currentTarget.setPointerCapture?.(event.pointerId);
    }

    /** Past a few pixels it is a drag: the day under the pointer is the drop target, shown with what dropping there would do. */
    dragBlock(event) {
        const drag = this.rowDrag;
        if (!drag || event.pointerId !== drag.pointerId) return;
        if (!drag.dragging && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < DRAG_START_PX) return;
        drag.dragging = true;
        const b = this.blockById(drag.id);
        const copy = event.ctrlKey || event.metaKey;
        const over = [...this.template.querySelectorAll('.day[data-day]')].find((section) => {
            const box = section.getBoundingClientRect();
            return section.dataset.day && event.clientY >= box.top && event.clientY < box.bottom;
        });
        const day = over ? Number(over.dataset.day) : null;
        // Over its own day a move goes nowhere; a copy there is checked like any other.
        if (!day || (day === weekdayNumber(b.weekday) && !copy)) {
            if (this.state.drop) this.update({ drop: null });
            return;
        }
        const drop = { id: b.id, day, copy, refused: this.dropPlan(b, day, copy).why ?? '' };
        const was = this.state.drop;
        if (!was || was.day !== drop.day || was.copy !== drop.copy || was.refused !== drop.refused) this.update({ drop });
    }

    /** Dropped: saved as one change (TEACH-42), or refused in words with nothing sent (TEACH-41). */
    dropBlock(event) {
        const drag = this.rowDrag;
        if (!drag || event.pointerId !== drag.pointerId) return;
        this.rowDrag = null;
        const { drop } = this.state;
        if (!drop) return;
        const b = this.blockById(drop.id);
        if (!b) {
            // The block was removed while it was dragged (the records reloaded meanwhile).
            this.update({ drop: null, status: `That block is no longer in the usual schedule. Nothing was ${drop.copy ? 'copied' : 'moved'}.` });
            return;
        }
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
        if (own) letGo(blockKey(this.state.chosenId, this.state.block.ed.draft));
        if (this.scheduleSaving(b.id)) {
            this.update({ drop: null, block: null, status: [note, SCHEDULE_SAVING].filter(Boolean).join(' ') });
            return;
        }
        this.sendAction(plan.change, { blockId: b.id, done: plan.done, failed: plan.failed, lands: plan.lands });
        this.update({ drop: null, block: null, status: [plan.said, note].filter(Boolean).join(' ') });
    }

    /** Block `b` dropped on another day, keeping its times: by the usual-schedule rules (TEACH-41, TEACH-42). */
    dropPlan(b, day, copy) {
        return planChange(this.state.data, this.state.today, { action: copy ? 'copy' : 'move', blockId: b.id, to: { weekday: day, start: b.start, end: b.end } }, this.state.realToday);
    }

    /** Pointer lost, or Escape while dragging: nothing is moved. */
    cancelDrag() {
        if (!this.rowDrag) return;
        this.rowDrag = null;
        if (this.state.drop) this.update({ drop: null });
    }

    dragKey(event) {
        if (event.key === 'Escape' && this.rowDrag) {
            event.stopPropagation(); // the drag stops, not the whole panel
            this.cancelDrag();
        }
    }

    /** Remove asks first ("Remove it?"), in the block's row, like every Remove in Kvell (SHOW-135). */
    askRemove(event) {
        this.focusNext = '[data-action="remove-yes"]';
        this.update({ removing: ask(event.currentTarget.dataset.id, 'Remove it?'), justSaved: null });
    }

    keepBlock(event) {
        this.keep(event.currentTarget.dataset.id);
    }

    /** A Move or Copy refused after its form closed: "Ana Example's block on Tuesday (Toddlers) wasn't moved". */
    closedFailed(form) {
        const b = this.blockById(form.id);
        const teacher = this.teachers().find((t) => t.id === this.state.chosenId);
        const day = weekdayNumber(b.weekday);
        const on = isWeekday(day) ? `on ${DAY_NAMES[day]}` : "that isn't on a weekday";
        return `${nameOf(teacher)}'s block ${on} (${blockWhat(b, this.state.data)}) wasn't ${form.mode === 'copy' ? 'copied' : 'moved'}`;
    }

    /** Escape on "Remove it?" keeps the block, as Keep does. */
    removeKey(event) {
        const { id } = event.currentTarget.dataset;
        if (isAsked(this.state.removing, id) && escapeKeeps(event)) this.keep(id);
    }

    keep(id) {
        this.focusNext = `[data-form] [data-action="remove"][data-id="${id}"]`;
        this.update({ removing: NOT_ASKING });
    }

    /** Removed (after "Remove it?"), with a token of its own: said removed, or why not, once its answer comes (SHOW-135). */
    removeBlock(event) {
        const b = this.blockById(event.currentTarget.dataset.id);
        const open = this.state.block;
        const own = open?.ed.draft.id === b.id;
        if (own) letGo(blockKey(this.state.chosenId, open.ed.draft));
        const note = open && !own ? this.finishAndKeepBlock() : '';
        if (own && isWaiting(open)) this.away = merge(this.away, open.saves);
        if (this.scheduleSaving(b.id)) {
            this.update({ block: null, status: [note, SCHEDULE_SAVING].filter(Boolean).join(' ') });
            return;
        }
        const plan = planChange(this.state.data, this.state.today, { action: 'remove', blockId: b.id }, this.state.realToday);
        this.sendAction(plan.change, { blockId: b.id, done: plan.said.replace('Removing', 'Removed'), failed: "The block wasn't removed" });
        // The Remove button goes with the block: land on its day's add button instead.
        this.focusNext = `.day[data-day="${weekdayNumber(b.weekday)}"] [data-action="add-block"]`;
        this.update({ block: null, status: [plan.said, note].filter(Boolean).join(' ') });
    }

    askCopy() {
        const refused = this.view.schedule.copy.refused;
        const note = this.finishAndKeepBlock();
        if (refused) {
            this.update({ copying: false, block: null, status: [note, refused].filter(Boolean).join(' ') });
            return;
        }
        this.focusNext = '[data-action="copy-yes"]';
        this.update({ copying: true, block: null, status: note });
    }

    cancelCopy() {
        this.focusNext = '[data-action="copy"]';
        this.update({ copying: false });
    }

    /** Escape on the copy question cancels it, as Cancel does. */
    copyKey(event) {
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
        const plan = planChange(this.state.data, this.state.today, { action: 'copyFirstDay', teacherId: this.state.chosenId }, this.state.realToday);
        if (!plan.ok) {
            this.update({ copying: false, status: plan.why });
            return;
        }
        this.sendAction(plan.change, { done: plan.said.replace('Copying', 'Copied'), failed: "The copy wasn't made" });
        this.update({ copying: false, status: plan.said });
    }

    blockById(id) {
        return this.state.data.usualBlocks.find((b) => b.id === id);
    }

    send(change) {
        this.dispatchEvent(new CustomEvent('save', { detail: { change } }));
    }
}

// ---------- what the template shows ----------

/** A teacher as the editor holds them; Active as of `on`, the day the screen works from (R5, TEACH-59). */
function draftOf(t, on) {
    return { id: t.id, name: t.name ?? '', role: t.role ?? '', qualifiedLead: Boolean(t.qualifiedLead), email: t.email ?? '', mobile: t.mobile ?? '', preferredChannel: t.preferredChannel ?? '', active: activeOn(t, on) };
}

function weekdayNumber(value) {
    return typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value;
}

function isWeekday(n) {
    return Number.isInteger(n) && n >= 1 && n <= 7;
}

/** A block form's name in what is said of its save: by its day, or its chosen dates (TEACH-56). */
function blockName(form, day) {
    if (repeatOf(form) === 'dates') return form.id ? 'The block on chosen dates' : 'The new block on chosen dates';
    if (!form.id) return `The new block on ${DAY_NAMES[form.day]}`;
    return `The block ${isWeekday(day) ? `on ${DAY_NAMES[day]}` : "that isn't on a weekday"}`;
}

export function roleLabel(role, words) {
    if (ROLES.includes(role)) return Word(role, words);
    return role ? String(role) : 'No role';
}

function nameOf(record) {
    return record?.name?.trim() || NO_NAME;
}


function timesOf(start, end) {
    return checkTimes(start, end) === 'notATime' ? `${start || '?'} to ${end || '?'}` : spoken(start, end);
}

export function buildView(state) {
    const { data, today, query, chosenId } = state;
    const draft = state.teacher?.ed.draft;
    // Teachers whose changes are kept, not saved yet (D108): marked on their row.
    const keptIds = new Set(keptKeys('teachers:teacher:').map((k) => k.slice('teachers:teacher:'.length)));
    const words = data?.words;
    const teachers = data?.teachers ?? [];
    const rooms = data?.rooms ?? [];
    const roomsById = new Map(rooms.map((r) => [r.id, r]));
    // R35: rooms in the center's order; a room that isn't on the list sorts with no order.
    const roomOrder = (a, b) => comparePlaces(roomsById.get(a), roomsById.get(b));
    // Only a block in an active room on the list, on a day the center is open, places a teacher: the
    // coverage rules never apply any other, so they are in no room at all. An inactive room is still
    // named, marked inactive.
    const open = openWeekdays(data?.center);
    // A block on chosen dates (R36) places them on those dates, whatever their weekday.
    const counts = (b) => b.kind === 'room' && roomsById.has(b.roomId) && (repeatOf(b) === 'dates' || open.includes(weekdayNumber(b.weekday)));
    const roomsOf = (teacherId) => [...new Set(currentBlocks(data, teacherId, today).filter(counts).map((b) => b.roomId))].sort(roomOrder);
    const isActiveRoom = (id) => roomsById.get(id).active !== false;

    const wanted = plain(query);
    const allRows = [...teachers]
        .sort((a, b) => compareNames(nameOf(a), nameOf(b)) || (a.id < b.id ? -1 : 1))
        .map((t) => {
            const roomIds = roomsOf(t.id);
            const placed = roomIds.some(isActiveRoom);
            // Two lines: the name, then their rooms and role. Qualified as lead (separate, D74) is said
            // only when the role doesn't already say it; contact details are in the editor.
            const roomNames = [...roomIds.filter(isActiveRoom), ...roomIds.filter((id) => !isActiveRoom(id))]
                .map((id) => (isActiveRoom(id) ? nameOf(roomsById.get(id)) : `${nameOf(roomsById.get(id))} (inactive)`));
            const where = roomNames.length ? roomNames.join(', ') : `No ${word('room', words)}`;
            const qualified = t.qualifiedLead && t.role !== 'lead' ? `, qualified as ${word('lead', words)}` : '';
            // TEACH-59: a stop planned for a later day is said.
            const stops = activeOn(t, today) && isDate(t.inactiveFrom) ? `, inactive from ${monthDay(t.inactiveFrom)}` : '';
            const chosen = t.id === chosenId;
            return {
                id: t.id,
                name: nameOf(t),
                facts: `${where} · ${roleLabel(t.role, words)}${qualified}${stops}`,
                // R5: as of the day the screen works from (a new school year's first day, TEACH-58).
                active: activeOn(t, today),
                placed,
                substitute: t.role === 'substitute',
                // TEACH-61 (D163): an admin is called in when needed, with no usual week, as a substitute is.
                admin: t.role === 'admin',
                pressed: String(chosen),
                unsaved: keptIds.has(t.id),
                className: `kv-row kv-focus teacher${chosen ? ' kv-selected' : ''}`
            };
        });
    const rows = allRows.filter((r) => !wanted || plain(r.name).includes(wanted));
    // Headed "Placed in rooms · 90", as every list card is (U12), read as "Placed in rooms, 90 teachers".
    const group = (key, title, list) => ({ key, title, rows: list, count: String(list.length), spoken: `${title}, ${count(list.length, 'teacher', words)}` });
    const groups = [
        // One pair, both in the center's plural for rooms, so neither guesses "a" or "an" (TEACH-24).
        group('placed', `Placed in ${word('rooms', words)}`, rows.filter((r) => r.active && !r.substitute && !r.admin && r.placed)),
        group('unplaced', `Not placed in ${word('rooms', words)}`, rows.filter((r) => r.active && !r.substitute && !r.admin && !r.placed)),
        // Substitutes are called in to cover, so they need no usual week and are never "not placed" (TEACH-50); admins too (TEACH-61).
        group('substitutes', Word('substitutes', words), rows.filter((r) => r.active && r.substitute)),
        group('admins', Word('admins', words), rows.filter((r) => r.active && r.admin)),
        group('inactive', 'Inactive', rows.filter((r) => !r.active))
    ].filter((g) => g.rows.length);

    return {
        hasData: Boolean(data && today),
        // Every list card says what it holds and how many: "Teachers · 95" (U21).
        listTitle: Word('teachers', words),
        listCount: String(teachers.length),
        listName: `${Word('teachers', words)}, ${teachers.length}`, // read as "Teachers, 95", never "dot"
        addLabel: `Add ${word('teacher', words)}`,
        listLabel: Word('teachers', words),
        groups,
        hasGroups: groups.length > 0,
        addClass: `kv-button${teachers.length ? ' kv-button_secondary' : ''} kv-focus`, // SHOW-142
        emptyText: teachers.length ? `No ${word('teachers', words)} match "${query.trim()}".` : `No ${word('teachers', words)} yet.`,
        editor: editorView(state, words, data?.center),
        activeHint: activeHint(state),
        schedule: draft?.id ? scheduleView(state, words, rooms, roomsById) : null,
        status: state.status,
        // The shared side panel: beside the list when wide, a drawer over it below 1180px while one is chosen.
        panelClass: `side kv-panel${draft ? ' kv-panel-open' : ''}`,
        panelLabel: draft ? editorView(state, words, data?.center).title : 'Details',
        // SHOW-151: with nothing chosen, what is fixed here, only when there is any (D155).
        summary: draft ? null : summaryView(teachersAsOf(data, today), today, allRows, words),
        // TEACH-58: while a new school year is prepared, said above everything else on the screen.
        newYear: today && state.realToday && today !== state.realToday
            ? `For the new school year, from ${longDate(today, state.realToday)}: ${word('teachers', words)} show as they will be then, and a change to a ${word('usualSchedule', words)} starts that day. Today's coverage stays as it is.`
            : ''
    };
}

/** TEACH-58: the day the screen works from: a new school year's first day while it is later than today, else today. */
function workingDay(from, today) {
    return isDate(from) && today && from > today ? from : today;
}

/**
 * SHOW-151 (D155): what Teachers fixes, each part only when it holds someone, the card only when one
 * does: the teachers in no room (the list's own "Not placed" group), those with a block once set to every 2, 3
 * or 4 weeks (TEACH-62), the rooms with no lead on their usual
 * schedule today, and who has no way to be messaged (teachersSummary). A teacher's name opens them.
 */
function summaryView(data, today, rows, words) {
    const unplaced = rows.filter((r) => r.active && !r.substitute && !r.admin && !r.placed).map((r) => ({ id: r.id, text: r.name }));
    // TEACH-62 (D163): whoever has a block still on the schedule set to every 2, 3 or 4 weeks, which counts on no day until changed.
    const old = new Set(currentBlocks(data, null, today, true).filter((b) => everyFewWeeks(b)).map((b) => b.teacherId));
    const oldRepeats = rows.filter((r) => old.has(r.id)).map((r) => ({ id: r.id, text: r.name }));
    const s = teachersSummary(data, today);
    const parts = [
        { key: 'unplaced', title: `Not placed in ${word('rooms', words)} · ${unplaced.length}`, opens: true, ...listed(unplaced) },
        { key: 'repeats', title: `A repeat to change · ${oldRepeats.length}`, opens: true, ...listed(oldRepeats) },
        { key: 'nolead', title: s.noLeadTitle, opens: false, ...s.noLead },
        { key: 'unreachable', title: s.unreachableTitle, opens: true, ...s.unreachable }
    ]
        .filter((p) => p.rows.length)
        .map((p) => ({ ...p, listKey: `${p.key}-list` }));
    return parts.length ? { parts } : null;
}

/**
 * TEACH-59: under Active: that past days are kept, a stop planned for a later day, and while a new
 * school year is prepared, that unticking takes effect from its first day.
 */
function activeHint(state) {
    const id = state.teacher?.ed.draft.id;
    const t = id ? (state.data?.teachers ?? []).find((x) => x.id === id) : null;
    const { today, realToday } = state;
    if (today && realToday && today !== realToday) {
        // Ticked as saved: unticking stops them at the first day. Unticked as saved: ticking takes effect today.
        const saved = state.teacher?.ed.baseline?.active ?? true;
        const schedule = word('usualSchedule', state.data?.words);
        if (saved) return `Unticked, nothing changes until ${longDate(today, realToday)}, the new school year's first day: their ${schedule} ends the day before and they are inactive from then. Past days are kept.`;
        // One stopping on a day still ahead: ticking takes effect today, and an ended schedule stays ended.
        if (t && t.active !== false && isDate(t.inactiveFrom) && t.inactiveFrom > realToday) {
            return `Ticked, they are active again from today, not only from ${longDate(t.inactiveFrom, realToday)}. Their ${schedule} that was ended doesn't come back: Undo brings it back. Past days are kept.`;
        }
        return 'Past days are kept.';
    }
    if (t && activeOn(t, today) && isDate(t.inactiveFrom)) return `Inactive from ${longDate(t.inactiveFrom, today)}. Past days are kept.`;
    return 'Past days are kept.';
}

function editorView(state, words, center) {
    const st = state.teacher;
    if (!st) return null;
    const { draft } = st.ed;
    const { errors } = st;
    const held = heldReason(st);
    const roles = ROLES.map((r) => ({ key: r, value: r, label: roleLabel(r, words), selected: draft.role === r }));
    // A role Kvell doesn't know (as it came from Salesforce) stays shown as it is, not swapped for another.
    if (!ROLES.includes(draft.role)) roles.unshift({ key: 'other', value: draft.role, label: roleLabel(draft.role, words), selected: true });
    const title = draft.id ? draft.name.trim() || NO_NAME : `New ${word('teacher', words)}`;
    return {
        // The panel names the chosen teacher, with the kind under it (D68: one panel header): an admin
        // is "Admin"; everyone else, substitutes and floaters too, is a teacher (TEACH-63, D162).
        title,
        kind: draft.id ? Word(draft.role === 'admin' ? 'admin' : 'teacher', words) : '',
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
        qualifiedLabel: `Qualified as ${word('lead', words)}`,
        limits: LIMITS,
        fields: Object.fromEntries(TEACHER_ORDER.map((key) => [key, fieldAria(errors, key)])),
        weekLabel: 'Open their week',
        ...channelView(draft, center, words)
    };
}

/**
 * TEACH-25: how this teacher gets messages (R19): the center's default, or one of the channels the
 * center has set up that Kvell can send by. One saved that isn't set up any more is shown as it is,
 * marked, so it is never quietly swapped (Kvell then uses the default, MSG-4).
 */
function channelView(draft, center, words) {
    const set = (center?.channels ?? []).filter((c) => BUILT_CHANNELS.includes(c));
    const fallback = set.includes(center?.defaultChannel) ? center.defaultChannel : 'copy';
    const chosen = draft.preferredChannel ?? '';
    const channels = [
        { key: 'default', value: '', label: `The center's default (${CHANNEL_NAMES[fallback]})`, selected: !chosen },
        ...set.map((c) => ({ key: c, value: c, label: CHANNEL_NAMES[c] ?? c, selected: chosen === c }))
    ];
    if (chosen && !set.includes(chosen)) channels.push({ key: 'other', value: chosen, label: `${CHANNEL_NAMES[chosen] ?? chosen} (not set up)`, selected: true });
    // TEACH-25: said only when it applies: the channel their messages would actually go by (their own
    // when the center has it set up, otherwise the default, MSG-4) is email, and there is no address.
    const byEmail = (set.includes(chosen) ? chosen : fallback) === 'email';
    return {
        channels,
        channelLabel: `How they get ${word('messages', words)}`,
        channelHint: byEmail && !String(draft.email ?? '').trim() ? 'Email needs an email address.' : ''
    };
}

function scheduleView(state, words, rooms, roomsById) {
    const { data, today, chosenId, copying, drop, justSaved } = state;
    const block = state.block?.ed.draft ?? null;
    const errors = state.block?.errors ?? {};
    // Block forms whose changes are kept, not saved yet (D108): marked on their row, or their day's Add.
    const keptBlocks = new Set(keptKeys(`teachers:block:${chosenId}:`).map((k) => k.slice(`teachers:block:${chosenId}:`.length)));
    // The days shown are a week's (every day when the center opens on none); a day it doesn't open says so (R34).
    const open = openWeekdays(data?.center);
    const shown = weekDays(data?.center);
    const mine = currentBlocks(data, chosenId, today);
    const onDates = (b) => repeatOf(b) === 'dates';
    const days = [...new Set([...shown, ...mine.filter((b) => !onDates(b)).map((b) => weekdayNumber(b.weekday)).filter(isWeekday)])].sort((a, b) => a - b);
    const rowOf = (b, dayName) => {
        const what = b.kind === 'room' ? (b.roomId ? nameOf(roomsById.get(b.roomId)) : `No ${word('room', words)} chosen`) : kindLabel(b.kind, words);
        const notes = [];
        if (b.kind === 'room' && b.roomId && roomsById.get(b.roomId)?.active === false) notes.push(`${Word('room', words)} inactive`);
        // TEACH-56: how it repeats, when not every week.
        const repeat = repeatWords(b, today);
        if (repeat) notes.push(repeat);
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
            className: `block${canMove(b, today) ? ' block_movable' : ''}${editing ? ' kv-selected' : ''}${saved ? ' block_saved' : ''}${drop?.id === b.id ? ' block_dragging' : ''}`,
            // The day leads each name, so the same block on five days is never five identical buttons.
            changeLabel: `Change ${dayName}: ${what}, ${when}`,
            moveLabel: `Move ${dayName}: ${what}, ${when}`,
            copyLabel: `Copy ${dayName}: ${what}, ${when}`,
            removeLabel: `Remove ${dayName}: ${what}, ${when}${startedBefore(b, today) ? `, ${onWords(today, state.realToday)}` : ''}`
        };
    };
    const order = (a, b) => String(a.start).localeCompare(String(b.start)) || String(a.end).localeCompare(String(b.end)) || String(a.id).localeCompare(String(b.id));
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
            note: open.includes(day) ? '' : 'The center is closed on this day.',
            blocks,
            items,
            hasItems: items.length > 0,
            empty: 'Nothing scheduled.',
            addLabel: `Add to ${DAY_NAMES[day]}`,
            unsaved: keptBlocks.has(`new-${day}`) && !(block && !block.id && block.day === day),
            canAdd: !(block && !block.id && block.day === day)
        };
    });
    // TEACH-56: blocks on chosen dates have no weekday: listed together after the week, only when there are any.
    const dated = mine.filter(onDates).sort((a, b) => String(datesOf(a).slice().sort()[0]).localeCompare(String(datesOf(b).slice().sort()[0])) || order(a, b)).map((b) => rowOf(b, 'On chosen dates'));
    if (dated.length) {
        const items = withForm(dated, false);
        sections.push({ key: 'day-dates', day: '', className: 'day day_dates', dropNote: '', name: 'On chosen dates', note: '', blocks: dated, items, hasItems: true, empty: '', canAdd: false });
    }
    const odd = mine.filter((b) => !onDates(b) && !isWeekday(weekdayNumber(b.weekday))).sort(order).map((b) => rowOf(b, 'Not on a weekday'));
    if (odd.length) {
        const items = withForm(odd, false);
        sections.push({ key: 'day-odd', day: '', className: 'day', dropNote: '', name: 'Not on a weekday', note: 'These blocks need a day.', blocks: odd, items, hasItems: true, empty: '', canAdd: false });
    }
    // Copy the first day to the others: offered with why it can't be done yet, if it can't.
    const { source, targets, ok, why } = planChange(data, today, { action: 'copyFirstDay', teacherId: chosenId }, state.realToday);
    const refused = ok ? '' : why;
    return {
        title: Word('usualSchedule', words),
        sections,
        form: block ? { ...blockForm(block, errors, words, rooms, roomsById, data, open, today), ...heldView(state.block) } : null,
        copy: {
            source,
            targets,
            shown: targets.length > 0,
            label: `Copy ${DAY_NAMES[source]} to the other weekdays`,
            refused,
            asking: copying,
            question: `Copy ${DAY_NAMES[source]} to ${targets.map((d) => DAY_NAMES[d]).join(', ')}, starting ${today === state.realToday ? 'today' : monthDay(today)}? This replaces what's there.`
        }
    };
}

/** "Not saved yet", Cancel and Try again for a block form, only while its changes are held. */
function heldView(st) {
    const held = heldReason(st);
    return { notSavedYet: held ? NOT_SAVED_YET : '', refused: held === 'refused', summary: summaryWords(st.errors) };
}

/**
 * A day's list with the open block form in it (U7, D79): under the row of the block being changed,
 * or at the end for a new block. The form's item carries that block's Move…, Copy… and Remove.
 */
function withForm(rows, addingHere) {
    const items = rows.flatMap((row) => (row.editing ? [row, { ...row, key: `form-${row.id}`, isForm: true, existing: true }] : [row]));
    if (addingHere) items.push({ key: 'form-new', isForm: true, existing: false });
    return items;
}

function blockForm(block, errors, words, rooms, roomsById, data, open, today) {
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
    return {
        title: mode?.title ?? (block.id ? 'Change block' : `Add to ${DAY_NAMES[block.day]}`),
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
        ...(mode ? { showRepeats: false } : repeatForm(block, errors, today))
    };
}

/**
 * TEACH-56 (D154, D155, D163): the block form's Repeats list, Every week or On chosen dates, and only what
 * its choice needs: the dates chosen, each with its Remove, and "Add a date". A repeat Kvell doesn't know
 * stays shown as it is until another is chosen; TEACH-62: one once every 2, 3 or 4 weeks is shown so
 * ("Every 2 weeks (no longer used)"), its error on Repeats from the moment the form opens.
 */
function repeatForm(block, errors, today) {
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
