// @ts-check
/** @import { Id, TimeText } from 'kvell/types' */
/** @import { CenterWords } from 'c/kvellWords' */
import { word, Word, aWord } from 'c/kvellWords';
import { spoken } from 'c/kvellGrid';

/**
 * Where a teacher is, and why, worded once in the center's words (D3, D48): a stretch of their day
 * (planDay's segments, or the messages' stretches) or one of Assign cover's facts (coverOptions,
 * R14). A teacher's week, Assign cover, the messages to teachers and the AI connector all say it
 * from here, so they never drift apart. Plain JavaScript with no Salesforce imports.
 *
 * `places` names the places: { name(id), isProgram(id)?, here? }. `name` gives a room's or special
 * program's name as the caller shows it; `isProgram` (optional) adds ", a special program" when a
 * cover is said aloud (TEACH-54); `here` is the word for the place being covered ("room", or the
 * center's word for a special program), used for "Already in this room". Defaults to the room word.
 *
 * Types: written as comments the TypeScript checker reads (`npm run types`), from core/types/kvell.d.ts.
 * @typedef {{ status?: string, place?: string, roomId?: Id | null, roomIds?: Id[], coverId?: Id | null, covering?: unknown, meetingId?: Id | null, start?: TimeText, end?: TimeText }} Where a stretch of a teacher's day, or one of Assign cover's facts
 * @typedef {{ name?: (id: Id | null | undefined) => string, isProgram?: (id: Id | null | undefined) => boolean, here?: string, meeting?: (id: Id | null | undefined) => string }} Places how the caller names places
 * @typedef {{ kind: string, mark: string, label: string, text: string, said: string }} WhereWords
 */

/** Every kind of place, each also the CSS mark's kind (`seg_<kind>`). */
export const WHERE_KINDS = Object.freeze(['room', 'cover', 'break', 'planning', 'onShift', 'notScheduled', 'here', 'absent', 'conflict', 'meeting']);

// Assign cover's facts (coverOptions' statuses) as kinds of place.
/** @type {Readonly<Record<string, string | undefined>>} */
const FROM_STATUS = Object.freeze({
    onShift: 'onShift',
    notScheduled: 'notScheduled',
    inThisRoom: 'here',
    inRoom: 'room',
    covering: 'cover',
    break: 'break',
    planning: 'planning',
    meeting: 'meeting',
    absent: 'absent',
    doubleBooked: 'conflict'
});

// The shared teacher marks (U13, SHOW-42): a break or planning is white with a line; double-booked is
// the problem mark (D59, D62), never the "under" hatch. Not scheduled and already here aren't drawn.
/** @type {Readonly<Record<string, string>>} */
const MARKS = Object.freeze({
    room: 'kv-mark-ok',
    cover: 'kv-mark-cover',
    break: 'kv-mark-break',
    planning: 'kv-mark-break',
    // R44: out of the room, as on a break, so the same mark.
    meeting: 'kv-mark-break',
    onShift: 'kv-mark-shift',
    absent: 'kv-mark-absent',
    conflict: 'kv-mark-double',
    notScheduled: '',
    here: ''
});

/**
 * "a", "a and b", "a, b and c".
 * @param {string[]} items
 * @returns {string}
 */
function listed(items) {
    return items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

/**
 * The kind of place a stretch or a fact is: one of WHERE_KINDS. Anything unknown reads as double-booked.
 * @param {Where | null | undefined} where
 * @returns {string}
 */
export function whereKind(where) {
    // A status that isn't one of coverOptions' reads as double-booked, as its line says.
    if (where?.status !== undefined) return FROM_STATUS[where.status] ?? 'conflict';
    switch (where?.place) {
        case 'room':
            // The switch read where.place, so where is there.
            return /** @type {Where} */ (where).coverId || /** @type {Where} */ (where).covering ? 'cover' : 'room';
        case 'break':
        case 'planning':
        case 'meeting':
        case 'onShift':
        case 'absent':
            // The case has just said what the place is.
            return /** @type {string} */ (/** @type {Where} */ (where).place);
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
 * @param {Where | null | undefined} where
 * @param {CenterWords} words
 * @param {Places} [places]
 * @returns {WhereWords}
 */
export function whereWords(where, words, places = {}) {
    const kind = whereKind(where);
    /** @type {(id: Id | null | undefined) => string} */
    const name = (id) => (places.name ? places.name(id) : String(id ?? ''));
    const here = places.here || word('room', words);
    const at = where?.roomId;
    /** @type {(label: string, text: string, said: string) => WhereWords} */
    const texts = (label, text, said) => ({ kind, mark: MARKS[kind], label, text, said });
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
 * @param {Where | null | undefined} where
 * @param {CenterWords} words
 * @param {Places} [places]
 * @param {boolean} [inSentence]
 * @returns {string}
 */
export function toTeacher(where, words, places = {}, inSentence = false) {
    /** @type {(id: Id | null | undefined) => string} */
    const name = (id) => (places.name ? places.name(id) : String(id ?? ''));
    // A room, a cover and the rest are kinds of a stretch that is there; only the default may have none.
    switch (whereKind(where)) {
        case 'room':
            // A room is a kind only a stretch that is there has (whereKind).
            return `${inSentence ? 'in ' : ''}${name(/** @type {Where} */ (where).roomId)}`;
        case 'cover':
            // A cover is a kind only a stretch that is there has (whereKind).
            return `${word('covering', words)} ${name(/** @type {Where} */ (where).roomId)}`;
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
 * @param {string} key
 * @param {CenterWords} words
 * @param {string} [here]
 * @param {boolean} [meeting] someone in the group is in a meeting then (R44): the heading says so
 * @returns {string | undefined}
 */
export function groupHeading(key, words, here, meeting = false) {
    // Keys come from the rules' COVER_GROUPS, each one listed here.
    return /** @type {Record<string, string | undefined>} */ ({
        free: 'Free then',
        away: meeting
            ? `On ${aWord('break', words)}, ${word('planning', words)} or in ${aWord('meeting', words)} then`
            : `On ${aWord('break', words)} or ${word('planning', words)} then`,
        elsewhere: `In another ${word('room', words)} then`,
        off: 'Not scheduled then',
        here: `Already in this ${here || word('room', words)} then`,
        absent: `${Word('absent', words)} then`
    })[key];
}

/**
 * What choosing a teacher would do to another room, said once for Assign cover and one teacher's
 * week: "Infants 1 would be 1 under, " with the times apart, so they never wrap in the middle (U2).
 * @param {{ roomId: Id, kind: string, short?: number, start: TimeText, end: TimeText }} effect
 * @param {CenterWords} words
 * @param {(id: Id) => string} name
 * @returns {{ text: string, when: string }}
 */
export function effectText(effect, words, name) {
    const room = name(effect.roomId);
    const text = effect.kind === 'under' ? `${room} would be ${effect.short} ${word('under', words)}, ` : `${room} would have no ${word('lead', words)}, `;
    return { text, when: spoken(effect.start, effect.end) };
}

/**
 * Their break or planning time a cover would take, as a fact (SHOW-86): [{ text, when, after }].
 * @param {readonly Where[] | null | undefined} facts
 * @param {CenterWords} words
 * @returns {{ text: string, when: string, after: string }[]}
 */
export function lostTimes(facts, words) {
    return (facts ?? [])
        .filter((f) => f.status === 'break' || f.status === 'planning')
        // The filter kept only a break or planning, so status is there.
        .map((f) => ({ text: `Their ${word(/** @type {string} */ (f.status), words)}, `, when: spoken(f.start, f.end), after: ', would be lost' }));
}

/**
 * R37, SHOW-159 (D154): when a teacher is available that day, as a plain fact ("Available 8:00 AM to
 * 12:00 PM and 1:00 PM to 3:00 PM"), from coverOptions' `available`; '' when they marked none. Never
 * used to order, filter or mark anyone (D23).
 * @param {readonly { start: TimeText, end: TimeText }[] | null | undefined} available
 * @returns {string}
 */
export function availableText(available) {
    const times = (available ?? []).map((a) => spoken(a.start, a.end));
    if (!times.length) return '';
    return `Available ${times.length > 1 ? `${times.slice(0, -1).join(', ')} and ${times[times.length - 1]}` : times[0]}`;
}

/**
 * A cover during the teacher's absence fills nothing (R3): said when any of the facts is an absence, else ''.
 * @param {readonly Where[] | null | undefined} facts
 * @param {CenterWords} words
 * @returns {string}
 */
export function absentText(facts, words) {
    return (facts ?? []).some((f) => f.status === 'absent') ? `${Word('absent', words)} then, so this won't count` : '';
}

/**
 * One teacher's facts for a stretch, each on a line with its times ("In Threes 2, 9:00 AM to 10:00
 * AM"); a partial fit (SHOW-101) is one line saying each part in turn, the last running to the end:
 * "Free 10:45 AM to 11:00 AM, then in Threes 2". On shift and in no room is "free" there, as its
 * group is named.
 * @param {readonly Where[] | null | undefined} facts
 * @param {boolean} partial
 * @param {CenterWords} words
 * @param {Places} [places]
 * @returns {string[]}
 */
export function factLines(facts, partial, words, places = {}) {
    const list = facts ?? [];
    if (!partial) return list.map((f) => `${whereWords(f, words, places).text}, ${spoken(f.start, f.end)}`);
    /** @type {(f: Where) => string} */
    const part = (f) => (whereKind(f) === 'onShift' ? 'free' : whereWords(f, words, { ...places, isProgram: undefined }).said);
    const line = list
        .map((f, i) => {
            const what = part(f);
            const said = i === 0 ? what.charAt(0).toUpperCase() + what.slice(1) : `then ${what}`;
            return i === list.length - 1 ? said : `${said} ${spoken(f.start, f.end)}`;
        })
        .join(', ');
    return line ? [line] : [];
}
