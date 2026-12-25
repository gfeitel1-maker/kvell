/**
 * When a job takes a person, as it is kept (the rules' R63, made by their `takenFrom`), read, opened out and put together by the
 * keeper: docs/engineering/access-taken.md. memoryDoor asks it; the keeper in Rust does the same (core/engine/door/src/taken.rs),
 * held to it by the shared cases and the twin run. Nothing here plans anything: only the rules know when someone is taken.
 */

/** The version of the rules' answers a kept form must carry (`TAKEN_VERSION` in core/engine/rules; scripts/taken.test.js holds them together). */
export const TAKEN_VERSION = 1;
/** The longest a kept form may be, as JSON. */
export const LONGEST = 100000;

type Time = { start: string; end: string };
export type Kept = { version: number; stretches: { from: string; to: string | null; weeks: Time[][][] }[]; days: { date: string; times: Time[] }[] };
/** A stretch of one day, in minutes from its midnight. */
export type Stretch = { date: string; start: number; end: number };

const DAY = 1440;
const MINUTE = 60000;
const MOST_WEEKS = 8; // R45: the longest cycle

const isRecord = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const dayNumber = (date: string): number => Date.parse(`${date}T00:00:00Z`) / 86400000;
const dateOf = (day: number): string => new Date(day * 86400000).toISOString().slice(0, 10);
/** A real date written "YYYY-MM-DD". */
export function isDay(x: unknown): x is string {
    if (typeof x !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(x)) return false;
    const at = Date.parse(`${x}T00:00:00Z`);
    return !Number.isNaN(at) && new Date(at).toISOString().startsWith(x);
}
export const plusDays = (date: string, n: number): string => dateOf(dayNumber(date) + n);
/** The dates in any text of a record's fields: what a change says it is about. */
export const datesIn = (fields: unknown): string[] => (isRecord(fields) ? Object.values(fields) : []).flatMap((v) => (typeof v === 'string' ? (v.match(/\d{4}-\d{2}-\d{2}/g) ?? []) : [])).filter(isDay);
/** A moment as the door writes one, or null. */
export function momentOf(x: unknown): number | null {
    if (typeof x !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(x)) return null;
    const at = Date.parse(x);
    return !Number.isNaN(at) && new Date(at).toISOString() === x ? at : null;
}

/** "HH:MM", up to 24:00, in minutes; null for anything else. */
function minutesOf(x: unknown): number | null {
    if (typeof x !== 'string' || !/^\d{2}:[0-5]\d$/.test(x)) return null;
    const total = Number(x.slice(0, 2)) * 60 + Number(x.slice(3));
    return total <= DAY ? total : null;
}
const timeOf = (m: number): string => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

/** A day's times, in order and never meeting, or null. */
function timesOf(x: unknown): Time[] | null {
    if (!Array.isArray(x)) return null;
    const out: Time[] = [];
    let last = -1;
    for (const t of x) {
        const [start, end] = isRecord(t) ? [minutesOf(t['start']), minutesOf(t['end'])] : [null, null];
        if (start === null || end === null || start >= end || start <= last) return null;
        last = end;
        out.push({ start: timeOf(start), end: timeOf(end) });
    }
    return out;
}

/** The kept form, read whole or not at all (null): only what `takenFrom` writes, and nothing else it says. */
export function readKept(x: unknown): Kept | null {
    if (!isRecord(x) || typeof x['version'] !== 'number' || !Array.isArray(x['stretches']) || !x['stretches'].length || !Array.isArray(x['days'])) return null;
    const stretches: Kept['stretches'] = [];
    let next: string | null = null; // the day the next stretch begins on
    for (const s of x['stretches']) {
        const isLast = stretches.length === x['stretches'].length - 1;
        if (!isRecord(s) || !isDay(s['from']) || (next !== null && s['from'] !== next)) return null;
        const { from, to, weeks } = s as { from: string; to: unknown; weeks: unknown };
        if (isLast ? to !== null : !isDay(to) || to < from) return null;
        if (!Array.isArray(weeks) || !weeks.length || weeks.length > MOST_WEEKS) return null;
        const read = weeks.map((week) => (Array.isArray(week) && week.length === 7 ? week.map(timesOf) : [null]));
        if (read.flat().includes(null)) return null;
        stretches.push({ from, to: to as string | null, weeks: read as Time[][][] });
        next = isLast ? null : plusDays(to as string, 1);
    }
    const days: Kept['days'] = [];
    for (const d of x['days']) {
        const times = isRecord(d) ? timesOf(d['times']) : null;
        const date = isRecord(d) ? d['date'] : null;
        if (!times || !isDay(date) || date < (days.at(-1)?.date ?? stretches[0].from) || date === days.at(-1)?.date) return null;
        days.push({ date, times });
    }
    const kept = { version: x['version'], stretches, days };
    return JSON.stringify(kept).length <= LONGEST ? kept : null;
}

/** The times a stretch's weeks give a day in it: the first of them is the week (Monday to Sunday) its first day is in. */
function timesIn(s: Kept['stretches'][number], day: number): Time[] {
    const first = dayNumber(s.from);
    const at = (day - (first - ((((first + 3) % 7) + 7) % 7))) % (s.weeks.length * 7); // 1970-01-01 was a Thursday
    return s.weeks[Math.floor(at / 7)][at % 7];
}

/** What was kept, opened out for the days from one date to another. A day before the first kept has none. */
export function opened(kept: Kept, from: string, to: string): Stretch[] {
    const single = new Map(kept.days.map((d) => [d.date, d.times]));
    const out: Stretch[] = [];
    for (let day = dayNumber(from); day <= dayNumber(to); day++) {
        const date = dateOf(day);
        const s = kept.stretches.filter((x) => x.from <= date).at(-1);
        for (const t of single.get(date) ?? (s ? timesIn(s, day) : [])) out.push({ date, start: minutesOf(t.start) as number, end: minutesOf(t.end) as number });
    }
    return out;
}

/** Whether a stretch goes on as `last` did, every day of it, so the two are one. */
function goesOn(last: Kept['stretches'][number], next: Kept['stretches'][number]): boolean {
    const first = dayNumber(next.from);
    const repeats = first + last.weeks.length * next.weeks.length * 7 - 1;
    const end = next.to === null ? repeats : Math.min(dayNumber(next.to), repeats);
    for (let day = first; day <= end; day++) if (JSON.stringify(timesIn(last, day)) !== JSON.stringify(timesIn(next, day))) return false;
    return true;
}

/** What was kept until the day `made` begins, and `made` from there on; `made` alone where the two would be too long to keep. */
export function putOn(kept: Kept | null, made: Kept): Kept {
    const [{ from }] = made.stretches;
    const before = (kept?.stretches ?? []).filter((s) => s.from < from);
    const last = before.pop();
    if (!kept || !last) return made;
    const [first, ...rest] = made.stretches;
    const joined = goesOn(last, first) ? [{ ...last, to: first.to }] : [{ ...last, to: plusDays(from, -1) }, first];
    const out = { version: made.version, stretches: [...before, ...joined, ...rest], days: [...kept.days.filter((d) => d.date < from), ...made.days] };
    return JSON.stringify(out).length <= LONGEST ? out : made;
}

/** Whether two kept forms say the same, whichever version made them. */
export const saysTheSame = (a: Kept | null, b: Kept): boolean => a !== null && JSON.stringify([a.stretches, a.days]) === JSON.stringify([b.stretches, b.days]);

// ---------- two time zones ----------

const clocks = new Map<string, Intl.DateTimeFormat>();
/** The clock on the wall in `zone` at an instant, as an instant of its own: that date and time read as UTC. */
function wallAt(at: number, zone: string): number {
    let clock = clocks.get(zone);
    if (!clock) clocks.set(zone, clock = new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }));
    const p = Object.fromEntries(clock.formatToParts(new Date(at)).map(({ type, value }) => [type, Number(value)])) as Record<'year' | 'month' | 'day' | 'hour' | 'minute', number>;
    return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
}
/** A time on the wall in one zone, on the wall in another. One the clocks skip is the time they show then. */
function onOtherWall(wall: number, from: string, to: string): number {
    const near = wall - (wallAt(wall, from) - wall);
    return wallAt(wall - (wallAt(near, from) - near), to);
}
/**
 * A stretch of a day in one zone, as the days and times it is in another: two, when midnight falls in it there. Time out without a
 * start or an end runs from or to midnight there, so that no odd hour says how far off the other zone is.
 */
export function inZone({ date, start, end }: { date: string, start: number | null, end: number | null }, from: string, to: string): Stretch[] {
    const midnight = dayNumber(date) * DAY;
    const [begun, ended] = [start, end].map((m) => (m === null ? null : onOtherWall((midnight + m) * MINUTE, from, to) / MINUTE));
    const first = begun ?? Math.floor(((ended ?? midnight + DAY) - 1) / DAY) * DAY;
    const last = ended ?? (Math.floor(first / DAY) + 1) * DAY;
    const out: Stretch[] = [];
    for (let day = Math.floor(first / DAY); day * DAY < last; day++) {
        const [s, e] = [Math.max(first - day * DAY, 0), Math.min(last - day * DAY, DAY)];
        if (s < e) out.push({ date: dateOf(day), start: s, end: e });
    }
    return out;
}

/** One list of what is in several: in order, joined where they meet, so nobody can tell what came from where. */
export function merged(all: Stretch[]): { date: string; start: string; end: string }[] {
    const out: Stretch[] = [];
    for (const s of [...all].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.start - b.start))) {
        const last = out.at(-1);
        if (last && last.date === s.date && s.start <= last.end) last.end = Math.max(last.end, s.end);
        else out.push({ ...s });
    }
    return out.map((s) => ({ date: s.date, start: timeOf(s.start), end: timeOf(s.end) }));
}
