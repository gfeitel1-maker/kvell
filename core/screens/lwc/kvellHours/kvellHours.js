// @ts-check
/** @import { Records, DateText, Id, Center, PayPeriod, DayHours } from 'kvell/types' */
/** @import { WriteSheet, WriteCell } from 'c/kvellSheets' */
/**
 * Hours for payroll (D199, a center setting; LEAVE-500, LEAVE-501): a center's pay periods, each person's
 * hours over one, worked out day by day by the coverage rules (R60), and the spreadsheet of them.
 *
 * Plain JavaScript with no Salesforce code, so every part shows and downloads the same. Kvell is a double
 * check, never where pay is decided (D122): minutes only, no rates, nothing judged overtime, nothing kept
 * (ACCESS-6). The reasons of time out come from the absences here, on Time off only (D25); the rules never
 * read one.
 *
 * Types: written as comments the TypeScript checker reads (`npm run types`), from core/types/kvell.d.ts.
 * @typedef {{ from: DateText, to: DateText }} Period a pay period, both days included
 * @typedef {{ date: DateText, teacherId: Id, name: string, employeeNumber: string, worked: number, break: number, timeOut: Record<string, number>,
 *   usual: number, beyond: number, asNeeded: number, breakLost: boolean, breakLostMinutes: number, breakLostTo: DayHours['breakLostTo'] }} HoursDay
 *   one person's day, in minutes, time out by reason
 * @typedef {{ teacherId: Id, name: string, employeeNumber: string, worked: number, break: number, timeOut: Record<string, number>, beyond: number,
 *   asNeeded: number, days: number, breaksLost: number, breakLostMinutes: number }} HoursTotal one person's pay period, in minutes
 * @typedef {{ period: Period, reasons: string[], days: HoursDay[], totals: HoursTotal[], breaksInTotals: boolean, sameNames: { name: string, count: number }[] }} Hours
 *   `sameNames`: each name two or more people with hours share while one of them has no employee number, and how many share it (D230)
 */
import { addDays, weekLabel, fullDate } from 'c/kvellDateTime';
import { dayHours, compareNames } from 'c/kvellRules';

/** LEAVE-500: a pay period is at most 31 days, which every center's choice fits. */
export const MOST_DAYS = 31;
/** Time out whose absence gives no reason. */
export const NO_REASON = 'No reason given';
/** A Monday, from which weekly periods run when a center hasn't said (Setup always asks for a first day). */
const SOME_MONDAY = '2024-01-01';

/** @type {Record<PayPeriod, string>} */
export const PAY_PERIOD_NAMES = Object.freeze({
    weekly: 'Weekly',
    twoWeeks: 'Every two weeks',
    twiceMonthly: 'Twice a month (the 1st to the 15th, the 16th to the end)',
    monthly: 'Monthly'
});

/**
 * Days from one date to another (negative when `b` is earlier).
 * @param {DateText} a
 * @param {DateText} b
 */
const daysBetween = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);

/**
 * The last day of a date's month.
 * @param {DateText} date
 * @returns {DateText}
 */
const monthEnd = (date) => addDays(`${addDays(`${date.slice(0, 8)}28`, 4).slice(0, 8)}01`, -1);

/**
 * SETUP-500: the center's pay period, weekly unless it says.
 * @param {Center | null | undefined} center
 * @returns {PayPeriod}
 */
export function payPeriodOf(center) {
    const p = center?.payPeriod;
    return p && Object.hasOwn(PAY_PERIOD_NAMES, p) ? p : 'weekly';
}

/**
 * LEAVE-500: the pay period a date is in. Weekly and every two weeks run on, and back, from the center's
 * first day of one; twice a month is the 1st to the 15th and the 16th to the month's end; monthly a month.
 * @param {Center | null | undefined} center
 * @param {DateText} date
 * @returns {Period}
 */
export function periodOf(center, date) {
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
 * @param {Center | null | undefined} center
 * @param {DateText} today
 * @param {number} [earlier]
 * @returns {(Period & { label: string, current: boolean })[]}
 */
export function payPeriods(center, today, earlier = 5) {
    const current = periodOf(center, today);
    /** @type {(p: Period, now?: boolean) => Period & { label: string, current: boolean }} */
    const named = (p, now = false) => ({ ...p, label: `${weekLabel(p.from, p.to)}${now ? ' (so far)' : ''}`, current: now });
    const out = [];
    let p = periodOf(center, addDays(current.from, -1));
    out.push(named(p), named(current, true));
    for (let i = 0; i < earlier; i++) {
        p = periodOf(center, addDays(p.from, -1));
        out.push(named(p));
    }
    return out;
}

/**
 * The dates of a period, both ends included.
 * @param {Period} period
 * @returns {DateText[]}
 */
export function datesIn(period) {
    const n = daysBetween(period.from, period.to);
    if (!(n >= 0) || n >= MOST_DAYS) throw new Error(`A pay period is 1 to ${MOST_DAYS} days.`);
    return Array.from({ length: n + 1 }, (_, i) => addDays(period.from, i));
}

/**
 * LEAVE-500, R60: each person's hours over a pay period, day by day and in total, from the records held.
 * Time out is by its absence's reason (D25: Time off only). "Breaks added to the totals" (SETUP-500) adds
 * break minutes to each worked total; it changes nothing else.
 * @param {Records} data
 * @param {Period} period
 * @returns {Hours}
 */
export function hoursFor(data, period) {
    const dates = datesIn(period);
    const names = new Map((data.teachers ?? []).map((t) => [t.id, t.name ?? '']));
    // D230: the center's own employee or payroll number, so two people with the same name can be told apart.
    const numbers = new Map((data.teachers ?? []).map((t) => [t.id, String(t.employeeNumber ?? '').trim()]));
    const reasonOf = new Map((data.absences ?? []).map((a) => [a.id, (a.reason ?? '').trim() || NO_REASON]));
    /** @type {HoursDay[]} */
    const days = [];
    for (const date of dates) {
        for (const h of /** @type {readonly DayHours[]} */ (dayHours(data, date))) {
            /** @type {Record<string, number>} */
            const timeOut = {};
            for (const t of h.timeOut) {
                const reason = reasonOf.get(t.absenceId) ?? NO_REASON;
                timeOut[reason] = (timeOut[reason] ?? 0) + t.minutes;
            }
            days.push({ date, teacherId: h.teacherId, name: names.get(h.teacherId) ?? '', employeeNumber: numbers.get(h.teacherId) ?? '', worked: h.worked, break: h.break, timeOut, usual: h.usual, beyond: h.beyond, asNeeded: h.asNeeded, breakLost: h.breakLost, breakLostMinutes: h.breakLostMinutes, breakLostTo: h.breakLostTo });
        }
    }
    const breaksInTotals = Boolean(data.center?.breaksInTotals);
    /** @type {Map<Id, HoursTotal>} */
    const byPerson = new Map();
    for (const d of days) {
        const t = byPerson.get(d.teacherId) ?? { teacherId: d.teacherId, name: d.name, employeeNumber: d.employeeNumber, worked: 0, break: 0, timeOut: {}, beyond: 0, asNeeded: 0, days: 0, breaksLost: 0, breakLostMinutes: 0 };
        t.worked += d.worked + (breaksInTotals ? d.break : 0);
        t.break += d.break;
        t.beyond += d.beyond;
        t.asNeeded += d.asNeeded;
        if (d.worked > 0) t.days += 1;
        if (d.breakLost) t.breaksLost += 1;
        t.breakLostMinutes += d.breakLostMinutes;
        for (const [r, m] of Object.entries(d.timeOut)) t.timeOut[r] = (t.timeOut[r] ?? 0) + m;
        byPerson.set(d.teacherId, t);
    }
    /** @type {(a: { name: string }, b: { name: string }) => number} */
    const byName = (a, b) => compareNames(a.name, b.name);
    const totals = [...byPerson.values()].sort((a, b) => byName(a, b) || a.employeeNumber.localeCompare(b.employeeNumber));
    // D230: names shared by people with hours, where one of them has no employee number to tell them apart.
    /** @type {Map<string, HoursTotal[]>} */
    const byNameKey = new Map();
    for (const t of totals) {
        const key = t.name.trim().toLocaleLowerCase();
        byNameKey.set(key, [...(byNameKey.get(key) ?? []), t]);
    }
    // A name left blank isn't a name two people share: those rows show blank, for the center to name them.
    const sameNames = [...byNameKey.entries()].filter(([key, ts]) => key && ts.length > 1 && ts.some((t) => !t.employeeNumber)).map(([, ts]) => ({ name: ts[0].name.trim(), count: ts.length }));
    const order = new Map(totals.map((t, i) => [t.teacherId, i]));
    days.sort((a, b) => (order.get(a.teacherId) ?? 0) - (order.get(b.teacherId) ?? 0) || a.date.localeCompare(b.date));
    // The center's own reasons in its order, then any other an absence gives, then none given.
    const used = new Set(days.flatMap((d) => Object.keys(d.timeOut)));
    /** @type {string[]} */
    const held = (data.center?.absenceReasons ?? []).map(String);
    const own = held.filter((r) => used.has(r));
    const other = [...used].filter((r) => !own.includes(r) && r !== NO_REASON).sort();
    const reasons = [...own, ...other, ...(used.has(NO_REASON) ? [NO_REASON] : [])];
    return { period, reasons, days, totals, breaksInTotals, sameNames };
}

/**
 * Minutes as a person reads them: "7 h 30 min", "45 min", "0".
 * @param {number} minutes
 * @returns {string}
 */
export function hoursWords(minutes) {
    if (!minutes) return '0';
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    return [h ? `${h} h` : '', m ? `${m} min` : ''].filter(Boolean).join(' ');
}

const COUNTS = ['', '', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine'];

/**
 * D230: the warning for people with hours who share a name and can't be told apart, one line per name.
 * @param {readonly { name: string, count: number }[]} names `Hours.sameNames`
 * @param {string} [person] the center's word for a teacher
 * @returns {string[]}
 */
export function sameNameWarnings(names, person = 'Teacher') {
    return names.map(({ name, count }) => `${COUNTS[count] ?? count} people are named ${name}: add an employee number on their ${person.toLocaleLowerCase()} cards to tell them apart.`);
}

/**
 * D230: what took a break, as a person reads it: "Cover", "Meeting", "Cover, meeting"; nothing when none.
 * @param {HoursDay['breakLostTo']} to
 * @returns {string}
 */
export function lostTo(to) {
    const said = to.map((w) => (w === 'meeting' ? 'meeting' : 'cover')).join(', ');
    return said ? said[0].toUpperCase() + said.slice(1) : '';
}

/**
 * Minutes as a length of time in a spreadsheet: exact to the minute, shown as hours and minutes (7:05),
 * so a column of them adds up to its total exactly. Kvell rounds nothing (LEAVE-501).
 * @param {number} minutes
 * @returns {{ minutes: number }}
 */
const asTime = (minutes) => ({ minutes });

/** LEAVE-501: what the spreadsheet says its times are. */
export const TIMES_NOTE = 'Times are hours and minutes (7:05 is 7 hours 5 minutes), exact to the minute: Kvell rounds nothing, and each total is the sum of its days (with their breaks, where a column says breaks are added).';

/** D230: what "Break lost" means, said on both sheets. */
export const LOST_NOTE = 'Break lost: the minutes of a scheduled break that a cover or a meeting took, in whole or in part. Moving or skipping a break for the day does not lose it; a cover or meeting at its new time does.';

/**
 * LEAVE-501: the spreadsheet's rows: the Days sheet and the Totals sheet, times exact to the minute, each
 * saying when it was pulled, since a later change to a past day changes its hours.
 * @param {Hours} hours
 * @param {string} pulled when it was pulled, as a person reads it
 * @param {string} [person] the center's word for a teacher
 * @returns {WriteSheet[]}
 */
export function hoursSheets(hours, pulled, person = 'Teacher') {
    const { reasons, period } = hours;
    const note = `Hours for ${weekLabel(period.from, period.to)}, pulled ${pulled}. Worked out from Kvell's records as they stood then; a later change to a day changes its hours.`;
    /** @type {(header: string, width?: number) => { header: string, width: number }} */
    const col = (header, width = 14) => ({ header, width });
    const outCols = reasons.map((r) => col(`Time out: ${r}`, 18));
    const warnings = sameNameWarnings(hours.sameNames, person).map((w) => [w]);
    const days = {
        name: 'Days',
        columns: [col(person, 24), col('Employee number', 16), col('Date', 18), col('Worked'), col('Break'), ...outCols, col('Usual'), col('Beyond usual'), col('As needed'), col('Break lost'), col('Break lost to', 16)],
        rows: [
            ...hours.days.map((d) => [d.name, d.employeeNumber, fullDate(d.date), asTime(d.worked), asTime(d.break), ...reasons.map((r) => asTime(d.timeOut[r] ?? 0)), asTime(d.usual), asTime(d.beyond), asTime(d.asNeeded), asTime(d.breakLostMinutes), lostTo(d.breakLostTo)]),
            [],
            ...warnings,
            [TIMES_NOTE],
            [LOST_NOTE],
            [note]
        ]
    };
    const totals = {
        name: 'Totals',
        columns: [col(person, 24), col('Employee number', 16), col(hours.breaksInTotals ? 'Worked, breaks added' : 'Worked', 20), col('Break'), ...outCols, col('Beyond usual'), col('As needed'), col('Days worked'), col('Breaks lost'), col('Break time lost', 16)],
        rows: [
            ...hours.totals.map((t) => [t.name, t.employeeNumber, asTime(t.worked), asTime(t.break), ...reasons.map((r) => asTime(t.timeOut[r] ?? 0)), asTime(t.beyond), asTime(t.asNeeded), t.days, t.breaksLost, asTime(t.breakLostMinutes)]),
            [],
            ...warnings,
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
 * @param {Hours} hours
 * @param {string} pulled
 * @param {string} [person]
 * @returns {string}
 */
export function hoursCsv(hours, pulled, person) {
    const [days] = hoursSheets(hours, pulled, person);
    // Every column but the person, their employee number, the date and what took a break is a time.
    const headers = days.columns.map((c, i) => (i >= 3 && i < days.columns.length - 1 ? `${c.header} (minutes)` : c.header));
    /** @type {(v: unknown) => string} */
    const cell = (v) => {
        if (typeof v === 'object' && v !== null && 'minutes' in v) return String(v.minutes);
        const raw = String(v);
        // Text a spreadsheet could take for a formula starts with an apostrophe, so it stays text.
        const text = typeof v === 'string' && /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
        return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
    };
    // The days, a blank line, then when they were pulled (the last row); the sheet's line about times is the headings' here.
    const warnings = sameNameWarnings(hours.sameNames, person).map((w) => [w]);
    const rows = [...days.rows.slice(0, hours.days.length), [], ...warnings, /** @type {WriteCell[]} */ (days.rows.at(-1))];
    return [headers, ...rows].map((row) => row.map(cell).join(',')).join('\r\n');
}
