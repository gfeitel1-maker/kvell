import { LightningElement, api } from 'lwc';
import { planDay, addDays, weekdayOf, toMinutes } from 'c/coverageRules';
import { word, Word } from 'c/kvellWords';
import { NO_NAME, needsAttention, daySummary, spoken } from 'c/kvellGrid';

const byName = new Intl.Collator('en', { numeric: true }).compare;
const DAY_NAMES = ['', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/**
 * The round-up home (D64), like Shoresh's Roots: the screen Kvell opens on. A calm table of cards,
 * each a glimpse of the center's own data in the grid's own marks (D61, D62): striped blue for
 * under, light blue for no lead, grey for time away or closed. Words only name things; the counts
 * and times are on hover and for screen readers. Choosing a room or a day opens that day.
 *
 * Inputs: `data` (the rules input with its `range`, as kvellApp gets it), `today`, `words`.
 * Event: `openday` { date, roomId?, start?, end? }; with a start and end, the admin chose a problem
 * stretch, so the day opens with Assign cover for it.
 */
export default class KvellHome extends LightningElement {
    view = emptyView();
    input = { data: undefined, today: undefined };

    @api
    get data() {
        return this.input.data;
    }
    set data(value) {
        this.change('data', value);
    }

    @api
    get today() {
        return this.input.today;
    }
    set today(value) {
        this.change('today', value);
    }

    change(key, value) {
        this.input = { ...this.input, [key]: value };
        this.view = roundUp(this.input);
    }

    get hasData() {
        return Boolean(this.input.data && this.input.today);
    }

    openDay(event) {
        const { date, roomId, start, end } = event.currentTarget.dataset;
        const detail = { date };
        if (roomId) detail.roomId = roomId;
        if (start) Object.assign(detail, { start, end });
        this.dispatchEvent(new CustomEvent('openday', { detail }));
    }
}

function emptyView() {
    return { closedToday: false, closedText: '', titles: {}, look: [], scale: [], allClear: false, out: [], covers: [], week: [], month: { label: '', weekdays: [], days: [] }, rooms: [], teachers: [] };
}

/** Everything the cards draw, worked out once whenever the data or today changes. */
function roundUp({ data, today }) {
    if (!data || !today) return emptyView();
    const words = data.words;
    const w = (k) => word(k, words);
    const held = (date) => !data.range || (date >= data.range.from && date <= data.range.to);
    const plans = new Map();
    const planOf = (date) => {
        if (!held(date)) return null;
        if (!plans.has(date)) plans.set(date, planDay(data, date));
        return plans.get(date);
    };
    const plan = planOf(today);
    const roomsById = new Map((data.rooms ?? []).map((r) => [r.id, r]));
    const teachersById = new Map((data.teachers ?? []).map((t) => [t.id, t]));
    const roomName = (id) => roomsById.get(id)?.name?.trim() || NO_NAME;
    const teacherName = (id) => teachersById.get(id)?.name?.trim() || NO_NAME;
    const day = plan?.hours ? { open: toMinutes(plan.hours.open), close: toMinutes(plan.hours.close) } : { open: 420, close: 1080 };
    const bar = (start, end, className, label) => {
        const from = Math.max(toMinutes(start), day.open);
        const to = Math.min(toMinutes(end), day.close);
        const span = day.close - day.open;
        return { key: `${className}-${start}`, className, label, start, end, style: `left:${((from - day.open) * 100) / span}%;width:${((to - from) * 100) / span}%` };
    };
    const ordered = (plan?.rooms ?? [])
        .map((r) => ({ planned: r, room: roomsById.get(r.roomId) }))
        .sort((a, b) => (a.room.displayOrder ?? 0) - (b.room.displayOrder ?? 0) || byName(roomName(a.planned.roomId), roomName(b.planned.roomId)));

    // Needs a look: each room with a problem today, its day as a track with the grid's marks. Each
    // under or no-lead mark is the decision itself: choosing it opens Assign cover for that stretch.
    // Rooms under come first, then those whose need can't be worked out, then no lead only.
    const weight = (p) => (p.under.length ? 0 : p.required.some((q) => q.need === null) ? 1 : 2);
    const look = ordered.filter(({ planned }) => needsAttention(planned)).sort((a, b) => weight(a.planned) - weight(b.planned)).map(({ planned }) => {
        const name = roomName(planned.roomId);
        const unknown = planned.required.filter((q) => q.need === null).map((q) => bar(q.start, q.end, 'mark mark_unknown', `${name}: need unknown, ${spoken(q.start, q.end)}`));
        const action = (s, className, what) => ({
            ...bar(s.start, s.end, `mark ${className} kv-focus`, `${name}: ${what}, ${spoken(s.start, s.end)}. Assign ${w('cover')}.`),
            actionable: true
        });
        const bands = [
            ...unknown,
            ...planned.noLead.map((s) => action(s, 'mark_nolead', `no ${w('lead')}`)),
            ...planned.under.map((s) => action(s, 'mark_under', `${s.short} ${w('under')}`))
        ];
        return { key: planned.roomId, roomId: planned.roomId, name, bands, label: `${name}: open the day` };
    });

    // Out and covering today: names with their stretch of the day.
    const out = [];
    const covers = [];
    for (const t of plan?.teachers ?? []) {
        const absent = t.segments.filter((s) => s.place === 'absent');
        if (t.scheduled && absent.length) {
            out.push({ key: t.teacherId, name: teacherName(t.teacherId), bars: absent.map((s) => bar(s.start, s.end, 'mark mark_away', '')),
                label: `${teacherName(t.teacherId)}: ${w('absent')}, ${absent.map((s) => spoken(toClock(Math.max(toMinutes(s.start), day.open)), toClock(Math.min(toMinutes(s.end), day.close)))).join(', ')}` });
        }
        const covering = t.segments.filter((s) => s.coverId);
        if (covering.length) {
            const where = [...new Set(covering.map((s) => roomName(s.roomId)))].join(', ');
            covers.push({ key: t.teacherId, name: teacherName(t.teacherId), where, bars: covering.map((s) => bar(s.start, s.end, 'mark mark_cover', '')),
                label: `${teacherName(t.teacherId)} ${w('covering')} ${where}, ${covering.map((s) => spoken(s.start, s.end)).join(', ')}` });
        }
    }
    out.sort((a, b) => byName(a.name, b.name));
    covers.sort((a, b) => byName(a.name, b.name));

    // The week, Monday to Sunday around today: each day a strip of its rooms.
    const monday = addDays(today, 1 - weekdayOf(today));
    const week = Array.from({ length: 7 }, (_, i) => addDays(monday, i)).map((date) => dayTile(date, planOf(date), today, roomsById, words));

    // The month around today, as a calendar from the Monday on or before its first day.
    const first = `${today.slice(0, 8)}01`;
    const start = addDays(first, 1 - weekdayOf(first));
    const monthDays = [];
    for (let date = start; date.slice(0, 7) <= today.slice(0, 7) || weekdayOf(date) !== 1; date = addDays(date, 1)) {
        monthDays.push(monthCell(date, date.slice(0, 7) === today.slice(0, 7) ? planOf(date) : undefined, today, words));
    }

    const rooms = ordered.map(({ planned }) => {
        const status = statusOf(planned, words);
        const name = roomName(planned.roomId);
        return { key: planned.roomId, roomId: planned.roomId, name, className: status.className, label: `${name}: ${status.label}. Open the day.` };
    });
    const teachers = (plan?.teachers ?? [])
        .filter((t) => t.scheduled)
        .map((t) => {
            const isOut = t.segments.some((s) => s.place === 'absent');
            const isCovering = t.segments.some((s) => s.coverId);
            // A usual schedule that applies today but places them nowhere (their room is closed): not working.
            const idle = !isOut && !isCovering && t.segments.length === 0;
            const status = isOut ? w('absent') : isCovering ? w('covering') : idle ? 'not working today' : 'working';
            const className = `dot${isOut ? ' dot_away' : isCovering ? ' dot_cover' : idle ? ' dot_idle' : ''}`;
            return { key: t.teacherId, name: teacherName(t.teacherId), className, label: `${teacherName(t.teacherId)}: ${status}` };
        })
        .sort((a, b) => byName(a.name, b.name));

    return {
        closedToday: !plan || plan.closed,
        closedText: plan ? `${Word('closedDay', words)} today.` : 'Loading…',
        titles: {
            look: 'Needs a look today',
            out: `${Word('absent', words)} today`,
            covers: `${Word('covering', words)} today`,
            week: 'This week',
            month: 'This month',
            rooms: Word('rooms', words),
            teachers: Word('teachers', words)
        },
        look,
        scale: scaleOf(day),
        allClear: Boolean(plan && !plan.closed && look.length === 0),
        out,
        covers,
        week,
        month: {
            label: new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'long', year: 'numeric' }).format(new Date(`${first}T00:00:00Z`)),
            weekdays: DAY_NAMES.slice(1).map((d) => ({ key: d, name: d })),
            days: monthDays
        },
        rooms,
        teachers
    };
}

/** Hour marks above the tracks, every two hours, so a mark's time can be read off. */
function scaleOf(day) {
    const marks = [];
    for (let m = Math.ceil(day.open / 120) * 120; m < day.close; m += 120) {
        const h = Math.floor(m / 60);
        marks.push({ key: `s${m}`, label: `${h % 12 === 0 ? 12 : h % 12} ${h < 12 ? 'AM' : 'PM'}`, style: `left:${((m - day.open) * 100) / (day.close - day.open)}%` });
    }
    return marks;
}

function toClock(minutes) {
    return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
}

/** A room's look today for the small tiles: under, no lead, unknown, closed, or fine. */
function statusOf(planned, words) {
    const w = (k) => word(k, words);
    if (!planned.hours) return { className: 'tile tile_closed', label: 'closed today' };
    if (planned.under.length) return { className: 'tile tile_under', label: `${w('under')} at some point` };
    if (planned.noLead.length) return { className: 'tile tile_nolead', label: `no ${w('lead')} at some point` };
    if (planned.required.some((q) => q.need === null)) return { className: 'tile tile_unknown', label: 'need unknown' };
    return { className: 'tile', label: 'fully staffed' };
}

function dateLabel(date) {
    return new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric' }).format(new Date(`${date}T00:00:00Z`));
}

/** One day of the week: its name and date, and a tile for each room in the grid's marks. */
function dayTile(date, plan, today, roomsById, words) {
    const base = { key: date, date, name: DAY_NAMES[weekdayOf(date)], number: String(Number(date.slice(8))), today: date === today };
    const className = `day${date === today ? ' day_today' : ''}`;
    if (!plan) return { ...base, className: `${className} day_unknown`, tiles: [], label: `${dateLabel(date)}: not loaded yet` };
    if (plan.closed) return { ...base, className: `${className} day_closed`, tiles: [], label: `${dateLabel(date)}: ${word('closedDay', words)}` };
    // planDay only lists rooms from the data, so every room has its record.
    const rooms = [...plan.rooms].sort((a, b) => (roomsById.get(a.roomId).displayOrder ?? 0) - (roomsById.get(b.roomId).displayOrder ?? 0));
    const tiles = rooms.map((r) => ({ key: r.roomId, ...statusOf(r, words) }));
    const counts = daySummary(plan);
    return { ...base, className, tiles, label: `${dateLabel(date)}: ${counts.roomsUnder} ${word(counts.roomsUnder === 1 ? 'room' : 'rooms', words)} ${word('under', words)}, ${counts.roomsNoLead} with no ${word('lead', words)}` };
}

/** One day of the month: its date, shaded by how many rooms run under (D58). */
function monthCell(date, plan, today, words) {
    const inMonth = plan !== undefined;
    const base = { key: date, date, number: String(Number(date.slice(8))), inMonth };
    let className = 'cell';
    let label = dateLabel(date);
    let count = '';
    if (!inMonth) className += ' cell_outside';
    else if (!plan) {
        className += ' cell_unknown';
        label += ': not loaded yet';
    } else if (plan.closed) {
        className += ' cell_closed';
        label += `: ${word('closedDay', words)}`;
    } else {
        const counts = daySummary(plan);
        if (counts.roomsUnder) {
            className += counts.roomsUnder > 2 ? ' cell_under cell_heavy' : ' cell_under';
            count = String(counts.roomsUnder);
        }
        label += `: ${counts.roomsUnder} ${word(counts.roomsUnder === 1 ? 'room' : 'rooms', words)} ${word('under', words)}`;
    }
    if (date === today) className += ' cell_today';
    return { ...base, className, label, count };
}
