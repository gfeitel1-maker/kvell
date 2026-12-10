import { weekdayOf, programDayDates, programDayOccurs } from 'c/coverageRules';
import { word, Word, count } from 'c/kvellWords';
import { spoken } from 'c/kvellGrid';
import { clock, shortDate, shortDateYear, fullDate } from 'c/kvellDateTime';
import { NO_NAME, nameOf, compareNames } from 'c/coveragePlaces';
import { WEEKDAYS, minutesOf, repeats, repeatWords, repeatFields, placedHours } from 'c/kvellCalendarRules';
import { programFacts } from './programs';

/**
 * The Calendar's placing part (SETUP-86 to SETUP-91, ACT-75): special programs placed on days, the
 * chosen day's programs, a placing's draft and record, and the covers a change or removal takes with
 * it. Plain functions of what they are given; the screen (kvellSchoolYear) holds the editor, sends
 * and says.
 */

export const PLACING_RELATED = { programId: ['programId', 'date', 'start', 'end'], date: ['date', 'repeatUntil'], start: ['start', 'end'], end: ['start', 'end'], repeatUntil: ['repeatUntil', 'date'], repeats: ['repeats', 'repeatUntil', 'date'] };
// A placing's draft also says where it was opened from; those never change, and aren't saved.
const PLACING_UI = ['fixedProgram', 'fixedDate', 'from'];

/** Where a placing's draft is kept: by its placed day, or for a new one, by where it was opened. */
export function placingKey(draft) {
    return `calendar:placing:${draft.id ?? `new:${draft.from}:${draft.from === 'day' ? draft.date : draft.programId}`}`;
}

/**
 * SETUP-86: a new placing, from a chosen day (its date fixed, no program chosen until the admin
 * chooses one, D102) or from a program's panel (the program fixed, the date the admin's to choose).
 */
export function newPlacing(from, { date = '', programId = '' }) {
    return { programId, date, fixedProgram: from === 'program', fixedDate: from === 'day', start: '', end: '', repeats: false, repeatUntil: '', skippedDates: [], from };
}

/** A placed day's draft from its record, keeping where the editor was opened from. */
export function placedDraft(day, ui) {
    return {
        id: day.id, programId: day.programId, date: day.date, start: day.start || '', end: day.end || '',
        repeats: repeats(day), repeatUntil: day.repeatUntil || '', skippedDates: day.skippedDates ?? [],
        ...Object.fromEntries(PLACING_UI.map((k) => [k, ui[k]]))
    };
}

/**
 * SETUP-88: the special programs placed from `from` to `to`, by date: each active program's days,
 * repeats included and days taken off left out (R27), with the hours that day runs.
 */
export function programsByDate(data, from, to) {
    const programs = new Map((data?.programs ?? []).filter((p) => p.active !== false).map((p) => [p.id, p]));
    const map = new Map();
    for (const day of data?.programDays ?? []) {
        const program = programs.get(day.programId);
        if (!program) continue;
        for (const date of programDayDates(day, from, to)) {
            if (!map.has(date)) map.set(date, []);
            map.get(date).push({ day, program, hours: placedHours(day, program) });
        }
    }
    for (const list of map.values()) list.sort((a, b) => (minutesOf(a.hours.start) ?? 0) - (minutesOf(b.hours.start) ?? 0) || compareNames(nameOf(a.program), nameOf(b.program)));
    return map;
}

/** "Saturday Family Gym, 9:00 AM to 12:00 PM": a program placed on a day, in a few words. */
export function placedWords(p) {
    const { start, end } = p.hours;
    return minutesOf(start) !== null && minutesOf(end) !== null ? `${nameOf(p.program)}, ${spoken(start, end)}` : nameOf(p.program);
}

/** Every date a placed day runs on: its date, and each week it repeats, days taken off left out (R27). */
export function placedDates(day) {
    return programDayDates(day, day.date, repeats(day) ? day.repeatUntil : day.date);
}

/**
 * ACT-75: the covers placed for a program (in the records held) on the dates a removal takes off it,
 * a date another of its placed days still runs on left out; by date, then teacher.
 */
export function coversTakenOff(data, day, dates) {
    const others = (data?.programDays ?? []).filter((x) => x.id !== day.id && x.programId === day.programId);
    const off = new Set(dates.filter((date) => !others.some((o) => programDayOccurs(o, date))));
    const teacher = (id) => (data?.teachers ?? []).find((t) => t.id === id)?.name?.trim() || NO_NAME;
    return (data?.covers ?? [])
        .filter((c) => c.programId === day.programId && off.has(c.date))
        .map((c) => ({ ...c, who: teacher(c.teacherId) }))
        .sort((a, b) => String(a.date).localeCompare(String(b.date)) || compareNames(a.who, b.who) || String(a.start).localeCompare(String(b.start)));
}

/** "1 cover", "3 covers", in the center's words. */
export function coversCount(covers, words) {
    return count(covers.length, 'cover', words);
}

/** Who and which day: "Ana Ruiz, Sat, Dec 19; Ben Sample, Sat, Dec 26", the first three and how many more. */
export function coversList(covers) {
    const shown = covers.slice(0, 3).map((c) => `${c.who}, ${shortDate(c.date)}`).join('; ');
    return covers.length > 3 ? `${shown}; and ${covers.length - 3} more` : shown;
}

/** ACT-75: a change to placed days, with the covers it takes off in the same all-or-nothing save, so Undo brings them all back. */
export function withCovers(change, covers) {
    return covers.length ? { type: 'saveRecords', changes: [change, ...covers.map((c) => ({ type: 'removeRecord', kind: 'cover', id: c.id }))] } : change;
}

/** Whether the records no longer hold any of `covers`. */
export function coversGone(data, covers) {
    return covers.every((c) => !(data.covers ?? []).some((x) => x.id === c.id));
}

/**
 * SETUP-90: the special programs running on the chosen day, each with where, its hours, what it needs
 * and how it repeats. `ctx`: { data, words, chosen, placed (programsByDate's list for the day),
 * removingPlaced, placingId, placingOpen }.
 */
export function chosenProgramRows({ data, words, chosen, placed, removingPlaced, placingId, placingOpen }) {
    const short = shortDate(chosen);
    return placed.map((p) => {
        const name = nameOf(p.program);
        const again = repeats(p.day);
        const facts = programFacts(data, p.program.id, p.hours);
        const weekday = WEEKDAYS[weekdayOf(p.day.date) - 1];
        // ACT-75: the covers that go with each way of removing it, named in the question.
        const only = coversTakenOff(data, p.day, [chosen]);
        const every = coversTakenOff(data, p.day, placedDates(p.day));
        const takes = (label, covers) => (covers.length ? `${label} takes its ${coversCount(covers, words)} with it: ${coversList(covers)}.` : '');
        const coversNote = again
            ? [takes(`Only ${short}`, only), takes(`Every ${weekday}`, every)].filter(Boolean).join(' ')
            : every.length ? `Its ${coversCount(every, words)} ${every.length === 1 ? 'goes' : 'go'} with it: ${coversList(every)}.` : '';
        return {
            id: p.day.id,
            name,
            facts: again ? `${facts} · ${repeatWords(p.day)}` : facts,
            repeats: again,
            asking: removingPlaced === p.day.id,
            showActions: !placingOpen && removingPlaced !== p.day.id,
            className: `kv-row kv-row_still${placingId === p.day.id ? ' kv-selected' : ''}`,
            onlyLabel: `Only ${short}`,
            everyLabel: `Every ${weekday}`,
            onlyAria: `Take ${name} off ${fullDate(chosen)} only; the rest of the repeat stays`,
            everyAria: `Remove ${name} on every ${weekday} it repeats`,
            confirmLabel: `Yes, remove ${name} from ${fullDate(chosen)}`,
            changeLabel: `Change ${name} on ${fullDate(chosen)}`,
            removeLabel: `Remove ${name} from ${fullDate(chosen)}`,
            coversNote
        };
    });
}

/** The active programs, by name; nothing chosen at first (D102). */
export function placingOptions(programs, programId) {
    return programs
        .filter((p) => p.active !== false)
        .sort((a, b) => compareNames(nameOf(a), nameOf(b)))
        .map((p) => ({ id: p.id, name: nameOf(p), selected: p.id === programId }));
}

/** A placing's title: changing a placed day, placing a chosen program, or placing one from a day. */
export function placingTitle(placing, program, placeLabel) {
    const name = nameOf(program);
    if (placing.id) return `Change ${name} on ${shortDate(placing.date)}`;
    return placing.fixedProgram ? `Place ${name} on a day` : placeLabel;
}

/** A start or end left blank takes the program's own time. */
export function usualHint(time) {
    return minutesOf(time) !== null ? `Blank: ${clock(time)}, its usual time` : 'Blank: its usual time';
}

export function placingRepeatNote(data, placing) {
    const held = (data?.programDays ?? []).find((d) => d.id === placing.id);
    return held && repeats(held) ? `Changes it on every day it repeats, from ${shortDate(held.date)}.` : '';
}

export function noProgramsToPlace(hasPrograms, words) {
    return hasPrograms
        ? `Every ${word('program', words)} is inactive. Tick Active on one under ${Word('programs', words)} to place it.`
        : `No ${word('programs', words)} yet. Add one under ${Word('programs', words)} first, then place it here.`;
}

/** SETUP-86: what a placing's draft saves, as kind 'programDay': a new one's program and date, then its hours and repeat. */
export function placingRecord(draft, held) {
    const record = draft.id ? { id: draft.id } : { programId: draft.programId, date: draft.date };
    return Object.assign(record, { start: draft.start || null, end: draft.end || null }, repeatFields(draft, held));
}

/**
 * The placed day the records hold as `sent` ({ record, draft }): by its id, or for a new one, among
 * those not `before` (the ids known when it was sent).
 */
export function placedSaved(data, sent, before) {
    const until = sent.draft.repeats ? sent.draft.repeatUntil : null;
    return (data.programDays ?? []).find((x) => (sent.draft.id ? x.id === sent.draft.id : !before.has(x.id)) && x.programId === sent.draft.programId && x.date === sent.draft.date
        && (x.start || null) === sent.record.start && (x.end || null) === sent.record.end && (x.repeatUntil || null) === until);
}

/** "Sat, Dec 12" or "Sat, Dec 12, every Saturday until Sat, Dec 19, 2026": when a placing runs. */
export function placedWhen(draft) {
    const until = draft.repeats ? draft.repeatUntil : null;
    return `${shortDate(draft.date)}${until ? `, every ${WEEKDAYS[weekdayOf(draft.date) - 1]} until ${shortDateYear(until)}` : ''}`;
}

/** ACT-75: the covers a changed placed day takes with it, on the dates it no longer runs (the door removes them). */
export function coversDropped(data, held, draft, record) {
    const until = draft.repeats ? draft.repeatUntil : null;
    const now = { ...held, date: draft.date, repeatUntil: until, skippedDates: record.skippedDates ?? held.skippedDates };
    return coversTakenOff(data, held, placedDates(held).filter((date) => !programDayOccurs(now, date)));
}
