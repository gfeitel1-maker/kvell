import { toMinutes, coverOptions, planDay, addDays, weekdayOf, specialDaysOn } from 'c/coverageRules';
import { word, Word, closedDaySentence, closedWeekdayReason } from 'c/kvellWords';

/**
 * Laying out the day grid, like a spreadsheet: one column per room showing only its coverage
 * through the day (D67), in the shared marks (D62): calm when fully staffed, striped when under,
 * a dashed edge when no lead is present, dots when the need can't be worked out, plain grey when
 * closed (no word printed in it, D103). Each stretch shows only its count ("2 of 2", D70, D103), shown only when pointed at or focused
 * on one under 24px, too short to hold it clear of its edges (U24), with the rest on hover and for screen
 * readers, where the count is said plainly ("1 teacher, needs 2, 1 under"); an under or no-lead stretch opens Assign cover, and a stretch with a cover
 * in it opens who is covering there, to remove one (ACT-18). A stretch the admin marked fine (D92,
 * R20) is calm white like a covered one, never said as covered: its count alone stays (D103), and on hover and
 * for screen readers "Marked fine by Dana until 11:15 AM: fewer children" (SHOW-60); it opens Assign
 * cover with the mark, to remove it (ACT-61). Stretches before opening and after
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
const TINY_PX = 24; // a stretch shorter than this shows its count only when pointed at or focused (U24)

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
        // R33: a special program is never counted for leads.
        roomsNoLead: plan.rooms.filter((r) => r.kind !== 'program' && r.noLead.length > 0).length,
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
 * Returns { needs, segments, strip }, ready for a template: needs is said on hover and to a screen
 * reader only, since a room's head shows its name alone and each stretch's count says what it needs
 * (D103), and strip is the room's whole day in a thin line (D80), from dayStrip.
 */
export function coverageColumn({ planned, roomName, range, words, covers = [], room }) {
    // A special program (D106, R27) isn't open or closed: outside its hours it isn't running.
    const program = planned.kind === 'program';
    const w = (k) => word(k, words);
    const at = (from, to) => `top:${(from - range.start) * PX_PER_MINUTE}px;height:${(to - from) * PX_PER_MINUTE}px`;
    const timed = covers.filter((c) => typeof c.start === 'string' && typeof c.end === 'string');
    const segments = [];
    const add = (from, to, kinds, said, actionable, count = '', fine = null) => {
        const start = toClock(from);
        const end = toClock(to);
        const title = `${roomName}, ${spoken(start, end)}: ${said}.`;
        const hasCovers = timed.some((c) => toMinutes(c.start) < to && toMinutes(c.end) > from);
        const see = `see who is ${w('covering')}`;
        let ariaLabel = title;
        if (fine) ariaLabel = `${title} Remove the mark, or assign ${w('cover')}.`;
        else if (actionable && hasCovers) ariaLabel = `${title} Assign ${w('cover')}, or ${see}.`;
        else if (actionable) ariaLabel = `${title} Assign ${w('cover')}.`;
        else if (hasCovers) ariaLabel = `${title} ${see.charAt(0).toUpperCase()}${see.slice(1)}.`;
        segments.push({
            key: `seg-${start}`,
            start,
            end,
            actionable,
            hasCovers,
            button: actionable || hasCovers || Boolean(fine),
            // The override that marks it fine (R21), for Assign cover to show and remove (ACT-61).
            fine,
            // Not open yet, closed: drawn, but left out of what a screen reader goes through.
            hidden: kinds.includes('closed'),
            assign: String(actionable),
            // Only the count is drawn (D103): closed time is grey alone, said "closed" on hover only.
            label: kinds.includes('closed') ? '' : count,
            under: kinds.includes('under'),
            closed: kinds.includes('closed'),
            from,
            to,
            className: `seg ${kinds.map((k) => `kv-mark-${k}`).join(' ')}${sizeClass((to - from) * PX_PER_MINUTE)}${actionable || hasCovers || fine ? ' kv-target kv-focus' : ''}`,
            style: at(from, to),
            title,
            ariaLabel
        });
    };
    if (!planned.hours) {
        add(range.start, range.end, ['closed'], 'closed today', false);
        return { needs: needsText(planned, words, room), segments, strip: dayStrip(segments, range, words) };
    }
    const open = Math.max(toMinutes(planned.hours.open), range.start);
    const close = Math.min(toMinutes(planned.hours.close), range.end);
    if (open > range.start) add(range.start, open, ['closed'], program ? 'not running yet' : 'not open yet', false);

    // Each five minutes: need, teachers present, and whether a lead is there.
    const slots = Math.max(0, (close - open) / STEP);
    const need = Array(slots).fill(0);
    const have = Array(slots).fill(0);
    const noLead = Array(slots).fill(false);
    const fineId = Array(slots).fill('');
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
        fineId[i] = s.overrideId ?? '';
    });
    mark(planned.noLead, (i) => (noLead[i] = true));
    const overrides = new Map((planned.overrides ?? []).map((o) => [o.overrideId, o]));
    const key = (i) => `${need[i]}|${have[i]}|${noLead[i]}|${fineId[i]}`;
    for (let i = 0; i < slots; ) {
        let j = i;
        while (j < slots && key(j) === key(i)) j++;
        const n = need[i];
        const h = have[i];
        const kinds = [];
        const parts = [];
        const fine = overrides.get(fineId[i]) ?? null;
        if (n === null) {
            kinds.push('unknown');
            parts.push(`${h} ${w(h === 1 ? 'teacher' : 'teachers')}, need unknown: the ${unknownWhat(planned, words)} can't be worked out`);
        } else {
            // Said plainly: "3 teachers, needs 2", never "3 of 2 teachers" (U13). The grid shows "3 of 2".
            parts.push(n === 0 && h === 0 ? 'no children, nobody needed' : `${h} ${w(h === 1 ? 'teacher' : 'teachers')}, needs ${n}`);
            if (h < n && !fine) {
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
        // R20: marked fine by the admin, said as such after the count, never as covered (SHOW-60).
        const said = fine ? `${parts.join(', ')}. ${fineWords(fine)}` : parts.join(', ');
        add(open + i * STEP, open + j * STEP, kinds, said, kinds.includes('under') || kinds.includes('nolead'), count, fine);
        i = j;
    }
    if (close < range.end) add(close, range.end, ['closed'], program ? 'finished' : 'closed', false);
    return { needs: needsText(planned, words, room), segments, strip: dayStrip(segments, range, words) };
}

/** SHOW-60: "Marked fine by Dana until 11:15 AM: fewer children" ("Marked fine until …" when nobody is named). */
export function fineWords(fine) {
    const by = fine.by?.trim() ? ` by ${fine.by.trim()}` : '';
    return `Marked fine${by} until ${clock(fine.until)}: fewer children`;
}

/** " seg_tiny" for a stretch too short to hold its count clear of its edges (U24). */
function sizeClass(px) {
    return px < TINY_PX ? ' seg_tiny' : '';
}

/**
 * A room's whole day as a thin strip (D80): its stretches under (joined where they meet) and its
 * closed hours, placed by percent of the drawn span, with the day in words for hover and screen
 * readers ("Under 9:00 AM to 11:00 AM and 1:00 PM to 1:30 PM."). Returns { parts, words }.
 */
export function dayStrip(segments, range, words) {
    const span = range.end - range.start;
    const runs = [];
    for (const s of segments) {
        const kind = s.under ? 'under' : s.closed ? 'closed' : '';
        const last = runs.at(-1);
        if (!kind) continue;
        if (last && last.kind === kind && last.to === s.from) last.to = s.to;
        else runs.push({ kind, from: s.from, to: s.to });
    }
    const pct = (m) => `${Math.round(((m - range.start) / span) * 1000) / 10}%`;
    const parts = runs.map((r) => ({ key: `${r.kind}-${r.from}`, className: `kv-strip-${r.kind}`, style: `left:${pct(r.from)};width:${pct(r.to - r.from + range.start)}` }));
    const unders = runs.filter((r) => r.kind === 'under').map((r) => spoken(toClock(r.from), toClock(r.to)));
    // Stretches marked fine (R20) aren't under, and aren't said as covered either (SHOW-60).
    const fines = [];
    for (const s of segments.filter((x) => x.fine)) {
        const last = fines.at(-1);
        if (last && last.to === s.from) last.to = s.to;
        else fines.push({ from: s.from, to: s.to });
    }
    const fine = fines.length ? ` Marked fine ${fines.map((f) => spoken(toClock(f.from), toClock(f.to))).join(' and ')}.` : '';
    let said;
    if (runs.length === 1 && runs[0].kind === 'closed' && runs[0].from === range.start && runs[0].to === range.end) said = 'Closed today.';
    else if (unders.length) said = `${Word('under', words)} ${unders.join(' and ')}.${fine}`;
    else if (segments.some((s) => s.className.includes('kv-mark-unknown'))) said = `Need unknown.${fine}`;
    else said = fine ? fine.trim() : 'Covered all day.';
    return { parts, words: said };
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
 * the time gutter (64px) stays put on the left. widths: each column's width when they differ (a
 * room widened in place, columns stretched to fill); otherwise each is COLUMN_PX.
 */
export function shownColumns({ scrollLeft, width, count, widths }) {
    if (!width || !count) return null;
    const sizes = widths ?? Array(count).fill(COLUMN_PX);
    const view = { from: scrollLeft - 1, to: scrollLeft + width - GUTTER_PX + 1 };
    let at = 0;
    let first = 0;
    let last = 0;
    sizes.forEach((size, i) => {
        if (!first && at >= view.from) first = i + 1;
        if (at + size <= view.to) last = i + 1;
        at += size;
    });
    first = first || count;
    last = Math.max(first, last);
    return first === 1 && last === count ? null : { first, last, count };
}

/**
 * Column widths that fill the grid's width with whole columns, so none is ever cut at either edge
 * (U14): as many columns of at least COLUMN_PX as fit, sharing what is left over. width is the
 * scroller's; returns COLUMN_PX when the width isn't known yet.
 */
export function fillColumns(width, count) {
    const room = width - GUTTER_PX;
    if (!(room > COLUMN_PX) || !count) return COLUMN_PX;
    const fit = Math.max(1, Math.min(count, Math.floor(room / COLUMN_PX)));
    return Math.floor((room / fit) * 100) / 100;
}

/** The clock at the center now, "13:05", in its time zone (the browser's when it isn't usable). */
export function clockIn(timeZone, nowMs) {
    let parts;
    try {
        parts = new Intl.DateTimeFormat('en-GB', { timeZone: timeZone || undefined, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(nowMs));
    } catch {
        parts = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(nowMs));
    }
    const part = (type) => parts.find((p) => p.type === type).value;
    return `${part('hour')}:${part('minute')}`;
}

/**
 * The days a week view shows: the center's open weekdays (1 Monday to 7 Sunday), in order, or every
 * day when none are set usable; Monday to Friday when the center says nothing. One room's week and
 * one teacher's week both show these, so they show the same days (U13).
 */
export function openWeekdays(center) {
    const whole = (v) => (typeof v === 'string' && /^\d+$/.test(v) ? Number(v) : v);
    const open = [...new Set((center?.openWeekdays ?? [1, 2, 3, 4, 5]).map(whole).filter((n) => Number.isInteger(n) && n >= 1 && n <= 7))].sort((a, b) => a - b);
    return open.length ? open : [1, 2, 3, 4, 5, 6, 7];
}

// ---------- closed days ----------

const LONG_DAY = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric' });
const WEEKDAY = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'long' });

/**
 * Why the center is closed on a date (D104), when it is known: the name of each special day that
 * closes the whole center ("Labor Day"), else "The center doesn't open on Sundays." for a weekday it
 * never opens, else nothing (a special day with no name says no more than the sentence does).
 */
export function closedDayWhy(data, date) {
    const named = specialDaysOn(data?.center?.specialDays, date)
        .filter((d) => d.closed && !(d.roomIds ?? []).length)
        .map((d) => d.label?.trim())
        .filter(Boolean);
    if (named.length) return named.join(', ');
    if (!openWeekdays(data?.center).includes(weekdayOf(date))) return closedWeekdayReason(WEEKDAY.format(new Date(`${date}T00:00:00Z`)));
    return '';
}

/**
 * A closed day in one sentence, in the center's words (D104): "Today is a closed day. The center
 * doesn't open on Sundays." on today, else "Saturday, December 12 is a closed day. Labor Day."
 */
export function closedDayText(data, date, today) {
    const when = date === today ? 'Today' : LONG_DAY.format(new Date(`${date}T00:00:00Z`));
    return closedDaySentence(when, data?.words, closedDayWhy(data, date));
}

/**
 * The first day after `date` that the center opens, as the rules plan it (special days, every room
 * closed), looking up to a year ahead; null when there is none in that time.
 */
export function nextOpenDay(data, date) {
    for (let n = 1; n <= 366; n++) {
        const next = addDays(date, n);
        if (!planDay(data, next).closed) return next;
    }
    return null;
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
 * What can't be worked out when a need is unknown: the child count, the ratio, or for a special
 * program counted in staff (or naming both or neither, R28) the staff it needs.
 */
function unknownWhat(planned, words) {
    if (planned.kind === 'program' && (!planned.ageGroupId || planned.staffNeeded !== null)) return 'staff it needs';
    return planned.children === null ? 'child count' : word('ratio', words);
}

/**
 * A problem stretch in words, its count first as the grid shows it (D70): "1 of 2 (1 under)", or
 * "1 under" / "up to 2 under" when the count changes within it, "no lead", "Need unknown: …".
 */
export function problemWords(stretch, planned, words) {
    const w = (k) => word(k, words);
    const parts = [];
    if (stretch.unknown) parts.push(`Need unknown: the ${unknownWhat(planned, words)} can't be worked out`);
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

/**
 * ACT-65: after a cover saved, the same room's other times under that day for which the facts show
 * the same teacher free: on shift and in no room for the whole of it. Never a time that would take
 * their break or planning time, or one they aren't scheduled for, and never another teacher: Kvell
 * only offers to repeat the admin's own choice (D23, D36). data and plan: the records held and the
 * day planned from them; returns [{ start, end }] in the day's order.
 */
export function alsoCoverTimes(data, plan, roomId, teacherId) {
    const room = plan?.rooms?.find((r) => r.roomId === roomId);
    if (!room) return [];
    return room.under
        .filter((u) => {
            const option = coverOptions(data, plan.date, roomId, u.start, u.end).find((o) => o.teacherId === teacherId);
            return Boolean(option) && option.facts.every((f) => f.status === 'onShift');
        })
        .map((u) => ({ start: u.start, end: u.end }));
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

// ---------- special programs (D106) ----------

// A special program, looked up where a room is: after every room in display order.
const PROGRAM_ORDER = Number.MAX_SAFE_INTEGER;
const placesCache = new WeakMap();

/**
 * R27: every room and special program by id, a program standing in as a room ({ id, name, kind:
 * 'program', active, displayOrder after every room, ageGroupIds, childCount, place }), because the
 * day's rooms (plan.rooms) hold the programs running too. A screen looks a plan entry up here, so a
 * program has a name and sorts after the rooms. Worked out once per data set.
 */
export function placesById(data) {
    if (data && typeof data === 'object' && placesCache.has(data)) return placesCache.get(data);
    const places = new Map((data?.rooms ?? []).map((r) => [r.id, r]));
    for (const p of data?.programs ?? []) {
        if (places.has(p.id)) continue;
        places.set(p.id, {
            id: p.id,
            name: p.name,
            kind: 'program',
            active: p.active !== false,
            displayOrder: PROGRAM_ORDER,
            ageGroupIds: p.ageGroupId ? [p.ageGroupId] : [],
            childCount: p.childCount ?? null,
            place: programPlace(data, p)
        });
    }
    if (data && typeof data === 'object') placesCache.set(data, places);
    return places;
}

/** R27: a room's or a special program's name, as the center wrote it. */
export function placeName(data, id) {
    return placesById(data).get(id)?.name?.trim() || NO_NAME;
}

/** Where a special program is: its room's name, or the place typed (blank when neither). */
function programPlace(data, p) {
    if (p.roomId) return (data?.rooms ?? []).find((r) => r.id === p.roomId)?.name?.trim() || '';
    return typeof p.place === 'string' ? p.place.trim() : '';
}

/**
 * A special program in one plain line: "Saturday Family Gym · Gym · 9:00 AM to 12:00 PM · needs 2",
 * or for an age group "After-School Club · Pre-K 1 · 3:30 PM to 6:00 PM · Pre-K, 12 children". Times
 * are the program's usual hours, or `hours` ({ start, end }, a day's own) when given. A part not set
 * is left out.
 */
export function programLine(data, programId, hours) {
    const p = (data?.programs ?? []).find((x) => x.id === programId);
    if (!p) return NO_NAME;
    const parts = [p.name?.trim() || NO_NAME];
    const where = programPlace(data, p);
    if (where) parts.push(where);
    const start = hours?.start || p.start;
    const end = hours?.end || p.end;
    if (start && end && /^\d{2}:\d{2}$/.test(start) && /^\d{2}:\d{2}$/.test(end)) parts.push(spoken(start, end));
    if (p.staffNeeded !== null && p.staffNeeded !== undefined && p.staffNeeded !== '') parts.push(`needs ${p.staffNeeded}`);
    else if (p.ageGroupId) {
        const group = (data?.ageGroups ?? []).find((g) => g.id === p.ageGroupId)?.name?.trim() || NO_NAME;
        const n = Number(p.childCount);
        parts.push(Number.isFinite(n) && p.childCount !== null && p.childCount !== '' ? `${group}, ${n} ${n === 1 ? 'child' : 'children'}` : group);
    }
    return parts.join(' · ');
}
