// @ts-check
/**
 * Reading and showing dates and times, one way for every screen, the connector and the file readers
 * (SETUP-77, SETUP-45, IMPORT-10). Dates are "YYYY-MM-DD" and times "HH:MM" (24-hour) inside Kvell;
 * this module reads what a person typed or a file holds into those, and writes them back out the way
 * Kvell shows them ("7:30 AM", "Tue, Dec 8", "Tuesday, December 8").
 *
 * Plain JavaScript with no Salesforce import, so the Windows version and the connector
 * (salesforce/connect/hooks.mjs) use it unchanged. Its formatters are built once, here, not per call.
 *
 * Types: written as comments the TypeScript checker reads (`npm run types`), from core/types/kvell.d.ts.
 * @typedef {'notATime' | 'notOnFiveMinutes' | 'endNotAfterStart'} TimeRefusal why checkTimes refuses (R11)
 * @typedef {{ am: TimeText, pm: TimeText }} AmOrPm a time read both ways, for the admin to choose (IMPORT-10)
 * @typedef {'short' | 'shortYear' | 'monthDay' | 'monthYear' | 'weekday'} DateKind one of FORMATS
 */
/** @import { DateText, TimeText } from 'kvell/types' */

// ---------- the plain date and time helpers ----------

/*
 * The plain date and time helpers every screen, the connector and the file readers use, the same in
 * every part: "HH:MM" to minutes and back, a date's weekday, a date n days on, today in a time zone,
 * whether a start and end are times in order (R11's check of a time's shape), whether a value is a
 * date, and a list of dates as typed (R36's splitter). They are plain JavaScript and stay so: they ask
 * nothing of a center's records, every screen calls them many times while it draws (a call into the
 * rules built as WebAssembly would copy its arguments across each time), and the rules keep their own
 * private copies, as any rules in another language must (Rust has its own date arithmetic). Both copies
 * are held to the answers the rules in JavaScript gave before step 2c of the Rust plan removed them
 * (core/engine/rules/tests/dateHelpers.json; kvellDateTime.test.js here).
 */

const SLOT_MINUTES = 5;

// Times already read: a screen reads the same few times many times. At most 1,441 entries.
/** @type {Map<unknown, number>} */
const MINUTES = new Map();

/**
 * "HH:MM" to minutes after midnight. Throws on anything else. "24:00" is allowed as an end.
 * @param {TimeText} time
 * @returns {number}
 */
export function toMinutes(time) {
    const known = MINUTES.get(time);
    if (known !== undefined) return known;
    const match = /^(\d{2}):(\d{2})$/.exec(time ?? '');
    if (!match) throw new Error(`Not a time: ${time}`);
    const minutes = Number(match[1]) * 60 + Number(match[2]);
    if (Number(match[2]) > 59 || minutes > 24 * 60) throw new Error(`Not a time: ${time}`);
    MINUTES.set(time, minutes);
    return minutes;
}

/**
 * Minutes after midnight to "HH:MM".
 * @param {number} minutes
 * @returns {TimeText}
 */
export function toTime(minutes) {
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/**
 * ISO weekday (1 = Monday ... 7 = Sunday) of a calendar date, with no time zone involved. Throws on anything else.
 * @param {DateText} date
 * @returns {number}
 */
export function weekdayOf(date) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date ?? '');
    if (!match) throw new Error(`Not a date: ${date}`);
    const when = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
    // "2026-02-30" would quietly roll over to March; refuse it instead.
    if (when.getUTCMonth() !== Number(match[2]) - 1 || when.getUTCDate() !== Number(match[3])) throw new Error(`Not a date: ${date}`);
    const day = when.getUTCDay();
    return day === 0 ? 7 : day;
}

/**
 * The date n days after (or before) a date, with no time zone involved.
 * @param {DateText} date
 * @param {number} n
 * @returns {DateText}
 */
export function addDays(date, n) {
    weekdayOf(date); // refuses anything that isn't a real date
    const when = new Date(`${date}T00:00:00Z`);
    when.setUTCDate(when.getUTCDate() + n);
    return when.toISOString().slice(0, 10);
}

/**
 * Today's date at the center, from the moment it is now (nowMs, as Date.now() gives it) and the
 * center's time zone.
 * @param {string | null | undefined} timeZone
 * @param {number} nowMs
 * @returns {DateText}
 */
export function todayIn(timeZone, nowMs) {
    const parts = new Intl.DateTimeFormat('en-CA', { timeZone: timeZone || 'UTC', year: 'numeric', month: '2-digit', day: '2-digit' })
        .formatToParts(new Date(nowMs));
    /**
     * Asked for year, month and day, the parts have each (the cast).
     * @type {(type: string) => string}
     */
    const part = (type) => /** @type {Intl.DateTimeFormatPart} */ (parts.find((p) => p.type === type)).value;
    return `${part('year')}-${part('month')}-${part('day')}`;
}

/**
 * R11: times are on 5-minute marks and an end is after its start. Returns null when fine, or the
 * reason it's refused: 'notATime', 'notOnFiveMinutes' or 'endNotAfterStart'.
 * @param {TimeText | null | undefined} start
 * @param {TimeText | null | undefined} end
 * @returns {TimeRefusal | null}
 */
export function checkTimes(start, end) {
    let s;
    let e;
    try {
        // A blank time, or anything else that isn't one, throws, caught below as notATime (the casts, both lines).
        s = toMinutes(/** @type {TimeText} */ (start));
        e = toMinutes(/** @type {TimeText} */ (end));
    } catch {
        return 'notATime';
    }
    if (s % SLOT_MINUTES || e % SLOT_MINUTES) return 'notOnFiveMinutes';
    return e > s ? null : 'endNotAfterStart';
}

/**
 * R11 for the times a record keeps (a usual block's, an absence's, a request's): as checkTimes, and an
 * end within the day, as Salesforce's time fields keep it, so "24:00" typed as an end isn't a time (FILE-4).
 * @param {TimeText | null | undefined} start
 * @param {TimeText | null | undefined} end
 * @returns {TimeRefusal | null}
 */
export function checkKeptTimes(start, end) {
    return end === '24:00' ? 'notATime' : checkTimes(start, end);
}

/**
 * A real calendar date written "YYYY-MM-DD" ("2026-02-30" is not one). Its argument is read as text,
 * so a list holding one date, such as ['2026-01-01'], passes too.
 * @param {unknown} value
 * @returns {boolean}
 */
export function isDate(value) {
    try {
        // Anything else throws, and that is the answer; its pattern reads anything as text (the cast).
        weekdayOf(/** @type {string} */ (value));
        return true;
    } catch {
        return false;
    }
}

/**
 * R36: a list of dates however it arrives: a list, or one text with the dates separated by commas,
 * semicolons, spaces or line breaks (the one splitter for every part: kvellRecords, the doors and
 * Apex's KvellDoor split the same way). An entry that isn't a date is kept, so the rules flag it.
 * @param {unknown} value
 * @returns {unknown[]}
 */
export function splitDates(value) {
    if (Array.isArray(value)) return value;
    return typeof value === 'string' ? value.split(/[\s,;]+/).filter(Boolean) : [];
}

/** @type {(n: number) => string} */
const pad = (n) => String(n).padStart(2, '0');
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const DAY_MS = 86400000;

// ---------- reading a time ----------

/** @type {(h: number, m: number) => TimeText} */
const HHMM = (h, m) => `${pad(h)}:${pad(m)}`;
/** @type {(minutes: number) => TimeText | null} */
const ofMinutes = (minutes) => (minutes >= 1440 ? null : HHMM(Math.floor(minutes / 60), minutes % 60));
// Excel's 1900 date system: January 1, 2000 to December 31, 2099, so a small number is never a date.
/** @type {(n: number) => boolean} */
const isSerial = (n) => n >= 36526 && n < 73052;
// A workbook saved with Excel's 1904 date system counts from January 1, 1904: 1462 days later than 1900's.
const DAYS_1904 = 1462;

/**
 * A time as a person types it or a file holds it, as "HH:MM"; '' when blank; null when it isn't a
 * time. Reads "7:30", "730a", "7:30 PM", "7.30 p.m.", "14:00", "7", "12:30:00 PM", "noon",
 * "12 noon", "midnight", a spreadsheet's date and time ("2026-09-07 12:00"), and a number: a whole
 * number is an hour (as written), a fraction below 1 is Excel's time of day, and a date's number with
 * a fraction is its time of day. `date1904`: the number comes from a workbook using Excel's 1904 date system.
 *
 * One rule for a time written without AM or PM, as a center's day runs (SETUP-77): 6 to 11 are the
 * morning, 12 is noon, 1 to 5 the afternoon; 0, 13 to 23, and an hour written with a leading zero
 * ("06:30", "05:00") are read as written. The options say when that rule is not enough:
 * - `unsure: 'guess'` (the default): the rule decides. A field shows what it read at once, and a
 *   calendar file's guesses are shown for the admin to check.
 * - `unsure: 'ask'` (a spreadsheet import, which saves many rows at once): an hour from 1 to 5 written
 *   with one digit and no AM or PM is not guessed; the answer is { am, pm }, the two readings, for the
 *   admin to choose between (IMPORT-10).
 * - `twelveHour` (with 'ask'): the sheet writes AM and PM elsewhere, so any hour from 1 to 9 written
 *   with one digit and no AM or PM is asked as well.
 *
 * Only `unsure: 'ask'` can answer { am, pm }, so the checker is told so (the overloads): a guess is a
 * time, '' or null.
 * @param {unknown} value
 * @param {{ unsure?: 'guess' | 'ask', twelveHour?: boolean, date1904?: boolean }} [options]
 * @returns {TimeText | '' | null | AmOrPm}
 *
 * @overload
 * @param {unknown} value
 * @param {{ unsure?: 'guess', twelveHour?: boolean, date1904?: boolean }} [options]
 * @returns {TimeText | '' | null}
 *
 * @overload
 * @param {unknown} value
 * @param {{ unsure?: 'guess' | 'ask', twelveHour?: boolean, date1904?: boolean }} [options]
 * @returns {TimeText | '' | null | AmOrPm}
 */
export function readTime(value, { unsure = 'guess', twelveHour = false, date1904 = false } = {}) {
    if (typeof value === 'number') {
        if (Number.isInteger(value)) return value >= 0 && value <= 23 ? readTime(String(value), { unsure, twelveHour }) : null;
        if (value > 0 && value < 1) return ofMinutes(Math.round(value * 1440));
        return isSerial(date1904 ? value + DAYS_1904 : value) ? ofMinutes(Math.round((value - Math.floor(value)) * 1440)) : null;
    }
    let s = String(value ?? '').trim().toLowerCase();
    if (!s) return '';
    s = s.replace(/^\d{4}-\d{2}-\d{2}[ t](?=\d)/, '');
    if (/^(12 ?)?noon$/.test(s)) return '12:00';
    if (s === 'midnight') return '00:00';
    s = s.replace(/([ap])\.?\s*m\.?$/, '$1m').replace(/\./g, ':').replace(/\s+/g, '');
    const m = /^(\d{1,2})(?::?(\d{2}))?(?::\d{2})?(a|am|p|pm)?$/.exec(s);
    if (!m) return null;
    let h = Number(m[1]);
    const min = Number(m[2] ?? 0);
    if (min > 59) return null;
    const half = m[3]?.charAt(0);
    if (half) {
        if (h < 1 || h > 12) return null;
        return HHMM((h % 12) + (half === 'p' ? 12 : 0), min);
    }
    if (h > 23) return null;
    const oneDigit = m[1].length === 1 && h >= 1;
    if (unsure === 'ask' && oneDigit && (h <= 5 || twelveHour)) return { am: HHMM(h, min), pm: HHMM(h + 12, min) };
    if (oneDigit && h <= 5) h += 12;
    return HHMM(h, min);
}

// ---------- reading a date ----------

/**
 * A real calendar date from 1900 to 2200 as "YYYY-MM-DD", or null.
 * @param {number} y
 * @param {number} m
 * @param {number} d
 * @returns {DateText | null}
 */
function dateOf(y, m, d) {
    const t = new Date(Date.UTC(y, m - 1, d));
    if (!(y >= 1900 && y <= 2200) || t.getUTCMonth() !== m - 1 || t.getUTCDate() !== d) return null;
    return `${y}-${pad(m)}-${pad(d)}`;
}

/**
 * Today in this computer's own calendar, as "YYYY-MM-DD", for a date field given no center's today.
 * @returns {DateText}
 */
export function localToday() {
    const now = new Date();
    return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/**
 * A date as a person types it or a file holds it, as "YYYY-MM-DD"; '' when blank; null when it isn't
 * a date. Month before day, as US centers and schools write it: "2026-12-08", "2026/12/8", "12/8",
 * "12/8/26", "12-8-2026", "Dec 8", "Tue, Dec 8, 2026", "Monday, December 8th 2026", "8 December",
 * "Sept. 7 2027"; a date followed by a time ("9/7/2026 0:00", "2026-09-07T00:00:00") is its date; a
 * number is Excel's date number (2000 to 2099 only; counted from 1904 with `date1904`, as a workbook
 * saved with Excel's 1904 date system holds it). A date written without a year needs one option:
 * - `today` (a typed date, SETUP-77): the next such date from two months before today on, so in
 *   December "Jun 11" is next June and "Nov 30" last week; "today" and "tomorrow" are read too.
 * - `yearStart` (a school calendar's file, SETUP-45): the school year starting that September,
 *   September to December that year and January to August the next.
 * With neither, a date without a year isn't read. `textAfter` (a school calendar's cell, SETUP-45): words
 * after the date are left aside and a range is read as its first day, so "9/7/2026 (Labor Day)",
 * "Sep 7, 2026 - Labor Day", "December 21-January 1" and "Nov 26-27" are read; a typed date has no
 * text after it.
 * @param {unknown} value
 * @param {{ today?: string | null, yearStart?: number, textAfter?: boolean, date1904?: boolean }} [options]
 * @returns {DateText | '' | null}
 */
export function readDate(value, { today, yearStart, textAfter = false, date1904 = false } = {}) {
    if (typeof value === 'number') {
        const serial = date1904 ? value + DAYS_1904 : value;
        return isSerial(serial) ? new Date(Date.UTC(1899, 11, 30) + Math.floor(serial) * DAY_MS).toISOString().slice(0, 10) : null;
    }
    const s = String(value ?? '').trim().toLowerCase().replace(/(\d)(st|nd|rd|th)\b/g, '$1');
    if (!s) return '';
    const base = isDate(today) ? today : null;
    if (base && s === 'today') return base;
    if (base && s === 'tomorrow') return addDays(base, 1);
    let y;
    let m;
    let d;
    /** @type {[number | undefined, number, number] | RegExpExecArray | null} */
    let match = textAfter ? firstDate(s) : null;
    if (match) {
        [y, m, d] = match;
    } else if ((match = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[ t]\d.*)?$/.exec(s))) {
        // The pattern has three groups: year, month and day (the cast).
        return dateOf(.../** @type {[number, number, number]} */ (match.slice(1, 4).map(Number)));
    } else if ((match = /^(\d{1,2})[-/.](\d{1,2})(?:[-/.](\d{2}|\d{4}))?(?:\s+\d{1,2}:\d{2}.*)?$/.exec(s))) {
        [m, d] = [Number(match[1]), Number(match[2])];
        if (match[3]) y = match[3].length === 2 ? 2000 + Number(match[3]) : Number(match[3]);
    } else {
        // Words: an optional weekday, then "Dec 8" or "8 Dec", then an optional year.
        const words = s.replace(/,/g, ' ').split(/\s+/).filter((w) => !/^(mon|tue|wed|thu|fri|sat|sun)[a-z]*\.?$/.test(w));
        /** @type {(w: string) => number} */
        const month = (w) => MONTHS.indexOf(w.replace(/\.$/, '').slice(0, 3)) + 1;
        if (words.length < 2 || words.length > 3) return null;
        if (month(words[0]) && /^\d{1,2}$/.test(words[1])) [m, d] = [month(words[0]), Number(words[1])];
        else if (/^\d{1,2}$/.test(words[0]) && month(words[1])) [m, d] = [month(words[1]), Number(words[0])];
        else return null;
        if (words[2]) {
            if (!/^\d{4}$/.test(words[2])) return null;
            y = Number(words[2]);
        }
    }
    if (y !== undefined) return dateOf(y, m, d);
    if (base) {
        // The next such date from two months ago on: dates are mostly typed ahead, a few just past.
        const cutoff = addDays(base, -61);
        const year = Number(base.slice(0, 4));
        for (let c = year - 1; c <= year + 4; c++) {
            const date = dateOf(c, m, d);
            if (date && date >= cutoff) return date;
        }
        return null;
    }
    if (yearStart) return dateOf(m >= 9 ? yearStart : yearStart + 1, m, d);
    return null;
}

/**
 * With `textAfter`: the [year or undefined, month, day] a cell starts with, whatever follows it; null when it starts with none.
 * @param {string} s
 * @returns {[number | undefined, number, number] | null}
 */
function firstDate(s) {
    let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?!\d)/.exec(s);
    if (m) return [Number(m[1]), Number(m[2]), Number(m[3])];
    m = /^(\d{1,2})[-/.](\d{1,2})(?:[-/.](\d{4}|\d{2}))?(?!\d)/.exec(s);
    if (m) return [m[3] ? (m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3])) : undefined, Number(m[1]), Number(m[2])];
    // An optional weekday first ("Monday, September 7 2026"), then "Sep 7" or "7 Sep", an optional year, then anything.
    const words = s.replace(/^(mon|tue|wed|thu|fri|sat|sun)[a-z]*\.?,?\s+/, '');
    /** @type {(w: string) => number} */
    const month = (w) => MONTHS.indexOf(w.slice(0, 3)) + 1;
    m = /^([a-z]+)\.?\s+(\d{1,2})(?!\d),?(?:\s+(\d{4})(?!\d))?/.exec(words);
    if (m && month(m[1])) return [m[3] ? Number(m[3]) : undefined, month(m[1]), Number(m[2])];
    m = /^(\d{1,2})\s+([a-z]+)\.?,?(?:\s+(\d{4})(?!\d))?/.exec(words);
    if (m && month(m[2])) return [m[3] ? Number(m[3]) : undefined, month(m[2]), Number(m[1])];
    return null;
}

// ---------- showing a time ----------

/**
 * A time as every Kvell screen writes it: "07:30" (or 450, minutes after midnight) as "7:30 AM",
 * "13:05" as "1:05 PM", "00:00" and "24:00" as "12:00 AM". '' for anything that isn't a time.
 * @param {unknown} time
 * @returns {string}
 */
export function clock(time) {
    const text = typeof time === 'number' ? (Number.isInteger(time) && time >= 0 && time <= 1440 ? toTime(time) : '') : String(time ?? '');
    const m = /^(\d{1,2}):(\d{2})/.exec(text);
    if (!m) return '';
    const h = Number(m[1]);
    const suffix = h < 12 || h === 24 ? 'AM' : 'PM';
    return `${h % 12 === 0 ? 12 : h % 12}:${m[2]} ${suffix}`;
}

/**
 * A stretch of time written short, as Coverage's Week lists a room's times (D251): "8–9 AM", "8:30–9 AM",
 * "11 AM–1 PM" (the AM or PM said once when both ends share it, a whole hour without ":00"). '' when
 * either end isn't a time.
 * @param {unknown} start
 * @param {unknown} end
 * @returns {string}
 */
export function clockSpan(start, end) {
    const a = clock(start);
    const b = clock(end);
    if (!a || !b) return '';
    /** @type {(said: string) => [string, string]} */
    const parts = (said) => {
        const [time, suffix] = said.split(' ');
        return [time.replace(/:00$/, ''), suffix];
    };
    const [t1, s1] = parts(a);
    const [t2, s2] = parts(b);
    return s1 === s2 ? `${t1}–${t2} ${s2}` : `${t1} ${s1}–${t2} ${s2}`;
}

// ---------- showing a date ----------

/** @type {(options: Intl.DateTimeFormatOptions) => Intl.DateTimeFormat} */
const format = (options) => new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', ...options });
/** @type {Record<DateKind, Intl.DateTimeFormat>} */
const FORMATS = {
    short: format({ weekday: 'short', month: 'short', day: 'numeric' }),
    shortYear: format({ weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }),
    monthDay: format({ month: 'short', day: 'numeric' }),
    monthYear: format({ month: 'long', year: 'numeric' }),
    weekday: format({ weekday: 'long' })
};

/**
 * A date written with one of FORMATS; a value that isn't a date comes back as it was ('' for none).
 * @param {unknown} date
 * @param {DateKind} kind
 * @returns {string}
 */
function said(date, kind) {
    return isDate(date) ? FORMATS[kind].format(new Date(`${date}T00:00:00Z`)) : String(date ?? '');
}

/**
 * The year is said when `today` is given and the date is in another year (U11).
 * @type {(date: unknown, today: unknown) => boolean}
 */
const otherYear = (date, today) => typeof today === 'string' && today.length >= 4 && String(date).slice(0, 4) !== today.slice(0, 4);

/**
 * "Tue, Dec 8", as Kvell writes a day everywhere; "Fri, Jun 11, 2027" when `today` is given and it isn't this year.
 * @param {unknown} date
 * @param {DateText | null} [today]
 * @returns {string}
 */
export function shortDate(date, today) {
    return said(date, otherYear(date, today) ? 'shortYear' : 'short');
}

/**
 * "Tue, Dec 8, 2026": a short date always with its year.
 * @param {unknown} date
 * @returns {string}
 */
export function shortDateYear(date) {
    return said(date, 'shortYear');
}

/**
 * As a sentence or heading names a day. D161: dates are written short, "Mar 1" style, so this is
 * shortDate: "Tue, Dec 8"; with ", 2027" when `today` is given and it isn't this year.
 * @param {unknown} date
 * @param {DateText | null} [today]
 * @returns {string}
 */
export function longDate(date, today) {
    return shortDate(date, today);
}

/**
 * A day always with its year (printed plans, a calendar's days, the connector), short (D161): "Tue, Dec 8, 2026".
 * @param {unknown} date
 * @returns {string}
 */
export function fullDate(date) {
    return said(date, 'shortYear');
}

/**
 * "Dec 8": the month and day alone.
 * @param {unknown} date
 * @returns {string}
 */
export function monthDay(date) {
    return said(date, 'monthDay');
}

/**
 * "December 2026": a month and its year.
 * @param {unknown} date
 * @returns {string}
 */
export function monthYear(date) {
    return said(date, 'monthYear');
}

/**
 * "Tuesday".
 * @param {unknown} date
 * @returns {string}
 */
export function weekdayName(date) {
    return said(date, 'weekday');
}

/**
 * A week's dates as both week views and the app's bar name them: "Dec 7 to 13, 2026"; across
 * months "Nov 30 to Dec 6, 2026"; across years both years (ROOMS-8, TEACH-13).
 * @param {DateText} first
 * @param {DateText} last
 * @returns {string}
 */
export function weekLabel(first, last) {
    const [y1, m1] = first.split('-');
    const [y2, m2] = last.split('-');
    /** @type {(date: DateText) => string} */
    const day = (date) => said(date, 'monthDay');
    if (y1 !== y2) return `${day(first)}, ${y1} to ${day(last)}, ${y2}`;
    if (m1 !== m2) return `${day(first)} to ${day(last)}, ${y2}`;
    return `${day(first)} to ${Number(last.slice(8))}, ${y2}`;
}

// ---------- a time that can't be used ----------

/**
 * What checkTimes refused (R11), in the one set of words every screen and the connector use; null
 * when nothing was. `one`: a single time is being checked (a center's or room's opening, a special
 * day's closing), so the words are about one time, not a start and an end.
 * @param {string | null | undefined} refused
 * @param {{ one?: boolean }} [options]
 * @returns {string | null}
 */
export function timeWords(refused, { one = false } = {}) {
    if (refused === 'notOnFiveMinutes') return one ? 'Use a time on a 5-minute mark, such as 7:30 or 7:35.' : 'Use times on 5-minute marks, such as 7:30 or 7:35.';
    if (refused === 'notATime') return one ? 'Write a time such as 7:30 AM or 2:15 PM.' : 'Write the times such as 7:30 AM or 2:15 PM.';
    if (refused === 'endNotAfterStart') return 'The end time must be after the start time.';
    return null;
}

/**
 * One time checked alone (as an opening, closing or a special day's time): its words, or null when fine. Callers handle a blank one themselves: here it would get the "Write a time" words.
 * @param {TimeText | null | undefined} time
 * @returns {string | null}
 */
export function oneTimeWords(time) {
    return timeWords(checkTimes(time, '24:00'), { one: true });
}
