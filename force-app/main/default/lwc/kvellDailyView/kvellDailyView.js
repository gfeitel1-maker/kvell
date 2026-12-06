import { LightningElement, api } from 'lwc';
import { word, Word } from 'c/kvellWords';
import { PX_PER_MINUTE, NO_NAME, LANE_MIN_PX, timeRange, hourMarks, roomColumn } from 'c/kvellGrid';

const byName = new Intl.Collator('en', { numeric: true }).compare;

/**
 * The daily view (D42): one day, every room, showing what a decision needs and letting the admin
 * make it (D61). Time runs down the left, rooms across the top (D31), with faint lines at each hour
 * and half hour like a spreadsheet (D56); with many rooms the grid scrolls sideways. Who is where
 * and when a room is short are shown by shading and colour (D62, D63); their words are on hover and
 * for screen readers. The day's counts and lists live on the round-up home (D64). It only shows what
 * the coverage rules worked out (`plan` from planDay) and never suggests anyone (D23). Each room's
 * column is laid out by kvellGrid, once whenever an input changes, not on every render.
 *
 * Events: `assigncover` { roomId, start, end } when a band for under or no lead is chosen.
 */
export default class KvellDailyView extends LightningElement {
    layout = emptyLayout();
    input = { plan: undefined, rooms: [], teachers: [], words: undefined };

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
    get teachers() {
        return this.input.teachers;
    }
    set teachers(value) {
        this.change('teachers', value);
    }

    @api
    get words() {
        return this.input.words;
    }
    set words(value) {
        this.change('words', value);
    }

    /** A room to bring into view, chosen on the home (D64). */
    @api focusRoom;

    change(key, value) {
        this.input = { ...this.input, [key]: value };
        this.layout = layOut(this.input);
    }

    renderedCallback() {
        if (!this.focusRoom || this.focusRoom === this.scrolledTo) return;
        const column = this.template.querySelector(`.column[data-room-id="${this.focusRoom}"]`);
        const scroller = this.template.querySelector('.scroller');
        if (!column || !scroller) return;
        this.scrolledTo = this.focusRoom;
        scroller.scrollLeft = Math.max(0, column.offsetLeft - 64);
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

    handleBand(event) {
        const { roomId, start, end } = event.currentTarget.dataset;
        this.dispatchEvent(new CustomEvent('assigncover', { detail: { roomId, start, end } }));
    }
}

function emptyLayout() {
    return { columns: [], hourLabels: [], hourLines: [], gridStyle: '', bodyStyle: '' };
}

/** Everything the template draws, from the inputs. */
function layOut({ plan, rooms, teachers, words }) {
    if (!plan) return emptyLayout();
    const range = timeRange(plan);
    const byId = new Map((rooms ?? []).map((r) => [r.id, r]));
    const teachersById = new Map((teachers ?? []).map((t) => [t.id, t]));
    const columns = plan.rooms
        .map((planned) => ({ planned, room: byId.get(planned.roomId) ?? { id: planned.roomId } }))
        .map(({ planned, room }) => ({ planned, room, name: room.name?.trim() || NO_NAME }))
        .sort((a, b) => (a.room.displayOrder ?? 0) - (b.room.displayOrder ?? 0) || byName(a.name, b.name))
        .map(({ planned, room, name }) => ({ id: room.id, name, ...roomColumn({ plan, planned, room, roomsById: byId, teachersById, range, words }) }))
        .map((c) => ({ ...c, laneStyle: `grid-template-columns:repeat(${c.lanes}, minmax(0, 1fr))` }));
    // Each room is wide enough for its teachers side by side, so names never break mid-word. Fixed
    // widths keep the header's columns exactly over the body's.
    const gridStyle = `grid-template-columns:64px ${columns.map((c) => `${Math.max(2, c.lanes) * LANE_MIN_PX + 9}px`).join(' ')}`;
    const marks = hourMarks(range);
    return {
        columns,
        hourLabels: marks.labels,
        hourLines: marks.lines,
        gridStyle,
        bodyStyle: `${gridStyle};height:${(range.end - range.start) * PX_PER_MINUTE}px`
    };
}
