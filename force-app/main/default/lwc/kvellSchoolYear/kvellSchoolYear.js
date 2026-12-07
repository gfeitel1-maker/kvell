import { LightningElement, api } from 'lwc';
import { checkTimes, toMinutes, weekdayOf, specialDaysOn, specialDayDates } from 'c/coverageRules';
import { word, Word } from 'c/kvellWords';
import { NO_NAME, clock } from 'c/kvellGrid';
import { readCalendarFile, eventDates, guessEvent, plusDays, fileKind } from 'c/kvellCalendarFile';

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const LETTERS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
const ALL_WEEKDAYS = [1, 2, 3, 4, 5, 6, 7];
const WEEKDAYS_DEFAULT = [1, 2, 3, 4, 5];
const LABEL_MAX = 80; // a special day's Name holds 80 characters
const FILE_MAX = 2 * 1024 * 1024; // a school's calendar is a few kilobytes; anything this big is something else
const byName = new Intl.Collator('en', { numeric: true }).compare;
let tokens = 0; // each save's own token, so only the answer to it settles it

// ---------- special days: the checks Setup and the Calendar share (SETUP-6, SETUP-13, R11, D51) ----------

/** The center's open weekdays, Monday (1) to Sunday (7); no days set reads as Monday to Friday (R2). */
export function openWeekdaysOf(center) {
    return [...(center?.openWeekdays ?? WEEKDAYS_DEFAULT)].filter((n) => ALL_WEEKDAYS.includes(n));
}

export function isDate(value) {
    try {
        weekdayOf(value);
        return true;
    } catch {
        return false;
    }
}

/** Minutes after midnight, or null for a blank or broken time. */
export function minutesOf(time) {
    try {
        return toMinutes(time);
    } catch {
        return null;
    }
}

/** One time field: blank (a browser blanks a half-typed time) or off the 5-minute marks, in words; null when fine. */
export function timeProblem(time) {
    const refused = checkTimes(time, '24:00');
    if (refused === 'notOnFiveMinutes') return 'Use a time on a 5-minute mark, such as 7:30 or 7:35.';
    return refused ? 'Enter a time.' : null;
}

/**
 * R24, R25: the usual hours a special day narrows, in minutes: for chosen rooms, the widest of their
 * own (a room with none has the center's); for the whole center, the center's widened to every
 * active room's. `roomIds` empty means the whole center.
 */
export function usualHours(data, roomIds = []) {
    const center = data?.center ?? {};
    const centerHours = { open: minutesOf(center.openTime) ?? 0, close: minutesOf(center.closeTime) ?? 24 * 60 };
    const own = (room) => {
        if (!room || (!room.openTime && !room.closeTime)) return centerHours;
        const open = minutesOf(room.openTime || center.openTime) ?? centerHours.open;
        const close = minutesOf(room.closeTime || center.closeTime) ?? centerHours.close;
        return close > open && open % 5 === 0 && close % 5 === 0 ? { open, close } : centerHours;
    };
    const rooms = (data?.rooms ?? []).filter((r) => r.active !== false);
    const chosen = roomIds.length ? rooms.filter((r) => roomIds.includes(r.id)) : rooms;
    const all = roomIds.length && chosen.length ? chosen.map(own) : [centerHours, ...chosen.map(own)];
    return { open: Math.min(...all.map((h) => h.open)), close: Math.max(...all.map((h) => h.close)) };
}

/** "Fri, Dec 11", or with the year when it isn't this one's. */
function longDate(date) {
    return new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }).format(new Date(`${date}T00:00:00Z`));
}

/** The editor's choice to close for the day (D104: never "Closed day: closed all day"). */
export function closedLabel() {
    return 'Closed all day';
}

/** "Pre-K 6", "Pre-K 6 and Pre-K 7", "Infants, Pre-K 6 and Pre-K 7". */
function nameList(names) {
    return names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0];
}

/**
 * What a special day changes, in words (D104): for the whole center the center's word ("Closed day")
 * or the hours ("Closes at 1:00 PM"); for chosen rooms, named once as the subject ("Pre-K 7 closes at
 * 1:00 PM", "Pre-K 6 and Pre-K 7 are closed"). `roomNames` are the chosen rooms' names, when known.
 */
export function specialDayWords(d, words, roomNames = []) {
    const who = roomNames.length ? nameList(roomNames) : '';
    const many = roomNames.length > 1;
    if (d.closed) return who ? `${who} ${many ? 'are' : 'is'} closed` : Word('closedDay', words);
    const parts = [];
    if (minutesOf(d.openTime) !== null) parts.push(`${many ? 'open' : 'opens'} at ${clock(d.openTime)}`);
    if (minutesOf(d.closeTime) !== null) parts.push(`${many ? 'close' : 'closes'} at ${clock(d.closeTime)}`);
    if (!parts.length) return 'Changes nothing';
    const said = parts.join(' and ');
    return who ? `${who} ${said}` : said.charAt(0).toUpperCase() + said.slice(1);
}

/**
 * A special day in one line (D104): "Labor Day · Closed day", "Early release · Closes at 1:00 PM", or,
 * for chosen rooms, "Pre-K 7 field trip: Pre-K 7 closes at 1:00 PM", each room named once.
 */
export function specialDayLine(d, words, roomNames = []) {
    const label = d.label?.trim() || 'Special day';
    return `${label}${roomNames.length ? ':' : ' ·'} ${specialDayWords(d, words, roomNames)}`;
}

/** Whether a special day repeats weekly (R23): a last date after its first. */
export function repeats(d) {
    return isDate(d?.date) && isDate(d?.repeatUntil) && d.repeatUntil > d.date;
}

/**
 * SETUP-70: how a repeat is said: "every Friday until Jun 18, 2027", with how many days were taken
 * off it ("(2 days taken off)"). Empty for a special day that doesn't repeat.
 */
export function repeatWords(d) {
    if (!repeats(d)) return '';
    const off = (d.skippedDates ?? []).filter((x) => specialDayDates({ ...d, skippedDates: [] }, d.date, d.repeatUntil).includes(x)).length;
    return `every ${WEEKDAYS[weekdayOf(d.date) - 1]} until ${longDate(d.repeatUntil)}${off ? ` (${off === 1 ? '1 day' : `${off} days`} taken off)` : ''}`;
}

/**
 * SETUP-70: what a save sends about repeating: the last day when it repeats; when one that repeated
 * (or had days taken off) no longer does, no last day and no days taken off; nothing otherwise.
 */
export function repeatFields(draft, held) {
    if (draft.repeats) return { repeatUntil: draft.repeatUntil };
    if (held && (held.repeatUntil || (held.skippedDates ?? []).length)) return { repeatUntil: null, skippedDates: [] };
    return {};
}

/** "Repeats every Friday", for the repeat choice; "Repeats every week" with no date yet (SETUP-70). */
export function repeatChoice(date) {
    return isDate(date) ? `Repeats every ${WEEKDAYS[weekdayOf(date) - 1]}` : 'Repeats every week';
}

const named = (x) => x.label?.trim() || 'another special day';
const sentence = (text) => `${text.charAt(0).toUpperCase()}${text.slice(1)}: a special day must change something.`;

/** "Snow already closes", or "Snow and Early close already close": the special days named, with the verb to match. */
function already(days, one, many) {
    const names = days.map(named);
    return names.length === 1 ? `${names[0]} already ${one}` : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]} already ${many}`;
}

/** A room's name as screens show it. */
function roomNameIn(data, id) {
    return (data.rooms ?? []).find((r) => r.id === id)?.name?.trim() || NO_NAME;
}

/**
 * SETUP-13: the records hold every special day from the first date held onward, however far ahead,
 * but none before it. One dated earlier couldn't be checked against the others, nor seen once saved.
 */
function beforeHeld(date, data) {
    const from = data.range?.from;
    if (!isDate(from) || date >= from) return null;
    return `Kvell holds special days from ${longDate(from)} on: choose that date or a later one.`;
}

/**
 * D51: a special day must change something, so not one on a day the center is already closed: a
 * weekday it never opens, or a date the other special days, between them, already close for these
 * rooms (for the whole center: one that closes the whole center).
 */
function alreadyClosed(d, data, others, words) {
    const day = weekdayOf(d.date);
    if (!openWeekdaysOf(data.center).includes(day)) {
        return `The center is closed on ${WEEKDAYS[day - 1]}s already: a special day must change something.`;
    }
    const closing = others.filter((x) => x.closed);
    const whole = closing.find((x) => !(x.roomIds ?? []).length);
    if (whole) return sentence(`${named(whole)} already closes the center that day`);
    if (!d.roomIds.length) return null;
    const these = closing.filter((x) => x.roomIds.some((r) => d.roomIds.includes(r)));
    if (!d.roomIds.every((r) => these.some((x) => x.roomIds.includes(r)))) return null;
    return sentence(`${already(these, 'closes', 'close')} those ${word('rooms', words)} that day`);
}

/**
 * D51: a special day that only changes the hours must narrow them further than the other special
 * days on that date already do, for at least one of its rooms (for the whole center: than the
 * whole-center ones do). A room another special day already closes isn't changed either.
 */
function alreadyShortened(d, data, others, words) {
    const applies = (x, room) => !(x.roomIds ?? []).length || (room !== null && x.roomIds.includes(room));
    const used = new Set();
    for (const room of d.roomIds.length ? d.roomIds : [null]) {
        // Each room against its own usual hours (R24); the whole center against every room's.
        const { open: usualOpen, close: usualClose } = usualHours(data, room === null ? [] : [room]);
        const open = d.openTime ? toMinutes(d.openTime) : usualOpen;
        const close = d.closeTime ? toMinutes(d.closeTime) : usualClose;
        const mine = others.filter((x) => applies(x, room));
        const closing = mine.filter((x) => x.closed);
        if (closing.length) {
            closing.forEach((x) => used.add(x));
            continue;
        }
        const opens = mine.filter((x) => minutesOf(x.openTime) !== null);
        const closes = mine.filter((x) => minutesOf(x.closeTime) !== null);
        const latestOpen = Math.max(usualOpen, ...opens.map((x) => minutesOf(x.openTime)));
        const earliestClose = Math.min(usualClose, ...closes.map((x) => minutesOf(x.closeTime)));
        if (open > latestOpen || close < earliestClose) return null;
        [...opens, ...closes].forEach((x) => used.add(x));
    }
    const days = [...used];
    const verb = days.some((x) => x.closed) ? ['closes or shortens', 'close or shorten'] : ['shortens', 'shorten'];
    const what = d.roomIds.length ? `the hours of those ${word('rooms', words)}` : "the center's hours";
    return sentence(`${already(days, ...verb)} ${what} that day at least as much`);
}

/**
 * R11, D51: a special day changes something, on 5-minute marks, close after open, within the usual
 * hours of what it applies to (R25: it narrows a day, never widens it), and leaves some open hours.
 */
function specialTimeProblems(d, data) {
    const errors = {};
    if (!d.openTime && !d.closeTime) {
        errors.change = 'Choose closed all day, or an opening or closing time: a special day must change something.';
        return errors;
    }
    for (const field of ['openTime', 'closeTime']) {
        const problem = d[field] ? timeProblem(d[field]) : null;
        if (problem) errors[field] = problem;
    }
    if (errors.openTime || errors.closeTime) return errors;
    const { open: usualOpen, close: usualClose } = usualHours(data, d.roomIds);
    const open = d.openTime ? toMinutes(d.openTime) : null;
    const close = d.closeTime ? toMinutes(d.closeTime) : null;
    const who = d.roomIds.length === 1 ? 'That room usually' : d.roomIds.length ? 'Those rooms usually' : 'The center usually';
    if (open !== null && open < usualOpen) errors.openTime = `${who} ${d.roomIds.length > 1 ? 'open' : 'opens'} at ${clockOf(usualOpen)}. A special day can open later, not earlier.`;
    if (close !== null && close > usualClose) errors.closeTime = `${who} ${d.roomIds.length > 1 ? 'close' : 'closes'} at ${clockOf(usualClose)}. A special day can close earlier, not later.`;
    if (errors.openTime || errors.closeTime) return errors;
    if ((open ?? usualOpen) === usualOpen && (close ?? usualClose) === usualClose) {
        errors.change = 'Those are the usual hours: a special day must change something.';
        return errors;
    }
    if ((close ?? usualClose) <= (open ?? usualOpen)) {
        errors.closeTime = open !== null && close !== null
            ? 'Closing must be after opening.'
            : `That leaves no open hours. To close for the day, choose "${closedLabel()}".`;
    }
    return errors;
}

/**
 * Everything wrong with a special day before it is saved, in words, by field (date, label, openTime,
 * closeTime, change, rooms); empty when it can be saved (SETUP-6, SETUP-13). `others` are the other
 * special days on its date (with any sent and not yet in the records). Setup and the Calendar both
 * check with it, so a day refused on one is refused on the other.
 */
export function specialDayProblems(d, { data, words, others }) {
    const errors = {};
    const label = (d.label ?? '').trim();
    const dateProblem = isDate(d.date) ? beforeHeld(d.date, data) ?? alreadyClosed(d, data, others, words) : 'Choose a date.';
    if (dateProblem) errors.date = dateProblem;
    if (!label) errors.label = 'Give it a name, such as Staff training.';
    else if (label.length > LABEL_MAX) errors.label = `Use ${LABEL_MAX} characters or fewer.`;
    if (!d.closed) Object.assign(errors, specialTimeProblems(d, data));
    // SETUP-70: a repeat needs its last day, after its first.
    if (d.repeats && !isDate(d.repeatUntil)) errors.repeatUntil = 'Choose the last day it repeats.';
    else if (d.repeats && isDate(d.date) && d.repeatUntil <= d.date) errors.repeatUntil = `Choose a day after ${longDate(d.date)}.`;
    // Times that are fine on their own may still change nothing, given the other special days that date.
    if (!d.closed && !Object.keys(errors).length) {
        const same = alreadyShortened(d, data, others, words);
        if (same) errors.change = same;
    }
    // The rules treat a special day for a room no longer in use as a problem (R12), so it isn't saved.
    const rooms = new Map((data.rooms ?? []).map((r) => [r.id, r]));
    const unusable = d.roomIds.filter((id) => !rooms.has(id) || rooms.get(id).active === false).map((id) => roomNameIn(data, id));
    if (unusable.length === 1) errors.rooms = `${unusable[0]} is no longer in use: untick it to save.`;
    else if (unusable.length) errors.rooms = `${unusable.join(', ')} are no longer in use: untick them to save.`;
    return errors;
}

// ---------- the calendar's own helpers ----------

const fullDate = (date) => new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }).format(new Date(`${date}T00:00:00Z`));
const shortDate = (date) => new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric' }).format(new Date(`${date}T00:00:00Z`));
const dayOfMonth = (date) => new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' }).format(new Date(`${date}T00:00:00Z`));
const monthName =(y, m) => new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'long', year: 'numeric' }).format(new Date(Date.UTC(y, m - 1, 1)));
const pad = (n) => String(n).padStart(2, '0');
const clockOf = (minutes) => clock(`${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`);
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const sameList = (a, b) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());

/** The school year a date falls in: the year its September is in. */
function schoolYearOf(date) {
    const [y, m] = date.split('-').map(Number);
    return m >= 9 ? y : y - 1;
}

/** What a special day does to a day's mark, strongest first: closed, closed for some rooms, closes early, opens late. */
function markOf(days) {
    if (days.some((d) => d.closed && !(d.roomIds ?? []).length)) return 'closed';
    if (days.some((d) => d.closed)) return 'rooms';
    if (days.some((d) => minutesOf(d.closeTime) !== null)) return 'early';
    if (days.length) return 'late';
    return '';
}

const KINDS = [
    { value: 'closed', label: 'Closed' },
    { value: 'early', label: 'Early release' },
    { value: 'late', label: 'Opens late' },
    { value: 'none', label: 'Not a closure' }
];

/**
 * Calendar: where the school year is set up (D91). The year (September to August, with a year
 * switch) as twelve compact months; each day the center opens is a button marked when a special day
 * closes it (for the whole center or chosen rooms), opens it late or ends it early, and each month
 * says its special days in words under it, so no legend is needed (D55). Choosing a day opens its
 * details in the right-hand panel (the side-panel rule), where its special days are added, changed
 * or removed with the same checks as Setup (SETUP-6).
 *
 * The school's own calendar can be dropped in as a file (.ics or .csv): Kvell reads it in the
 * browser, sends it nowhere, and lists each event with its guess, marked as not checked yet (D66).
 * Nothing is saved until the admin presses "Add N days to the calendar" and answers yes.
 *
 * Inputs: `data` (the rules input, with `range` when the records held are limited), `today`,
 * `words` (the center's words; `data.words` when not given), `saved` { token, ok, error }, the answer
 * to a change sent with a token.
 * Events: `save` { change }: { type: 'saveRecord', kind: 'specialDay', record, token },
 * { type: 'removeRecord', kind: 'specialDay', id, token } or { type: 'saveRecords', changes, token }
 * (the days from a file), each answered through `saved`; `navigate` { screen: 'setup' };
 * `needdata` { date, to }: the school year's first and last day, when the records held don't cover it.
 */
export default class KvellSchoolYear extends LightningElement {
    @api today;
    _words;
    source;
    _saved;
    yearStart = null; // the school year shown, by the year its September is in; null for today's
    chosen = null; // the date whose details are in the panel
    editor = null; // the special day being added or changed in the panel
    editorStart = null; // what the editor held when it opened (Escape closes it only unchanged)
    removing = null; // the special day asking "Remove it?"
    errors = {};
    status = '';
    pending = {}; // saves sent and not yet answered, by key: { token, matches(data), done(data), failed(error) }
    file = null; // { name, text } of the file dropped in
    fileProblem = '';
    edits = {}; // the admin's changes to Kvell's guesses, by row key: { kind, time }
    askingAdd = false;
    dragging = false;
    focusDate = null; // the year's one Tab stop, once the admin has moved it
    focusAfter = null;
    asked = '';

    @api
    get data() {
        return this.source;
    }
    set data(value) {
        this.source = value;
    }

    @api
    get words() {
        return this._words ?? this.source?.words;
    }
    set words(value) {
        this._words = value;
    }

    /**
     * The answer to a change sent with a token: saved when the answer is yes and the reloaded records
     * hold it; otherwise not, and what was being saved stays to try again.
     */
    @api
    get saved() {
        return this._saved;
    }
    set saved(value) {
        this._saved = value;
        const key = Object.keys(this.pending).find((k) => this.pending[k].token === value?.token);
        if (!key) return;
        const p = this.pending[key];
        const left = { ...this.pending };
        delete left[key];
        this.pending = left;
        if (value.ok && p.matches(this.source ?? {})) p.done();
        else p.failed((typeof value.error === 'string' && value.error.trim().replace(/[.!]+$/, '')) || 'Salesforce didn\'t confirm it');
    }

    /** An open editor or a file's list not added yet: the frame asks before leaving (SHOW-35). */
    @api
    hasUnsavedChanges() {
        return Boolean(this.editor) || Boolean(this.file && this.importView.events.length);
    }

    get hasData() {
        return Boolean(this.source && this.today);
    }

    get center() {
        return this.source?.center ?? {};
    }

    get specialDays() {
        return this.center.specialDays ?? [];
    }

    get openDays() {
        return openWeekdaysOf(this.center);
    }

    get year() {
        return this.yearStart ?? schoolYearOf(this.today);
    }

    get from() {
        return `${this.year}-09-01`;
    }

    get to() {
        return `${this.year + 1}-08-31`;
    }

    // ---------- the year ----------

    get yearTitle() {
        return `School year ${this.year} to ${this.year + 1}`;
    }

    get thisYearShown() {
        return String(this.year === schoolYearOf(this.today));
    }

    get thisYearClass() {
        return `kv-button kv-button_secondary kv-button_small kv-focus${this.year === schoolYearOf(this.today) ? ' kv-selected' : ''}`;
    }

    previousYear() {
        this.moveYear(this.year - 1);
    }

    nextYear() {
        this.moveYear(this.year + 1);
    }

    thisYear() {
        this.moveYear(schoolYearOf(this.today));
    }

    moveYear(year) {
        this.yearStart = year;
        this.focusDate = null;
        this.askingAdd = false;
    }

    /** Special days by date in the school year shown, each repeat on every day it applies (SETUP-71, R23). */
    get byDate() {
        const map = new Map();
        for (const d of this.specialDays) {
            for (const date of specialDayDates(d, this.from, this.to)) {
                if (!map.has(date)) map.set(date, []);
                map.get(date).push(d);
            }
        }
        return map;
    }

    /** The one day of the year that is a Tab stop: the one moved to, else the chosen day, else today, else the first open day (U18). */
    get tabStop() {
        const open = (d) => d && d >= this.from && d <= this.to && this.openDays.includes(weekdayOf(d));
        if (open(this.focusDate)) return this.focusDate;
        if (open(this.chosen)) return this.chosen;
        if (open(this.today)) return this.today;
        for (let d = this.from; d <= this.to; d = plusDays(d, 1)) if (open(d)) return d;
        return null;
    }

    /** What a day says in words: its special days, each in its one line (D104), or that it opens as usual. */
    dayWords(days) {
        if (!days.length) return 'open as usual';
        return days.map((d) => `${this.line(d)}${repeats(d) ? `, ${repeatWords(d)}` : ''}`).join('; ');
    }

    /** The chosen rooms' names, in the order chosen. */
    roomNames(d) {
        return (d.roomIds ?? []).map((id) => roomNameIn(this.source, id));
    }

    /** A special day in one line (D104), its rooms named once. */
    line(d) {
        return specialDayLine(d, this.words, this.roomNames(d));
    }

    /** Twelve months, September to August: each day a button (or, on a day the center never opens, a quiet number), and its special days in words. */
    get months() {
        const byDate = this.byDate;
        const stop = this.tabStop;
        const out = [];
        for (let i = 0; i < 12; i++) {
            const m = ((8 + i) % 12) + 1;
            const y = m >= 9 ? this.year : this.year + 1;
            const first = `${y}-${pad(m)}-01`;
            const cells = [];
            for (let b = 1; b < weekdayOf(first); b++) cells.push({ key: `${first}-blank-${b}`, blank: true });
            const notes = [];
            for (let d = first; d.slice(5, 7) === pad(m); d = plusDays(d, 1)) {
                const days = byDate.get(d) ?? [];
                const open = this.openDays.includes(weekdayOf(d));
                const mark = open ? markOf(days) : '';
                const isToday = d === this.today;
                const label = `${fullDate(d)}${isToday ? ', today' : ''}: ${open ? this.dayWords(days) : 'the center is closed on these days'}`;
                cells.push({
                    key: d,
                    date: d,
                    number: Number(d.slice(8)),
                    open,
                    label,
                    tabIndex: d === stop ? '0' : '-1',
                    className: open
                        ? `day kv-focus${mark ? ` day_${mark}` : ''}${isToday ? ' day_today' : ''}${d === this.chosen ? ' kv-selected' : ''}`
                        : `day day_off${isToday ? ' day_today' : ''}`,
                    current: d === this.chosen ? 'date' : null
                });
                for (const s of days) {
                    const text = this.line(s);
                    // A run of open days with the same special day (a week's break) is one line, and
                    // so is a repeat's days in the month (SETUP-71).
                    const run = repeats(s)
                        ? notes.find((n) => n.repeatOf === s.id)
                        : notes.find((n) => n.text === text && !n.repeatOf && n.last === this.previousOpenDay(d));
                    if (run) {
                        run.last = d;
                        run.count++;
                    } else notes.push({ key: `${d}-${s.id}`, first: d, last: d, text, count: 1, repeatOf: repeats(s) ? s.id : null });
                }
            }
            const said = notes.map((n) => ({ ...n, date: `${this.noteDate(n)} ` }));
            out.push({ key: first, title: monthName(y, m), cells, notes: said });
        }
        return out;
    }

    /**
     * The year's special days in words, in date order (U13): what each month listed under it before,
     * now one list in the side panel (or under the year when the panel is a drawer), so every month
     * keeps the same height and no legend is needed (D55).
     */
    get yearNotes() {
        return this.months.flatMap((m) => m.notes);
    }

    get hasYearNotes() {
        return this.yearNotes.length > 0;
    }

    get yearNotesTitle() {
        return `Special days, ${this.yearTitle.replace(/^School year /, '')}`;
    }

    /** "Dec 7", "Dec 21 to 23", or for a repeat's days in the month, "Fridays, Dec 4 to 25". */
    noteDate(n) {
        if (n.first === n.last) return dayOfMonth(n.first);
        const span = `${dayOfMonth(n.first)} to ${Number(n.last.slice(8))}`;
        return n.repeatOf ? `${WEEKDAYS[weekdayOf(n.first) - 1]}s, ${span}` : span;
    }

    /** The open day before `date` (over the days the center never opens), within a week. */
    previousOpenDay(date) {
        for (let d = plusDays(date, -1), n = 0; n < 7; d = plusDays(d, -1), n++) if (this.openDays.includes(weekdayOf(d))) return d;
        return null;
    }

    get letters() {
        return LETTERS.map((l, i) => ({ key: `w${i}`, letter: l, name: WEEKDAYS[i] }));
    }

    /** Arrow keys move a day (left and right) or a week (up and down) through the open days of the year; Home and End go to the month's first and last open day. */
    moveInYear(event) {
        const at = event.target.dataset?.date;
        if (!at) return;
        const open = (d) => d >= this.from && d <= this.to && this.openDays.includes(weekdayOf(d));
        const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[event.key];
        let next = null;
        if (step) {
            for (let d = plusDays(at, step), n = 0; d >= this.from && d <= this.to && n < 60; d = plusDays(d, step), n++) {
                if (open(d)) {
                    next = d;
                    break;
                }
            }
        } else if (event.key === 'Home' || event.key === 'End') {
            const month = at.slice(0, 7);
            const days = [];
            for (let d = `${month}-01`; d.startsWith(month); d = plusDays(d, 1)) if (open(d)) days.push(d);
            next = event.key === 'Home' ? days[0] : days[days.length - 1];
        } else return;
        event.preventDefault();
        if (!next) return;
        this.focusDate = next;
        this.focusAfter = `.day[data-date="${next}"]`;
    }

    // ---------- the day's panel ----------

    chooseDay(event) {
        const date = event.currentTarget.dataset.date;
        if (this.editor && date !== this.chosen) {
            this.status = 'Save or cancel the special day open in the panel first.';
            this.focusAfter = '.kv-panel [data-save="special"]';
            return;
        }
        this.chosen = date;
        this.focusDate = date;
        this.removing = null;
        this.errors = {};
        this.status = '';
        this.focusAfter = '.kv-panel-title';
    }

    get panelClass() {
        return `side kv-panel${this.chosen ? ' kv-panel-open' : ''}`;
    }

    get panelLabel() {
        return this.chosen ? `${fullDate(this.chosen)}: details` : 'A day\'s details';
    }

    get chosenTitle() {
        return fullDate(this.chosen);
    }

    get chosenDays() {
        return (this.byDate.get(this.chosen) ?? []).map((d) => {
            const label = d.label?.trim() || 'Special day';
            const again = repeats(d);
            // D104: what it changes names its rooms once, so there is no separate line of rooms.
            const change = specialDayWords(d, this.words, this.roomNames(d));
            return {
                id: d.id,
                label,
                change: again ? `${change} · ${repeatWords(d)}` : change,
                repeats: again,
                onlyLabel: `Only ${shortDate(this.chosen)}`,
                everyLabel: `Every ${WEEKDAYS[weekdayOf(d.date) - 1]}`,
                onlyAria: `Remove ${label} on ${fullDate(this.chosen)} only; the rest of the repeat stays`,
                everyAria: `Remove ${label} on every ${WEEKDAYS[weekdayOf(d.date) - 1]} it repeats`,
                asking: this.removing === d.id,
                editing: this.editor?.id === d.id,
                className: `kv-row kv-row_still${this.editor?.id === d.id ? ' kv-selected' : ''}`,
                changeLabel: `Change ${label}`,
                removeLabel: `Remove ${label}`,
                confirmLabel: `Yes, remove ${label}`
            };
        });
    }

    get hasChosenDays() {
        return this.chosenDays.length > 0;
    }

    /** The day's kind line: how many special days, or the usual hours. */
    get chosenKind() {
        const n = this.chosenDays.length;
        if (n) return plural(n, 'special day', 'special days');
        const c = this.center;
        return minutesOf(c.openTime) !== null && minutesOf(c.closeTime) !== null ? `Open as usual, ${clock(c.openTime)} to ${clock(c.closeTime)}` : 'Open as usual';
    }

    get chosenPast() {
        return Boolean(this.chosen && this.chosen < this.today);
    }

    closePanel() {
        if (this.editor) {
            this.status = 'Save or cancel the special day first.';
            return;
        }
        const date = this.chosen;
        this.chosen = null;
        this.removing = null;
        this.focusAfter = `.day[data-date="${date}"]`;
    }

    /** Escape closes the panel and returns focus to the day; with something typed in the editor it does nothing (Cancel throws it away). */
    panelKey(event) {
        if (event.key !== 'Escape' || !this.chosen || this.removing) return;
        if (this.editor && JSON.stringify(this.editorSnapshot) !== this.editorStart) return;
        this.editor = null;
        this.errors = {};
        this.closePanel();
    }

    get editorSnapshot() {
        const d = this.editor;
        return [d.label, d.closed, d.openTime, d.closeTime, [...d.roomIds].sort(), d.repeats, d.repeatUntil];
    }

    addSpecial() {
        this.openEditor({ date: this.chosen, label: '', closed: true, openTime: '', closeTime: '', roomIds: [], repeats: false, repeatUntil: '' });
    }

    changeSpecial(event) {
        const d = this.specialDays.find((x) => x.id === event.currentTarget.dataset.id);
        this.openEditor({ id: d.id, original: d.label?.trim() || 'Special day', date: d.date, label: d.label ?? '', closed: Boolean(d.closed), openTime: d.openTime ?? '', closeTime: d.closeTime ?? '', roomIds: [...(d.roomIds ?? [])],
            repeats: repeats(d), repeatUntil: d.repeatUntil ?? '' });
    }

    openEditor(draft) {
        this.editor = { ...draft, token: ++tokens };
        this.editorStart = JSON.stringify(this.editorSnapshot);
        this.removing = null;
        this.errors = {};
        this.status = '';
        this.focusAfter = '[data-special="label"]';
    }

    get editing() {
        return Boolean(this.editor);
    }

    get editorTitle() {
        return this.editor.id ? `Change ${this.editor.original}` : 'Add special day';
    }

    get editorOpen() {
        return !this.editor.closed;
    }

    /** SETUP-70: "Repeats every Friday" (its first date's weekday), and a change to a repeat says it changes every day. */
    get repeatLabel() {
        return repeatChoice(this.editor.date);
    }

    get repeatNote() {
        return this.editor.id && repeats(this.specialDays.find((x) => x.id === this.editor.id)) ? `Changes it on every day it repeats, from ${shortDate(this.editor.date)}.` : '';
    }

    toggleRepeat(event) {
        this.editor = { ...this.editor, repeats: event.target.checked };
        this.clearErrors(['repeatUntil']);
    }

    get closedChoice() {
        return closedLabel();
    }

    get roomsLegend() {
        return Word('rooms', this.words);
    }

    get roomsHint() {
        return `Tick the ${word('rooms', this.words)} it applies to. None ticked means the whole center.`;
    }

    get editorRooms() {
        const chosen = new Set(this.editor.roomIds);
        const active = (this.source.rooms ?? [])
            .filter((r) => r.active !== false)
            .sort((a, b) => (a.displayOrder ?? 0) - (b.displayOrder ?? 0) || byName(roomNameIn(this.source, a.id), roomNameIn(this.source, b.id)))
            .map((r) => r.id);
        const others = [...chosen].filter((id) => !active.includes(id));
        return [...active, ...others].map((id, i) => ({
            id,
            name: active.includes(id) ? roomNameIn(this.source, id) : `${roomNameIn(this.source, id)} (not in use)`,
            checked: chosen.has(id),
            invalid: this.errors.rooms && i === 0 ? 'true' : null,
            describedBy: this.errors.rooms && i === 0 ? 'special-rooms-error' : null
        }));
    }

    get invalid() {
        return Object.fromEntries(Object.keys(this.errors).map((k) => [k, 'true']));
    }

    get described() {
        const ids = (k, hint) => [hint ? `special-${k}-hint` : null, this.errors[k] ? `special-${k}-error` : null].filter(Boolean).join(' ') || null;
        return { label: ids('label'), openTime: ids('openTime', true), closeTime: ids('closeTime', true), change: ids('change'), repeatUntil: ids('repeatUntil', true) };
    }

    get hasErrors() {
        return Object.keys(this.errors).length > 0;
    }

    get errorSummary() {
        const n = Object.keys(this.errors).length;
        return n === 1 ? 'One thing to fix before saving.' : `${n} things to fix before saving.`;
    }

    editField(event) {
        const { special } = event.target.dataset;
        this.editor = { ...this.editor, [special]: event.target.value };
        this.clearErrors(special === 'label' ? ['label'] : special === 'repeatUntil' ? ['repeatUntil'] : ['openTime', 'closeTime', 'change']);
    }

    chooseClosed(event) {
        this.editor = { ...this.editor, closed: event.target.value === 'closed' };
        this.clearErrors(['openTime', 'closeTime', 'change']);
    }

    toggleRoom(event) {
        const { id } = event.target.dataset;
        const rooms = this.editor.roomIds.filter((r) => r !== id);
        this.editor = { ...this.editor, roomIds: event.target.checked ? [...rooms, id] : rooms };
        this.clearErrors(['rooms', 'change', 'date']);
    }

    clearErrors(keys) {
        if (keys.some((k) => k in this.errors)) this.errors = Object.fromEntries(Object.entries(this.errors).filter(([k]) => !keys.includes(k)));
    }

    cancelSpecial() {
        this.editor = null;
        this.errors = {};
        this.focusAfter = '[data-action="add-special"]';
    }

    get savingSpecial() {
        return this.pending.special ? 'true' : null;
    }

    saveSpecial() {
        if (this.pending.special) {
            this.status = 'Still saving…';
            return;
        }
        const d = this.editor;
        const others = specialDaysOn(this.specialDays, d.date).filter((x) => x.id !== d.id);
        const errors = specialDayProblems(d, { data: this.source, words: this.words, others });
        this.errors = errors;
        if (Object.keys(errors).length) {
            this.status = '';
            this.focusAfter = '[aria-invalid="true"], [data-invalid="true"], .focus-error';
            return;
        }
        const label = d.label.trim();
        const record = { date: d.date, label, closed: d.closed, openTime: d.closed ? null : d.openTime || null, closeTime: d.closed ? null : d.closeTime || null, roomIds: d.roomIds };
        if (d.id) record.id = d.id;
        Object.assign(record, repeatFields(d, this.specialDays.find((x) => x.id === d.id)));
        const before = new Set(this.specialDays.map((x) => x.id));
        const holds = (data) => (data.center?.specialDays ?? []).some((x) => (d.id ? x.id === d.id : !before.has(x.id))
            && x.date === record.date && (x.label ?? '').trim() === label && Boolean(x.closed) === record.closed
            && (x.openTime ?? null) === record.openTime && (x.closeTime ?? null) === record.closeTime && sameList(x.roomIds ?? [], record.roomIds)
            && (x.repeatUntil ?? null) === (record.repeatUntil ?? null));
        this.send('special', { type: 'saveRecord', kind: 'specialDay', record }, holds, () => {
            if (this.editor?.token === d.token) {
                this.editor = null;
                this.focusAfter = '[data-action="add-special"]';
            }
            this.status = `Saved ${label}.`;
        }, (why) => {
            this.status = `${label} wasn't saved: ${why}. Your changes are still here to try again.`;
        });
    }

    askRemove(event) {
        this.removing = event.currentTarget.dataset.id;
        this.focusAfter = `[data-confirm="${this.removing}"]`;
    }

    keepSpecial() {
        const id = this.removing;
        this.removing = null;
        this.focusAfter = `[data-remove="${id}"]`;
    }

    removeKey(event) {
        if (event.key === 'Escape' && this.removing) {
            event.stopPropagation();
            this.keepSpecial();
        }
    }

    removeSpecial(event) {
        const { id } = event.currentTarget.dataset;
        const label = this.specialDays.find((x) => x.id === id)?.label?.trim() || 'Special day';
        this.removing = null;
        this.focusAfter = '.kv-panel-title';
        this.send(`remove-${id}`, { type: 'removeRecord', kind: 'specialDay', id }, (data) => !(data.center?.specialDays ?? []).some((x) => x.id === id),
            () => {
                this.status = `Removed ${label}.`;
            },
            (why) => {
                this.status = `${label} wasn't removed: ${why}.`;
            });
    }

    /**
     * SETUP-72: one day taken off a repeat: kept on the special day as a day taken off, so the rest
     * of the repeat stays (R23).
     */
    removeOneDay(event) {
        const { id } = event.currentTarget.dataset;
        const d = this.specialDays.find((x) => x.id === id);
        const date = this.chosen;
        const label = d.label?.trim() || 'Special day';
        const skippedDates = [...new Set([...(d.skippedDates ?? []), date])].sort();
        this.removing = null;
        this.focusAfter = '.kv-panel-title';
        this.send(`remove-${id}`, { type: 'saveRecord', kind: 'specialDay', record: { id, skippedDates } },
            (data) => (data.center?.specialDays ?? []).some((x) => x.id === id && (x.skippedDates ?? []).includes(date)),
            () => {
                this.status = `Removed ${label} on ${shortDate(date)} only; the rest of the repeat stays.`;
            },
            (why) => {
                this.status = `${label} wasn't removed from ${shortDate(date)}: ${why}.`;
            });
    }

    goToSetup() {
        this.dispatchEvent(new CustomEvent('navigate', { detail: { screen: 'setup' } }));
    }

    // ---------- the school's calendar, dropped in ----------

    chooseFile() {
        this.template.querySelector('input[type="file"]').click();
    }

    fileChosen(event) {
        const file = event.target.files?.[0];
        event.target.value = '';
        if (file) this.takeFile(file);
    }

    dragOver(event) {
        event.preventDefault();
        this.dragging = true;
    }

    dragLeave() {
        this.dragging = false;
    }

    drop(event) {
        event.preventDefault();
        this.dragging = false;
        const file = event.dataTransfer?.files?.[0];
        if (file) this.takeFile(file);
    }

    get dropClass() {
        return `drop${this.dragging ? ' drop_over' : ''}`;
    }

    /** Read the file here in the browser: it is never uploaded or sent anywhere (SETUP-43). */
    async takeFile(file) {
        if (this.pending.import) {
            this.fileProblem = 'Wait until the days being added are saved.';
            return;
        }
        this.askingAdd = false;
        this.edits = {};
        // An Excel file isn't opened at all: it is said plainly to save it as CSV first.
        if (fileKind(file.name) === 'excel') {
            this.file = null;
            this.fileProblem = `${file.name}: ${readCalendarFile(file.name, '').problem}`;
            return;
        }
        if (file.size > FILE_MAX) {
            this.file = null;
            this.fileProblem = `${file.name} is too big to be a school calendar. Export just the school year's events.`;
            return;
        }
        let text;
        try {
            text = await file.text();
        } catch {
            this.file = null;
            this.fileProblem = `Kvell couldn't open ${file.name}. Try saving it again.`;
            return;
        }
        this.file = { name: file.name, text };
        const read = this.importView;
        this.fileProblem = read.problem ? `${file.name}: ${read.problem}` : '';
        if (read.problem) this.file = null;
        else this.focusAfter = '.review-title';
    }

    clearFile() {
        this.file = null;
        this.edits = {};
        this.askingAdd = false;
        this.fileProblem = '';
        this.status = 'The list was cleared; nothing was added.';
        this.focusAfter = '[data-action="choose-file"]';
    }

    /** The file's events read for the school year shown: a row each, with the days Kvell would add. */
    get importView() {
        if (!this.file) return { events: [], rows: [], problem: null };
        const read = readCalendarFile(this.file.name, this.file.text, { zone: this.center.timeZone, yearStart: this.year });
        if (read.problem) return { events: [], rows: [], problem: read.problem };
        const planned = new Map(); // date -> kinds added from this file, so a date isn't added twice
        const rows = [];
        let outside = 0;
        const unread = [];
        read.events.forEach((e, i) => {
            const key = `ev-${i}`;
            const { dates, unread: why } = eventDates(e, this.from, this.to);
            if (why && dates.length) unread.push(`${e.name || 'An event'} ${why}: only its first day is listed. Add the rest by hand.`);
            if (!dates.length) {
                outside++;
                return;
            }
            rows.push(this.importRow(key, e, dates, planned));
        });
        return { events: read.events, rows, problem: null, outside, unread, unreadRows: read.unread };
    }

    importRow(key, e, dates, planned) {
        const guessed = guessEvent(e, { openTime: this.center.openTime });
        const edit = this.edits[key];
        const kind = edit?.kind ?? guessed.kind;
        const time = edit && 'time' in edit ? edit.time : guessed.time ?? '';
        const open = dates.filter((d) => this.openDays.includes(weekdayOf(d)));
        const problem = this.timeProblemFor(kind, time);
        const counts = { add: [], already: 0, twice: 0, before: 0 };
        const record = { label: e.name?.trim().slice(0, LABEL_MAX) || 'From the school calendar', closed: kind === 'closed', openTime: kind === 'late' ? time : null, closeTime: kind === 'early' ? time : null, roomIds: [] };
        if (kind !== 'none' && !problem) {
            for (const d of open) {
                const said = this.dayStatus(d, kind, time, e.name, planned);
                if (said === 'add') {
                    counts.add.push(d);
                    planned.set(d, [...(planned.get(d) ?? []), kind]);
                } else counts[said]++;
            }
        }
        const name = e.name?.trim() || 'No name';
        const when = dates.length === 1 ? shortDate(dates[0]) : `${shortDate(dates[0])} to ${shortDate(dates[dates.length - 1])}`;
        const times = e.startTime ? `${clock(e.startTime)}${e.endTime && e.endTime !== e.startTime ? ` to ${clock(e.endTime)}` : ''}` : '';
        const shut = dates.length - open.length;
        const facts = [`${plural(open.length, 'day', 'days')}${shut ? ` (and ${shut} the center is closed anyway)` : ''}`];
        if (counts.already) facts.push(`${counts.already === open.length ? 'already' : `${counts.already} already`} on the calendar`);
        if (counts.twice) facts.push(`${counts.twice === open.length ? 'already' : `${counts.twice} already`} added from this file`);
        if (counts.before) facts.push(`${counts.before} before the dates Kvell holds, left out`);
        const records = this.importRecords(e, counts.add, record);
        const weekly = records.filter((x) => x.repeatUntil).length;
        if (weekly) facts.push(weekly === 1 ? 'added as one weekly repeat' : `added as ${weekly} weekly repeats`);
        return {
            key,
            name,
            when,
            times,
            kind,
            kinds: KINDS.map((k) => ({ ...k, selected: k.value === kind })),
            hasTime: kind === 'early' || kind === 'late',
            timeLabel: kind === 'early' ? 'Closes at' : 'Opens at',
            time,
            kindId: `${key}-kind`,
            problem,
            said: edit ? 'Changed by you' : 'Read from the file, not checked yet',
            saidId: `${key}-said`,
            guess: this.guessWords(kind, time),
            facts: facts.join(' · '),
            adds: counts.add,
            records,
            className: kind === 'none' ? 'row_ignored' : ''
        };
    }

    /**
     * SETUP-73: the special days an event's days become. An event repeating every week becomes one
     * repeat for each weekday it falls on, from its first day added to its last, any week between
     * left out (already on the calendar, added earlier from the file, before the dates held, or
     * skipped by the file) kept as a day taken off; anything else is a special day for each day.
     */
    importRecords(e, dates, record) {
        const weekly = e.rule && !e.rule.unread && e.rule.freq === 'WEEKLY' && e.rule.interval === 1 && e.start === e.end;
        if (!weekly) return dates.map((date) => ({ ...record, date }));
        const out = [];
        for (const day of [...new Set(dates.map(weekdayOf))]) {
            const mine = dates.filter((d) => weekdayOf(d) === day);
            if (mine.length < 2) {
                out.push({ ...record, date: mine[0] });
                continue;
            }
            const first = mine[0];
            const last = mine[mine.length - 1];
            const skippedDates = [];
            for (let d = plusDays(first, 7); d < last; d = plusDays(d, 7)) if (!mine.includes(d)) skippedDates.push(d);
            out.push({ ...record, date: first, repeatUntil: last, ...(skippedDates.length ? { skippedDates } : {}) });
        }
        return out.sort((a, b) => (a.date < b.date ? -1 : 1));
    }

    /** "Closed", "Early release at 12:00 PM", "Opens late at 10:00 AM" or "Not a closure", for screen readers and the summary. */
    guessWords(kind, time) {
        const at = minutesOf(time) !== null ? ` at ${clock(time)}` : '';
        return { closed: 'Closed', early: `Early release${at}`, late: `Opens late${at}`, none: 'Not a closure' }[kind];
    }

    /** An early release or late opening needs a time on a 5-minute mark inside the usual hours; null when fine. */
    timeProblemFor(kind, time) {
        if (kind !== 'early' && kind !== 'late') return null;
        if (!time) return kind === 'early' ? 'Choose the time it closes.' : 'Choose the time it opens.';
        const off = timeProblem(time);
        if (off) return off;
        const c = this.center;
        // R25: the usual hours of the whole center: the center's, widened to every room's own.
        const { open, close } = usualHours(this.source);
        const t = toMinutes(time);
        if (t <= open || t >= close) {
            const hours = minutesOf(c.openTime) !== null && minutesOf(c.closeTime) !== null ? ` (${clockOf(open)} to ${clockOf(close)})` : '';
            return `Choose a time inside the usual hours${hours}.`;
        }
        return null;
    }

    /**
     * Whether a day from the file would be added: 'already' when a special day for the whole center
     * already closes it, has the same name, or already changes the hours as much; 'twice' when an
     * earlier event in this file adds it; 'before' when it is before the dates Kvell holds (SETUP-13).
     */
    dayStatus(date, kind, time, name, planned) {
        const from = this.source.range?.from;
        if (isDate(from) && date < from) return 'before';
        const whole = specialDaysOn(this.specialDays, date).filter((d) => !(d.roomIds ?? []).length);
        const same = (d) => (d.label ?? '').trim().toLowerCase() === (name ?? '').trim().toLowerCase();
        const t = minutesOf(time);
        if (whole.some((d) => d.closed || same(d)
            || (kind === 'early' && minutesOf(d.closeTime) !== null && minutesOf(d.closeTime) <= t)
            || (kind === 'late' && minutesOf(d.openTime) !== null && minutesOf(d.openTime) >= t))) return 'already';
        const added = planned.get(date) ?? [];
        if (added.includes('closed') || added.includes(kind)) return 'twice';
        return 'add';
    }

    get hasFile() {
        return Boolean(this.file);
    }

    get review() {
        const view = this.importView;
        const days = view.rows.reduce((n, r) => n + r.adds.length, 0);
        const needTime = view.rows.filter((r) => r.problem).length;
        const notes = [...view.unread];
        if (view.outside) notes.unshift(`${plural(view.outside, 'event', 'events')} outside this school year ${view.outside === 1 ? 'is' : 'are'} not listed. Switch the year to see ${view.outside === 1 ? 'it' : 'them'}.`);
        if (view.unreadRows) notes.unshift(`${plural(view.unreadRows, 'row has', 'rows have')} no date Kvell could read, and ${view.unreadRows === 1 ? 'is' : 'are'} not listed.`);
        return {
            title: `From ${this.file.name}: ${plural(view.rows.length, 'event', 'events')} in this school year`,
            rows: view.rows,
            hasRows: view.rows.length > 0,
            notes: notes.map((text, i) => ({ key: `n${i}`, text })),
            days,
            addLabel: `Add ${plural(days, 'day', 'days')} to the calendar`,
            askText: `Add ${plural(days, 'day', 'days')} to the calendar? Each becomes a special day for the whole center.`,
            yesLabel: `Add ${plural(days, 'day', 'days')}`,
            nothing: days === 0,
            // Said beside Add, so an unavailable Add always has its reason in view.
            needTime: needTime
                ? `${plural(needTime, 'row needs', 'rows need')} a time before ${needTime === 1 ? 'its' : 'their'} days can be added.`
                : days === 0 ? 'Nothing to add: every day listed is already on the calendar, or not a closure.' : ''
        };
    }

    get addDisabled() {
        return this.review.nothing || this.pending.import ? 'true' : null;
    }

    editKind(event) {
        const { key } = event.target.dataset;
        const row = this.importView.rows.find((r) => r.key === key);
        this.edits = { ...this.edits, [key]: { kind: event.target.value, time: row.time } };
        this.askingAdd = false;
    }

    editTime(event) {
        const { key } = event.target.dataset;
        const row = this.importView.rows.find((r) => r.key === key);
        this.edits = { ...this.edits, [key]: { kind: row.kind, time: event.target.value } };
        this.askingAdd = false;
    }

    askAdd() {
        if (this.addDisabled) {
            this.status = this.pending.import ? 'Still adding…' : 'No days to add: every day listed is already on the calendar, or not a closure.';
            return;
        }
        this.askingAdd = true;
        this.focusAfter = '[data-action="add-yes"]';
    }

    keepChecking() {
        this.askingAdd = false;
        this.focusAfter = '[data-action="add-days"]';
    }

    addKey(event) {
        if (event.key === 'Escape') this.keepChecking();
    }

    /** The days ready to add, saved together as one change, answered once (SETUP-48). */
    addDays() {
        const rows = this.importView.rows;
        const records = rows.flatMap((r) => r.records);
        this.askingAdd = false;
        const holds = (data) => records.every((rec) => (data.center?.specialDays ?? []).some((x) => x.date === rec.date && (x.label ?? '').trim() === rec.label
            && Boolean(x.closed) === rec.closed && (x.openTime ?? null) === rec.openTime && (x.closeTime ?? null) === rec.closeTime && !(x.roomIds ?? []).length
            && (x.repeatUntil ?? null) === (rec.repeatUntil ?? null)));
        const n = rows.reduce((sum, r) => sum + r.adds.length, 0);
        this.send('import', { type: 'saveRecords', changes: records.map((record) => ({ type: 'saveRecord', kind: 'specialDay', record })) }, holds, () => {
            this.file = null;
            this.edits = {};
            this.status = `Added ${plural(n, 'day', 'days')} to the calendar.`;
            this.focusAfter = '.year-title';
        }, (why) => {
            this.status = `The days weren't all added: ${why}. The list is still here; any day that was added shows as already on the calendar.`;
        }, `Adding ${plural(n, 'day', 'days')}…`);
    }

    // ---------- shared ----------

    /** Ask the app to save, with a token of its own, answered through `saved`. */
    send(key, change, matches, done, failed, saying = 'Saving…') {
        const token = `year-${++tokens}`;
        this.pending = { ...this.pending, [key]: { token, matches, done, failed } };
        this.status = saying;
        this.dispatchEvent(new CustomEvent('save', { detail: { change: { ...change, token } } }));
    }

    renderedCallback() {
        if (this.focusAfter) {
            const target = this.template.querySelector(this.focusAfter);
            this.focusAfter = null;
            if (target) target.focus();
        }
        // The school year's records: ask once for the dates not held (SETUP-49).
        const range = this.source?.range;
        if (!this.hasData || !range || (this.from >= range.from && this.to <= range.to)) return;
        const key = `${this.from}|${this.to}`;
        if (key === this.asked) return;
        this.asked = key;
        this.dispatchEvent(new CustomEvent('needdata', { detail: { date: this.from, to: this.to } }));
    }
}
