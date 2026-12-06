import { toMinutes } from 'c/coverageRules';
import { word, Word } from 'c/kvellWords';

/**
 * Laying out one room's day as a column, like a spreadsheet, showing only what a decision needs
 * (D61): who is in the room, and when it is short. Each of the room's own teachers keeps their own
 * lane all day: white while in the room, grey shading while away (break, planning time, absent,
 * elsewhere; D63), with the why on hover and for screen readers, never an absence reason (D25).
 * Teachers covering in show while they are here, tinted blue. Problems are bands of blue shade with
 * a pattern across the room (D62): under, no lead, or a need that can't be worked out, in words only
 * on the band's edge handle and for screen readers. The band lets the pointer through to the teachers
 * under it; its handle opens Assign cover for under and no lead.
 *
 * Plain functions over the rules' plan, no Salesforce code. The daily view draws one column per
 * room; the room and teacher views reuse them. Also the shared way time is shown and read aloud.
 */

export const PX_PER_MINUTE = 1.5;
export const NO_NAME = '(no name)';
export const LANE_MIN_PX = 96; // a lane wide enough for a two-line name
const DEFAULT_HOURS = { open: '07:00', close: '18:00' };
const STEP = 5;
const SHORT_ITEM_PX = 24; // shorter than this, an item's name is left to hover and screen readers

/**
 * The span of the day to draw, in minutes, on whole hours: opening hours, stretched to show any
 * teacher working outside them (allowed, D39). Absences don't stretch it: a whole-day absence runs
 * midnight to midnight.
 */
export function timeRange(plan) {
    const hours = plan?.hours ?? DEFAULT_HOURS;
    let start = toMinutes(hours.open);
    let end = toMinutes(hours.close);
    for (const t of plan?.teachers ?? []) {
        for (const s of t.segments) {
            if (s.place !== 'absent') {
                start = Math.min(start, toMinutes(s.start));
                end = Math.max(end, toMinutes(s.end));
            }
        }
    }
    return { start: Math.floor(start / 60) * 60, end: Math.ceil(end / 60) * 60 };
}

/** The time gutter's labels ("7 AM") and the faint lines across the grid at each hour and half hour (D56). */
export function hourMarks(range) {
    const labels = [];
    const lines = [];
    for (let m = range.start; m < range.end; m += 30) {
        const top = `top:${(m - range.start) * PX_PER_MINUTE}px`;
        if (m % 60 === 0) labels.push({ key: `h${m}`, label: hourLabel(m), style: top });
        if (m > range.start) lines.push({ key: `l${m}`, className: m % 60 === 0 ? 'line line_hour' : 'line line_half', style: top });
    }
    return { labels, lines };
}

/**
 * What happened today across the center, for the summary above the grid. Teachers absent counts only
 * those scheduled to work today; teachers covering counts those in a room by a cover at some point.
 */
export function daySummary(plan) {
    return {
        roomsUnder: plan.rooms.filter((r) => r.under.length > 0).length,
        roomsNoLead: plan.rooms.filter((r) => r.noLead.length > 0).length,
        roomsUnknown: plan.rooms.filter((r) => r.required.some((q) => q.need === null)).length,
        teachersAbsent: plan.teachers.filter((t) => t.scheduled && t.segments.some((s) => s.place === 'absent')).length,
        teachersCovering: plan.teachers.filter((t) => t.segments.some((s) => s.coverId)).length
    };
}

/** True when a room has something a person should look at today: under, no lead, or an unknown need. */
export function needsAttention(planned) {
    return planned.under.length > 0 || planned.noLead.length > 0 || planned.required.some((q) => q.need === null);
}

/**
 * One room's column for the day.
 * plan: from planDay; planned: that room's entry in plan.rooms; room: its record; roomsById and
 * teachersById: Maps of records; range: from timeRange(plan).
 * Returns { lanes, needs, laneNames, items, bands }, ready for a template.
 */
export function roomColumn({ plan, planned, room, roomsById, teachersById, range, words }) {
    const roomName = nameOf(room);
    const members = membersOf(plan, planned.roomId, teachersById);
    return {
        lanes: Math.max(1, members.length),
        needs: needsOf(planned, words),
        laneNames: members.map((m) => ({ key: m.teacherId, name: nameOf(teachersById.get(m.teacherId)), role: roleOf(teachersById.get(m.teacherId), words) })),
        items: itemsOf(members, planned, roomsById, teachersById, range, words),
        bands: bandsOf(planned, roomName, range, words)
    };
}

/** What the room needs, as a decision needs it: "Needs 2", "Needs 1 to 2", "Needs ?", or closed. */
function needsOf(planned, words) {
    if (!planned.hours) return 'Closed today';
    if (planned.required.some((r) => r.need === null)) return 'Needs ?';
    const values = [...new Set(planned.required.map((r) => r.need).filter((n) => n > 0))];
    if (values.length === 0) return `Needs no ${word('teachers', words)}`;
    const min = Math.min(...values);
    const max = Math.max(...values);
    return min === max ? `Needs ${max}` : `Needs ${min} to ${max}`;
}

// ---------- the lanes ----------

/** The room's own teachers (home room here), lead first, then by name; then anyone else placed here. */
function membersOf(plan, roomId, teachersById) {
    const here = (s) => (s.place === 'room' && s.roomId === roomId) || (s.place === 'conflict' && s.roomIds?.includes(roomId));
    const members = plan.teachers
        .filter((t) => t.homeRoomId === roomId || t.segments.some(here))
        .map((t) => ({ ...t, home: t.homeRoomId === roomId, first: Math.min(...t.segments.filter(here).map((s) => toMinutes(s.start))), here }));
    const name = (m) => nameOf(teachersById.get(m.teacherId));
    const lead = (m) => (teachersById.get(m.teacherId)?.role === 'lead' ? 0 : 1);
    return members.sort((a, b) =>
        Number(b.home) - Number(a.home) || (a.home ? lead(a) - lead(b) : a.first - b.first) || name(a).localeCompare(name(b)) || a.teacherId.localeCompare(b.teacherId)
    );
}

function itemsOf(members, planned, roomsById, teachersById, range, words) {
    const items = [];
    // Within the room's open hours, a room teacher's time with no stretch at all is "not scheduled".
    const open = planned.hours ? Math.max(toMinutes(planned.hours.open), range.start) : range.end;
    const close = planned.hours ? Math.min(toMinutes(planned.hours.close), range.end) : range.end;
    members.forEach((m, lane) => {
        const teacher = teachersById.get(m.teacherId);
        const name = nameOf(teacher);
        const add = (key, from, to, what) => {
            const height = (to - from) * PX_PER_MINUTE;
            const ariaLabel = `${name}: ${what.spoken}, ${spoken(toClock(from), toClock(to))}`;
            const named = ['here', 'cover', 'conflict'].includes(what.kind) && height >= SHORT_ITEM_PX;
            items.push({
                key,
                teacherId: m.teacherId,
                label: named ? name : '',
                ariaLabel,
                title: ariaLabel,
                className: `item item_${what.kind}`,
                style: `top:${(from - range.start) * PX_PER_MINUTE}px;height:${height}px;left:${(lane * 100) / members.length}%;width:${100 / members.length}%`
            });
        };
        const off = { kind: 'away', spoken: 'not scheduled' };
        let covered = open;
        for (const s of m.segments) {
            const isHere = m.here(s);
            if (!isHere && !m.home) continue;
            const from = Math.max(toMinutes(s.start), range.start);
            const to = Math.min(toMinutes(s.end), range.end);
            if (to <= from) continue;
            if (m.home && Math.min(from, close) > covered) add(`${m.teacherId}-off-${covered}`, covered, Math.min(from, close), off);
            covered = Math.max(covered, to);
            add(`${m.teacherId}-${s.start}-${s.place}`, from, to, describe(s, isHere, roomsById, teacher, words));
        }
        if (m.home && covered < close) add(`${m.teacherId}-off-${covered}`, covered, close, off);
    });
    return items;
}

/** What one stretch of a teacher's day is, in the center's words, for hover and screen readers. */
function describe(s, isHere, roomsById, teacher, words) {
    const role = roleOf(teacher, words);
    const roomName = (id) => nameOf(roomsById.get(id));
    if (s.place === 'conflict') {
        return { kind: isHere ? 'conflict' : 'away', spoken: `double-booked in ${s.roomIds.map(roomName).join(' and ')}, counted in neither` };
    }
    if (isHere) {
        if (s.coverId) return { kind: 'cover', spoken: `${word('covering', words)} here` };
        return { kind: 'here', spoken: role ? `${role.toLowerCase()}, here` : 'here' };
    }
    if (s.place === 'break') return { kind: 'away', spoken: `on ${word('break', words)}` };
    if (s.place === 'planning') return { kind: 'away', spoken: word('planning', words) };
    if (s.place === 'absent') return { kind: 'away', spoken: word('absent', words) };
    if (s.place === 'onShift') return { kind: 'away', spoken: `on shift, not in a ${word('room', words)}` };
    return { kind: 'away', spoken: `${s.coverId ? word('covering', words) : 'in'} ${roomName(s.roomId)}` };
}

// ---------- problem bands ----------

/**
 * One band per unbroken stretch of the same kinds of problem, drawn at its own times. Its words
 * ("1 under", "up to 2 under" when the number changes within it, "No lead", "Need unknown") are
 * for hover and screen readers. A band with under or no lead opens Assign cover for that stretch.
 */
function bandsOf(planned, roomName, range, words) {
    const w = (k) => word(k, words);
    const slots = Math.max(0, (range.end - range.start) / STEP);
    const short = Array(slots).fill(0);
    const noLead = Array(slots).fill(false);
    const unknown = Array(slots).fill(false);
    const mark = (list, fn) => {
        for (const s of list) {
            const from = Math.max(0, (toMinutes(s.start) - range.start) / STEP);
            const to = Math.min(slots, (toMinutes(s.end) - range.start) / STEP);
            for (let i = from; i < to; i++) fn(i, s);
        }
    };
    mark(planned.under, (i, s) => (short[i] = s.short));
    mark(planned.noLead, (i) => (noLead[i] = true));
    mark(planned.required.filter((r) => r.need === null), (i) => (unknown[i] = true));
    const kinds = (k) => `${short[k] > 0}|${noLead[k]}|${unknown[k]}`;

    const bands = [];
    for (let i = 0; i < slots; ) {
        if (!short[i] && !noLead[i] && !unknown[i]) {
            i++;
            continue;
        }
        let j = i;
        while (j < slots && kinds(j) === kinds(i)) j++;
        const values = short.slice(i, j);
        const parts = [];
        if (unknown[i]) parts.push(`Need unknown: the ${planned.children === null ? 'child count' : w('ratio')} can't be worked out`);
        if (short[i]) {
            const max = Math.max(...values);
            parts.push(values.every((v) => v === max) ? `${max} ${w('under')}` : `up to ${max} ${w('under')}`);
        }
        if (noLead[i]) parts.push(`No ${w('lead')}`);
        const start = toClock(range.start + i * STEP);
        const end = toClock(range.start + j * STEP);
        const actionable = short[i] > 0 || noLead[i];
        const kind = [short[i] ? 'band_under' : '', noLead[i] ? 'band_nolead' : '', !actionable ? 'band_unknown' : ''].filter(Boolean).join(' ');
        const words_ = `${roomName}: ${parts.join(', ')}, ${spoken(start, end)}.`;
        bands.push({
            key: `band-${start}`,
            start,
            end,
            actionable,
            ariaLabel: actionable ? `${words_} Assign ${w('cover')}.` : words_,
            title: words_,
            className: `band ${kind}`,
            handleClassName: `band-handle kv-focus ${kind}`,
            style: `top:${i * STEP * PX_PER_MINUTE}px;height:${(j - i) * STEP * PX_PER_MINUTE}px`,
            // The handle at the band's edge is what's chosen, at least 24px tall to be easy to hit.
            handleStyle: `top:${i * STEP * PX_PER_MINUTE}px;height:${Math.max((j - i) * STEP * PX_PER_MINUTE, 24)}px`
        });
        i = j;
    }
    return bands;
}

// ---------- names and time ----------

function nameOf(record) {
    return record?.name?.trim() || NO_NAME;
}

function roleOf(teacher, words) {
    const role = teacher?.role;
    return ['lead', 'assistant', 'float'].includes(role) ? Word(role, words) : '';
}

function toClock(minutes) {
    return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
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
