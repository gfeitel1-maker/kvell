import { LightningElement, api } from 'lwc';
import { planDay, addDays, weekdayOf, toMinutes, problemSubjects } from 'c/coverageRules';
import { PX_PER_MINUTE, NO_NAME, hourMarks, spoken, coverRemovedText, openWeekdays } from 'c/kvellGrid';
import { word, Word } from 'c/kvellWords';
import { weekLabel } from 'c/kvellDates';

const ROLES = ['lead', 'assistant', 'float'];
let tokens = 0; // each Make inactive's or cover removal's own token, so only the answer to it settles it
const LABEL_MIN_PX = 18; // a stretch shorter than this leaves its words to hover and screen readers
const CLOSED_LABEL_PX = 24; // closed time at least this tall says Closed, as on the grid
const DEFAULT_HOURS = ['07:00', '18:00'];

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
 * Events: `navigate` { screen: 'leave' | 'teachers', teacherId? }; `openday` { date } when a day's
 * heading is chosen; `needdata` { date }, once per date, with the first day of the week shown that
 * the records don't cover (the frame passes it on); `save` { change: { type: 'saveRecord', kind:
 * 'teacher', record: { id, active: false }, token } } or { change: { type: 'removeRecord', kind:
 * 'cover', id, token } }, each settled when `saved` answers its token.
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
    _saved;

    renderedCallback() {
        const date = this.view.firstUnloaded;
        if (date && date !== this.asked) {
            this.asked = date;
            this.dispatchEvent(new CustomEvent('needdata', { detail: { date } }));
        }
        if (this.focusNext) {
            const target = this.template.querySelector(this.focusNext);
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
        this.change({ teacherId: value, offset: 0 });
    }

    change(changes) {
        this.input = { ...this.input, ...changes };
        this.view = buildWeek(this.input);
    }

    previousWeek() {
        this.removing = null;
        this.change({ offset: this.input.offset - 1 });
    }

    nextWeek() {
        this.removing = null;
        this.change({ offset: this.input.offset + 1 });
    }

    /** Back to the week containing today. The button stays (marked unavailable there), so focus stays on it. */
    thisWeek() {
        this.removing = null;
        this.change({ offset: 0 });
    }

    /** The days drawn, with the cover being asked about marked as the one chosen. */
    get columns() {
        const chosen = this.removing?.segKey;
        if (!chosen) return this.view.columns;
        return this.view.columns.map((c) => ({ ...c, segments: c.segments.map((s) => (s.key === chosen ? { ...s, className: `${s.className} kv-selected` } : s)) }));
    }

    /** A cover block chosen: Remove asks first, above the week (ACT-18). */
    askRemoveCover(event) {
        const { coverId, segKey } = event.currentTarget.dataset;
        const data = this.input.data;
        const cover = (data.covers ?? []).find((c) => c.id === coverId);
        if (!cover) return;
        const words = data.words;
        const room = nameOf((data.rooms ?? []).find((r) => r.id === cover.roomId));
        const day = format(cover.date, { weekday: 'long', month: 'long', day: 'numeric' });
        const what = word('cover', words);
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
    switch (seg.place) {
        case 'room':
            return seg.coverId
                ? { kind: 'cover', label: `${Word('covering', words)} ${room(seg.roomId)}`, said: `${word('covering', words)} ${room(seg.roomId)}`, mark: 'kv-mark-cover' }
                : { kind: 'room', label: room(seg.roomId), said: `in ${room(seg.roomId)}`, mark: 'kv-mark-ok' };
        case 'break':
            // White with a line and its label (U13): grey means closed time on every week and the grid.
            return { kind: 'break', label: Word('break', words), said: `on ${word('break', words)}`, mark: 'kv-mark-empty seg_away' };
        case 'planning':
            return { kind: 'planning', label: Word('planning', words), said: word('planning', words), mark: 'kv-mark-empty seg_away' };
        case 'onShift':
            return { kind: 'onShift', label: 'On shift', said: `on shift, in no ${word('room', words)}`, mark: 'kv-mark-empty' };
        case 'absent':
            return { kind: 'absent', label: Word('absent', words), said: word('absent', words), mark: 'kv-mark-closed' };
        default: {
            const names = seg.roomIds.map(room).join(' and ');
            // Counted in no room, so the plain mark of being in no room, with its own outline: never
            // the striped "under" mark, which means a room under ratio everywhere else.
            return { kind: 'conflict', label: `Double-booked: ${names}`, said: `double-booked in ${names}, counted in neither`, mark: 'kv-mark-empty' };
        }
    }
}

/** A problem the coverage rules found for this teacher, in the center's words; null for any other kind. */
function problemText(p, data, words, roomsById) {
    const schedule = word('usualSchedule', words);
    if (p.kind === 'inactiveTeacher') return p.coverId ? `Inactive, so their ${word('cover', words)} doesn't count.` : `Inactive, so their ${schedule} doesn't count.`;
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
    const roomsById = new Map((data.rooms ?? []).map((r) => [r.id, r]));
    const weekStart = addDays(today, 1 - weekdayOf(today) + 7 * offset);
    // The center's open days, as one room's week shows them.
    const weekdays = openWeekdays(data.center);
    const held = (date) => !data.range || (date >= data.range.from && date <= data.range.to);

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
        if (plan.closed) return { ...day, state: 'closed' };
        const mine = plan.teachers.find((t) => t.teacherId === teacherId);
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
            headHint: `, ${fullDate}: open this day on the grid`,
            listLabel: fullDate,
            problemsLabel: `${fullDate}: ${word('problem', words)} notes`,
            problems: (day.problems ?? []).map((text, i) => ({ key: `${day.date}-p${i}`, text })),
            segments: [],
            note: ''
        };
        const whole = (kind, text) => {
            column.segments.push({ key: `${day.date}-${kind}`, className: `seg seg_whole kv-mark-${kind === 'notLoaded' ? 'unknown' : 'closed'}`, style: at(range.start, range.end), label: text, said: `${fullDate}: ${text}` });
        };
        if (day.state === 'closed') whole('closed', `${Word('closedDay', words)}`);
        else if (day.state === 'notLoaded') whole('notLoaded', 'Not loaded yet');
        else if (day.state === 'unworkable') whole('unworkable', "Can't be worked out: check the center's opening hours in Setup.");
        else {
            // Before opening and after closing: the grey of closed time, as on the grid and a room's week (U13).
            const open = Math.max(toMinutes(day.hours.open), range.start);
            const close = Math.min(toMinutes(day.hours.close), range.end);
            // Labelled "Closed" where there is room for the word, as the grid labels it (U3).
            const band = (key, from, to) => ({ key: `${day.date}-${key}`, className: 'seg kv-mark-closed', style: at(from, to), hidden: true, label: (to - from) * PX_PER_MINUTE >= CLOSED_LABEL_PX ? 'Closed' : '' });
            if (open > range.start) column.segments.push(band('before', range.start, open));
            if (close < range.end) column.segments.push(band('after', close, range.end));
            for (const s of day.segments) {
                const from = Math.max(toMinutes(s.start), range.start);
                const to = Math.min(toMinutes(s.end), range.end);
                const place = placeOf(s, words, roomsById);
                // A stretch from midnight to midnight (a whole-day absence) is read as all day (SHOW-10).
                const when = s.start === '00:00' && s.end === '24:00' ? 'all day' : spoken(s.start, s.end);
                const said = `${fullDate}, ${when}: ${place.said}.`;
                const cover = place.kind === 'cover';
                column.segments.push({
                    key: `${day.date}-${s.start}`,
                    className: `seg seg_${place.kind} ${place.mark}${cover ? ' kv-target kv-focus' : ''}`,
                    style: at(from, to),
                    label: (to - from) * PX_PER_MINUTE >= LABEL_MIN_PX ? place.label : '',
                    said,
                    title: said,
                    // A cover block is a button: choosing it asks to remove it (ACT-18).
                    coverId: cover ? s.coverId : undefined,
                    removeHint: cover ? ` Remove this ${word('cover', words)}.` : undefined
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
    if (teacher.qualifiedLead) facts.push(`qualified as ${word('lead', words)}`);
    const lastDate = addDays(weekStart, 6);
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
        weekLabel: weekLabel(weekStart, lastDate),
        // While the week containing today shows, "This week" is shown chosen (pressed, shaded with a full outline), never faded.
        thisWeekShown: String(offset === 0),
        thisWeekClass: `kv-button kv-button_secondary kv-button_small kv-focus${offset === 0 ? ' kv-selected' : ''}`,
        // Leave refuses an inactive teacher, so the button isn't offered for one (TEACH-17).
        canRecordAbsence: active,
        absenceLabel: `Record ${word('absence', words)}`,
        columns,
        hourLabels: marks.labels,
        hourLines: marks.lines,
        gridStyle: columnsTemplate,
        bodyStyle: `${columnsTemplate};height:${height}px`
    };
}
