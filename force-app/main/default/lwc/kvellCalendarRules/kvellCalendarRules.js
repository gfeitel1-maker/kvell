/**
 * The Calendar's rules: what a special day (D51, R11, R23 to R25) and a special program (D106, R27)
 * may be before they are saved, and how they are said and sent. Setup and the Calendar both check
 * with these, so a day refused on one is refused on the other in the same words (SETUP-6, SETUP-13,
 * D109); the special-day editor (kvellSpecialDayEditor) is their one screen.
 *
 * Plain JavaScript with no Salesforce code, over the coverage rules and Kvell's words, so the
 * Windows version can reuse it unchanged.
 */

import { checkTimes, toMinutes, weekdayOf, openWeekdays, specialDaysOn, specialDayDates, programDayDates, programDayOccurs } from 'c/coverageRules';
import { word, Word, aWord } from 'c/kvellWords';
import { nameOf } from 'c/coveragePlaces';
import { clock, spoken } from 'c/kvellGrid';

export const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
export const LABEL_MAX = 80; // a special day's Name holds 80 characters
const COUNT_MAX = 999;

const pad = (n) => String(n).padStart(2, '0');

// ---------- dates, times and names ----------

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

/** A date as Kvell writes it everywhere ("Mon, Dec 7"), with the year only when it isn't `today`'s year (U11). */
export function shortDate(date, today) {
    const year = typeof today === 'string' && today.slice(0, 4) === date.slice(0, 4) ? undefined : 'numeric';
    return new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric', year }).format(new Date(`${date}T00:00:00Z`));
}

/** Minutes after midnight as a clock time: "1:00 PM". */
export function clockOf(minutes) {
    return clock(`${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`);
}

/** One time field: blank (a browser blanks a half-typed time) or off the 5-minute marks, in words; null when fine. */
export function timeProblem(time) {
    const refused = checkTimes(time, '24:00');
    if (refused === 'notOnFiveMinutes') return 'Use a time on a 5-minute mark, such as 7:30 or 7:35.';
    return refused ? 'Enter a time.' : null;
}

/** "Fri, Dec 11, 2026": a date with its weekday and year. */
export function longDate(date) {
    return new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }).format(new Date(`${date}T00:00:00Z`));
}

/** "Pre-K 6", "Pre-K 6 and Pre-K 7", "Infants, Pre-K 6 and Pre-K 7". */
export function nameList(names) {
    return names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0];
}

/** A room's name as screens show it. */
function roomNameIn(data, id) {
    return nameOf((data?.rooms ?? []).find((r) => r.id === id));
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

// ---------- special days: how they are said (D104) ----------

/** The editor's choice to close for the day (D104: never "Closed day: closed all day"). */
export function closedLabel() {
    return 'Closed all day';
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

// ---------- repeats (R23, SETUP-70) ----------

/** Whether a special day (or a program's placed day) repeats weekly (R23): a last date after its first. */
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

// ---------- special days: the checks Setup and the Calendar share (SETUP-6, SETUP-13, R11, D51) ----------

const named = (x) => x.label?.trim() || 'another special day';
const sentence = (text) => `${text.charAt(0).toUpperCase()}${text.slice(1)}: a special day must change something.`;

/** "Snow already closes", or "Snow and Early close already close": the special days named, with the verb to match. */
function already(days, one, many) {
    const names = days.map(named);
    return names.length === 1 ? `${names[0]} already ${one}` : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]} already ${many}`;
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
export function alreadyClosed(d, data, others, words) {
    const day = weekdayOf(d.date);
    if (!openWeekdays(data.center).includes(day)) {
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
export function alreadyShortened(d, data, others, words) {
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
export function specialTimeProblems(d, data) {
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
 * closeTime, change, rooms, repeatUntil); empty when it can be saved (SETUP-6, SETUP-13). `others`
 * are the other special days on its date (with any sent and not yet in the records).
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

/**
 * SETUP-6, SETUP-7 (D109): the other special days a draft is checked against: those in the records
 * and those `sent` and not yet in them (so a day sent, its editor closed, and entered again is
 * refused rather than made twice), each repeat on every day it applies (R23); never itself.
 */
export function otherSpecialDays(draft, data, sent = []) {
    return specialDaysOn([...(data?.center?.specialDays ?? []), ...sent], draft.date).filter((x) => x.id !== draft.id);
}

/**
 * The new special days a screen has sent and the records don't hold yet, from its saves waiting for
 * an answer (`pending`: { key: { change, matches(data) } }), each given a stand-in id. A save of an
 * existing day is left out: it is already in the records.
 */
export function sentSpecialDays(pending, data) {
    const out = [];
    for (const [key, p] of Object.entries(pending ?? {})) {
        if (!p?.change || p.matches?.(data ?? {})) continue;
        const changes = p.change.type === 'saveRecords' ? p.change.changes ?? [] : [p.change];
        changes.forEach((c, i) => {
            if (c.type === 'saveRecord' && c.kind === 'specialDay' && c.record && !c.record.id) out.push({ ...c.record, id: `sent:${key}:${i}` });
        });
    }
    return out;
}

/** A special day's editor draft: from the day held, or a new one on `date` (blank for none), closed all day for the whole center. */
export function specialDayDraft(held, date = '') {
    if (!held) return { date, label: '', closed: true, openTime: '', closeTime: '', roomIds: [], repeats: false, repeatUntil: '' };
    return {
        id: held.id,
        original: held.label?.trim() || 'Special day',
        date: held.date ?? '',
        label: held.label ?? '',
        closed: Boolean(held.closed),
        openTime: held.openTime ?? '',
        closeTime: held.closeTime ?? '',
        roomIds: [...(held.roomIds ?? [])],
        repeats: repeats(held),
        repeatUntil: held.repeatUntil ?? ''
    };
}

/** What a special day's draft holds, to tell whether anything in it was changed. */
export function specialDaySnapshot(d) {
    return JSON.stringify([d.date, d.label, d.closed, d.openTime, d.closeTime, [...(d.roomIds ?? [])].sort(), d.repeats, d.repeatUntil]);
}

/**
 * SETUP-93: a draft as a screen opens the editor on it: with the screen's `token`, and what it held
 * when it opened (`opened`), kept with the draft by the screen, so the editor still knows what was
 * changed when it is drawn again (Setup draws it afresh after another section was open).
 */
export function openedDraft(draft, token) {
    return { ...draft, token, opened: specialDaySnapshot(draft) };
}

/** SETUP-5, SETUP-70: the record a special day's draft saves; `held` is the day as the records hold it, if any. */
export function specialDayRecord(draft, held) {
    const record = {
        date: draft.date,
        label: draft.label.trim(),
        closed: draft.closed,
        openTime: draft.closed ? null : draft.openTime || null,
        closeTime: draft.closed ? null : draft.closeTime || null,
        roomIds: draft.roomIds,
        ...repeatFields(draft, held)
    };
    if (draft.id) record.id = draft.id;
    return record;
}

// ---------- special programs (D106): set up once on the Calendar, then placed on days ----------

const isWhole = (v) => /^\d+$/.test(String(v ?? '').trim()) && Number(v) >= 1 && Number(v) <= COUNT_MAX;

/** The hours a program's day runs: its own, each blank one the program's usual time (R27). */
export function placedHours(day, program) {
    return { start: day?.start || program?.start || '', end: day?.end || program?.end || '' };
}

/**
 * SETUP-83: everything wrong with a special program before it is saved, in words, by field: name,
 * where (a room or a place, never both), roomId, place, start, end (its usual hours), who (an age
 * group with how many children, or how many staff it needs, never both), ageGroupId, childCount,
 * staffNeeded. Empty when it can be saved.
 */
export function programProblems(d, { data, words }) {
    const errors = {};
    const name = (d.name ?? '').trim();
    if (!name) errors.name = 'Give it a name, such as Saturday Family Gym.';
    else if (name.length > LABEL_MAX) errors.name = `Use ${LABEL_MAX} characters or fewer.`;
    else if ((data?.programs ?? []).some((p) => p.id !== d.id && nameOf(p).toLowerCase() === name.toLowerCase())) {
        errors.name = `There is already ${aWord('program', words)} called ${name}.`;
    }
    if (d.where === 'room') {
        const room = (data?.rooms ?? []).find((r) => r.id === d.roomId);
        if (!room) errors.roomId = `Choose ${aWord('room', words)}.`;
        else if (room.active === false) errors.roomId = `${roomNameIn(data, room.id)} is no longer in use: choose another.`;
    } else if (d.where === 'place') {
        const place = (d.place ?? '').trim();
        if (!place) errors.place = 'Type where it is, such as Gym.';
        else if (place.length > LABEL_MAX) errors.place = `Use ${LABEL_MAX} characters or fewer.`;
    } else errors.where = `Choose ${aWord('room', words)} or another place.`;
    for (const field of ['start', 'end']) {
        if (!d[field]) errors[field] = field === 'start' ? 'Enter when it usually starts.' : 'Enter when it usually ends.';
        else {
            const problem = timeProblem(d[field]);
            if (problem) errors[field] = problem;
        }
    }
    if (!errors.start && !errors.end && toMinutes(d.end) <= toMinutes(d.start)) errors.end = 'It must end after it starts.';
    if (d.who === 'group') {
        const group = (data?.ageGroups ?? []).find((g) => g.id === d.ageGroupId);
        if (!group) errors.ageGroupId = 'Choose an age group.';
        if (!isWhole(d.childCount)) errors.childCount = `Enter how many children, a whole number from 1 to ${COUNT_MAX}.`;
    } else if (d.who === 'staff') {
        if (!isWhole(d.staffNeeded)) errors.staffNeeded = `Enter how many staff it needs, a whole number from 1 to ${COUNT_MAX}.`;
    } else errors.who = 'Choose an age group with how many children, or how many staff it needs.';
    return errors;
}

/** SETUP-84: the record a program's draft saves: exactly one of room or place, and of age group (with children) or staff. */
export function programRecord(d) {
    const record = {
        name: d.name.trim(),
        active: d.active !== false,
        roomId: d.where === 'room' ? d.roomId : null,
        place: d.where === 'place' ? d.place.trim() : null,
        start: d.start,
        end: d.end,
        ageGroupId: d.who === 'group' ? d.ageGroupId : null,
        childCount: d.who === 'group' ? Number(d.childCount) : null,
        staffNeeded: d.who === 'staff' ? Number(d.staffNeeded) : null
    };
    if (d.id) record.id = d.id;
    return record;
}

/**
 * SETUP-87: everything wrong with placing a program on a day, in words, by field: programId, date,
 * start, end, repeatUntil. Blank times are the program's usual ones; it can't be placed on a date
 * before the records held, nor on a date that program already runs (its other days, repeats included).
 */
export function placementProblems(d, { data, words }) {
    const errors = {};
    const program = (data?.programs ?? []).find((p) => p.id === d.programId);
    if (!program) errors.programId = `Choose ${aWord('program', words)}.`;
    if (!isDate(d.date)) errors.date = 'Choose a date.';
    else {
        const from = data?.range?.from;
        if (isDate(from) && d.date < from) errors.date = `Kvell holds days from ${longDate(from)} on: choose that date or a later one.`;
    }
    for (const field of ['start', 'end']) {
        const problem = d[field] ? timeProblem(d[field]) : null;
        if (problem) errors[field] = problem;
    }
    if (program && !errors.start && !errors.end) {
        const { start, end } = placedHours(d, program);
        if (minutesOf(start) !== null && minutesOf(end) !== null && toMinutes(end) <= toMinutes(start)) {
            errors[d.end ? 'end' : 'start'] = d.start && d.end ? 'It must end after it starts.' : `It must end after it starts: it usually runs ${spoken(program.start, program.end)}.`;
        }
    }
    if (d.repeats && !isDate(d.repeatUntil)) errors.repeatUntil = 'Choose the last day it repeats.';
    else if (d.repeats && isDate(d.date) && d.repeatUntil <= d.date) errors.repeatUntil = `Choose a day after ${longDate(d.date)}.`;
    if (program && !errors.date && !errors.repeatUntil) {
        const mine = programDayDates({ date: d.date, repeatUntil: d.repeats ? d.repeatUntil : null, skippedDates: d.skippedDates ?? [] }, d.date, d.repeats ? d.repeatUntil : d.date);
        const others = (data?.programDays ?? []).filter((x) => x.programId === d.programId && x.id !== d.id);
        const clash = mine.find((date) => others.some((x) => programDayOccurs(x, date)));
        if (clash) errors.date = `${nameOf(program)} is already on ${longDate(clash)}.`;
    }
    return errors;
}

