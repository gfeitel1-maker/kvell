import { word, Word, aWord } from 'c/kvellWords';
import { spoken } from 'c/kvellGrid';
import { coverPlaceId } from 'c/coveragePlaces';
import type { DayPlan, Frozen, Id, Records, TimeText } from 'kvell/types';
import type { CenterWords } from 'c/kvellWords';

/** a stretch of a teacher's day, or one of Assign cover's facts */
export type Where = { status?: string, place?: string, roomId?: Id | null, roomIds?: Id[], coverId?: Id | null, covering?: unknown, meetingId?: Id | null, start?: TimeText, end?: TimeText };
/** how the caller names places */
export type Places = { name?: (id: Id | null | undefined) => string, isProgram?: (id: Id | null | undefined) => boolean, here?: string, meeting?: (id: Id | null | undefined) => string };
export type WhereWords = { kind: string, mark: string, label: string, text: string, said: string };

/**
 * Where a teacher is, and why, worded once in the center's words (D3, D48): a stretch of their day
 * (planDay's segments, or the messages' stretches) or one of Assign cover's facts (coverOptions,
 * R14). A teacher's week, Assign cover, the messages to teachers and the AI connector all say it
 * from here, so they never drift apart. Plain TypeScript with no Salesforce imports.
 *
 * `places` names the places: { name(id), isProgram(id)?, here? }. `name` gives a room's or special
 * program's name as the caller shows it; `isProgram` (optional) adds ", a special program" when a
 * cover is said aloud (TEACH-54); `here` is the word for the place being covered ("room", or the
 * center's word for a special program), used for "Already in this room". Defaults to the room word.
 *
 * Types: written in TypeScript (`npm run types`), from core/types/kvell.d.ts.
 */

/** Every kind of place, each also the CSS mark's kind (`seg_<kind>`). */
export const WHERE_KINDS = Object.freeze(['room', 'cover', 'break', 'planning', 'onShift', 'notScheduled', 'here', 'absent', 'notHere', 'conflict', 'meeting']);

// Assign cover's facts (coverOptions' statuses) as kinds of place.
const FROM_STATUS: Readonly<Record<string, string | undefined>> = Object.freeze({
    onShift: 'onShift',
    notScheduled: 'notScheduled',
    inThisRoom: 'here',
    inRoom: 'room',
    covering: 'cover',
    break: 'break',
    planning: 'planning',
    meeting: 'meeting',
    absent: 'absent',
    notHere: 'notHere',
    doubleBooked: 'conflict'
});

// The shared teacher marks (U13, SHOW-42): a break or planning is white with a line; double-booked is
// the problem mark (D59, D62), never the "under" hatch. Not scheduled and already here aren't drawn.
const MARKS: Readonly<Record<string, string>> = Object.freeze({
    room: 'kv-mark-ok',
    cover: 'kv-mark-cover',
    break: 'kv-mark-break',
    planning: 'kv-mark-break',
    // R44: out of the room, as on a break, so the same mark.
    meeting: 'kv-mark-break',
    onShift: 'kv-mark-shift',
    absent: 'kv-mark-absent',
    // R61: nothing to fix by itself, so plain grey; planned then, a teacher's week draws the problem mark.
    notHere: 'kv-mark-away',
    conflict: 'kv-mark-double',
    notScheduled: '',
    here: ''
});

/** SHOW-820: what is said of someone who can't be here (R61): never why, where, or whose they are then. */
export const NOT_AVAILABLE = 'Not available';

/** "a", "a and b", "a, b and c". */
function listed(items: string[]): string {
    return items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

/** The kind of place a stretch or a fact is: one of WHERE_KINDS. Anything unknown reads as double-booked. */
export function whereKind(where: Where | null | undefined): string {
    // A status that isn't one of coverOptions' reads as double-booked, as its line says.
    if (where?.status !== undefined) return FROM_STATUS[where.status] ?? 'conflict';
    switch (where?.place) {
        case 'room':
            // The switch read where.place, so where is there.
            return (where as Where).coverId || (where as Where).covering ? 'cover' : 'room';
        case 'break':
        case 'planning':
        case 'meeting':
        case 'onShift':
        case 'absent':
        case 'notHere':
            // The case has just said what the place is.
            return ((where as Where).place as string);
        default:
            return 'conflict';
    }
}

/**
 * Where a teacher is, in the center's words:
 *   kind   one of WHERE_KINDS, for the CSS mark's kind (`seg_<kind>`)
 *   mark   the shared mark's class ("kv-mark-break"), empty for a kind that isn't drawn
 *   label  short, on a block in a grid: "Twos 2", "Covering Twos 2", "Break", "On shift"
 *   text   on a line of its own: "In Twos 2", "On break", "On shift, not in a room"
 *   said   in a sentence, for a screen reader: "in Twos 2", "on break", "on shift, in no room"
 */
export function whereWords(where: Where | null | undefined, words: CenterWords, places: Places = {}): WhereWords {
    const kind = whereKind(where);
    const name: (id: Id | null | undefined) => string = (id) => (places.name ? places.name(id) : String(id ?? ''));
    const here = places.here || word('room', words);
    const at = where?.roomId;
    const texts: (label: string, text: string, said: string) => WhereWords = (label, text, said) => ({ kind, mark: MARKS[kind], label, text, said });
    switch (kind) {
        case 'room':
            return texts(name(at), `In ${name(at)}`, `in ${name(at)}`);
        case 'cover': {
            const program = places.isProgram?.(at) ? `, ${aWord('program', words)}` : '';
            return texts(`${Word('covering', words)} ${name(at)}`, `${Word('covering', words)} ${name(at)}`, `${word('covering', words)} ${name(at)}${program}`);
        }
        case 'break':
            return texts(Word('break', words), `On ${word('break', words)}`, `on ${word('break', words)}`);
        case 'planning':
            return texts(Word('planning', words), Word('planning', words), word('planning', words));
        case 'meeting': {
            // R44: the meeting's own name when the caller knows it ("Staff meeting"), else the center's word.
            const named = places.meeting?.(where?.meetingId)?.trim();
            const label = named || Word('meeting', words);
            return texts(label, `In ${named ? `"${named}"` : aWord('meeting', words)}`, `in ${named ? `"${named}"` : aWord('meeting', words)}`);
        }
        case 'onShift':
            return texts('On shift', `On shift, not in ${aWord('room', words)}`, `on shift, in no ${word('room', words)}`);
        case 'notScheduled':
            return texts('Not scheduled', 'Not scheduled', 'not scheduled');
        case 'here':
            return texts(`Already in this ${here}`, `Already in this ${here}`, `already in this ${here}`);
        case 'absent':
            return texts(Word('absent', words), Word('absent', words), word('absent', words));
        case 'notHere':
            return texts(NOT_AVAILABLE, NOT_AVAILABLE, 'not available');
        default: {
            const names = listed((where?.roomIds ?? []).map(name));
            if (!names) return texts('Double-booked', 'Double-booked', 'double-booked');
            return texts(`Double-booked: ${names}`, `Double-booked (${names})`, `double-booked in ${names}, counted in neither`);
        }
    }
}

/**
 * Where the teacher is, said to the teacher in a message (MSG): in a sentence ("now in Infants 1",
 * "now on planning time") or on a list line ("9:00 AM to 10:00 AM: Infants 1").
 */
export function toTeacher(where: Where | null | undefined, words: CenterWords, places: Places = {}, inSentence: boolean = false): string {
    const name: (id: Id | null | undefined) => string = (id) => (places.name ? places.name(id) : String(id ?? ''));
    // A room, a cover and the rest are kinds of a stretch that is there; only the default may have none.
    switch (whereKind(where)) {
        case 'room':
            // A room is a kind only a stretch that is there has (whereKind).
            return `${inSentence ? 'in ' : ''}${name((where as Where).roomId)}`;
        case 'cover':
            // A cover is a kind only a stretch that is there has (whereKind).
            return `${word('covering', words)} ${name((where as Where).roomId)}`;
        case 'break':
            return `${inSentence ? 'on ' : ''}${word('break', words)}`;
        case 'planning':
            return `${inSentence ? 'on ' : ''}${word('planning', words)}`;
        case 'onShift':
            return inSentence ? 'on shift' : `on shift, not placed in ${aWord('room', words)}`;
        case 'meeting': {
            // R44: the meeting's own name when the caller knows it: "in Staff meeting".
            const named = places.meeting?.(where?.meetingId)?.trim();
            return `${inSentence ? 'in ' : ''}${named || aWord('meeting', words)}`;
        }
        case 'absent':
            return `marked ${word('absent', words)}`;
        case 'notHere':
            return 'not available';
        default:
            // A place Kvell doesn't know passes through as it came, never quietly changed (DATA-2).
            if (where?.place !== 'conflict' && typeof where?.place === 'string') return where.place;
            return `placed in ${(where?.roomIds ?? []).map(name).join(' and ')} at once`;
    }
}

/**
 * Assign cover's group headings (D98, SHOW-100), by the rules' COVER_GROUPS keys: "Free then", "On a break or
 * planning time then", "In another room then", "Not scheduled then", "Already in this room then",
 * "Absent then". `here` is the word for the place being covered.
 * @param meeting someone in the group is in a meeting then (R44): the heading says so
 */
export function groupHeading(key: string, words: CenterWords, here?: string, meeting: boolean = false): string | undefined {
    // Keys come from the rules' COVER_GROUPS, each one listed here.
    return ({
        free: 'Free then',
        away: meeting
            ? `On ${aWord('break', words)}, ${word('planning', words)} or in ${aWord('meeting', words)} then`
            : `On ${aWord('break', words)} or ${word('planning', words)} then`,
        elsewhere: `In another ${word('room', words)} then`,
        off: 'Not scheduled then',
        here: `Already in this ${here || word('room', words)} then`,
        absent: `${Word('absent', words)} then`,
        notHere: `${NOT_AVAILABLE} then`
    } as Record<string, string | undefined>)[key];
}

/**
 * What choosing a teacher would do to another room, said once for Assign cover and one teacher's
 * week: "Infants 1 would be 1 under, " with the times apart, so they never wrap in the middle (U2).
 */
export function effectText(effect: { roomId: Id, kind: string, short?: number, start: TimeText, end: TimeText }, words: CenterWords, name: (id: Id) => string): { text: string, when: string } {
    const room = name(effect.roomId);
    const text = effect.kind === 'under' ? `${room} would be ${effect.short} ${word('under', words)}, ` : `${room} would have no ${word('lead', words)}, `;
    return { text, when: spoken(effect.start, effect.end) };
}

/** Their break or planning time a cover would take, as a fact (SHOW-86): [{ text, when, after }]. */
export function lostTimes(facts: readonly Where[] | null | undefined, words: CenterWords): { text: string, when: string, after: string }[] {
    return (facts ?? [])
        .filter((f) => f.status === 'break' || f.status === 'planning')
        // The filter kept only a break or planning, so status is there.
        .map((f) => ({ text: `Their ${word(f.status as string, words)}, `, when: spoken(f.start, f.end), after: ', would be lost' }));
}

/**
 * R37, SHOW-159 (D154): when a teacher is available that day, as a plain fact ("Available 8:00 AM to
 * 12:00 PM and 1:00 PM to 3:00 PM"), from coverOptions' `available`; '' when they marked none. Never
 * used to order, filter or mark anyone (D23).
 */
export function availableText(available: readonly { start: TimeText, end: TimeText }[] | null | undefined): string {
    const times = (available ?? []).map((a) => spoken(a.start, a.end));
    if (!times.length) return '';
    return `Available ${times.length > 1 ? `${times.slice(0, -1).join(', ')} and ${times[times.length - 1]}` : times[0]}`;
}

/** A cover during the teacher's absence (R3), or while they aren't available (R61), fills nothing: said when any of the facts is one, else ''. */
export function absentText(facts: readonly Where[] | null | undefined, words: CenterWords): string {
    const then = (status: string): boolean => (facts ?? []).some((f) => f.status === status);
    if (then('absent')) return `${Word('absent', words)} then, so this won't count`;
    return then('notHere') ? `${NOT_AVAILABLE} then, so this won't count` : '';
}

/** A time a plan has someone while they aren't available (R61): the rooms and special programs, and the covers, that don't have them then. */
export type PlannedAway = { teacherId: Id, start: TimeText, end: TimeText, roomIds: Id[], coverIds: Id[] };

/**
 * SHOW-820: each time a day's plan has someone while they aren't available, as the rules found them
 * (R61's plannedNotHere), so no screen works it out itself; none where nobody has such a time. The rules
 * name a special program only by its cover (their roomIds are rooms), so each cover's place is added.
 */
export function plannedAway(plan: Frozen<DayPlan> | DayPlan | null | undefined, data: Records): PlannedAway[] {
    // The rules name the teacher, the times, the rooms and the covers of each (docs/rules.md, "Problem kinds").
    const found = (plan?.problems ?? []).filter((p) => p.kind === 'plannedNotHere') as unknown as PlannedAway[];
    if (!found.length) return found;
    const covers = new Map((data.covers ?? []).map((c) => [c.id, c]));
    return found.map((p) => {
        const places = p.coverIds.map((id) => coverPlaceId(covers.get(id) ?? {})).filter(Boolean) as Id[];
        return { ...p, roomIds: [...new Set([...p.roomIds, ...places])] };
    });
}

/** SHOW-820: such a time in a sentence: "Not available 1:00 PM to 4:00 PM, so their time in Twos 1 then doesn't count." */
export function plannedAwayText(p: PlannedAway, name: (id: Id) => string): string {
    const rooms = listed(p.roomIds.map(name));
    return `${NOT_AVAILABLE} ${spoken(p.start, p.end)}, so their time ${rooms ? `in ${rooms} ` : ''}then doesn't count.`;
}

/**
 * SHOW-823: a quiet note that the times someone isn't available may be a little old, for those the door
 * names (`mayHaveChanged`, given only to a person who may know it); '' for anyone else.
 */
export function mayHaveChangedText(data: Records | null | undefined, teacherId: Id | null | undefined): string {
    return data?.mayHaveChanged?.includes(teacherId as Id) ? `The times they aren't available may have changed.` : '';
}

/**
 * One teacher's facts for a stretch, each on a line with its times ("In Threes 2, 9:00 AM to 10:00
 * AM"); a partial fit (SHOW-101) is one line saying each part in turn, the last running to the end:
 * "Free 10:45 AM to 11:00 AM, then in Threes 2". On shift and in no room is "free" there, as its
 * group is named.
 */
export function factLines(facts: readonly Where[] | null | undefined, partial: boolean, words: CenterWords, places: Places = {}): string[] {
    const list = facts ?? [];
    if (!partial) return list.map((f) => `${whereWords(f, words, places).text}, ${spoken(f.start, f.end)}`);
    const part: (f: Where) => string = (f) => (whereKind(f) === 'onShift' ? 'free' : whereWords(f, words, { ...places, isProgram: undefined }).said);
    const line = list
        .map((f, i) => {
            const what = part(f);
            const said = i === 0 ? what.charAt(0).toUpperCase() + what.slice(1) : `then ${what}`;
            return i === list.length - 1 ? said : `${said} ${spoken(f.start, f.end)}`;
        })
        .join(', ');
    return line ? [line] : [];
}
