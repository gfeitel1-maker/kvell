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

const DAY_MS = 86400000;
const BYDAY = { MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6, SU: 7 };
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const MAX_OCCURRENCES = 1000; // a repeating event is expanded no further than this

// Outlook writes Windows zone names in TZID; the browser knows the places.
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

const pad = (n) => String(n).padStart(2, '0');

/** A real calendar date as "YYYY-MM-DD", or null. */
export function dateOf(y, m, d) {
    const t = new Date(Date.UTC(y, m - 1, d));
    if (!(y >= 1900 && y <= 2200) || t.getUTCMonth() !== m - 1 || t.getUTCDate() !== d) return null;
    return `${y}-${pad(m)}-${pad(d)}`;
}

const msOf = (date) => Date.parse(`${date}T00:00:00Z`);
const fromMs = (ms) => new Date(ms).toISOString().slice(0, 10);

/** The date `n` days after `date`. */
export function plusDays(date, n) {
    return fromMs(msOf(date) + n * DAY_MS);
}

/** Monday 1 to Sunday 7. */
export function weekdayNumber(date) {
    return new Date(msOf(date)).getUTCDay() || 7;
}

/** Every date from `start` to `end`, both included. */
export function datesBetween(start, end) {
    const out = [];
    for (let d = start; d <= end && out.length < 400; d = plusDays(d, 1)) out.push(d);
    return out;
}

/** The zone the browser knows by this name (a Windows name mapped to its place), or null. */
function knownZone(name) {
    if (!name) return null;
    const cleaned = name.replace(/^\/+/, '').replace(/^"|"$/g, '');
    const zone = WINDOWS_ZONES[cleaned.toLowerCase()] ?? cleaned;
    try {
        return new Intl.DateTimeFormat('en-US', { timeZone: zone }).resolvedOptions().timeZone;
    } catch {
        return null;
    }
}

/** The wall clock in `zone` at the instant `ms`: { date, time }. */
function wallIn(ms, zone) {
    const parts = new Intl.DateTimeFormat('en-US', {
        timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit'
    }).formatToParts(new Date(ms));
    const p = Object.fromEntries(parts.map((x) => [x.type, x.value]));
    return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}

/** The instant a wall clock time in `zone` names (the earlier one when the clocks go back). */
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

/** Text values unescaped: \, \; \\ and \n (RFC 5545 3.3.11). */
function unescapeText(value) {
    return value.replace(/\\([\\;,nN])/g, (_, c) => (c === 'n' || c === 'N' ? '\n' : c));
}

/** One content line: { name, params, value }; a colon inside a quoted parameter doesn't end the name. */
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

/** "P1D", "PT2H30M", "P1W": a duration in minutes, or null. */
function durationMinutes(value) {
    const m = /^P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:\d+S)?)?$/.exec(value.trim());
    if (!m) return null;
    return (Number(m[1] ?? 0) * 7 + Number(m[2] ?? 0)) * 1440 + Number(m[3] ?? 0) * 60 + Number(m[4] ?? 0);
}

/** An RRULE as { freq, interval, count, until, byDay }, or { unread } when Kvell doesn't expand it. */
function readRule(value, zone) {
    const parts = Object.fromEntries(value.split(';').map((p) => p.split('=')).map(([k, v]) => [k.toUpperCase(), v ?? '']));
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
    const how = { DAILY: 'every day', WEEKLY: 'every week', MONTHLY: 'every month', YEARLY: 'every year' }[freq] ?? 'on a pattern';
    return { unread: `repeats ${how} in a way Kvell doesn't read` };
}

/**
 * The events in an iCalendar file. Lines folded onto the next (starting with a space or tab) are
 * joined; Windows line endings and a byte order mark are fine. A cancelled event is left out.
 * Options: `zone`, the center's time zone (times are moved into it).
 */
export function readIcs(text, { zone } = {}) {
    const lines = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').replace(/\n[ \t]/g, '').split('\n');
    const raw = [];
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
        else if (l.name === 'EXDATE') event.exdates.push(...l.value.split(',').map((v) => icsMoment(v, l.params, zone)?.date).filter(Boolean));
        else if (l.name === 'RECURRENCE-ID') event.recurrenceId = icsMoment(l.value, l.params, zone)?.date ?? null;
        else if (l.name === 'UID') event.uid = l.value.trim();
        else if (l.name === 'STATUS') event.cancelled = l.value.trim().toUpperCase() === 'CANCELLED';
    }
    // A changed occurrence (RECURRENCE-ID) takes the place of that date in its repeating event.
    const moved = raw.filter((e) => e.uid && e.recurrenceId);
    const events = [];
    for (const e of raw) {
        if (!e.start) continue;
        const exdates = [...e.exdates, ...(e.rule && !e.recurrenceId ? moved.filter((x) => x.uid === e.uid).map((x) => x.recurrenceId) : [])];
        if (e.cancelled) continue;
        events.push(shapeEvent({ ...e, exdates }));
    }
    return events;
}

/** An event read from iCalendar as Kvell holds it: the last day included, times or a whole day. */
function shapeEvent(e) {
    const allDay = e.start.time === null;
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
        exdates: e.exdates
    };
}

// ---------- spreadsheets ----------

/** Which column holds what, from the header's words: { start, end, name, startTime, endTime, allDay }. */
export function csvColumns(header) {
    const cols = {};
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
 * A date as a school writes it: 2026-09-07, 9/7/2026, 9/7/26, 09-07-2026 (month first, as in the
 * US), "Sep 7, 2026", "Monday, September 7 2026", "7 Sep 2026". A date with no year is put in the
 * school year starting in September of `yearStart`. Null when it isn't a date.
 */
export function readDate(text, yearStart) {
    if (typeof text === 'number') return serialDate(text);
    const t = String(text ?? '').trim().toLowerCase().replace(/(\d)(st|nd|rd|th)\b/g, '$1');
    let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[ t].*)?$/.exec(t);
    if (m) return dateOf(Number(m[1]), Number(m[2]), Number(m[3]));
    m = /^(\d{1,2})[-/.](\d{1,2})(?:[-/.](\d{2}|\d{4}))?(?:\s.*)?$/.exec(t);
    if (m) return withYear(Number(m[1]), Number(m[2]), m[3], yearStart);
    const words = t.replace(/^[a-z]+,?\s+(?=[a-z]+\s+\d|\d)/, (w) => (MONTHS.includes(w.slice(0, 3)) ? w : ''));
    m = /^([a-z]+)\.?\s+(\d{1,2}),?(?:\s+(\d{4}))?\b/.exec(words);
    if (m && MONTHS.includes(m[1].slice(0, 3))) return withYear(MONTHS.indexOf(m[1].slice(0, 3)) + 1, Number(m[2]), m[3], yearStart);
    m = /^(\d{1,2})\s+([a-z]+)\.?,?(?:\s+(\d{4}))?\b/.exec(words);
    if (m && MONTHS.includes(m[2].slice(0, 3))) return withYear(MONTHS.indexOf(m[2].slice(0, 3)) + 1, Number(m[1]), m[3], yearStart);
    return null;
}

/**
 * A date Excel holds as a plain number (a date cell formatted as a number; a fraction is its time of
 * day), 2000 to 2100 only, so a small number is never taken for a date. Dates in a date-formatted
 * cell arrive as text already. Excel's 1900 date system, the one Windows and today's Mac Excel use.
 */
const isSerial = (n) => n >= 36526 && n < 73052; // January 1, 2000 to December 31, 2099

function serialDate(serial) {
    if (!isSerial(serial)) return null;
    return fromMs(Date.UTC(1899, 11, 30) + Math.floor(serial) * DAY_MS);
}

function withYear(month, day, year, yearStart) {
    if (year) return dateOf(year.length === 2 ? 2000 + Number(year) : Number(year), month, day);
    if (!yearStart) return null;
    return dateOf(month >= 9 ? yearStart : yearStart + 1, month, day);
}

/**
 * A time as written: "12:00", "12:00 PM", "12pm", "12:30:00 PM", "noon", "13:30". Hours alone with no
 * am or pm read as the working day does: 7 to 11 morning, 12 noon, 1 to 6 afternoon. Null otherwise.
 */
export function readTime(text) {
    if (typeof text === 'number') {
        // A whole number is an hour, read as the same number written in a CSV ("12", "1") is.
        if (Number.isInteger(text)) return text >= 0 && text <= 23 ? readTime(String(text)) : null;
        // A time Excel holds as a plain fraction of a day, or a date and time (a date's number, as
        // readDate reads, with a fraction): its time of day. Any other number with a fraction is no
        // time, as "12.5" written in a CSV isn't.
        if (text > 0 && text < 1) return clockOf(Math.round(text * 1440));
        return isSerial(text) ? clockOf(Math.round((text - Math.floor(text)) * 1440)) : null;
    }
    // A date and time in one cell ("2026-09-07 12:00", as a spreadsheet's date and time cell reads): its time.
    const t = String(text ?? '').trim().toLowerCase().replace(/^\d{4}-\d{2}-\d{2}[ t](?=\d{2}:\d{2})/, '');
    if (/^noon$|^12 ?noon$/.test(t)) return '12:00';
    if (/^midnight$/.test(t)) return '00:00';
    const m = /^(\d{1,2})(?::(\d{2}))?(?::\d{2})?\s*(a\.?m\.?|p\.?m\.?)?$/.exec(t);
    if (!m) return null;
    // A leading zero ("06:30") is a 24-hour clock, read as written.
    return clockTime(Number(m[1]), Number(m[2] ?? 0), m[3], m[1].length === 2 && m[1].startsWith('0'));
}

const clockOf = (minutes) => (minutes >= 1440 ? null : `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`);

/** Hours and minutes as "HH:MM"; with no am or pm, 1 to 6 are afternoon unless `asWritten`. */
function clockTime(hour, minute, half, asWritten) {
    if (hour > 23 || minute > 59) return null;
    let h = hour;
    if (half) {
        if (hour < 1 || hour > 12) return null;
        h = (hour % 12) + (half.startsWith('p') ? 12 : 0);
    } else if (hour >= 1 && hour <= 6 && !asWritten) {
        h = hour + 12;
    }
    return `${pad(h)}:${pad(minute)}`;
}

const cellText = (cell) => String(cell ?? '').trim();

const HEADING_ROWS = 10; // the heading row is looked for this far down, as the import does (IMPORT-5)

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
 */
function headingRow(rows, yearStart) {
    const candidates = [];
    for (let i = 0; i < Math.min(rows.length, HEADING_ROWS); i++) {
        const start = csvColumns(rows[i]).start;
        if (start !== undefined) candidates.push({ i, start });
    }
    const dated = (row, start) => Boolean(readDate(row[start], yearStart));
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
 */
export function readRows(rows, { yearStart } = {}) {
    const top = headingRow(rows, yearStart);
    const cols = top < 0 ? {} : csvColumns(rows[top]);
    if (cols.start === undefined) return { events: [], unread: 0, unreadRows: [], problem: 'Kvell found no date column. Name the columns in a row near the top, such as Date, Name and End date.' };
    const events = [];
    const unreadRows = [];
    rows.forEach((row, i) => {
        if (i <= top || !filled(row)) return;
        const start = readDate(row[cols.start], yearStart);
        if (!start) {
            unreadRows.push(i + 1);
            return;
        }
        let end = cols.end !== undefined ? readDate(row[cols.end], yearStart) ?? start : start;
        const startTime = cols.startTime !== undefined ? readTime(row[cols.startTime]) : null;
        const endTime = cols.endTime !== undefined ? readTime(row[cols.endTime]) : null;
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
 */
export function readCalendarFile(name, { text = '', sheets = [] } = {}, { zone, yearStart } = {}) {
    const kind = fileKind(name, text);
    const none = { kind, events: [], unread: 0, unreadRows: [] };
    if (kind === 'other') return { ...none, problem: 'Kvell reads calendar files (.ics, as Google Calendar and Outlook export them) and spreadsheets (.xlsx or .csv).' };
    if (kind === 'ics') {
        if (!/BEGIN:VCALENDAR/i.test(text)) return { ...none, problem: 'This file isn\'t a calendar Kvell can read. Export it again from the calendar as .ics.' };
        const events = readIcs(text, { zone });
        return { ...none, events, problem: events.length ? null : 'Kvell found no events in this calendar file.' };
    }
    const reads = sheets.map((sheet) => readRows(sheet.rows, { yearStart }));
    const read = reads.find((r) => !r.problem) ?? reads[0] ?? readRows([]);
    if (read.problem) return { ...none, problem: read.problem };
    return { kind, events: read.events, unread: read.unread, unreadRows: read.unreadRows, problem: read.events.length ? null : 'Kvell found no dates it could read in this file.' };
}

/**
 * Each date an event happens on from `from` to `to` (both included): its own days and, for one that
 * repeats daily, weekly or yearly, the days of each repeat, without the dates it skips (EXDATE).
 * Returns { dates, unread } where `unread` says why a repeat wasn't read (only its first days count).
 */
export function eventDates(event, from, to) {
    const length = Math.round((msOf(event.end) - msOf(event.start)) / DAY_MS);
    const starts = [];
    const rule = event.rule;
    let unread = null;
    if (!rule || rule.unread) {
        starts.push(event.start);
        unread = rule?.unread ?? null;
    } else {
        let n = 0;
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

/** The first time written in a name: "at 12:00", "12pm", "11:30 a.m.", "noon"; null when none. */
export function timeInText(text) {
    const t = String(text ?? '').toLowerCase();
    if (/\bnoon\b/.test(t)) return '12:00';
    const withHalf = /\b(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)(?![a-z])/.exec(t);
    if (withHalf) return clockTime(Number(withHalf[1]), Number(withHalf[2] ?? 0), withHalf[3], false);
    const colon = /\b(\d{1,2}):(\d{2})\b/.exec(t);
    if (colon) return clockTime(Number(colon[1]), Number(colon[2]), null, colon[1].startsWith('0'));
    const at = /\b(?:at|by|until) (\d{1,2})\b(?![:/\d])/.exec(t);
    if (at) return clockTime(Number(at[1]), 0, null, false);
    return null;
}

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
 */
export function guessEvent(event, { openTime } = {}) {
    const name = String(event.name ?? '').toLowerCase();
    if (EARLY.test(name)) return { kind: 'early', time: timeInText(name) ?? event.startTime ?? null };
    if (LATE.test(name)) {
        const delay = /\b(\d|one|two|three)[- ]hours? delay\b/.exec(name);
        const hours = delay ? ({ one: 1, two: 2, three: 3 }[delay[1]] ?? Number(delay[1])) : null;
        const later = hours && openTime ? addHours(openTime, hours) : null;
        return { kind: 'late', time: timeInText(name) ?? event.startTime ?? later };
    }
    if (CLOSED.test(name) || HOLIDAYS.test(name)) return { kind: 'closed', time: null };
    return { kind: 'none', time: null };
}
