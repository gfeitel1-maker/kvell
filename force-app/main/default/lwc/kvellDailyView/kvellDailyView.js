import { LightningElement, api } from 'lwc';
import { word, Word } from 'c/kvellWords';
import { PX_PER_MINUTE, NO_NAME, LANE_MIN_PX, timeRange, hourMarks, roomColumn, daySummary, needsAttention } from 'c/kvellGrid';

const byName = new Intl.Collator('en', { numeric: true }).compare;

/**
 * The daily view (D42): one day, every room. Time runs down the left, rooms across the top (D31),
 * with faint lines at each hour and half hour like a spreadsheet (D56); with many rooms the grid
 * scrolls sideways instead of wrapping. Every mark says what it is in words, so there is no legend
 * (D55). A summary above the grid counts the day's problems, and a filter shows only the rooms that
 * need attention. It only shows what the coverage rules worked out (`plan` from planDay); it decides
 * nothing itself and never suggests anyone (D23). Each room's column is laid out by kvellGrid,
 * once whenever an input changes, not on every render.
 *
 * Events: `assigncover` { roomId, start, end } when a problem stretch is chosen;
 *         `openteacher` { teacherId } when a teacher is chosen.
 */
export default class KvellDailyView extends LightningElement {
    onlyAttention = false;
    layout = emptyLayout();
    input = { plan: undefined, rooms: [], teachers: [], ageGroups: [], words: undefined, onlyAttention: false };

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
    get ageGroups() {
        return this.input.ageGroups;
    }
    set ageGroups(value) {
        this.change('ageGroups', value);
    }

    @api
    get words() {
        return this.input.words;
    }
    set words(value) {
        this.change('words', value);
    }

    change(key, value) {
        this.input = { ...this.input, [key]: value };
        this.layout = layOut(this.input);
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

    get filterPressed() {
        return String(this.onlyAttention);
    }

    get filterLabel() {
        return `Only ${word('rooms', this.words)} that need attention`;
    }

    get allClearText() {
        return `Every ${word('room', this.words)} is fully staffed today.`;
    }

    toggleFilter() {
        this.onlyAttention = !this.onlyAttention;
        this.change('onlyAttention', this.onlyAttention);
    }

    handleAlert(event) {
        const { roomId, start, end } = event.currentTarget.dataset;
        this.dispatchEvent(new CustomEvent('assigncover', { detail: { roomId, start, end } }));
    }

    handleTeacher(event) {
        this.dispatchEvent(new CustomEvent('openteacher', { detail: { teacherId: event.currentTarget.dataset.teacherId } }));
    }
}

function emptyLayout() {
    return { columns: [], hourLabels: [], hourLines: [], gridStyle: '', bodyStyle: '', summary: [], allClear: false };
}

/** Everything the template draws, from the inputs. */
function layOut({ plan, rooms, teachers, ageGroups, words, onlyAttention }) {
    if (!plan) return emptyLayout();
    const range = timeRange(plan);
    const byId = new Map((rooms ?? []).map((r) => [r.id, r]));
    const teachersById = new Map((teachers ?? []).map((t) => [t.id, t]));
    const columns = plan.rooms
        .filter((planned) => !onlyAttention || needsAttention(planned))
        .map((planned) => ({ planned, room: byId.get(planned.roomId) ?? { id: planned.roomId } }))
        .map(({ planned, room }) => ({ planned, room, name: room.name?.trim() || NO_NAME }))
        .sort((a, b) => (a.room.displayOrder ?? 0) - (b.room.displayOrder ?? 0) || byName(a.name, b.name))
        .map(({ planned, room, name }) => ({
            id: room.id,
            name,
            ...roomColumn({ plan, planned, room, roomsById: byId, teachersById, ageGroups: ageGroups ?? [], range, words })
        }))
        .map((c) => ({ ...c, laneStyle: `grid-template-columns:repeat(${c.lanes}, minmax(0, 1fr))` }));
    // Each room is wide enough for its teachers side by side, so names never break mid-word. Fixed
    // widths keep the header's columns exactly over the body's.
    const gridStyle = `grid-template-columns:64px ${columns.map((c) => `${Math.max(2, c.lanes) * LANE_MIN_PX + 122}px`).join(' ') || '1fr'}`;
    const marks = hourMarks(range);
    return {
        columns,
        hourLabels: marks.labels,
        hourLines: marks.lines,
        gridStyle,
        bodyStyle: `${gridStyle};height:${(range.end - range.start) * PX_PER_MINUTE}px`,
        summary: summaryOf(daySummary(plan), words),
        allClear: onlyAttention && columns.length === 0 && plan.rooms.length > 0
    };
}

/** The day in a line of counts; each says what it counts in words. */
function summaryOf(counts, words) {
    const w = (k) => word(k, words);
    const n = (count, one, many) => `${count} ${count === 1 ? one : many}`;
    const items = [
        { key: 'under', text: `${n(counts.roomsUnder, w('room'), w('rooms'))} ${w('under')} at some point`, alert: counts.roomsUnder > 0 },
        { key: 'lead', text: `${n(counts.roomsNoLead, w('room'), w('rooms'))} with no ${w('lead')} at some point`, alert: counts.roomsNoLead > 0 },
        { key: 'absent', text: `${n(counts.teachersAbsent, w('teacher'), w('teachers'))} ${w('absent')}`, alert: false },
        { key: 'cover', text: `${n(counts.covers, w('cover'), `${w('cover')}s`)} placed`, alert: false }
    ];
    if (counts.roomsUnknown) items.splice(2, 0, { key: 'unknown', text: `${n(counts.roomsUnknown, w('room'), w('rooms'))} whose need can't be worked out`, alert: true });
    return items.map((i) => ({ key: i.key, text: i.text, className: i.alert ? 'count count_alert' : 'count' }));
}
