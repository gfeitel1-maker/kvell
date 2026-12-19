/**
 * The plan for a school's calendar dropped in on the Calendar (SETUP-43 to SETUP-48, SETUP-73): which
 * of the events read from the file (kvellCalendarFile) become special days, on which days, and why the
 * others don't. Nothing here reads a file or saves anything: the screen shows the plan, the admin
 * checks it, and the records it lists are what "Add N days" sends.
 *
 * Plain JavaScript with no Salesforce code, over the coverage rules and the Calendar's rules.
 */

// @ts-check
import { openWeekdays, specialDaysOn, specialDayDates } from 'c/kvellRules';
import { eventDates, guessEvent, plusDays, timeInText } from 'c/kvellCalendarFile';
import { LABEL_MAX, minutesOf, timeProblem, usualHours } from 'c/kvellCalendarRules';
import { clock, shortDate, toMinutes, weekdayOf } from 'c/kvellDateTime';
import { clip } from 'c/kvellFieldErrors';
/** @import { Records, Id, DateText, TimeText, SpecialDay } from 'kvell/types' */
/** @import { CalendarEvent } from 'c/kvellCalendarFile' */

/**
 * @typedef {'closed' | 'early' | 'late' | 'none'} Kind what an event means for the center
 * @typedef {{ kind: Kind, time: TimeText | null }} Meaning a kind and its time ('' or null when none is chosen)
 * @typedef {{ kind?: Kind, time: TimeText | null } | { kind?: Kind }} Edit the admin's change to a row (its time only when they chose one)
 * @typedef {{ id?: Id, key: string, name: string, first: DateText, last: DateText, eventPrint: string, datesPrint: string }} Added
 *   the record of the days one event added in a school year (SETUP-155, kvellRecords' calendarEvents)
 * @typedef {Records & { calendarEvents?: Added[] }} CalendarData the center's records, with the events added from files
 * @typedef {{ label: string, closed: boolean, openTime: TimeText | null, closeTime: TimeText | null, roomIds: Id[], date?: DateText,
 *   repeatUntil?: DateText, skippedDates?: DateText[], fromCalendar?: string }} DayRecord a special day a row adds, as it is saved
 * @typedef {{ date?: DateText, repeatUntil?: DateText | null, skippedDates?: readonly DateText[], closed?: boolean, openTime?: TimeText | null,
 *   closeTime?: TimeText | null, label?: string, roomIds?: readonly Id[], noNewTimeOff?: boolean }} DayFields what a special day's print is made of
 * @typedef {{ event: string, day: string, key: string }} Mark a day's mark, read back
 * @typedef {{ key: string, prints: Set<string>, days: SpecialDay[], label: string, dates: DateText[], edited: boolean, first: DateText }} Group
 *   the days that came from one event of a file
 * @typedef {{ key: string, e: CalendarEvent, dates: DateText[], mark: string, print: string }} Item an event of the file with a day in the year
 * @typedef {{ type: 'removeRecord' | 'saveRecord', kind: 'calendarEvent', id?: Id, record?: Record<string, unknown> }} EventSave
 * @typedef {ReturnType<typeof eventRow> & { group: 'new' | 'changed', was: string, removes: Id[], markKey: string | undefined,
 *   mark: string, print: string, eventName: string, ticked: boolean, ready: boolean }} AgainRow
 *   an event's row in a calendar imported again: found again (changed) or new, with what it replaces and the mark its days carry
 */

/** What an event can mean, as the admin chooses it on its row. */
export const KINDS = Object.freeze([
    { value: 'closed', label: 'Closed' },
    { value: 'early', label: 'Early release' },
    { value: 'late', label: 'Opens late' },
    { value: 'none', label: 'Not a closure' }
]);

/** @type {(n: number, one: string, many: string) => string} */
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/**
 * "Closed", "Early release at 12:00 PM", "Opens late at 10:00 AM" or "Not a closure", for screen readers and the summary.
 * @param {Kind} kind
 * @param {TimeText | null | undefined} time
 * @returns {string}
 */
export function guessWords(kind, time) {
    const at = minutesOf(time) !== null ? ` at ${clock(time)}` : '';
    return { closed: 'Closed', early: `Early release${at}`, late: `Opens late${at}`, none: 'Not a closure' }[kind];
}

/**
 * SETUP-47: an early release or late opening needs a time on a 5-minute mark inside the usual hours; null when fine.
 * @param {Kind} kind
 * @param {TimeText | null | undefined} time
 * @param {CalendarData | null | undefined} data
 * @returns {string | null}
 */
export function importTimeProblem(kind, time, data) {
    if (kind !== 'early' && kind !== 'late') return null;
    if (!time) return kind === 'early' ? 'Choose the time it closes.' : 'Choose the time it opens.';
    const off = timeProblem(time);
    if (off) return off;
    /** @type {import('kvell/types').Center} */
    const c = data?.center ?? {};
    // R25: the usual hours of the whole center: the center's, widened to every room's own.
    const { open, close } = usualHours(data);
    const t = toMinutes(time);
    if (t <= open || t >= close) {
        const hours = minutesOf(c.openTime) !== null && minutesOf(c.closeTime) !== null ? ` (${clock(open)} to ${clock(close)})` : '';
        return `Choose a time inside the usual hours${hours}.`;
    }
    return null;
}

/**
 * SETUP-47: whether a day from the file would be added: 'already' when a special day for the whole
 * center already closes it, has the same name, or already changes the hours as much; 'twice' when an
 * earlier event in this file adds it (`planned`: date to the kinds added); else 'add'.
 * @param {DateText} date
 * @param {{ kind: Kind, time: TimeText | null, name?: string }} meaning
 * @param {CalendarData | null | undefined} data
 * @param {Map<DateText, Kind[]>} planned
 * @returns {'already' | 'twice' | 'add'}
 */
export function dayOutcome(date, { kind, time, name }, data, planned) {
    const whole = specialDaysOn(data?.center?.specialDays, date).filter((d) => !(d.roomIds ?? []).length);
    /** @type {(d: SpecialDay) => boolean} */
    const same = (d) => (d.label ?? '').trim().toLowerCase() === (name ?? '').trim().toLowerCase();
    const t = minutesOf(time);
    // A row asks only once its time is fine (importTimeProblem), so `t` is a time; each day's is checked just before.
    if (whole.some((d) => d.closed || same(d)
        || (kind === 'early' && minutesOf(d.closeTime) !== null && /** @type {number} */ (minutesOf(d.closeTime)) <= /** @type {number} */ (t))
        || (kind === 'late' && minutesOf(d.openTime) !== null && /** @type {number} */ (minutesOf(d.openTime)) >= /** @type {number} */ (t)))) return 'already';
    const added = planned.get(date) ?? [];
    if (added.includes('closed') || added.includes(kind)) return 'twice';
    return 'add';
}

/**
 * SETUP-73: the special days an event's days become. An event repeating every week becomes one
 * repeat for each weekday it falls on, from its first day added to its last, any week between
 * left out (already on the calendar, added earlier from the file, or skipped by the
 * file) kept as a day taken off; anything else is a special day for each day.
 * @param {{ rule?: CalendarEvent['rule'], start: DateText, end: DateText }} e
 * @param {DateText[]} dates
 * @param {DayRecord} record
 * @returns {(DayRecord & { date: DateText })[]}
 */
export function eventRecords(e, dates, record) {
    const weekly = e.rule && !e.rule.unread && e.rule.freq === 'WEEKLY' && e.rule.interval === 1 && e.start === e.end;
    if (!weekly) return dates.map((date) => ({ ...record, date }));
    /** @type {(DayRecord & { date: DateText })[]} */
    const out = [];
    for (const day of [...new Set(dates.map(weekdayOf))]) {
        const mine = dates.filter((d) => weekdayOf(d) === day);
        if (mine.length < 2) {
            out.push({ ...record, date: mine[0] });
            continue;
        }
        const first = mine[0];
        const last = mine[mine.length - 1];
        /** @type {DateText[]} */
        const skippedDates = [];
        for (let d = plusDays(first, 7); d < last; d = plusDays(d, 7)) if (!mine.includes(d)) skippedDates.push(d);
        out.push({ ...record, date: first, repeatUntil: last, ...(skippedDates.length ? { skippedDates } : {}) });
    }
    return out.sort((a, b) => (a.date < b.date ? -1 : 1));
}

/**
 * One event's row: its days in the school year (`dates`), what it means (Kvell's guess, or the admin's
 * `edit` { kind, time }), the days it adds (recorded in `planned`, so a later event doesn't add one
 * again), in words, and the records those days save, each a special day for the whole center.
 * @param {string} key
 * @param {CalendarEvent} e
 * @param {DateText[]} dates
 * @param {{ data: CalendarData | null | undefined, edit?: Edit, planned: Map<DateText, Kind[]>, base?: Meaning, mark?: { key: string, print: string } }} options
 */
function eventRow(key, e, dates, { data, edit, planned, base, mark }) {
    // D158: an event changed in the file starts from what its days on the calendar are (`base`).
    const guessed = base ?? guessEvent(e, { openTime: data?.center?.openTime });
    const kind = edit?.kind ?? guessed.kind;
    const time = edit && 'time' in edit ? edit.time : guessed.time ?? '';
    const openDays = openWeekdays(data?.center);
    const open = dates.filter((d) => openDays.includes(weekdayOf(d)));
    const problem = importTimeProblem(kind, time, data);
    /** @type {{ add: DateText[], already: number, twice: number }} */
    const counts = { add: [], already: 0, twice: 0 };
    /** @type {DayRecord} */
    const record = { label: labelOf(e), closed: kind === 'closed', openTime: kind === 'late' ? time : null, closeTime: kind === 'early' ? time : null, roomIds: [] };
    if (kind !== 'none' && !problem) {
        for (const d of open) {
            const said = dayOutcome(d, { kind, time, name: e.name }, data, planned);
            if (said === 'add') {
                counts.add.push(d);
                planned.set(d, [...(planned.get(d) ?? []), kind]);
            } else counts[said]++;
        }
    }
    const shut = dates.length - open.length;
    const facts = [`${plural(open.length, 'day', 'days')}${shut ? `, plus ${shut} already closed` : ''}`];
    if (counts.already) facts.push(`${counts.already === open.length ? 'already' : `${counts.already} already`} on the calendar`);
    if (counts.twice) facts.push(`${counts.twice === open.length ? 'already' : `${counts.twice} already`} added from this file`);
    // SETUP-150: each day added carries the mark of the event it came from.
    const records = eventRecords(e, counts.add, record).map((r) => (mark ? { ...r, fromCalendar: markOf(mark.key, mark.print, r) } : r));
    if (records.some((x) => x.repeatUntil)) facts.push('repeats weekly');
    return {
        key,
        name: e.name?.trim() || 'No name',
        when: dates.length === 1 ? shortDate(dates[0]) : `${shortDate(dates[0])} to ${shortDate(dates[dates.length - 1])}`,
        times: e.startTime ? `${clock(e.startTime)}${e.endTime && e.endTime !== e.startTime ? ` to ${clock(e.endTime)}` : ''}` : '',
        kind,
        time,
        edited: Boolean(edit),
        problem,
        guess: guessWords(kind, time),
        facts: facts.join(' · '),
        adds: counts.add,
        records
    };
}

// ---------- D158: the school's calendar, imported again ----------

/**
 * A short fingerprint of some text (FNV-1a, 32 bits, in base 36): the same everywhere Kvell runs.
 * @param {unknown} text
 * @returns {string}
 */
function fingerprint(text) {
    let h = 0x811c9dc5;
    for (const ch of String(text)) {
        // Each character of a text has a code point.
        h ^= /** @type {number} */ (ch.codePointAt(0));
        h = Math.imul(h, 0x01000193) >>> 0;
    }
    return h.toString(36);
}

/** @type {(name: unknown) => string} */
const normal = (name) => String(name ?? '').trim().replace(/\s+/g, ' ').toLowerCase();

/**
 * SETUP-151: what finds an event again in the next version of the school's file. An iCalendar
 * event's UID (with its RECURRENCE-ID when it is one changed day of a repeat), which a calendar
 * keeps when an event is moved or renamed; else, as a spreadsheet has no UID, its name and first day.
 * Two events of one file with the same key are told apart by their order (importPlan adds "#2").
 * @param {{ uid?: string | null, recurrenceId?: DateText | null, name?: unknown, start: DateText }} e
 * @returns {string}
 */
export function eventKey(e) {
    const raw = e.uid ? `uid:${e.uid}${e.recurrenceId ? `@${e.recurrenceId}` : ''}` : `name:${normal(labelOf(e))}@${e.start}`;
    return raw.length > 200 ? `hash:${fingerprint(raw)}` : raw;
}

/**
 * SETUP-150: the event as the file says it in the school year shown: its name, its days and its times.
 * @param {{ name?: unknown, startTime?: TimeText | null, endTime?: TimeText | null }} e
 * @param {DateText[]} dates
 * @returns {string}
 */
export function eventPrint(e, dates) {
    return fingerprint([normal(e.name), dates.join(','), e.startTime ?? '', e.endTime ?? ''].join('|'));
}

/**
 * SETUP-150: a special day as it is saved, so a change made to it by hand since shows.
 * @param {DayFields} d
 * @returns {string}
 */
export function dayPrint(d) {
    return fingerprint([d.date, d.repeatUntil ?? '', [...(d.skippedDates ?? [])].sort().join(','), d.closed ? 1 : 0, d.openTime ?? '', d.closeTime ?? '',
        (d.label ?? '').trim(), [...(d.roomIds ?? [])].sort().join(','), ...(d.noNewTimeOff ? ['noNewTimeOff'] : [])].join('|'));
}

/**
 * SETUP-150: the mark a day added from a file carries: "1 <the event> <the day> <its key>".
 * @param {string} key
 * @param {string} print
 * @param {DayFields} record
 * @returns {string}
 */
export function markOf(key, print, record) {
    return `1 ${print} ${dayPrint(record)} ${key}`;
}

/**
 * A day's mark read back ({ event, day, key }), or null for a day added by hand.
 * @param {string | null | undefined} mark
 * @returns {Mark | null}
 */
export function readMark(mark) {
    const m = /^1 (\S+) (\S+) (.+)$/.exec(mark ?? '');
    // The pattern's three groups always match when it does.
    return m ? /** @type {Mark} */ ({ event: m[1], day: m[2], key: m[3] }) : null;
}

/**
 * SETUP-155: the events a file added days for in the school year `from` to `to`, one record each
 * (kvellRecords' calendarEvents: { id, name, key, first, last, eventPrint, datesPrint }), so a day of
 * one removed by hand since, or every day of it, shows. Another school year's are its own, never read
 * or changed here, even when the event (one UID) is in both. Map(key -> record).
 * @param {CalendarData | null | undefined} data
 * @param {DateText} from
 * @param {DateText} to
 * @returns {Map<string, Added>}
 */
export function addedIn(data, from, to) {
    /** @type {Map<string, Added>} */
    const out = new Map();
    for (const a of data?.calendarEvents ?? []) {
        if (a.key && a.first && a.last && a.first <= to && a.last >= from && !out.has(a.key)) out.set(a.key, a);
    }
    return out;
}

/** The record of the days an event added, as SETUP-155 keeps it. */
/** @type {(key: string, name: string, print: string, dates: DateText[]) => Added} */
const addedOf = (key, name, print, dates) => ({ key, name, first: dates[0], last: dates[dates.length - 1], eventPrint: print, datesPrint: fingerprint(dates.join(',')) });

/** @type {(keyof Added)[]} */
const SAME_FIELDS = ['key', 'name', 'first', 'last', 'eventPrint', 'datesPrint'];

/**
 * SETUP-155: the saves that bring the school year's records (`was`, Map key -> record) to `next`: an
 * event's record kept, changed or removed by its key, and one made for each event new to the list.
 * Those removed come first, then those changed, then those made, so the door saves each kind together.
 * @param {Map<string, Added>} was
 * @param {Map<string, Added>} next
 * @returns {EventSave[]}
 */
function eventChanges(was, next) {
    /** @type {EventSave[]} */
    const removed = [];
    /** @type {EventSave[]} */
    const changed = [];
    for (const [key, a] of was) {
        const b = next.get(key);
        if (!b) removed.push({ type: 'removeRecord', kind: 'calendarEvent', id: a.id });
        else if (SAME_FIELDS.some((f) => (a[f] ?? null) !== (b[f] ?? null))) changed.push({ type: 'saveRecord', kind: 'calendarEvent', record: { id: a.id, ...pick(b) } });
    }
    /** @type {EventSave[]} */
    const made = [...next].filter(([key]) => !was.has(key)).map(([, b]) => ({ type: 'saveRecord', kind: 'calendarEvent', record: pick(b) }));
    return [...removed, ...changed, ...made];
}

/** @type {(a: Added) => Record<string, unknown>} */
const pick = (a) => Object.fromEntries(SAME_FIELDS.map((f) => [f, a[f] ?? null]));

/**
 * What a day means, as a row chooses it: { kind, time }.
 * @param {SpecialDay} d
 * @returns {Meaning}
 */
function kindOf(d) {
    if (d.closed) return { kind: 'closed', time: null };
    if (d.closeTime) return { kind: 'early', time: d.closeTime };
    if (d.openTime) return { kind: 'late', time: d.openTime };
    return { kind: 'none', time: null };
}

/** "Mon, Dec 21" or "Mon, Dec 21 to Fri, Jan 1". */
/** @type {(dates: DateText[]) => string} */
const whenOf = (dates) => (dates.length === 1 ? shortDate(dates[0]) : `${shortDate(dates[0])} to ${shortDate(dates[dates.length - 1])}`);

/**
 * SETUP-152: the days in the school year shown that came from a calendar file, by the event they came
 * from: { key, prints (the event as the file said it), days, label, dates, first, edited (one was
 * changed or removed by hand since, by its print or its record in `added`, SETUP-155) }. Days added by
 * hand carry no mark and are never here.
 * @param {CalendarData | null | undefined} data
 * @param {DateText} from
 * @param {DateText} to
 * @param {Map<string, Added>} [added]
 * @returns {Map<string, Group>}
 */
export function fileGroups(data, from, to, added = new Map()) {
    /** @type {Map<string, Group>} */
    const groups = new Map();
    for (const d of data?.center?.specialDays ?? []) {
        // Null only for a day added by hand, which has no dates here and is passed over just below.
        const mark = /** @type {Mark} */ (readMark(d.fromCalendar));
        const dates = mark ? specialDayDates(d, from, to) : [];
        if (!dates.length) continue;
        // Its first day is set below, once all its dates are in.
        const g = groups.get(mark.key) ?? /** @type {Group} */ ({ key: mark.key, prints: new Set(), days: /** @type {SpecialDay[]} */ ([]), label: d.label ?? '', dates: /** @type {DateText[]} */ ([]), edited: false });
        g.prints.add(mark.event);
        g.days.push(d);
        g.dates.push(...dates);
        g.edited = g.edited || dayPrint(d) !== mark.day;
        groups.set(mark.key, g);
    }
    for (const g of groups.values()) {
        g.dates = [...new Set(g.dates)].sort();
        g.first = g.dates[0];
        g.days.sort((a, b) => (a.date < b.date ? -1 : 1));
        // A day of it removed by hand: the days left aren't the days it added.
        const was = added.get(g.key);
        if (was && was.datesPrint !== fingerprint(g.dates.join(','))) g.edited = true;
    }
    return groups;
}

const NEARBY_DAYS = 31; // a moved event is found by its name within a month of where it was

/**
 * SETUP-151: each event (`items`: { key, e, dates, mark }) to the days that came from it last time: by
 * its key first; then, for the events and days left (but those in `skip`), by the same name with the
 * nearest first day within a month (an event a spreadsheet moved, or a calendar that gave its events
 * new UIDs). Returns Map(item key -> { group, byName }).
 * @param {Item[]} items
 * @param {Map<string, Group>} groups
 * @param {Set<string>} [skip]
 * @returns {Map<string, { group: Group, byName: boolean }>}
 */
export function matchEvents(items, groups, skip = new Set()) {
    /** @type {Map<string, { group: Group, byName: boolean }>} */
    const matched = new Map();
    /** @type {Set<string>} */
    const taken = new Set();
    for (const it of items) {
        const g = groups.get(it.mark);
        if (g && !taken.has(g.key)) {
            matched.set(it.key, { group: g, byName: false });
            taken.add(g.key);
        }
    }
    /** @type {{ it: Item, g: Group, apart: number, order: number }[]} */
    const pairs = [];
    items.forEach((it, order) => {
        if (matched.has(it.key) || skip.has(it.mark)) return;
        for (const g of groups.values()) {
            if (taken.has(g.key) || normal(g.label) !== normal(labelOf(it.e))) continue;
            const apart = Math.abs(Date.parse(it.dates[0]) - Date.parse(g.first)) / 86400000;
            if (apart <= NEARBY_DAYS) pairs.push({ it, g, apart, order });
        }
    });
    pairs.sort((a, b) => a.apart - b.apart || a.order - b.order);
    for (const { it, g } of pairs) {
        if (matched.has(it.key) || taken.has(g.key)) continue;
        matched.set(it.key, { group: g, byName: true });
        taken.add(g.key);
    }
    return matched;
}

/**
 * A row for days from an event no longer in the file: nothing to add, its days to remove if ticked.
 * @param {Group} g
 * @param {(key: string, yes: boolean) => boolean} tick
 */
function goneRow(g, tick) {
    const key = `gone-${g.days[0].id}`;
    const { kind, time } = kindOf(g.days[0]);
    const ticked = tick(key, false);
    return {
        key,
        group: 'gone',
        name: g.label.trim() || 'No name',
        when: whenOf(g.dates),
        times: '',
        kind,
        time,
        edited: false,
        problem: null,
        guess: guessWords(kind, time),
        facts: [plural(g.dates.length, 'day', 'days'), ...(g.edited ? ['changed here by hand'] : [])].join(' · '),
        adds: [],
        records: [],
        was: '',
        removes: g.days.map((d) => d.id),
        markKey: g.key,
        ticked,
        ready: ticked
    };
}

/**
 * The kind and time a row will have: the admin's change, else where it starts.
 * @param {Edit | undefined} edit
 * @param {Meaning} base
 * @returns {Meaning}
 */
function chosen(edit, base) {
    return { kind: edit?.kind ?? base.kind, time: edit && 'time' in edit ? edit.time : base.time ?? '' };
}

/**
 * SETUP-46 to SETUP-48, SETUP-73: the plan for the events read from a file (`read.events`) in the
 * school year `from` to `to`: a row for each event with a day in it (keyed `ev-<its place in the
 * file>`, the admin's `edits` by those keys), how many events fall outside the year, the warnings for
 * events whose repeats Kvell couldn't read in full, and the file's rows with no date Kvell could read.
 * Each day a row adds carries its event's mark (SETUP-150); `calendarEvents` are the saves that keep the
 * records of the events added from files in this school year as they are to be once the plan is
 * applied (SETUP-155), saved with its days.
 *
 * D158 (SETUP-152): when the year already holds days from a calendar file, or its records say it did
 * (`again`), each row has a `group`: 'new' (an event with no days from the file), 'changed'
 * (the file now says something else: `was` says how its days are, `removes` the days it replaces) or
 * 'gone' (days from an event no longer in the file, within the dates it covers, which only `removes`).
 * Counted, not listed: events unchanged (`unchanged`), new ones that would add nothing as Kvell reads
 * them (`notAdded`), events whose every day was removed by hand that the file hasn't changed
 * (`removedByHand`), and days from events outside the dates the file covers (`outsideFile`). `ticked`
 * says whether a row is to be applied: by the admin's `ticks` (by row key), else new yes but one whose
 * days were removed by hand, changed yes but one changed by hand since or found by its name only,
 * gone no; `ready`, whether Apply takes it. An event whose every day was removed by hand is found by
 * its key, else by its name within a month, as SETUP-151 finds the rest.
 * @param {{ events?: CalendarEvent[], unreadRows?: number[] } | null | undefined} read
 * @param {{ data: CalendarData | null | undefined, from: DateText, to: DateText, edits?: Record<string, Edit>, ticks?: Record<string, unknown> }} options
 */
export function importPlan(read, { data, from, to, edits = {}, ticks = {} }) {
    /** @type {Map<DateText, Kind[]>} */
    const planned = new Map(); // date -> kinds added from this file, so a date isn't added twice
    let outside = 0;
    /** @type {string[]} */
    const unread = [];
    /** @type {Item[]} */
    const items = [];
    /** @type {Map<string, number>} */
    const seen = new Map(); // key -> how many events of the file have it so far
    (read?.events ?? []).forEach((e, i) => {
        const key = `ev-${i}`;
        const { dates, unread: why } = eventDates(e, from, to);
        if (why && dates.length) unread.push(`Only the first day of ${e.name || 'an event'} is listed. Add the rest by hand.`);
        if (!dates.length) {
            outside++;
            return;
        }
        const base = eventKey(e);
        const n = (seen.get(base) ?? 0) + 1;
        seen.set(base, n);
        items.push({ key, e, dates, mark: n > 1 ? `${base}#${n}` : base, print: eventPrint(e, dates) });
    });
    const was = addedIn(data, from, to);
    const added = new Map(was); // as it will be once applied
    const groups = fileGroups(data, from, to, was);
    const out = { outside, unread, unreadRows: read?.unreadRows, again: groups.size > 0 || was.size > 0, unchanged: 0, notAdded: 0, removedByHand: 0, outsideFile: 0 };
    /** @type {(it: Item) => { key: string, print: string }} */
    const markFor = (it) => ({ key: it.mark, print: it.print });
    if (!out.again) {
        // SETUP-154: the first time, as before, each day added now carrying its mark.
        const rows = items.map((it) => ({ ...eventRow(it.key, it.e, it.dates, { data, edit: edits[it.key], planned, mark: markFor(it) }), mark: it.mark, print: it.print, eventName: labelOf(it.e) }));
        for (const r of rows) if (r.adds.length && !r.problem) added.set(r.mark, addedOf(r.mark, r.eventName, r.print, r.adds));
        return { ...out, rows: rows.map(({ mark, print, eventName, ...r }) => r), calendarEvents: eventChanges(was, added) }; // eslint-disable-line no-unused-vars
    }
    // SETUP-152: the dates the file covers in the year; days from an earlier file outside them aren't "gone".
    // With events in the file, each list has a last date.
    const covers = items.length ? [items.map((it) => it.dates[0]).sort()[0], /** @type {DateText} */ (items.map((it) => it.dates[it.dates.length - 1]).sort().at(-1))] : null;
    // Read only once Boolean(covers) has said there are dates.
    /** @type {(date: DateText) => boolean} */
    const within = (date) => Boolean(covers) && date >= /** @type {DateText[]} */ (covers)[0] && date <= /** @type {DateText[]} */ (covers)[1];
    // Events whose every day was removed by hand: a record, with no day left.
    const emptied = new Set([...was.keys()].filter((key) => !groups.has(key)));
    const matched = matchEvents(items, groups, emptied);
    const inFile = new Set(items.map((it) => it.mark));
    const emptiedOf = emptiedFor(items, matched, emptied, inFile, was);
    /** @type {(it: Item, g: Group) => boolean} */
    const same = (it, g) => g.prints.size === 1 && g.prints.has(it.print);
    /** @type {(key: string, yes: boolean) => boolean} */
    const tick = (key, yes) => (key in ticks ? Boolean(ticks[key]) : yes);
    const taken = new Set([...matched.values()].map((m) => m.group));
    const left = [...groups.values()].filter((g) => !taken.has(g)).sort((a, b) => (a.first < b.first ? -1 : 1));
    out.outsideFile = left.filter((g) => !within(g.first)).length;
    const gone = left.filter((g) => within(g.first)).map((g) => goneRow(g, tick));
    // How each event found again starts: its days' kind and time, the admin's choice last time, but a
    // time the file now writes is read again; and whether it is ticked, and can be applied.
    /** @type {Map<string, { g: Group, byName: boolean, was: Meaning, base: Meaning, ticked: boolean, ready: boolean }>} */
    const changing = new Map();
    for (const it of items) {
        const m = matched.get(it.key);
        if (!m || same(it, m.group)) continue;
        const g = m.group;
        const was = kindOf(g.days[0]);
        const guessed = guessEvent(it.e, { openTime: data?.center?.openTime });
        const written = timeInText(String(it.e.name ?? '').toLowerCase()) || it.e.startTime;
        const base = { kind: was.kind, time: guessed.kind === was.kind && guessed.time && written ? guessed.time : was.time };
        const { kind, time } = chosen(edits[it.key], base);
        const ticked = tick(it.key, !g.edited && !m.byName);
        changing.set(it.key, { g, byName: m.byName, was, base, ticked, ready: ticked && !importTimeProblem(kind, time, data) });
    }
    // The days a row Apply takes replaces (a changed event's, or a gone one's) no longer count as already
    // on the calendar for any other event; a changed event's own never do, for its own row.
    const replaced = new Set(gone.filter((r) => r.ready).flatMap((r) => r.removes));
    for (const c of changing.values()) if (c.ready) c.g.days.forEach((d) => replaced.add(d.id));
    /** @type {(ids: Set<Id>) => CalendarData} */
    const without = (ids) => ({ ...data, center: { ...data?.center, specialDays: (data?.center?.specialDays ?? []).filter((d) => !replaced.has(d.id) && !ids.has(d.id)) } });
    const view = without(new Set());
    // An event of the file found again or new: its row, its group, what it replaces, and the mark and print its days carry.
    /** @type {Map<string, AgainRow>} */
    const byKey = new Map();
    // The events found again go first, so their days come before a new event's on the same date.
    for (const it of items) {
        if (!matched.has(it.key)) continue;
        const c = changing.get(it.key);
        if (!c) {
            out.unchanged++;
            continue;
        }
        const { g, was, base, ticked, ready } = c;
        // Not taken by Apply, its days aren't planned, so they don't keep another event's days out.
        const row = eventRow(it.key, it.e, it.dates, { data: without(new Set(g.days.map((d) => d.id))), edit: edits[it.key], planned: ready ? planned : new Map(planned), base, mark: markFor(it) });
        const renamed = normal(g.label) !== normal(labelOf(it.e)) ? `${g.label.trim()}, ` : '';
        const facts = [row.facts, ...(g.edited ? ['changed here by hand'] : []), ...(c.byName ? [`matched by name: ${g.label.trim()}, ${shortDate(g.first)} → ${shortDate(it.dates[0])}?`] : [])];
        byKey.set(it.key, {
            ...row,
            facts: facts.join(' · '),
            group: 'changed',
            was: `Was ${renamed}${whenOf(g.dates)}, ${guessWords(was.kind, was.time)}`,
            removes: g.days.map((d) => d.id),
            markKey: g.key,
            mark: it.mark,
            print: it.print,
            eventName: labelOf(it.e),
            ticked,
            ready
        });
    }
    for (const it of items) {
        if (matched.has(it.key)) continue;
        const removed = emptiedOf.get(it.key);
        const byHand = Boolean(removed);
        // Every day of it removed by hand, and the file hasn't changed it: left alone, counted.
        // Read only when Boolean(removed) has said there is one.
        if (byHand && /** @type {Added} */ (removed).eventPrint === it.print) {
            out.removedByHand++;
            continue;
        }
        const ticked = tick(it.key, !byHand);
        // Which group a new event is in is Kvell's own reading of it, so a row the admin changes stays where it is.
        const plain = eventRow(it.key, it.e, it.dates, { data: view, planned: new Map(planned) });
        const row = eventRow(it.key, it.e, it.dates, { data: view, edit: edits[it.key], planned: ticked ? planned : new Map(planned), mark: markFor(it) });
        if (!plain.adds.length && !plain.problem) {
            out.notAdded++;
            continue;
        }
        const facts = byHand ? `${row.facts} · removed here by hand` : row.facts;
        byKey.set(it.key, { ...row, facts, group: 'new', was: '', removes: [], markKey: removed?.key, mark: it.mark, print: it.print, eventName: labelOf(it.e), ticked, ready: ticked && !row.problem && row.adds.length > 0 });
    }
    // SETUP-155: the records as they will be once applied. One whose days were all removed by hand goes
    // once the file no longer has its event, unless found by its name.
    const foundByName = new Set([...emptiedOf.values()].map((a) => a.key));
    // `emptied` holds keys of `was` only.
    for (const key of emptied) if (!inFile.has(key) && !foundByName.has(key) && within(/** @type {Added} */ (was.get(key)).first)) added.delete(key);
    for (const r of gone) if (r.ready) added.delete(r.markKey);
    for (const r of byKey.values()) {
        if (!r.ready) continue;
        if (r.markKey) added.delete(r.markKey);
        if (r.adds.length) added.set(r.mark, addedOf(r.mark, r.eventName, r.print, r.adds));
    }
    // Boolean leaves only the events with a row.
    const inOrder = /** @type {AgainRow[]} */ (items.map((it) => byKey.get(it.key)).filter(Boolean)).map(({ mark, print, eventName, ...r }) => r); // eslint-disable-line no-unused-vars
    return { ...out, rows: [...inOrder.filter((r) => r.group === 'new'), ...inOrder.filter((r) => r.group === 'changed'), ...gone], calendarEvents: eventChanges(was, added) };
}

/**
 * SETUP-155, SETUP-151: the record of an event whose every day was removed by hand, for each event of
 * the file not found otherwise: by its key, else by the same name with the nearest first day within a
 * month (an event a spreadsheet moved, or given a new UID). Map(item key -> record).
 * @param {Item[]} items
 * @param {Map<string, unknown>} matched
 * @param {Set<string>} emptied
 * @param {Set<string>} inFile
 * @param {Map<string, Added>} was
 * @returns {Map<string, Added>}
 */
function emptiedFor(items, matched, emptied, inFile, was) {
    /** @type {Map<string, Added>} */
    const out = new Map();
    /** @type {Set<string>} */
    const taken = new Set();
    /** @type {{ it: Item, a: Added, apart: number, order: number }[]} */
    const pairs = [];
    // `emptied` holds keys of `was` only.
    items.forEach((it, order) => {
        if (matched.has(it.key)) return;
        if (emptied.has(it.mark)) {
            out.set(it.key, /** @type {Added} */ (was.get(it.mark)));
            taken.add(it.mark);
            return;
        }
        for (const key of emptied) {
            const a = /** @type {Added} */ (was.get(key));
            if (inFile.has(key) || normal(a.name) !== normal(labelOf(it.e))) continue;
            const apart = Math.abs(Date.parse(it.dates[0]) - Date.parse(a.first)) / 86400000;
            if (apart <= NEARBY_DAYS) pairs.push({ it, a, apart, order });
        }
    });
    pairs.sort((x, y) => x.apart - y.apart || x.order - y.order);
    for (const { it, a } of pairs) {
        if (out.has(it.key) || taken.has(a.key)) continue;
        out.set(it.key, a);
        taken.add(a.key);
    }
    return out;
}

/**
 * The name a day from this event is saved under: up to 80 characters, trimmed.
 * @param {{ name?: unknown }} e
 * @returns {string}
 */
function labelOf(e) {
    return clip(String(e.name ?? '').trim(), LABEL_MAX).trim() || 'From the school calendar';
}
