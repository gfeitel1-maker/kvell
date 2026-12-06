import { LightningElement, api } from 'lwc';
import { word, Word } from 'c/kvellWords';
import { PX_PER_MINUTE, NO_NAME, COLUMN_PX, GUTTER_PX, timeRange, hourMarks, coverageColumn, shownColumns } from 'c/kvellGrid';

const byName = new Intl.Collator('en', { numeric: true }).compare;

/**
 * The daily view (D42): one day, every room, showing what a decision needs and letting the admin
 * make it (D61). Time runs down the left, rooms across the top (D31), with faint lines at each hour
 * and half hour like a spreadsheet (D56). Each room is one column of its coverage, no teachers
 * (D67), in the shared marks (D62); counts and names are on hover and for screen readers. It only
 * shows what the coverage rules worked out (`plan` from planDay) and never suggests anyone (D23).
 * For a screen reader each room is a list named by the room and what it needs, without the stretches
 * before opening and after closing, and a first button goes to the rooms under. With more rooms than
 * fit, a note says which are in view ("Rooms 1–10 of 30") as the grid scrolls sideways.
 *
 * Inputs: `plan`, `rooms`, `words`, `focusRoom`, and `covers` (the day's cover records, so a stretch
 * with a cover in it can be chosen to see who is covering and remove one, ACT-18).
 * Events: `assigncover` { roomId, start, end } when an under or no-lead stretch is chosen;
 * `showcovers` { roomId, start, end } when any other stretch with a cover in it is chosen.
 * Method: `focusStretch({ roomId, start, end })`.
 */
export default class KvellDailyView extends LightningElement {
    layout = emptyLayout();
    input = { plan: undefined, rooms: [], words: undefined, covers: [] };
    shown = null; // the rooms wholly in view, from shownColumns, or null when all fit
    onResize = () => this.measure();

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
        this.scrollToRoom();
        this.measure();
    }

    scrollToRoom() {
        if (!this.focusRoom || this.focusRoom === this.scrolledTo) return;
        const column = this.template.querySelector(`.column[data-room-id="${this.focusRoom}"]`);
        const scroller = this.template.querySelector('.scroller');
        if (!column || !scroller) return;
        this.scrolledTo = this.focusRoom;
        scroller.scrollLeft = Math.max(0, column.offsetLeft - GUTTER_PX);
    }

    /** Which rooms are wholly in view, worked out again as the grid scrolls or the window resizes. */
    measure() {
        const scroller = this.template.querySelector('.scroller');
        const next = scroller ? shownColumns({ scrollLeft: scroller.scrollLeft, width: scroller.clientWidth, count: this.layout.columns.length }) : null;
        if (JSON.stringify(next) !== JSON.stringify(this.shown)) this.shown = next;
    }

    /** "Rooms 1–10 of 30", while some rooms are out of view. */
    get shownText() {
        const s = this.shown;
        return s ? `${Word('rooms', this.words)} ${s.first}–${s.last} of ${s.count}` : '';
    }

    /** The first button goes to the first stretch that opens Assign cover, in the rooms' order. */
    goToUnder() {
        this.template.querySelector('button.seg[data-assign="true"]').focus();
    }

    get hasPlan() {
        return Boolean(this.plan);
    }

    get isClosed() {
        return Boolean(this.plan?.closed);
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

    get closedText() {
        return `${Word('closedDay', this.words)}.`;
    }

    handleStretch(event) {
        const { roomId, start, end, assign } = event.currentTarget.dataset;
        this.dispatchEvent(new CustomEvent(assign === 'true' ? 'assigncover' : 'showcovers', { detail: { roomId, start, end } }));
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

function emptyLayout() {
    return { columns: [], under: '', hourLabels: [], hourLines: [], gridStyle: '', bodyStyle: '' };
}

/** Everything the template draws, from the inputs. */
function layOut({ plan, rooms, words, covers }) {
    if (!plan) return emptyLayout();
    const range = timeRange(plan);
    const byId = new Map((rooms ?? []).map((r) => [r.id, r]));
    const columns = plan.rooms
        .map((planned) => ({ planned, room: byId.get(planned.roomId) ?? { id: planned.roomId } }))
        .map(({ planned, room }) => ({ planned, room, name: room.name?.trim() || NO_NAME }))
        .sort((a, b) => (a.room.displayOrder ?? 0) - (b.room.displayOrder ?? 0) || byName(a.name, b.name))
        .map(({ planned, room, name }) => ({ id: room.id, name, ...coverageColumn({ planned, room, roomName: name, range, words, covers: (covers ?? []).filter((c) => c.roomId === planned.roomId) }) }))
        .map((column) => ({ ...column, listLabel: `${column.name}, ${column.needs}` }));
    // Fixed widths keep the header's columns exactly over the body's.
    const gridStyle = `grid-template-columns:${GUTTER_PX}px repeat(${columns.length}, ${COLUMN_PX}px)`;
    const marks = hourMarks(range);
    const under = columns.filter((c) => c.segments.some((s) => s.actionable)).length;
    const roomsWord = word(under === 1 ? 'room' : 'rooms', words);
    return {
        columns,
        under: under ? `Go to the ${under} ${roomsWord} ${word('under', words)}` : '',
        hourLabels: marks.labels,
        hourLines: marks.lines,
        gridStyle,
        bodyStyle: `${gridStyle};height:${(range.end - range.start) * PX_PER_MINUTE}px`
    };
}
