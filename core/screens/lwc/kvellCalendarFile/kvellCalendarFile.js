/**
 * Reading a school's calendar file (D91): an iCalendar file (.ics, as Google Calendar and Outlook
 * export it) or a spreadsheet (.xlsx or .csv). Kvell reads the file in the browser and sends it
 * nowhere; what it finds is a list of events, each with Kvell's guess of what it means for the center
 * (closed, early release, opens late, or not a closure). Every guess is for the admin to check (D66).
 * A spreadsheet arrives here already turned into rows (kvellSheets' readSpreadsheet); this module
 * finds its columns, reads its dates and times, and guesses.
 *
 * Plain JavaScript with no Salesforce import, so the Windows version can reuse it: the same text and
 * options always give the same answer. Dates are "YYYY-MM-DD" and times "HH:MM", in the center's own
 * time zone (the spec's local-time rule).
 */

// @ts-check
import { readDate as readAnyDate, readTime as readAnyTime } from 'c/kvellDateTime';
/** @import { DateText, TimeText } from 'kvell/types' */

/**
 * @typedef {{ date: DateText, time: TimeText | null }} Moment A date and time in the center's zone; no time for a whole day.
 * @typedef {{ freq: 'DAILY' | 'WEEKLY' | 'YEARLY', interval: number, count: number | null, until: DateText | null, byDay: number[], unread?: undefined }} ReadRule
 *   A repeat Kvell expands: byDay holds weekdays, Monday 1 to Sunday 7.
 * @typedef {{ unread: `repeats ${string}` }} UnreadRule A repeat Kvell doesn't expand, and why in words (never
 *   empty, so a rule with `unread` is never taken for one Kvell expands).
 * @typedef {ReadRule | UnreadRule} Rule
 * @typedef {{ name?: string, start?: Moment | null, end?: Moment | null, duration?: number | null, rule?: Rule,
 *   exdates: DateText[], recurrenceId?: DateText | null, uid?: string, cancelled?: boolean }} IcsEvent
 *   An event as its lines are read, before it is shaped.
 * @typedef {{ name: string, start: DateText, end: DateText, startTime: TimeText | null, endTime: TimeText | null,
 *   rule: Rule | null, exdates: DateText[], uid?: string | null, recurrenceId?: DateText | null }} CalendarEvent
 *   An event as Kvell holds it: `end` is its last day; uid and recurrenceId only from an .ics file.
 * @typedef {{ start?: number, end?: number, name?: number, startTime?: number, endTime?: number, allDay?: number }} Columns
 *   Which column holds what.
 * @typedef {{ events: CalendarEvent[], unread: number, unreadRows: number[], problem: string | null }} RowsRead
 * @typedef {'ics' | 'csv' | 'excel' | 'other'} FileKind
 * @typedef {{ VALUE?: string, TZID?: string, [name: string]: string | undefined }} IcsParams A content line's parameters, by name.
 * @typedef {{ kind: FileKind, events: CalendarEvent[], unread: number, unreadRows: number[], problem: string | null }} CalendarRead
 * @typedef {{ rows: unknown[][], date1904?: boolean }} Sheet A sheet as kvellSheets' readSpreadsheet gives it.
 * @typedef {{ kind: 'early' | 'late' | 'closed' | 'none', time: TimeText | null }} Guess
 */

const DAY_MS = 86400000;
/** @type {Record<string, number>} */
const BYDAY = { MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6, SU: 7 };
const MAX_OCCURRENCES = 1000; // a repeating event is expanded no further than this

// Outlook writes Windows zone names in TZID; the browser knows the places.
/** @type {Record<string, string>} */
const WINDOWS_ZONES = {
    'eastern standard time': 'America/New_York',
    'us eastern standard time': 'America/Indiana/Indianapolis',
    'central standard time': 'America/Chicago',
    'mountain standard time': 'America/Denver',
    'us mountain standard time': 'America/Phoenix',
    'pacific standard time': 'America/Los_Angeles',
    'alaskan standard time': 'America/Anchorage',
    'hawaiian standard time': 'Pacific/Honolulu',
    'atlantic standard time': 'America/Halifax',
    utc: 'UTC',
    'gmt standard time': 'Europe/London'
};

/** @type {(n: number) => string} */
const pad = (n) => String(n).padStart(2, '0');

/**
 * A real calendar date as "YYYY-MM-DD", or null.
 * @param {number} y
 * @param {number} m
 * @param {number} d
 * @returns {DateText | null}
 */
export function dateOf(y, m, d) {
    const t = new Date(Date.UTC(y, m - 1, d));
    if (!(y >= 1900 && y <= 2200) || t.getUTCMonth() !== m - 1 || t.getUTCDate() !== d) return null;
    return `${y}-${pad(m)}-${pad(d)}`;
}

/** @type {(date: DateText) => number} */
const msOf = (date) => Date.parse(`${date}T00:00:00Z`);
/** @type {(ms: number) => DateText} */
const fromMs = (ms) => new Date(ms).toISOString().slice(0, 10);

/**
 * The date `n` days after `date`.
 * @param {DateText} date
 * @param {number} n
 * @returns {DateText}
 */
export function plusDays(date, n) {
    return fromMs(msOf(date) + n * DAY_MS);
}

/**
 * Monday 1 to Sunday 7.
 * @param {DateText} date
 * @returns {number}
 */
export function weekdayNumber(date) {
    return new Date(msOf(date)).getUTCDay() || 7;
}

/**
 * Every date from `start` to `end`, both included.
 * @param {DateText} start
 * @param {DateText} end
 * @returns {DateText[]}
 */
export function datesBetween(start, end) {
    /** @type {DateText[]} */
    const out = [];
    for (let d = start; d <= end && out.length < 400; d = plusDays(d, 1)) out.push(d);
    return out;
}

/**
 * The zone the browser knows by this name (a Windows name mapped to its place), or null.
 * @param {string | undefined} name
 * @returns {string | null}
 */
function knownZone(name) {
    if (!name) return null;
    const cleaned = name.replace(/^\/+/, '').replace(/^"|"$/g, '');
    // Only the Windows names listed; a name every object has (constructor) is no Windows name.
    const windows = cleaned.toLowerCase();
    const zone = Object.hasOwn(WINDOWS_ZONES, windows) ? WINDOWS_ZONES[windows] : cleaned;
    try {
        return new Intl.DateTimeFormat('en-US', { timeZone: zone }).resolvedOptions().timeZone;
    } catch {
        return null;
    }
}

/**
 * The wall clock in `zone` at the instant `ms`: { date, time }.
 * @param {number} ms
 * @param {string} zone
 * @returns {{ date: DateText, time: TimeText }}
 */
function wallIn(ms, zone) {
    const parts = new Intl.DateTimeFormat('en-US', {
        timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit'
    }).formatToParts(new Date(ms));
    // The options above ask for each of these parts, so formatToParts gives them all.
    const p = /** @type {{ year: string, month: string, day: string, hour: string, minute: string }} */ (
        Object.fromEntries(parts.map((x) => [x.type, x.value]))
    );
    return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}

/**
 * The instant a wall clock time in `zone` names (the earlier one when the clocks go back).
 * @param {DateText} date
 * @param {TimeText} time
 * @param {string} zone
 * @returns {number}
 */
function instantOf(date, time, zone) {
    const wall = Date.parse(`${date}T${time}:00Z`);
    let guess = wall;
    for (let i = 0; i < 3; i++) {
        const seen = wallIn(guess, zone);
        guess = wall - (Date.parse(`${seen.date}T${seen.time}:00Z`) - guess);
    }
    return guess;
}

// ---------- iCalendar ----------

/**
 * Text values unescaped: \, \; \\ and \n (RFC 5545 3.3.11).
 * @param {string} value
 * @returns {string}
 */
function unescapeText(value) {
    return value.replace(/\\([\\;,nN])/g, (/** @type {string} */ _, /** @type {string} */ c) => (c === 'n' || c === 'N' ? '\n' : c));
}

/**
 * One content line: { name, params, value }; a colon inside a quoted parameter doesn't end the name.
 * @param {string} line
 * @returns {{ name: string, params: IcsParams, value: string } | null}
 */
function contentLine(line) {
    let quoted = false;
    let at = -1;
    for (let i = 0; i < line.length; i++) {
        if (line[i] === '"') quoted = !quoted;
        else if (line[i] === ':' && !quoted) {
            at = i;
            break;
        }
    }
    if (at < 0) return null;
    const [name, ...rest] = line.slice(0, at).split(';');
    /** @type {IcsParams} */
    const params = {};
    for (const p of rest) {
        const eq = p.indexOf('=');
        if (eq > 0) params[p.slice(0, eq).toUpperCase()] = p.slice(eq + 1).replace(/^"|"$/g, '');
    }
    return { name: name.toUpperCase(), params, value: line.slice(at + 1) };
}

/**
 * A DTSTART, DTEND, EXDATE or RECURRENCE-ID value in the center's zone: { date, time } with time null
 * for a whole day (VALUE=DATE). A UTC time (ending Z) or one with a TZID is moved to the center's
 * zone; a time with neither is the center's own (floating). Null when it isn't a date.
 * @param {string} value
 * @param {IcsParams} params
 * @param {string | undefined} zone
 * @returns {Moment | null}
 */
function icsMoment(value, params, zone) {
    const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/.exec(value.trim());
    if (!m) return null;
    const date = dateOf(Number(m[1]), Number(m[2]), Number(m[3]));
    if (!date) return null;
    if (!m[4] || params.VALUE === 'DATE') return { date, time: null };
    const time = `${m[4]}:${m[5]}`;
    const from = m[7] ? 'UTC' : knownZone(params.TZID);
    if (!from || !zone || from === zone) return { date, time };
    return wallIn(instantOf(date, time, from), zone);
}

/**
 * "P1D", "PT2H30M", "P1W": a duration in minutes, or null.
 * @param {string} value
 * @returns {number | null}
 */
function durationMinutes(value) {
    const m = /^P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:\d+S)?)?$/.exec(value.trim());
    if (!m) return null;
    return (Number(m[1] ?? 0) * 7 + Number(m[2] ?? 0)) * 1440 + Number(m[3] ?? 0) * 60 + Number(m[4] ?? 0);
}

/**
 * An RRULE as { freq, interval, count, until, byDay }, or { unread } when Kvell doesn't expand it.
 * @param {string} value
 * @param {string | undefined} zone
 * @returns {Rule}
 */
function readRule(value, zone) {
    // Any name may be there, and a part named but not given reads as missing.
    const parts = /** @type {{ FREQ?: string, INTERVAL?: string, COUNT?: string, UNTIL?: string, BYDAY?: string, [name: string]: string | undefined }} */ (
        Object.fromEntries(value.split(';').map((p) => p.split('=')).map(([k, v]) => [/** @type {string} */ (k).toUpperCase(), v ?? '']))
    );
    const freq = parts.FREQ;
    const interval = Math.max(1, Number(parts.INTERVAL) || 1);
    const count = parts.COUNT ? Number(parts.COUNT) : null;
    const until = parts.UNTIL ? icsMoment(parts.UNTIL, {}, zone)?.date ?? null : null;
    const others = Object.keys(parts).filter((k) => !['FREQ', 'INTERVAL', 'COUNT', 'UNTIL', 'WKST', 'BYDAY'].includes(k));
    const byDay = parts.BYDAY ? parts.BYDAY.split(',').map((d) => d.trim().toUpperCase()) : [];
    const plainDays = byDay.every((d) => d in BYDAY);
    if (freq === 'DAILY' && !others.length && !byDay.length) return { freq, interval, count, until, byDay: [] };
    if (freq === 'WEEKLY' && !others.length && plainDays) return { freq, interval, count, until, byDay: byDay.map((d) => BYDAY[d]) };
    if (freq === 'YEARLY' && !others.length && !byDay.length) return { freq, interval, count, until, byDay: [] };
    // Only the four named; any other FREQ (none, HOURLY, constructor) reads "on a pattern".
    const named = { DAILY: 'every day', WEEKLY: 'every week', MONTHLY: 'every month', YEARLY: 'every year' };
    const how = freq !== undefined && Object.hasOwn(named, freq) ? /** @type {Record<string, string>} */ (named)[freq] : 'on a pattern';
    return { unread: `repeats ${how} in a way Kvell doesn't read` };
}

/**
 * The events in an iCalendar file. Lines folded onto the next (starting with a space or tab) are
 * joined; Windows line endings and a byte order mark are fine. A cancelled event is left out.
 * Options: `zone`, the center's time zone (times are moved into it).
 * @param {string} text
 * @param {{ zone?: string }} [options]
 * @returns {CalendarEvent[]}
 */
export function readIcs(text, { zone } = {}) {
    const lines = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').replace(/\n[ \t]/g, '').split('\n');
    /** @type {IcsEvent[]} */
    const raw = [];
    /** @type {IcsEvent | null} */
    let event = null;
    let depth = 0; // inside a VALARM or other part of the event
    for (const line of lines) {
        const l = contentLine(line);
        if (!l) continue;
        if (l.name === 'BEGIN') {
            if (l.value.toUpperCase() === 'VEVENT' && !event) event = { exdates: [] };
            else if (event) depth++;
            continue;
        }
        if (l.name === 'END') {
            if (event && depth) depth--;
            else if (event && l.value.toUpperCase() === 'VEVENT') {
                raw.push(event);
                event = null;
            }
            continue;
        }
        if (!event || depth) continue;
        if (l.name === 'SUMMARY') event.name = unescapeText(l.value).trim();
        else if (l.name === 'DTSTART') event.start = icsMoment(l.value, l.params, zone);
        else if (l.name === 'DTEND') event.end = icsMoment(l.value, l.params, zone);
        else if (l.name === 'DURATION') event.duration = durationMinutes(l.value);
        else if (l.name === 'RRULE') event.rule = readRule(l.value, zone);
        // filter(Boolean) has left only the dates that could be read.
        else if (l.name === 'EXDATE') event.exdates.push(.../** @type {DateText[]} */ (l.value.split(',').map((v) => icsMoment(v, l.params, zone)?.date).filter(Boolean)));
        else if (l.name === 'RECURRENCE-ID') event.recurrenceId = icsMoment(l.value, l.params, zone)?.date ?? null;
        else if (l.name === 'UID') event.uid = l.value.trim();
        else if (l.name === 'STATUS') event.cancelled = l.value.trim().toUpperCase() === 'CANCELLED';
    }
    // A changed occurrence (RECURRENCE-ID) takes the place of that date in its repeating event.
    // Each of these has a recurrenceId, so it names a date.
    const moved = /** @type {(IcsEvent & { recurrenceId: DateText })[]} */ (raw.filter((e) => e.uid && e.recurrenceId));
    /** @type {CalendarEvent[]} */
    const events = [];
    for (const e of raw) {
        if (!e.start) continue;
        const exdates = [...e.exdates, ...(e.rule && !e.recurrenceId ? moved.filter((x) => x.uid === e.uid).map((x) => x.recurrenceId) : [])];
        if (e.cancelled) continue;
        // e.start was found there just above, so the copy has it too.
        events.push(shapeEvent(/** @type {IcsEvent & { start: Moment }} */ ({ ...e, exdates })));
    }
    return events;
}

/**
 * An event read from iCalendar as Kvell holds it: the last day included, times or a whole day.
 * @param {IcsEvent & { start: Moment }} e
 * @returns {CalendarEvent}
 */
function shapeEvent(e) {
    const allDay = e.start.time === null;
    /** @type {Moment} */
    let end;
    if (e.end) {
        end = e.end;
    } else if (e.duration !== null && e.duration !== undefined) {
        end = allDay
            ? { date: plusDays(e.start.date, Math.max(1, Math.round(e.duration / 1440))), time: null }
            : wallIn(Date.parse(`${e.start.date}T${e.start.time}:00Z`) + e.duration * 60000, 'UTC');
    } else {
        end = allDay ? { date: plusDays(e.start.date, 1), time: null } : e.start;
    }
    // DTEND is the first moment after the event: a whole day's is the next day, a time of midnight
    // ends the day before.
    let last = end.date;
    if (allDay || (end.time === '00:00' && end.date > e.start.date)) last = plusDays(end.date, -1);
    if (last < e.start.date) last = e.start.date;
    return {
        name: e.name || '',
        start: e.start.date,
        end: last,
        startTime: allDay ? null : e.start.time,
        endTime: allDay ? null : end.time,
        rule: e.rule ?? null,
        exdates: e.exdates,
        // SETUP-151 (D158): what names this event in the next version of the file.
        uid: e.uid || null,
        recurrenceId: e.recurrenceId ?? null
    };
}

// ---------- spreadsheets ----------

/**
 * Which column holds what, from the header's words: { start, end, name, startTime, endTime, allDay }.
 * @param {unknown[]} header
 * @returns {Columns}
 */
export function csvColumns(header) {
    /** @type {Columns} */
    const cols = {};
    /** @type {(key: keyof Columns, i: number) => void} */
    const set = (key, i) => {
        if (cols[key] === undefined) cols[key] = i;
    };
    const names = header.map((h) => String(h ?? '').toLowerCase().replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim());
    const ending = /\b(end|ends|ending|to|until|thru|through|last|finish|close|closes|closing|dismissal|release)\b/;
    // Clear names first, so "Start Date" is the date and "Subject" the name before vaguer columns.
    names.forEach((h, i) => {
        if (/\ball ?day\b/.test(h)) set('allDay', i);
        else if (/\btime\b|\bopens?\b|\bcloses?\b|\bdismissal\b/.test(h)) set(ending.test(h) ? 'endTime' : 'startTime', i);
        else if (/\bdates?\b|\bday\b|\bwhen\b/.test(h)) set(ending.test(h) ? 'end' : 'start', i);
        else if (/^(start|starts|begin|begins|from|first day)$/.test(h)) set('start', i);
        else if (/^(end|ends|until|to|through|thru|last day|finish)$/.test(h)) set('end', i);
    });
    for (const pattern of [/^(name|subject|title|event|event name|summary|holiday|what)$/, /\b(name|subject|title|event|summary|holiday)\b/, /\b(description|details|notes?)\b/]) {
        names.forEach((h, i) => {
            if (pattern.test(h) && !Object.values(cols).includes(i)) set('name', i);
        });
    }
    return cols;
}

/**
 * A cell's date (SETUP-45), read by Kvell's one date reader: a date without a year falls in the school
 * year starting in September of `yearStart`; words after the date, or a range, give its first day
 * ("9/7/2026 (Labor Day)", "Dec 21 - Jan 1"). Null when it isn't a date. `date1904`: the cell is from a
 * workbook saved with Excel's 1904 date system, so a plain number counts from 1904.
 */
/** @type {(cell: unknown, yearStart?: number, date1904?: boolean) => DateText | null} */
export const readDate = (cell, yearStart, date1904 = false) => readAnyDate(cell, { yearStart, textAfter: true, date1904 }) || null;
/** A cell's time, read by Kvell's one time reader (SETUP-77's rule for a time without AM or PM). Null when none. */
/** @type {(cell: unknown, date1904?: boolean) => TimeText | null} */
export const readTime = (cell, date1904 = false) => readAnyTime(cell, { date1904 }) || null;

/** @type {(cell: unknown) => string} */
const cellText = (cell) => String(cell ?? '').trim();

const HEADING_ROWS = 10; // the heading row is looked for this far down, as the import does (IMPORT-5)

/** @type {(row: unknown[]) => boolean} */
const filled = (row) => row.some((c) => cellText(c) !== '');

const LOOK_AHEAD = 5; // filled rows under a possible heading row looked at for a date

/**
 * The heading row's index, or -1, so a title above the headings is fine and an event named "Labor
 * Day" is never taken for a heading. Within the first ten rows, in order:
 * - the first that names a date column with a date Kvell can read under it, in one of the next five
 *   filled rows before another row naming a date column in the same column (as the headings under a
 *   title "Important Dates 2026-27" do);
 * - else the first that names a date column with a date Kvell can read anywhere under it;
 * - else the first row with anything in it, when it names a date column (its dates then said as
 *   unreadable); else none.
 * @param {unknown[][]} rows
 * @param {number | undefined} yearStart
 * @param {boolean} date1904
 * @returns {number}
 */
function headingRow(rows, yearStart, date1904) {
    /** @type {{ i: number, start: number }[]} */
    const candidates = [];
    for (let i = 0; i < Math.min(rows.length, HEADING_ROWS); i++) {
        const start = csvColumns(rows[i]).start;
        if (start !== undefined) candidates.push({ i, start });
    }
    /** @type {(row: unknown[], start: number) => boolean} */
    const dated = (row, start) => Boolean(readDate(row[start], yearStart, date1904));
    for (const { i, start } of candidates) {
        for (const row of rows.slice(i + 1).filter(filled).slice(0, LOOK_AHEAD)) {
            if (dated(row, start)) return i;
            if (csvColumns(row).start === start) break;
        }
    }
    const later = candidates.find(({ i, start }) => rows.slice(i + 1).some((row) => dated(row, start)));
    if (later) return later.i;
    const first = rows.findIndex(filled);
    return first >= 0 && csvColumns(rows[first]).start !== undefined ? first : -1;
}

/**
 * The events in a sheet's rows (as kvellSheets reads them: row n is rows[n - 1], blank rows kept),
 * under its heading row (headingRow); blank rows after it are skipped. Rows with no date that can be
 * read are counted, with their row numbers in the file (`unreadRows`), not guessed.
 * @param {unknown[][]} rows
 * @param {{ yearStart?: number, date1904?: boolean }} [options]
 * @returns {RowsRead}
 */
export function readRows(rows, { yearStart, date1904 = false } = {}) {
    const top = headingRow(rows, yearStart, date1904);
    /** @type {Columns} */
    const cols = top < 0 ? {} : csvColumns(/** @type {unknown[]} */ (rows[top]));
    if (cols.start === undefined) return { events: [], unread: 0, unreadRows: [], problem: 'No date column found. Add headings such as Date and Name.' };
    /** @type {CalendarEvent[]} */
    const events = [];
    /** @type {number[]} */
    const unreadRows = [];
    rows.forEach((row, i) => {
        if (i <= top || !filled(row)) return;
        // cols.start was found above, before any row is read.
        const start = readDate(row[/** @type {number} */ (cols.start)], yearStart, date1904);
        if (!start) {
            unreadRows.push(i + 1);
            return;
        }
        let end = cols.end !== undefined ? readDate(row[cols.end], yearStart, date1904) ?? start : start;
        const startTime = cols.startTime !== undefined ? readTime(row[cols.startTime], date1904) : null;
        const endTime = cols.endTime !== undefined ? readTime(row[cols.endTime], date1904) : null;
        const allDay = cols.allDay !== undefined && /^(true|yes|y|1|x)$/i.test(cellText(row[cols.allDay]));
        // An all-day event exported by Outlook or Google ends at midnight the next day.
        if (allDay && end > start && (endTime === '00:00' || !endTime)) end = plusDays(end, -1);
        if (end < start) end = start;
        events.push({
            name: cols.name !== undefined ? cellText(row[cols.name]) : '',
            start,
            end,
            startTime: allDay ? null : startTime,
            endTime: allDay ? null : endTime,
            rule: null,
            exdates: []
        });
    });
    return { events, unread: unreadRows.length, unreadRows, problem: null };
}

// ---------- the file ----------

/**
 * What a file is, by its name (and, with no clear name, by its first line): 'ics', 'csv', 'excel'
 * (.xlsx and .xlsm are read; .xls, .numbers and .ods are refused by kvellSheets with what to do) or
 * 'other'.
 * @param {unknown} name
 * @param {string} [firstText]
 * @returns {FileKind}
 */
export function fileKind(name, firstText = '') {
    const n = String(name ?? '').toLowerCase();
    if (/\.(ics|ical|ifb|icalendar)$/.test(n)) return 'ics';
    if (/\.(csv|tsv)$/.test(n)) return 'csv';
    if (/\.(xlsx|xlsm|xls|numbers|ods)$/.test(n)) return 'excel';
    if (/^\uFEFF?BEGIN:VCALENDAR/i.test(firstText)) return 'ics';
    return 'other';
}

/**
 * Read a calendar file: { kind, events, unread, unreadRows, problem }. `problem` says in words why
 * nothing could be read. `content` is { text } for an .ics file, or { sheets } (kvellSheets'
 * readSpreadsheet) for a spreadsheet: the first sheet with a date column is read. Options: `zone`
 * (the center's time zone) and `yearStart` (the year the school year starts in September, for dates
 * written without a year).
 * @param {unknown} name
 * @param {{ text?: string, sheets?: Sheet[] }} [content]
 * @param {{ zone?: string, yearStart?: number }} [options]
 * @returns {CalendarRead}
 */
export function readCalendarFile(name, { text = '', sheets = [] } = {}, { zone, yearStart } = {}) {
    const kind = fileKind(name, text);
    const none = { kind, events: [], unread: 0, unreadRows: [] };
    if (kind === 'other') return { ...none, problem: 'Choose a calendar file (.ics) or a spreadsheet (.xlsx or .csv).' };
    if (kind === 'ics') {
        if (!/BEGIN:VCALENDAR/i.test(text)) return { ...none, problem: 'This calendar couldn\'t be read. Try exporting it again as .ics.' };
        const events = readIcs(text, { zone });
        return { ...none, events, problem: events.length ? null : 'No events found.' };
    }
    const reads = sheets.map((sheet) => readRows(sheet.rows, { yearStart, date1904: Boolean(sheet.date1904) }));
    const read = reads.find((r) => !r.problem) ?? reads[0] ?? readRows([]);
    if (read.problem) return { ...none, problem: read.problem };
    return { kind, events: read.events, unread: read.unread, unreadRows: read.unreadRows, problem: read.events.length ? null : 'No dates found.' };
}

/**
 * Each date an event happens on from `from` to `to` (both included): its own days and, for one that
 * repeats daily, weekly or yearly, the days of each repeat, without the dates it skips (EXDATE).
 * Returns { dates, unread } where `unread` says why a repeat wasn't read (only its first days count).
 * @param {{ start: DateText, end: DateText, rule?: Rule | null, exdates?: DateText[] }} event
 * @param {DateText} from
 * @param {DateText} to
 * @returns {{ dates: DateText[], unread: string | null }}
 */
export function eventDates(event, from, to) {
    const length = Math.round((msOf(event.end) - msOf(event.start)) / DAY_MS);
    /** @type {DateText[]} */
    const starts = [];
    const rule = event.rule;
    /** @type {string | null} */
    let unread = null;
    if (!rule || rule.unread) {
        starts.push(event.start);
        unread = rule?.unread ?? null;
    } else {
        let n = 0;
        /** @type {(d: DateText) => boolean} */
        const keep = (d) => {
            if (rule.until && d > rule.until) return false;
            if (rule.count !== null && n >= rule.count) return false;
            n++;
            starts.push(d);
            return true;
        };
        if (rule.freq === 'DAILY') {
            for (let d = event.start; d <= to && n < MAX_OCCURRENCES; d = plusDays(d, rule.interval)) if (!keep(d)) break;
        } else if (rule.freq === 'WEEKLY') {
            const days = rule.byDay.length ? [...rule.byDay].sort() : [weekdayNumber(event.start)];
            let monday = plusDays(event.start, 1 - weekdayNumber(event.start));
            outer: for (; monday <= to && n < MAX_OCCURRENCES; monday = plusDays(monday, 7 * rule.interval)) {
                for (const w of days) {
                    const d = plusDays(monday, w - 1);
                    if (d < event.start) continue;
                    if (d > to || !keep(d)) break outer;
                }
            }
        } else {
            const [y, m, day] = event.start.split('-').map(Number);
            for (let year = y; year <= Number(to.slice(0, 4)) && n < MAX_OCCURRENCES; year += rule.interval) {
                const d = dateOf(year, m, day);
                if (d && !keep(d)) break;
            }
        }
    }
    const skip = new Set(event.exdates ?? []);
    /** @type {Set<DateText>} */
    const dates = new Set();
    for (const s of starts) {
        if (skip.has(s)) continue;
        for (let i = 0; i <= length; i++) {
            const d = plusDays(s, i);
            if (d >= from && d <= to) dates.add(d);
        }
    }
    return { dates: [...dates].sort(), unread };
}

// ---------- the guess ----------

const EARLY = /\b(early (release|dismissal|closing|close|pick ?-?up)|half[- ]?day|minimum day|closes? (early|at)|dismiss(al|ed)? at|noon dismissal)\b/;
const LATE = /\b(late (start|opening|open|arrival)|delayed (opening|start|arrival)|opens? (late|at)|(\d|two|one|three)[- ]hours? delay)\b/;
const CLOSED = /\b(closed|closure|closing|no school|no classes|no care|holiday|holidays|break|recess|vacation|pd day|p\.d\. day|professional development|staff development|teacher (work|planning|prep) day|in-?service|staff training|teacher training|day off|observed)\b/;
// Days a school calendar often names alone ("Memorial Day"), on which most centers close; still a guess.
const HOLIDAYS = /\b(labor day|labour day|memorial day|independence day|fourth of july|juneteenth|thanksgiving|christmas|new year'?s|martin luther king|mlk|presidents'? day|veterans'? day|columbus day|indigenous peoples'? day|good friday|rosh hashan?ah|yom kippur|sukkot|passover|eid)\b/;

/**
 * The first time written in a name: "at 12:00", "12pm", "11:30 a.m.", "noon"; null when none. Read as readTime reads it.
 * @param {unknown} text
 * @returns {TimeText | null}
 */
export function timeInText(text) {
    const t = String(text ?? '').toLowerCase();
    if (/\bnoon\b/.test(t)) return '12:00';
    const found = /\b(\d{1,2}(?::\d{2})?\s*(?:a\.?m\.?|p\.?m\.?))(?![a-z])/.exec(t) ?? /\b(\d{1,2}:\d{2})\b/.exec(t) ?? /\b(?:at|by|until) (\d{1,2})\b(?![:/\d])/.exec(t);
    return found ? readTime(found[1]) : null;
}

/**
 * @param {TimeText} time
 * @param {number} hours
 * @returns {TimeText | null}
 */
function addHours(time, hours) {
    const [h, m] = time.split(':').map(Number);
    const total = h * 60 + m + hours * 60;
    return total >= 1440 ? null : `${pad(Math.floor(total / 60))}:${pad(total % 60)}`;
}

/**
 * Kvell's guess from an event's name and times: { kind, time } with kind 'early' (an early release,
 * `time` when it closes), 'late' (opens late, `time` when it opens), 'closed', or 'none' (not a
 * closure). The time is the one written in the name, else the event's start time, else (for "2 hour
 * delay") the center's usual opening plus those hours, else null for the admin to fill in.
 * `openTime` is the center's usual opening time.
 * @param {{ name?: unknown, startTime?: TimeText | null }} event
 * @param {{ openTime?: TimeText | null }} [options]
 * @returns {Guess}
 */
export function guessEvent(event, { openTime } = {}) {
    const name = String(event.name ?? '').toLowerCase();
    if (EARLY.test(name)) return { kind: 'early', time: timeInText(name) ?? event.startTime ?? null };
    if (LATE.test(name)) {
        const delay = /\b(\d|one|two|three)[- ]hours? delay\b/.exec(name);
        const hours = delay ? (/** @type {Record<string, number>} */ ({ one: 1, two: 2, three: 3 })[/** @type {string} */ (delay[1])] ?? Number(delay[1])) : null;
        const later = hours && openTime ? addHours(openTime, hours) : null;
        return { kind: 'late', time: timeInText(name) ?? event.startTime ?? later };
    }
    if (CLOSED.test(name) || HOLIDAYS.test(name)) return { kind: 'closed', time: null };
    return { kind: 'none', time: null };
}
