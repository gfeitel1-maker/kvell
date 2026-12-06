import { toMinutes } from 'c/coverageRules';
import { word, Word } from 'c/kvellWords';

/**
 * Laying out the day grid, like a spreadsheet: one column per room showing only its coverage
 * through the day (D67), in the shared marks (D62): calm when fully staffed, striped when under,
 * a dashed edge when no lead is present, dots when the need can't be worked out, grey hatching
 * when closed. Each stretch shows its count ("2 of 2") where it fits (D70), with the rest on hover
 * and for screen readers; an under or no-lead stretch opens Assign cover, and a stretch with a cover
 * in it opens who is covering there, to remove one (ACT-18). Stretches before opening and after
 * closing are drawn but left out of what a screen reader says (hidden).
 *
 * Plain functions over the rules' plan, no Salesforce code. Also shared with the home: problem
 * stretches and their words, the day's counts, and how time is shown and read aloud.
 */

export const PX_PER_MINUTE = 1.5;
export const NO_NAME = '(no name)';
export const COLUMN_PX = 104; // a room's column: wide enough for its name on two lines
export const GUTTER_PX = 64; // the time down the left
const DEFAULT_HOURS = { open: '07:00', close: '18:00' };
const STEP = 5;
const LABEL_MIN_PX = 18; // a stretch shorter than this leaves its count to hover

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
 * One room's column for the day: what it needs, and its coverage as stretches of the same staffing.
 * planned: the room's entry in plan.rooms; roomName: as shown; range: from timeRange(plan); covers:
 * the room's cover records that day, whatever the rules made of them. A stretch is a button when it
 * opens Assign cover (actionable: under or no lead) or has a cover in it (hasCovers), to see who is
 * covering there and remove one (ACT-18). room: the room's record, for its nap window ("Needs 2, 1 at nap").
 * Returns { needs, segments }, ready for a template.
 */
export function coverageColumn({ planned, roomName, range, words, covers = [], room }) {
    const w = (k) => word(k, words);
    const at = (from, to) => `top:${(from - range.start) * PX_PER_MINUTE}px;height:${(to - from) * PX_PER_MINUTE}px`;
    const timed = covers.filter((c) => typeof c.start === 'string' && typeof c.end === 'string');
    const segments = [];
    const add = (from, to, kinds, said, actionable, count = '') => {
        const start = toClock(from);
        const end = toClock(to);
        const title = `${roomName}, ${spoken(start, end)}: ${said}.`;
        const hasCovers = timed.some((c) => toMinutes(c.start) < to && toMinutes(c.end) > from);
        const see = `see who is ${w('covering')}`;
        let ariaLabel = title;
        if (actionable && hasCovers) ariaLabel = `${title} Assign ${w('cover')}, or ${see}.`;
        else if (actionable) ariaLabel = `${title} Assign ${w('cover')}.`;
        else if (hasCovers) ariaLabel = `${title} ${see.charAt(0).toUpperCase()}${see.slice(1)}.`;
        segments.push({
            key: `seg-${start}`,
            start,
            end,
            actionable,
            hasCovers,
            button: actionable || hasCovers,
            // Not open yet, closed: drawn, but left out of what a screen reader goes through.
            hidden: kinds.includes('closed'),
            assign: String(actionable),
            label: (to - from) * PX_PER_MINUTE >= LABEL_MIN_PX ? count : '',
            className: `seg ${kinds.map((k) => `kv-mark-${k}`).join(' ')}${actionable || hasCovers ? ' kv-target kv-focus' : ''}`,
            style: at(from, to),
            title,
            ariaLabel
        });
    };
    if (!planned.hours) {
        add(range.start, range.end, ['closed'], 'closed today', false);
        return { needs: needsText(planned, words, room), segments };
    }
    const open = Math.max(toMinutes(planned.hours.open), range.start);
    const close = Math.min(toMinutes(planned.hours.close), range.end);
    if (open > range.start) add(range.start, open, ['closed'], 'not open yet', false);

    // Each five minutes: need, teachers present, and whether a lead is there.
    const slots = Math.max(0, (close - open) / STEP);
    const need = Array(slots).fill(0);
    const have = Array(slots).fill(0);
    const noLead = Array(slots).fill(false);
    const mark = (list, fn) => {
        for (const s of list) {
            const from = Math.max(0, (toMinutes(s.start) - open) / STEP);
            const to = Math.min(slots, (toMinutes(s.end) - open) / STEP);
            for (let i = from; i < to; i++) fn(i, s);
        }
    };
    mark(planned.staffing, (i, s) => {
        need[i] = s.need;
        have[i] = s.have;
    });
    mark(planned.noLead, (i) => (noLead[i] = true));
    const key = (i) => `${need[i]}|${have[i]}|${noLead[i]}`;
    for (let i = 0; i < slots; ) {
        let j = i;
        while (j < slots && key(j) === key(i)) j++;
        const n = need[i];
        const h = have[i];
        const kinds = [];
        const parts = [];
        if (n === null) {
            kinds.push('unknown');
            parts.push(`${h} ${w(h === 1 ? 'teacher' : 'teachers')}, need unknown: the ${planned.children === null ? 'child count' : w('ratio')} can't be worked out`);
        } else {
            parts.push(n === 0 && h === 0 ? 'no children, nobody needed' : `${h} of ${n} ${w(n === 1 ? 'teacher' : 'teachers')}`);
            if (h < n) {
                kinds.push('under');
                parts.push(`${n - h} ${w('under')}`);
            }
            if (noLead[i]) {
                kinds.push('nolead');
                parts.push(`no ${w('lead')}`);
            }
            if (!kinds.length) kinds.push(n === 0 && h === 0 ? 'empty' : 'ok');
        }
        const count = n === null ? `${h} of ?` : n === 0 && h === 0 ? '' : `${h} of ${n}`;
        add(open + i * STEP, open + j * STEP, kinds, parts.join(', '), kinds.includes('under') || kinds.includes('nolead'), count);
        i = j;
    }
    if (close < range.end) add(close, range.end, ['closed'], 'closed', false);
    return { needs: needsText(planned, words, room), segments };
}

/**
 * What the room needs, as a decision needs it: "Needs 2", "Needs 2, 1 at nap", "Needs ?", or closed.
 * "X to Y" is kept for ratios only. A room's child count holds all day, so its need changes only in
 * its nap window; should it change any other way, the most it needs is said ("Needs up to 3").
 */
export function needsText(planned, words, room) {
    if (!planned.hours) return 'Closed today';
    if (planned.required.some((r) => r.need === null)) return 'Needs ?';
    const needed = planned.required.filter((r) => r.need > 0);
    const values = [...new Set(needed.map((r) => r.need))];
    if (values.length === 0) return `Needs no ${word('teachers', words)}`;
    if (values.length === 1) return `Needs ${values[0]}`;
    const napping = (r) => Boolean(room?.napStart && room?.napEnd) && r.start >= room.napStart && r.start < room.napEnd;
    const day = [...new Set(needed.filter((r) => !napping(r)).map((r) => r.need))];
    const nap = [...new Set(needed.filter(napping).map((r) => r.need))];
    if (day.length === 1 && nap.length === 1) return `Needs ${day[0]}, ${nap[0]} at ${word('nap', words)}`;
    return `Needs up to ${Math.max(...values)}`;
}

/**
 * Which rooms of a sideways-scrolling grid are wholly in view: { first, last, count } (1-based), or
 * null when everything fits or the width isn't known yet. scrollLeft and width are the scroller's;
 * the time gutter (64px) stays put on the left.
 */
export function shownColumns({ scrollLeft, width, count }) {
    if (!width || !count) return null;
    const first = Math.min(count, Math.ceil(scrollLeft / COLUMN_PX) + 1);
    const last = Math.max(first, Math.min(count, Math.floor((scrollLeft + width - GUTTER_PX) / COLUMN_PX)));
    return first === 1 && last === count ? null : { first, last, count };
}

// ---------- problem bands ----------

/**
 * A room's problems as unbroken stretches of the same kinds of problem, within `range` (minutes):
 * [{ start, end, short, uniform, noLead, unknown, have, need }], where short is the most under in
 * the stretch and uniform says whether it stays that number throughout; have and need are the
 * teachers present and needed when they hold through the stretch, else null. Shared by the grid's bands and the
 * home's tracks, so both split and word problems the same way.
 */
export function problemStretches(planned, range) {
    const slots = Math.max(0, (range.end - range.start) / STEP);
    const short = Array(slots).fill(0);
    const noLead = Array(slots).fill(false);
    const unknown = Array(slots).fill(false);
    const counts = Array(slots).fill('');
    const mark = (list, fn) => {
        for (const s of list) {
            const from = Math.max(0, (toMinutes(s.start) - range.start) / STEP);
            const to = Math.min(slots, (toMinutes(s.end) - range.start) / STEP);
            for (let i = from; i < to; i++) fn(i, s);
        }
    };
    mark(planned.under, (i, s) => (short[i] = s.short));
    mark(planned.staffing, (i, s) => (counts[i] = s.need === null ? '' : `${s.have}|${s.need}`));
    mark(planned.noLead, (i) => (noLead[i] = true));
    mark(planned.required.filter((r) => r.need === null), (i) => (unknown[i] = true));
    const kinds = (k) => `${short[k] > 0}|${noLead[k]}|${unknown[k]}`;
    const stretches = [];
    for (let i = 0; i < slots; ) {
        if (!short[i] && !noLead[i] && !unknown[i]) {
            i++;
            continue;
        }
        let j = i;
        while (j < slots && kinds(j) === kinds(i)) j++;
        const values = short.slice(i, j);
        const max = Math.max(...values);
        const held = counts.slice(i, j).every((c) => c === counts[i]) && counts[i] ? counts[i].split('|').map(Number) : null;
        stretches.push({
            start: toClock(range.start + i * STEP),
            end: toClock(range.start + j * STEP),
            short: max,
            uniform: values.every((v) => v === max),
            noLead: noLead[i],
            unknown: unknown[i],
            have: held ? held[0] : null,
            need: held ? held[1] : null
        });
        i = j;
    }
    return stretches;
}

/**
 * A problem stretch in words, its count first as the grid shows it (D70): "1 of 2 (1 under)", or
 * "1 under" / "up to 2 under" when the count changes within it, "no lead", "Need unknown: …".
 */
export function problemWords(stretch, planned, words) {
    const w = (k) => word(k, words);
    const parts = [];
    if (stretch.unknown) parts.push(`Need unknown: the ${planned.children === null ? 'child count' : w('ratio')} can't be worked out`);
    if (stretch.short && typeof stretch.have === 'number' && typeof stretch.need === 'number') parts.push(`${stretch.have} of ${stretch.need} (${stretch.short} ${w('under')})`);
    else if (stretch.short) parts.push(stretch.uniform ? `${stretch.short} ${w('under')}` : `up to ${stretch.short} ${w('under')}`);
    if (stretch.noLead) parts.push(`no ${w('lead')}`);
    return parts.join(', ');
}

// ---------- removing a cover ----------

/**
 * What is said once a cover's removal is answered (ACT-18), in the center's words: who no longer
 * covers which room and when, or that it wasn't removed and why, in the refusal's own words.
 * `on` names the day (" on Tuesday, December 8") or is empty for the day shown.
 */
export function coverRemovedText({ teacher, room, on = '', start, end }, answer, words) {
    if (answer.ok) return `Removed: ${teacher} is no longer ${word('covering', words)} ${room}${on}, ${spoken(start, end)}.`;
    const why = (typeof answer.error === 'string' ? answer.error.trim().replace(/[.!]+$/, '') : '') || 'it could not be removed';
    return `${Word('cover', words)} for ${teacher} in ${room}${on} wasn't removed: ${why}.`;
}

// ---------- names and time ----------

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
