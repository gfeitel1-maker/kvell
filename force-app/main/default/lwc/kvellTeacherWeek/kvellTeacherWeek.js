import { LightningElement, api } from 'lwc';
import { planDay, addDays, weekdayOf, toMinutes, toTime, checkTimes, problemSubjects, openWeekdays, dayStatus } from 'c/coverageRules';
import { PX_PER_MINUTE, NO_NAME, hourMarks, spoken, coverRemovedText, weekDays, closedDayText } from 'c/kvellGrid';
import { placesById, placeName, coverPlaceId } from 'c/coveragePlaces';
import { canMove, planChange, blockWhat, moveForm } from 'c/kvellUsualSchedule';
import { word, Word, aWord, closedDaySentence } from 'c/kvellWords';
import { weekLabel } from 'c/kvellDates';

const ROLES = ['lead', 'assistant', 'float'];
let tokens = 0; // each Make inactive's or cover removal's own token, so only the answer to it settles it
const LABEL_MIN_PX = 18; // a stretch shorter than this leaves its words to hover and screen readers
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
 * day says why. Previous and next week, and back to all teachers. Actions: Record absence and Make
 * inactive (asked first), both for an active teacher only, and Change usual schedule. A cover block
 * offers Remove, asked first ("Remove this cover?" Remove / Keep), ACT-18. Assign as cover and their
 * messages come later (TEACH planned rows).
 *
 * Inputs: `data` (the rules input, docs/data.md, with the `range` of dates it holds records for),
 * `today`, `teacherId`, `saved` { token, ok, error } (the answer to a change sent with a token, once
 * it and its reload are done). A date outside the range says "Not loaded yet" rather than showing a plan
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
 * Events: `navigate` { screen: 'leave' | 'teachers', teacherId? }; `openday` { date } when a day's
 * heading is chosen; `needdata` { date }, once per date, with the first day of the week shown that
 * the records don't cover (the frame passes it on); `save` { change: { type: 'saveRecord', kind:
 * 'teacher', record: { id, active: false }, token } } or { change: { type: 'removeRecord', kind:
 * 'cover', id, token } } or a usual block moved or copied ({ type: 'saveRecord' | 'saveRecords', …, how: 'move' | 'copy', token },
 * TEACH-42; `how` names it "Moved" or "Copied" in the history, HIST-6), each settled when `saved` answers its token.
 */
export default class KvellTeacherWeek extends LightningElement {
    input = { data: undefined, today: undefined, teacherId: undefined, offset: 0 };
    view = buildWeek(this.input);
    asking = false; // the Make inactive question is open
    status = '';
    focusNext = null; // where focus goes after the next render
    asked = null; // the last date asked for, so each is asked for once
    pendingInactive = null; // Make inactive sent and not yet answered: { token, teacherId }
    removing = null; // the cover whose Remove is being asked about: { coverId, segKey, date, label, question }
    pendingRemove = null; // a cover removal sent and not yet answered: { token, teacher, room, on, start, end }
    pendingMove = null; // a block moved or copied, sent and not yet answered: { token, done, failed }
    drag = null; // a block being dragged: { blockId, segKey, pointerId, x, y, dragging, to?, copy?, refused? }
    menu = null; // a block chosen: { blockId, segKey, date, mode: null | 'move' | 'copy', form: { weekday, start, end }, errors }
    clickAfterDrag = false; // the click a drop sends is not a choice
    _saved;

    renderedCallback() {
        const date = this.view.firstUnloaded;
        if (date && date !== this.asked) {
            this.asked = date;
            this.dispatchEvent(new CustomEvent('needdata', { detail: { date } }));
        }
        // The day list shows the day being chosen, whatever the options were before.
        for (const select of this.template.querySelectorAll('select[data-move-field]')) {
            if (select.value !== select.dataset.value) select.value = select.dataset.value;
        }
        if (this.focusNext) {
            // One selector, or several in order of preference.
            const target = [this.focusNext].flat().map((selector) => this.template.querySelector(selector)).find(Boolean);
            this.focusNext = null;
            if (target) target.focus();
        }
    }

    @api
    get data() {
        return this.input.data;
    }
    set data(value) {
        this.change({ data: value });
        // A chosen block that is no longer in the records can't be moved; say so rather than keep a stale form.
        if (this.menu && !this.blockById(this.menu.blockId)) {
            this.menu = null;
            this.status = 'That block was changed elsewhere, so nothing was moved. Look again and move it if needed.';
        }
    }

    /**
     * The answer to Make inactive, once it and its reload are done: the records held then say what
     * is now true, the teacher inactive or still active (with the refusal's words when refused), so
     * the status never stays at "Making" (B43). Records arriving before the answer settle nothing.
     */
    @api
    get saved() {
        return this._saved;
    }
    set saved(value) {
        this._saved = value;
        if (this.pendingMove && value?.token === this.pendingMove.token) {
            const { done, failed } = this.pendingMove;
            const why = typeof value.error === 'string' ? value.error.trim().replace(/[.!]+$/, '') : '';
            this.status = value.ok ? done : `${failed}: ${why || 'it could not be saved'}.`;
            this.pendingMove = null;
            return;
        }
        if (this.pendingRemove && value?.token === this.pendingRemove.token) {
            this.status = coverRemovedText(this.pendingRemove, value, this.input.data?.words);
            this.pendingRemove = null;
            return;
        }
        const pending = this.pendingInactive;
        if (!pending || !value || value.token !== pending.token) return;
        this.pendingInactive = null;
        const teacher = (this.input.data?.teachers ?? []).find((t) => t.id === pending.teacherId);
        const why = !value.ok && typeof value.error === 'string' ? value.error.trim().replace(/[.!]+$/, '') : '';
        if (teacher?.active === false) this.status = `${this.view.name} is now inactive.`;
        else this.status = `${this.view.name} is still active${why ? `: ${why}` : ''}.`;
    }

    @api
    get today() {
        return this.input.today;
    }
    set today(value) {
        this.change({ today: value });
    }

    @api
    get teacherId() {
        return this.input.teacherId;
    }
    set teacherId(value) {
        // Another teacher starts again at the week containing today.
        this.asking = false;
        this.status = '';
        this.pendingInactive = null;
        this.removing = null;
        this.pendingRemove = null;
        this.pendingMove = null;
        this.menu = null;
        this.drag = null;
        this.change({ teacherId: value, offset: 0 });
    }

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

    /** Back to the week containing today. The button stays (marked unavailable there), so focus stays on it. */
    thisWeek() {
        this.leaveWeek();
        this.change({ offset: 0 });
    }

    /** Another week: a question, a chosen block or a drag on this one goes. */
    leaveWeek() {
        this.removing = null;
        this.menu = null;
        this.drag = null;
    }

    /**
     * The days drawn: the cover being asked about or the block chosen marked as the one chosen (D73),
     * the block being dragged faded where it was, and the preview where it would land (TEACH-40).
     */
    get columns() {
        const chosen = this.removing?.segKey ?? this.menu?.segKey;
        const drag = this.drag?.dragging ? this.drag : null;
        if (!chosen && !drag) return this.view.columns;
        return this.view.columns.map((c) => ({
            ...c,
            preview: drag?.to?.date === c.date ? this.previewOf(drag) : null,
            segments: c.segments.map((s) => {
                if (s.key === chosen) return { ...s, className: `${s.className} kv-selected` };
                if (s.key === drag?.segKey) return { ...s, className: `${s.className} seg_dragging` };
                return s;
            })
        }));
    }

    /** Where a dragged block would land, in words: blue-50 with a blue outline, or why it can't go there. */
    previewOf(drag) {
        const { rangeStart, rangeEnd } = this.view;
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

    blockById(id) {
        return (this.input.data?.usualBlocks ?? []).find((b) => b.id === id);
    }

    /** Block `b` moved or copied to `to` by the usual-schedule rules: refused in words, nothing to do, or the change to send. */
    plan(b, to, copy) {
        return planChange(this.input.data, this.input.today, { action: copy ? 'copy' : 'move', blockId: b.id, to });
    }

    // ---------- dragging a usual block (TEACH-40 to TEACH-42) ----------

    /** A usual block pressed with a mouse or pen may be dragged; touch keeps the block's Move… and Copy…. */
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
    dragBlock(event) {
        const drag = this.drag;
        if (!drag || event.pointerId !== drag.pointerId) return;
        if (!drag.dragging && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < DRAG_START_PX) return;
        const b = this.blockById(drag.blockId);
        const length = toMinutes(b.end) - toMinutes(b.start);
        const moved = Math.round((event.clientY - drag.y) / PX_PER_MINUTE / SNAP_MINUTES) * SNAP_MINUTES;
        // It stays within the hours drawn, the way a dragged item stays on its board.
        const { rangeStart, rangeEnd } = this.view;
        const start = Math.max(Math.min(toMinutes(b.start) + moved, rangeEnd - length), rangeStart);
        const over = [...this.template.querySelectorAll('.column[data-date]')].find((column) => {
            const box = column.getBoundingClientRect();
            return event.clientX >= box.left && event.clientX < box.right;
        });
        const date = over?.dataset.date ?? drag.to?.date ?? drag.segKey.slice(0, 10);
        const to = { date, weekday: weekdayOf(date), start: toTime(start), end: toTime(start + length) };
        const copy = event.ctrlKey || event.metaKey;
        const was = drag.to;
        if (drag.dragging && was.date === to.date && was.start === to.start && drag.copy === copy) return;
        this.drag = { ...drag, dragging: true, to, copy, refused: this.dropRefusal(b, to, copy) };
    }

    /**
     * Why a block can't be dropped at `to` on the week shown (TEACH-41): a day not open on the week
     * (closed, not loaded, can't be worked out), the usual-schedule rules (kvellUsualSchedule), and the
     * hours drawn for that day, so the grey of closed time is never a place to drop.
     */
    dropRefusal(b, to, copy) {
        const column = this.view.columns.find((c) => c.date === to.date);
        if (column.state === 'closed') return closedDaySentence(column.listLabel, this.input.data.words);
        if (column.state !== 'open') return `${column.listLabel} isn't loaded yet.`;
        const plan = this.plan(b, to, copy);
        if (!plan.ok) return plan.why;
        const { open, close } = column.hours;
        if (toMinutes(to.start) < toMinutes(open) || toMinutes(to.end) > toMinutes(close)) {
            return `That reaches outside the hours on ${column.listLabel}, ${spoken(open, close)}.`;
        }
        return '';
    }

    /** Dropped: saved at once as one change (TEACH-42), or refused in words with nothing sent (TEACH-41). */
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
        this.save(this.blockById(drag.blockId), drag.to, drag.copy, null); // a pointer drop leaves focus where it is
    }

    /** Pointer lost, or Escape while dragging: nothing is moved. */
    cancelDrag() {
        this.drag = null;
    }

    blockKey(event) {
        if (event.key === 'Escape' && this.drag) {
            event.stopPropagation();
            this.cancelDrag();
        }
    }

    /** One change through the door, with its own token, said in words now and settled by its answer. */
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
        const token = `teacher-week-${++tokens}`;
        this.pendingMove = { token, done: moved.done, failed: moved.failed };
        this.status = moved.said;
        this.dispatchEvent(new CustomEvent('save', { detail: { change: { ...moved.change, how: copy ? 'copy' : 'move', token } } }));
    }

    // ---------- a block's Move… and Copy… (TEACH-43), the route without dragging ----------

    /** Choosing a usual block (a click or Enter) shades it and offers Move… and Copy… above the week. */
    chooseBlock(event) {
        if (this.clickAfterDrag) {
            this.clickAfterDrag = false;
            return;
        }
        const { blockId, segKey } = event.currentTarget.dataset;
        const b = this.blockById(blockId);
        this.removing = null;
        this.asking = false;
        this.status = '';
        this.menu = { blockId, segKey, mode: null, form: { weekday: String(b.weekday), start: b.start, end: b.end }, errors: {} };
        this.focusNext = '[data-action="block-move"]';
    }

    /** What the block's actions and its form show. */
    get menuView() {
        const menu = this.menu;
        if (!menu) return null;
        const data = this.input.data;
        const b = this.blockById(menu.blockId);
        const what = blockWhat(b, data);
        const day = DAY_NAMES[Number(b.weekday)];
        const form = menu.mode ? moveForm({ ...b, weekday: menu.form.weekday, mode: menu.mode }, data, openWeekdays(data.center)) : null;
        const error = (field) => menu.errors[field] ?? '';
        return {
            label: `${what}, ${day}`,
            question: `${what}, ${spoken(b.start, b.end)} on ${day}, on ${this.view.name}'s ${word('usualSchedule', data.words)}.`,
            moveLabel: `Move ${what}, ${day}`,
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

    /** Move… or Copy…: the same small form, the day and times only, with the block's own as they are. */
    chooseMode(event) {
        this.menu = { ...this.menu, mode: event.currentTarget.dataset.action === 'block-copy' ? 'copy' : 'move', errors: {} };
        this.focusNext = '[data-move-field="weekday"]';
    }

    /** A field changed: its error goes (start and end share one). */
    editMove(event) {
        const field = event.target.dataset.moveField;
        const errors = { ...this.menu.errors };
        delete errors[field === 'weekday' ? 'weekday' : 'times'];
        this.menu = { ...this.menu, form: { ...this.menu.form, [field]: event.target.value }, errors };
    }

    /** The form's Save: refused in words by its field (TEACH-41), or sent as one change (TEACH-42). */
    saveMove() {
        const { blockId, segKey, mode, form } = this.menu;
        const b = this.blockById(blockId);
        const copy = mode === 'copy';
        const plan = this.plan(b, form, copy);
        if (!plan.ok) {
            this.menu = { ...this.menu, errors: plan.errors };
            this.focusNext = '[data-move-field][aria-invalid="true"]';
            return;
        }
        // Focus goes back to the block's place on the week (the moved block arrives with the reload).
        this.save(b, form, copy, [`[data-seg-key="${segKey}"]`, `.day-head[data-date="${segKey.slice(0, 10)}"]`]);
    }

    /** Close, Cancel or Escape: nothing is sent, and focus goes back to the block. */
    closeMenu() {
        this.focusNext = `[data-seg-key="${this.menu.segKey}"]`;
        this.menu = null;
    }

    menuKey(event) {
        if (event.key === 'Escape') this.closeMenu();
    }

    /** A cover block chosen: Remove asks first, above the week (ACT-18). */
    askRemoveCover(event) {
        const { coverId, segKey } = event.currentTarget.dataset;
        const data = this.input.data;
        const cover = (data.covers ?? []).find((c) => c.id === coverId);
        if (!cover) return;
        const words = data.words;
        const room = placeName(data, coverPlaceId(cover));
        const day = format(cover.date, { weekday: 'long', month: 'long', day: 'numeric' });
        const what = word('cover', words);
        this.menu = null;
        this.removing = {
            coverId,
            segKey,
            date: cover.date,
            label: `Remove this ${what}`,
            question: `Remove this ${what}? ${this.view.name} ${word('covering', words)} ${room}, ${day}, ${spoken(cover.start, cover.end)}.`,
            pending: { teacher: this.view.name, room, on: ` on ${day}`, start: cover.start, end: cover.end }
        };
        this.status = '';
        this.focusNext = '[data-action="cover-remove"]';
    }

    /** Keep sends nothing, and focus goes back to the cover block. */
    keepCover() {
        this.focusNext = `[data-seg-key="${this.removing.segKey}"]`;
        this.removing = null;
    }

    /** Escape on the Remove question answers Keep. */
    coverKey(event) {
        if (event.key === 'Escape') this.keepCover();
    }

    /**
     * Remove answered: sent with a token and settled on its own answer, "Removed: …" or the refusal
     * in Salesforce's words. The block goes with the reload, so focus goes to its day's heading.
     */
    removeCover() {
        const { coverId, date, pending } = this.removing;
        const token = `teacher-week-${++tokens}`;
        this.pendingRemove = { token, ...pending };
        this.removing = null;
        this.status = `Removing ${pending.teacher}'s ${word('cover', this.input.data?.words)}.`;
        this.focusNext = `.day-head[data-date="${date}"]`;
        this.dispatchEvent(new CustomEvent('save', { detail: { change: { type: 'removeRecord', kind: 'cover', id: coverId, token } } }));
    }

    recordAbsence() {
        this.dispatchEvent(new CustomEvent('navigate', { detail: { screen: 'leave', teacherId: this.input.teacherId } }));
    }

    changeSchedule() {
        this.dispatchEvent(new CustomEvent('navigate', { detail: { screen: 'teachers', teacherId: this.input.teacherId } }));
    }

    askInactive() {
        this.menu = null;
        this.focusNext = '[data-action="inactive-yes"]';
        this.asking = true;
        this.status = '';
    }

    cancelInactive() {
        this.focusNext = '[data-action="inactive"]';
        this.asking = false;
    }

    /** Escape on the Make inactive question cancels it, as Cancel does. */
    inactiveKey(event) {
        if (event.key === 'Escape') this.cancelInactive();
    }

    /** An inactive teacher is kept with their past days; nobody is deleted (ACCESS-3). */
    makeInactive() {
        const record = { id: this.input.teacherId, active: false };
        const token = `teacher-week-${++tokens}`;
        this.pendingInactive = { token, teacherId: this.input.teacherId };
        this.dispatchEvent(new CustomEvent('save', { detail: { change: { type: 'saveRecord', kind: 'teacher', record, token } } }));
        this.focusNext = '[data-action="schedule"]';
        this.asking = false;
        this.status = `Making ${this.view.name} inactive.`;
    }

    /** Back to the Teachers screen, with this teacher chosen when they are on the list. */
    backToTeachers() {
        const detail = this.view.unknown ? { screen: 'teachers' } : { screen: 'teachers', teacherId: this.input.teacherId };
        this.dispatchEvent(new CustomEvent('navigate', { detail }));
    }

    openDay(event) {
        this.dispatchEvent(new CustomEvent('openday', { detail: { date: event.currentTarget.dataset.date } }));
    }
}

function nameOf(record) {
    return record?.name?.trim() || NO_NAME;
}

function format(date, options) {
    return new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', ...options }).format(new Date(`${date}T00:00:00Z`));
}

/** Where the teacher is in one stretch, shown and said in the center's words. */
function placeOf(seg, words, roomsById) {
    const room = (id) => nameOf(roomsById.get(id));
    // TEACH-54: time in a special program is named for it, and said to be one.
    const program = (id) => (roomsById.get(id)?.kind === 'program' ? `, ${aWord('program', words)}` : '');
    switch (seg.place) {
        case 'room':
            return seg.coverId
                ? { kind: 'cover', label: `${Word('covering', words)} ${room(seg.roomId)}`, said: `${word('covering', words)} ${room(seg.roomId)}${program(seg.roomId)}`, mark: 'kv-mark-cover' }
                : { kind: 'room', label: room(seg.roomId), said: `in ${room(seg.roomId)}`, mark: 'kv-mark-ok' };
        case 'break':
            // The shared marks for where a teacher is, as Coverage's Teachers view draws them (U13, SHOW-42):
            // a break is white with a line and muted words; grey means closed time on every week and the grid.
            return { kind: 'break', label: Word('break', words), said: `on ${word('break', words)}`, mark: 'kv-mark-break' };
        case 'planning':
            return { kind: 'planning', label: Word('planning', words), said: word('planning', words), mark: 'kv-mark-break' };
        case 'onShift':
            return { kind: 'onShift', label: 'On shift', said: `on shift, in no ${word('room', words)}`, mark: 'kv-mark-shift' };
        case 'absent':
            return { kind: 'absent', label: Word('absent', words), said: word('absent', words), mark: 'kv-mark-absent' };
        default: {
            const names = seg.roomIds.map(room).join(' and ');
            // Counted in no room: the shared double-booked problem mark (deep blue outline all round and
            // the drawn warning icon, D59, D62), never the striped "under" mark kept for a room under ratio.
            return { kind: 'conflict', label: `Double-booked: ${names}`, said: `double-booked in ${names}, counted in neither`, mark: 'kv-mark-double' };
        }
    }
}

/**
 * The usual block a stretch of the teacher's day comes from: theirs, on that weekday, in force on
 * that date, of the stretch's kind (and room), holding the stretch's start; null for a cover, an
 * absence, a double-booking or time in no block.
 */
function usualBlockOf(seg, data, teacherId, date) {
    if (seg.coverId || !USUAL_PLACES.includes(seg.place)) return null;
    const weekday = weekdayOf(date);
    const at = toMinutes(seg.start);
    return (data.usualBlocks ?? []).find((b) => b.teacherId === teacherId && Number(b.weekday) === weekday && b.kind === seg.place
        && (seg.place !== 'room' || b.roomId === seg.roomId) && (!b.effectiveFrom || b.effectiveFrom <= date) && (!b.effectiveUntil || b.effectiveUntil >= date)
        && !checkTimes(b.start, b.end) && toMinutes(b.start) <= at && at < toMinutes(b.end)) ?? null;
}

/** A problem the coverage rules found for this teacher, in the center's words; null for any other kind. */
function problemText(p, data, words, roomsById) {
    const schedule = word('usualSchedule', words);
    if (p.kind === 'inactiveTeacher') return p.coverId ? `Inactive, so their ${word('cover', words)} doesn't count.` : `Inactive, so their ${schedule} doesn't count.`;
    // SHOW-130: a cover naming a special program on a day it doesn't run, or naming a room too, staffs nothing.
    if (p.kind === 'programNotRunning' || p.kind === 'twoPlaces') {
        const cover = (data.covers ?? []).find((c) => c.id === (p.coverId ?? p.recordId));
        const program = nameOf(roomsById.get(cover?.programId));
        return p.kind === 'twoPlaces'
            ? `Their ${word('cover', words)} names both ${nameOf(roomsById.get(cover?.roomId))} and ${program}, so it doesn't count.`
            : `Their ${word('cover', words)} in ${program} doesn't count: the ${word('program', words)} doesn't run that day.`;
    }
    if (p.kind !== 'inactiveRoom') return null;
    const record = (p.recordKind === 'cover' ? data.covers : data.usualBlocks).find((r) => r.id === p.recordId);
    const room = roomsById.get(record.roomId);
    const what = p.recordKind === 'cover' ? word('cover', words) : schedule;
    if (!room) return `The ${word('room', words)} their ${what} names isn't on the list, so it doesn't count.`;
    return `${nameOf(room)} is inactive, so their ${what} there doesn't count.`;
}

/** Everything the template draws, from the inputs. */
export function buildWeek({ data, today, teacherId, offset }) {
    if (!data || !today) return { ready: false };
    const words = data.words;
    const teacher = (data.teachers ?? []).find((t) => t.id === teacherId);
    if (!teacher) {
        return {
            ready: true,
            unknown: true,
            weekAria: `One ${word('teacher', words)}'s week`,
            unknownText: `This ${word('teacher', words)} isn't on the list. They may have been removed from the records, or the link is out of date.`,
            backLabel: `All ${word('teachers', words)}`
        };
    }
    const roomsById = placesById(data); // rooms, and special programs (R27)
    const weekStart = addDays(today, 1 - weekdayOf(today) + 7 * offset);
    // The center's open days, as one room's week shows them (every day, each closed, when it opens on none).
    const open = weekDays(data.center);
    const held = (date) => !data.range || (date >= data.range.from && date <= data.range.to);
    // TEACH-55: a day the center doesn't open is shown too when this teacher covers a special program
    // running on it (R30), so a Saturday program is on their week.
    const inProgram = (weekday) => {
        const date = addDays(weekStart, weekday - 1);
        if (!held(date)) return false;
        try {
            const plan = planDay(data, date);
            return dayStatus(plan) === 'programsOnly' && (plan.teachers.find((t) => t.teacherId === teacherId)?.segments.length ?? 0) > 0;
        } catch {
            return false;
        }
    };
    const weekdays = [1, 2, 3, 4, 5, 6, 7].filter((weekday) => open.includes(weekday) || inProgram(weekday));

    const days = weekdays.map((weekday) => {
        const date = addDays(weekStart, weekday - 1);
        const day = { weekday, date, state: 'open', segments: [], hours: null };
        if (!held(date)) return { ...day, state: 'notLoaded' };
        let plan;
        try {
            plan = planDay(data, date);
        } catch {
            return { ...day, state: 'unworkable' };
        }
        const mine = plan.teachers.find((t) => t.teacherId === teacherId);
        // A closed day stays closed for moving blocks (TEACH-41); with this teacher in a special program
        // that day, their time there is still drawn (TEACH-55).
        const status = dayStatus(plan);
        if (status === 'closed' || (status === 'programsOnly' && !mine?.segments.length)) return { ...day, state: 'closed' };
        if (status === 'programsOnly') return { ...day, state: 'closed', programs: true, hours: plan.hours, segments: mine.segments, problems: [] };
        const problems = plan.problems
            .filter((p) => problemSubjects(p, data).teacherIds.includes(teacherId))
            .map((p) => problemText(p, data, words, roomsById))
            .filter(Boolean);
        return { ...day, hours: plan.hours, segments: mine.segments, problems: [...new Set(problems)] };
    });

    // The span to draw: the center's hours on any open day, stretched to show the teacher working
    // outside them; absences don't stretch it (a whole-day absence runs midnight to midnight).
    let start = Infinity;
    let end = -Infinity;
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
    const at = (from, to) => `top:${(from - range.start) * PX_PER_MINUTE}px;height:${(to - from) * PX_PER_MINUTE}px`;

    const columns = days.map((day) => {
        const fullDate = format(day.date, { weekday: 'long', month: 'long', day: 'numeric' });
        const isToday = day.date === today;
        const column = {
            key: day.date,
            date: day.date,
            // "Mon, Dec 7", as one room's week heads its days (one week frame for both, U13).
            name: format(day.date, { weekday: 'short', month: 'short', day: 'numeric' }),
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
        else if (day.state === 'unworkable') whole('unworkable', "Can't be worked out: check the center's opening hours in Setup.");
        else {
            // Before opening and after closing: the grey of closed time, as on the grid and a room's week (U13).
            const open = Math.max(toMinutes(day.hours.open), range.start);
            const close = Math.min(toMinutes(day.hours.close), range.end);
            // Grey alone, no word printed in it, as on the grid (D103).
            const band = (key, from, to) => ({ key: `${day.date}-${key}`, className: 'seg kv-mark-closed', style: at(from, to), hidden: true, label: '' });
            if (open > range.start) column.segments.push(band('before', range.start, open));
            if (close < range.end) column.segments.push(band('after', close, range.end));
            for (const s of day.segments) {
                const from = Math.max(toMinutes(s.start), range.start);
                const to = Math.min(toMinutes(s.end), range.end);
                const place = placeOf(s, words, roomsById);
                // A stretch from a usual block still on the schedule can be dragged or chosen to move (TEACH-40, TEACH-43).
                const usual = usualBlockOf(s, data, teacherId, day.date);
                const movable = usual && canMove(usual, today) ? usual : null;
                // A stretch from midnight to midnight (a whole-day absence) is read as all day (SHOW-10).
                const when = s.start === '00:00' && s.end === '24:00' ? 'all day' : spoken(s.start, s.end);
                const said = `${fullDate}, ${when}: ${place.said}.`;
                const cover = place.kind === 'cover';
                column.segments.push({
                    key: `${day.date}-${s.start}`,
                    className: `seg seg_${place.kind} ${place.mark}${cover || movable ? ' kv-target kv-focus' : ''}${movable ? ' seg_movable' : ''}`,
                    style: at(from, to),
                    label: (to - from) * PX_PER_MINUTE >= LABEL_MIN_PX ? place.label : '',
                    said,
                    title: said,
                    // A cover block is a button: choosing it asks to remove it (ACT-18).
                    coverId: cover ? s.coverId : undefined,
                    removeHint: cover ? ` Remove this ${word('cover', words)}.` : undefined,
                    blockId: movable?.id,
                    moveHint: movable ? ` Move or copy this block of the ${word('usualSchedule', words)}.` : undefined
                });
            }
            if (!column.segments.some((s) => !s.hidden) && !column.problems.length) column.note = 'Not scheduled';
        }
        return column;
    });

    const marks = hourMarks(range);
    const columnsTemplate = `grid-template-columns:64px repeat(${columns.length}, minmax(120px, 1fr))`;
    const role = ROLES.includes(teacher.role) ? Word(teacher.role, words) : teacher.role ? String(teacher.role) : 'No role';
    const facts = [role];
    // "qualified as lead" only when the role isn't lead, as the Teachers list says it (TEACH-1, U17).
    if (teacher.qualifiedLead && teacher.role !== 'lead') facts.push(`qualified as ${word('lead', words)}`);
    const active = teacher.active !== false;
    const named = teacher.name?.trim();
    return {
        ready: true,
        unknown: false,
        name: nameOf(teacher),
        backLabel: `All ${word('teachers', words)}`,
        firstUnloaded: days.find((day) => day.state === 'notLoaded')?.date,
        weekAria: named ? `${named}'s week` : `One ${word('teacher', words)}'s week`,
        actionsLabel: `Actions for ${nameOf(teacher)}`,
        scheduleLabel: `Change ${word('usualSchedule', words)}`,
        canDeactivate: active,
        inactiveQuestion: `Make ${nameOf(teacher)} inactive? Their ${word('usualSchedule', words)} stops counting; their past days are kept and nobody is deleted.`,
        hasProblems: columns.some((c) => c.problems.length),
        // No plural is made by adding "s" to the center's word (TEACH-24): "notes" carries it.
        problemsWord: `${Word('problem', words)} notes`,
        facts: facts.join(' · '),
        inactiveNote: !active ? `Inactive: their ${word('usualSchedule', words)} doesn't count.` : '',
        // Named by the days it shows, first to last ("December 7 to 11, 2026"), as one room's week (U17).
        weekLabel: weekLabel(days[0].date, days[days.length - 1].date),
        // While the week containing today shows, "This week" is shown chosen (pressed, shaded with a full outline), never faded.
        thisWeekShown: String(offset === 0),
        thisWeekClass: `kv-button kv-button_secondary kv-button_small kv-focus${offset === 0 ? ' kv-selected' : ''}`,
        // Leave refuses an inactive teacher, so the button isn't offered for one (TEACH-17).
        canRecordAbsence: active,
        absenceLabel: `Record ${word('absence', words)}`,
        columns,
        rangeStart: range.start,
        rangeEnd: range.end,
        hourLabels: marks.labels,
        hourLines: marks.lines,
        gridStyle: columnsTemplate,
        bodyStyle: `${columnsTemplate};height:${height}px`
    };
}
