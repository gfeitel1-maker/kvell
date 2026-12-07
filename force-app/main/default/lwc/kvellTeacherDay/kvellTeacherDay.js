import { LightningElement, api } from 'lwc';
import { toMinutes } from 'c/coverageRules';
import { word, Word, aWord, closedDaySentence } from 'c/kvellWords';
import { PX_PER_MINUTE, NO_NAME, GUTTER_PX, timeRange, hourMarks, fillColumns, spoken, clock } from 'c/kvellGrid';

const byName = new Intl.Collator('en', { numeric: true }).compare;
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
 */
export default class KvellTeacherDay extends LightningElement {
    input = { plan: undefined, teachers: [], rooms: [], words: undefined, now: null, width: 0 };
    layout = layOut(this.input);
    moreRight = false; // more teachers lie to the right, out of view
    onResize = () => this.measure();

    @api
    get plan() {
        return this.input.plan;
    }
    set plan(value) {
        this.change('plan', value);
    }

    @api
    get teachers() {
        return this.input.teachers;
    }
    set teachers(value) {
        this.change('teachers', value);
    }

    @api
    get rooms() {
        return this.input.rooms;
    }
    set rooms(value) {
        this.change('rooms', value);
    }

    @api
    get words() {
        return this.input.words;
    }
    set words(value) {
        this.change('words', value);
    }

    @api
    get now() {
        return this.input.now;
    }
    set now(value) {
        this.change('now', value ?? null);
    }

    /** D104: the closed day in one sentence, from the frame. */
    @api closedText;

    /** The next day the center opens (a date), offered as a link on a closed day (D104). */
    @api nextOpenDay;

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
        const scroller = this.template.querySelector('.scroller');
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
        return Boolean(this.input.plan.closed);
    }

    /** TEACH-54: the teachers' columns, on an open day and on a closed day with a special program running (R30). */
    get gridShown() {
        return !this.input.plan.closed || Boolean(this.input.plan.programsOnly);
    }

    /** D104: "Today is a closed day. …" from the frame; on its own, the date in the same sentence. */
    get closedSentence() {
        const { plan, words } = this.input;
        const when = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric' }).format(new Date(`${plan.date}T00:00:00Z`));
        return this.closedText || closedDaySentence(when, words);
    }

    /** Nobody working is said in words, never an empty grid (SHOW-6). */
    get message() {
        return this.layout.columns.length ? '' : `No ${word('teachers', this.input.words)} are scheduled today.`;
    }

    /** D104: "Next open day" chosen on a closed day: the frame moves to it. */
    goToNextOpenDay() {
        this.dispatchEvent(new CustomEvent('opennextday', { detail: { date: this.nextOpenDay } }));
    }

    /** A teacher's name chosen: their week. */
    openTeacher(event) {
        this.dispatchEvent(new CustomEvent('openteacher', { detail: { teacherId: event.currentTarget.dataset.teacherId } }));
    }
}

const px = (n) => `${n}px`;

/** Where a teacher is for one stretch, shown and said in the center's words. */
function placeOf(seg, words, roomName, isProgram) {
    switch (seg.place) {
        case 'room':
            return seg.coverId
                ? {
                    kind: 'cover',
                    label: `${Word('covering', words)} ${roomName(seg.roomId)}`,
                    // TEACH-54: time in a special program is named for it, and said to be one.
                    said: `${word('covering', words)} ${roomName(seg.roomId)}${isProgram(seg.roomId) ? `, ${aWord('program', words)}` : ''}`,
                    mark: 'kv-mark-cover'
                }
                : { kind: 'room', label: roomName(seg.roomId), said: `in ${roomName(seg.roomId)}`, mark: 'kv-mark-ok' };
        case 'break':
            return { kind: 'away', label: Word('break', words), said: `on ${word('break', words)}`, mark: 'kv-mark-break' };
        case 'planning':
            return { kind: 'away', label: Word('planning', words), said: word('planning', words), mark: 'kv-mark-break' };
        case 'onShift':
            return { kind: 'onShift', label: 'On shift', said: `on shift, in no ${word('room', words)}`, mark: 'kv-mark-shift' };
        case 'absent':
            return { kind: 'absent', label: Word('absent', words), said: word('absent', words), mark: 'kv-mark-absent' };
        default: {
            const names = (seg.roomIds ?? []).map(roomName).join(' and ');
            return { kind: 'conflict', label: `Double-booked: ${names}`, said: `double-booked in ${names}, counted in neither`, mark: 'kv-mark-double' };
        }
    }
}

/** Everything the template draws, from the inputs. */
function layOut({ plan, teachers, rooms, words, now, width }) {
    const empty = { columns: [], groups: [], hourLabels: [], hourLines: [], gridStyle: '', bodyStyle: '', nowLine: null };
    if (!plan || (plan.closed && !plan.programsOnly)) return empty;
    const roomsById = new Map((rooms ?? []).map((r) => [r.id, r]));
    const isProgram = (id) => roomsById.get(id)?.kind === 'program';
    const roomName = (id) => roomsById.get(id)?.name?.trim() || NO_NAME;
    const recordsById = new Map((teachers ?? []).map((t) => [t.id, t]));
    // The rooms in the center's order (display order, then name), as the Rooms view shows them.
    const roomOrder = [...roomsById.values()]
        .sort((a, b) => (a.displayOrder ?? 0) - (b.displayOrder ?? 0) || byName(roomName(a.id), roomName(b.id)))
        .map((r) => r.id);
    const rank = (roomId) => (roomId && roomOrder.includes(roomId) ? roomOrder.indexOf(roomId) : roomOrder.length);
    const working = plan.teachers
        .filter((t) => recordsById.get(t.teacherId)?.active !== false && t.segments.length > 0)
        .map((t) => ({ ...t, name: recordsById.get(t.teacherId)?.name?.trim() || NO_NAME, home: roomOrder.includes(t.homeRoomId) ? t.homeRoomId : null }))
        .sort((a, b) => rank(a.home) - rank(b.home) || byName(a.name, b.name));
    if (!working.length) return empty;

    const range = timeRange(plan);
    const height = (range.end - range.start) * PX_PER_MINUTE;
    const at = (from, to) => `top:${px((from - range.start) * PX_PER_MINUTE)};height:${px((to - from) * PX_PER_MINUTE)}`;
    const columnPx = fillColumns(width, working.length);
    const open = Math.max(toMinutes(plan.hours.open), range.start);
    const close = Math.min(toMinutes(plan.hours.close), range.end);

    const groups = [];
    const columns = working.map((t, i) => {
        const first = i === 0 || working[i - 1].home !== t.home;
        // On a closed day only special programs run, so nobody has a usual room: they are grouped under the programs (TEACH-54).
        const none = plan.programsOnly ? Word('programs', words) : `No usual ${word('room', words)}`;
        if (first) groups.push({ key: `g-${t.home ?? 'none'}`, name: t.home ? roomName(t.home) : none, from: i + 2, to: i + 2 });
        groups.at(-1).to = i + 3;
        const segments = [];
        // Before opening and after closing: the grey of closed time alone, no word in it, as on the
        // rooms grid (D103), left out for a screen reader.
        const band = (key, from, to) => ({ key: `${t.teacherId}-${key}`, className: 'seg kv-mark-closed', style: at(from, to), hidden: true, label: '' });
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
        hourLabels: marks.labels.map((h) => ({ ...h, className: nowLine && Math.abs(parseFloat(h.style.slice(4)) + 9 - nowAt) < 14 ? 'hour kv-label hour_hidden' : 'hour kv-label' })),
        hourLines: marks.lines,
        gridStyle,
        bodyStyle: `${gridStyle};height:${px(height)}`,
        nowLine
    };
}
