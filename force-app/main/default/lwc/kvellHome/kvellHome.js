import { LightningElement, api } from 'lwc';
import { planDay, addDays, weekdayOf, toMinutes } from 'c/coverageRules';
import { word, Word } from 'c/kvellWords';
import { NO_NAME, daySummary, spoken, problemStretches, problemWords } from 'c/kvellGrid';

const byName = new Intl.Collator('en', { numeric: true }).compare;
const DAY_NAMES = ['', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const NOT_BUILT = 'Not built yet';

// Plans already worked out, per data set and date: switching to the home again, or a new day in
// the calendar, doesn't plan a day twice. A new data set (after a load or a save) starts afresh.
const plansByData = new WeakMap();

/**
 * The home (D64, D71, D72): where the admin enters to know things and start; the grid is the crown
 * jewel. Three columns, like an inbox:
 * - left, the screens: Today, Grid, Calendar, Classes, Teachers, Leave requests, Setup;
 * - middle, what needs attention today, grouped (coverage, leave requests, setup), with quiet
 *   updates (who's out, who's covering);
 * - right, the chosen item's actions, and today's plan.
 * The chosen item is shaded with a full outline (D73). Calendar shows this week and this month
 * (D58). No time grid here (D71): times live on the grid.
 *
 * Inputs: `data` (the rules input with its `range`, as kvellApp gets it), `today`.
 * Event: `openday` { date, roomId?, start?, end? }; with a start and end, the day opens with
 * Assign cover for that stretch.
 */
export default class KvellHome extends LightningElement {
    view = emptyView();
    input = { data: undefined, today: undefined, section: 'today', chosen: null };
    copied = '';
    fallback = '';

    @api
    get data() {
        return this.input.data;
    }
    set data(value) {
        this.change({ data: value });
    }

    @api
    get today() {
        return this.input.today;
    }
    set today(value) {
        this.change({ today: value });
    }

    change(changes) {
        this.input = { ...this.input, ...changes };
        this.view = roundUp(this.input);
    }

    get hasData() {
        return Boolean(this.input.data && this.input.today);
    }

    get isToday() {
        return this.input.section === 'today';
    }

    get isCalendar() {
        return this.input.section === 'calendar';
    }

    showSection(event) {
        const { section } = event.currentTarget.dataset;
        if (section === 'grid') {
            this.dispatchEvent(new CustomEvent('openday', { detail: { date: this.input.today } }));
            return;
        }
        this.change({ section });
    }

    choose(event) {
        this.copied = '';
        this.fallback = '';
        this.change({ chosen: event.currentTarget.dataset.id });
    }

    /** An action on the chosen item, or a day in the calendar: open the day (with Assign cover for a stretch). */
    openDay(event) {
        const { date, roomId, start, end } = event.currentTarget.dataset;
        const detail = { date: date || this.input.today };
        if (roomId) detail.roomId = roomId;
        if (start) Object.assign(detail, { start, end });
        this.dispatchEvent(new CustomEvent('openday', { detail }));
    }

    /** Copy the day's summary (D43): covers and rooms under, no absence reasons. */
    async copySummary() {
        try {
            await navigator.clipboard.writeText(this.view.summaryText);
            this.copied = 'Copied.';
        } catch {
            this.copied = "Couldn't copy here. The summary is below; select it and copy.";
            this.fallback = this.view.summaryText;
        }
    }
}

function emptyView() {
    return { nav: [], needs: 0, todayNote: '', groups: [], updates: [], hasUpdates: false, chosen: null, plan: [], summaryText: '', week: [], month: { label: '', weekdays: [], days: [] } };
}

function dateLabel(date) {
    return new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric' }).format(new Date(`${date}T00:00:00Z`));
}

function toClock(minutes) {
    return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
}

/** Everything the three columns draw, worked out once whenever the data, today or a choice changes. */
function roundUp({ data, today, section, chosen }) {
    if (!data || !today) return emptyView();
    const words = data.words;
    const w = (k) => word(k, words);
    if (!plansByData.has(data)) plansByData.set(data, new Map());
    const plans = plansByData.get(data);
    const held = (date) => !data.range || (date >= data.range.from && date <= data.range.to);
    const planOf = (date) => {
        if (!held(date)) return null;
        if (!plans.has(date)) plans.set(date, planDay(data, date));
        return plans.get(date);
    };
    const plan = planOf(today);
    const open = Boolean(plan && !plan.closed);
    const roomsById = new Map((data.rooms ?? []).map((r) => [r.id, r]));
    const teachersById = new Map((data.teachers ?? []).map((t) => [t.id, t]));
    const roomName = (id) => roomsById.get(id)?.name?.trim() || NO_NAME;
    const teacherName = (id) => teachersById.get(id)?.name?.trim() || NO_NAME;
    const day = open ? { start: toMinutes(plan.hours.open), end: toMinutes(plan.hours.close) } : { start: 0, end: 0 };
    const clip = (s) => spoken(toClock(Math.max(toMinutes(s.start), day.start)), toClock(Math.min(toMinutes(s.end), day.end)));
    const ordered = (open ? plan.rooms : [])
        .map((r) => ({ planned: r, room: roomsById.get(r.roomId) }))
        .sort((a, b) => (a.room.displayOrder ?? 0) - (b.room.displayOrder ?? 0) || byName(roomName(a.planned.roomId), roomName(b.planned.roomId)));

    // Coverage today: one item per stretch a room is under; no lead alone is one item for all rooms.
    const coverage = [];
    const noLeadRooms = [];
    const setup = [];
    for (const { planned } of ordered) {
        const name = roomName(planned.roomId);
        const stretches = problemStretches(planned, day);
        for (const p of stretches.filter((s) => s.short > 0)) {
            coverage.push({
                id: `under-${planned.roomId}-${p.start}`,
                mark: 'kv-mark-under',
                title: name,
                detail: `${problemWords(p, planned, words)}, ${spoken(p.start, p.end)}`,
                tag: Word('under', words),
                actions: [
                    { key: 'assign', label: `Assign ${w('cover')}`, primary: true, roomId: planned.roomId, start: p.start, end: p.end },
                    { key: 'grid', label: 'Open in the grid', roomId: planned.roomId }
                ]
            });
        }
        if (stretches.some((s) => s.noLead && !s.short)) noLeadRooms.push(name);
        if (stretches.some((s) => s.unknown)) {
            setup.push({
                id: `unknown-${planned.roomId}`,
                mark: 'kv-mark-unknown',
                title: name,
                detail: `Its need can't be worked out: ${planned.children === null ? 'the child count' : `the ${w('ratio')}`} needs fixing`,
                tag: 'Setup',
                actions: [{ key: 'setup', label: 'Fix it in Setup', disabled: true }, { key: 'grid', label: 'Open in the grid', roomId: planned.roomId }]
            });
        }
    }
    if (noLeadRooms.length) {
        const shown = noLeadRooms.slice(0, 3).join(', ');
        coverage.push({
            id: 'nolead',
            mark: 'kv-mark-nolead',
            title: `No ${w('lead')} at times`,
            detail: `${noLeadRooms.length} ${w(noLeadRooms.length === 1 ? 'room' : 'rooms')}: ${noLeadRooms.length > 3 ? `${shown} and ${noLeadRooms.length - 3} more` : shown}`,
            tag: `No ${w('lead')}`,
            actions: [{ key: 'grid', label: 'Open in the grid' }]
        });
    }

    // Setup needs from the records themselves: a room with no lead on its usual schedule today (only
    // when the center asks for a lead, R13a, D74), and an age group whose ratio can't be used.
    const leadsHome = new Set(plan ? plan.teachers.filter((t) => teachersById.get(t.teacherId)?.role === 'lead').map((t) => t.homeRoomId) : []);
    for (const { planned } of data.center?.leadRequired === true ? ordered : []) {
        if (!leadsHome.has(planned.roomId) && planned.required.some((q) => q.need > 0)) {
            setup.push({
                id: `nolead-home-${planned.roomId}`,
                mark: 'kv-mark-unknown',
                title: roomName(planned.roomId),
                detail: `No ${w('lead')} on its ${w('usualSchedule')} today`,
                tag: 'Setup',
                actions: [{ key: 'setup', label: 'Fix it in Setup', disabled: true }, { key: 'grid', label: 'Open in the grid', roomId: planned.roomId }]
            });
        }
    }
    for (const g of data.ageGroups ?? []) {
        if (!(typeof g.childrenPerTeacher === 'number' && g.childrenPerTeacher >= 1)) {
            setup.push({
                id: `ratio-${g.id}`,
                mark: 'kv-mark-unknown',
                title: g.name?.trim() || NO_NAME,
                detail: `Its ${w('ratio')} isn't usable: children per ${w('teacher')} must be 1 or more`,
                tag: 'Setup',
                actions: [{ key: 'setup', label: 'Fix it in Setup', disabled: true }]
            });
        }
    }

    // Updates: who's out and who's covering today, as one line each.
    const out = (open ? plan.teachers : []).filter((t) => t.scheduled && t.segments.some((s) => s.place === 'absent'));
    const covering = (open ? plan.teachers : []).filter((t) => t.segments.some((s) => s.coverId));
    const updates = [];
    if (out.length) {
        updates.push({
            key: 'out',
            title: `${out.length} ${w(out.length === 1 ? 'teacher' : 'teachers')} ${w('absent')} today`,
            detail: out.map((t) => teacherName(t.teacherId)).sort(byName).join(', ')
        });
    }
    if (covering.length) {
        updates.push({
            key: 'covering',
            title: `${covering.length} ${w(covering.length === 1 ? 'teacher' : 'teachers')} ${w('covering')} today`,
            detail: covering
                .map((t) => `${teacherName(t.teacherId)} in ${[...new Set(t.segments.filter((s) => s.coverId).map((s) => roomName(s.roomId)))].join(', ')}`)
                .sort(byName)
                .join('; ')
        });
    }

    const items = [...coverage, ...setup];
    const chosenItem = items.find((i) => i.id === chosen) ?? items[0] ?? null;
    const asRow = (i) => ({
        ...i,
        className: `row kv-focus${chosenItem && i.id === chosenItem.id ? ' kv-selected' : ''}`,
        pressed: String(Boolean(chosenItem && i.id === chosenItem.id)),
        markClass: `mark ${i.mark}`
    });
    const groups = !open
        ? []
        : [
              { key: 'coverage', title: 'Coverage today', count: coverage.length, rows: coverage.map(asRow), empty: `✓ Every ${w('room')} is fully staffed today.` },
              { key: 'requests', title: 'Leave requests', count: 0, rows: [], empty: 'No requests yet. Forwarded emails, pasted requests and the teacher form will land here.' },
              { key: 'setup', title: 'Setup needs', count: setup.length, rows: setup.map(asRow), empty: 'Nothing missing.' }
          ].map((g) => ({ ...g, hasRows: g.rows.length > 0, countWords: `${g.count} to look at` }));

    const needs = items.length;
    const nav = [
        { key: 'today', label: 'Today', badge: needs ? String(needs) : '', section: 'today' },
        { key: 'grid', label: 'Grid', hint: 'day by room', section: 'grid' },
        { key: 'calendar', label: 'Calendar', hint: 'week, month', section: 'calendar' },
        { key: 'sep1', separator: true },
        { key: 'rooms', label: Word('rooms', words), hint: String((data.rooms ?? []).filter((r) => r.active !== false).length), disabled: true },
        { key: 'teachers', label: Word('teachers', words), hint: String((data.teachers ?? []).filter((t) => t.active !== false).length), disabled: true },
        { key: 'requests', label: 'Leave requests', disabled: true },
        { key: 'sep2', separator: true },
        { key: 'setup', label: 'Setup', badge: setup.length ? String(setup.length) : '', disabled: true }
    ].map((n) => ({
        ...n,
        className: `nav-item kv-focus${n.section && n.section === section ? ' kv-selected' : ''}`,
        current: n.section && n.section === section ? 'page' : null,
        title: n.disabled ? NOT_BUILT : null,
        // An unavailable screen says so in words, not by its grey alone.
        hint: n.disabled ? NOT_BUILT : n.hint,
        badge: n.disabled ? '' : n.badge
    }));

    const chosenView = chosenItem && {
        ...chosenItem,
        actions: chosenItem.actions.map((a) => ({ ...a, className: `kv-button kv-focus${a.primary ? '' : ' kv-button_secondary'} wide`, title: a.disabled ? NOT_BUILT : null })),
        unbuilt: chosenItem.actions.some((a) => a.disabled) ? "Setup isn't built yet; fix this in the records for now." : ''
    };

    // Today's plan: the day summary (D43) to copy; emailing and printing aren't built yet.
    const summaryText = !open
        ? ''
        : [
              dateLabel(today),
              ...coverage.filter((i) => i.id !== 'nolead').map((i) => `${i.title}: ${i.detail}`),
              ...covering.map((t) => `${teacherName(t.teacherId)} ${w('covering')} ${t.segments.filter((s) => s.coverId).map((s) => `${roomName(s.roomId)}, ${clip(s)}`).join('; ')}`)
          ].join('\n');
    const dayPlan = [
        { key: 'email', label: `Email today's changes to ${w('teachers')}`, note: `${NOT_BUILT}. You'll review each message before it sends.`, disabled: true, title: NOT_BUILT },
        { key: 'print', label: 'Print the daily plan', note: `${NOT_BUILT}. One page per room, no absence reasons.`, disabled: true, title: NOT_BUILT },
        { key: 'copy', label: 'Copy a day summary', note: 'Covers and rooms under, for a message or the front desk', disabled: !open, title: null }
    ];

    // Calendar: the week, Monday to Sunday around today, and the month (D58).
    const monday = addDays(today, 1 - weekdayOf(today));
    const week = Array.from({ length: 7 }, (_, i) => addDays(monday, i)).map((date) => dayTile(date, planOf(date), today, roomsById, words));
    const month = today.slice(0, 7);
    const first = `${month}-01`;
    const specials = new Map((data.center?.specialDays ?? []).map((d) => [d.date, d]));
    const days = [];
    for (let date = addDays(first, 1 - weekdayOf(first)); date.slice(0, 7) <= month || weekdayOf(date) !== 1; date = addDays(date, 1)) {
        days.push(date.slice(0, 7) === month ? monthCell(date, planOf(date), specials.get(date), today, words) : { key: date, date, number: '', className: 'cell cell_outside', label: '', count: '', out: '' });
    }

    return {
        nav,
        needs,
        todayNote: !plan ? 'Loading…' : plan.closed ? `${Word('closedDay', words)} today.` : '',
        groups,
        updates,
        hasUpdates: updates.length > 0,
        chosen: chosenView,
        plan: dayPlan,
        summaryText,
        week,
        month: {
            label: new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'long', year: 'numeric' }).format(new Date(`${first}T00:00:00Z`)),
            weekdays: DAY_NAMES.slice(1).map((d) => ({ key: d, name: d })),
            days
        }
    };
}

/** A room's look for the small tiles: under, no lead, unknown, closed, or fine. */
function statusOf(planned) {
    if (!planned.hours) return 'tile kv-mark-closed';
    if (planned.under.length) return 'tile kv-mark-under';
    if (planned.noLead.length) return 'tile kv-mark-nolead';
    if (planned.required.some((q) => q.need === null)) return 'tile kv-mark-unknown';
    return 'tile kv-mark-ok';
}

/** One day of the week: its name and date, and a tile for each room in the shared marks. */
function dayTile(date, plan, today, roomsById, words) {
    const base = { key: date, date, name: DAY_NAMES[weekdayOf(date)], number: String(Number(date.slice(8))) };
    const className = 'day kv-target kv-focus';
    base.today = date === today;
    const said = `${base.name} ${base.number}, ${dateLabel(date)}`;
    if (!plan) return { ...base, className: `${className} day_dashed`, tiles: [], label: `${said}: not loaded yet` };
    if (plan.closed) return { ...base, className: `${className} kv-mark-closed day_dashed`, tiles: [], label: `${said}: ${word('closedDay', words)}` };
    // planDay only lists rooms from the data, so every room has its record.
    const rooms = [...plan.rooms].sort((a, b) => (roomsById.get(a.roomId).displayOrder ?? 0) - (roomsById.get(b.roomId).displayOrder ?? 0));
    return { ...base, className, tiles: rooms.map((r) => ({ key: r.roomId, className: statusOf(r) })), label: `${said}: ${countsLabel(daySummary(plan), words)}` };
}

function countsLabel(counts, words) {
    const w = (k) => word(k, words);
    const n = (count, one, many) => `${count} ${count === 1 ? one : many}`;
    return `${n(counts.roomsUnder, w('room'), w('rooms'))} ${w('under')}, ${counts.roomsNoLead} with no ${w('lead')}, ${n(counts.teachersAbsent, w('teacher'), w('teachers'))} ${w('absent')}`;
}

/** One day of the month (D58), in the shared marks by its problems, with a special day's corner. */
function monthCell(date, plan, special, today, words) {
    const base = { key: date, date, number: String(Number(date.slice(8))), count: '', out: '' };
    let className = 'cell kv-target kv-focus';
    let label = `${base.number}, ${dateLabel(date)}`;
    if (!plan) {
        className += ' cell_dashed';
        label += ': not loaded yet';
    } else if (plan.closed) {
        className += ' kv-mark-closed cell_dashed';
        label += `: ${word('closedDay', words)}`;
    } else {
        const counts = daySummary(plan);
        if (counts.roomsUnder) {
            className += counts.roomsUnder > 2 ? ' kv-mark-under cell_heavy' : ' kv-mark-under';
            base.count = String(counts.roomsUnder);
        } else if (counts.roomsNoLead) className += ' kv-mark-nolead';
        if (counts.teachersAbsent) base.out = `${counts.teachersAbsent} out`;
        label += `: ${countsLabel(counts, words)}`;
    }
    if (special) {
        className += ' cell_special';
        label += `. ${special.label?.trim() || 'Special day'}`;
    }
    if (date === today) {
        className += ' cell_today';
        label = `Today, ${label}`;
    }
    return { ...base, className, label };
}
