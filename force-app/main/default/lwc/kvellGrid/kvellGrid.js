import { toMinutes } from 'c/coverageRules';
import { word, Word } from 'c/kvellWords';

/**
 * Laying out one room's day as a column, like a spreadsheet: each teacher of the room keeps their
 * own lane all day, and everything on it says what it is in words (D55), so nothing needs a legend.
 * A room's own teachers show their breaks, planning time, time absent (never the reason, D25) and
 * time elsewhere; teachers covering in show while they are here. Problems (under, no lead, a need
 * that can't be worked out) sit in the alert lane at the right, in words.
 *
 * Plain functions over the rules' plan, no Salesforce code. The daily view draws one column per
 * room; the room and teacher views reuse them. Also the shared way time is shown and read aloud.
 */

export const PX_PER_MINUTE = 1.2;
export const NO_NAME = '(no name)';
export const LANE_MIN_PX = 96; // a lane wide enough for a two-line name
const DEFAULT_HOURS = { open: '07:00', close: '18:00' };
const ALERT_MIN_PX = 30; // keep in step with .alert min-height in kvellDailyView.css
const STEP = 5;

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

/** What happened today across the center, for the summary above the grid. */
export function daySummary(plan) {
    const coverIds = new Set();
    for (const t of plan.teachers) for (const s of t.segments) if (s.coverId) coverIds.add(s.coverId);
    return {
        roomsUnder: plan.rooms.filter((r) => r.under.length > 0).length,
        roomsNoLead: plan.rooms.filter((r) => r.noLead.length > 0).length,
        roomsUnknown: plan.rooms.filter((r) => r.required.some((q) => q.need === null)).length,
        teachersAbsent: plan.teachers.filter((t) => t.segments.some((s) => s.place === 'absent')).length,
        covers: coverIds.size
    };
}

/** True when a room has something a person should look at today: under, no lead, or an unknown need. */
export function needsAttention(planned) {
    return planned.under.length > 0 || planned.noLead.length > 0 || planned.required.some((q) => q.need === null);
}

/**
 * One room's column for the day.
 * plan: from planDay; planned: that room's entry in plan.rooms; room: its record; roomsById and
 * teachersById: Maps of records; ageGroups: the age group records; range: from timeRange(plan).
 * Returns { lanes, header: { details, needs, statuses, laneNames }, items, alerts }, ready for a template.
 */
export function roomColumn({ plan, planned, room, roomsById, teachersById, ageGroups, range, words }) {
    const roomName = nameOf(room);
    const members = membersOf(plan, planned.roomId, teachersById);
    return {
        lanes: Math.max(1, members.length),
        header: {
            details: detailsOf(planned, room, ageGroups, words),
            needs: needsOf(planned, room, words),
            statuses: statusesOf(planned, words),
            laneNames: members.map((m) => ({ key: m.teacherId, name: nameOf(teachersById.get(m.teacherId)), role: roleOf(teachersById.get(m.teacherId), words) }))
        },
        items: itemsOf(members, planned.roomId, roomsById, teachersById, range, words),
        alerts: alertsOf(planned, roomName, range, words)
    };
}

// ---------- the header ----------

function detailsOf(planned, room, ageGroups, words) {
    const children = planned.children === null ? 'Child count unknown' : `${planned.children} children`;
    const groups = (room?.ageGroupIds ?? []).map((id) => ageGroups.find((g) => g.id === id)).filter(Boolean);
    if (groups.length === 0) return `${children} · no ${word('ageGroup', words)}`;
    const ratio = (g) => {
        const nap = g.napChildrenPerTeacher && g.napChildrenPerTeacher !== g.childrenPerTeacher ? `, 1 to ${g.napChildrenPerTeacher} at ${word('nap', words)}` : '';
        return `${g.name?.trim() || NO_NAME}: 1 ${word('teacher', words)} to ${g.childrenPerTeacher}${nap}`;
    };
    return `${children} · ${groups.map(ratio).join('; ')}`;
}

function needsOf(planned, room, words) {
    if (!planned.hours) return '';
    const needs = planned.required.filter((r) => r.need !== null && r.need > 0);
    if (needs.length === 0) return planned.required.some((r) => r.need === null) ? '' : `Needs no ${word('teachers', words)}`;
    const values = [...new Set(needs.map((r) => r.need))];
    const max = Math.max(...values);
    const plural = (n) => `${n} ${word(n === 1 ? 'teacher' : 'teachers', words)}`;
    if (values.length === 1) return `Needs ${plural(max)}`;
    const atNap = room?.napStart ? needs.find((r) => toMinutes(r.start) <= toMinutes(room.napStart) && toMinutes(room.napStart) < toMinutes(r.end)) : null;
    return atNap && atNap.need !== max ? `Needs ${plural(max)}, ${atNap.need} at ${word('nap', words)}` : `Needs ${Math.min(...values)} to ${plural(max)}`;
}

function statusesOf(planned, words) {
    const w = (k) => word(k, words);
    if (!planned.hours) return [{ key: 'closed', text: `${Word('closedDay', words)}`, className: 'status kv-muted' }];
    const statuses = [];
    if (planned.required.some((r) => r.need === null)) {
        statuses.push({ key: 'unknown', text: `? Need unknown: ${planned.children === null ? 'the child count' : `the ${w('ratio')}`} can't be worked out`, className: 'status status_alert' });
    }
    const list = (stretches) => {
        const shown = stretches.slice(0, 2).map((s) => spoken(s.start, s.end)).join(', ');
        return stretches.length > 2 ? `${shown} and ${stretches.length - 2} more` : shown;
    };
    if (planned.under.length) statuses.push({ key: 'under', text: `⚠ ${Word('under', words)}: ${list(planned.under)}`, className: 'status status_alert' });
    if (planned.noLead.length) statuses.push({ key: 'lead', text: `⚠ No ${w('lead')}: ${list(planned.noLead)}`, className: 'status status_alert' });
    if (statuses.length === 0) statuses.push({ key: 'ok', text: '✓ Fully staffed all day', className: 'status kv-muted' });
    return statuses;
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

function itemsOf(members, roomId, roomsById, teachersById, range, words) {
    const items = [];
    members.forEach((m, lane) => {
        const teacher = teachersById.get(m.teacherId);
        const name = nameOf(teacher);
        for (const s of m.segments) {
            const isHere = m.here(s);
            if (!isHere && !m.home) continue;
            const from = Math.max(toMinutes(s.start), range.start);
            const to = Math.min(toMinutes(s.end), range.end);
            if (to <= from) continue;
            const what = describe(s, isHere, roomsById, teacher, words);
            items.push({
                key: `${m.teacherId}-${s.start}-${s.place}`,
                teacherId: m.teacherId,
                label: what.label,
                sub: what.sub,
                ariaLabel: `${name}: ${what.spoken}, ${spoken(s.start, s.end)}`,
                className: `item kv-focus item_${what.kind}`,
                style: `top:${(from - range.start) * PX_PER_MINUTE}px;height:${(to - from) * PX_PER_MINUTE}px;left:${(lane * 100) / members.length}%;width:${100 / members.length}%`
            });
        }
    });
    return items;
}

/** What one stretch of a teacher's day is, in the center's words. */
function describe(s, isHere, roomsById, teacher, words) {
    const name = nameOf(teacher);
    const role = roleOf(teacher, words);
    const roomName = (id) => nameOf(roomsById.get(id));
    if (s.place === 'conflict') {
        const where = s.roomIds.map(roomName).join(' and ');
        return { kind: 'conflict', label: name, sub: `Double-booked: ${where}`, spoken: `double-booked in ${where}, counted in neither` };
    }
    if (isHere) {
        if (s.coverId) return { kind: 'cover', label: name, sub: Word('covering', words), spoken: `${word('covering', words)} here` };
        return { kind: 'here', label: name, sub: role, spoken: role ? `${role.toLowerCase()}, here` : 'here' };
    }
    if (s.place === 'break') return { kind: 'break', label: Word('break', words), sub: '', spoken: `on ${word('break', words)}` };
    if (s.place === 'planning') return { kind: 'break', label: Word('planning', words), sub: '', spoken: word('planning', words) };
    if (s.place === 'absent') return { kind: 'absent', label: Word('absent', words), sub: '', spoken: word('absent', words) };
    if (s.place === 'onShift') return { kind: 'away', label: 'On shift', sub: `not in a ${word('room', words)}`, spoken: `on shift, not in a ${word('room', words)}` };
    // In another room: their usual place there, or covering it.
    const where = roomName(s.roomId);
    return s.coverId
        ? { kind: 'away', label: `${Word('covering', words)} ${where}`, sub: '', spoken: `${word('covering', words)} ${where}` }
        : { kind: 'away', label: `In ${where}`, sub: '', spoken: `in ${where}` };
}

// ---------- the alert lane ----------

/**
 * Problems in words, one target per unbroken stretch: "1 under", "up to 2 under", "No lead",
 * "No lead at times", "? Need unknown". A stretch with under or no lead opens Assign cover.
 */
function alertsOf(planned, roomName, range, words) {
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

    const alerts = [];
    let pushedTo = -Infinity;
    for (let i = 0; i < slots; ) {
        if (!short[i] && !noLead[i] && !unknown[i]) {
            i++;
            continue;
        }
        let j = i;
        while (j < slots && (short[j] || noLead[j] || unknown[j])) j++;
        const range5 = short.slice(i, j);
        const leads = noLead.slice(i, j);
        const shortValues = range5.filter(Boolean);
        const parts = [];
        if (unknown.slice(i, j).some(Boolean)) parts.push('? Need unknown');
        if (shortValues.length) {
            const max = Math.max(...shortValues);
            const uniform = shortValues.length === range5.length && shortValues.every((v) => v === max);
            parts.push(uniform ? `${max} ${w('under')}` : `up to ${max} ${w('under')}`);
        }
        if (leads.some(Boolean)) parts.push(leads.every(Boolean) ? `No ${w('lead')}` : `No ${w('lead')} at times`);
        const start = toClock(range.start + i * STEP);
        const end = toClock(range.start + j * STEP);
        const actionable = shortValues.length > 0 || leads.some(Boolean);
        const text = `${actionable ? '⚠ ' : ''}${parts.join(' · ')}`;
        const top = i * STEP * PX_PER_MINUTE;
        const height = (j - i) * STEP * PX_PER_MINUTE;
        // A short stretch is drawn taller than itself so its words fit; the next one starts below it.
        const shownTop = Math.max(top, pushedTo);
        pushedTo = shownTop + Math.max(height - (shownTop - top), ALERT_MIN_PX);
        alerts.push({
            key: `alert-${start}`,
            start,
            end,
            actionable,
            text,
            ariaLabel: `${roomName}: ${parts.join(', ').replace('? ', '')}, ${spoken(start, end)}.${actionable ? ` Assign ${w('cover')}.` : ''}`,
            className: actionable ? 'alert kv-alert kv-focus' : 'alert kv-alert',
            style: `top:${shownTop}px;height:${Math.max(0, height - (shownTop - top))}px`
        });
        i = j;
    }
    return alerts;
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
