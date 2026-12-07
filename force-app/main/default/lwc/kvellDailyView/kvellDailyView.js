import { LightningElement, api } from 'lwc';
import { toMinutes } from 'c/coverageRules';
import { word, Word, closedDaySentence } from 'c/kvellWords';
import { PX_PER_MINUTE, NO_NAME, GUTTER_PX, COLUMN_PX, timeRange, hourMarks, coverageColumn, shownColumns, fillColumns, clock, spoken } from 'c/kvellGrid';

const byName = new Intl.Collator('en', { numeric: true }).compare;
const EXPAND_PX = 360; // the least room a widened column gives its details (Assign cover, who is covering)
const EXPAND_NARROW_PX = 240; // ... in a window too narrow for that
const SNUG_PX = 300; // the least the details take when one column fewer keeps the rooms before them in view (U4)
const DETAILS_MAX_PX = 560; // the tallest the details get (kvellCoverPanel's own limit), for placing them
const GAP_PX = 8;
const PROGRAMS_ONLY_PX = 2 * COLUMN_PX; // the widest a column gets on a closed day with only special programs running
const PROGRAMS_ONLY_SPAN = 6 * 60; // the least of the day drawn then, in minutes

/**
 * The daily view (D42): one day, every room, showing what a decision needs and letting the admin
 * make it (D61). Time runs down the left, rooms across the top (D31), with faint lines at each hour
 * and half hour like a spreadsheet (D56). Each room is one column of its coverage, no teachers
 * (D67), in the shared marks: quiet until it matters (D80), in the calendar's white (D81). Counts are
 * in every stretch (D70); the rest is on hover and for screen readers. Under each room's name a thin
 * strip shows its whole day, and on today a line marks now. It only shows what the coverage rules
 * worked out (`plan` from planDay) and never suggests anyone (D23).
 *
 * Choosing a stretch that opens something widens its room's column in place (D79, D80): the chosen
 * stretch is shaded with a full outline (D73) and stays in view, and its details sit beside it, in
 * the slot named "expand" (the frame puts Assign cover there). The time scale never changes.
 * Choosing the stretch again, or Escape, asks for it to collapse. Columns share the grid's width as
 * whole columns, sideways scrolling snaps to them, and a shade at the right edge says more rooms lie
 * that way.
 *
 * For a screen reader each room is a list named by the room and what it needs, without the stretches
 * before opening and after closing. Above the grid, shown to everyone, a link goes to the rooms
 * under, and a day with rooms under opens on the first of them (SHOW-87). With more rooms than
 * fit, a note says which are in view ("Rooms 1–10 of 30") as the grid scrolls sideways.
 *
 * A room's head is its name only, with its day strip under it (D103): what it needs shows in each
 * stretch's count, and is said on hover and to a screen reader. A closed day says so in one sentence
 * (D104, `closedText` from the frame, "Today is a closed day. The center doesn't open on Sundays."),
 * with a link to the next day the center opens when the frame gives one (`nextOpenDay`).
 *
 * A special program running that day (D106, R27) is one more column after the rooms, in the plan's
 * order: headed by its name only, where it is said on hover and to a screen reader ("Saturday
 * Family Gym, Gym: Needs 2"), its name a link to the Calendar where programs are set up; its
 * stretches are drawn, counted and opened exactly as a room's, grey outside its hours. On a closed
 * day with a program running (`plan.programsOnly`, R30) the closed-day sentence is followed by one
 * line for each program ("Saturday Family Gym runs 9:00 AM to 12:00 PM.") and the grid of the
 * programs alone (SHOW-113 to SHOW-116).
 *
 * Inputs: `plan`, `rooms` (the rooms and the special programs, as placesById gives them), `words`, `focusRoom`, `covers` (the day's cover records, so a stretch
 * with a cover in it can be chosen to see who is covering and remove one, ACT-18), `chosen`
 * { roomId, start, end } (the stretch whose details are open) and `now` ("10:20", the center's clock,
 * only when the day shown is today).
 * A stretch the admin marked fine (D92) is calm with a small drawn mark; choosing it opens Assign
 * cover with the mark (`assigncover` with `fine`, the override), so it can be removed (ACT-61).
 * Marking a room fine or removing a mark in the details beside the grid (the panel's bubbling
 * `markfine` and `removefine`) is saved from here, with the day's date, as one change through Kvell's
 * door (a `save` that bubbles out of the frame, as every screen's save reaches whatever holds the
 * records), and the details collapse (ACT-60, ACT-61).
 *
 * Events: `assigncover` { roomId, start, end, fine? } when an under, no-lead or marked-fine stretch is chosen;
 * `openroom` { roomId } when a room's name is chosen (its week, U14);
 * `showcovers` { roomId, start, end } when any other stretch with a cover in it is chosen;
 * `collapse` when the chosen stretch is chosen again or Escape is pressed on the grid;
 * `opennextday` when "Next open day" is chosen on a closed day.
 * Methods: `focusStretch({ roomId, start, end })`; `openNextUnder(roomId)`.
 */
export default class KvellDailyView extends LightningElement {
    layout = focusable(emptyLayout(), null);
    base = emptyLayout(); // the layout before the one Tab stop is placed (focusable)
    input = { plan: undefined, rooms: [], words: undefined, covers: [], chosen: null, now: null, width: 0, view: 0, active: null };
    shown = null; // the rooms wholly in view, from shownColumns, or null when all fit
    moreRight = false; // more rooms lie to the right, out of view
    scrolledToChosen = null; // the chosen stretch last scrolled into view
    openedOn = null; // the day the grid last opened on its first room under (SHOW-87)
    onResize = () => this.measure();
    onMarkFine = (event) => this.markFine(event);
    onRemoveFine = (event) => this.removeFine(event);

    @api
    get plan() {
        return this.input.plan;
    }
    set plan(value) {
        this.change('plan', value);
    }

    @api
    get rooms() {
        return this.input.rooms;
    }
    set rooms(value) {
        this.change('rooms', value);
    }

    @api
    get covers() {
        return this.input.covers;
    }
    set covers(value) {
        this.change('covers', value);
    }

    @api
    get words() {
        return this.input.words;
    }
    set words(value) {
        this.change('words', value);
    }

    /** A room to bring into view, chosen on the home (D64). Setting it redraws, so it scrolls. */
    @api
    get focusRoom() {
        return this.input.focusRoom;
    }
    set focusRoom(value) {
        this.change('focusRoom', value);
    }

    /** The stretch whose details are open in place: its room's column widens beside it. */
    @api
    get chosen() {
        return this.input.chosen;
    }
    set chosen(value) {
        this.change('chosen', value ?? null);
    }

    /** D104: the closed day in one sentence, from the frame; without it, the center's word in a sentence. */
    @api closedText;

    /** The next day the center opens (a date), offered as a link on a closed day (D104). */
    @api nextOpenDay;

    /** The center's clock now ("10:20"), given only when the day shown is today: the now line. */
    @api
    get now() {
        return this.input.now;
    }
    set now(value) {
        this.change('now', value ?? null);
    }

    change(key, value) {
        this.input = { ...this.input, [key]: value };
        // Moving the one Tab stop (SHOW-96) only moves it; anything else lays the grid out again.
        if (key !== 'active') this.base = layOut(this.input);
        this.layout = focusable(this.base, this.input.active);
    }

    connectedCallback() {
        window.addEventListener('resize', this.onResize);
        // The details beside the chosen stretch are slotted in, so their events reach this host.
        this.addEventListener('markfine', this.onMarkFine);
        this.addEventListener('removefine', this.onRemoveFine);
    }

    disconnectedCallback() {
        window.removeEventListener('resize', this.onResize);
        this.removeEventListener('markfine', this.onMarkFine);
        this.removeEventListener('removefine', this.onRemoveFine);
    }

    /** ACT-60: a room marked fine for a time on the day shown, saved as one Kvell Override. */
    markFine(event) {
        event.stopPropagation();
        const { roomId, start, end, note } = event.detail;
        this.save({ type: 'saveRecord', kind: 'override', record: { roomId, date: this.plan.date, start, end, note } });
    }

    /** ACT-61: a mark removed, after Remove the mark was asked and answered. */
    removeFine(event) {
        event.stopPropagation();
        this.save({ type: 'removeRecord', kind: 'override', id: event.detail.overrideId });
    }

    save(change) {
        this.dispatchEvent(new CustomEvent('save', { bubbles: true, composed: true, detail: { change } }));
        this.dispatchEvent(new CustomEvent('collapse'));
    }

    renderedCallback() {
        this.scrollToRoom();
        this.scrollToChosen();
        const drawn = this.input;
        this.measure();
        // Only once the grid is drawn at the width just measured, so the columns are where they will be.
        if (this.input === drawn) this.openOnFirstUnder();
    }

    /**
     * SHOW-87: a day with rooms under opens on the first of them: its column brought into view
     * sideways when it is out of sight, and its first stretch under down the grid, clear of the
     * sticky head. Done once for each day shown, once the grid's width is known, and not when a room
     * or a stretch was chosen to open on (the home, a room's week). Focus never moves.
     */
    openOnFirstUnder() {
        const date = this.plan?.date;
        if (!date || date === this.openedOn || !this.input.width) return;
        this.openedOn = date;
        const first = this.layout.firstUnder;
        if (!first || this.focusRoom || this.chosen) return;
        const scroller = this.template.querySelector('.scroller');
        const view = scroller.clientWidth - GUTTER_PX;
        if (first.right > scroller.scrollLeft + view || first.left < scroller.scrollLeft) scroller.scrollLeft = first.left;
        const top = scroller.scrollTop;
        if (first.top < top || first.top + 24 > top + this.input.view) scroller.scrollTop = Math.max(0, first.top - GAP_PX);
    }

    scrollToRoom() {
        if (!this.focusRoom || this.focusRoom === this.scrolledTo) return;
        const column = this.template.querySelector(`.column[data-room-id="${this.focusRoom}"]`);
        const scroller = this.template.querySelector('.scroller');
        if (!column || !scroller) return;
        this.scrolledTo = this.focusRoom;
        scroller.scrollLeft = Math.max(0, column.offsetLeft - GUTTER_PX);
    }

    /**
     * Once a stretch's details open, its room's column and the details beside it are brought into
     * view sideways (the column first at the left when they don't fit as they are), and the stretch
     * down the grid, clear of the sticky head. Done once for each stretch chosen.
     */
    scrollToChosen() {
        const expand = this.layout.expand;
        const key = expand ? `${expand.roomId}|${expand.start}` : null;
        if (key === this.scrolledToChosen) return;
        this.scrolledToChosen = key;
        const scroller = this.template.querySelector('.scroller');
        if (!expand || !scroller) return;
        const view = scroller.clientWidth - GUTTER_PX;
        const left = scroller.scrollLeft;
        // Sideways only as far as needed (U2): the rooms before it stay in view unless the widened
        // column would be cut, and then only to the first column start that shows all of it.
        if (expand.right > left + view) {
            let start = 0;
            for (const w of this.layout.widths) {
                if (start >= expand.right - view || start >= expand.left) break;
                start += w;
            }
            scroller.scrollLeft = Math.min(start, expand.left);
        } else if (expand.left < left) scroller.scrollLeft = expand.left;
        // Down the grid: the stretch and its details wholly in view below the sticky head. The grid
        // keeps where it is when they already show (U4); a stretch out of view comes to the top, and
        // details cut at the bottom move up only as far as needed, never taking the stretch out of view.
        const shown = this.template.querySelector('.expand').offsetHeight;
        const top = scroller.scrollTop;
        const bottom = top + this.input.view;
        const highest = Math.max(0, Math.min(expand.stretchTop, expand.top) - GAP_PX);
        if (expand.stretchTop < top || expand.stretchTop + 24 > bottom) scroller.scrollTop = highest;
        else if (expand.top + shown > bottom) scroller.scrollTop = Math.min(highest, expand.top + shown + GAP_PX - this.input.view);
    }

    /**
     * The grid's width (columns share it as whole columns), which rooms are wholly in view, and
     * whether more lie to the right, worked out again as the grid scrolls or the window resizes.
     */
    measure() {
        const scroller = this.template.querySelector('.scroller');
        const width = scroller ? scroller.clientWidth : 0;
        if (width !== this.input.width) {
            this.change('width', width);
            return;
        }
        // The height of the grid below its sticky head, so open details fit within it.
        const view = scroller ? Math.max(0, scroller.clientHeight - this.template.querySelector('.head').offsetHeight) : 0;
        if (view !== this.input.view) {
            this.change('view', view);
            return;
        }
        const { widths } = this.layout;
        const next = scroller ? shownColumns({ scrollLeft: scroller.scrollLeft, width, count: widths.length, widths }) : null;
        if (JSON.stringify(next) !== JSON.stringify(this.shown)) this.shown = next;
        const more = Boolean(scroller) && scroller.scrollLeft + width < scroller.scrollWidth - 1;
        if (more !== this.moreRight) this.moreRight = more;
    }

    /**
     * "Rooms 1–10 of 30", while some rooms are out of view; the special programs, after the rooms,
     * are counted apart ("Rooms 1–10 of 30 · 1 special program", SHOW-117), never as rooms; scrolled
     * past every room, "Special programs 1–1 of 1".
     */
    get shownText() {
        const s = this.shown;
        if (!s) return '';
        const programs = this.layout.columns.filter((c) => c.program).length;
        const rooms = s.count - programs;
        const also = programs ? ` · ${programs} ${word(programs === 1 ? 'program' : 'programs', this.words)}` : '';
        if (!rooms) return `${Word('programs', this.words)} ${s.first}–${s.last} of ${s.count}`;
        const last = Math.min(s.last, rooms);
        // Scrolled past every room: the programs in view, counted among the programs.
        if (s.first > rooms) return `${Word('programs', this.words)} ${s.first - rooms}–${s.last - rooms} of ${programs}`;
        return `${Word('rooms', this.words)} ${s.first}–${last} of ${rooms}${also}`;
    }

    /**
     * The grid's scrolling card. While details are open in place it doesn't snap sideways (U4):
     * snapping again on any change of size would jump to the widened column and push the rooms
     * before it out of view.
     */
    get scrollerClass() {
        return `scroller kv-card kv-surface kv-grid${this.layout.expand ? ' grid_open' : ''}`;
    }

    /** The grid's card, with the shade at its right edge while more rooms lie that way. */
    get frameClass() {
        return `frame kv-scroll-cue${this.moreRight ? ' kv-scroll-cue_right' : ''}`;
    }

    /** The link above the grid goes to the first stretch that opens Assign cover, in the rooms' order. */
    goToUnder() {
        this.template.querySelector('button.seg[data-assign="true"]').focus();
    }

    get hasPlan() {
        return Boolean(this.plan);
    }

    get isClosed() {
        return Boolean(this.plan?.closed);
    }

    /** The grid shows on an open day, and on a closed day with a special program running (R30). */
    get showsGrid() {
        return !this.isClosed || Boolean(this.plan?.programsOnly);
    }

    /** SHOW-114: on a closed day, each program running, in one line: "Saturday Family Gym runs 9:00 AM to 12:00 PM." */
    get programLines() {
        if (!this.plan?.programsOnly) return [];
        const byId = new Map((this.rooms ?? []).map((r) => [r.id, r]));
        return this.plan.rooms
            .filter((r) => r.kind === 'program' && r.hours)
            .map((r) => ({ key: r.roomId, text: `${byId.get(r.roomId)?.name?.trim() || r.name?.trim() || NO_NAME} runs ${spoken(r.hours.open, r.hours.close)}.` }));
    }

    get hasNoRooms() {
        // Only asked while a plan is shown; planDay always lists rooms, even none.
        return this.plan.rooms.length === 0;
    }

    get noRoomsText() {
        // planDay leaves out inactive rooms, so rooms that exist but are all inactive say so.
        return this.rooms?.length
            ? `No active ${word('rooms', this.words)}.`
            : `No ${word('rooms', this.words)} set up yet.`;
    }

    /** D104: "Today is a closed day. …" from the frame; on its own, the date in the same sentence. */
    get closedSentence() {
        return this.closedText || closedDaySentence(dayName(this.plan.date), this.words);
    }

    /** D104: "Next open day" chosen on a closed day: the frame moves to it. */
    goToNextOpenDay() {
        this.dispatchEvent(new CustomEvent('opennextday', { detail: { date: this.nextOpenDay } }));
    }

    /** A room's name chosen: its week (U14); a special program's: the Calendar, where it is set up (the frame decides). */
    openRoom(event) {
        this.dispatchEvent(new CustomEvent('openroom', { detail: { roomId: event.currentTarget.dataset.roomId } }));
    }

    /**
     * Open the next stretch under after the room given, in the rooms' order and starting again from
     * the first room (U12): as if it were chosen. Returns false when no room is under.
     */
    @api
    openNextUnder(roomId) {
        const under = [...this.template.querySelectorAll('button.seg[data-assign="true"]')];
        if (!under.length) return false;
        const order = this.layout.columns.map((c) => c.id);
        const after = order.indexOf(roomId);
        const next = under.find((b) => order.indexOf(b.dataset.roomId) > after) ?? under[0];
        next.click();
        return true;
    }

    /** A stretch chosen: its details open in place, or, chosen again, they collapse. */
    handleStretch(event) {
        const { roomId, start, end, assign, expanded, fine } = event.currentTarget.dataset;
        if (expanded === 'true') {
            this.dispatchEvent(new CustomEvent('collapse'));
            return;
        }
        if (fine === 'true') {
            // Marked fine: Assign cover, with the mark to see and remove (ACT-61).
            const seg = this.layout.columns.find((c) => c.id === roomId).segments.find((s) => s.start === start && s.end === end);
            this.dispatchEvent(new CustomEvent('assigncover', { detail: { roomId, start, end, fine: { ...seg.fine } } }));
            return;
        }
        this.dispatchEvent(new CustomEvent(assign === 'true' ? 'assigncover' : 'showcovers', { detail: { roomId, start, end } }));
    }

    /**
     * Escape on the grid collapses the open details (the details handle their own Escape). The arrow
     * keys, Home and End move the one Tab stop through the grid (SHOW-96); keys pressed in the
     * details beside a stretch are theirs.
     */
    handleKeydown(event) {
        if (event.key === 'Escape' && this.layout.expand) this.dispatchEvent(new CustomEvent('collapse'));
        const from = event.target.dataset?.nav;
        if (!from || !MOVES.includes(event.key)) return;
        event.preventDefault();
        const next = moveFrom(this.layout.columns, from, event.key);
        if (next === from) return;
        this.template.querySelector(`[data-nav="${next}"]`).focus();
        this.change('active', next);
    }

    /** Wherever focus lands in the grid (a press, the link to the rooms under) becomes its Tab stop. */
    handleFocus(event) {
        const at = event.target.dataset?.nav;
        if (at && at !== this.layout.active) this.change('active', at);
    }

    /**
     * Put keyboard focus back where the admin was (after Assign cover closes): the stretch with that
     * start and end in that room, or, when it is gone (a cover just placed), that room's heading.
     */
    @api
    focusStretch({ roomId, start, end }) {
        const stretch = [...this.template.querySelectorAll('button.seg')].find((b) => b.dataset.roomId === roomId && b.dataset.start === start && b.dataset.end === end);
        const heading = [...this.template.querySelectorAll('.room-head')].find((h) => h.dataset.roomId === roomId);
        (stretch ?? heading)?.focus();
    }
}

/** "Saturday, December 12", as a sentence names a day. */
function dayName(date) {
    return new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric' }).format(new Date(`${date}T00:00:00Z`));
}

function emptyLayout() {
    return { columns: [], lead: [], chosen: null, rest: [], widths: [], under: '', hourLabels: [], hourLines: [], gridStyle: '', bodyStyle: '', expand: null, nowLine: null, firstUnder: null, start: null };
}

const MOVES = ['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight', 'Home', 'End'];

/**
 * SHOW-96: the grid is one Tab stop. It is the stretch or room name last moved to or focused, else
 * the chosen stretch, else the first stretch under, else the first room's first open stretch.
 */
function focusable(base, active) {
    const ids = new Set(base.columns.flatMap((c) => [c.headNav, ...c.segments.filter((s) => !s.hidden).map((s) => s.nav)]));
    const at = ids.has(active) ? active : base.start;
    const seg = (s) => ({ ...s, tabIndex: s.nav === at ? '0' : '-1' });
    const column = (c) => ({ ...c, headTabIndex: c.headNav === at ? '0' : '-1', segments: c.segments.map(seg) });
    const columns = base.columns.map(column);
    const byId = new Map(columns.map((c) => [c.id, c]));
    const chosen = base.chosen && { ...column(base.chosen), before: base.chosen.before.map(seg), after: base.chosen.after.map(seg) };
    return { ...base, active: at, columns, chosen, lead: base.lead.map((c) => byId.get(c.id)), rest: base.rest.map((c) => byId.get(c.id)) };
}

/**
 * Where a key moves the Tab stop from `from` (SHOW-96): up and down a room (its name, then its open
 * stretches), across to the next room at the same time (name to name), Home and End to a room's
 * first and last stretch. At an edge it stays put.
 */
function moveFrom(columns, from, key) {
    const at = columns.findIndex((c) => c.headNav === from || c.segments.some((s) => s.nav === from));
    const open = (c) => c.segments.filter((s) => !s.hidden);
    const items = (c) => [c.headNav, ...open(c).map((s) => s.nav)];
    const list = items(columns[at]);
    const i = list.indexOf(from);
    if (key === 'ArrowDown') return list[Math.min(i + 1, list.length - 1)];
    if (key === 'ArrowUp') return list[Math.max(i - 1, 0)];
    if (key === 'Home') return list[Math.min(1, list.length - 1)];
    if (key === 'End') return list[list.length - 1];
    const next = columns[at + (key === 'ArrowRight' ? 1 : -1)];
    if (!next) return from;
    if (i === 0 || !open(next).length) return next.headNav;
    const time = open(columns[at])[i - 1].from;
    const nearest = (a, b) => (Math.abs(b.from - time) < Math.abs(a.from - time) ? b : a);
    return (open(next).find((s) => s.from <= time && time < s.to) ?? open(next).reduce(nearest)).nav;
}

const px = (n) => `${n}px`;

/** Everything the template draws, from the inputs. */
function layOut({ plan, rooms, words, covers, chosen, now, width, view }) {
    if (!plan) return emptyLayout();
    const drawn = timeRange(plan);
    // A closed day with only a short special program running still draws enough of the day for
    // Assign cover to open beside it (its details are as tall as the grid allows): at least 6 hours.
    const range = plan.programsOnly ? { start: drawn.start, end: Math.min(24 * 60, Math.max(drawn.end, drawn.start + PROGRAMS_ONLY_SPAN)) } : drawn;
    const height = (range.end - range.start) * PX_PER_MINUTE;
    const byId = new Map((rooms ?? []).map((r) => [r.id, r]));
    // The rooms in their order, then the special programs in the plan's own (by start time, R27).
    const isProgram = (planned) => planned.kind === 'program';
    const sorted = plan.rooms
        .map((planned, i) => ({ planned, i, room: byId.get(planned.roomId) ?? { id: planned.roomId, name: planned.name } }))
        .map(({ planned, i, room }) => ({ planned, i, room, name: room.name?.trim() || NO_NAME }))
        .sort((a, b) => Number(isProgram(a.planned)) - Number(isProgram(b.planned)) || (isProgram(a.planned) ? a.i - b.i : (a.room.displayOrder ?? 0) - (b.room.displayOrder ?? 0) || byName(a.name, b.name)));

    // Whole columns that fill the width; the chosen room's column widens by whole columns too.
    // On a closed day with only special programs, a column or two doesn't stretch across the whole width.
    const columnPx = plan.programsOnly ? Math.min(fillColumns(width, sorted.length), PROGRAMS_ONLY_PX) : fillColumns(width, sorted.length);
    const room = width - GUTTER_PX;
    const wantPx = room > 0 && room < columnPx + EXPAND_PX + GAP_PX ? Math.max(EXPAND_NARROW_PX, room - columnPx - GAP_PX) : EXPAND_PX;
    // One whole column fewer when that is still roomy enough and lets the widened column fit without
    // scrolling the rooms before it out of view (U4).
    const before = sorted.findIndex((r) => r.room.id === chosen?.roomId);
    const fits = (n) => (before + 1 + n) * columnPx <= room;
    let extraColumns = Math.ceil(wantPx / columnPx);
    if (before >= 0 && !fits(extraColumns) && fits(extraColumns - 1) && (extraColumns - 1) * columnPx - 2 * GAP_PX >= SNUG_PX) extraColumns -= 1;
    const extraPx = extraColumns * columnPx;
    const isChosen = (id, seg) => Boolean(chosen) && chosen.roomId === id && seg.button && seg.start >= chosen.start && seg.end <= chosen.end;

    let at = 0;
    let expand = null;
    const columns = sorted.map(({ planned, room: record, name }) => {
        const column = coverageColumn({ planned, room: record, roomName: name, range, words, covers: (covers ?? []).filter((c) => (c.programId ?? c.roomId) === planned.roomId) });
        let opened = false;
        const segments = column.segments.map((seg) => {
            const on = isChosen(record.id, seg);
            // The details follow the first chosen stretch's button (U20).
            const open = on && !opened;
            opened = opened || on;
            // Every open stretch can take focus (SHOW-96): a stretch that isn't a button says its facts.
            const className = `${seg.className}${seg.button || seg.hidden ? '' : ' kv-focus'}${on ? ' kv-selected' : ''}`;
            return { ...seg, open, nav: `${record.id}|${seg.start}`, isFine: String(Boolean(seg.fine)), className, expanded: seg.button ? String(on) : undefined };
        });
        // The chosen room widens even when no stretch matches the time chosen exactly, so its details always show.
        const wide = Boolean(chosen) && chosen.roomId === record.id;
        const widthPx = columnPx + (wide ? extraPx : 0);
        if (wide) {
            const start = segments.find((s) => s.expanded === 'true')?.start ?? chosen.start;
            const stretchTop = Math.max(0, (toMinutes(start) - range.start) * PX_PER_MINUTE);
            // At most as tall as the grid shows at once, and placed so it fits above the day's end.
            const tallest = view > 0 ? Math.min(DETAILS_MAX_PX, view - 2 * GAP_PX) : DETAILS_MAX_PX;
            const top = Math.max(GAP_PX, Math.min(stretchTop, height - tallest - GAP_PX));
            expand = {
                roomId: record.id,
                start,
                left: at,
                right: at + widthPx,
                stretchTop,
                top,
                style: `left:${px(columnPx + GAP_PX)};width:${px(extraPx - 2 * GAP_PX)};top:${px(top)};max-height:${px(Math.max(160, Math.min(tallest, height - top - GAP_PX)))}`
            };
        }
        at += widthPx;
        const strip = `${name}, whole day: ${column.strip.words}`;
        // SHOW-113: a special program's head is its name only; where it is joins what it needs, on hover and to a screen reader.
        const program = isProgram(planned);
        const where = program ? planned.place?.trim() || record.place?.trim() || '' : '';
        const said = where ? `${name}, ${where}` : name;
        return {
            id: record.id,
            name,
            program,
            needs: where ? `${where}. ${column.needs}` : column.needs,
            // What it needs, on hover over its head (D103: shown in its counts, never in the head).
            needsTitle: `${said}: ${column.needs}`,
            weekLabel: program ? `${said}: open the Calendar` : `${name}: open its week`,
            segments,
            strip: column.strip.parts,
            stripLabel: strip,
            listLabel: `${said}, ${column.needs}`,
            widthPx,
            headNav: `${record.id}|head`,
            // The widened part of the head names what is open beside the stretch (U4): "Infants 3 · Cover".
            wideLabel: wide ? `${name} · ${Word('cover', words)}` : '',
            headClass: `room-head${wide ? ' room-head_wide' : ''}${program ? ' room-head_program' : ''}`,
            columnClass: `column${wide ? ' column_wide' : ''}${program ? ' column_program' : ''}`,
            columnStyle: `--kv-col:${px(columnPx)}`
        };
    });
    const widths = columns.map((c) => c.widthPx);
    // Drawn as the rooms before the chosen one, the chosen room (its stretches split around its
    // details, right after the chosen stretch, U20), and the rest. A time that matches no single
    // stretch puts the details after all of its room's stretches.
    const chosenAt = expand ? columns.findIndex((c) => c.id === expand.roomId) : -1;
    let chosenColumn = null;
    if (chosenAt >= 0) {
        const c = columns[chosenAt];
        const cut = c.segments.findIndex((s) => s.open) + 1 || c.segments.length;
        chosenColumn = { ...c, before: c.segments.slice(0, cut), after: c.segments.slice(cut) };
    }
    // Fixed widths keep the header's columns exactly over the body's.
    const gridStyle = `grid-template-columns:${GUTTER_PX}px ${widths.map(px).join(' ')}`;
    const marks = hourMarks(range);
    const nowAt = now ? (toMinutes(now) - range.start) * PX_PER_MINUTE : null;
    const nowLine = nowAt !== null && nowAt >= 0 && nowAt <= height ? { style: `top:${px(nowAt)}`, label: clock(now).replace(/ [AP]M$/, '') } : null;
    const under = columns.filter((c) => c.segments.some((s) => s.actionable)).length;
    // SHOW-87: the first room under, in the rooms' order, and its first stretch under, for opening the day on.
    const firstAt = columns.findIndex((c) => c.segments.some((s) => s.actionable));
    let firstUnder = null;
    if (firstAt >= 0) {
        const left = widths.slice(0, firstAt).reduce((a, b) => a + b, 0);
        const seg = columns[firstAt].segments.find((s) => s.actionable);
        firstUnder = { left, right: left + widths[firstAt], top: (toMinutes(seg.start) - range.start) * PX_PER_MINUTE };
    }
    // The grid's Tab stop before any is moved to (SHOW-96): the chosen stretch, the first under, the first open stretch.
    const firstOpen = columns[0]?.segments.find((s) => !s.hidden) ?? null;
    const start = chosenColumn?.segments.find((s) => s.open)?.nav ?? (firstAt >= 0 ? columns[firstAt].segments.find((s) => s.actionable).nav : (firstOpen?.nav ?? columns[0]?.headNav ?? null));
    return {
        columns,
        lead: chosenAt >= 0 ? columns.slice(0, chosenAt) : columns,
        chosen: chosenColumn,
        rest: chosenAt >= 0 ? columns.slice(chosenAt + 1) : [],
        widths,
        under: under ? underLink(columns, words) : '',
        // An hour label the now pill would sit on is left out, so the two never overlap.
        hourLabels: marks.labels.map((h) => ({ ...h, className: nowLine && Math.abs(parseFloat(h.style.slice(4)) + 9 - nowAt) < 14 ? 'hour kv-label hour_hidden' : 'hour kv-label' })),
        hourLines: marks.lines,
        gridStyle,
        bodyStyle: `${gridStyle};height:${height}px`,
        expand,
        nowLine,
        firstUnder,
        start
    };
}

/**
 * The link to the stretches under (SHOW-87), counting rooms and special programs apart in the
 * center's words (SHOW-118): "Go to the 3 rooms under", "Go to the 2 rooms and 1 special program
 * under", "Go to the 1 special program under".
 */
function underLink(columns, words) {
    const short = columns.filter((c) => c.segments.some((s) => s.actionable));
    const programs = short.filter((c) => c.program).length;
    const rooms = short.length - programs;
    const parts = [];
    if (rooms) parts.push(`${rooms} ${word(rooms === 1 ? 'room' : 'rooms', words)}`);
    if (programs) parts.push(`${programs} ${word(programs === 1 ? 'program' : 'programs', words)}`);
    return `Go to the ${parts.join(' and ')} ${word('under', words)}`;
}
