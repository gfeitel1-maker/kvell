import { LightningElement, api } from 'lwc';
import { toMinutes } from 'c/coverageRules';
import { word, Word } from 'c/kvellWords';

const PX_PER_MINUTE = 1.2;
const DEFAULT_HOURS = { open: '07:00', close: '18:00' };
const NO_NAME = '(no name)';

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
        return this.plan.rooms
            .map((planned) => ({ planned, room: byId.get(planned.roomId) ?? { id: planned.roomId } }))
            .map(({ planned, room }) => ({ planned, room, name: room.name || NO_NAME }))
            .sort((a, b) => (a.room.displayOrder ?? 0) - (b.room.displayOrder ?? 0) || a.name.localeCompare(b.name))
            .map(({ planned, room, name }) => ({
                id: room.id,
                name,
                needs: this.needsLabel(planned),
                blocks: this.blocksFor(room.id, teachers),
                staffing: this.staffingFor(planned, name),
                leadMarks: this.leadMarksFor(planned, name)
            }));
    }

    needsLabel(planned) {
        if (!planned.hours) return Word('closedDay', this.words);
        const needs = [...new Set(planned.required.map((r) => r.need).filter((n) => n !== 0))];
        if (needs.includes(null)) return `${word('ageGroup', this.words)}?`;
        if (needs.length === 0) return 'needs 0';
        const min = Math.min(...needs);
        const max = Math.max(...needs);
        return min === max ? `needs ${max}` : `needs ${min} to ${max}`;
    }

    blocksFor(roomId, teachers) {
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
            const name = teacher?.name || NO_NAME;
            const isCover = Boolean(s.coverId);
            const isConflict = s.place === 'conflict';
            const lead = teacher?.role === 'lead' ? ` (${word('lead', this.words)})` : '';
            const mark = isConflict ? '✕ ' : isCover ? '✓ ' : '';
            const note = isConflict ? ', double-booked' : isCover ? `, ${word('covering', this.words)}` : '';
            return {
                key: `${s.teacherId}-${s.start}-${s.coverId ?? s.place}`,
                teacherId: s.teacherId,
                label: `${mark}${shortName(name)}`,
                title: name,
                ariaLabel: `${name}${lead}, ${s.start} to ${s.end}${note}`,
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
        return merged.map((s) => {
            const need = s.need === null ? '?' : s.need;
            const text = `${s.have} of ${need}`;
            const mixed = s.parts.length > 1;
            const short = Math.max(...s.parts.map((p) => p.need - p.have));
            const minutes = toMinutes(s.end) - toMinutes(s.start);
            let label = minutes >= 15 ? text : '';
            let ariaLabel = `${roomName}: ${text} ${w('teachers')}, ${s.start} to ${s.end}.`;
            if (s.under) {
                label = `⚠ ${mixed ? `up to ${short} ${w('under')}` : text}`;
                ariaLabel = mixed
                    ? `${roomName}: up to ${short} ${w('under')}, ${s.start} to ${s.end}. Assign ${w('cover')}.`
                    : `${roomName}: ${text} ${w('teachers')}, ${short} ${w('under')}, ${s.start} to ${s.end}. Assign ${w('cover')}.`;
            }
            return {
                key: `staff-${s.start}`,
                start: s.start,
                end: s.end,
                under: s.under,
                label,
                ariaLabel,
                className: s.under ? 'staff staff_under kv-alert kv-focus' : 'staff kv-muted',
                style: this.position(s.start, s.end)
            };
        });
    }

    leadMarksFor(planned, roomName) {
        return planned.noLead.map((n) => ({
            key: `lead-${n.start}`,
            label: `${roomName}: no ${word('lead', this.words)} from ${n.start} to ${n.end}.`,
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

    handleAlert(event) {
        const { roomId, start, end } = event.currentTarget.dataset;
        this.dispatchEvent(new CustomEvent('assigncover', { detail: { roomId, start, end } }));
    }

    handleTeacher(event) {
        this.dispatchEvent(new CustomEvent('openteacher', { detail: { teacherId: event.currentTarget.dataset.teacherId } }));
    }
}

/** Side-by-side lanes, worked out per group of overlapping blocks, so one overlap doesn't narrow the whole day. */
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

/** "Avery Brookfield" becomes "Avery B." so three teachers fit side by side; the full name is still read out. */
function shortName(name) {
    if (name === NO_NAME) return name;
    const parts = name.trim().split(/\s+/);
    return parts.length > 1 ? `${parts[0]} ${parts[parts.length - 1].charAt(0)}.` : name;
}

function hourLabel(minutes) {
    const h = Math.floor(minutes / 60);
    const suffix = h < 12 || h === 24 ? 'AM' : 'PM';
    const twelve = h % 12 === 0 ? 12 : h % 12;
    return `${twelve} ${suffix}`;
}
