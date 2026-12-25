import { coverFor, openWeekdays, whyClosed } from 'c/kvellRules';
import { clock, longDate, toMinutes, toTime } from 'c/kvellDateTime';
import { word, Word, aWord, count, plural, closedDaySentence } from 'c/kvellWords';
import { NO_NAME, programWhere, placesById } from 'c/coveragePlaces';
import { failedWords } from 'c/kvellSaveTracker';
import type { Records, Id, DateText, TimeText, DayPlan, PlannedPlace, Stretch, Override, Center, Frozen } from 'kvell/types';
import type { CenterWords } from 'c/kvellWords';

/** a span of the day, in minutes after midnight */
export type Range = { start: number, end: number };
/** a day planned, as the rules or the held day give it */
export type Plan = DayPlan | Frozen<DayPlan>;
/** a room's or program's entry in the plan */
export type Planned = PlannedPlace | Frozen<PlannedPlace>;
/** one stretch of a room's column, ready for the template */
export type GridStretch = { key: string, start: TimeText, end: TimeText, actionable: boolean, hasCovers: boolean, button: boolean,
  fine: Override | Frozen<Override> | null, hidden: boolean, assign: string, label: string, under: boolean, closed: boolean,
  from: number, to: number, className: string, style: string, title: string, ariaLabel: string, have: number | null, need: number | null };
/** what a room's whole day in words reads of a stretch */
export type StripStretch = { under?: boolean, closed?: boolean, from: number, to: number, fine?: unknown, className: string };
export type ProblemStretch = { start: TimeText, end: TimeText, short: number, uniform: boolean, noLead: boolean, unknown: boolean,
  have: number | null, need: number | null };
/** a room or other place, with its nap window and need lines (R64) if it has them */
export type NapTimes = { id?: Id, napStart?: TimeText | null, napEnd?: TimeText | null, needs?: readonly unknown[] };
/** a room not on the day's plan, as a closed day passes it */
export type ClosedPlace = { kind: string, roomId: Id, hours: null };
/** a save's answer, as the frame passes it on */
export type SaveAnswer = { ok?: boolean, error?: unknown };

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
 * teacher working outside them (allowed, D39). An absence, or a time someone isn't available (R61),
 * doesn't stretch it: a whole day of either runs midnight to midnight.
 */
export function timeRange(plan: { hours?: Frozen<import('kvell/types').Hours> | null, teachers?: readonly { segments: readonly Frozen<import('kvell/types').Segment>[] }[] } | null | undefined): Range {
    const hours = plan?.hours ?? DEFAULT_HOURS;
    let start = toMinutes(hours.open);
    let end = toMinutes(hours.close);
    for (const t of plan?.teachers ?? []) {
        for (const s of t.segments) {
            if (s.place !== 'absent' && s.place !== 'notHere') {
                start = Math.min(start, toMinutes(s.start));
                end = Math.max(end, toMinutes(s.end));
            }
        }
    }
    return { start: Math.floor(start / 60) * 60, end: Math.ceil(end / 60) * 60 };
}

/** The time gutter's labels ("7 AM") and the faint lines across the grid at each hour and half hour (D56). */
export function hourMarks(range: Range) {
    const labels: { key: string, label: string, style: string }[] = [];
    const lines: { key: string, className: string, style: string }[] = [];
    for (let m = range.start; m < range.end; m += 30) {
        const top = `top:${(m - range.start) * PX_PER_MINUTE}px`;
        if (m % 60 === 0) labels.push({ key: `h${m}`, label: hourLabel(m), style: top });
        if (m > range.start) lines.push({ key: `l${m}`, className: m % 60 === 0 ? 'line line_hour' : 'line line_half', style: top });
    }
    return { labels, lines };
}

/** The rooms and special programs under at some time in a day's plan: what the day's "under" counts (D83). */
export function placesUnder(plan: Plan) {
    return plan.rooms.filter((r) => r.under.length > 0);
}

/**
 * What happened today across the center, for the summary above the grid. Teachers absent counts only
 * those scheduled to work today; teachers covering counts those in a room by a cover at some point.
 */
export function daySummary(plan: Plan) {
    return {
        roomsUnder: placesUnder(plan).length,
        // R33: a special program is never counted for leads.
        roomsNoLead: plan.rooms.filter((r) => r.kind !== 'program' && r.noLead.length > 0).length,
        roomsUnknown: plan.rooms.filter((r) => r.required.some((q) => q.need === null)).length,
        teachersAbsent: plan.teachers.filter((t) => t.scheduled && t.segments.some((s) => s.place === 'absent')).length,
        teachersCovering: plan.teachers.filter((t) => t.segments.some((s) => s.coverId)).length
    };
}

/** True when a room has something a person should look at today: under, no lead, or an unknown need. */
export function needsAttention(planned: Planned): boolean {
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
 * (D103), and strip is the room's whole day in words, from dayStrip.
 */
export function coverageColumn({ planned, roomName, range, words, covers = [], room }: { planned: Planned | ClosedPlace, roomName: string, range: Range, words?: CenterWords, covers?: readonly { start?: unknown, end?: unknown }[], room?: NapTimes | null }): { needs: string, segments: GridStretch[], strip: { words: string } } {
    // A special program (D106, R27) isn't open or closed: outside its hours it isn't running.
    const program = planned.kind === 'program';
    const w: (k: string) => string = (k) => word(k, words);
    const at: (from: number, to: number) => string = (from, to) => `top:${(from - range.start) * PX_PER_MINUTE}px;height:${(to - from) * PX_PER_MINUTE}px`;
    // Only the covers with both times as text are kept.
    const timed = covers.filter((c) => typeof c.start === 'string' && typeof c.end === 'string') as Stretch[];
    const segments: GridStretch[] = [];
    const add: (from: number, to: number, kinds: string[], said: string, actionable: boolean, count?: string, fine?: Override | Frozen<Override> | null, have?: number | null, need?: number | null) => void = (from, to, kinds, said, actionable, count = '', fine = null, have = null, need = null) => {
        const start = toTime(from);
        const end = toTime(to);
        const title = `${roomName}, ${spoken(start, end)}: ${said}.`;
        const hasCovers = timed.some((c) => toMinutes(c.start) < to && toMinutes(c.end) > from);
        // Choosing it opens the room's pop-up (D187), where a cover is placed or removed and a mark taken back (SHOW-4).
        const ariaLabel = actionable || hasCovers || fine ? `${title} Open the ${w('room')}.` : title;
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
            ariaLabel,
            // Who is there and how many are needed, for the board's dots (D184); null where it isn't open or the need is unknown.
            have,
            need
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
    const need: (number | null)[] = Array(slots).fill(0);
    const have: number[] = Array(slots).fill(0);
    const noLead: boolean[] = Array(slots).fill(false);
    const fineId: string[] = Array(slots).fill('');
    const mark: <S extends Stretch>(list: readonly S[], fn: (i: number, s: S) => void) => void = (list, fn) => {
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
    // SHOW-810: a room with need lines can need nobody with children there, or none to speak of (a gate).
    const nobody = room?.needs?.length ? 'nobody needed' : `no ${plural('child', words)}, nobody needed`;
    const key: (i: number) => string = (i) => `${need[i]}|${have[i]}|${noLead[i]}|${fineId[i]}`;
    for (let i = 0; i < slots; ) {
        let j = i;
        while (j < slots && key(j) === key(i)) j++;
        const n = need[i];
        const h = have[i];
        const kinds: string[] = [];
        const parts: string[] = [];
        const fine = overrides.get(fineId[i]) ?? null;
        if (n === null) {
            kinds.push('unknown');
            parts.push(`${count(h, 'teacher', words)}, need unknown: ${needUnknownWords(planned, words).why}`);
        } else {
            // Said plainly: "3 teachers, needs 2", never "3 of 2 teachers" (U13). The grid shows "3 of 2".
            parts.push(n === 0 && h === 0 ? nobody : `${count(h, 'teacher', words)}, needs ${n}`);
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
        const said = fine ? `${parts.join(', ')}. ${fineWords(fine, words)}` : parts.join(', ');
        add(open + i * STEP, open + j * STEP, kinds, said, kinds.includes('under') || kinds.includes('nolead'), shown, fine, h, n);
        i = j;
    }
    if (close < range.end) add(close, range.end, ['closed'], program ? 'finished' : 'closed', false);
    return { needs: needsText(planned, words, room), segments, strip: dayStrip(segments, range, words) };
}

/** SHOW-60: "Marked fine by Dana until 11:15 AM: fewer children" ("Marked fine until …" when nobody is named). */
export function fineWords(fine: { by?: string | null, until: TimeText }, words?: CenterWords): string {
    const by = fine.by?.trim() ? ` by ${fine.by.trim()}` : '';
    return `Marked fine${by} until ${clock(fine.until)}: fewer ${plural('child', words)}`;
}

/** " seg_tiny" for a stretch too short to hold its count clear of its edges (U24). */
function sizeClass(px: number): string {
    return px < TINY_PX ? ' seg_tiny' : '';
}

/**
 * A room's whole day in words, for hover and screen readers (D184: no strip drawn under its name):
 * its stretches under, joined where they meet ("Under 9:00 AM to 11:00 AM and 1:00 PM to 1:30 PM.").
 * Returns { words }.
 */
export function dayStrip(segments: readonly StripStretch[], range: Range, words?: CenterWords): { words: string } {
    const runs: { kind: string, from: number, to: number }[] = [];
    for (const s of segments) {
        const kind = s.under ? 'under' : s.closed ? 'closed' : '';
        const last = runs.at(-1);
        if (!kind) continue;
        if (last && last.kind === kind && last.to === s.from) last.to = s.to;
        else runs.push({ kind, from: s.from, to: s.to });
    }
    const unders = runs.filter((r) => r.kind === 'under').map((r) => spoken(toTime(r.from), toTime(r.to)));
    // Stretches marked fine (R20) aren't under, and aren't said as covered either (SHOW-60).
    const fines: { from: number, to: number }[] = [];
    for (const s of segments.filter((x) => x.fine)) {
        const last = fines.at(-1);
        if (last && last.to === s.from) last.to = s.to;
        else fines.push({ from: s.from, to: s.to });
    }
    const fine = fines.length ? ` Marked fine ${fines.map((f) => spoken(toTime(f.from), toTime(f.to))).join(' and ')}.` : '';
    let said: string;
    if (runs.length === 1 && runs[0].kind === 'closed' && runs[0].from === range.start && runs[0].to === range.end) said = 'Closed today.';
    else if (unders.length) said = `${Word('under', words)} ${unders.join(' and ')}.${fine}`;
    else if (segments.some((s) => s.className.includes('kv-mark-unknown'))) said = `Need unknown.${fine}`;
    else said = fine ? fine.trim() : 'Fully staffed all day.';
    return { words: said };
}

/**
 * What the room needs, as a decision needs it: "Needs 2", "Needs 2, 1 at nap", "Needs ?", or closed.
 * "X to Y" is kept for ratios only. Where a need line makes the need what it is (`by`, R64), it is said
 * by the line's name after the rest ("Needs 3, 4 at Swim", SHOW-810). Should the rest change other than
 * at nap, the most it needs is said ("Needs up to 3"); a line with no name is part of the rest. A named
 * line that makes the need nobody is said too ("Needs 3, no teachers at Away").
 */
export function needsText(planned: Planned | ClosedPlace, words?: CenterWords, room?: NapTimes | null): string {
    if (!planned.hours) return 'Closed today';
    if (planned.required.some((r) => r.need === null)) return 'Needs ?';
    // No need is unknown past the line above, so each is a number.
    const needed = planned.required.filter((r) => (r.need as number) > 0);
    const named = planned.required.filter((r) => r.by?.trim());
    const none = `no ${word('teachers', words)}`;
    if (needed.length === 0 && named.length === 0) return `Needs ${none}`;
    const most = `Needs up to ${Math.max(...needed.map((r) => r.need as number))}`;
    // The room and its nap times are read only once Boolean() has said they are there.
    // Nap's alone only when it starts and ends in it: where nap changes nothing, one stretch runs on past it.
    const napping: (r: Stretch) => boolean = (r) => Boolean(room?.napStart && room?.napEnd) && r.start >= ((room as NapTimes).napStart as TimeText) && r.end <= ((room as NapTimes).napEnd as TimeText);
    const rest = needed.filter((r) => !r.by?.trim());
    const values = [...new Set(rest.map((r) => r.need))];
    const day = [...new Set(rest.filter((r) => !napping(r)).map((r) => r.need))];
    const nap = [...new Set(rest.filter(napping).map((r) => r.need))];
    const said: string[] = [];
    if (day.length === 1 && nap.length === 1 && values.length > 1) said.push(`${day[0]}, ${nap[0]} at ${word('nap', words)}`);
    else if (values.length > 1) return most;
    // Beside a line's need, one said only of nap time says so.
    else if (values.length === 1) said.push(named.length && !day.length ? `${values[0]} at ${word('nap', words)}` : `${values[0]}`);
    said.push(...new Set(named.map((r) => `${r.need || none} at ${(r.by as string).trim()}`)));
    return `Needs ${said.join(', ')}`;
}

/**
 * Which rooms of a sideways-scrolling grid are wholly in view: { first, last, count } (1-based), or
 * null when everything fits or the width isn't known yet. scrollLeft and width are the scroller's;
 * the time gutter (64px) stays put on the left. widths: each column's width when they differ (a
 * room widened in place, columns stretched to fill); otherwise each is COLUMN_PX.
 */
export function shownColumns({ scrollLeft, width, count, widths }: { scrollLeft: number, width?: number | null, count: number, widths?: readonly number[] | null }): { first: number, last: number, count: number } | null {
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
export function fillColumns(width: number, count: number): number {
    const room = width - GUTTER_PX;
    if (!(room > COLUMN_PX) || !count) return COLUMN_PX;
    const fit = Math.max(1, Math.min(count, Math.floor(room / COLUMN_PX)));
    return Math.floor((room / fit) * 100) / 100;
}

/** The clock at the center now, "13:05", in its time zone (the browser's when it isn't usable). */
export function clockIn(timeZone: string | null | undefined, nowMs: number): string {
    let parts: Intl.DateTimeFormatPart[];
    try {
        parts = new Intl.DateTimeFormat('en-GB', { timeZone: timeZone || undefined, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(nowMs));
    } catch {
        parts = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(nowMs));
    }
    // Both formats ask for the hour and the minute, so each part is there.
    const part: (type: string) => string = (type) => (parts.find((p) => p.type === type) as Intl.DateTimeFormatPart).value;
    return `${part('hour')}:${part('minute')}`;
}

/**
 * The days a week view shows: the center's open weekdays (1 Monday to 7 Sunday, as the rules read
 * them, R34), or every day when it opens on none, each then shown closed as the rules plan it. One
 * room's week, one teacher's week and their usual schedule all show these, so they show the same
 * days (U13).
 */
export function weekDays(center: Center | undefined): number[] {
    const open = openWeekdays(center);
    return open.length ? open : [1, 2, 3, 4, 5, 6, 7];
}

// ---------- closed days ----------

/**
 * Why the center is closed on a date, in words (D104, D152), as the rules give it (whyClosed, R34): the
 * name of each special day that closes the whole center ("Labor Day"), else nothing: a weekday it
 * never opens, or a special day with no name, says no more than the sentence does.
 */
function closedDayWhy(data: Records | null | undefined, date: DateText): string {
    const why = whyClosed(data?.center, date);
    return why?.specialDays?.length ? why.specialDays.join(', ') : '';
}

/**
 * A closed day in one short sentence (D104, D152): "Not open today." on today, else "Not open on
 * Saturday, December 12.", a special day's name after it ("Not open today. Labor Day.") (always the
 * date when `today` isn't given). Every closed-day sentence with why is made here (SHOW-107).
 */
export function closedDayText(data: Records | null | undefined, date: DateText, today?: DateText | null): string {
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
export function unworkableText(who: string | null | undefined, held?: { stopped?: boolean } | null | undefined, words?: CenterWords): string {
    if (held?.stopped) return RULES_STOPPED_TEXT;
    const why = `Check the ${word('center', words)}'s opening hours in Setup.`;
    return who ? `${who} can't be planned yet. ${why}` : why;
}
export function unworkableShort(held?: { stopped?: boolean } | null | undefined): string {
    return held?.stopped ? 'Reload page' : UNWORKABLE_SHORT;
}

// ---------- problem bands ----------

/**
 * A room's problems as unbroken stretches of the same kinds of problem, within `range` (minutes):
 * [{ start, end, short, uniform, noLead, unknown, have, need }], where short is the most under in
 * the stretch and uniform says whether it stays that number throughout; have and need are the
 * teachers present and needed when they hold through the stretch, else null. Shared by the grid's bands and the
 * home's tracks, so both split and word problems the same way.
 */
export function problemStretches(planned: Planned, range: Range): ProblemStretch[] {
    const slots = Math.max(0, (range.end - range.start) / STEP);
    const short: number[] = Array(slots).fill(0);
    const noLead: boolean[] = Array(slots).fill(false);
    const unknown: boolean[] = Array(slots).fill(false);
    const counts: string[] = Array(slots).fill('');
    const mark: <S extends Stretch>(list: readonly S[], fn: (i: number, s: S) => void) => void = (list, fn) => {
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
    const kinds: (k: number) => string = (k) => `${short[k] > 0}|${noLead[k]}|${unknown[k]}`;
    const stretches: ProblemStretch[] = [];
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
 */
export function needUnknownWords(planned: { needUnknown?: string | null } | null | undefined, words?: CenterWords): { why: string, fix: string } {
    const w: (k: string) => string = (k) => word(k, words);
    switch (planned?.needUnknown) {
        case 'badCount':
            return { why: `the ${w('child')} count can't be worked out`, fix: `the ${w('child')} count needs fixing` };
        case 'badStaffCount':
            return { why: "the staff it needs can't be worked out", fix: 'the number of staff it needs must be a whole number' };
        case 'unclearNeed':
            return { why: "the staff it needs can't be worked out", fix: `enter a number of staff, or ${aWord('ageGroup', words)} and its number of ${plural('child', words)}` };
        case 'invalidRatio':
            return { why: `the ${w('ratio')} can't be worked out`, fix: `the ${w('ratio')} needs fixing` };
        case 'noAgeGroup':
            return { why: `it has no ${w('ageGroup')}`, fix: `it has no ${w('ageGroup')}; choose its ${w('ageGroup')}` };
        case 'badNeedLine':
            return { why: "the staff it needs can't be worked out", fix: 'one of the lines saying what it needs must be fixed' };
        case 'missingAgeGroup':
            return { why: `its ${w('ageGroup')} isn't on the list`, fix: `its ${w('ageGroup')} isn't on the list; choose another` };
        default:
            return { why: "it can't be worked out", fix: 'check its setup' };
    }
}

/**
 * A problem stretch in words, its count first as the grid shows it (D70): "1 of 2 (1 under)", or
 * "1 under" / "up to 2 under" when the count changes within it, "no lead", "Need unknown: …".
 */
export function problemWords(stretch: { unknown?: boolean, short?: number, uniform?: boolean, noLead?: boolean, have?: number | null, need?: number | null }, planned: { needUnknown?: string | null } | null | undefined, words?: CenterWords): string {
    const w: (k: string) => string = (k) => word(k, words);
    const parts: string[] = [];
    if (stretch.unknown) parts.push(`Need unknown: ${needUnknownWords(planned, words).why}`);
    if (stretch.short && typeof stretch.have === 'number' && typeof stretch.need === 'number') parts.push(`${stretch.have} of ${stretch.need} (${stretch.short} ${w('under')})`);
    else if (stretch.short) parts.push(stretch.uniform ? `${stretch.short} ${w('under')}` : `up to ${stretch.short} ${w('under')}`);
    if (stretch.noLead) parts.push(`no ${w('lead')}`);
    return parts.join(', ');
}

// ---------- removing a cover ----------

/** ACT-77 (D163): what a stand-in taken out says: "Took Sam Example out of Ana Example's place on Mon, Dec 7." */
export function takenOutText({ teacher, absent, on = '' }: { teacher: string, absent: string, on?: string }, answer: SaveAnswer): string {
    if (answer.ok) return `Took ${teacher} out of ${absent}'s place${on}.`;
    return failedWords(`${teacher} wasn't taken out of ${absent}'s place${on}`, answer.error);
}

/**
 * What is said once a cover's removal is answered (ACT-18), in the center's words: who no longer
 * covers which room and when, or that it wasn't removed and why, in the refusal's own words.
 * `on` names the day (" on Tuesday, December 8") or is empty for the day shown.
 */
export function coverRemovedText({ teacher, room, on = '', start, end }: { teacher: string, room: string, on?: string, start: unknown, end: unknown }, answer: SaveAnswer, words?: CenterWords): string {
    if (answer.ok) return `Removed: ${teacher} is no longer ${word('covering', words)} ${room}${on}, ${spoken(start, end)}.`;
    return failedWords(`${Word('cover', words)} for ${teacher} in ${room}${on} wasn't removed`, answer.error);
}

/**
 * ACT-65: after a cover saved, the same room's other times under that day for which the facts show
 * the same teacher free: on shift and in no room for the whole of it. Never a time that would take
 * their break or planning time, or one they aren't scheduled for, and never another teacher: Kvell
 * only offers to repeat the admin's own choice (D23, D36). data and plan: the records held and the
 * day planned from them; returns [{ start, end }] in the day's order.
 */
export function alsoCoverTimes(data: Records, plan: Plan | null | undefined, roomId: Id, teacherId: Id): Stretch[] {
    const room = plan?.rooms?.find((r) => r.roomId === roomId);
    if (!room) return [];
    return room.under
        .filter((u) => {
            // The room was found in the plan, so there is one; the option is read once Boolean() has said it is there.
            const option = coverFor(data, (plan as Plan).date, roomId, u.start, u.end).options.find((o) => o.teacherId === teacherId);
            return Boolean(option) && (option as NonNullable<typeof option>).facts.every((f) => f.status === 'onShift');
        })
        .map((u) => ({ start: u.start, end: u.end }));
}

// ---------- names and time ----------

/** "07:30" and "18:00" read aloud as "7:30 AM to 6:00 PM", the way the hour labels show time. */
export function spoken(start: unknown, end: unknown): string {
    return `${clock(start)} to ${clock(end)}`;
}

function hourLabel(minutes: number): string {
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
 */
export function programLine(data: Records | null | undefined, programId: Id | null | undefined, hours?: { start?: TimeText | null, end?: TimeText | null } | null): string {
    const p = (data?.programs ?? []).find((x) => x.id === programId);
    if (!p) return NO_NAME;
    const parts = [p.name?.trim() || NO_NAME];
    // The program was found in the records just above.
    const where = programWhere(data as Records, p).text;
    if (where) parts.push(where);
    const start = hours?.start || p.start;
    const end = hours?.end || p.end;
    if (start && end && /^\d{2}:\d{2}$/.test(start) && /^\d{2}:\d{2}$/.test(end)) parts.push(spoken(start, end));
    // A blank is null, or '' on Windows (Program's type).
    if (p.staffNeeded !== null && p.staffNeeded !== undefined && p.staffNeeded !== '') parts.push(`needs ${p.staffNeeded}`);
    else if (p.ageGroupId) {
        const group = (data?.ageGroups ?? []).find((g) => g.id === p.ageGroupId)?.name?.trim() || NO_NAME;
        const n = Number(p.childCount);
        parts.push(Number.isFinite(n) && p.childCount !== null && p.childCount !== '' ? `${group}, ${count(n, 'child', data?.words)}` : group);
    }
    return parts.join(' · ');
}

/**
 * Where a special program is, after its name: "in Pre-K 1" for a room, "in the Gym" for a place
 * typed (no "the" added when the place already starts with one, or has a number in it, like "Room 4");
 * blank when neither is set.
 */
export function programPlaceText(data: Records | null | undefined, programId: Id | null | undefined): string {
    // Where it is comes from the places (R27); only the words around it are worked out here.
    // A missing id finds no place.
    const p = placesById(data).get(programId as Id);
    if (p?.kind !== 'program' || !p.place) return '';
    if (p.placeRoomId) return `in ${p.place}`;
    return /^(the|a|an)\s/i.test(p.place) || /\d/.test(p.place) ? `in ${p.place}` : `in the ${p.place}`;
}

/**
 * SHOW-121: the special programs running on a closed day, after the closed-day sentence: "Saturday
 * Family Gym runs today in the Gym, 9:00 AM to 12:00 PM." or, for several, "2 special programs run
 * today: A in the Gym, 9:00 AM to 12:00 PM; B in Pre-K 1, 3:30 PM to 6:00 PM." `day` names the day:
 * "today" unless given ("that day" for another day's printed summary, SETUP-96).
 */
export function programsRunText(data: Records, plan: Plan | null | undefined, day: string = 'today'): string {
    const programs = (plan?.rooms ?? []).filter((r) => r.kind === 'program');
    const where: (r: Planned) => string = (r) => {
        const at = programPlaceText(data, r.programId);
        return at ? ` ${at}` : '';
    };
    const name: (r: Planned) => string = (r) => r.name?.trim() || NO_NAME;
    // Read as the code always has: a program on the day's plan is one running that day, with its hours.
    const when: (r: Planned) => string = (r) => spoken((r.hours as Frozen<import('kvell/types').Hours>).open, (r.hours as Frozen<import('kvell/types').Hours>).close);
    if (!programs.length) return '';
    if (programs.length === 1) return `${name(programs[0])} runs ${day}${where(programs[0])}, ${when(programs[0])}.`;
    return `${programs.length} ${word('programs', data.words)} run ${day}: ${programs.map((r) => `${name(r)}${where(r)}, ${when(r)}`).join('; ')}.`;
}

/**
 * A room's stretches under, on one line (U7): each count once, with its times after it, in time
 * order ("1 of 2 (1 under), 10:30 AM to 11:00 AM and 12:30 PM to 1:00 PM"). Today and the printed
 * day summary say them alike.
 */
export function underLine(under: readonly ProblemStretch[], planned: { needUnknown?: string | null } | null | undefined, words?: CenterWords): string {
    const parts: { what: string, times: string[] }[] = [];
    for (const s of under) {
        const what = problemWords(s, planned, words);
        const last = parts[parts.length - 1];
        if (last && last.what === what) last.times.push(spoken(s.start, s.end));
        else parts.push({ what, times: [spoken(s.start, s.end)] });
    }
    const list: (times: string[]) => string = (times) => (times.length > 1 ? `${times.slice(0, -1).join(', ')} and ${times[times.length - 1]}` : times[0]);
    return parts.map((p) => `${p.what}, ${list(p.times)}`).join('; ');
}
