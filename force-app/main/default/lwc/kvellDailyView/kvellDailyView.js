import { LightningElement, api } from 'lwc';
import { toMinutes } from 'c/coverageRules';
import { word, Word } from 'c/kvellWords';

const PX_PER_MINUTE = 1.2;
const DEFAULT_HOURS = { open: '07:00', close: '18:00' };
const NO_NAME = '(no name)';
const UNDER_MIN_PX = 24; // keep in step with .staff_under min-height
const LABEL_MIN_PX = 14; // the least height a 0.75rem label can be read in
const byName = new Intl.Collator('en', { numeric: true }).compare;

/**
 * The daily view (D42): one day, every room. Time runs down the left, rooms across the top (D31);
 * with many rooms the grid scrolls sideways instead of wrapping. It only shows what the coverage
 * rules worked out (`plan` from coverageRules.planDay); it decides nothing itself and never
 * suggests anyone (D23).
 *
 * Events: `assigncover` { roomId, start, end } when an "under" stretch is chosen;
 *         `openteacher` { teacherId } when a teacher is chosen.
 */
export default class KvellDailyView extends LightningElement {
    @api plan;
    @api rooms = [];
    @api teachers = [];
    @api words;

    showLegend = false;

    get hasPlan() {
        return Boolean(this.plan);
    }

    get isClosed() {
        return Boolean(this.plan?.closed);
    }

    get hasNoRooms() {
        return !this.isClosed && (this.plan?.rooms?.length ?? 0) === 0;
    }

    get noRoomsText() {
        // planDay leaves out inactive rooms, so rooms that exist but are all inactive say so.
        return (this.rooms ?? []).length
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
            { key: 'under', symbol: '⚠', text: `${Word('under', this.words)}: fewer ${w('teachers')} than the ${w('ratio')} needs. Choose it to assign ${w('cover')}.` },
            { key: 'cover', symbol: '✓', text: `${Word('cover', this.words)}: placed in this ${w('room')} for the day` },
            { key: 'lead', symbol: '◇', text: `No ${w('lead')} present` },
            { key: 'double', symbol: '✕', text: `Double-booked: in two ${w('rooms')} at once, so counted in neither` }
        ];
    }

    get range() {
        const hours = this.plan?.hours ?? DEFAULT_HOURS;
        let start = toMinutes(hours.open);
        let end = toMinutes(hours.close);
        // Time outside opening hours is allowed (D39), so the grid stretches to show it.
        for (const t of this.plan?.teachers ?? []) {
            for (const s of t.segments) {
                if (s.place === 'room' || s.place === 'conflict') {
                    start = Math.min(start, toMinutes(s.start));
                    end = Math.max(end, toMinutes(s.end));
                }
            }
        }
        return { start: Math.floor(start / 60) * 60, end: Math.ceil(end / 60) * 60 };
    }

    get gridStyle() {
        const count = Math.max(1, this.plan?.rooms.length ?? 1);
        return `grid-template-columns:64px repeat(${count}, minmax(240px, 1fr))`;
    }

    get bodyStyle() {
        const { start, end } = this.range;
        return `${this.gridStyle};height:${(end - start) * PX_PER_MINUTE}px`;
    }

    get hourLabels() {
        const { start, end } = this.range;
        const labels = [];
        for (let m = start; m < end; m += 60) {
            labels.push({ key: `h${m}`, label: hourLabel(m), style: `top:${(m - start) * PX_PER_MINUTE}px` });
        }
        return labels;
    }

    get columns() {
        if (!this.plan) return [];
        const byId = new Map((this.rooms ?? []).map((r) => [r.id, r]));
        const teachers = new Map((this.teachers ?? []).map((t) => [t.id, t]));
        const shown = shownNames(this.plan, teachers);
        return this.plan.rooms
            .map((planned) => ({ planned, room: byId.get(planned.roomId) ?? { id: planned.roomId } }))
            .map(({ planned, room }) => ({ planned, room, name: room.name?.trim() || NO_NAME }))
            .sort((a, b) => (a.room.displayOrder ?? 0) - (b.room.displayOrder ?? 0) || byName(a.name, b.name))
            .map(({ planned, room, name }) => ({
                id: room.id,
                name,
                needs: this.needsLabel(planned),
                blocks: this.blocksFor(room.id, teachers, shown),
                staffing: this.staffingFor(planned, name),
                leadMarks: this.leadMarksFor(planned, name)
            }));
    }

    needsLabel(planned) {
        if (!planned.hours) return Word('closedDay', this.words);
        const needs = [...new Set(planned.required.map((r) => r.need).filter((n) => n !== 0))];
        if (needs.includes(null)) return `⚠ ${this.unknownWhat(planned)} unknown`;
        if (needs.length === 0) return 'needs 0';
        const min = Math.min(...needs);
        const max = Math.max(...needs);
        return min === max ? `needs ${max}` : `needs ${min} to ${max}`;
    }

    /** Why a room's need can't be worked out: its child count, or its ratio (no usable age group). */
    unknownWhat(planned) {
        return planned.children === null ? 'Child count' : Word('ratio', this.words);
    }

    blocksFor(roomId, teachers, shownName) {
        const segments = [];
        for (const t of this.plan.teachers) {
            for (const s of t.segments) {
                const here = (s.place === 'room' && s.roomId === roomId) || (s.place === 'conflict' && s.roomIds?.includes(roomId));
                if (here) segments.push({ ...s, teacherId: t.teacherId, from: toMinutes(s.start), to: toMinutes(s.end) });
            }
        }
        segments.sort((a, b) => a.from - b.from || a.teacherId.localeCompare(b.teacherId));
        assignLanes(segments);
        return segments.map((s) => {
            const teacher = teachers.get(s.teacherId);
            const name = nameOf(teachers, s.teacherId);
            const shown = shownName.get(s.teacherId);
            const isCover = Boolean(s.coverId);
            const isConflict = s.place === 'conflict';
            const lead = teacher?.role === 'lead' ? ` (${word('lead', this.words)})` : '';
            const mark = isConflict ? '✕ ' : isCover ? '✓ ' : '';
            const note = isConflict ? ', double-booked' : isCover ? `, ${word('covering', this.words)}` : '';
            return {
                key: `${s.teacherId}-${s.start}-${s.coverId ?? s.place}`,
                teacherId: s.teacherId,
                label: `${mark}${shown}`,
                title: name,
                ariaLabel: `${name}${lead}, ${spoken(s.start, s.end)}${note}`,
                className: `block kv-card kv-focus${isCover ? ' block_cover' : ''}${isConflict ? ' block_conflict kv-alert' : ''}`,
                style: `${this.position(s.start, s.end)};left:${(s.lane * 100) / s.lanes}%;width:${100 / s.lanes}%`
            };
        });
    }

    staffingFor(planned, roomName) {
        const w = (k) => word(k, this.words);
        // Back-to-back under stretches become one target, so short stretches never stack.
        const merged = [];
        for (const s of planned.staffing ?? []) {
            const under = s.need !== null && s.have < s.need;
            const last = merged[merged.length - 1];
            if (under && last?.under && last.end === s.start) {
                last.end = s.end;
                last.parts.push(s);
            } else {
                merged.push({ ...s, under, parts: [s] });
            }
        }
        const range = this.range;
        let pushedTo = -Infinity; // where the last drawn "under" button really ends, in px
        return merged.map((s) => {
            const unknown = s.need === null;
            const need = unknown ? '?' : s.need;
            const text = `${s.have} of ${need}`;
            const mixed = s.parts.length > 1;
            const short = Math.max(...s.parts.map((p) => p.need - p.have));
            const minutes = toMinutes(s.end) - toMinutes(s.start);
            const when = spoken(s.start, s.end);
            let label = minutes >= 15 ? text : '';
            let ariaLabel = `${roomName}: ${text} ${w('teachers')}, ${when}.`;
            if (unknown) {
                label = minutes >= 15 ? `⚠ ${text}` : '⚠';
                ariaLabel = `${roomName}: ${s.have} ${w('teachers')}, ${when}. The ${this.unknownWhat(planned).toLowerCase()} can't be worked out.`;
            }
            if (s.under) {
                const empty = s.parts.filter((p) => p.have === 0 && p.need > 0);
                const nobody = empty.length ? ` No ${w('teachers')} ${empty.map((p) => spoken(p.start, p.end)).join(', ')}.` : '';
                label = `⚠ ${mixed ? `up to ${short} ${w('under')}` : text}`;
                ariaLabel = mixed
                    ? `${roomName}: up to ${short} ${w('under')}, ${when}.${nobody} Assign ${w('cover')}.`
                    : `${roomName}: ${text} ${w('teachers')}, ${short} ${w('under')}, ${when}. Assign ${w('cover')}.`;
            }
            const top = (toMinutes(s.start) - range.start) * PX_PER_MINUTE;
            const height = minutes * PX_PER_MINUTE;
            // A short "under" button is drawn taller than its stretch. The next label is pushed clear
            // of it (and dropped if too little is left to read); the next button starts below it.
            const overlap = Math.max(0, pushedTo - top);
            let style = this.position(s.start, s.end);
            if (s.under) {
                if (overlap) style = `top:${pushedTo}px;height:${Math.max(0, height - overlap)}px`;
                pushedTo = Math.max(top, pushedTo) + Math.max(height - overlap, UNDER_MIN_PX);
            } else if (overlap) {
                style += `;padding-top:${Math.min(height, overlap)}px`;
                if (height - overlap < LABEL_MIN_PX) label = '';
            }
            return {
                key: `staff-${s.start}`,
                start: s.start,
                end: s.end,
                under: s.under,
                label,
                ariaLabel,
                className: s.under ? 'staff staff_under kv-alert kv-focus' : unknown ? 'staff kv-alert' : 'staff kv-muted',
                style
            };
        });
    }

    leadMarksFor(planned, roomName) {
        return (planned.noLead ?? []).map((n) => ({
            key: `lead-${n.start}`,
            label: `${roomName}: no ${word('lead', this.words)}, ${spoken(n.start, n.end)}.`,
            style: this.position(n.start, n.end)
        }));
    }

    position(start, end) {
        const { start: rangeStart } = this.range;
        return `top:${(toMinutes(start) - rangeStart) * PX_PER_MINUTE}px;height:${(toMinutes(end) - toMinutes(start)) * PX_PER_MINUTE}px`;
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

/**
 * Side-by-side lanes, worked out per group of overlapping blocks: a short overlap in the morning
 * doesn't narrow the afternoon. Blocks that chain together all day (full-day teachers) share one
 * group, so a brief extra teacher there narrows the whole room's day.
 */
function assignLanes(segments) {
    let group = [];
    let groupEnd = -1;
    const close = () => {
        const lanes = Math.max(1, ...group.map((s) => s.lane + 1));
        for (const s of group) s.lanes = lanes;
        group = [];
    };
    for (const s of segments) {
        if (s.from >= groupEnd && group.length) close();
        const laneEnds = [];
        for (const g of group) laneEnds[g.lane] = Math.max(laneEnds[g.lane] ?? 0, g.to);
        let lane = laneEnds.findIndex((end) => end === undefined || end <= s.from);
        if (lane === -1) lane = laneEnds.length;
        s.lane = lane;
        group.push(s);
        groupEnd = Math.max(groupEnd, s.to);
    }
    if (group.length) close();
}

function nameOf(teachers, id) {
    return teachers.get(id)?.name?.trim() || NO_NAME;
}

/**
 * The name each teacher shows on today's grid: short ("Avery B.") unless another teacher anywhere
 * on the grid would read the same, in which case both keep their full names.
 */
function shownNames(plan, teachers) {
    const ids = plan.teachers.filter((t) => t.segments.some((s) => s.place === 'room' || s.place === 'conflict')).map((t) => t.teacherId);
    const fullByShort = new Map();
    for (const id of ids) {
        const short = shortName(nameOf(teachers, id));
        if (!fullByShort.has(short)) fullByShort.set(short, new Set());
        fullByShort.get(short).add(nameOf(teachers, id));
    }
    return new Map(ids.map((id) => {
        const full = nameOf(teachers, id);
        return [id, fullByShort.get(shortName(full)).size > 1 ? full : shortName(full)];
    }));
}

/** "Avery Brookfield" becomes "Avery B." so three teachers fit side by side; the full name is still read out. */
function shortName(name) {
    if (name === NO_NAME) return name;
    const parts = name.trim().split(/\s+/);
    // Array.from keeps an emoji or other two-part character whole.
    return parts.length > 1 ? `${parts[0]} ${Array.from(parts[parts.length - 1])[0]}.` : name;
}

/** "07:30" and "18:00" read aloud as "7:30 AM to 6:00 PM", the way the hour labels show time. */
function spoken(start, end) {
    return `${clock(start)} to ${clock(end)}`;
}

function clock(time) {
    const minutes = toMinutes(time);
    const h = Math.floor(minutes / 60);
    const suffix = h < 12 || h === 24 ? 'AM' : 'PM';
    const twelve = h % 12 === 0 ? 12 : h % 12;
    return `${twelve}:${String(minutes % 60).padStart(2, '0')} ${suffix}`;
}

function hourLabel(minutes) {
    const h = Math.floor(minutes / 60);
    const suffix = h < 12 || h === 24 ? 'AM' : 'PM';
    const twelve = h % 12 === 0 ? 12 : h % 12;
    return `${twelve} ${suffix}`;
}
