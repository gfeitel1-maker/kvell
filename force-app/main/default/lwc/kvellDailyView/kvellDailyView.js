import { LightningElement, api } from 'lwc';
import { word, Word } from 'c/kvellWords';
import { PX_PER_MINUTE, NO_NAME, timeRange, hourLabels, shownNames, roomColumn } from 'c/kvellGrid';

const byName = new Intl.Collator('en', { numeric: true }).compare;

/**
 * The daily view (D42): one day, every room. Time runs down the left, rooms across the top (D31);
 * with many rooms the grid scrolls sideways instead of wrapping. It only shows what the coverage
 * rules worked out (`plan` from coverageRules.planDay); it decides nothing itself and never
 * suggests anyone (D23). Each room's column is laid out by kvellGrid; the layout is worked out
 * once whenever an input changes, not on every render.
 *
 * Events: `assigncover` { roomId, start, end } when an "under" stretch is chosen;
 *         `openteacher` { teacherId } when a teacher is chosen.
 */
export default class KvellDailyView extends LightningElement {
    showLegend = false;
    layout = { columns: [], hourLabels: [], gridStyle: '', bodyStyle: '' };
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

    get legendLabel() {
        return this.showLegend ? 'Hide legend' : 'Legend';
    }

    get legendExpanded() {
        return String(this.showLegend);
    }

    get legendItems() {
        const w = (k) => word(k, this.words);
        return [
            { key: 'staffing', symbol: '2 of 2', text: `${Word('teachers', this.words)} present of those the ${w('ratio')} needs` },
            { key: 'under', symbol: '⚠', text: `${Word('under', this.words)}: fewer ${w('teachers')} than the ${w('ratio')} needs. Choose it to assign ${w('cover')}. Also marks a ${w('room')} whose need can't be worked out.` },
            { key: 'unknown', symbol: '?', text: `Can't be worked out: the child count or the ${w('ratio')} is missing or unusable` },
            { key: 'cover', symbol: '✓', text: `${Word('cover', this.words)}: placed in this ${w('room')} for the day` },
            { key: 'lead', symbol: '◇', text: `No ${w('lead')} present` },
            { key: 'double', symbol: '✕', text: `Double-booked: in two ${w('rooms')} at once, so counted in neither` }
        ];
    }

    toggleLegend() {
        this.showLegend = !this.showLegend;
    }

    handleKeydown(event) {
        if (event.key === 'Escape' && this.showLegend) {
            this.showLegend = false;
            this.template.querySelector('[data-legend-toggle]')?.focus();
        }
    }

    handleAlert(event) {
        const { roomId, start, end } = event.currentTarget.dataset;
        this.dispatchEvent(new CustomEvent('assigncover', { detail: { roomId, start, end } }));
    }

    handleTeacher(event) {
        this.dispatchEvent(new CustomEvent('openteacher', { detail: { teacherId: event.currentTarget.dataset.teacherId } }));
    }
}

/** Everything the template draws, from the four inputs. */
function layOut({ plan, rooms, teachers, words }) {
    if (!plan) return { columns: [], hourLabels: [], gridStyle: '', bodyStyle: '' };
    const range = timeRange(plan);
    const count = Math.max(1, plan.rooms.length);
    // Wide enough for three teachers side by side, so names never break mid-word.
    const gridStyle = `grid-template-columns:64px repeat(${count}, minmax(300px, 1fr))`;
    const byId = new Map((rooms ?? []).map((r) => [r.id, r]));
    const teachersById = new Map((teachers ?? []).map((t) => [t.id, t]));
    const names = shownNames(plan, teachersById);
    const columns = plan.rooms
        .map((planned) => ({ planned, room: byId.get(planned.roomId) ?? { id: planned.roomId } }))
        .map(({ planned, room }) => ({ planned, room, name: room.name?.trim() || NO_NAME }))
        .sort((a, b) => (a.room.displayOrder ?? 0) - (b.room.displayOrder ?? 0) || byName(a.name, b.name))
        .map(({ planned, room, name }) => ({
            id: room.id,
            name,
            ...roomColumn({ plan, planned, roomName: name, teachersById, names, range, words })
        }));
    return {
        columns,
        hourLabels: hourLabels(range),
        gridStyle,
        bodyStyle: `${gridStyle};height:${(range.end - range.start) * PX_PER_MINUTE}px`
    };
}
