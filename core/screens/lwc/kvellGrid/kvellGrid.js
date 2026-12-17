// @ts-check
import { coverFor, openWeekdays, whyClosed } from 'c/kvellRules';
import { clock, longDate, toMinutes, toTime } from 'c/kvellDateTime';
import { word, Word, aWord, count, closedDaySentence } from 'c/kvellWords';
import { NO_NAME, programWhere, placesById } from 'c/coveragePlaces';
import { failedWords } from 'c/kvellSaveTracker';
/** @import { Records, Id, DateText, TimeText, DayPlan, PlannedPlace, Stretch, Override, Center, Frozen } from 'kvell/types' */
/** @import { CenterWords } from 'c/kvellWords' */

/**
 * @typedef {{ start: number, end: number }} Range a span of the day, in minutes after midnight
 * @typedef {DayPlan | Frozen<DayPlan>} Plan a day planned, as the rules or the held day give it
 * @typedef {PlannedPlace | Frozen<PlannedPlace>} Planned a room's or program's entry in the plan
 * @typedef {{ key: string, start: TimeText, end: TimeText, actionable: boolean, hasCovers: boolean, button: boolean,
 *   fine: Override | Frozen<Override> | null, hidden: boolean, assign: string, label: string, under: boolean, closed: boolean,
 *   from: number, to: number, className: string, style: string, title: string, ariaLabel: string }} GridStretch
 *   one stretch of a room's column, ready for the template
 * @typedef {{ under?: boolean, closed?: boolean, from: number, to: number, fine?: unknown, className: string }} StripStretch
 *   what a day strip reads of a stretch
 * @typedef {{ start: TimeText, end: TimeText, short: number, uniform: boolean, noLead: boolean, unknown: boolean,
 *   have: number | null, need: number | null }} ProblemStretch
 * @typedef {{ id?: Id, napStart?: TimeText | null, napEnd?: TimeText | null }} NapTimes a room or other place, with its nap window if it has one
 * @typedef {{ kind: string, roomId: Id, hours: null }} ClosedPlace a room not on the day's plan, as a closed day passes it
 * @typedef {{ ok?: boolean, error?: unknown }} SaveAnswer a save's answer, as the frame passes it on
 */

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
export { NO_NAME };
export const COLUMN_PX = 104; // a room's column: wide enough for its name on two lines
export const GUTTER_PX = 64; // the time down the left
const DEFAULT_HOURS = { open: '07:00', close: '18:00' };
const STEP = 5;
const TINY_PX = 24; // a stretch shorter than this shows its count only when pointed at or focused (U24)

/**
 * The span of the day to draw, in minutes, on whole hours: opening hours, stretched to show any
 * teacher working outside them (allowed, D39). Absences don't stretch it: a whole-day absence runs
 * midnight to midnight.
 * @param {{ hours?: Frozen<import('kvell/types').Hours> | null, teachers?: readonly { segments: readonly Frozen<import('kvell/types').Segment>[] }[] } | null | undefined} plan
 * @returns {Range}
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

/**
 * The time gutter's labels ("7 AM") and the faint lines across the grid at each hour and half hour (D56).
 * @param {Range} range
 */
export function hourMarks(range) {
    /** @type {{ key: string, label: string, style: string }[]} */
    const labels = [];
    /** @type {{ key: string, className: string, style: string }[]} */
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
 * @param {Plan} plan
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

/**
 * True when a room has something a person should look at today: under, no lead, or an unknown need.
 * @param {Planned} planned
 * @returns {boolean}
 */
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
 * @param {{ planned: Planned | ClosedPlace, roomName: string, range: Range, words?: CenterWords, covers?: readonly { start?: unknown, end?: unknown }[], room?: NapTimes | null }} column
 * @returns {{ needs: string, segments: GridStretch[], strip: { parts: { key: string, className: string, style: string }[], words: string } }}
 */
export function coverageColumn({ planned, roomName, range, words, covers = [], room }) {
    // A special program (D106, R27) isn't open or closed: outside its hours it isn't running.
    const program = planned.kind === 'program';
    /** @type {(k: string) => string} */
    const w = (k) => word(k, words);
    /** @type {(from: number, to: number) => string} */
    const at = (from, to) => `top:${(from - range.start) * PX_PER_MINUTE}px;height:${(to - from) * PX_PER_MINUTE}px`;
    // Only the covers with both times as text are kept.
    const timed = /** @type {Stretch[]} */ (covers.filter((c) => typeof c.start === 'string' && typeof c.end === 'string'));
    /** @type {GridStretch[]} */
    const segments = [];
    /** @type {(from: number, to: number, kinds: string[], said: string, actionable: boolean, count?: string, fine?: Override | Frozen<Override> | null) => void} */
    const add = (from, to, kinds, said, actionable, count = '', fine = null) => {
        const start = toTime(from);
        const end = toTime(to);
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
    /** @type {(number | null)[]} */
    const need = Array(slots).fill(0);
    /** @type {number[]} */
    const have = Array(slots).fill(0);
    /** @type {boolean[]} */
    const noLead = Array(slots).fill(false);
    /** @type {string[]} */
    const fineId = Array(slots).fill('');
    /** @type {<S extends Stretch>(list: readonly S[], fn: (i: number, s: S) => void) => void} */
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
    /** @type {(i: number) => string} */
    const key = (i) => `${need[i]}|${have[i]}|${noLead[i]}|${fineId[i]}`;
    for (let i = 0; i < slots; ) {
        let j = i;
        while (j < slots && key(j) === key(i)) j++;
        const n = need[i];
        const h = have[i];
        /** @type {string[]} */
        const kinds = [];
        /** @type {string[]} */
        const parts = [];
        const fine = overrides.get(fineId[i]) ?? null;
        if (n === null) {
            kinds.push('unknown');
            parts.push(`${count(h, 'teacher', words)}, need unknown: ${needUnknownWords(planned, words).why}`);
        } else {
            // Said plainly: "3 teachers, needs 2", never "3 of 2 teachers" (U13). The grid shows "3 of 2".
            parts.push(n === 0 && h === 0 ? 'no children, nobody needed' : `${count(h, 'teacher', words)}, needs ${n}`);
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
        const shown = n === null ? `${h} of ?` : n === 0 && h === 0 ? '' : `${h} of ${n}`;
        // R20: marked fine by the admin, said as such after the count, never as covered (SHOW-60).
        const said = fine ? `${parts.join(', ')}. ${fineWords(fine)}` : parts.join(', ');
        add(open + i * STEP, open + j * STEP, kinds, said, kinds.includes('under') || kinds.includes('nolead'), shown, fine);
        i = j;
    }
    if (close < range.end) add(close, range.end, ['closed'], program ? 'finished' : 'closed', false);
    return { needs: needsText(planned, words, room), segments, strip: dayStrip(segments, range, words) };
}

/**
 * SHOW-60: "Marked fine by Dana until 11:15 AM: fewer children" ("Marked fine until …" when nobody is named).
 * @param {{ by?: string | null, until: TimeText }} fine
 * @returns {string}
 */
export function fineWords(fine) {
    const by = fine.by?.trim() ? ` by ${fine.by.trim()}` : '';
    return `Marked fine${by} until ${clock(fine.until)}: fewer children`;
}

/**
 * " seg_tiny" for a stretch too short to hold its count clear of its edges (U24).
 * @param {number} px
 * @returns {string}
 */
function sizeClass(px) {
    return px < TINY_PX ? ' seg_tiny' : '';
}

/**
 * A room's whole day as a thin strip (D80): its stretches under (joined where they meet) and its
 * closed hours, placed by percent of the drawn span, with the day in words for hover and screen
 * readers ("Under 9:00 AM to 11:00 AM and 1:00 PM to 1:30 PM."). Returns { parts, words }.
 * @param {readonly StripStretch[]} segments
 * @param {Range} range
 * @param {CenterWords} [words]
 * @returns {{ parts: { key: string, className: string, style: string }[], words: string }}
 */
export function dayStrip(segments, range, words) {
    const span = range.end - range.start;
    /** @type {{ kind: string, from: number, to: number }[]} */
    const runs = [];
    for (const s of segments) {
        const kind = s.under ? 'under' : s.closed ? 'closed' : '';
        const last = runs.at(-1);
        if (!kind) continue;
        if (last && last.kind === kind && last.to === s.from) last.to = s.to;
        else runs.push({ kind, from: s.from, to: s.to });
    }
    /** @type {(m: number) => string} */
    const pct = (m) => `${Math.round(((m - range.start) / span) * 1000) / 10}%`;
    const parts = runs.map((r) => ({ key: `${r.kind}-${r.from}`, className: `kv-strip-${r.kind}`, style: `left:${pct(r.from)};width:${pct(r.to - r.from + range.start)}` }));
    const unders = runs.filter((r) => r.kind === 'under').map((r) => spoken(toTime(r.from), toTime(r.to)));
    // Stretches marked fine (R20) aren't under, and aren't said as covered either (SHOW-60).
    /** @type {{ from: number, to: number }[]} */
    const fines = [];
    for (const s of segments.filter((x) => x.fine)) {
        const last = fines.at(-1);
        if (last && last.to === s.from) last.to = s.to;
        else fines.push({ from: s.from, to: s.to });
    }
    const fine = fines.length ? ` Marked fine ${fines.map((f) => spoken(toTime(f.from), toTime(f.to))).join(' and ')}.` : '';
    /** @type {string} */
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
 * @param {Planned | ClosedPlace} planned
 * @param {CenterWords} [words]
 * @param {NapTimes | null} [room]
 * @returns {string}
 */
export function needsText(planned, words, room) {
    if (!planned.hours) return 'Closed today';
    if (planned.required.some((r) => r.need === null)) return 'Needs ?';
    // No need is unknown past the line above, so each is a number.
    const needed = planned.required.filter((r) => /** @type {number} */ (r.need) > 0);
    const values = /** @type {number[]} */ ([...new Set(needed.map((r) => r.need))]);
    if (values.length === 0) return `Needs no ${word('teachers', words)}`;
    if (values.length === 1) return `Needs ${values[0]}`;
    // The room and its nap times are read only once Boolean() has said they are there.
    /** @type {(r: Stretch) => boolean} */
    const napping = (r) => Boolean(room?.napStart && room?.napEnd) && r.start >= /** @type {TimeText} */ (/** @type {NapTimes} */ (room).napStart) && r.start < /** @type {TimeText} */ (/** @type {NapTimes} */ (room).napEnd);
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
 * @param {{ scrollLeft: number, width?: number | null, count: number, widths?: readonly number[] | null }} view
 * @returns {{ first: number, last: number, count: number } | null}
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
 * @param {number} width
 * @param {number} count
 * @returns {number}
 */
export function fillColumns(width, count) {
    const room = width - GUTTER_PX;
    if (!(room > COLUMN_PX) || !count) return COLUMN_PX;
    const fit = Math.max(1, Math.min(count, Math.floor(room / COLUMN_PX)));
    return Math.floor((room / fit) * 100) / 100;
}

/**
 * The clock at the center now, "13:05", in its time zone (the browser's when it isn't usable).
 * @param {string | null | undefined} timeZone
 * @param {number} nowMs
 * @returns {string}
 */
export function clockIn(timeZone, nowMs) {
    /** @type {Intl.DateTimeFormatPart[]} */
    let parts;
    try {
        parts = new Intl.DateTimeFormat('en-GB', { timeZone: timeZone || undefined, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(nowMs));
    } catch {
        parts = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(nowMs));
    }
    // Both formats ask for the hour and the minute, so each part is there.
    /** @type {(type: string) => string} */
    const part = (type) => /** @type {Intl.DateTimeFormatPart} */ (parts.find((p) => p.type === type)).value;
    return `${part('hour')}:${part('minute')}`;
}

/**
 * The days a week view shows: the center's open weekdays (1 Monday to 7 Sunday, as the rules read
 * them, R34), or every day when it opens on none, each then shown closed as the rules plan it. One
 * room's week, one teacher's week and their usual schedule all show these, so they show the same
 * days (U13).
 * @param {Center | undefined} center
 * @returns {number[]}
 */
export function weekDays(center) {
    const open = openWeekdays(center);
    return open.length ? open : [1, 2, 3, 4, 5, 6, 7];
}

// ---------- closed days ----------

/**
 * Why the center is closed on a date, in words (D104, D152), as the rules give it (whyClosed, R34): the
 * name of each special day that closes the whole center ("Labor Day"), else nothing: a weekday it
 * never opens, or a special day with no name, says no more than the sentence does.
 * @param {Records | null | undefined} data
 * @param {DateText} date
 * @returns {string}
 */
function closedDayWhy(data, date) {
    const why = whyClosed(data?.center, date);
    return why?.specialDays?.length ? why.specialDays.join(', ') : '';
}

/**
 * A closed day in one short sentence (D104, D152): "Not open today." on today, else "Not open on
 * Saturday, December 12.", a special day's name after it ("Not open today. Labor Day.") (always the
 * date when `today` isn't given). Every closed-day sentence with why is made here (SHOW-107).
 * @param {Records | null | undefined} data
 * @param {DateText} date
 * @param {DateText | null} [today]
 * @returns {string}
 */
export function closedDayText(data, date, today) {
    const when = date === today ? 'Today' : longDate(date);
    return closedDaySentence(when, data?.words, closedDayWhy(data, date));
}

// ---------- a day the rules can't plan ----------

/**
 * ACT-2: a held day the rules can't plan (heldDay's `unworkable`: the center's opening hours aren't
 * times), said the same way on every screen, never as "Loading…" or "Not loaded yet". `who` names the
 * day ("Today", "This day"); without it, as a day's own line says it. UNWORKABLE_SHORT is a calendar
 * cell's, unworkableShort the same for a given day. Given heldDay's answer for a day the rules
 * themselves stopped on (`stopped`), they say so and to reload, never to check the opening hours.
 */
export const UNWORKABLE_SHORT = 'Check hours';
export const RULES_STOPPED_TEXT = "Kvell's rules stopped working. Reload the page.";
/**
 * @param {string | null | undefined} who
 * @param {{ stopped?: boolean } | null | undefined} [held]
 * @returns {string}
 */
export function unworkableText(who, held) {
    if (held?.stopped) return RULES_STOPPED_TEXT;
    const why = "Check the center's opening hours in Setup.";
    return who ? `${who} can't be planned yet. ${why}` : why;
}
/**
 * @param {{ stopped?: boolean } | null | undefined} [held]
 * @returns {string}
 */
export function unworkableShort(held) {
    return held?.stopped ? 'Reload page' : UNWORKABLE_SHORT;
}

// ---------- problem bands ----------

/**
 * A room's problems as unbroken stretches of the same kinds of problem, within `range` (minutes):
 * [{ start, end, short, uniform, noLead, unknown, have, need }], where short is the most under in
 * the stretch and uniform says whether it stays that number throughout; have and need are the
 * teachers present and needed when they hold through the stretch, else null. Shared by the grid's bands and the
 * home's tracks, so both split and word problems the same way.
 * @param {Planned} planned
 * @param {Range} range
 * @returns {ProblemStretch[]}
 */
export function problemStretches(planned, range) {
    const slots = Math.max(0, (range.end - range.start) / STEP);
    /** @type {number[]} */
    const short = Array(slots).fill(0);
    /** @type {boolean[]} */
    const noLead = Array(slots).fill(false);
    /** @type {boolean[]} */
    const unknown = Array(slots).fill(false);
    /** @type {string[]} */
    const counts = Array(slots).fill('');
    /** @type {<S extends Stretch>(list: readonly S[], fn: (i: number, s: S) => void) => void} */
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
    /** @type {(k: number) => string} */
    const kinds = (k) => `${short[k] > 0}|${noLead[k]}|${unknown[k]}`;
    /** @type {ProblemStretch[]} */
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
            start: toTime(range.start + i * STEP),
            end: toTime(range.start + j * STEP),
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
 * Why a room's or program's need is unknown, in the center's words, from the plan's own reason
 * (planned.needUnknown, R6, R12, R28): `why` as Coverage says it after "Need unknown:", `fix` as
 * Today's setup need says it. The screens only word it.
 * @param {{ needUnknown?: string | null } | null | undefined} planned
 * @param {CenterWords} [words]
 * @returns {{ why: string, fix: string }}
 */
export function needUnknownWords(planned, words) {
    /** @type {(k: string) => string} */
    const w = (k) => word(k, words);
    switch (planned?.needUnknown) {
        case 'badCount':
            return { why: "the child count can't be worked out", fix: 'the child count needs fixing' };
        case 'badStaffCount':
            return { why: "the staff it needs can't be worked out", fix: 'the number of staff it needs must be a whole number' };
        case 'unclearNeed':
            return { why: "the staff it needs can't be worked out", fix: `enter a number of staff, or ${aWord('ageGroup', words)} and its number of children` };
        case 'invalidRatio':
            return { why: `the ${w('ratio')} can't be worked out`, fix: `the ${w('ratio')} needs fixing` };
        case 'noAgeGroup':
            return { why: `it has no ${w('ageGroup')}`, fix: `it has no ${w('ageGroup')}; choose its ${w('ageGroup')}` };
        case 'missingAgeGroup':
            return { why: `its ${w('ageGroup')} isn't on the list`, fix: `its ${w('ageGroup')} isn't on the list; choose another` };
        default:
            return { why: "it can't be worked out", fix: 'check its setup' };
    }
}

/**
 * A problem stretch in words, its count first as the grid shows it (D70): "1 of 2 (1 under)", or
 * "1 under" / "up to 2 under" when the count changes within it, "no lead", "Need unknown: …".
 * @param {{ unknown?: boolean, short?: number, uniform?: boolean, noLead?: boolean, have?: number | null, need?: number | null }} stretch
 * @param {{ needUnknown?: string | null } | null | undefined} planned
 * @param {CenterWords} [words]
 * @returns {string}
 */
export function problemWords(stretch, planned, words) {
    /** @type {(k: string) => string} */
    const w = (k) => word(k, words);
    /** @type {string[]} */
    const parts = [];
    if (stretch.unknown) parts.push(`Need unknown: ${needUnknownWords(planned, words).why}`);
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
/** ACT-77 (D163): what a stand-in taken out says: "Took Sam Example out of Ana Example's place on Mon, Dec 7." * @param {{ teacher: string, absent: string, on?: string }} who
 * @param {SaveAnswer} answer
 * @returns {string}
 */
export function takenOutText({ teacher, absent, on = '' }, answer) {
    if (answer.ok) return `Took ${teacher} out of ${absent}'s place${on}.`;
    return failedWords(`${teacher} wasn't taken out of ${absent}'s place${on}`, answer.error);
}

/**
 * @param {{ teacher: string, room: string, on?: string, start: unknown, end: unknown }} cover
 * @param {SaveAnswer} answer
 * @param {CenterWords} [words]
 * @returns {string}
 */
export function coverRemovedText({ teacher, room, on = '', start, end }, answer, words) {
    if (answer.ok) return `Removed: ${teacher} is no longer ${word('covering', words)} ${room}${on}, ${spoken(start, end)}.`;
    return failedWords(`${Word('cover', words)} for ${teacher} in ${room}${on} wasn't removed`, answer.error);
}

/**
 * ACT-65: after a cover saved, the same room's other times under that day for which the facts show
 * the same teacher free: on shift and in no room for the whole of it. Never a time that would take
 * their break or planning time, or one they aren't scheduled for, and never another teacher: Kvell
 * only offers to repeat the admin's own choice (D23, D36). data and plan: the records held and the
 * day planned from them; returns [{ start, end }] in the day's order.
 * @param {Records} data
 * @param {Plan | null | undefined} plan
 * @param {Id} roomId
 * @param {Id} teacherId
 * @returns {Stretch[]}
 */
export function alsoCoverTimes(data, plan, roomId, teacherId) {
    const room = plan?.rooms?.find((r) => r.roomId === roomId);
    if (!room) return [];
    return room.under
        .filter((u) => {
            // The room was found in the plan, so there is one; the option is read once Boolean() has said it is there.
            const option = coverFor(data, /** @type {Plan} */ (plan).date, roomId, u.start, u.end).options.find((o) => o.teacherId === teacherId);
            return Boolean(option) && /** @type {NonNullable<typeof option>} */ (option).facts.every((f) => f.status === 'onShift');
        })
        .map((u) => ({ start: u.start, end: u.end }));
}

// ---------- names and time ----------

/**
 * "07:30" and "18:00" read aloud as "7:30 AM to 6:00 PM", the way the hour labels show time.
 * @param {unknown} start
 * @param {unknown} end
 * @returns {string}
 */
export function spoken(start, end) {
    return `${clock(start)} to ${clock(end)}`;
}

/**
 * @param {number} minutes
 * @returns {string}
 */
function hourLabel(minutes) {
    const h = Math.floor(minutes / 60);
    const suffix = h < 12 || h === 24 ? 'AM' : 'PM';
    const twelve = h % 12 === 0 ? 12 : h % 12;
    return `${twelve} ${suffix}`;
}

// ---------- special programs (D106) ----------

/**
 * A special program in one plain line: "Saturday Family Gym · Gym · 9:00 AM to 12:00 PM · needs 2",
 * or for an age group "After-School Club · Pre-K 1 · 3:30 PM to 6:00 PM · Pre-K, 12 children". Times
 * are the program's usual hours, or `hours` ({ start, end }, a day's own) when given. A part not set
 * is left out.
 * @param {Records | null | undefined} data
 * @param {Id | null | undefined} programId
 * @param {{ start?: TimeText | null, end?: TimeText | null } | null} [hours]
 * @returns {string}
 */
export function programLine(data, programId, hours) {
    const p = (data?.programs ?? []).find((x) => x.id === programId);
    if (!p) return NO_NAME;
    const parts = [p.name?.trim() || NO_NAME];
    // The program was found in the records just above.
    const where = programWhere(/** @type {Records} */ (data), p).text;
    if (where) parts.push(where);
    const start = hours?.start || p.start;
    const end = hours?.end || p.end;
    if (start && end && /^\d{2}:\d{2}$/.test(start) && /^\d{2}:\d{2}$/.test(end)) parts.push(spoken(start, end));
    // A blank typed in a form or a file may arrive as '', though the record's type says a number.
    if (p.staffNeeded !== null && p.staffNeeded !== undefined && /** @type {unknown} */ (p.staffNeeded) !== '') parts.push(`needs ${p.staffNeeded}`);
    else if (p.ageGroupId) {
        const group = (data?.ageGroups ?? []).find((g) => g.id === p.ageGroupId)?.name?.trim() || NO_NAME;
        const n = Number(p.childCount);
        parts.push(Number.isFinite(n) && p.childCount !== null && /** @type {unknown} */ (p.childCount) !== '' ? `${group}, ${n} ${n === 1 ? 'child' : 'children'}` : group);
    }
    return parts.join(' · ');
}

/**
 * Where a special program is, after its name: "in Pre-K 1" for a room, "in the Gym" for a place
 * typed (no "the" added when the place already starts with one, or has a number in it, like "Room 4");
 * blank when neither is set.
 * @param {Records | null | undefined} data
 * @param {Id | null | undefined} programId
 * @returns {string}
 */
export function programPlaceText(data, programId) {
    // Where it is comes from the places (R27); only the words around it are worked out here.
    // A missing id finds no place.
    const p = placesById(data).get(/** @type {Id} */ (programId));
    if (p?.kind !== 'program' || !p.place) return '';
    if (p.placeRoomId) return `in ${p.place}`;
    return /^(the|a|an)\s/i.test(p.place) || /\d/.test(p.place) ? `in ${p.place}` : `in the ${p.place}`;
}

/**
 * SHOW-121: the special programs running on a closed day, after the closed-day sentence: "Saturday
 * Family Gym runs today in the Gym, 9:00 AM to 12:00 PM." or, for several, "2 special programs run
 * today: A in the Gym, 9:00 AM to 12:00 PM; B in Pre-K 1, 3:30 PM to 6:00 PM." `day` names the day:
 * "today" unless given ("that day" for another day's printed summary, SETUP-96).
 * @param {Records} data
 * @param {Plan | null | undefined} plan
 * @param {string} [day]
 * @returns {string}
 */
export function programsRunText(data, plan, day = 'today') {
    const programs = (plan?.rooms ?? []).filter((r) => r.kind === 'program');
    /** @type {(r: Planned) => string} */
    const where = (r) => {
        const at = programPlaceText(data, r.programId);
        return at ? ` ${at}` : '';
    };
    /** @type {(r: Planned) => string} */
    const name = (r) => r.name?.trim() || NO_NAME;
    // Read as the code always has: a program on the day's plan is one running that day, with its hours.
    /** @type {(r: Planned) => string} */
    const when = (r) => spoken(/** @type {Frozen<import('kvell/types').Hours>} */ (r.hours).open, /** @type {Frozen<import('kvell/types').Hours>} */ (r.hours).close);
    if (!programs.length) return '';
    if (programs.length === 1) return `${name(programs[0])} runs ${day}${where(programs[0])}, ${when(programs[0])}.`;
    return `${programs.length} ${word('programs', data.words)} run ${day}: ${programs.map((r) => `${name(r)}${where(r)}, ${when(r)}`).join('; ')}.`;
}

/**
 * A room's stretches under, on one line (U7): each count once, with its times after it, in time
 * order ("1 of 2 (1 under), 10:30 AM to 11:00 AM and 12:30 PM to 1:00 PM"). Today and the printed
 * day summary say them alike.
 * @param {readonly ProblemStretch[]} under
 * @param {{ needUnknown?: string | null } | null | undefined} planned
 * @param {CenterWords} [words]
 * @returns {string}
 */
export function underLine(under, planned, words) {
    /** @type {{ what: string, times: string[] }[]} */
    const parts = [];
    for (const s of under) {
        const what = problemWords(s, planned, words);
        const last = parts[parts.length - 1];
        if (last && last.what === what) last.times.push(spoken(s.start, s.end));
        else parts.push({ what, times: [spoken(s.start, s.end)] });
    }
    /** @type {(times: string[]) => string} */
    const list = (times) => (times.length > 1 ? `${times.slice(0, -1).join(', ')} and ${times[times.length - 1]}` : times[0]);
    return parts.map((p) => `${p.what}, ${list(p.times)}`).join('; ');
}
