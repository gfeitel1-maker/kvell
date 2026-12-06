import { addDays, weekdayOf } from 'c/coverageRules';

/**
 * Reading a time-off request (D65): who sent it, which days and times it is about, and what kind
 * of leave, guessed from a pasted or uploaded email. Everything here is a guess for the admin to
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
        // "Monday the 14th", "Mon, Dec 14": a day number written after the weekday decides the date.
        `(?<wd>(?:(?<wdNext>next|this)\\s+)?(?<wdN>${WEEKDAY})s?(?![a-z])\\.?(?:,?\\s+(?:(?<wdM>${MONTH})\\s+(?<wdMD>\\d{1,2})${ORD}|the\\s+(?<wdTD>\\d{1,2})${ORD}|(?<wdOD>\\d{1,2})(?:st|nd|rd|th))(?![\\d:/a-z]))?)`,
        '(?<rel>the day after tomorrow|day after tomorrow|tomorrow|today)(?![a-z])',
        '(?<ord>(?:the\\s+)?(?<ordD>\\d{1,2})(?:st|nd|rd|th)(?![a-z]))'
    ].join('|')})`,
    'g'
);
// Between two dates of one range: "Dec 21-23", "21st to 23rd", "Monday through Wednesday".
const JOIN = /\s*(?:-|–|—|to|through|thru|until|till)\s*(?:the\s+)?/y;
// A day number alone ends a range that began with a month ("Dec 21-23"); "23 Dec" is a date of its own.
const BARE_DAY = new RegExp(`(\\d{1,2})${ORD}(?![\\d:/a-z])(?!\\s*(?:a\\.?m|p\\.?m))`, 'y');
// "back on the 28th", "returning Monday": the day they return, not a day off.
const RETURN = /\b(?:back|return|returns|returning)(?:\s+(?:on|by))?\s*$/;
// "out until Dec 10" with no day before it: the last day off, the first one not said.
const UNTIL = /\b(?:until|till|til|through|thru)\s*(?:the\s+)?$/;
// "Dec 9, 10 and 11": more days of the same month listed after the first.
// "9-11 Dec": a day number before a joint, ending where a date with its month begins.
const BARE_BEFORE = /(?<![\d/:.,])(\d{1,2})\s*(?:-|–|—|to|through|thru|until|till)\s*$/;
// Short weekday names that are also everyday words ("I sat up all night", "too much sun"): read
// as a day only with a sign that they are one (see isDoubtfulWeekday).
const WORD_WEEKDAYS = ['sat', 'sun'];
const WEEKDAY_CUE = /(?:\b(?:on|this|next|until|till|til|thru|through|from|by|to)\s+|[-–—]\s*)$/;
const SENTENCE_START = /(?:^|[.!?]\s+|\n\s*)$/;
// Not the start of a range of times ("Dec 9, 1-5pm").
const LISTED_DAY = new RegExp(`(?:\\s*,\\s*(?:and\\s+)?|\\s+and\\s+)(\\d{1,2})${ORD}(?![\\d:/a-z])(?!\\s*(?:a\\.?m|p\\.?m))(?!\\s*(?:-|–|—|to)\\s*\\d)`, 'y');
const MERIDIEM = '(a\\.?m\\.?|p\\.?m\\.?)?';
const TIME = new RegExp(
    `(?<![\\d:/.])(?:(from|between)\\s+)?(\\d{1,2})(?::([0-5]\\d))?\\s*${MERIDIEM}\\s*(-|–|—|to|until|till|and)\\s*(\\d{1,2})(?::([0-5]\\d))?\\s*${MERIDIEM}(?![\\d:a-z])`,
    'g'
);
const SICK = /\b(?:sick|ill|illness|unwell|fever|flu|doctor|dentist|not feeling well)\b/;
const VACATION = /\b(?:vacation|trip|holiday|holidays)\b/;
const EMAIL = /[^\s<>"'(),;:[\]]+@[^\s<>"'(),;:[\]]+\.[a-z]{2,}/i;
// Header lines that are not the request itself: the date it was sent would read as a day off.
const SKIP_HEADER = /^(?:date|sent|to|cc|bcc|received|message-id|mime-version|content-[a-z-]+|reply-to|return-path|x-[a-z0-9-]+|in-reply-to|references|delivered-to|dkim-signature|arc-[a-z-]+|authentication-results|thread-[a-z-]+|importance):/i;

const pad = (n) => String(n).padStart(2, '0');

/** A real calendar date as "YYYY-MM-DD", or null ("2026-02-30" is not one). */
function realDate(year, month, day) {
    const text = `${year}-${pad(month)}-${pad(day)}`;
    try {
        weekdayOf(text);
        return text;
    } catch {
        return null;
    }
}

/** The first date with this month and day on or after `from` (the same year, or the next). */
function nextMonthDay(month, day, from) {
    const year = Number(from.slice(0, 4));
    for (const y of [year, year + 1, year + 2, year + 3, year + 4]) {
        const date = realDate(y, month, day);
        if (date && date >= from) return date;
    }
    return null; // a day no month has, or 29 February more than four years out
}

/** The first date with this day of the month on or after `from`. */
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

const monthNumber = (name) => MONTHS.indexOf(name.slice(0, 3)) + 1;
const fullYear = (y) => (y.length === 2 ? 2000 + Number(y) : Number(y));

/** One date as written: { month?, day, year?, date? } where `date` is set when it's already known. */
function partsOf(g, base) {
    if (g.md || g.dm) {
        const [m, d, y] = g.md ? [g.mdM, g.mdD, g.mdY] : [g.dmM, g.dmD, g.dmY];
        return { month: monthNumber(m), day: Number(d), year: y ? Number(y) : null };
    }
    if (g.num) return { month: Number(g.numM), day: Number(g.numD), year: g.numY ? fullYear(g.numY) : null };
    if (g.wd) {
        if (g.wdMD) return { month: monthNumber(g.wdM), day: Number(g.wdMD), year: null };
        if (g.wdTD || g.wdOD) return { day: Number(g.wdTD ?? g.wdOD) };
        const target = WEEKDAYS.indexOf(g.wdN.slice(0, 3)) + 1;
        let ahead = (target - weekdayOf(base) + 7) % 7;
        if (ahead === 0 && g.wdNext === 'next') ahead = 7;
        return { date: addDays(base, ahead) };
    }
    if (g.rel) return { date: addDays(base, g.rel === 'today' ? 0 : g.rel === 'tomorrow' ? 1 : 2) };
    return { day: Number(g.ordD) };
}

/** The date of some parts, the first one on or after `from` unless a year is given. */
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
 */
function isDoubtfulWeekday(g, text, index, original, startsRange) {
    if (!g.wd || !WORD_WEEKDAYS.includes(g.wdN) || g.wdNext || g.wdM || g.wdTD || g.wdOD || startsRange) return false;
    const before = text.slice(Math.max(0, index - 12), index);
    if (WEEKDAY_CUE.test(before)) return false;
    const capital = original.length === text.length && /[A-Z]/.test(original[index]);
    return !capital || SENTENCE_START.test(before);
}

/**
 * Every date mentioned, in order, each with the end of its range if it has one; `scattered` when
 * days that aren't in a row are listed after it ("Dec 9 and 11").
 */
function findDates(text, base, original) {
    const found = [];
    DATE.lastIndex = 0;
    let match;
    while ((match = DATE.exec(text))) {
        const g = match.groups;
        let index = match.index;
        let end = index + match[0].length;
        let start = partsOf(g, base);
        let last = null;
        let lastWeekday = null;
        let scattered = false;
        // "9-11 Dec": the day number before it starts the range, in its month.
        const lead = g.dm ? BARE_BEFORE.exec(text.slice(Math.max(0, index - 16), index)) : null;
        if (lead) {
            last = start;
            start = { day: Number(lead[1]), month: last.month, year: last.year };
            index -= lead[0].length;
        }
        JOIN.lastIndex = end;
        const join = last ? null : JOIN.exec(text);
        let next = null;
        if (join) {
            DATE.lastIndex = end + join[0].length;
            next = DATE.exec(text);
            if (next?.index !== end + join[0].length) next = null;
        }
        // "Sat-Sun" starts a range to another day; "sat through today" is not a sign of one.
        if (isDoubtfulWeekday(g, text, index, original, Boolean(next && !next.groups.rel))) {
            DATE.lastIndex = end;
            continue;
        }
        if (join) {
            const after = end + join[0].length;
            if (next) {
                last = partsOf(next.groups, base);
                if (next.groups.wd && last.date) lastWeekday = next.groups;
                end = after + next[0].length;
            } else {
                BARE_DAY.lastIndex = after;
                const bare = BARE_DAY.exec(text);
                if (bare && start.month) {
                    last = { day: Number(bare[1]), month: start.month, year: start.year };
                    end = after + bare[0].length;
                }
            }
        } else if (start.month && !last) {
            // Consecutive days listed after the first ("Dec 9, 10 and 11") are a range; any other
            // list keeps its first day and says the days are scattered, for the admin to check.
            const listed = [];
            let at = end;
            LISTED_DAY.lastIndex = at;
            for (let more = LISTED_DAY.exec(text); more; more = LISTED_DAY.exec(text)) {
                listed.push(Number(more[1]));
                at = LISTED_DAY.lastIndex;
            }
            if (listed.length && listed.every((day, i) => day === start.day + i + 1)) {
                last = { day: listed.at(-1), month: start.month, year: start.year };
                end = at;
            } else if (listed.length) {
                scattered = true;
            }
        }
        // "the 21st to 23rd of December": the first day takes the month the last one names.
        if (last && !start.month && !start.date && last.month) Object.assign(start, { month: last.month, year: last.year });
        DATE.lastIndex = end;
        const before = text.slice(Math.max(0, index - 20), index);
        const returning = RETURN.test(before);
        const until = !last && UNTIL.test(before);
        const first = resolve(start, base);
        if (!first) continue;
        // "Friday to Monday": the Monday after that Friday.
        const through = last ? resolve(lastWeekday ? partsOf(lastWeekday, first) : last, first) : null;
        found.push({ index, end, returning, until, scattered, startDate: first, endDate: through && through > first ? through : null });
    }
    return found;
}

/** Hours as written to "HH:MM": with am or pm, or alone (9 to 11 is morning, 1 to 6 afternoon). */
function hour24(h, meridiem) {
    if (meridiem) return (h % 12) + (meridiem === 'p' ? 12 : 0);
    return h >= 1 && h <= 6 ? h + 12 : h;
}

/** The first range of times, "1-5pm", "from 9 to 11:30", "9am to 12:15pm"; null when there isn't one. */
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
        if (end <= start) continue;
        return { start: `${pad(Math.floor(start / 60))}:${pad(start % 60)}`, end: `${pad(Math.floor(end / 60))}:${pad(end % 60)}` };
    }
    return null;
}

/** The date an email header gives ("Mon, 7 Dec 2026 08:14 -0500", "Dec 7, 2026 at 8:14 AM"). */
function headerDate(value) {
    const text = value.toLowerCase();
    DATE.lastIndex = 0;
    let m;
    while ((m = DATE.exec(text))) {
        const g = m.groups;
        const year = g.mdY ?? g.dmY ?? g.numY;
        if (year) return resolve(partsOf(g, '2000-01-01'), '2000-01-01');
    }
    return null;
}

function kindOf(text) {
    const sick = text.search(SICK);
    const vacation = text.search(VACATION);
    if (sick < 0 && vacation < 0) return 'other';
    if (vacation < 0) return 'sick';
    if (sick < 0) return 'vacation';
    return sick < vacation ? 'sick' : 'vacation';
}

function isDate(value) {
    try {
        weekdayOf(value);
        return true;
    } catch {
        return false;
    }
}

/**
 * Guess a request from its text: { from, teacherId, startDate, endDate, start, end, kind }.
 * - from: the address on a "From:" line (the first one that is a teacher's, for a forwarded
 *   email), or that line as written when it has no address; teacherId: the one teacher with that
 *   address, compared without case. Two teachers with one address is no match.
 * - startDate, endDate: the first date mentioned that isn't a return ("back on the 28th"), and the
 *   end of its range ("Dec 21-23", "21st to 23rd", "Dec 9, 10 and 11"); endDate is null for one
 *   day. A first date written after "until" ("out until Dec 10") is the last day, with startDate
 *   null. A weekday with a day number after it ("Monday the 14th") is that day of the month. Words like
 *   "tomorrow" and "Monday" (the next one on or after the day) count from the date the email was
 *   sent when a "Date:" or "Sent:" line gives one on or before today, otherwise from today.
 * - start, end: the first range of times ("1-5pm", "from 9 to 11:30"), else null (a whole day).
 * - kind: sick (sick, ill, doctor...), vacation (vacation, trip, holiday), or other.
 * - scattered: true when days that aren't in a row are listed ("Dec 9 and 11"): only the first is
 *   read, for the admin to check. "sat" and "sun" are read as days only with a sign they are
 *   one ("on sat", "Sat-Sun", "next sun", "Sat the 12th", or capitalised mid-sentence).
 * Anything it can't read is null. `today` is "YYYY-MM-DD"; teachers have { id, email }.
 */
export function readRequest(text, today, teachers) {
    const guess = { from: null, teacherId: null, startDate: null, endDate: null, start: null, end: null, kind: 'other', scattered: false };
    if (typeof text !== 'string' || !text.trim()) return guess;
    const lines = text.replace(/\r\n?/g, '\n').split('\n');
    const byEmail = (address) => {
        const matches = (teachers ?? []).filter((t) => typeof t?.email === 'string' && t.email.trim().toLowerCase() === address.toLowerCase());
        return matches.length === 1 ? matches[0].id : null;
    };

    // Who: the From lines, and the body without header lines that would read as dates.
    const froms = [];
    const sent = [];
    const body = [];
    let skipping = false;
    for (const line of lines) {
        if (skipping && /^[ \t]+\S/.test(line)) continue; // a header folded onto the next line
        skipping = false;
        const from = /^\s*(?:>\s*)*from:\s*(.*)$/i.exec(line);
        if (from) {
            froms.push(from[1].trim());
            continue;
        }
        if (SKIP_HEADER.test(line.replace(/^\s*(?:>\s*)*/, ''))) {
            const sentLine = /^\s*(?:>\s*)*(?:date|sent):\s*(.*)$/i.exec(line);
            if (sentLine) sent.push(sentLine[1]);
            skipping = true;
            continue;
        }
        body.push(line.replace(/^\s*(?:>\s*)*subject:\s*/i, ''));
    }
    const addresses = froms.map((f) => ({ line: f, address: EMAIL.exec(f)?.[0] ?? null }));
    const chosen = addresses.find((a) => a.address && byEmail(a.address)) ?? addresses.find((a) => a.address) ?? addresses.find((a) => a.line);
    if (chosen) {
        guess.from = (chosen.address ?? chosen.line).slice(0, 255);
        guess.teacherId = chosen.address ? byEmail(chosen.address) : null;
    }

    const original = body.join('\n');
    const words = original.toLowerCase();
    guess.kind = kindOf(words);
    if (!isDate(today)) return guess;
    const sentOn = sent.map(headerDate).find((d) => d && d <= today);
    const all = findDates(words, sentOn ?? today, original);
    const dates = all.filter((d) => !d.returning);
    if (dates.length && dates[0].until) guess.endDate = dates[0].startDate;
    else if (dates.length) Object.assign(guess, { startDate: dates[0].startDate, endDate: dates[0].endDate, scattered: dates[0].scattered });
    // Times are read with the dates taken out, so "Dec 21-23" is never 9 PM to 11 PM.
    let rest = words;
    for (const d of [...all].reverse()) rest = `${rest.slice(0, d.index)} | ${rest.slice(d.end)}`;
    Object.assign(guess, findTimes(rest) ?? {});
    return guess;
}

// ---------- the readable part of an uploaded email ----------

/** Bytes held one per character, as UTF-8 text; left as they are when they aren't UTF-8. */
function utf8(bytes) {
    try {
        return decodeURIComponent(
            Array.from(bytes, (c) => `%${c.charCodeAt(0).toString(16).padStart(2, '0')}`).join('')
        );
    } catch {
        return bytes;
    }
}

function decodePart(body, encoding) {
    const how = (encoding ?? '').toLowerCase();
    if (how === 'quoted-printable') {
        return utf8(body.replace(/=\n/g, '').replace(/=([0-9a-f]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16))));
    }
    if (how === 'base64') {
        try {
            return utf8(atob(body.replace(/\s+/g, '')));
        } catch {
            return body;
        }
    }
    return body;
}

/** Headers ("Name: value", folded lines joined) and the body after the first blank line. */
function splitMessage(text) {
    // A part that starts with a blank line has no headers.
    const at = text.startsWith('\n') ? 0 : text.search(/\n\s*\n/);
    const head = at < 0 ? text : text.slice(0, at);
    const body = at < 0 ? '' : text.slice(at).replace(/^\n\s*\n/, '');
    const headers = {};
    for (const line of head.replace(/\n[ \t]+/g, ' ').split('\n')) {
        const m = /^([A-Za-z][\w-]*):\s*(.*)$/.exec(line);
        if (m && !(m[1].toLowerCase() in headers)) headers[m[1].toLowerCase()] = m[2].trim();
    }
    return { headers, body };
}

function plainFromHtml(html) {
    return html
        .replace(/<(?:style|script)[\s\S]*?<\/(?:style|script)>/gi, '')
        .replace(/<br\s*\/?>|<\/p>|<\/div>/gi, '\n')
        .replace(/<[^>]+>/g, '')
        .replace(/&nbsp;/g, ' ')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'")
        .replace(/&amp;/g, '&');
}

/** The body of a message (or of one part of it), as plain text. */
function bodyText(headers, body, depth = 0) {
    const type = (headers['content-type'] ?? 'text/plain').toLowerCase();
    const boundary = /boundary="?([^";]+)"?/i.exec(headers['content-type'] ?? '')?.[1];
    if (type.startsWith('multipart/') && boundary && depth < 5) {
        const parts = body
            .split(`--${boundary}`)
            .slice(1)
            .filter((p) => !p.startsWith('--'))
            .map((p) => splitMessage(p.replace(/^\n/, '')));
        const plain = parts.find((p) => (p.headers['content-type'] ?? 'text/plain').toLowerCase().startsWith('text/plain'));
        const nested = parts.find((p) => (p.headers['content-type'] ?? '').toLowerCase().startsWith('multipart/'));
        const html = parts.find((p) => (p.headers['content-type'] ?? '').toLowerCase().startsWith('text/html'));
        const part = plain ?? nested ?? html;
        return part ? bodyText(part.headers, part.body, depth + 1) : '';
    }
    const decoded = decodePart(body, headers['content-transfer-encoding']);
    return type.startsWith('text/html') ? plainFromHtml(decoded) : decoded;
}

/**
 * What an admin needs to read from an uploaded file: for an email file (.eml), its From, Date and
 * Subject lines and its plain-text body, decoded; any other text as it is. Trimmed.
 */
export function readableText(raw) {
    if (typeof raw !== 'string') return '';
    const text = raw.replace(/\r\n?/g, '\n');
    const firstLine = text.split('\n').find((l) => l.trim()) ?? '';
    const looksLikeEmail = /^[A-Za-z][\w-]*:\s/.test(firstLine) && /^(?:from|subject|received|return-path|mime-version|date|to|delivered-to|message-id):/im.test(text);
    if (!looksLikeEmail) return text.trim();
    const { headers, body } = splitMessage(text);
    const top = ['from', 'date', 'subject']
        .filter((h) => headers[h])
        .map((h) => `${h.charAt(0).toUpperCase()}${h.slice(1)}: ${headers[h]}`);
    return [...top, '', bodyText(headers, body).trim()].join('\n').trim();
}

const monthDay = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'long', day: 'numeric' });

/**
 * A week's dates as both week views name them (one room's, one teacher's): "December 7 to 13,
 * 2026"; across months "November 30 to December 6, 2026"; across years both years. Dates are
 * ISO strings (YYYY-MM-DD).
 */
export function weekLabel(first, last) {
    const [y1, m1] = first.split('-');
    const [y2, m2] = last.split('-');
    const said = (date) => monthDay.format(new Date(`${date}T00:00:00Z`));
    if (y1 !== y2) return `${said(first)}, ${y1} to ${said(last)}, ${y2}`;
    if (m1 !== m2) return `${said(first)} to ${said(last)}, ${y2}`;
    return `${said(first)} to ${Number(last.slice(8))}, ${y2}`;
}
