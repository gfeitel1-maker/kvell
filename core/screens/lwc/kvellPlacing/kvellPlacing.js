// @ts-check
/** @import { Records, Id, DateText, TimeText, UsualBlock } from 'kvell/types' */
/** @import { CenterWords } from 'c/kvellWords' */
import { activeOn, planDay, usualRoomBlocks, isOpenOn, repeatOf } from 'c/kvellRules';
import { weekDays, spoken } from 'c/kvellGrid';
import { sortPlaces, nameOf, compareNames } from 'c/coveragePlaces';
import { youngestFirst, groupNames } from 'c/kvellRoomFacts';
import { addDays, weekdayOf, isDate, shortDate, checkTimes } from 'c/kvellDateTime';
import { word, Word } from 'c/kvellWords';
import { planChange, currentBlocks, weekWords } from 'c/kvellUsualSchedule';
import { isHeld } from 'c/coverageHeld';

/**
 * The usual-rooms board's rules (D210, D212, D215, ROOMS-700 to ROOMS-717): given the records and today, the
 * board's columns (a room each, grouped by age group, and "Not placed") holding each teacher's usual
 * pieces as cards, what a move would do to two rooms' counts, and the one change a move sends, or why it
 * is refused, in words. Plain JavaScript with no Salesforce code, so every part's Rooms screen shares it;
 * the screen only shows what it says and sends what it returns. Every count comes from the rules
 * (kvellRules: planDay, usualRoomBlocks); a move is saved by the usual schedule's own save
 * (kvellUsualSchedule.planChange), with the chosen start date as the day it starts (TEACH-9).
 *
 * Types: written as comments the TypeScript checker reads (`npm run types`), from core/types/kvell.d.ts.
 * @typedef {{ key: string, teacherId: Id, name: string, role: string, kind: 'room' | 'onShift' | 'none', roomId: Id | null,
 *   blockIds: Id[], weekdays: number[], start: TimeText | null, end: TimeText | null, from: DateText | null, until: DateText | null, cycle: string,
 *   pieces: number }} Card one piece of a teacher's usual week: the days one room (or none) at one set of hours
 * @typedef {{ id: Id, name: string, group: string, inactive: boolean, cards: Card[] }} Column a room's column
 * @typedef {{ key: string, name: string, rooms: Column[] }} Group the rooms of one age group (or of several, together)
 * @typedef {{ groups: Group[], notPlaced: Card[], cards: Map<string, Card> }} Board
 * @typedef {{ have: number, need: number | null, short: boolean, shortDays?: number[], days?: number }} Count who usually works in a room on a day, how many it needs,
 *   and whether it is short at any time; across the week (ROOMS-715), the days it is short and how many days were counted
 * @typedef {{ card: Card, to: Id | null, from: DateText | '' | null | undefined, weekdays?: readonly number[] }} Move
 * @typedef {{ ok: false, why: string, field: 'from' | 'weekdays' | 'to' } | { ok: true, change: null, said: string }
 *   | { ok: true, change: { type: 'saveRecords', changes: object[], how: 'usualRoom', teacherId: Id, roomId: Id | null, startDate: DateText, firstDay: DateText | null, weekdays: number[], days: string },
 *     said: string, done: string, kept: number, firstDay: DateText | null }} Planned
 */

/** The column of people in no room: kept apart from every room's id. */
export const NOT_PLACED = '';
const ROLES = ['lead', 'assistant', 'float', 'substitute', 'admin'];
const DAY_LETTERS = ['', 'M', 'T', 'W', 'T', 'F', 'S', 'S'];
const DAY_NAMES = ['', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const DAY_SHORT = ['', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const PLACED_KINDS = ['room', 'onShift'];
// How far ahead the first day a move applies, or a usual day for the counts, is looked for: past a term's break.
const LOOK_WEEKS = 10;

/**
 * A teacher's role in the center's words; "No role" when none.
 * @param {string | null | undefined} role
 * @param {CenterWords | undefined} words
 */
export function roleWord(role, words) {
    // includes is asked of anything; a role it finds is one of the words (the casts).
    if (ROLES.includes(/** @type {string} */ (role))) return Word(/** @type {string} */ (role), words);
    return role ? String(role) : 'No role';
}

/**
 * ROOMS-701: a block the board shows as part of a card: still on the schedule today or later, in a room or
 * on shift, every week (not on chosen dates), with times that can be read.
 * @param {UsualBlock} b
 */
function onBoard(b) {
    return PLACED_KINDS.includes(b.kind) && repeatOf(b) === 'weekly' && Number.isInteger(Number(b.weekday)) && !checkTimes(b.start, b.end);
}

/**
 * ROOMS-700, ROOMS-701: the board. A column per room, active ones and any inactive one someone still
 * works in, grouped by age group youngest first (as the Rooms list groups them, ROOMS-1), each holding
 * the cards of the people who usually work there; and "Not placed": each piece on shift in no room,
 * and each active teacher with no room at all, as one card with no days. A card is one piece of a
 * teacher's week: the days they are in one room (or on shift) at one set of hours, from one start to one
 * end, so a teacher in two rooms or on a split shift has one card for each piece.
 * @param {Records | null | undefined} data
 * @param {DateText} today
 * @returns {Board}
 */
export function boardOf(data, today) {
    const words = data?.words;
    const teachers = (data?.teachers ?? []).filter((t) => activeOn(t, today));
    const byTeacher = new Map(teachers.map((t) => [t.id, t]));
    const rooms = sortPlaces(data?.rooms ?? []);
    const roomIds = new Set(rooms.map((r) => r.id));
    /** @type {Map<string, Card>} */
    const pieces = new Map();
    for (const b of currentBlocks(data, null, today, true)) {
        const t = byTeacher.get(b.teacherId);
        if (!t || !onBoard(b)) continue;
        // A block in a room that isn't there is a piece in no room (said on the card's own week).
        const inRoom = b.kind === 'room' && b.roomId && roomIds.has(b.roomId) ? b.roomId : null;
        const kind = inRoom ? 'room' : 'onShift';
        const from = b.effectiveFrom && b.effectiveFrom > today ? b.effectiveFrom : null;
        const until = b.effectiveUntil ?? null;
        const weeks = Array.isArray(b.weeks) ? b.weeks.join(',') : String(b.weeks ?? '');
        const key = [t.id, kind, inRoom ?? '', b.start, b.end, from ?? '', until ?? '', weeks].join('|');
        const card = pieces.get(key) ?? {
            key, teacherId: t.id, name: nameOf(t), role: roleWord(t.role, words), kind, roomId: inRoom,
            blockIds: [], weekdays: [], start: b.start, end: b.end, from, until, cycle: weekWords(b, data), pieces: 0
        };
        card.blockIds.push(b.id);
        if (!card.weekdays.includes(Number(b.weekday))) card.weekdays.push(Number(b.weekday));
        pieces.set(key, card);
    }
    const all = [...pieces.values()];
    for (const c of all) c.weekdays.sort((a, b) => a - b);
    // Each teacher's pieces, counted, so a card says its hours when there is more than one.
    for (const c of all) c.pieces = all.filter((x) => x.teacherId === c.teacherId).length;
    const placed = new Set(all.filter((c) => c.kind === 'room').map((c) => c.teacherId));
    // ROOMS-701: an active teacher with no room and no hours on shift is one card with no days.
    for (const t of teachers) {
        if (placed.has(t.id) || all.some((c) => c.teacherId === t.id)) continue;
        all.push({ key: `${t.id}|none`, teacherId: t.id, name: nameOf(t), role: roleWord(t.role, words), kind: 'none', roomId: null, blockIds: [], weekdays: [], start: null, end: null, from: null, until: null, cycle: '', pieces: 1 });
    }
    all.sort(cardOrder);
    const groups = youngestFirst(data?.ageGroups, rooms);
    /** @type {Map<string, Column[]>} */
    const grouped = new Map();
    for (const room of rooms) {
        const cards = all.filter((c) => c.roomId === room.id);
        if (room.active === false && !cards.length) continue;
        const group = groupNames(room, groups, words);
        const column = { id: room.id, name: nameOf(room), group, inactive: room.active === false, cards };
        grouped.set(group, [...(grouped.get(group) ?? []), column]);
    }
    return {
        groups: [...grouped].map(([name, list]) => ({ key: name, name, rooms: list })),
        notPlaced: all.filter((c) => c.roomId === null),
        cards: new Map(all.map((c) => [c.key, c]))
    };
}

/**
 * Cards by name, then the earlier piece first.
 * @param {Card} a
 * @param {Card} b
 */
function cardOrder(a, b) {
    return compareNames(a.name, b.name) || (a.weekdays[0] ?? 8) - (b.weekdays[0] ?? 8) || String(a.start).localeCompare(String(b.start));
}

/**
 * ROOMS-701: a card's days, one mark per day the center opens, covered or not, and the same in words:
 * "Mondays to Fridays", "Mondays and Wednesdays", "No days yet".
 * @param {Card} card
 * @param {Records | null | undefined} data
 * @returns {{ marks: { key: string, letter: string, on: boolean }[], words: string }}
 */
export function cardDays(card, data) {
    const open = weekDays(data?.center);
    const shown = [...new Set([...open, ...card.weekdays])].sort((a, b) => a - b);
    return {
        marks: shown.map((d) => ({ key: `d${d}`, letter: DAY_LETTERS[d], on: card.weekdays.includes(d) })),
        words: daysWords(card.weekdays)
    };
}

/**
 * "Mondays to Fridays" for a run of three or more, else "Mondays and Wednesdays"; "No days yet" for none.
 * @param {readonly number[]} days
 */
export function daysWords(days) {
    const list = [...days].sort((a, b) => a - b);
    if (!list.length) return 'No days yet';
    const names = list.map((d) => `${DAY_NAMES[d]}s`);
    const run = list.length >= 3 && list.every((d, i) => i === 0 || d === list[i - 1] + 1);
    if (run) return `${names[0]} to ${names[names.length - 1]}`;
    return names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0];
}

/**
 * ROOMS-701: what a card says under its name: its role, and its hours when the teacher has more than one
 * piece, its start or end when it has one ahead ("from Jan 5", "until Jan 4").
 * @param {Card} card
 * @param {DateText} today
 */
export function cardLine(card, today) {
    const parts = [card.role];
    // R45: in a center whose weeks take turns, which of them ("Week 1"), so a teacher in both weeks isn't two cards alike.
    if (card.cycle) parts.push(card.cycle);
    if (card.pieces > 1 && card.start && card.end) parts.push(spoken(card.start, card.end));
    if (card.from) parts.push(`from ${shortDate(card.from, today)}`);
    if (card.until) parts.push(`until ${shortDate(card.until, today)}`);
    return parts.join(' · ');
}

// ---------- the counts (ROOMS-703) ----------

/** @type {WeakMap<object, Records>} */
const usualKept = new WeakMap();

/**
 * The records as a usual week: without the absences, covers and one-day changes of any single day, so the
 * counts are who usually works where. Kept per data set, so the rules hold it once.
 * @param {Records} data
 * @returns {Records}
 */
export function usualOf(data) {
    let usual = usualKept.get(data);
    if (!usual) {
        usual = { ...data, absences: [], covers: [], dayChanges: [] };
        usualKept.set(data, usual);
    }
    return usual;
}

/**
 * ROOMS-703: the first day from today on that falls on `weekday` and is open as usual (no special day
 * closing it), where the counts are read; null when none is found within ten weeks.
 * @param {Records} data
 * @param {DateText} today
 * @param {number} weekday
 * @returns {DateText | null}
 */
export function countDay(data, today, weekday) {
    const usual = usualOf(data);
    const first = addDays(today, (weekday - weekdayOf(today) + 7) % 7);
    for (let w = 0; w < LOOK_WEEKS; w++) {
        const date = addDays(first, 7 * w);
        if (!planDay(usual, date).closed) return date;
    }
    return null;
}

/**
 * ROOMS-703: each room's usual count on a date, from the rules: how many people its usual blocks put in it
 * (usualRoomBlocks), how many it needs at most (the planned day's need), and whether it is short at any
 * time (the planned day's under or no lead). A room the rules can't judge has need null.
 * @param {Records} data
 * @param {DateText} date
 * @returns {Map<Id, Count>}
 */
export function roomCounts(data, date) {
    const usual = usualOf(data);
    const plan = planDay(usual, date);
    /** @type {Map<Id, Set<Id>>} */
    const people = new Map();
    for (const b of usualRoomBlocks(usual, date)) people.set(b.roomId, (people.get(b.roomId) ?? new Set()).add(b.teacherId));
    /** @type {Map<Id, Count>} */
    const out = new Map();
    for (const p of plan.rooms) {
        if (p.kind === 'program') continue;
        const needs = p.required.map((r) => r.need);
        const need = p.needUnknown || !needs.length || needs.some((n) => n === null) ? null : Math.max(.../** @type {number[]} */ (needs));
        out.set(p.roomId, { have: people.get(p.roomId)?.size ?? 0, need, short: p.under.length > 0 || p.noLead.length > 0 });
    }
    return out;
}

/**
 * ROOMS-703: the records as they would be with a card moved to room `to` (null: Not placed) on the days
 * given, for the counts before it is let go. A card with no blocks gets the center's hours on those days.
 * @param {Records} data
 * @param {Card} card
 * @param {Id | null} to
 * @param {readonly number[]} weekdays the days moved
 * @returns {Records}
 */
export function wouldBe(data, card, to, weekdays) {
    const usual = usualOf(data);
    const ids = new Set(card.blockIds);
    const kind = to ? 'room' : 'onShift';
    /** @type {UsualBlock[]} */
    const blocks = (usual.usualBlocks ?? []).map((b) => (ids.has(b.id) && weekdays.includes(Number(b.weekday)) ? { ...b, kind, roomId: to } : b));
    const { openTime, closeTime } = data.center ?? {};
    if (!card.blockIds.length && to && openTime && closeTime) {
        for (const weekday of weekdays) blocks.push({ id: `would-${card.teacherId}-${weekday}`, teacherId: card.teacherId, kind: 'room', roomId: to, weekday, start: openTime, end: closeTime });
    }
    return { ...usual, usualBlocks: blocks };
}

/**
 * ROOMS-715: each room's usual count across the week, from the rules on each open weekday's first usual day
 * (roomCounts): the day it is furthest from its need gives the count ("1 of 2"), and the days it is short at
 * any time are listed (`shortDays`), so a room short on Tuesdays alone says so. A need unknown on any day
 * is unknown for the week. `days` is how many weekdays were counted.
 * @param {Records} data
 * @param {DateText} today
 * @param {readonly number[]} weekdays the days the center opens
 * @param {(weekday: number) => Records} [records] the records counted on each day (a move's, ROOMS-716)
 * @returns {Map<Id, Count>}
 */
export function weekCounts(data, today, weekdays, records = () => data) {
    /** @type {Map<Id, { weekday: number, count: Count }[]>} */
    const byRoom = new Map();
    let days = 0;
    for (const weekday of weekdays) {
        const date = countDay(data, today, weekday);
        if (!date) continue;
        days++;
        for (const [id, count] of roomCounts(records(weekday), date)) byRoom.set(id, [...(byRoom.get(id) ?? []), { weekday, count }]);
    }
    /** @type {Map<Id, Count>} */
    const out = new Map();
    for (const [id, list] of byRoom) {
        const unknown = list.some((x) => x.count.need === null);
        const gap = (/** @type {Count} */ c) => (unknown ? c.have : c.have - Number(c.need));
        const tightest = list.reduce((a, b) => (gap(b.count) < gap(a.count) ? b : a)).count;
        const shortDays = list.filter((x) => x.count.short).map((x) => x.weekday);
        out.set(id, { have: tightest.have, need: unknown ? null : tightest.need, short: shortDays.length > 0, shortDays, days });
    }
    return out;
}

/**
 * ROOMS-703, ROOMS-715: how a count says it is short: ", short at times" on one day; across the week,
 * ", short on Tue, Thu", or ", short every day" when it is short on each day counted.
 * @param {Count | null | undefined} c
 */
export function shortWords(c) {
    if (!c?.short) return '';
    if (!c.shortDays) return ', short at times';
    if (c.shortDays.length >= (c.days ?? 0) && c.shortDays.length > 1) return ', short every day';
    return `, short on ${c.shortDays.map((d) => DAY_SHORT[d]).join(', ')}`;
}

/**
 * ROOMS-703, ROOMS-716: what moving `card` to `to` does to the two rooms: each room's count now and as it
 * would be. On one day (`weekday`), that day when it moves, else the first day that moves; on every day
 * (`weekday` null), across the week the center opens, as weekCounts gives it. Only the days moved
 * (`weekdays`, all of the card's when not given) move.
 * @param {Records} data
 * @param {DateText} today
 * @param {Card} card
 * @param {Id | null} to
 * @param {number | null} weekday the day the board's counts are shown for; null for every day
 * @param {readonly number[]} [weekdays] the days moved
 * @returns {{ date: DateText | null, weekday: number | null, rooms: { id: Id, now: Count | null, then: Count | null }[] }}
 */
export function moveCounts(data, today, card, to, weekday, weekdays) {
    const ids = /** @type {Id[]} */ ([card.roomId, to].filter((x, i, list) => x && list.indexOf(x) === i));
    const moved = weekdays ?? (card.weekdays.length ? card.weekdays : weekDays(data.center));
    if (weekday === null) {
        const open = weekDays(data.center);
        const now = weekCounts(data, today, open);
        // Built once, so the rules plan each day of it once.
        const would = wouldBe(data, card, to, moved);
        const then = weekCounts(data, today, open, () => would);
        const date = open.map((d) => countDay(data, today, d)).find(Boolean) ?? null;
        if (!date) return { date, weekday, rooms: [] };
        return { date, weekday, rooms: ids.map((id) => ({ id, now: now.get(id) ?? null, then: then.get(id) ?? null })) };
    }
    // The shown day when it moves; else the first day that does, so the line never reads as if nothing moved.
    const own = card.weekdays.length ? moved : null;
    const day = !own || own.includes(weekday) ? weekday : own[0] ?? card.weekdays[0];
    const date = countDay(data, today, day);
    if (!date) return { date, weekday: day, rooms: [] };
    const now = roomCounts(data, date);
    const then = roomCounts(wouldBe(data, card, to, moved.includes(day) ? [day] : []), date);
    return { date, weekday: day, rooms: ids.map((id) => ({ id, now: now.get(id) ?? null, then: then.get(id) ?? null })) };
}

/**
 * "2 of 2", or "2 of ?" when the need can't be worked out (R6).
 * @param {Count | null} c
 */
export function countWords(c) {
    if (!c) return '';
    return `${c.have} of ${c.need ?? '?'}`;
}

/**
 * ROOMS-703, ROOMS-716: the line a move shows before it is let go, naming both rooms: "On Mondays: Infants 3
 * would be 2 of 2 · Infants 1 would be 1 of 2, short at times"; on every day, "Every day: Infants 3 would be
 * 2 of 2 · Infants 1 would be 1 of 2, short on Tue, Thu".
 * @param {Records} data
 * @param {ReturnType<typeof moveCounts>} counts
 */
export function moveLine(data, counts) {
    if (!counts.date) return '';
    const parts = counts.rooms.map((r) => {
        const room = (data.rooms ?? []).find((x) => x.id === r.id);
        return `${nameOf(room)} would be ${countWords(r.then)}${shortWords(r.then)}`;
    });
    if (!parts.length) return '';
    return `${counts.weekday === null ? 'Every day' : `On ${DAY_NAMES[counts.weekday]}s`}: ${parts.join(' · ')}`;
}

/**
 * One dot per person a room needs, filled for each there (D184, as on Coverage); none when the need is unknown.
 * @param {Count | null} c
 * @param {string} key
 * @returns {{ key: string, className: string }[]}
 */
export function dotsOf(c, key) {
    if (!c || c.need === null) return [];
    return Array.from({ length: c.need }, (_, i) => ({ key: `${key}-${i}`, className: `dot${i < c.have ? ' dot_there' : ''}` }));
}

// ---------- a move (ROOMS-704 to ROOMS-708) ----------

/**
 * ROOMS-706: the hand changes on Coverage a move keeps: the teacher's covers and one-day changes on the
 * days moved, from the start date on, as far as the records held reach.
 * @param {Records | null | undefined} data
 * @param {Id} teacherId
 * @param {DateText} from
 * @param {readonly number[]} weekdays
 */
export function keptChanges(data, teacherId, from, weekdays) {
    const mine = (/** @type {{ teacherId?: Id, date?: DateText }} */ x) => x.teacherId === teacherId && isDate(x.date)
        && /** @type {DateText} */ (x.date) >= from && (!weekdays.length || weekdays.includes(weekdayOf(/** @type {DateText} */ (x.date))));
    return (data?.covers ?? []).filter(mine).length + (data?.dayChanges ?? []).filter(mine).length;
}

/**
 * ROOMS-707: the first day on or after `from` that a move applies on: one of its days the center is open.
 * @param {Records | null | undefined} data
 * @param {DateText} from
 * @param {readonly number[]} weekdays
 * @returns {DateText | null}
 */
export function firstDayOf(data, from, weekdays) {
    for (let i = 0; i < 7 * LOOK_WEEKS; i++) {
        const date = addDays(from, i);
        if (weekdays.includes(weekdayOf(date)) && isOpenOn(data?.center, date)) return date;
    }
    return null;
}

/**
 * ROOMS-707: whether the records held reach the first day a move applies, so its message (MSG-700) and
 * the hand changes it keeps (ROOMS-706) are read from that day's own records (ACT-2).
 * @param {Records | null | undefined} data
 * @param {DateText | null} firstDay
 */
export function holdsDay(data, firstDay) {
    return !firstDay || isHeld(data?.range, firstDay);
}

/**
 * ROOMS-704, ROOMS-705: a card moved to room `to` (null: Not placed), from the day the admin picked, on the
 * days chosen (all of its days when none are given), as one change, or why not. The old room keeps the days
 * before it (TEACH-9: each block already in use ends the day before and a new one starts that day, by the
 * usual schedule's own save), and the hours, breaks and planning time stay as they are. A card with no
 * days is given the center's hours on the days chosen. Nothing is sent until a day is picked.
 * @param {Records | null | undefined} data
 * @param {DateText} today
 * @param {Move} move
 * @returns {Planned}
 */
export function planPlacing(data, today, { card, to, from, weekdays }) {
    const words = data?.words;
    const days = card.weekdays.length ? (weekdays?.length ? card.weekdays.filter((d) => weekdays.includes(d)) : card.weekdays) : [...(weekdays ?? [])];
    if (!from || !isDate(from)) return { ok: false, why: 'Pick the day it starts.', field: 'from' };
    if (from < today) return { ok: false, why: 'Pick today or a later day.', field: 'from' };
    if (!days.length) return { ok: false, why: 'Keep at least one day filled.', field: 'weekdays' };
    if ((card.roomId ?? null) === (to ?? null)) return { ok: true, change: null, said: 'Nothing changed.' };
    const room = to ? (data?.rooms ?? []).find((r) => r.id === to) : null;
    if (to && (!room || room.active === false)) return { ok: false, why: `Choose an active ${word('room', words)}.`, field: 'to' };
    if (card.from && card.from > from) return { ok: false, why: `This piece starts ${shortDate(card.from, today)}. Pick that day or a later one.`, field: 'from' };
    if (card.until && card.until < from) return { ok: false, why: `This piece ends ${shortDate(card.until, today)}, before that day.`, field: 'from' };
    /** @type {object[]} */
    const changes = [];
    const blocks = (data?.usualBlocks ?? []).filter((b) => card.blockIds.includes(b.id) && days.includes(Number(b.weekday)));
    if (card.blockIds.length) {
        for (const b of blocks) {
            const block = { id: b.id, weekday: Number(b.weekday), kind: to ? 'room' : 'onShift', roomId: to, start: b.start, end: b.end, repeats: b.repeats, weeks: b.weeks };
            const plan = planChange(data, from, { action: 'save', teacherId: b.teacherId, block }, today);
            if (!plan.ok) return { ok: false, why: plan.why, field: 'to' };
            if (plan.change) changes.push(...(plan.change.type === 'saveRecords' ? /** @type {object[]} */ (plan.change['changes']) : [plan.change]));
        }
    } else {
        const { openTime, closeTime } = data?.center ?? {};
        for (const weekday of days) {
            const block = { weekday, kind: 'room', roomId: to, start: openTime ?? '', end: closeTime ?? '' };
            const plan = planChange(data, from, { action: 'save', teacherId: card.teacherId, block }, today);
            if (!plan.ok) return { ok: false, why: plan.why, field: 'to' };
            if (plan.change) changes.push(plan.change);
        }
    }
    if (!changes.length) return { ok: true, change: null, said: 'Nothing changed.' };
    // Only some of the card's days: the history names them (ROOMS-708).
    const some = card.weekdays.length > 0 && days.length < card.weekdays.length;
    const firstDay = firstDayOf(data, from, days);
    const where = room ? nameOf(room) : 'Not placed';
    const said = `Moving ${card.name} to ${where} from ${shortDate(from, today)}.`;
    const done = `Moved ${card.name} to ${where} from ${shortDate(from, today)}.`;
    return {
        ok: true,
        change: { type: 'saveRecords', changes, how: 'usualRoom', teacherId: card.teacherId, roomId: to, startDate: from, firstDay, weekdays: days, days: [some ? daysWords(days) : '', card.cycle].filter(Boolean).join(', ') },
        said,
        done,
        kept: keptChanges(data, card.teacherId, from, days),
        firstDay
    };
}

/**
 * ROOMS-709: the board's search: the rooms and cards whose names hold what is typed (case and accents
 * aside), the first of them to jump to.
 * @param {Board} board
 * @param {string | null | undefined} query
 * @param {(text: string) => string} plain
 * @returns {{ rooms: Set<Id>, cards: Set<string>, first: string | null }}
 */
export function found(board, query, plain) {
    const wanted = plain(String(query ?? '').trim());
    /** @type {Set<Id>} */
    const rooms = new Set();
    /** @type {Set<string>} */
    const cards = new Set();
    let first = null;
    if (!wanted) return { rooms, cards, first };
    for (const c of board.notPlaced) {
        if (plain(c.name).includes(wanted)) {
            cards.add(c.key);
            first ??= NOT_PLACED;
        }
    }
    for (const g of board.groups) {
        for (const col of g.rooms) {
            const hit = plain(col.name).includes(wanted);
            if (hit) rooms.add(col.id);
            for (const c of col.cards) if (plain(c.name).includes(wanted)) cards.add(c.key);
            if ((hit || col.cards.some((c) => cards.has(c.key))) && first === null) first = col.id;
        }
    }
    return { rooms, cards, first };
}
