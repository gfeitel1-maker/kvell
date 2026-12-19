// @ts-check
import { readTime, addDays, weekdayOf, isDate } from 'c/kvellDateTime';
import { clip } from 'c/kvellFieldErrors';
/** @import { Id, DateText, TimeText } from 'kvell/types' */

/**
 * @typedef {{ md?: string, mdM?: string, mdD?: string, mdY?: string, dm?: string, dmD?: string, dmM?: string, dmY?: string,
 *   num?: string, numM?: string, numD?: string, numY?: string, wd?: string, wdNext?: string, wdN?: string, wdM?: string,
 *   wdMD?: string, wdY?: string, wdNM?: string, wdND?: string, wdNY?: string, wdTD?: string, wdOD?: string, rel?: string,
 *   span?: string, spanAll?: string, ord?: string, ordD?: string }} DateGroups
 *   DATE's named groups, as a match gives them (a group that didn't take part is undefined)
 * @typedef {{ month?: number, day?: number, year?: number | null, date?: DateText | null }} Parts
 *   one date as written: a month, day and year, or its date when it's already known
 * @typedef {{ index: number, end: number, returning: boolean, until: boolean, backUntil: boolean, scattered: boolean,
 *   kind: string, startDate: DateText, endDate: DateText | null }} Found a date mentioned, and the end of its range
 * @typedef {{ from: string | null, teacherId: Id | null, startDate: DateText | null, endDate: DateText | null,
 *   start: TimeText | null, end: TimeText | null, reason: string | null, scattered: boolean }} Guess a request read from its text
 * @typedef {{ line: string, sent: string[] }} FromLine a From line, with the Date and Sent lines of the same email
 */

/**
 * Reading a time-off request (D65): who sent it, which days and times it is about, and which of the
 * center's own absence reasons it is closest to (D99), guessed from a pasted or uploaded email. Everything here is a guess for the admin to
 * check (D66); anything it can't read stays null rather than being made up. It never suggests who
 * should cover (D23). Plain JavaScript with no Salesforce import: the same text and date always
 * give the same answer.
 */

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const WEEKDAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
// A weekday in full or short ("mon", "tues", "thurs"), as a word of its own.
const WEEKDAY = 'mon(?:day)?|tue(?:s(?:day)?)?|wed(?:nesday)?|thu(?:r(?:s(?:day)?)?)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?';
const MONTH = '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\.?';
const ORD = '(?:st|nd|rd|th)?';

// One date as written, in any of the ways an email says it. Named groups say which way.
const DATE = new RegExp(
    `(?<![a-z0-9/:.])(?:${[
        `(?<md>(?<mdM>${MONTH})\\s+(?<mdD>\\d{1,2})${ORD}(?![\\d:])(?:,?\\s*(?<mdY>\\d{4})(?!\\d))?)`,
        `(?<dm>(?<dmD>\\d{1,2})${ORD}\\s+(?:of\\s+)?(?<dmM>${MONTH})(?![a-z])(?:,?\\s*(?<dmY>\\d{4})(?!\\d))?)`,
        '(?<num>(?<numM>\\d{1,2})\\/(?<numD>\\d{1,2})(?:\\/(?<numY>\\d{4}|\\d{2}))?(?![\\d/])(?!\\s*days?\\b))',
        // "Monday the 14th", "Mon, Dec 14", "Mon 12/14": a date written after the weekday decides it.
        `(?<wd>(?:(?<wdNext>next|this)\\s+)?(?<wdN>${WEEKDAY})s?(?![a-z])\\.?(?:,?\\s+(?:(?<wdM>${MONTH})\\s+(?<wdMD>\\d{1,2})${ORD}(?:,?\\s*(?<wdY>\\d{4})(?!\\d))?|(?<wdNM>\\d{1,2})\\/(?<wdND>\\d{1,2})(?:\\/(?<wdNY>\\d{4}|\\d{2}))?|the\\s+(?<wdTD>\\d{1,2})${ORD}|(?<wdOD>\\d{1,2})(?:st|nd|rd|th))(?![\\d:/a-z]))?)`,
        '(?<rel>the day after tomorrow|day after tomorrow|tomorrow|today)(?![a-z])',
        // "next week", "all next week", "the rest of the week": the center's open days in that week.
        '(?<span>(?<spanAll>(?:all|the\\s+whole)\\s+(?:of\\s+)?)?next\\s+week|(?:the\\s+)?rest\\s+of\\s+(?:the|this)\\s+week)(?![a-z])',
        '(?<ord>(?:the\\s+)?(?<ordD>\\d{1,2})(?:st|nd|rd|th)(?![a-z]))'
    ].join('|')})`,
    'g'
);
// Between two dates of one range: "Dec 21-23", "21st to 23rd", "Monday through Wednesday".
const JOIN = /\s*(?:-|–|—|to|through|thru|until|till)\s*(?:the\s+)?/y;
// A day number alone ends a range that began with a month ("Dec 21-23"); "23 Dec" is a date of its own.
const BARE_DAY = new RegExp(`(\\d{1,2})${ORD}(?![\\d:/a-z])(?!\\s*(?:a\\.?m|p\\.?m))`, 'y');
// "between Dec 21 and Dec 23": "and" joins a range only after "between".
const BETWEEN = /\bbetween\s+$/;
const AND_JOIN = /\s+and\s+(?:the\s+)?/y;
// "back on the 28th", "returning Monday", "back to work Thursday": the day they return, not a day off.
const RETURN = /\b(?:back|return|returns|returning)(?:\s+(?:to|at)\s+work)?(?:\s+(?:on|by))?\s*$/;
// "out until Dec 10" with no day before it: the last day off, the first one not said.
const UNTIL = /\b(?:until|till|til|through|thru)\s*(?:the\s+)?$/;
// "won't be back to work until Thursday": Thursday is the day they return, so the day before is the last day off.
const BACK_UNTIL = /\b(?:back|return|returns|returning)(?:\s+(?:to|at)\s+work)?\s+(?:until|till|til)\s*(?:the\s+)?$/;
// "Dec 9, 10 and 11": more days of the same month listed after the first.
// "9-11 Dec": a day number before a joint, ending where a date with its month begins.
const BARE_BEFORE = /(?<![\d/:.,])(\d{1,2})\s*(?:-|–|—|to|through|thru|until|till)\s*$/;
// Short weekday names that are also everyday words ("I sat up all night", "too much sun"): read
// as a day only with a sign that they are one (see isDoubtfulWeekday).
const WORD_WEEKDAYS = ['sat', 'sun'];
const WEEKDAY_CUE = /(?:\b(?:on|this|next|until|till|til|thru|through|from|by|to)\s+|[-–—]\s*)$/;
const SENTENCE_START = /(?:^|[.!?]\s+|\n\s*)$/;
// "next week" and "the rest of the week" are said about other things too ("can we talk next week?"):
// they are days off only in a sentence that says someone is away.
const AWAY = /\b(?:out|off|away|absent|leave|vacation|trip|holiday|sick|ill|miss|missing|cover|back|until|till)\b|(?:not|n't|cannot)\s+(?:be\s+)?(?:in|com|make|there|work)/;
const NEXT_WEEK = /\bnext\s+week(?![a-z])/g;
const SEE_YOU = /\bsee you\s*$/;
// "out next week except Tuesday": a weekday after these is not the day off.
const EXCEPT = /\b(?:except|but|besides|other than|apart from|not)\s+(?:on\s+)?$/;
const MONDAY_TO_FRIDAY = [1, 2, 3, 4, 5];
// Not the start of a range of times ("Dec 9, 1-5pm").
const LISTED_DAY = new RegExp(`(?:\\s*,\\s*(?:and\\s+)?|\\s+and\\s+)(\\d{1,2})${ORD}(?![\\d:/a-z])(?!\\s*(?:a\\.?m|p\\.?m))(?!\\s*(?:-|–|—|to)\\s*\\d)`, 'y');
// "the 14th and 15th": with no month, only a day written with "th" ("and 2 kids" is not a day).
const LISTED_ORDINAL = /(?:\s*,\s*(?:and\s+)?|\s+and\s+)(?:the\s+)?(\d{1,2})(?:st|nd|rd|th)(?![\d:/a-z])/y;
// Between days listed in full ("Dec 9 and Dec 11", "Thursday, Friday"); dates with their month may
// also be listed one to a line, with or without a bullet ("•", "*"; "-" would be a range).
const LIST_SEP = /\s*,\s*(?:and\s+)?|\s+and\s+/y;
const LINE_SEP = /[ \t]*\n[ \t]*(?:[*•][ \t]*)?/y;
// "from 1 to close", "2:30pm until closing", "3 to end of day": until the center closes.
const TO_CLOSE = /(?<![\d:/.])(\d{1,2})(?::([0-5]\d))?\s*(a\.?m\.?|p\.?m\.?)?\s*(?:-|–|—|to|until|till|til)\s*(?:the\s+)?(?:close|closing|end of (?:the\s+)?day)\b/;
const MERIDIEM = '(a\\.?m\\.?|p\\.?m\\.?)?';
const TIME = new RegExp(
    `(?<![\\d:/.])(?:(from|between)\\s+)?(\\d{1,2})(?::([0-5]\\d))?\\s*${MERIDIEM}\\s*(-|–|—|to|until|till|and)\\s*(\\d{1,2})(?::([0-5]\\d))?\\s*${MERIDIEM}(?![\\d:a-z])`,
    'g'
);
// D99, LEAVE-70: what a message says, and the words in a center's reason names that answer it.
// "leave" counts only as time off ("on leave"), never as leaving ("leave early for the dentist").
const REASON_TOPICS = [
    { says: /\b(?:sick|ill|illness|unwell|fever|flu|doctor|not feeling well)\b/, names: ['sick', 'medical'] },
    {
        says: /\b(?:vacation|trip|holiday|holidays)\b|\bleave\b(?!\s+(?:early|at|by|around|before|after|work|school|the|for|to|a|my|from|this|it)\b)/,
        names: ['planned', 'vacation', 'leave', 'holiday']
    },
    { says: /\b(?:appointment|dentist)\b/, names: ['appointment'] },
    { says: /\b(?:family|child|funeral)\b/, names: ['family'] },
    { says: /\b(?:training|conference)\b/, names: ['training'] }
];
const EMAIL = /[^\s<>"'(),;:[\]]+@[^\s<>"'(),;:[\]]+\.[a-z]{2,}/i;
// Header lines that are not the request itself: the date it was sent would read as a day off.
const SKIP_HEADER = /^(?:date|sent|to|cc|bcc|received|message-id|mime-version|content-[a-z-]+|reply-to|return-path|x-[a-z0-9-]+|in-reply-to|references|delivered-to|dkim-signature|arc-[a-z-]+|authentication-results|thread-[a-z-]+|importance):/i;
// The line that starts a forwarded or replied-to email's own headers.
const FORWARD = /^(?:-+\s*(?:forwarded|original)\s+message\s*-+|begin forwarded message:?|_{10,})$/i;
// A reply's "On Mon, Dec 7, 2026 at 8:14 AM Ana <ana@...> wrote:": the date it was sent, not a day off.
const REPLY_START = /^on\s.*\d/i;
const WROTE = /\bwrote:\s*$/i;

/** @type {(n: number | undefined) => string} */
const pad = (n) => String(n).padStart(2, '0');

/**
 * A real calendar date as "YYYY-MM-DD", or null ("2026-02-30" is not one).
 * @param {number | null | undefined} year
 * @param {number} month
 * @param {number | undefined} day
 * @returns {DateText | null}
 */
function realDate(year, month, day) {
    const text = `${year}-${pad(month)}-${pad(day)}`;
    try {
        weekdayOf(text);
        return text;
    } catch {
        return null;
    }
}

/**
 * The first date with this month and day on or after `from` (the same year, or the next).
 * @param {number} month
 * @param {number | undefined} day
 * @param {DateText} from
 * @returns {DateText | null}
 */
function nextMonthDay(month, day, from) {
    const year = Number(from.slice(0, 4));
    for (const y of [year, year + 1, year + 2, year + 3, year + 4]) {
        const date = realDate(y, month, day);
        if (date && date >= from) return date;
    }
    return null; // a day no month has, or 29 February more than four years out
}

/**
 * The first date with this day of the month on or after `from`.
 * @param {number | undefined} day
 * @param {DateText} from
 * @returns {DateText | null}
 */
function nextDayOfMonth(day, from) {
    let year = Number(from.slice(0, 4));
    let month = Number(from.slice(5, 7));
    for (let i = 0; i < 13; i++) {
        const date = realDate(year, month, day);
        if (date && date >= from) return date;
        month = month === 12 ? 1 : month + 1;
        if (month === 1) year++;
    }
    return null;
}

/** @type {(name: string) => number} */
const monthNumber = (name) => MONTHS.indexOf(name.slice(0, 3)) + 1;
/** @type {(y: string) => number} */
const fullYear = (y) => (y.length === 2 ? 2000 + Number(y) : Number(y));

/**
 * One date as written: { month?, day, year?, date? } where `date` is set when it's already known.
 * @param {DateGroups} g
 * @param {DateText} base
 * @returns {Parts}
 */
function partsOf(g, base) {
    if (g.md || g.dm) {
        const [m, d, y] = g.md ? [g.mdM, g.mdD, g.mdY] : [g.dmM, g.dmD, g.dmY];
        // A date with its month always has its month's name (DATE's md and dm).
        return { month: monthNumber(/** @type {string} */ (m)), day: Number(d), year: y ? Number(y) : null };
    }
    if (g.num) return { month: Number(g.numM), day: Number(g.numD), year: g.numY ? fullYear(g.numY) : null };
    if (g.wd) {
        // A weekday's month day comes with its month's name (DATE's wd).
        if (g.wdMD) return { month: monthNumber(/** @type {string} */ (g.wdM)), day: Number(g.wdMD), year: g.wdY ? Number(g.wdY) : null };
        if (g.wdNM) return { month: Number(g.wdNM), day: Number(g.wdND), year: g.wdNY ? fullYear(g.wdNY) : null };
        if (g.wdTD || g.wdOD) return { day: Number(g.wdTD ?? g.wdOD) };
        const target = WEEKDAYS.indexOf(/** @type {string} */ (g.wdN).slice(0, 3)) + 1; // a weekday match always names its day
        // "next Tuesday" is the Tuesday of next week (weeks run Monday to Sunday).
        if (g.wdNext === 'next') return { date: addDays(mondayAfter(base), target - 1) };
        return { date: addDays(base, (target - weekdayOf(base) + 7) % 7) };
    }
    if (g.rel) return { date: addDays(base, g.rel === 'today' ? 0 : g.rel === 'tomorrow' ? 1 : 2) };
    return { day: Number(g.ordD) };
}

/** The Monday that starts the week after this date's (weeks run Monday to Sunday). */
/** @type {(date: DateText) => DateText} */
const mondayAfter = (date) => addDays(date, 8 - weekdayOf(date));

/** A weekday alone ("Monday", "tues"), with no "next" or "this" and no date after it. */
/** @type {(g: DateGroups) => boolean} */
const plainWeekday = (g) => Boolean(g.wd && !g.wdNext && !g.wdMD && !g.wdNM && !g.wdTD && !g.wdOD);

/**
 * "next week" (or "all next week"): the open days of next week, first to last; "the rest of the
 * week": the open days left in this week from `base` on, or null when none are left. `open` is the
 * center's open weekdays, Monday (1) to Sunday (7), in order.
 * @param {DateGroups} g
 * @param {DateText} base
 * @param {readonly number[]} open
 * @returns {[DateText, DateText] | null}
 */
function weekSpan(g, base, open) {
    const weekday = weekdayOf(base);
    // Asked only for a span (g.span), and with open days, never none (readRequest: Monday to Friday when none are given).
    if (/** @type {string} */ (g.span).includes('next')) {
        const monday = mondayAfter(base);
        return [addDays(monday, open[0] - 1), addDays(monday, /** @type {number} */ (open.at(-1)) - 1)];
    }
    const left = open.filter((d) => d >= weekday);
    // Past left.length (the cast).
    return left.length ? [addDays(base, left[0] - weekday), addDays(base, /** @type {number} */ (left.at(-1)) - weekday)] : null;
}

/**
 * Where the sentence holding `index` starts and ends (at ".", "!", "?" or a new line).
 * @param {string} text
 * @param {number} index
 * @returns {[number, number]}
 */
function sentenceAround(text, index) {
    const marks = ['.', '!', '?', '\n'];
    const start = Math.max(...marks.map((c) => text.lastIndexOf(c, index - 1))) + 1;
    const ends = marks.map((c) => text.indexOf(c, index)).filter((i) => i >= 0);
    return [start, ends.length ? Math.min(...ends) : text.length];
}

/**
 * Whether a weekday alone, read as a day, is between `from` and `to` (not after "except").
 * @param {string} text
 * @param {number} from
 * @param {number} to
 * @param {string} original
 * @returns {boolean}
 */
function weekdayBetween(text, from, to, original) {
    const scan = new RegExp(DATE.source, 'g');
    scan.lastIndex = from;
    for (let m = scan.exec(text); m && m.index < to; m = scan.exec(text)) {
        const excepted = EXCEPT.test(text.slice(Math.max(0, m.index - 14), m.index));
        // DATE names its groups, so every match has them (the casts here and below).
        if (plainWeekday(/** @type {DateGroups} */ (m.groups)) && !excepted && !isDoubtfulWeekday(/** @type {DateGroups} */ (m.groups), text, m.index, original, false)) return true;
    }
    return false;
}

/**
 * The date of some parts, the first one on or after `from` unless a year is given.
 * @param {Parts} parts
 * @param {DateText} from
 * @returns {DateText | null}
 */
function resolve(parts, from) {
    if (parts.date) return parts.date;
    if (parts.month) {
        if (parts.month > 12) return null;
        return parts.year ? realDate(parts.year, parts.month, parts.day) : nextMonthDay(parts.month, parts.day, from);
    }
    return nextDayOfMonth(parts.day, from);
}

/**
 * "sat" or "sun" alone, with no sign it is a day: no "next" or "this", no day number after it, not
 * after "on", "until", "from" or a range joint, not starting a range to another day ("Sat-Sun",
 * "sat to Dec 14"), and not capitalised in the middle of a sentence ("out Sat"). `original` is the
 * text before lowercasing.
 * @param {DateGroups} g
 * @param {string} text
 * @param {number} index
 * @param {string} original
 * @param {boolean} startsRange
 * @returns {boolean}
 */
function isDoubtfulWeekday(g, text, index, original, startsRange) {
    // Past !g.wd, so the weekday's name is there.
    if (!g.wd || !WORD_WEEKDAYS.includes(/** @type {string} */ (g.wdN)) || g.wdNext || g.wdM || g.wdTD || g.wdOD || startsRange) return false;
    const before = text.slice(Math.max(0, index - 12), index);
    if (WEEKDAY_CUE.test(before)) return false;
    const capital = original.length === text.length && /[A-Z]/.test(original[index]);
    return !capital || SENTENCE_START.test(before);
}

/**
 * How a date is written, for lists: only dates written the same way are listed together.
 * @param {DateGroups} g
 * @returns {string}
 */
function dateKind(g) {
    if (g.span) return 'span';
    if (g.rel) return 'relative';
    if (g.md || g.dm || g.num || g.wdMD || g.wdNM) return 'dated';
    return g.wd && !g.wdTD && !g.wdOD ? 'weekday' : 'day';
}

/**
 * Days listed after a date that starts at `first` ("Dec 9, 10 and 11", "Dec 9 and Dec 11",
 * "Thursday and Friday"): their dates (null for one that isn't real) and where the list ends.
 * @param {string} text
 * @param {number} at
 * @param {DateGroups} g
 * @param {Parts} start
 * @param {DateText} first
 * @param {DateText} base
 * @param {string} original
 * @returns {{ listed: (DateText | null)[], at: number }}
 */
function listedAfter(text, at, g, start, first, base, original) {
    const kind = dateKind(g);
    /** @type {(DateText | null)[]} */
    const listed = [];
    let previous = first;
    for (;;) {
        // "Dec 9, 10 and 11" lists days of its month; "the 14th and 15th" days written with "th".
        const listedDay = start.month ? LISTED_DAY : kind === 'day' ? LISTED_ORDINAL : null;
        if (listedDay) listedDay.lastIndex = at;
        const bare = listedDay?.exec(text);
        if (bare) {
            listed.push(resolve({ day: Number(bare[1]), month: start.month, year: start.year }, first));
            at = /** @type {RegExp} */ (listedDay).lastIndex; // bare was found by it
            continue;
        }
        LIST_SEP.lastIndex = at;
        LINE_SEP.lastIndex = at;
        const sep = LIST_SEP.exec(text) ?? (kind === 'dated' ? LINE_SEP.exec(text) : null);
        if (!sep || kind === 'day') break;
        const from = at + sep[0].length;
        DATE.lastIndex = from;
        const next = DATE.exec(text);
        // "tomorrow and Wednesday": a weekday may follow a word like "tomorrow".
        const fits = next?.index === from && (dateKind(/** @type {DateGroups} */ (next.groups)) === kind || (kind === 'relative' && dateKind(/** @type {DateGroups} */ (next.groups)) === 'weekday'));
        // Past fits, so next is a match.
        if (!fits || isDoubtfulWeekday(/** @type {DateGroups} */ (/** @type {RegExpExecArray} */ (next).groups), text, from, original, false)) break;
        // A weekday alone is the next one after the day before it; "tomorrow" and "next Tuesday" count from the day it was sent.
        const date = resolve(partsOf(/** @type {DateGroups} */ (next.groups), plainWeekday(/** @type {DateGroups} */ (next.groups)) ? addDays(previous, 1) : base), first);
        listed.push(date);
        previous = date ?? previous;
        at = from + /** @type {RegExpExecArray} */ (next)[0].length;
    }
    return { listed, at };
}

/**
 * Every date mentioned, in order, each with the end of its range if it has one; `scattered` when
 * days that aren't in a row are listed after it ("Dec 9 and 11").
 * @param {string} text
 * @param {DateText} base
 * @param {string} original
 * @param {readonly number[]} open
 * @returns {Found[]}
 */
function findDates(text, base, original, open) {
    /** @type {Found[]} */
    const found = [];
    // "Tuesday next week", "next week I'm out Monday and Tuesday": a weekday alone in a sentence
    // that says "next week" (not "back next week" or "see you next week") is in next week.
    const nextWeek = [...text.matchAll(NEXT_WEEK)]
        .filter((m) => {
            const before = text.slice(Math.max(0, m.index - 30), m.index);
            return !RETURN.test(before) && !SEE_YOU.test(before);
        })
        .map((m) => sentenceAround(text, m.index));
    /** @type {(i: number) => boolean} */
    const inNextWeek = (i) => nextWeek.some(([from, to]) => i >= from && i < to);
    DATE.lastIndex = 0;
    let match;
    while ((match = DATE.exec(text))) {
        const g = /** @type {DateGroups} */ (match.groups);
        let index = match.index;
        let end = index + match[0].length;
        if (g.span) {
            DATE.lastIndex = end;
            const [from, to] = sentenceAround(text, index);
            const span = weekSpan(g, base, open);
            // "next week I'm out Tuesday": the weekday says which day; "all next week" is the whole week.
            // Inside if (g.span), so it is there (the cast).
            const narrowed = !g.spanAll && /** @type {string} */ (g.span).includes('next') && weekdayBetween(text, from, to, original);
            if (span && !narrowed && AWAY.test(text.slice(from, to))) {
                found.push({ index, end, ...around(text, index, false), scattered: false, kind: 'span', startDate: span[0], endDate: span[1] > span[0] ? span[1] : null });
            }
            continue;
        }
        let start = partsOf(g, plainWeekday(g) && inNextWeek(index) ? mondayAfter(base) : base);
        /** @type {Parts | null} */
        let last = null;
        /** @type {DateGroups | null} */
        let lastWeekday = null;
        let scattered = false;
        // "9-11 Dec": the day number before it starts the range, in its month.
        const lead = g.dm ? BARE_BEFORE.exec(text.slice(Math.max(0, index - 16), index)) : null;
        if (lead) {
            last = start;
            start = { day: Number(lead[1]), month: /** @type {Parts} */ (last).month, year: /** @type {Parts} */ (last).year }; // just set
            index -= lead[0].length;
        }
        JOIN.lastIndex = end;
        AND_JOIN.lastIndex = end;
        const between = BETWEEN.test(text.slice(Math.max(0, index - 10), index));
        const join = last ? null : (JOIN.exec(text) ?? (between ? AND_JOIN.exec(text) : null));
        let next = null;
        if (join) {
            DATE.lastIndex = end + join[0].length;
            next = DATE.exec(text);
            // "from Monday to next week" is not a range read.
            if (next?.index !== end + join[0].length || /** @type {DateGroups} */ (next.groups).span) next = null;
        }
        // "Sat-Sun" starts a range to another day; "sat through today" is not a sign of one.
        if (isDoubtfulWeekday(g, text, index, original, Boolean(next && !/** @type {DateGroups} */ (next.groups).rel))) {
            DATE.lastIndex = end;
            continue;
        }
        if (join) {
            const after = end + join[0].length;
            if (next) {
                last = partsOf(/** @type {DateGroups} */ (next.groups), base);
                // "Friday to Monday" counts on from the Friday; "next Monday to next Wednesday" from today.
                if (plainWeekday(/** @type {DateGroups} */ (next.groups))) lastWeekday = /** @type {DateGroups} */ (next.groups);
                end = after + next[0].length;
            } else {
                BARE_DAY.lastIndex = after;
                const bare = BARE_DAY.exec(text);
                if (bare && start.month) {
                    const day = Number(bare[1]);
                    // "Dec 30-2": a smaller day number is in the next month. A date with its month has its day (the cast).
                    last = day < /** @type {number} */ (start.day) ? { day } : { day, month: start.month, year: start.year };
                    end = after + bare[0].length;
                }
            }
        } else if (!last) {
            // Consecutive days listed after the first ("Dec 9, 10 and 11", "Thursday and Friday")
            // are a range; any other list keeps its first day and says the days are scattered, for
            // the admin to check.
            const first = resolve(start, base);
            const { listed, at } = first ? listedAfter(text, end, g, start, first, base, original) : { listed: [] };
            // Listed only when listedAfter ran, from a first date (the casts).
            if (listed.length && listed.every((date, i) => date === addDays(/** @type {DateText} */ (first), i + 1))) {
                last = { date: listed.at(-1) };
                end = /** @type {number} */ (at);
            } else if (listed.length) {
                scattered = true;
            }
        }
        // "the 21st to 23rd of December": the first day takes the month the last one names.
        if (last && !start.month && !start.date && last.month) Object.assign(start, { month: last.month, year: last.year });
        DATE.lastIndex = end;
        const first = resolve(start, base);
        if (!first) continue;
        // "Friday to Monday": the Monday after that Friday.
        const through = last ? resolve(lastWeekday ? partsOf(lastWeekday, first) : last, first) : null;
        found.push({ index, end, ...around(text, index, Boolean(last)), scattered, kind: dateKind(g), startDate: first, endDate: through && through > first ? through : null });
    }
    return found;
}

/**
 * What the words just before a date say: a return ("back on"), or a last day ("until") unless it starts a range.
 * @param {string} text
 * @param {number} index
 * @param {boolean} ranged
 * @returns {{ returning: boolean, until: boolean, backUntil: boolean }}
 */
function around(text, index, ranged) {
    const before = text.slice(Math.max(0, index - 30), index);
    const until = !ranged && UNTIL.test(before);
    return { returning: RETURN.test(before), until, backUntil: until && BACK_UNTIL.test(before) };
}

/**
 * An hour as written (0 to 23), on the 24-hour clock: with am or pm (its own, or borrowed from the
 * range's other end, so "13:00-5pm" keeps 13), or alone as Kvell reads any time (SETUP-77: 6 to 11
 * the morning, 1 to 5 the afternoon). Never throws.
 * @param {number} h
 * @param {string | undefined} meridiem
 * @returns {number}
 */
function hour24(h, meridiem) {
    if (meridiem) return (h % 12) + (meridiem === 'p' ? 12 : 0);
    return Number(/** @type {TimeText} */ (readTime(String(h))).slice(0, 2)); // every hour 0 to 23 reads as a time
}

/**
 * The first range of times, "1-5pm", "from 9 to 11:30", "9am to 12:15pm"; null when there isn't one.
 * @param {string} text
 * @returns {{ start: TimeText, end: TimeText } | null}
 */
function findTimes(text) {
    TIME.lastIndex = 0;
    let m;
    while ((m = TIME.exec(text))) {
        const [, lead, sh, smin, smer, joint, eh, emin, emer] = m;
        if (joint === 'and' && lead !== 'between') continue;
        // Two numbers alone could be anything ("ages 2-5"); a time says so.
        if (!lead && !smer && !emer && smin === undefined && emin === undefined) continue;
        const sm = smer?.[0];
        const em = emer?.[0];
        const [h1, h2] = [Number(sh), Number(eh)];
        if ((sm && (h1 < 1 || h1 > 12)) || (em && (h2 < 1 || h2 > 12)) || h1 > 23 || h2 > 23) continue;
        const m1 = Number(smin ?? 0);
        const m2 = Number(emin ?? 0);
        let start = hour24(h1, sm ?? em) * 60 + m1;
        let end = hour24(h2, em ?? sm) * 60 + m2;
        // "11-2pm" is 11 AM to 2 PM; "9-1pm" is 9 AM to 1 PM.
        if (!sm && em && start >= end) start = hour24(h1, em === 'p' ? 'a' : 'p') * 60 + m1;
        if (sm && !em && end <= start && sm === 'a') end = hour24(h2, 'p') * 60 + m2;
        // "from 12 to 6", "from 10 to 6": with no am or pm at either end, an end of 1 to 6 at or before the start is the afternoon's.
        if (!sm && !em && end <= start && h2 >= 1 && h2 <= 6) end = (h2 + 12) * 60 + m2;
        if (end <= start) continue;
        return { start: `${pad(Math.floor(start / 60))}:${pad(start % 60)}`, end: `${pad(Math.floor(end / 60))}:${pad(end % 60)}` };
    }
    return null;
}

/**
 * The date an email header gives ("Mon, 7 Dec 2026 08:14 -0500", "Dec 7, 2026 at 8:14 AM").
 * @param {string} value
 * @returns {DateText | null}
 */
function headerDate(value) {
    const text = value.toLowerCase();
    DATE.lastIndex = 0;
    let m;
    while ((m = DATE.exec(text))) {
        const g = /** @type {DateGroups} */ (m.groups); // DATE names its groups
        const year = g.mdY ?? g.dmY ?? g.numY ?? g.wdY ?? g.wdNY;
        if (year) return resolve(partsOf(g, '2000-01-01'), '2000-01-01');
    }
    return null;
}

/**
 * LEAVE-70 (D99): the one of the center's own absence reasons closest to some words, or null.
 * A reason named exactly by the words (without regard to case) is it; otherwise the topics the
 * words mention, the first mentioned first (sick, ill, doctor -> a reason naming "sick" or
 * "medical"; vacation, trip, holiday, leave -> "planned", "vacation", "leave" or "holiday";
 * appointment, dentist -> "appointment"; family, child, funeral -> "family"; training,
 * conference -> "training"), each taking the first reason in the center's list that answers it.
 * Nothing close is null, left for the admin to choose. The same words and list always give the
 * same answer. Used for a message's words and for a request saved before the center's reasons
 * were used ("Sick", "Vacation", "Other") or with a reason since taken out of the list.
 * @param {unknown} text
 * @param {unknown} reasons
 * @returns {string | null}
 */
export function closestReason(text, reasons) {
    const list = [...new Set((Array.isArray(reasons) ? reasons : []).filter((r) => typeof r === 'string' && r.trim()).map((r) => r.trim()))];
    if (typeof text !== 'string' || !text.trim() || !list.length) return null;
    const words = text.toLowerCase();
    const named = list.find((r) => r.toLowerCase() === words.trim());
    if (named) return named;
    const mentioned = REASON_TOPICS.map((topic) => ({ topic, at: words.search(topic.says) }))
        .filter((m) => m.at >= 0)
        .sort((a, b) => a.at - b.at);
    for (const { topic } of mentioned) {
        const answer = list.find((r) => topic.names.some((n) => r.toLowerCase().includes(n)));
        if (answer) return answer;
    }
    return null;
}

/**
 * R47 (D197): whether a reason is sick time, as the teacher form's Sick is: it says so ("Sick", "Illness",
 * "Unwell", "Sick leave") or names medical leave. A doctor's appointment is planned, so it isn't. The notice
 * rule never applies to sick time, nor a no-new-time-off day (D204).
 * @param {unknown} text
 * @returns {boolean}
 */
export function isSickReason(text) {
    if (typeof text !== 'string') return false;
    return /\b(?:sick|ill|illness|unwell|medical)\b/i.test(text);
}

// A request's old kinds (before D99), as a request saved then, or the teacher form (FORM-21), still names them.
/** @type {Record<string, string>} */
const OLD_KINDS = { sick: 'Sick', vacation: 'Vacation', other: 'Other' };

/**
 * LEAVE-71: a request's reason as Kvell shows and accepts it: { reason, was }. One of the center's
 * reasons (named without regard to case) is it. Anything else saved on it (an old Sick, Vacation or
 * Other, the teacher form's kind, a reason since taken out of the list) is the closest of the
 * center's reasons by its words, or '' when none is close, with `was` saying what it came as.
 * Reads `reason` (DATA-28), or the old `kind` when a request has only that.
 * @param {{ reason?: unknown, kind?: unknown } | null | undefined} request
 * @param {unknown} reasons
 * @returns {{ reason: string, was: string }}
 */
export function requestReason(request, reasons) {
    const list = [...new Set((Array.isArray(reasons) ? reasons : []).filter((r) => typeof r === 'string' && r.trim()).map((r) => r.trim()))];
    // Only the three old kinds; any other kind (Jury duty, constructor) is its own text, and none is ''.
    const kind = typeof request?.kind === 'string' ? request.kind : '';
    const saved = typeof request?.reason === 'string' ? request.reason : Object.hasOwn(OLD_KINDS, kind) ? OLD_KINDS[kind] : kind;
    const raw = saved.trim();
    if (!raw) return { reason: '', was: '' };
    const named = list.find((r) => r.toLowerCase() === raw.toLowerCase());
    if (named) return { reason: named, was: '' };
    return { reason: closestReason(raw, list) ?? '', was: raw };
}

/**
 * Guess a request from its text: { from, teacherId, startDate, endDate, start, end, reason }.
 * - from: the address on a "From:" line (the first one that is a teacher's, for a forwarded
 *   email), or that line as written when it has no address; teacherId: the one teacher with that
 *   address, compared without case. Two teachers with one address is no match.
 *   A "From:", "To:" or "Date:" line holding a date and no address ("From: Dec 21") is part of
 *   the request, as is any "To:" or "Date:" line outside an email's header lines.
 * - startDate, endDate: the first date mentioned that isn't a return ("back on the 28th", "back to
 *   work Thursday"), and the end of its range ("Dec 21-23", "21st to 23rd", "between Dec 21 and
 *   Dec 23", "Dec 9, 10 and 11", "Thursday and Friday"); endDate is null for one day. A first date
 *   written after "until" ("out until Dec 10") is the last day, with startDate null. A weekday with
 *   a date after it ("Monday the 14th", "Mon 12/14") is that date. A reply's "On ... wrote:" line
 *   is skipped. Words like "tomorrow" and "Monday" (the next one on or after the day) count from
 *   the date the email was sent when a "Date:" or "Sent:" line gives one on or before today (the
 *   one with the From line chosen, for a forwarded email), otherwise from today.
 * - start, end: the first range of times ("1-5pm", "from 9 to 11:30"), else "from 1 to close" up
 *   to `closes` (the center's closing time, "HH:MM") when it is given, else null (a whole day).
 * - reason: the closest of `reasons` (the center's own absence reasons) by the message's words
 *   (closestReason), or null when none is close or the center has none (D99).
 * - scattered: true when days that aren't in a row are listed ("Dec 9 and 11", "Dec 9 and Dec 11",
 *   "Monday and Wednesday"): only the first is read, for the admin to check. "sat" and "sun" are
 *   read as days only with a sign they are one ("on sat", "Sat-Sun", "next sun", "Sat the 12th", or capitalised mid-sentence).
 * - "next Tuesday" is the Tuesday of next week (weeks run Monday to Sunday); "next week" and "all
 *   next week" are the first to last of `openDays` next week (the center's open weekdays, Monday
 *   (1) to Sunday (7); Monday to Friday when not given), and "the rest of the week" from the day to
 *   the last of them this week, read only in a sentence that says someone is away.
 * Anything it can't read is null. `today` is "YYYY-MM-DD"; teachers have { id, email }.
 * @param {unknown} text
 * @param {unknown} today
 * @param {readonly ({ id: Id, email?: unknown } | null | undefined)[] | null | undefined} teachers
 * @param {unknown} [closes]
 * @param {unknown} [openDays]
 * @param {unknown} [reasons]
 * @returns {Guess}
 */
export function readRequest(text, today, teachers, closes, openDays, reasons) {
    /** @type {Guess} */
    const guess = { from: null, teacherId: null, startDate: null, endDate: null, start: null, end: null, reason: null, scattered: false };
    if (typeof text !== 'string' || !text.trim()) return guess;
    const lines = text.replace(/\r\n?/g, '\n').split('\n');
    /** @type {(address: string) => Id | null} */
    const byEmail = (address) => {
        const matches = (teachers ?? []).filter((t) => typeof t?.email === 'string' && t.email.trim().toLowerCase() === address.toLowerCase());
        return matches.length === 1 ? /** @type {{ id: Id }} */ (matches[0]).id : null; // kept only with an email, so there
    };

    // Who: the From lines, and the body without header lines that would read as dates. Header lines
    // count only in an email's opening lines, or a forwarded or replied-to email's (after its
    // marker, or from a From line that is not a date); "From: Dec 21" is the request itself.
    const { froms, body, sent, subjects } = splitHeaders(lines);
    const addresses = froms.map((f) => ({ ...f, address: EMAIL.exec(f.line)?.[0] ?? null }));
    const chosen = addresses.find((a) => a.address && byEmail(a.address)) ?? addresses.find((a) => a.address) ?? addresses.find((a) => a.line);
    if (chosen) {
        guess.from = clip(chosen.address ?? chosen.line, 255);
        guess.teacherId = chosen.address ? byEmail(chosen.address) : null;
    }

    const original = body.join('\n');
    const words = original.toLowerCase();
    guess.reason = closestReason(words, reasons);
    if (!isDate(today)) return guess;
    // The date sent with the From line chosen (the teacher's own email), else the first one given.
    /** @type {(list: string[]) => DateText | null | undefined} */
    // Past isDate(today), above (the casts here and below).
    const sentOn = (list) => list.map(headerDate).find((d) => d && d <= /** @type {DateText} */ (today));
    const base = (chosen && sentOn(chosen.sent)) ?? sentOn(sent) ?? /** @type {DateText} */ (today);
    const open = Array.isArray(openDays) ? [...new Set(openDays)].filter((d) => Number.isInteger(d) && d >= 1 && d <= 7).sort((a, b) => a - b) : [];
    const all = findDates(words, base, original, open.length ? open : MONDAY_TO_FRIDAY);
    const dates = all.filter((d) => !d.returning);
    // A date written out in the message ("Tuesday Dec 8") beats a word like "tomorrow" or "Monday"
    // in a subject line, which is often written in a hurry (S3).
    /** @type {(d: Found) => boolean} */
    const inSubject = (d) => subjects.some((i) => {
        const start = body.slice(0, i).join('\n').length + (i > 0 ? 1 : 0);
        return d.index >= start && d.index < start + body[i].length;
    });
    const hurried = dates[0] && dates[0].kind !== 'dated' && inSubject(dates[0]);
    const chosenDate = (hurried && dates.find((d) => d.kind === 'dated' && !inSubject(d))) || dates[0];
    if (chosenDate?.until) guess.endDate = chosenDate.backUntil ? addDays(chosenDate.startDate, -1) : chosenDate.startDate;
    else if (chosenDate) Object.assign(guess, { startDate: chosenDate.startDate, endDate: chosenDate.endDate, scattered: chosenDate.scattered });
    // Times are read with the dates taken out, so "Dec 21-23" is never 9 PM to 11 PM.
    let rest = words;
    for (const d of [...all].reverse()) rest = `${rest.slice(0, d.index)} | ${rest.slice(d.end)}`;
    Object.assign(guess, findTimes(rest) ?? toClose(rest, closes) ?? {});
    return guess;
}

/**
 * A line read as a date ("Dec 21", "12/21", "Fri Dec 11"), not a name.
 * @param {string} value
 * @returns {boolean}
 */
function holdsDate(value) {
    DATE.lastIndex = 0;
    const m = DATE.exec(value.toLowerCase());
    return Boolean(m && dateKind(/** @type {DateGroups} */ (m.groups)) === 'dated'); // DATE names its groups
}

/**
 * An email's lines split into its From lines ({ line, sent }: `sent` the Date and Sent lines of
 * the same email) and the body to read, without header lines or a reply's "On ... wrote:" line.
 * `sent` holds every Date and Sent line, in order; `subjects` the body's lines that were subjects.
 * @param {string[]} lines
 * @returns {{ froms: FromLine[], body: string[], sent: string[], subjects: number[] }}
 */
function splitHeaders(lines) {
    /** @type {FromLine[]} */
    const froms = [];
    /** @type {string[]} */
    const body = [];
    /** @type {string[]} */
    const allSent = [];
    /** @type {number[]} */
    const subjects = []; // which lines of the body are subject lines
    /** @type {{ sent: string[] }} */
    let block = { sent: [] };
    let headers = true; // in an email's header lines
    let skipping = false;
    const newBlock = () => {
        block = { sent: [] };
        headers = true;
    };
    for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        if (skipping && /^[ \t]+\S/.test(line)) continue; // a header folded onto the next line
        skipping = false;
        const bare = line.replace(/^\s*(?:>\s*)*/, '');
        if (FORWARD.test(bare.trim())) {
            newBlock();
            continue;
        }
        if (REPLY_START.test(bare) && (WROTE.test(bare) || WROTE.test(lines[i + 1] ?? ''))) {
            if (!WROTE.test(bare)) i++;
            headers = false;
            continue;
        }
        const from = /^from:\s*(.*)$/i.exec(bare);
        if (from) {
            const value = from[1].trim();
            if (EMAIL.test(value) || !holdsDate(value)) {
                if (!headers) newBlock();
                froms.push({ line: value, sent: block.sent });
                continue;
            }
        }
        const header = /^([a-z][\w-]*):\s*(.*)$/i.exec(bare);
        if (headers && header && SKIP_HEADER.test(bare)) {
            if (/^(?:date|sent)$/i.test(header[1])) {
                block.sent.push(header[2]);
                allSent.push(header[2]);
            }
            skipping = true;
            continue;
        }
        const subject = /^subject:\s*(.*)$/i.exec(bare);
        if (subject) {
            subjects.push(body.length);
            body.push(subject[1]);
            continue;
        }
        headers = false;
        // "From: Dec 21", "To: Dec 23", "Date: Friday Dec 11" in the message: its words, without the colon.
        body.push(header && (from || SKIP_HEADER.test(bare)) ? `${header[1]} ${header[2]}` : line);
    }
    return { froms, body, sent: allSent, subjects };
}

/**
 * "from 1 to close": that time to the center's closing time ("HH:MM"), when it is known and later.
 * @param {string} text
 * @param {unknown} closes
 * @returns {{ start: TimeText, end: TimeText } | null}
 */
function toClose(text, closes) {
    const m = TO_CLOSE.exec(text);
    if (!m || typeof closes !== 'string' || !/^\d{2}:\d{2}$/.test(closes)) return null;
    const [, h, min, meridiem] = m;
    if (meridiem ? Number(h) < 1 || Number(h) > 12 : Number(h) > 23) return null;
    const start = hour24(Number(h), meridiem?.[0]) * 60 + Number(min ?? 0);
    const end = Number(closes.slice(0, 2)) * 60 + Number(closes.slice(3));
    return end > start ? { start: `${pad(Math.floor(start / 60))}:${pad(start % 60)}`, end: closes } : null;
}

// ---------- the readable part of an uploaded email ----------

/**
 * Bytes held one per character, as UTF-8 text; left as they are when they aren't UTF-8.
 * @param {string} bytes
 * @returns {string}
 */
function utf8(bytes) {
    try {
        return decodeURIComponent(
            Array.from(bytes, (c) => `%${c.charCodeAt(0).toString(16).padStart(2, '0')}`).join('')
        );
    } catch {
        return bytes;
    }
}

/**
 * Text as UTF-8 bytes, one per character: characters written as they are, in a quoted-printable body.
 * @param {string} text
 * @returns {string}
 */
function bytesOf(text) {
    return text.replace(/[\u0080-\u{10FFFF}]/gu, (c) => {
        try {
            return encodeURIComponent(c).replace(/%([0-9A-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
        } catch {
            return '\xEF\xBF\xBD'; // half of a character pair: the sign for a character that can't be read
        }
    });
}

/** @type {(text: string) => string} */
const fromQuotedPrintable = (text) => bytesOf(text).replace(/=([0-9a-f]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16)));

/**
 * A header's encoded words ("=?UTF-8?B?T3V0?=", "=?utf-8?q?Out_Dec?="), decoded.
 * @param {string} value
 * @returns {string}
 */
function decodeWords(value) {
    const WORD = /=\?([^?\s]+)\?([bq])\?([^?\s]*)\?=/gi;
    return value.replace(/(\?=)\s+(?==\?)/g, '$1').replace(WORD, (word, charset, how, text) => {
        let bytes;
        try {
            bytes = how.toLowerCase() === 'b' ? atob(text) : fromQuotedPrintable(text.replace(/_/g, ' '));
        } catch {
            return word;
        }
        return /^utf-?8$/i.test(charset) ? utf8(bytes) : bytes;
    });
}

/**
 * @param {string} body
 * @param {string | undefined} encoding
 * @returns {string}
 */
function decodePart(body, encoding) {
    const how = (encoding ?? '').toLowerCase();
    if (how === 'quoted-printable') return utf8(fromQuotedPrintable(body.replace(/=\n/g, '')));
    if (how === 'base64') {
        try {
            return utf8(atob(body.replace(/\s+/g, '')));
        } catch {
            return body;
        }
    }
    return body;
}

/**
 * Headers ("Name: value", folded lines joined) and the body after the first blank line.
 * @param {string} text
 * @returns {{ headers: Record<string, string>, body: string }}
 */
function splitMessage(text) {
    // A part that starts with a blank line has no headers.
    const at = text.startsWith('\n') ? 0 : text.search(/\n\s*\n/);
    const head = at < 0 ? text : text.slice(0, at);
    const body = at < 0 ? '' : text.slice(at).replace(/^\n\s*\n/, '');
    /** @type {Record<string, string>} */
    const headers = {};
    for (const line of head.replace(/\n[ \t]+/g, ' ').split('\n')) {
        const m = /^([A-Za-z][\w-]*):\s*(.*)$/.exec(line);
        if (m && !(m[1].toLowerCase() in headers)) headers[m[1].toLowerCase()] = m[2].trim();
    }
    return { headers, body };
}

/** @type {Record<string, string>} */
const ENTITIES = { nbsp: ' ', lt: '<', gt: '>', quot: '"', apos: "'", amp: '&', ndash: '–', mdash: '—', hellip: '…', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', bull: '•', middot: '·', eacute: 'é', egrave: 'è', aacute: 'á', agrave: 'à', iacute: 'í', oacute: 'ó', uacute: 'ú', ntilde: 'ñ', ccedil: 'ç', uuml: 'ü', ouml: 'ö', auml: 'ä' };

/**
 * HTML without its style and script blocks, in one pass (an unclosed one ends the text).
 * @param {string} html
 * @returns {string}
 */
function withoutBlocks(html) {
    const lower = html.toLowerCase();
    const open = /<(style|script)\b/g;
    let out = '';
    let at = 0;
    for (let m = open.exec(lower); m; m = open.exec(lower)) {
        out += html.slice(at, m.index);
        const close = lower.indexOf(`</${m[1]}`, open.lastIndex);
        const end = close < 0 ? -1 : lower.indexOf('>', close);
        at = end < 0 ? html.length : end + 1;
        open.lastIndex = at;
    }
    return out + html.slice(at);
}

/**
 * HTML as plain text: tags taken out in one pass (a stray "<" can't stall it), entities decoded.
 * @param {string} html
 * @returns {string}
 */
function plainFromHtml(html) {
    return withoutBlocks(html)
        .replace(/<br\s*\/?>|<\/(?:p|div|li|tr|h[1-6])>/gi, '\n')
        .replace(/<[^<>]*>/g, '')
        .replace(/&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|([a-z]+));/gi, (entity, dec, hex, name) => {
            // Only the characters named here; any other name (&bogus;, &constructor;) stays as written.
            if (name) return Object.hasOwn(ENTITIES, name.toLowerCase()) ? ENTITIES[name.toLowerCase()] : entity;
            try {
                return String.fromCodePoint(dec ? Number(dec) : parseInt(hex, 16));
            } catch {
                return entity;
            }
        });
}

/**
 * The first plain-text and HTML parts of a message, in order, leaving out attached files.
 * @param {Record<string, string>} headers
 * @param {string} body
 * @param {{ plain?: string, html?: string }} found
 * @param {number} [depth]
 * @returns {{ plain?: string, html?: string }}
 */
function textParts(headers, body, found, depth = 0) {
    const type = (headers['content-type'] ?? 'text/plain').toLowerCase();
    const boundary = /boundary="?([^";]+)"?/i.exec(headers['content-type'] ?? '')?.[1];
    if (type.startsWith('multipart/') && boundary && depth < 5) {
        for (const chunk of body.split(`--${boundary}`).slice(1)) {
            if (chunk.startsWith('--')) continue;
            const part = splitMessage(chunk.replace(/^\n/, ''));
            const attached = /^attachment/i.test(part.headers['content-disposition'] ?? '') || /\bname=/i.test(part.headers['content-type'] ?? '');
            if (!attached) textParts(part.headers, part.body, found, depth + 1);
        }
        return found;
    }
    const decoded = decodePart(body, headers['content-transfer-encoding']);
    if (type.startsWith('text/html')) found.html ??= plainFromHtml(decoded);
    else found.plain ??= decoded;
    return found;
}

/**
 * The body of a message as plain text: its first plain-text part, else its first HTML part.
 * @param {Record<string, string>} headers
 * @param {string} body
 * @returns {string}
 */
function bodyText(headers, body) {
    const found = textParts(headers, body, {});
    return found.plain ?? found.html ?? '';
}

/** @type {(text: string) => boolean} */
const isEmail = (text) => {
    const firstLine = text.split('\n').find((l) => l.trim()) ?? '';
    return /^[A-Za-z][\w-]*:\s/.test(firstLine) && /^(?:from|subject|received|return-path|mime-version|date|to|delivered-to|message-id):/im.test(text);
};

/**
 * What an admin needs to read from an uploaded file: for an email file (.eml), its From, Date and
 * Subject lines (decoded) and its plain-text body, decoded, never an attached file; any other text
 * as it is. Trimmed. A mailbox's "From " line before the headers (Thunderbird) is left out.
 * @param {unknown} raw
 * @returns {string}
 */
export function readableText(raw) {
    if (typeof raw !== 'string') return '';
    let text = raw.replace(/\r\n?/g, '\n');
    const mailbox = /^From [^\n]*\n/.exec(text);
    if (mailbox && isEmail(text.slice(mailbox[0].length))) text = text.slice(mailbox[0].length);
    if (!isEmail(text)) return text.trim();
    const { headers, body } = splitMessage(text);
    const top = ['from', 'date', 'subject']
        .filter((h) => headers[h])
        .map((h) => `${h.charAt(0).toUpperCase()}${h.slice(1)}: ${decodeWords(headers[h])}`);
    return [...top, '', bodyText(headers, body).trim()].join('\n').trim();
}
