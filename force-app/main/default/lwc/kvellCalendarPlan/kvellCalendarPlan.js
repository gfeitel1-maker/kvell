/**
 * The plan for a school's calendar dropped in on the Calendar (SETUP-43 to SETUP-48, SETUP-73): which
 * of the events read from the file (kvellCalendarFile) become special days, on which days, and why the
 * others don't. Nothing here reads a file or saves anything: the screen shows the plan, the admin
 * checks it, and the records it lists are what "Add N days" sends.
 *
 * Plain JavaScript with no Salesforce code, over the coverage rules and the Calendar's rules.
 */

import { toMinutes, weekdayOf, openWeekdays, specialDaysOn } from 'c/coverageRules';
import { eventDates, guessEvent, plusDays } from 'c/kvellCalendarFile';
import { clock } from 'c/kvellGrid';
import { LABEL_MAX, isDate, minutesOf, clockOf, timeProblem, usualHours } from 'c/kvellCalendarRules';

/** What an event can mean, as the admin chooses it on its row. */
export const KINDS = Object.freeze([
    { value: 'closed', label: 'Closed' },
    { value: 'early', label: 'Early release' },
    { value: 'late', label: 'Opens late' },
    { value: 'none', label: 'Not a closure' }
]);

const shortDate = (date) => new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric' }).format(new Date(`${date}T00:00:00Z`));
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/** "Closed", "Early release at 12:00 PM", "Opens late at 10:00 AM" or "Not a closure", for screen readers and the summary. */
export function guessWords(kind, time) {
    const at = minutesOf(time) !== null ? ` at ${clock(time)}` : '';
    return { closed: 'Closed', early: `Early release${at}`, late: `Opens late${at}`, none: 'Not a closure' }[kind];
}

/** SETUP-47: an early release or late opening needs a time on a 5-minute mark inside the usual hours; null when fine. */
export function importTimeProblem(kind, time, data) {
    if (kind !== 'early' && kind !== 'late') return null;
    if (!time) return kind === 'early' ? 'Choose the time it closes.' : 'Choose the time it opens.';
    const off = timeProblem(time);
    if (off) return off;
    const c = data?.center ?? {};
    // R25: the usual hours of the whole center: the center's, widened to every room's own.
    const { open, close } = usualHours(data);
    const t = toMinutes(time);
    if (t <= open || t >= close) {
        const hours = minutesOf(c.openTime) !== null && minutesOf(c.closeTime) !== null ? ` (${clockOf(open)} to ${clockOf(close)})` : '';
        return `Choose a time inside the usual hours${hours}.`;
    }
    return null;
}

/**
 * SETUP-47: whether a day from the file would be added: 'already' when a special day for the whole
 * center already closes it, has the same name, or already changes the hours as much; 'twice' when an
 * earlier event in this file adds it (`planned`: date to the kinds added); 'before' when it is
 * before the dates Kvell holds (SETUP-13); else 'add'.
 */
export function dayOutcome(date, { kind, time, name }, data, planned) {
    const from = data?.range?.from;
    if (isDate(from) && date < from) return 'before';
    const whole = specialDaysOn(data?.center?.specialDays, date).filter((d) => !(d.roomIds ?? []).length);
    const same = (d) => (d.label ?? '').trim().toLowerCase() === (name ?? '').trim().toLowerCase();
    const t = minutesOf(time);
    if (whole.some((d) => d.closed || same(d)
        || (kind === 'early' && minutesOf(d.closeTime) !== null && minutesOf(d.closeTime) <= t)
        || (kind === 'late' && minutesOf(d.openTime) !== null && minutesOf(d.openTime) >= t))) return 'already';
    const added = planned.get(date) ?? [];
    if (added.includes('closed') || added.includes(kind)) return 'twice';
    return 'add';
}

/**
 * SETUP-73: the special days an event's days become. An event repeating every week becomes one
 * repeat for each weekday it falls on, from its first day added to its last, any week between
 * left out (already on the calendar, added earlier from the file, before the dates held, or
 * skipped by the file) kept as a day taken off; anything else is a special day for each day.
 */
export function eventRecords(e, dates, record) {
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

/**
 * One event's row: its days in the school year (`dates`), what it means (Kvell's guess, or the admin's
 * `edit` { kind, time }), the days it adds (recorded in `planned`, so a later event doesn't add one
 * again), in words, and the records those days save, each a special day for the whole center.
 */
function eventRow(key, e, dates, { data, edit, planned }) {
    const guessed = guessEvent(e, { openTime: data?.center?.openTime });
    const kind = edit?.kind ?? guessed.kind;
    const time = edit && 'time' in edit ? edit.time : guessed.time ?? '';
    const openDays = openWeekdays(data?.center);
    const open = dates.filter((d) => openDays.includes(weekdayOf(d)));
    const problem = importTimeProblem(kind, time, data);
    const counts = { add: [], already: 0, twice: 0, before: 0 };
    const record = { label: e.name?.trim().slice(0, LABEL_MAX) || 'From the school calendar', closed: kind === 'closed', openTime: kind === 'late' ? time : null, closeTime: kind === 'early' ? time : null, roomIds: [] };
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
    const facts = [`${plural(open.length, 'day', 'days')}${shut ? ` (and ${shut} the center is closed anyway)` : ''}`];
    if (counts.already) facts.push(`${counts.already === open.length ? 'already' : `${counts.already} already`} on the calendar`);
    if (counts.twice) facts.push(`${counts.twice === open.length ? 'already' : `${counts.twice} already`} added from this file`);
    if (counts.before) facts.push(`${counts.before} before the dates Kvell holds, left out`);
    const records = eventRecords(e, counts.add, record);
    const weekly = records.filter((x) => x.repeatUntil).length;
    if (weekly) facts.push(weekly === 1 ? 'added as one weekly repeat' : `added as ${weekly} weekly repeats`);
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

/**
 * SETUP-46 to SETUP-48, SETUP-73: the plan for the events read from a file (`read.events`) in the
 * school year `from` to `to`: a row for each event with a day in it (keyed `ev-<its place in the
 * file>`, the admin's `edits` by those keys), how many events fall outside the year, the warnings for
 * events whose repeats Kvell couldn't read in full, and the file's rows with no date Kvell could read.
 */
export function importPlan(read, { data, from, to, edits = {} }) {
    const planned = new Map(); // date -> kinds added from this file, so a date isn't added twice
    const rows = [];
    let outside = 0;
    const unread = [];
    (read?.events ?? []).forEach((e, i) => {
        const key = `ev-${i}`;
        const { dates, unread: why } = eventDates(e, from, to);
        if (why && dates.length) unread.push(`${e.name || 'An event'} ${why}: only its first day is listed. Add the rest by hand.`);
        if (!dates.length) {
            outside++;
            return;
        }
        rows.push(eventRow(key, e, dates, { data, edit: edits[key], planned }));
    });
    return { rows, outside, unread, unreadRows: read?.unreadRows };
}
