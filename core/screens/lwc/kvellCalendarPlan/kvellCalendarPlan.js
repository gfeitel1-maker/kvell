/**
 * The plan for a school's calendar dropped in on the Calendar (SETUP-43 to SETUP-48, SETUP-73): which
 * of the events read from the file (kvellCalendarFile) become special days, on which days, and why the
 * others don't. Nothing here reads a file or saves anything: the screen shows the plan, the admin
 * checks it, and the records it lists are what "Add N days" sends.
 *
 * Plain JavaScript with no Salesforce code, over the coverage rules and the Calendar's rules.
 */

import { toMinutes, weekdayOf, openWeekdays, specialDaysOn, specialDayDates } from 'c/coverageRules';
import { eventDates, guessEvent, plusDays, timeInText } from 'c/kvellCalendarFile';
import { LABEL_MAX, minutesOf, timeProblem, usualHours } from 'c/kvellCalendarRules';
import { clock, shortDate } from 'c/kvellDateTime';

/** What an event can mean, as the admin chooses it on its row. */
export const KINDS = Object.freeze([
    { value: 'closed', label: 'Closed' },
    { value: 'early', label: 'Early release' },
    { value: 'late', label: 'Opens late' },
    { value: 'none', label: 'Not a closure' }
]);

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
        const hours = minutesOf(c.openTime) !== null && minutesOf(c.closeTime) !== null ? ` (${clock(open)} to ${clock(close)})` : '';
        return `Choose a time inside the usual hours${hours}.`;
    }
    return null;
}

/**
 * SETUP-47: whether a day from the file would be added: 'already' when a special day for the whole
 * center already closes it, has the same name, or already changes the hours as much; 'twice' when an
 * earlier event in this file adds it (`planned`: date to the kinds added); else 'add'.
 */
export function dayOutcome(date, { kind, time, name }, data, planned) {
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
 * left out (already on the calendar, added earlier from the file, or skipped by the
 * file) kept as a day taken off; anything else is a special day for each day.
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
function eventRow(key, e, dates, { data, edit, planned, base, mark }) {
    // D158: an event changed in the file starts from what its days on the calendar are (`base`).
    const guessed = base ?? guessEvent(e, { openTime: data?.center?.openTime });
    const kind = edit?.kind ?? guessed.kind;
    const time = edit && 'time' in edit ? edit.time : guessed.time ?? '';
    const openDays = openWeekdays(data?.center);
    const open = dates.filter((d) => openDays.includes(weekdayOf(d)));
    const problem = importTimeProblem(kind, time, data);
    const counts = { add: [], already: 0, twice: 0 };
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

/** A short fingerprint of some text (FNV-1a, 32 bits, in base 36): the same everywhere Kvell runs. */
function fingerprint(text) {
    let h = 0x811c9dc5;
    for (const ch of String(text)) {
        h ^= ch.codePointAt(0);
        h = Math.imul(h, 0x01000193) >>> 0;
    }
    return h.toString(36);
}

const normal = (name) => String(name ?? '').trim().replace(/\s+/g, ' ').toLowerCase();

/**
 * SETUP-151: what finds an event again in the next version of the school's file. An iCalendar
 * event's UID (with its RECURRENCE-ID when it is one changed day of a repeat), which a calendar
 * keeps when an event is moved or renamed; else, as a spreadsheet has no UID, its name and first day.
 */
export function eventKey(e) {
    const raw = e.uid ? `uid:${e.uid}${e.recurrenceId ? `@${e.recurrenceId}` : ''}` : `name:${normal(labelOf(e))}@${e.start}`;
    return raw.length > 200 ? `hash:${fingerprint(raw)}` : raw;
}

/** SETUP-150: the event as the file says it in the school year shown: its name, its days and its times. */
export function eventPrint(e, dates) {
    return fingerprint([normal(e.name), dates.join(','), e.startTime ?? '', e.endTime ?? ''].join('|'));
}

/** SETUP-150: a special day as it is saved, so a change made to it by hand since shows. */
export function dayPrint(d) {
    return fingerprint([d.date, d.repeatUntil ?? '', [...(d.skippedDates ?? [])].sort().join(','), d.closed ? 1 : 0, d.openTime ?? '', d.closeTime ?? '',
        (d.label ?? '').trim(), [...(d.roomIds ?? [])].sort().join(',')].join('|'));
}

/** SETUP-150: the mark a day added from a file carries: "1 <the event> <the day> <its key>". */
export function markOf(key, print, record) {
    return `1 ${print} ${dayPrint(record)} ${key}`;
}

/** A day's mark read back ({ event, day, key }), or null for a day added by hand. */
export function readMark(mark) {
    const m = /^1 (\S+) (\S+) (.+)$/.exec(mark ?? '');
    return m ? { event: m[1], day: m[2], key: m[3] } : null;
}

/** What a day means, as a row chooses it: { kind, time }. */
function kindOf(d) {
    if (d.closed) return { kind: 'closed', time: null };
    if (d.closeTime) return { kind: 'early', time: d.closeTime };
    if (d.openTime) return { kind: 'late', time: d.openTime };
    return { kind: 'none', time: null };
}

/** "Mon, Dec 21" or "Mon, Dec 21 to Fri, Jan 1". */
const whenOf = (dates) => (dates.length === 1 ? shortDate(dates[0]) : `${shortDate(dates[0])} to ${shortDate(dates[dates.length - 1])}`);

/**
 * SETUP-152: the days in the school year shown that came from a calendar file, by the event they came
 * from: { key, prints (the event as the file said it), days, label, dates, first, edited (one was
 * changed by hand since) }. Days added by hand carry no mark and are never here.
 */
export function fileGroups(data, from, to) {
    const groups = new Map();
    for (const d of data?.center?.specialDays ?? []) {
        const mark = readMark(d.fromCalendar);
        const dates = mark ? specialDayDates(d, from, to) : [];
        if (!dates.length) continue;
        const g = groups.get(mark.key) ?? { key: mark.key, prints: new Set(), days: [], label: d.label ?? '', dates: [], edited: false };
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
    }
    return groups;
}

const NEARBY_DAYS = 31; // a moved event is found by its name within a month of where it was

/**
 * SETUP-151: each event (`items`: { key, e, dates, mark }) to the days that came from it last time: by
 * its key first; then, for the events and days left, by the same name with the nearest first day
 * within a month (an event a spreadsheet moved, or a calendar that gave its events new UIDs).
 * Returns Map(item key -> group).
 */
export function matchEvents(items, groups) {
    const matched = new Map();
    const taken = new Set();
    for (const it of items) {
        const g = groups.get(it.mark);
        if (g && !taken.has(g.key)) {
            matched.set(it.key, g);
            taken.add(g.key);
        }
    }
    const pairs = [];
    items.forEach((it, order) => {
        if (matched.has(it.key)) return;
        for (const g of groups.values()) {
            if (taken.has(g.key) || normal(g.label) !== normal(labelOf(it.e))) continue;
            const apart = Math.abs(Date.parse(it.dates[0]) - Date.parse(g.first)) / 86400000;
            if (apart <= NEARBY_DAYS) pairs.push({ it, g, apart, order });
        }
    });
    pairs.sort((a, b) => a.apart - b.apart || a.order - b.order);
    for (const { it, g } of pairs) {
        if (matched.has(it.key) || taken.has(g.key)) continue;
        matched.set(it.key, g);
        taken.add(g.key);
    }
    return matched;
}

/** A row for days from an event no longer in the file: nothing to add, its days to remove if ticked. */
function goneRow(g, tick) {
    const key = `gone-${g.days[0].id}`;
    const { kind, time } = kindOf(g.days[0]);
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
        ticked: tick(key, false)
    };
}

/**
 * SETUP-46 to SETUP-48, SETUP-73: the plan for the events read from a file (`read.events`) in the
 * school year `from` to `to`: a row for each event with a day in it (keyed `ev-<its place in the
 * file>`, the admin's `edits` by those keys), how many events fall outside the year, the warnings for
 * events whose repeats Kvell couldn't read in full, and the file's rows with no date Kvell could read.
 * Each day a row adds carries its event's mark (SETUP-150).
 *
 * D158 (SETUP-152): when the year already holds days from a calendar file (`again`), each row has a
 * `group`: 'new' (an event with no days from the file yet), 'changed' (the file now says something
 * else: `was` says how its days are, `removes` the days it replaces) or 'gone' (days from an event no
 * longer in the file, which only `removes`); events unchanged are counted (`unchanged`), and so are new
 * ones that would add nothing as Kvell reads them (`notAdded`). `ticked` says whether a row is to be
 * applied: by the admin's `ticks` (by row key), else new yes, changed yes unless one of its days was
 * changed by hand, gone no.
 */
export function importPlan(read, { data, from, to, edits = {}, ticks = {} }) {
    const planned = new Map(); // date -> kinds added from this file, so a date isn't added twice
    let outside = 0;
    const unread = [];
    const items = [];
    (read?.events ?? []).forEach((e, i) => {
        const key = `ev-${i}`;
        const { dates, unread: why } = eventDates(e, from, to);
        if (why && dates.length) unread.push(`Only the first day of ${e.name || 'an event'} is listed. Add the rest by hand.`);
        if (!dates.length) {
            outside++;
            return;
        }
        items.push({ key, e, dates, mark: eventKey(e), print: eventPrint(e, dates) });
    });
    const groups = fileGroups(data, from, to);
    const out = { outside, unread, unreadRows: read?.unreadRows, again: groups.size > 0, unchanged: 0, notAdded: 0 };
    const markFor = (it) => ({ key: it.mark, print: it.print });
    if (!out.again) {
        // SETUP-154: the first time, as before, each day added now carrying its mark.
        return { ...out, rows: items.map((it) => eventRow(it.key, it.e, it.dates, { data, edit: edits[it.key], planned, mark: markFor(it) })) };
    }
    const matched = matchEvents(items, groups);
    const same = (it, g) => g.prints.size === 1 && g.prints.has(it.print);
    const tick = (key, yes) => (key in ticks ? Boolean(ticks[key]) : yes);
    const taken = new Set(matched.values());
    const gone = [...groups.values()].filter((g) => !taken.has(g)).sort((a, b) => (a.first < b.first ? -1 : 1)).map((g) => goneRow(g, tick));
    // The days a ticked row replaces (a changed event's, or a gone one's) no longer count as already on
    // the calendar for any other event; a changed event's own never do, for its own row.
    const changes = (it) => (matched.get(it.key) && !same(it, matched.get(it.key)) ? matched.get(it.key) : null);
    const replaced = new Set(gone.filter((r) => r.ticked).flatMap((r) => r.removes));
    for (const it of items) if (changes(it) && tick(it.key, !changes(it).edited)) changes(it).days.forEach((d) => replaced.add(d.id));
    const without = (ids) => ({ ...data, center: { ...data?.center, specialDays: (data?.center?.specialDays ?? []).filter((d) => !replaced.has(d.id) && !ids.has(d.id)) } });
    const view = without(new Set());
    const byKey = new Map();
    // The events found again go first, so their days come before a new event's on the same date.
    for (const it of items) {
        const g = matched.get(it.key);
        if (!g) continue;
        if (same(it, g)) {
            out.unchanged++;
            continue;
        }
        const ticked = tick(it.key, !g.edited);
        const was = kindOf(g.days[0]);
        const guessed = guessEvent(it.e, { openTime: data?.center?.openTime });
        // The admin's choice from last time stands, but a time the file now writes is read again.
        const written = timeInText(String(it.e.name ?? '').toLowerCase()) || it.e.startTime;
        const base = { kind: was.kind, time: guessed.kind === was.kind && guessed.time && written ? guessed.time : was.time };
        // Unticked, its days aren't planned, so they don't keep another event's days out.
        const own = { data: without(new Set(g.days.map((d) => d.id))), edit: edits[it.key], planned: ticked ? planned : new Map(planned), base, mark: markFor(it) };
        const row = eventRow(it.key, it.e, it.dates, own);
        const renamed = normal(g.label) !== normal(labelOf(it.e)) ? `${g.label.trim()}, ` : '';
        byKey.set(it.key, {
            ...row,
            facts: g.edited ? `${row.facts} · changed here by hand` : row.facts,
            group: 'changed',
            was: `Was ${renamed}${whenOf(g.dates)}, ${guessWords(was.kind, was.time)}`,
            removes: g.days.map((d) => d.id),
            ticked
        });
    }
    for (const it of items) {
        if (matched.has(it.key)) continue;
        // Which group a new event is in is Kvell's own reading of it, so a row the admin changes stays where it is.
        const plain = eventRow(it.key, it.e, it.dates, { data: view, planned: new Map(planned) });
        const ticked = tick(it.key, true);
        const row = eventRow(it.key, it.e, it.dates, { data: view, edit: edits[it.key], planned: ticked ? planned : new Map(planned), mark: markFor(it) });
        if (!plain.adds.length && !plain.problem) {
            out.notAdded++;
            continue;
        }
        byKey.set(it.key, { ...row, group: 'new', was: '', removes: [], ticked });
    }
    const inOrder = items.map((it) => byKey.get(it.key)).filter(Boolean);
    return { ...out, rows: [...inOrder.filter((r) => r.group === 'new'), ...inOrder.filter((r) => r.group === 'changed'), ...gone] };
}

/** The name a day from this event is saved under. */
function labelOf(e) {
    return e.name?.trim().slice(0, LABEL_MAX) || 'From the school calendar';
}
