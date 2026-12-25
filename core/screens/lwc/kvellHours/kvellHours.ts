/**
 * Hours for payroll (D199, a center setting; LEAVE-500, LEAVE-501): a center's pay periods, each person's
 * hours over one, worked out day by day by the coverage rules (R60), and the spreadsheet of them.
 *
 * Plain TypeScript with no Salesforce code, so every part shows and downloads the same. Kvell is a double
 * check, never where pay is decided (D122): minutes only, no rates, nothing judged overtime, nothing kept
 * (ACCESS-6). The reasons of time out come from the absences here, on Time off only (D25); the rules never
 * read one.
 *
 * Types: written in TypeScript (`npm run types`), from core/types/kvell.d.ts.
 */
import { addDays, weekLabel, fullDate } from 'c/kvellDateTime';
import { dayHours, compareNames } from 'c/kvellRules';
import { Word } from 'c/kvellWords';
import type { Records, DateText, Id, Center, PayPeriod, DayHours } from 'kvell/types';
import type { WriteSheet, WriteCell } from 'c/kvellSheets';

/** a pay period, both days included */
export type Period = { from: DateText, to: DateText };
/** one person's day, in minutes, time out by reason */
export type HoursDay = { date: DateText, teacherId: Id, name: string, employeeNumber: string, worked: number, break: number, timeOut: Record<string, number>,
  usual: number, beyond: number, asNeeded: number, breakLost: boolean, breakLostMinutes: number, breakLostTo: DayHours['breakLostTo'], plannedAway: number };
/** one person's pay period, in minutes */
export type HoursTotal = { teacherId: Id, name: string, employeeNumber: string, worked: number, break: number, timeOut: Record<string, number>, beyond: number,
  asNeeded: number, days: number, breaksLost: number, breakLostMinutes: number, plannedAway: number };
/** `employeeNumber` is the teacher's ID number (DATA-63): people who share a name keep their own rows, told apart by it */
export type Hours = { period: Period, reasons: string[], days: HoursDay[], totals: HoursTotal[], breaksInTotals: boolean, anyAway: boolean };

/** LEAVE-500: a pay period is at most 31 days, which every center's choice fits. */
export const MOST_DAYS = 31;
/** Time out whose absence gives no reason. */
export const NO_REASON = 'No reason given';
/** A Monday, from which weekly periods run when a center hasn't said (Setup always asks for a first day). */
const SOME_MONDAY = '2024-01-01';

export const PAY_PERIOD_NAMES: Record<PayPeriod, string> = Object.freeze({
    weekly: 'Weekly',
    twoWeeks: 'Every two weeks',
    twiceMonthly: 'Twice a month (the 1st to the 15th, the 16th to the end)',
    monthly: 'Monthly'
});

/** Days from one date to another (negative when `b` is earlier). */
const daysBetween = (a: DateText, b: DateText) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);

/** The last day of a date's month. */
const monthEnd = (date: DateText): DateText => addDays(`${addDays(`${date.slice(0, 8)}28`, 4).slice(0, 8)}01`, -1);

/** SETUP-500: the center's pay period, weekly unless it says. */
export function payPeriodOf(center: Center | null | undefined): PayPeriod {
    const p = center?.payPeriod;
    return p && Object.hasOwn(PAY_PERIOD_NAMES, p) ? p : 'weekly';
}

/**
 * LEAVE-500: the pay period a date is in. Weekly and every two weeks run on, and back, from the center's
 * first day of one; twice a month is the 1st to the 15th and the 16th to the month's end; monthly a month.
 */
export function periodOf(center: Center | null | undefined, date: DateText): Period {
    const kind = payPeriodOf(center);
    if (kind === 'monthly') return { from: `${date.slice(0, 8)}01`, to: monthEnd(date) };
    if (kind === 'twiceMonthly') {
        return Number(date.slice(8)) <= 15
            ? { from: `${date.slice(0, 8)}01`, to: `${date.slice(0, 8)}15` }
            : { from: `${date.slice(0, 8)}16`, to: monthEnd(date) };
    }
    const length = kind === 'twoWeeks' ? 14 : 7;
    const anchor = center?.payPeriodFrom || SOME_MONDAY;
    const from = addDays(anchor, Math.floor(daysBetween(anchor, date) / length) * length);
    return { from, to: addDays(from, length - 1) };
}

/**
 * LEAVE-500: the pay periods to choose from: the last complete one first, then the one under way, then
 * the `earlier` complete ones before them, newest first.
 */
export function payPeriods(center: Center | null | undefined, today: DateText, earlier: number = 5): (Period & { label: string, current: boolean })[] {
    const current = periodOf(center, today);
    const named: (p: Period, now?: boolean) => Period & { label: string, current: boolean } = (p, now = false) => ({ ...p, label: `${weekLabel(p.from, p.to)}${now ? ' (so far)' : ''}`, current: now });
    const out = [];
    let p = periodOf(center, addDays(current.from, -1));
    out.push(named(p), named(current, true));
    for (let i = 0; i < earlier; i++) {
        p = periodOf(center, addDays(p.from, -1));
        out.push(named(p));
    }
    return out;
}

/** The dates of a period, both ends included. */
export function datesIn(period: Period): DateText[] {
    const n = daysBetween(period.from, period.to);
    if (!(n >= 0) || n >= MOST_DAYS) throw new Error(`A pay period is 1 to ${MOST_DAYS} days.`);
    return Array.from({ length: n + 1 }, (_, i) => addDays(period.from, i));
}

/**
 * LEAVE-500, R60: each person's hours over a pay period, day by day and in total, from the records held.
 * Time out is by its absence's reason (D25: Time off only). "Breaks added to the totals" (SETUP-500) adds
 * break minutes to each worked total; it changes nothing else.
 */
export function hoursFor(data: Records, period: Period): Hours {
    const dates = datesIn(period);
    const names = new Map((data.teachers ?? []).map((t) => [t.id, t.name ?? '']));
    // D235, D280: each teacher's ID number, so two people with the same name are told apart, each keeping their own row.
    const numbers = new Map((data.teachers ?? []).map((t) => [t.id, String(t.employeeNumber ?? '').trim()]));
    const reasonOf = new Map((data.absences ?? []).map((a) => [a.id, (a.reason ?? '').trim() || NO_REASON]));
    const days: HoursDay[] = [];
    for (const date of dates) {
        for (const h of (dayHours(data, date) as readonly DayHours[])) {
            const timeOut: Record<string, number> = {};
            for (const t of h.timeOut) {
                const reason = reasonOf.get(t.absenceId) ?? NO_REASON;
                timeOut[reason] = (timeOut[reason] ?? 0) + t.minutes;
            }
            days.push({ date, teacherId: h.teacherId, name: names.get(h.teacherId) ?? '', employeeNumber: numbers.get(h.teacherId) ?? '', worked: h.worked, break: h.break, timeOut, usual: h.usual, beyond: h.beyond, asNeeded: h.asNeeded, breakLost: h.breakLost, breakLostMinutes: h.breakLostMinutes, breakLostTo: h.breakLostTo, plannedAway: h.plannedNotHere ?? 0 });
        }
    }
    const breaksInTotals = Boolean(data.center?.breaksInTotals);
    const byPerson: Map<Id, HoursTotal> = new Map();
    for (const d of days) {
        const t = byPerson.get(d.teacherId) ?? { teacherId: d.teacherId, name: d.name, employeeNumber: d.employeeNumber, worked: 0, break: 0, timeOut: {}, beyond: 0, asNeeded: 0, days: 0, breaksLost: 0, breakLostMinutes: 0, plannedAway: 0 };
        t.worked += d.worked + (breaksInTotals ? d.break : 0);
        t.break += d.break;
        t.beyond += d.beyond;
        t.asNeeded += d.asNeeded;
        if (d.worked > 0) t.days += 1;
        if (d.breakLost) t.breaksLost += 1;
        t.breakLostMinutes += d.breakLostMinutes;
        t.plannedAway += d.plannedAway;
        for (const [r, m] of Object.entries(d.timeOut)) t.timeOut[r] = (t.timeOut[r] ?? 0) + m;
        byPerson.set(d.teacherId, t);
    }
    const byName: (a: { name: string }, b: { name: string }) => number = (a, b) => compareNames(a.name, b.name);
    // TEACH-671: people are kept apart by who they are, never by name: two people erased, both "Former teacher" with no ID
    // number, keep a row each, in one order every time.
    const totals = [...byPerson.values()].sort((a, b) => byName(a, b) || a.employeeNumber.localeCompare(b.employeeNumber) || String(a.teacherId).localeCompare(String(b.teacherId)));
    const order = new Map(totals.map((t, i) => [t.teacherId, i]));
    days.sort((a, b) => (order.get(a.teacherId) ?? 0) - (order.get(b.teacherId) ?? 0) || a.date.localeCompare(b.date));
    // The center's own reasons in its order, then any other an absence gives, then none given.
    const used = new Set(days.flatMap((d) => Object.keys(d.timeOut)));
    const held: string[] = (data.center?.absenceReasons ?? []).map(String);
    const own = held.filter((r) => used.has(r));
    const other = [...used].filter((r) => !own.includes(r) && r !== NO_REASON).sort();
    const reasons = [...own, ...other, ...(used.has(NO_REASON) ? [NO_REASON] : [])];
    return { period, reasons, days, totals, breaksInTotals, anyAway: days.some((d) => d.plannedAway > 0) };
}

/** LEAVE-820: the heading of the time a person was planned while they weren't available (R61), shown only when someone was. */
export const AWAY_HEAD = 'Planned while not available';

/** Minutes as a person reads them: "7 h 30 min", "45 min", "0". */
export function hoursWords(minutes: number): string {
    if (!minutes) return '0';
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    return [h ? `${h} h` : '', m ? `${m} min` : ''].filter(Boolean).join(' ');
}

/** D230: what took a break, as a person reads it: "Cover", "Meeting", "Cover, meeting"; nothing when none. */
export function lostTo(to: HoursDay['breakLostTo']): string {
    const said = to.map((w) => (w === 'meeting' ? 'meeting' : 'cover')).join(', ');
    return said ? said[0].toUpperCase() + said.slice(1) : '';
}

/**
 * Minutes as a length of time in a spreadsheet: exact to the minute, shown as hours and minutes (7:05),
 * so a column of them adds up to its total exactly. Kvell rounds nothing (LEAVE-501).
 */
const asTime = (minutes: number): { minutes: number } => ({ minutes });

/** LEAVE-501: what the spreadsheet says its times are. */
export const TIMES_NOTE = 'Times are hours and minutes (7:05 is 7 hours 5 minutes), exact to the minute: Kvell rounds nothing, and each total is the sum of its days (with their breaks, where a column says breaks are added).';

/** D230: what "Break lost" means, said on both sheets. */
export const LOST_NOTE = 'Break lost: the minutes of a scheduled break that a cover or a meeting took, in whole or in part. Moving or skipping a break for the day does not lose it; a cover or meeting at its new time does.';

/**
 * LEAVE-501: the spreadsheet's rows: the Days sheet and the Totals sheet, times exact to the minute, each
 * saying when it was pulled, since a later change to a past day changes its hours.
 * @param pulled when it was pulled, as a person reads it
 * @param person the center's word for a teacher
 */
export function hoursSheets(hours: Hours, pulled: string, person: string = Word('teacher')): WriteSheet[] {
    const { reasons, period } = hours;
    const note = `Hours for ${weekLabel(period.from, period.to)}, pulled ${pulled}. Worked out from Kvell's records as they stood then; a later change to a day changes its hours.`;
    const col: (header: string, width?: number) => { header: string, width: number } = (header, width = 14) => ({ header, width });
    const outCols = reasons.map((r) => col(`Time out: ${r}`, 18));
    // LEAVE-820: a column of its own, only when someone has some, so any other file is as it was.
    const awayCols = hours.anyAway ? [col(AWAY_HEAD, 28)] : [];
    const awayCells: (h: { plannedAway: number }) => WriteCell[] = (h) => (hours.anyAway ? [asTime(h.plannedAway)] : []);
    const days = {
        name: 'Days',
        columns: [col(person, 24), col('ID number', 16), col('Date', 18), col('Worked'), col('Break'), ...outCols, col('Usual'), col('Beyond usual'), col('As needed'), ...awayCols, col('Break lost'), col('Break lost to', 16)],
        rows: [
            ...hours.days.map((d) => [d.name, d.employeeNumber, fullDate(d.date), asTime(d.worked), asTime(d.break), ...reasons.map((r) => asTime(d.timeOut[r] ?? 0)), asTime(d.usual), asTime(d.beyond), asTime(d.asNeeded), ...awayCells(d), asTime(d.breakLostMinutes), lostTo(d.breakLostTo)]),
            [],
            [TIMES_NOTE],
            [LOST_NOTE],
            [note]
        ]
    };
    const totals = {
        name: 'Totals',
        columns: [col(person, 24), col('ID number', 16), col(hours.breaksInTotals ? 'Worked, breaks added' : 'Worked', 20), col('Break'), ...outCols, col('Beyond usual'), col('As needed'), ...awayCols, col('Days worked'), col('Breaks lost'), col('Break time lost', 16)],
        rows: [
            ...hours.totals.map((t) => [t.name, t.employeeNumber, asTime(t.worked), asTime(t.break), ...reasons.map((r) => asTime(t.timeOut[r] ?? 0)), asTime(t.beyond), asTime(t.asNeeded), ...awayCells(t), t.days, t.breaksLost, asTime(t.breakLostMinutes)]),
            [],
            [TIMES_NOTE],
            [LOST_NOTE],
            [note]
        ]
    };
    return [days, totals];
}

/**
 * LEAVE-501: the Days sheet as a .csv, for a program to read: each time as whole minutes, exact (its
 * heading says so), then when it was pulled.
 */
export function hoursCsv(hours: Hours, pulled: string, person?: string): string {
    const [days] = hoursSheets(hours, pulled, person);
    // Every column but the person, their ID number, the date and what took a break is a time.
    const headers = days.columns.map((c, i) => (i >= 3 && i < days.columns.length - 1 ? `${c.header} (minutes)` : c.header));
    const cell: (v: unknown) => string = (v) => {
        if (typeof v === 'object' && v !== null && 'minutes' in v) return String(v.minutes);
        const raw = String(v);
        // Text a spreadsheet could take for a formula starts with an apostrophe, so it stays text.
        const text = typeof v === 'string' && /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
        return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
    };
    // The days, a blank line, then when they were pulled (the last row); the sheet's line about times is the headings' here.
    const rows = [...days.rows.slice(0, hours.days.length), [], days.rows.at(-1) as WriteCell[]];
    return [headers, ...rows].map((row) => row.map(cell).join(',')).join('\r\n');
}
