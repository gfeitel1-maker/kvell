import { programDayDates } from 'c/coverageRules';
import { word, count } from 'c/kvellWords';
import { spoken, programLine } from 'c/kvellGrid';
import { isDate, shortDate } from 'c/kvellDateTime';
import { NO_NAME, nameOf, compareNames, sortPlaces } from 'c/coveragePlaces';
import { repeats, repeatWords, placedHours } from 'c/kvellCalendarRules';

/**
 * The Calendar's special programs part (D106, SETUP-82 to SETUP-85): the list, a program's draft and
 * its editor's choices, what it is in one line, its placed days, and what removing it says. Plain
 * functions of what they are given; the screen (kvellSchoolYear) holds the editor, sends and says.
 */

export const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

// Fields judged together: a change to one clears the others' errors too.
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

/** Where a program's draft is kept ('new' for one being added). */
export function programKey(id) {
    return `calendar:program:${id}`;
}

/** A room's name as screens show it. */
export function roomNameIn(data, id) {
    return nameOf((data.rooms ?? []).find((r) => r.id === id));
}

/**
 * SETUP-82: what a special program is, after its name: "Gym · 9:00 AM to 12:00 PM · needs 2", the
 * day's own hours when given ({ start, end }). The same line Coverage's helpers write (programLine).
 */
export function programFacts(data, programId, hours) {
    const p = (data?.programs ?? []).find((x) => x.id === programId);
    const line = programLine(data, programId, hours);
    const name = nameOf(p);
    return line.startsWith(`${name} · `) ? line.slice(name.length + 3) : '';
}

/** A program's draft from its record; a new one has nothing chosen (D102) and is active. */
export function programDraft(p) {
    if (!p) return { name: '', where: '', roomId: '', place: '', start: '', end: '', who: '', ageGroupId: '', childCount: '', staffNeeded: '', active: true };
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

/** How many dates a placed day stands for (a repeat's every week, less the days taken off). */
export function placedCount(day, from = day.date, to = day.repeatUntil && day.repeatUntil > day.date ? day.repeatUntil : day.date) {
    return isDate(day.date) ? programDayDates(day, from, to).length : 0;
}

/**
 * SETUP-82: the center's special programs, active first, then by name: what each is, and its days
 * this school year. `ctx`: { data, from, to, today, chosenId }.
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
                : 'Not placed on any day this school year';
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

/** The rooms in use, in display order, and the one held if it is no longer in use. */
export function roomOptions(data, roomId) {
    const rooms = sortPlaces((data.rooms ?? []).filter((r) => r.active !== false || r.id === roomId));
    return rooms.map((r) => ({ id: r.id, name: r.active === false ? `${roomNameIn(data, r.id)} (not in use)` : roomNameIn(data, r.id), selected: r.id === roomId }));
}

export function groupOptions(data, ageGroupId) {
    return [...(data.ageGroups ?? [])]
        .sort((a, b) => compareNames(a.name ?? '', b.name ?? ''))
        .map((g) => ({ id: g.id, name: g.name?.trim() || NO_NAME, selected: g.id === ageGroupId }));
}

/** Each field's hint and error, by id, for aria-describedby. */
export function programDescribed(errors) {
    const ids = (k, hint) => [hint ? `program-${k}-hint` : null, errors[k] ? `program-${k}-error` : null].filter(Boolean).join(' ') || null;
    return { name: ids('name'), place: ids('place'), roomId: ids('roomId'), where: ids('where'), who: ids('who'), ageGroupId: ids('ageGroupId'), childCount: ids('childCount'), staffNeeded: ids('staffNeeded', true), active: 'program-active-hint' };
}

/** aria-invalid for every field with an error. */
export function invalidOf(errors) {
    return Object.fromEntries(Object.keys(errors).map((k) => [k, 'true']));
}

/**
 * The program the records hold as `sent` (programRecord's record): by its id, or for a new one, among
 * those not `before` (the ids known when it was sent).
 */
export function programSaved(data, sent, before) {
    const norm = (v) => (v === '' || v === undefined ? null : v);
    const num = (v) => (norm(v) === null ? null : Number(v));
    const same = (x) => (x.name ?? '').trim() === sent.name && (x.active !== false) === sent.active && norm(x.roomId) === sent.roomId
        && norm(typeof x.place === 'string' ? x.place.trim() : x.place) === sent.place && x.start === sent.start && x.end === sent.end
        && norm(x.ageGroupId) === sent.ageGroupId && num(x.childCount) === sent.childCount && num(x.staffNeeded) === sent.staffNeeded;
    return (data.programs ?? []).find((x) => (sent.id ? x.id === sent.id : !before.has(x.id)) && same(x));
}

/** SETUP-85: the covers placed for the program (in the records held). */
export function programCovers(data, programId) {
    return (data?.covers ?? []).filter((c) => c.programId && c.programId === programId);
}

/** SETUP-85: removing a program asks first, naming the days it takes with it. */
export function removeProgramAsk(data, programId, title) {
    const n = (data?.programDays ?? []).filter((d) => d.programId === programId).reduce((sum, d) => sum + placedCount(d), 0);
    return `Remove ${title}${n ? ` and the ${plural(n, 'day', 'days')} it is placed on` : ''}? Undo brings ${n ? 'them' : 'it'} back.`;
}

export function programCoversNote(covers, words) {
    return covers.length ? `It has ${count(covers.length, 'cover', words)} placed, so it can't be removed. Untick Active to stop it running.` : '';
}

/** SETUP-85: the program's placed days, first date first: "Sat, Dec 12, every Saturday until Sat, Dec 19, 2026". */
export function programPlacedRows(data, programId, program) {
    return (data?.programDays ?? [])
        .filter((d) => d.programId === programId && isDate(d.date))
        .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
        .map((d) => {
            const own = d.start || d.end ? `, ${spoken(placedHours(d, program).start, placedHours(d, program).end)}` : '';
            return { id: d.id, text: `${shortDate(d.date)}${repeats(d) ? `, ${repeatWords(d)}` : ''}${own}` };
        });
}

/** A new one pressed before the admin left that isn't in the records: check before pressing again. */
export function lostWords(what) {
    return `The new ${what} isn't in the list. Check the list before you press Add ${what} again.`;
}

/** "No special programs yet…": the list with none. */
export function programsEmpty(words) {
    return `No ${word('programs', words)} yet. Add one, such as a weekend family gym, then place it on days.`;
}
