import { LightningElement, api } from 'lwc';
import { toMinutes } from 'c/coverageRules';
import { word, Word } from 'c/kvellWords';
import { PX_PER_MINUTE, NO_NAME, GUTTER_PX, timeRange, hourMarks, fillColumns, spoken, clock } from 'c/kvellGrid';

const byName = new Intl.Collator('en', { numeric: true }).compare;
const LABEL_MIN_PX = 18; // a stretch shorter than this leaves its words to hover and screen readers
const CLOSED_LABEL_PX = 24; // closed time at least this tall says Closed, as on the rooms grid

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
 * Inputs: `plan` (planDay's), `teachers` and `rooms` (the records, for names and order), `words`,
 * `now` ("10:20", the center's clock, only when the day shown is today).
 * Event: `openteacher` { teacherId } when a teacher's name is chosen.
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

    /** A closed day, or nobody working, is said in words, never an empty grid (SHOW-6). */
    get message() {
        const { plan, words } = this.input;
        if (plan.closed) return `${Word('closedDay', words)}.`;
        return this.layout.columns.length ? '' : `No ${word('teachers', words)} are scheduled today.`;
    }

    /** A teacher's name chosen: their week. */
    openTeacher(event) {
        this.dispatchEvent(new CustomEvent('openteacher', { detail: { teacherId: event.currentTarget.dataset.teacherId } }));
    }
}

const px = (n) => `${n}px`;

/** Where a teacher is for one stretch, shown and said in the center's words. */
function placeOf(seg, words, roomName) {
    switch (seg.place) {
        case 'room':
            return seg.coverId
                ? { kind: 'cover', label: `${Word('covering', words)} ${roomName(seg.roomId)}`, said: `${word('covering', words)} ${roomName(seg.roomId)}`, mark: 'kv-mark-cover' }
                : { kind: 'room', label: roomName(seg.roomId), said: `in ${roomName(seg.roomId)}`, mark: 'kv-mark-ok' };
        case 'break':
            return { kind: 'away', label: Word('break', words), said: `on ${word('break', words)}`, mark: 'kv-mark-empty' };
        case 'planning':
            return { kind: 'away', label: Word('planning', words), said: word('planning', words), mark: 'kv-mark-empty' };
        case 'onShift':
            return { kind: 'onShift', label: 'On shift', said: `on shift, in no ${word('room', words)}`, mark: 'kv-mark-empty' };
        case 'absent':
            return { kind: 'absent', label: Word('absent', words), said: word('absent', words), mark: 'kv-mark-closed' };
        default: {
            const names = (seg.roomIds ?? []).map(roomName).join(' and ');
            return { kind: 'conflict', label: `Double-booked: ${names}`, said: `double-booked in ${names}, counted in neither`, mark: 'kv-mark-empty' };
        }
    }
}

/** Everything the template draws, from the inputs. */
function layOut({ plan, teachers, rooms, words, now, width }) {
    const empty = { columns: [], groups: [], hourLabels: [], hourLines: [], gridStyle: '', bodyStyle: '', nowLine: null };
    if (!plan || plan.closed) return empty;
    const roomsById = new Map((rooms ?? []).map((r) => [r.id, r]));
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
        if (first) groups.push({ key: `g-${t.home ?? 'none'}`, name: t.home ? roomName(t.home) : `No usual ${word('room', words)}`, from: i + 2, to: i + 2 });
        groups.at(-1).to = i + 3;
        const segments = [];
        // Before opening and after closing: the grey of closed time, as on the rooms grid (left out for a screen reader).
        const band = (key, from, to) => ({ key: `${t.teacherId}-${key}`, className: 'seg kv-mark-closed', style: at(from, to), hidden: true, label: (to - from) * PX_PER_MINUTE >= CLOSED_LABEL_PX ? 'Closed' : '' });
        if (open > range.start) segments.push(band('before', range.start, open));
        if (close < range.end) segments.push(band('after', close, range.end));
        for (const s of t.segments) {
            // An absence is drawn within opening hours only, so the closed time around it stays grey and says so.
            const absent = s.place === 'absent';
            const from = Math.max(toMinutes(s.start), absent ? open : range.start);
            const to = Math.min(toMinutes(s.end), absent ? close : range.end);
            if (to <= from) continue;
            const place = placeOf(s, words, roomName);
            // A stretch from midnight to midnight (a whole-day absence) is read as all day (SHOW-10).
            const when = s.start === '00:00' && s.end === '24:00' ? 'all day' : spoken(s.start, s.end);
            const said = `${t.name}, ${when}: ${place.said}.`;
            segments.push({
                key: `${t.teacherId}-${s.start}`,
                className: `seg seg_${place.kind} ${place.mark}`,
                style: at(from, to),
                label: (to - from) * PX_PER_MINUTE >= LABEL_MIN_PX ? place.label : '',
                labelClass: place.kind === 'conflict' ? 'seg-label kv-on-mark seg-problem' : 'seg-label kv-on-mark',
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
