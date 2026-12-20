// @ts-check
/** @import { Records, Center, Room, Id, DateText, TimeText, SpecialDay, Program, ProgramDay } from 'kvell/types' */
/** @import { CenterWords } from 'c/kvellWords' */
/** @import { ProgramDraft, SentProgram } from '../kvellSchoolYear/programs' */
/** @import { PlacingDraft } from '../kvellSchoolYear/placing' */
/**
 * The Calendar's rules: what a special day (D51, R11, R23 to R25) and a special program (D106, R27)
 * may be before they are saved, and how they are said and sent. Setup and the Calendar both check
 * with these, so a day refused on one is refused on the other in the same words (SETUP-6, SETUP-13,
 * D109); the special-day editor (kvellSpecialDayEditor) is their one screen.
 *
 * Plain JavaScript with no Salesforce code, over the coverage rules and Kvell's words, so the
 * Windows version can reuse it unchanged.
 *
 * Types: written as comments the TypeScript checker reads (`npm run types`), from core/types/kvell.d.ts.
 * @typedef {{ id?: Id, original?: string, date: DateText | '', label: string, closed: boolean, openTime: TimeText | '', closeTime: TimeText | '', roomIds: Id[], repeats: boolean, repeatUntil: DateText | '', noNewTimeOff?: boolean, usual?: boolean, token?: unknown, opened?: string }} SpecialDayDraft a special day as its editor holds it (specialDayDraft), with the screen's token and what it held when opened (openedDraft)
 * @typedef {Omit<SpecialDay, 'id'> & { id?: Id }} SpecialDayRecord a special day's record as a save sends it (specialDayRecord): a new one has no id yet
 * @typedef {{ date?: string, label?: string, openTime?: string, closeTime?: string, change?: string, rooms?: string, repeatUntil?: string }} SpecialDayErrors a special day's errors, by field
 * @typedef {{ name?: string, where?: string, roomId?: string, place?: string, start?: string, end?: string, who?: string, ageGroupId?: string, childCount?: string, staffNeeded?: string }} ProgramErrors a program's errors, by field
 * @typedef {{ programId?: string, date?: string, start?: string, end?: string, repeatUntil?: string }} PlacementErrors a placing's errors, by field
 * @typedef {{ open: number, close: number }} Minutes opening and closing, in minutes after midnight
 * @typedef {{ type?: string, kind?: string, record?: { id?: Id, [field: string]: unknown }, changes?: SentChange[] }} SentChange a change a screen sent, as sentSpecialDays reads it
 * @typedef {{ change?: SentChange, matches?: (data: Records) => boolean }} Pending a save waiting for its answer
 */

import { openWeekdays, specialDaysOn, specialDayDates, programDayDates, programDayOccurs } from 'c/kvellRules';
import { word, Word, aWord } from 'c/kvellWords';
import { nameOf } from 'c/coveragePlaces';
import { spoken } from 'c/kvellGrid';
import { clock, isDate, shortDateYear, oneTimeWords, toMinutes, weekdayOf } from 'c/kvellDateTime';
import { lengthOf } from 'c/kvellFieldErrors';

export const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
export const LABEL_MAX = 80; // a special day's Name holds 80 characters
const COUNT_MAX = 999;

// ---------- dates, times and names ----------

/**
 * Minutes after midnight, or null for a blank or broken time.
 * @param {TimeText | null | undefined} time
 * @returns {number | null}
 */
export function minutesOf(time) {
    try {
        // On purpose: a blank, missing or broken time throws, and is caught below (the cast).
        return toMinutes(/** @type {TimeText} */ (time));
    } catch {
        return null;
    }
}

/**
 * One time field: blank (a browser blanks a half-typed time), unreadable or off the 5-minute marks, in words (kvellDateTime's timeWords); null when fine.
 * @param {TimeText | null | undefined} time
 * @returns {string | null}
 */
export function timeProblem(time) {
    return time ? oneTimeWords(time) : 'Enter a time.';
}

/**
 * "Pre-K 6", "Pre-K 6 and Pre-K 7", "Infants, Pre-K 6 and Pre-K 7"; nothing for an empty list.
 * @param {string[]} names
 * @returns {string | undefined}
 */
export function nameList(names) {
    return names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0];
}

/**
 * A room's name as screens show it.
 * @param {Records | null | undefined} data
 * @param {Id} id
 * @returns {string}
 */
function roomNameIn(data, id) {
    return nameOf((data?.rooms ?? []).find((r) => r.id === id));
}

/**
 * R24, R25: the usual hours a special day narrows, in minutes: for chosen rooms, the widest of their
 * own (a room with none has the center's); for the whole center, the center's widened to every
 * active room's. `roomIds` empty means the whole center.
 * @param {Records | null | undefined} data
 * @param {readonly Id[]} [roomIds]
 * @returns {Minutes}
 */
export function usualHours(data, roomIds = []) {
    /** @type {Center} */
    const center = data?.center ?? {};
    const centerHours = { open: minutesOf(center.openTime) ?? 0, close: minutesOf(center.closeTime) ?? 24 * 60 };
    /** @type {(room: Room) => Minutes} */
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
 * A day that takes no new time off (R47) says so: "No new time off", or after its hours.
 * @param {Pick<SpecialDay, 'closed' | 'openTime' | 'closeTime' | 'noNewTimeOff'>} d
 * @param {CenterWords | undefined} words
 * @param {string[]} [roomNames]
 * @returns {string}
 */
export function specialDayWords(d, words, roomNames = []) {
    const said = hoursWords(d, words, roomNames);
    // A whole-center closed day takes no requests anyway; rooms closed still say it.
    if (!d.noNewTimeOff || (d.closed && !roomNames.length)) return said;
    return said === 'Changes nothing' ? `No new ${word('timeOff', words)}` : `${said}; no new ${word('timeOff', words)}`;
}

/**
 * @param {Pick<SpecialDay, 'closed' | 'openTime' | 'closeTime'>} d
 * @param {CenterWords | undefined} words
 * @param {string[]} roomNames
 * @returns {string}
 */
function hoursWords(d, words, roomNames) {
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
 * @param {Pick<SpecialDay, 'label' | 'closed' | 'openTime' | 'closeTime' | 'noNewTimeOff'>} d
 * @param {CenterWords | undefined} words
 * @param {string[]} [roomNames]
 * @returns {string}
 */
export function specialDayLine(d, words, roomNames = []) {
    const label = d.label?.trim() || 'Special day';
    return `${label}${roomNames.length ? ':' : ' ·'} ${specialDayWords(d, words, roomNames)}`;
}

// ---------- repeats (R23, SETUP-70) ----------

/**
 * Whether a special day (or a program's placed day) repeats weekly (R23): a last date after its first.
 * @param {{ date?: DateText | null, repeatUntil?: DateText | null } | null | undefined} d
 * @returns {boolean}
 */
export function repeats(d) {
    // isDate has just said the day is there with both dates (the casts).
    return isDate(d?.date) && isDate(d?.repeatUntil) && /** @type {{ date: DateText, repeatUntil: DateText }} */ (d).repeatUntil > /** @type {{ date: DateText, repeatUntil: DateText }} */ (d).date;
}

/**
 * SETUP-70: how a repeat is said: "every Friday until Jun 18, 2027", with how many days were taken
 * off it ("(2 days taken off)"). Empty for a special day that doesn't repeat.
 * @param {SpecialDay | ProgramDay} d
 * @returns {string}
 */
export function repeatWords(d) {
    if (!repeats(d)) return '';
    // repeats() has just said its last date is a date (the cast).
    const off = (d.skippedDates ?? []).filter((x) => specialDayDates({ ...d, skippedDates: [] }, d.date, /** @type {DateText} */ (d.repeatUntil)).includes(x)).length;
    return `every ${WEEKDAYS[weekdayOf(d.date) - 1]} until ${shortDateYear(d.repeatUntil)}${off ? ` (${off === 1 ? '1 day' : `${off} days`} taken off)` : ''}`;
}

/**
 * SETUP-70: what a save sends about repeating: the last day when it repeats; when one that repeated
 * (or had days taken off) no longer does, no last day and no days taken off; nothing otherwise.
 * @param {{ repeats: boolean, repeatUntil: DateText | '' }} draft
 * @param {{ repeatUntil?: DateText | null, skippedDates?: DateText[] } | null | undefined} [held]
 * @returns {{ repeatUntil?: DateText | null, skippedDates?: DateText[] }}
 */
export function repeatFields(draft, held) {
    if (draft.repeats) return { repeatUntil: draft.repeatUntil };
    if (held && (held.repeatUntil || (held.skippedDates ?? []).length)) return { repeatUntil: null, skippedDates: [] };
    return {};
}

/**
 * "Repeats every Friday", for the repeat choice; "Repeats every week" with no date yet (SETUP-70).
 * @param {DateText | ''} date
 * @returns {string}
 */
export function repeatChoice(date) {
    return isDate(date) ? `Repeats every ${WEEKDAYS[weekdayOf(date) - 1]}` : 'Repeats every week';
}

// ---------- special days: the checks Setup and the Calendar share (SETUP-6, SETUP-13, R11, D51) ----------

/** @type {(x: { label?: string }) => string} */
const named = (x) => x.label?.trim() || 'another special day';
/** @type {(text: string) => string} */
const sentence = (text) => `${text.charAt(0).toUpperCase()}${text.slice(1)}.`;

/**
 * "Snow already closes", or "Snow and Early close already close": the special days named, with the verb to match.
 * @param {{ label?: string }[]} days
 * @param {string} one
 * @param {string} many
 * @returns {string}
 */
function already(days, one, many) {
    const names = days.map(named);
    return names.length === 1 ? `${names[0]} already ${one}` : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]} already ${many}`;
}

/**
 * D51: a special day must change something, so not one on a day the center is already closed: a
 * weekday it never opens, or a date the other special days, between them, already close for these
 * rooms (for the whole center: one that closes the whole center).
 * @param {SpecialDayDraft} d
 * @param {Records} data
 * @param {SpecialDay[]} others
 * @param {CenterWords | undefined} words
 * @returns {string | null}
 */
export function alreadyClosed(d, data, others, words) {
    const day = weekdayOf(d.date);
    if (!openWeekdays(data.center).includes(day)) {
        return `The ${word('center', words)} is already closed on ${WEEKDAYS[day - 1]}s.`;
    }
    const closing = others.filter((x) => x.closed);
    const whole = closing.find((x) => !(x.roomIds ?? []).length);
    if (whole) return sentence(`${named(whole)} already closes the ${word('center', words)} that day`);
    if (!d.roomIds.length) return null;
    // No closing day is for the whole center (whole, above), so each names its rooms (the casts, both lines).
    const these = closing.filter((x) => /** @type {Id[]} */ (x.roomIds).some((r) => d.roomIds.includes(r)));
    if (!d.roomIds.every((r) => these.some((x) => /** @type {Id[]} */ (x.roomIds).includes(r)))) return null;
    return sentence(`${already(these, 'closes', 'close')} those ${word('rooms', words)} that day`);
}

/**
 * D51: a special day that only changes the hours must narrow them further than the other special
 * days on that date already do, for at least one of its rooms (for the whole center: than the
 * whole-center ones do). A room another special day already closes isn't changed either.
 * @param {SpecialDayDraft} d
 * @param {Records} data
 * @param {SpecialDay[]} others
 * @param {CenterWords | undefined} words
 * @returns {string | null}
 */
export function alreadyShortened(d, data, others, words) {
    // Past its first test, a day names its rooms (the cast).
    /** @type {(x: SpecialDay, room: Id | null) => boolean} */
    const applies = (x, room) => !(x.roomIds ?? []).length || (room !== null && /** @type {Id[]} */ (x.roomIds).includes(room));
    /** @type {Set<SpecialDay>} */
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
        // Only days whose time reads were kept, just above (the casts, both lines).
        const latestOpen = Math.max(usualOpen, .../** @type {number[]} */ (opens.map((x) => minutesOf(x.openTime))));
        const earliestClose = Math.min(usualClose, .../** @type {number[]} */ (closes.map((x) => minutesOf(x.closeTime))));
        if (open > latestOpen || close < earliestClose) return null;
        [...opens, ...closes].forEach((x) => used.add(x));
    }
    const days = [...used];
    /** @type {[string, string]} */
    const verb = days.some((x) => x.closed) ? ['closes or shortens', 'close or shorten'] : ['shortens', 'shorten'];
    const what = d.roomIds.length ? `the hours of those ${word('rooms', words)}` : `the ${word('center', words)}'s hours`;
    return sentence(`${already(days, ...verb)} ${what} that day at least as much`);
}

/**
 * R11, D51: a special day changes something, on 5-minute marks, close after open, within the usual
 * hours of what it applies to (R25: it narrows a day, never widens it), and leaves some open hours.
 * @param {SpecialDayDraft} d
 * @param {Records} data
 * @returns {SpecialDayErrors}
 */
export function specialTimeProblems(d, data) {
    /** @type {SpecialDayErrors} */
    const errors = {};
    if (!d.openTime && !d.closeTime) {
        errors.change = 'Choose closed all day, or an opening or closing time.';
        return errors;
    }
    // As const, so each field is one of the draft's own (the cast).
    for (const field of /** @type {const} */ (['openTime', 'closeTime'])) {
        const problem = d[field] ? timeProblem(d[field]) : null;
        if (problem) errors[field] = problem;
    }
    if (errors.openTime || errors.closeTime) return errors;
    const { open: usualOpen, close: usualClose } = usualHours(data, d.roomIds);
    const open = d.openTime ? toMinutes(d.openTime) : null;
    const close = d.closeTime ? toMinutes(d.closeTime) : null;
    if (open !== null && open < usualOpen) errors.openTime = `This can't be earlier than the usual ${clock(usualOpen)}.`;
    if (close !== null && close > usualClose) errors.closeTime = `This can't be later than the usual ${clock(usualClose)}.`;
    if (errors.openTime || errors.closeTime) return errors;
    if ((open ?? usualOpen) === usualOpen && (close ?? usualClose) === usualClose) {
        errors.change = 'Those are already the usual hours.';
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
 * @param {SpecialDayDraft} d
 * @param {{ data: Records, words?: CenterWords, others: SpecialDay[] }} context
 * @returns {SpecialDayErrors}
 */
export function specialDayProblems(d, { data, words, others }) {
    /** @type {SpecialDayErrors} */
    const errors = {};
    const label = (d.label ?? '').trim();
    const dateProblem = isDate(d.date) ? alreadyClosed(d, data, others, words) : 'Choose a date.';
    if (dateProblem) errors.date = dateProblem;
    if (!label) errors.label = 'Give it a name, such as Staff training.';
    else if (lengthOf(label) > LABEL_MAX) errors.label = `Use ${LABEL_MAX} characters or fewer.`;
    // SETUP-186 (R47): open as usual is a special day only when it takes no new time off.
    if (!d.closed && d.usual) {
        if (!d.noNewTimeOff) errors.change = 'Choose closed all day, or an opening or closing time.';
    } else if (!d.closed) Object.assign(errors, specialTimeProblems(d, data));
    // SETUP-70: a repeat needs its last day, after its first.
    if (d.repeats && !isDate(d.repeatUntil)) errors.repeatUntil = 'Choose the last day it repeats.';
    else if (d.repeats && isDate(d.date) && d.repeatUntil <= d.date) errors.repeatUntil = `Choose a day after ${shortDateYear(d.date)}.`;
    // Times that are fine on their own may still change nothing, given the other special days that date.
    if (!d.closed && !d.usual && !Object.keys(errors).length) {
        const same = alreadyShortened(d, data, others, words);
        if (same) errors.change = same;
    }
    // The rules treat a special day for a room no longer in use as a problem (R12), so it isn't saved.
    const rooms = new Map((data.rooms ?? []).map((r) => [r.id, r]));
    // has() has just said the room is there (the cast).
    const unusable = d.roomIds.filter((id) => !rooms.has(id) || /** @type {Room} */ (rooms.get(id)).active === false).map((id) => roomNameIn(data, id));
    if (unusable.length === 1) errors.rooms = `${unusable[0]} is no longer in use: untick it to save.`;
    else if (unusable.length) errors.rooms = `${unusable.join(', ')} are no longer in use: untick them to save.`;
    return errors;
}

/**
 * SETUP-6, SETUP-7 (D109): the other special days a draft is checked against: those in the records
 * and those `sent` and not yet in them (so a day sent, its editor closed, and entered again is
 * refused rather than made twice), each repeat on every day it applies (R23); never itself.
 * @param {SpecialDayDraft} draft
 * @param {Records | null | undefined} data
 * @param {SpecialDay[]} [sent]
 * @returns {SpecialDay[]}
 */
export function otherSpecialDays(draft, data, sent = []) {
    return specialDaysOn([...(data?.center?.specialDays ?? []), ...sent], draft.date).filter((x) => x.id !== draft.id);
}

/**
 * The new special days a screen has sent and the records don't hold yet, from its saves waiting for
 * an answer (`pending`: { key: { change, matches(data) } }), each given a stand-in id. A save of an
 * existing day is left out: it is already in the records.
 * @param {Record<string, Pending | null | undefined> | null | undefined} pending
 * @param {Records | null | undefined} data
 * @returns {SpecialDay[]}
 */
export function sentSpecialDays(pending, data) {
    /** @type {SpecialDay[]} */
    const out = [];
    for (const [key, p] of Object.entries(pending ?? {})) {
        if (!p?.change || p.matches?.(data ?? {})) continue;
        const changes = p.change.type === 'saveRecords' ? p.change.changes ?? [] : [p.change];
        changes.forEach((c, i) => {
            // A special day's save sends specialDayRecord's record, alone or among a calendar file's grouped saves (kvellCalendarPlan's eventRecords) (the cast).
            if (c.type === 'saveRecord' && c.kind === 'specialDay' && c.record && !c.record.id) out.push(/** @type {SpecialDay} */ ({ ...c.record, id: `sent:${key}:${i}` }));
        });
    }
    return out;
}

/**
 * A special day's editor draft: from the day held, or a new one on `date` (blank for none), closed all day for the whole center.
 * @param {SpecialDay | null | undefined} held
 * @param {DateText | ''} [date]
 * @returns {SpecialDayDraft}
 */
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
        repeatUntil: held.repeatUntil ?? '',
        // SETUP-186 (R47): no new time off that day, and open as usual when it changes no hours; said only when so.
        ...(held.noNewTimeOff === true ? { noNewTimeOff: true } : {}),
        ...(!held.closed && !held.openTime && !held.closeTime ? { usual: true } : {})
    };
}

/**
 * What a special day's draft holds, to tell whether anything in it was changed.
 * @param {SpecialDayDraft} d
 * @returns {string}
 */
export function specialDaySnapshot(d) {
    return JSON.stringify([d.date, d.label, d.closed, d.openTime, d.closeTime, [...(d.roomIds ?? [])].sort(), d.repeats, d.repeatUntil, Boolean(d.noNewTimeOff), Boolean(d.usual)]);
}

/**
 * SETUP-93: a draft as a screen opens the editor on it: with the screen's `token`, and what it held
 * when it opened (`opened`), kept with the draft by the screen, so the editor still knows what was
 * changed when it is drawn again (Setup draws it afresh after another section was open).
 * @param {SpecialDayDraft} draft
 * @param {unknown} token
 * @returns {SpecialDayDraft}
 */
export function openedDraft(draft, token) {
    return { ...draft, token, opened: specialDaySnapshot(draft) };
}

/**
 * SETUP-70, SETUP-93: the record a special day's draft saves; `held` is the day as the records hold it, if any.
 * @param {SpecialDayDraft} draft
 * @param {SpecialDay | null} [held]
 * @returns {SpecialDayRecord}
 */
export function specialDayRecord(draft, held) {
    /** @type {SpecialDayRecord} */
    const record = {
        date: draft.date,
        label: draft.label.trim(),
        closed: draft.closed,
        openTime: draft.closed || draft.usual ? null : draft.openTime || null,
        closeTime: draft.closed || draft.usual ? null : draft.closeTime || null,
        roomIds: draft.roomIds,
        ...repeatFields(draft, held)
    };
    // SETUP-186: sent when ticked, or to untick one held.
    if (draft.noNewTimeOff || held?.noNewTimeOff) record.noNewTimeOff = Boolean(draft.noNewTimeOff);
    if (draft.id) record.id = draft.id;
    return record;
}

// ---------- special programs (D106): set up once on the Calendar, then placed on days ----------

/** @type {(v: unknown) => boolean} */
const isWhole = (v) => /^\d+$/.test(String(v ?? '').trim()) && Number(v) >= 1 && Number(v) <= COUNT_MAX;

/**
 * The hours a program's day runs: its own, each blank one the program's usual time (R27).
 * @param {{ start?: TimeText | null, end?: TimeText | null } | null | undefined} day
 * @param {Program | null | undefined} program
 * @returns {{ start: TimeText | '', end: TimeText | '' }}
 */
export function placedHours(day, program) {
    return { start: day?.start || program?.start || '', end: day?.end || program?.end || '' };
}

/**
 * SETUP-83: everything wrong with a special program before it is saved, in words, by field: name,
 * where (a room or a place, never both), roomId, place, start, end (its usual hours), who (an age
 * group with how many children, or how many staff it needs, never both), ageGroupId, childCount,
 * staffNeeded. Empty when it can be saved.
 * @param {ProgramDraft} d
 * @param {{ data: Records | null | undefined, words?: CenterWords }} context
 * @returns {ProgramErrors}
 */
export function programProblems(d, { data, words }) {
    /** @type {ProgramErrors} */
    const errors = {};
    const name = (d.name ?? '').trim();
    if (!name) errors.name = 'Give it a name, such as Saturday Family Gym.';
    else if (lengthOf(name) > LABEL_MAX) errors.name = `Use ${LABEL_MAX} characters or fewer.`;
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
        else if (lengthOf(place) > LABEL_MAX) errors.place = `Use ${LABEL_MAX} characters or fewer.`;
    } else errors.where = `Choose ${aWord('room', words)} or another place.`;
    // As const, so each field is one of the draft's own (the cast).
    for (const field of /** @type {const} */ (['start', 'end'])) {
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
    } else errors.who = 'Choose an age group or a number of staff.';
    return errors;
}

/**
 * SETUP-84: the record a program's draft saves: exactly one of room or place, and of age group (with children) or staff.
 * @param {ProgramDraft} d
 * @returns {SentProgram}
 */
export function programRecord(d) {
    /** @type {SentProgram} */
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
 * that program already runs (its other days, repeats included).
 * @param {PlacingDraft} d
 * @param {{ data: Records | null | undefined, words?: CenterWords }} context
 * @returns {PlacementErrors}
 */
export function placementProblems(d, { data, words }) {
    /** @type {PlacementErrors} */
    const errors = {};
    const program = (data?.programs ?? []).find((p) => p.id === d.programId);
    if (!program) errors.programId = `Choose ${aWord('program', words)}.`;
    if (!isDate(d.date)) errors.date = 'Choose a date.';
    // As const, so each field is one of the draft's own (the cast).
    for (const field of /** @type {const} */ (['start', 'end'])) {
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
    else if (d.repeats && isDate(d.date) && d.repeatUntil <= d.date) errors.repeatUntil = `Choose a day after ${shortDateYear(d.date)}.`;
    if (program && !errors.date && !errors.repeatUntil) {
        const mine = programDayDates({ date: d.date, repeatUntil: d.repeats ? d.repeatUntil : null, skippedDates: d.skippedDates ?? [] }, d.date, d.repeats ? d.repeatUntil : d.date);
        const others = (data?.programDays ?? []).filter((x) => x.programId === d.programId && x.id !== d.id);
        const clash = mine.find((date) => others.some((x) => programDayOccurs(x, date)));
        if (clash) errors.date = `${nameOf(program)} is already on ${shortDateYear(clash)}.`;
    }
    return errors;
}

