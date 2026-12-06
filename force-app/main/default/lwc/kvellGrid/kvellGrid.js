import { toMinutes } from 'c/coverageRules';
import { word, Word } from 'c/kvellWords';

/**
 * Laying out one room's day as a column: where each teacher's block sits, the "have of need"
 * stretches beside it, and the no-lead marks. The daily view draws one of these per room; the room
 * and teacher views reuse them. Plain functions over the rules' plan, no Salesforce code.
 *
 * Also the shared way time is shown and read aloud (clock, spoken).
 */

export const PX_PER_MINUTE = 1.2;
export const NO_NAME = '(no name)';
const DEFAULT_HOURS = { open: '07:00', close: '18:00' };
const UNDER_MIN_PX = 24; // keep in step with .staff_under min-height in kvellDailyView.css
const LABEL_MIN_PX = 14; // the least height a 0.75rem label can be read in

/**
 * The span of the day to draw, in minutes, on whole hours: opening hours, stretched to show any
 * teacher placed outside them (allowed, D39).
 */
export function timeRange(plan) {
    const hours = plan?.hours ?? DEFAULT_HOURS;
    let start = toMinutes(hours.open);
    let end = toMinutes(hours.close);
    for (const t of plan?.teachers ?? []) {
        for (const s of t.segments) {
            if (s.place === 'room' || s.place === 'conflict') {
                start = Math.min(start, toMinutes(s.start));
                end = Math.max(end, toMinutes(s.end));
            }
        }
    }
    return { start: Math.floor(start / 60) * 60, end: Math.ceil(end / 60) * 60 };
}

/** "7 AM", "8 AM" ... down the time gutter. */
export function hourLabels(range) {
    const labels = [];
    for (let m = range.start; m < range.end; m += 60) {
        labels.push({ key: `h${m}`, label: hourLabel(m), style: `top:${(m - range.start) * PX_PER_MINUTE}px` });
    }
    return labels;
}

/**
 * One room's column for the day.
 * plan: from planDay; planned: that room's entry in plan.rooms; roomName: as shown;
 * teachersById: Map of teacher records; names: from shownNames(plan, teachersById);
 * range: from timeRange(plan); words: the center's words.
 * Returns { needs, blocks, staffing, leadMarks }, ready for a template.
 */
export function roomColumn({ plan, planned, roomName, teachersById, names, range, words }) {
    const at = (start, end) => position(range, start, end);
    return {
        needs: needsLabel(planned, words),
        blocks: blocksFor(plan, planned.roomId, teachersById, names, words, at),
        staffing: staffingFor(planned, roomName, words, range, at),
        leadMarks: (planned.noLead ?? []).map((n) => ({
            key: `lead-${n.start}`,
            label: `${roomName}: no ${word('lead', words)}, ${spoken(n.start, n.end)}.`,
            style: at(n.start, n.end)
        }))
    };
}

function position(range, start, end) {
    return `top:${(toMinutes(start) - range.start) * PX_PER_MINUTE}px;height:${(toMinutes(end) - toMinutes(start)) * PX_PER_MINUTE}px`;
}

function needsLabel(planned, words) {
    if (!planned.hours) return Word('closedDay', words);
    const needs = [...new Set(planned.required.map((r) => r.need).filter((n) => n !== 0))];
    if (needs.includes(null)) return `⚠ ${unknownWhat(planned, words)} unknown`;
    if (needs.length === 0) return 'needs 0';
    const min = Math.min(...needs);
    const max = Math.max(...needs);
    return min === max ? `needs ${max}` : `needs ${min} to ${max}`;
}

/** Why a room's need can't be worked out: its child count, or its ratio (no usable age group). */
function unknownWhat(planned, words) {
    return planned.children === null ? 'Child count' : Word('ratio', words);
}

function blocksFor(plan, roomId, teachers, names, words, at) {
    const segments = [];
    for (const t of plan.teachers) {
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
        const isCover = Boolean(s.coverId);
        const isConflict = s.place === 'conflict';
        const lead = teacher?.role === 'lead' ? ` (${word('lead', words)})` : '';
        const mark = isConflict ? '✕ ' : isCover ? '✓ ' : '';
        const note = isConflict ? ', double-booked' : isCover ? `, ${word('covering', words)}` : '';
        return {
            key: `${s.teacherId}-${s.start}-${s.coverId ?? s.place}`,
            teacherId: s.teacherId,
            label: `${mark}${names.get(s.teacherId)}`,
            title: name,
            ariaLabel: `${name}${lead}, ${spoken(s.start, s.end)}${note}`,
            className: `block kv-card kv-focus${isCover ? ' block_cover' : ''}${isConflict ? ' block_conflict kv-alert' : ''}`,
            style: `${at(s.start, s.end)};left:${(s.lane * 100) / s.lanes}%;width:${100 / s.lanes}%`
        };
    });
}

function staffingFor(planned, roomName, words, range, at) {
    const w = (k) => word(k, words);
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
            ariaLabel = `${roomName}: ${s.have} ${w('teachers')}, ${when}. The ${unknownWhat(planned, words).toLowerCase()} can't be worked out.`;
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
        let style = at(s.start, s.end);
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
export function shownNames(plan, teachers) {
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
export function spoken(start, end) {
    return `${clock(start)} to ${clock(end)}`;
}

/** "13:05" as "1:05 PM". */
export function clock(time) {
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
