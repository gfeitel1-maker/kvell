// @ts-check
/** @import { Records, Program, ProgramDay, Cover, Id, DateText, TimeText } from 'kvell/types' */
/** @import { FieldErrors } from 'c/kvellFieldErrors' */
/** @import { CenterWords } from 'c/kvellWords' */
import { programDayDates } from 'c/kvellRules';
import { word, count } from 'c/kvellWords';
import { spoken, programLine } from 'c/kvellGrid';
import { isDate, shortDate } from 'c/kvellDateTime';
import { NO_NAME, nameOf, compareNames, sortPlaces } from 'c/coveragePlaces';
import { repeats, repeatWords, placedHours } from 'c/kvellCalendarRules';

/**
 * The Calendar's special programs part (D106, SETUP-82 to SETUP-85): the list, a program's draft and
 * its editor's choices, what it is in one line, its placed days, and what removing it says. Plain
 * functions of what they are given; the screen (kvellSchoolYear) holds the editor, sends and says.
 *
 * Types: written as comments the TypeScript checker reads (`npm run types`), from core/types/kvell.d.ts.
 * @typedef {{ id?: Id, name: string, where: string, roomId: string, place: string, start: string, end: string, who: string, ageGroupId: string, childCount: string, staffNeeded: string, active: boolean }} ProgramDraft a program as its editor holds it: every field as typed
 * @typedef {{ id?: Id | null, name: string, active: boolean, roomId: Id | null, place: string | null, start?: TimeText | null, end?: TimeText | null, ageGroupId: Id | null, childCount: number | null, staffNeeded: number | null }} SentProgram programRecord's record, as sent
 */

/** @type {(n: number, one: string, many: string) => string} */
export const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

// Fields judged together: a change to one clears the others' errors too.
/** @type {Readonly<Record<string, string[]>>} */
export const PROGRAM_RELATED = {
    where: ['where', 'roomId', 'place'],
    roomId: ['roomId', 'where'],
    place: ['place', 'where'],
    start: ['start', 'end'],
    end: ['start', 'end'],
    who: ['who', 'ageGroupId', 'childCount', 'staffNeeded'],
    ageGroupId: ['ageGroupId', 'who'],
    childCount: ['childCount', 'who'],
    staffNeeded: ['staffNeeded', 'who']
};

/**
 * Where a program's draft is kept ('new' for one being added).
 * @param {Id} id
 * @returns {string}
 */
export function programKey(id) {
    return `calendar:program:${id}`;
}

/**
 * A room's name as screens show it.
 * @param {Records} data
 * @param {Id | null | undefined} id
 * @returns {string}
 */
export function roomNameIn(data, id) {
    return nameOf((data.rooms ?? []).find((r) => r.id === id));
}

/**
 * SETUP-82: what a special program is, after its name: "Gym · 9:00 AM to 12:00 PM · needs 2", the
 * day's own hours when given ({ start, end }). The same line Coverage's helpers write (programLine).
 * @param {Records | null | undefined} data
 * @param {Id} programId
 * @param {{ start?: TimeText | null, end?: TimeText | null }} [hours]
 * @returns {string}
 */
export function programFacts(data, programId, hours) {
    const p = (data?.programs ?? []).find((x) => x.id === programId);
    const line = programLine(data, programId, hours);
    const name = nameOf(p);
    return line.startsWith(`${name} · `) ? line.slice(name.length + 3) : '';
}

/**
 * A program's draft from its record; a new one has nothing chosen (D102) and is active.
 * @param {Program | null | undefined} p
 * @returns {ProgramDraft}
 */
export function programDraft(p) {
    if (!p) return { name: '', where: '', roomId: '', place: '', start: '', end: '', who: '', ageGroupId: '', childCount: '', staffNeeded: '', active: true };
    /** @type {(v: unknown) => boolean} */
    const has = (v) => v !== null && v !== undefined && v !== '';
    return {
        id: p.id,
        name: p.name ?? '',
        where: p.roomId ? 'room' : has(p.place) ? 'place' : '',
        roomId: p.roomId ?? '',
        place: p.place ?? '',
        start: p.start ?? '',
        end: p.end ?? '',
        who: has(p.staffNeeded) ? 'staff' : p.ageGroupId ? 'group' : '',
        ageGroupId: p.ageGroupId ?? '',
        childCount: has(p.childCount) ? String(p.childCount) : '',
        staffNeeded: has(p.staffNeeded) ? String(p.staffNeeded) : '',
        active: p.active !== false
    };
}

/**
 * How many dates a placed day stands for (a repeat's every week, less the days taken off).
 * @param {ProgramDay} day
 * @param {DateText} [from]
 * @param {DateText} [to]
 * @returns {number}
 */
export function placedCount(day, from = day.date, to = day.repeatUntil && day.repeatUntil > day.date ? day.repeatUntil : day.date) {
    return isDate(day.date) ? programDayDates(day, from, to).length : 0;
}

/**
 * SETUP-82: the center's special programs, active first, then by name: what each is, and its days
 * this school year. `ctx`: { data, from, to, today, chosenId }.
 * @param {{ data: Records | null | undefined, from: DateText, to: DateText, today: DateText, chosenId?: Id | null }} ctx
 */
export function programRows({ data, from, to, today, chosenId }) {
    const programDays = data?.programDays ?? [];
    return [...(data?.programs ?? [])]
        .sort((a, b) => Number(a.active === false) - Number(b.active === false) || compareNames(nameOf(a), nameOf(b)))
        .map((p) => {
            const days = programDays.filter((d) => d.programId === p.id);
            const dates = days.flatMap((d) => programDayDates(d, from, to)).sort();
            const next = dates.find((d) => d >= today);
            const placed = dates.length
                ? `${plural(dates.length, 'day', 'days')} this school year${next ? (next === today ? ', the next is today' : `, next ${shortDate(next)}`) : ''}`
                : 'No days this school year';
            const chosen = chosenId === p.id;
            return {
                id: p.id,
                name: nameOf(p),
                facts: programFacts(data, p.id),
                placed,
                inactive: p.active === false,
                pressed: String(chosen),
                className: `kv-row kv-focus${chosen ? ' kv-selected' : ''}`
            };
        });
}

/**
 * The rooms in use, in display order, and the one held if it is no longer in use.
 * @param {Records} data
 * @param {Id | null | undefined} roomId
 * @returns {{ id: Id, name: string, selected: boolean }[]}
 */
export function roomOptions(data, roomId) {
    const rooms = sortPlaces((data.rooms ?? []).filter((r) => r.active !== false || r.id === roomId));
    return rooms.map((r) => ({ id: r.id, name: r.active === false ? `${roomNameIn(data, r.id)} (not in use)` : roomNameIn(data, r.id), selected: r.id === roomId }));
}

/**
 * @param {Records} data
 * @param {Id | null | undefined} ageGroupId
 * @returns {{ id: Id, name: string, selected: boolean }[]}
 */
export function groupOptions(data, ageGroupId) {
    return [...(data.ageGroups ?? [])]
        .sort((a, b) => compareNames(a.name ?? '', b.name ?? ''))
        .map((g) => ({ id: g.id, name: g.name?.trim() || NO_NAME, selected: g.id === ageGroupId }));
}

/**
 * Each field's error (and Active's hint), by id, for aria-describedby.
 * @param {FieldErrors} errors
 * @returns {Record<string, string | null>}
 */
export function programDescribed(errors) {
    /** @type {(k: string) => string | null} */
    const ids = (k) => (errors[k] ? `program-${k}-error` : null);
    return { name: ids('name'), place: ids('place'), roomId: ids('roomId'), where: ids('where'), who: ids('who'), ageGroupId: ids('ageGroupId'), childCount: ids('childCount'), staffNeeded: ids('staffNeeded'), active: 'program-active-hint' };
}

/**
 * aria-invalid for every field with an error.
 * @param {FieldErrors} errors
 * @returns {Record<string, string>}
 */
export function invalidOf(errors) {
    return Object.fromEntries(Object.keys(errors).map((k) => [k, 'true']));
}

/**
 * The program the records hold as `sent` (programRecord's record): by its id, or for a new one, among
 * those not `before` (the ids known when it was sent).
 * @param {Records} data
 * @param {SentProgram} sent
 * @param {Set<Id>} before
 * @returns {Program | undefined}
 */
export function programSaved(data, sent, before) {
    /** @type {(v: unknown) => unknown} */
    const norm = (v) => (v === '' || v === undefined ? null : v);
    /** @type {(v: unknown) => number | null} */
    const num = (v) => (norm(v) === null ? null : Number(v));
    /** @type {(x: Program) => boolean} */
    const same = (x) => (x.name ?? '').trim() === sent.name && (x.active !== false) === sent.active && norm(x.roomId) === sent.roomId
        && norm(typeof x.place === 'string' ? x.place.trim() : x.place) === sent.place && x.start === sent.start && x.end === sent.end
        && norm(x.ageGroupId) === sent.ageGroupId && num(x.childCount) === sent.childCount && num(x.staffNeeded) === sent.staffNeeded;
    return (data.programs ?? []).find((x) => (sent.id ? x.id === sent.id : !before.has(x.id)) && same(x));
}

/**
 * SETUP-85: the covers placed for the program (in the records held).
 * @param {Records | null | undefined} data
 * @param {Id} programId
 * @returns {Cover[]}
 */
export function programCovers(data, programId) {
    return (data?.covers ?? []).filter((c) => c.programId && c.programId === programId);
}

/**
 * SETUP-85: removing a program asks first, naming the days it takes with it.
 * @param {Records | null | undefined} data
 * @param {Id} programId
 * @param {string} title
 * @returns {string}
 */
export function removeProgramAsk(data, programId, title) {
    const n = (data?.programDays ?? []).filter((d) => d.programId === programId).reduce((sum, d) => sum + placedCount(d), 0);
    return `Remove ${title}${n ? ` and its ${plural(n, 'day', 'days')}` : ''}?`;
}

/**
 * @param {readonly Cover[]} covers
 * @param {CenterWords} words
 * @returns {string}
 */
export function programCoversNote(covers, words) {
    return covers.length ? `It can't be removed while it has ${count(covers.length, 'cover', words)}.` : '';
}

/**
 * SETUP-85: the program's placed days, first date first: "Sat, Dec 12, every Saturday until Sat, Dec 19, 2026".
 * @param {Records | null | undefined} data
 * @param {Id} programId
 * @param {Program | null | undefined} program
 * @returns {{ id: Id, text: string }[]}
 */
export function programPlacedRows(data, programId, program) {
    return (data?.programDays ?? [])
        .filter((d) => d.programId === programId && isDate(d.date))
        .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
        .map((d) => {
            const own = d.start || d.end ? `, ${spoken(placedHours(d, program).start, placedHours(d, program).end)}` : '';
            return { id: d.id, text: `${shortDate(d.date)}${repeats(d) ? `, ${repeatWords(d)}` : ''}${own}` };
        });
}

/**
 * A new one pressed before the admin left that isn't in the records: check before pressing again.
 * @param {string} what
 * @returns {string}
 */
export function lostWords(what) {
    return `The new ${what} may not have been added. Please check before adding it again.`;
}

/**
 * "No special programs yet…": the list with none.
 * @param {CenterWords} words
 * @returns {string}
 */
export function programsEmpty(words) {
    return `No ${word('programs', words)} yet.`;
}
