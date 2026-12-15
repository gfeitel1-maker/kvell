// @ts-check
/** @import { DayPlan, Teacher, Segment, Hours, Id, DateText, TimeText } from 'kvell/types' */
/** @import { CenterWords } from 'c/kvellWords' */
/** @import { Place } from 'c/coveragePlaces' */
import { LightningElement, api } from 'lwc';
import { dayStatus, activeOn } from 'c/kvellRules';
import { sortPlaces, compareNames } from 'c/coveragePlaces';
import { word, Word, closedDaySentence } from 'c/kvellWords';
import { whereWords } from 'c/kvellWhere';
import { PX_PER_MINUTE, NO_NAME, GUTTER_PX, timeRange, hourMarks, fillColumns, spoken } from 'c/kvellGrid';
import { clock, longDate, toMinutes } from 'c/kvellDateTime';

const LABEL_MIN_PX = 18; // a stretch shorter than this leaves its words to hover and screen readers

/**
 * Coverage's Teachers view (D90): one day, by teacher. Time runs down the left and the day's active
 * teachers across the top (D69), in the rooms grid's white (D81) and shared frame (kv-grid). Each
 * teacher's column shows where they are through the day, as the coverage rules worked it out
 * (planDay's teacher segments): in a room (its name), covering (marked), on a break or in planning
 * time, on shift in no room, absent (shaded; never the reason, D25) or double-booked (a problem, with
 * the drawn warning icon). Columns are grouped by each teacher's usual room that day, in the rooms'
 * order, with the teachers in no room last; no counts (they are the Rooms view's). The full facts
 * are on hover and for screen readers. A teacher's name goes to their week. It never suggests anyone
 * (D23).
 *
 * A closed day says so in one sentence (D104, `closedText` from the frame), with a link to the next
 * day the center opens when the frame gives one (`nextOpenDay`), as the Rooms view does.
 *
 * Inputs: `plan` (planDay's), `teachers` and `rooms` (the records, for names and order), `words`,
 * `now` ("10:20", the center's clock, only when the day shown is today), `closedText`, `nextOpenDay`.
 * Events: `openteacher` { teacherId } when a teacher's name is chosen; `opennextday` when "Next open
 * day" is chosen on a closed day.
 *
 * Types: written as comments the TypeScript checker reads (`npm run types`), from core/types/kvell.d.ts.
 * @typedef {{ plan: DayPlan | undefined, teachers: readonly Teacher[], rooms: readonly Place[], words: CenterWords, now: TimeText | null, width: number }} Input
 * @typedef {{ key: string, className: string, style: string, hidden?: boolean, label: string, title?: string, said?: string }} Drawn a stretch drawn in a teacher's column
 */
export default class KvellTeacherDay extends LightningElement {
    /** @type {Input} */
    input = { plan: undefined, teachers: [], rooms: [], words: undefined, now: null, width: 0 };
    layout = layOut(this.input);
    moreRight = false; // more teachers lie to the right, out of view
    onResize = () => this.measure();

    @api
    get plan() {
        return this.input.plan;
    }
    /** @param {DayPlan | undefined} value */
    set plan(value) {
        this.change('plan', value);
    }

    @api
    get teachers() {
        return this.input.teachers;
    }
    /** @param {readonly Teacher[]} value */
    set teachers(value) {
        this.change('teachers', value);
    }

    @api
    get rooms() {
        return this.input.rooms;
    }
    /** @param {readonly Place[]} value the places, rooms and special programs (placesById) */
    set rooms(value) {
        this.change('rooms', value);
    }

    @api
    get words() {
        return this.input.words;
    }
    /** @param {CenterWords} value */
    set words(value) {
        this.change('words', value);
    }

    @api
    get now() {
        return this.input.now;
    }
    /** @param {TimeText | null | undefined} value */
    set now(value) {
        this.change('now', value ?? null);
    }

    /**
     * D104: the closed day in one sentence, from the frame.
     * @type {string | undefined}
     */
    @api closedText;

    /**
     * The next day the center opens (a date), offered as a link on a closed day (D104).
     * @type {DateText | undefined}
     */
    @api nextOpenDay;

    /**
     * @template {keyof Input} K
     * @param {K} key
     * @param {Input[K]} value
     */
    change(key, value) {
        this.input = { ...this.input, [key]: value };
        this.layout = layOut(this.input);
    }

    connectedCallback() {
        window.addEventListener('resize', this.onResize);
    }

    disconnectedCallback() {
        window.removeEventListener('resize', this.onResize);
    }

    renderedCallback() {
        this.measure();
    }

    /** The grid's width (columns share it as whole columns), and whether more teachers lie to the right. */
    measure() {
        // The view uses shadow DOM, so its template is there; the scroller may not be drawn.
        const scroller = /** @type {ShadowRoot} */ (this.template).querySelector('.scroller');
        if (!scroller) return;
        if (scroller.clientWidth !== this.input.width) {
            this.change('width', scroller.clientWidth);
            return;
        }
        const more = scroller.scrollLeft + scroller.clientWidth < scroller.scrollWidth - 1;
        if (more !== this.moreRight) this.moreRight = more;
    }

    get frameClass() {
        return `frame kv-scroll-cue${this.moreRight ? ' kv-scroll-cue_right' : ''}`;
    }

    get hasPlan() {
        return Boolean(this.input.plan);
    }

    get isClosed() {
        // Drawn only with a plan (hasPlan).
        return dayStatus(/** @type {DayPlan} */ (this.input.plan)) !== 'open';
    }

    /** TEACH-54: the teachers' columns, on an open day and on a closed day with a special program running (R30, R34). */
    get gridShown() {
        // Drawn only with a plan (hasPlan).
        return dayStatus(/** @type {DayPlan} */ (this.input.plan)) !== 'closed';
    }

    /** D104, D152: "Not open today. …" from the frame; on its own, the date in the same sentence. */
    get closedSentence() {
        const { plan, words } = this.input;
        // Drawn only on a closed day, so with a plan (hasPlan).
        const when = longDate(/** @type {DayPlan} */ (plan).date);
        return this.closedText || closedDaySentence(when, words);
    }

    /** Nobody working is said in words, never an empty grid (SHOW-6). */
    get message() {
        return this.layout.columns.length ? '' : `No ${word('teachers', this.input.words)} scheduled.`;
    }

    /** D104: "Next open day" chosen on a closed day: the frame moves to it. */
    goToNextOpenDay() {
        this.dispatchEvent(new CustomEvent('opennextday', { detail: { date: this.nextOpenDay } }));
    }

    /**
     * A teacher's name chosen: their week.
     * @param {{ currentTarget: { dataset: { teacherId: Id } } }} event a teacher's name (data-teacher-id)
     */
    openTeacher(event) {
        this.dispatchEvent(new CustomEvent('openteacher', { detail: { teacherId: event.currentTarget.dataset.teacherId } }));
    }
}

const px = (/** @type {number} */ n) => `${n}px`;

/**
 * Where a teacher is for one stretch, shown and said in the center's words, as every screen says it (kvellWhere).
 * @param {Segment} seg
 * @param {CenterWords} words
 * @param {(id: Id | null | undefined) => string} roomName
 * @param {(id: Id | null | undefined) => boolean} isProgram
 */
function placeOf(seg, words, roomName, isProgram) {
    return whereWords(seg, words, { name: roomName, isProgram });
}

/**
 * Everything the template draws, from the inputs.
 * @param {Input} input
 */
function layOut({ plan, teachers, rooms, words, now, width }) {
    const empty = { columns: [], groups: [], hourLabels: [], hourLines: [], gridStyle: '', bodyStyle: '', nowLine: null };
    if (!plan || dayStatus(plan) === 'closed') return empty;
    const roomsById = new Map((rooms ?? []).map((r) => [r.id, r]));
    // A missing id finds no place, as before.
    const isProgram = (/** @type {Id | null | undefined} */ id) => roomsById.get(/** @type {Id} */ (id))?.kind === 'program';
    const roomName = (/** @type {Id | null | undefined} */ id) => roomsById.get(/** @type {Id} */ (id))?.name?.trim() || NO_NAME;
    const recordsById = new Map((teachers ?? []).map((t) => [t.id, t]));
    // The rooms in the center's order (display order, then name, R35), as the Rooms view shows them.
    const roomOrder = sortPlaces([...roomsById.values()]).map((r) => r.id);
    const rank = (/** @type {Id | null} */ roomId) => (roomId && roomOrder.includes(roomId) ? roomOrder.indexOf(roomId) : roomOrder.length);
    const working = plan.teachers
        // R5: active on the day shown (one inactive from a later day still worked it, D153).
        // A teacher with no record is an empty one, which counts as active (it has no inactiveFrom).
        .filter((t) => activeOn(recordsById.get(t.teacherId) ?? /** @type {Teacher} */ ({}), plan.date) && t.segments.length > 0)
        // No usual room (null) isn't in the list, so it reads as none.
        .map((t) => ({ ...t, name: recordsById.get(t.teacherId)?.name?.trim() || NO_NAME, home: roomOrder.includes(/** @type {Id} */ (t.homeRoomId)) ? t.homeRoomId : null }))
        .sort((a, b) => rank(a.home) - rank(b.home) || compareNames(a.name, b.name));
    if (!working.length) return empty;

    const range = timeRange(plan);
    const height = (range.end - range.start) * PX_PER_MINUTE;
    const at = (/** @type {number} */ from, /** @type {number} */ to) => `top:${px((from - range.start) * PX_PER_MINUTE)};height:${px((to - from) * PX_PER_MINUTE)}`;
    const columnPx = fillColumns(width, working.length);
    // Hours are null only on a day closed all day, which returned above.
    const open = Math.max(toMinutes(/** @type {Hours} */ (plan.hours).open), range.start);
    const close = Math.min(toMinutes(/** @type {Hours} */ (plan.hours).close), range.end);

    /** @type {{ key: string, name: string, from: number, to: number }[]} */
    const groups = [];
    const columns = working.map((t, i) => {
        const first = i === 0 || working[i - 1].home !== t.home;
        // On a closed day only special programs run, so nobody has a usual room: they are grouped under the programs (TEACH-54).
        const none = dayStatus(plan) === 'programsOnly' ? Word('programs', words) : `No usual ${word('room', words)}`;
        if (first) groups.push({ key: `g-${t.home ?? 'none'}`, name: t.home ? roomName(t.home) : none, from: i + 2, to: i + 2 });
        // The first column pushed a group, so there is a last one.
        /** @type {{ to: number }} */ (groups.at(-1)).to = i + 3;
        /** @type {Drawn[]} */
        const segments = [];
        // Before opening and after closing: the grey of closed time alone, no word in it, as on the
        // rooms grid (D103), left out for a screen reader.
        const band = (/** @type {string} */ key, /** @type {number} */ from, /** @type {number} */ to) => ({ key: `${t.teacherId}-${key}`, className: 'seg kv-mark-closed', style: at(from, to), hidden: true, label: '' });
        if (open > range.start) segments.push(band('before', range.start, open));
        if (close < range.end) segments.push(band('after', close, range.end));
        for (const s of t.segments) {
            // An absence is drawn within opening hours only, so the closed time around it stays grey and says so.
            const absent = s.place === 'absent';
            const from = Math.max(toMinutes(s.start), absent ? open : range.start);
            const to = Math.min(toMinutes(s.end), absent ? close : range.end);
            if (to <= from) continue;
            const place = placeOf(s, words, roomName, isProgram);
            // A stretch from midnight to midnight (a whole-day absence) is read as all day (SHOW-10).
            const when = s.start === '00:00' && s.end === '24:00' ? 'all day' : spoken(s.start, s.end);
            const said = `${t.name}, ${when}: ${place.said}.`;
            segments.push({
                key: `${t.teacherId}-${s.start}`,
                className: `seg seg_${place.kind} ${place.mark}`,
                style: at(from, to),
                label: (to - from) * PX_PER_MINUTE >= LABEL_MIN_PX ? place.label : '',
                title: said,
                said
            });
        }
        const usual = t.home ? `usually in ${roomName(t.home)} today` : `in no usual ${word('room', words)} today`;
        return {
            id: t.teacherId,
            name: t.name,
            weekLabel: `${t.name}: open their week`,
            listLabel: `${t.name}, ${usual}`,
            headClass: first ? 'teacher-head teacher-head_first' : 'teacher-head',
            columnClass: first ? 'column column_first' : 'column',
            segments
        };
    });
    const gridStyle = `grid-template-columns:${GUTTER_PX}px repeat(${columns.length}, ${px(columnPx)})`;
    const marks = hourMarks(range);
    const nowAt = now ? (toMinutes(now) - range.start) * PX_PER_MINUTE : null;
    const nowLine = nowAt !== null && nowAt >= 0 && nowAt <= height ? { style: `top:${px(nowAt)}`, label: clock(now).replace(/ [AP]M$/, '') } : null;
    return {
        columns,
        groups: groups.map((g) => ({ key: g.key, name: g.name, style: `grid-column:${g.from} / ${g.to}` })),
        // An hour label the now pill would sit on is left out, so the two never overlap.
        // There is a now line only with nowAt.
        hourLabels: marks.labels.map((/** @type {{ style: string }} */ h) => ({ ...h, className: nowLine && Math.abs(parseFloat(h.style.slice(4)) + 9 - /** @type {number} */ (nowAt)) < 14 ? 'hour kv-label hour_hidden' : 'hour kv-label' })),
        hourLines: marks.lines,
        gridStyle,
        bodyStyle: `${gridStyle};height:${px(height)}`,
        nowLine
    };
}
