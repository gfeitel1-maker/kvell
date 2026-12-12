import { word, Word, aWord } from 'c/kvellWords';
import { spoken } from 'c/kvellGrid';

/**
 * Where a teacher is, and why, worded once in the center's words (D3, D48): a stretch of their day
 * (planDay's segments, or the messages' stretches) or one of Assign cover's facts (coverOptions,
 * R14). The Teachers views, Assign cover, the messages to teachers and the AI connector all say it
 * from here, so they never drift apart. Plain JavaScript with no Salesforce imports.
 *
 * `places` names the places: { name(id), isProgram(id)?, here? }. `name` gives a room's or special
 * program's name as the caller shows it; `isProgram` (optional) adds ", a special program" when a
 * cover is said aloud (TEACH-54); `here` is the word for the place being covered ("room", or the
 * center's word for a special program), used for "Already in this room". Defaults to the room word.
 */

/** Every kind of place, each also the CSS mark's kind (`seg_<kind>`). */
export const WHERE_KINDS = Object.freeze(['room', 'cover', 'break', 'planning', 'onShift', 'notScheduled', 'here', 'absent', 'conflict']);

// Assign cover's facts (coverOptions' statuses) as kinds of place.
const FROM_STATUS = Object.freeze({
    onShift: 'onShift',
    notScheduled: 'notScheduled',
    inThisRoom: 'here',
    inRoom: 'room',
    covering: 'cover',
    break: 'break',
    planning: 'planning',
    absent: 'absent',
    doubleBooked: 'conflict'
});

// The shared teacher marks (U13, SHOW-42): a break or planning is white with a line; double-booked is
// the problem mark (D59, D62), never the "under" hatch. Not scheduled and already here aren't drawn.
const MARKS = Object.freeze({
    room: 'kv-mark-ok',
    cover: 'kv-mark-cover',
    break: 'kv-mark-break',
    planning: 'kv-mark-break',
    onShift: 'kv-mark-shift',
    absent: 'kv-mark-absent',
    conflict: 'kv-mark-double',
    notScheduled: '',
    here: ''
});

/** "a", "a and b", "a, b and c". */
function listed(items) {
    return items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

/** The kind of place a stretch or a fact is: one of WHERE_KINDS. Anything unknown reads as double-booked. */
export function whereKind(where) {
    if (where?.status !== undefined) return FROM_STATUS[where.status] ?? 'conflict';
    switch (where?.place) {
        case 'room':
            return where.coverId || where.covering ? 'cover' : 'room';
        case 'break':
        case 'planning':
        case 'onShift':
        case 'absent':
            return where.place;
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
export function whereWords(where, words, places = {}) {
    const kind = whereKind(where);
    const name = (id) => (places.name ? places.name(id) : String(id ?? ''));
    const here = places.here || word('room', words);
    const at = where?.roomId;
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
 */
export function toTeacher(where, words, places = {}, inSentence = false) {
    const name = (id) => (places.name ? places.name(id) : String(id ?? ''));
    switch (whereKind(where)) {
        case 'room':
            return `${inSentence ? 'in ' : ''}${name(where.roomId)}`;
        case 'cover':
            return `${word('covering', words)} ${name(where.roomId)}`;
        case 'break':
            return `${inSentence ? 'on ' : ''}${word('break', words)}`;
        case 'planning':
            return `${inSentence ? 'on ' : ''}${word('planning', words)}`;
        case 'onShift':
            return inSentence ? 'on shift' : `on shift, not placed in ${aWord('room', words)}`;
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
 */
export function groupHeading(key, words, here) {
    return {
        free: 'Free then',
        away: `On ${aWord('break', words)} or ${word('planning', words)} then`,
        elsewhere: `In another ${word('room', words)} then`,
        off: 'Not scheduled then',
        here: `Already in this ${here || word('room', words)} then`,
        absent: `${Word('absent', words)} then`
    }[key];
}

/**
 * What choosing a teacher would do to another room, said once for Assign cover and one teacher's
 * week: "Infants 1 would be 1 under, " with the times apart, so they never wrap in the middle (U2).
 */
export function effectText(effect, words, name) {
    const room = name(effect.roomId);
    const text = effect.kind === 'under' ? `${room} would be ${effect.short} ${word('under', words)}, ` : `${room} would have no ${word('lead', words)}, `;
    return { text, when: spoken(effect.start, effect.end) };
}

/** Their break or planning time a cover would take, as a fact (SHOW-86): [{ text, when, after }]. */
export function lostTimes(facts, words) {
    return (facts ?? [])
        .filter((f) => f.status === 'break' || f.status === 'planning')
        .map((f) => ({ text: `Their ${word(f.status, words)}, `, when: spoken(f.start, f.end), after: ', would be lost' }));
}

/**
 * R37, SHOW-159 (D154): when a teacher is available that day, as a plain fact ("Available 8:00 AM to
 * 12:00 PM and 1:00 PM to 3:00 PM"), from coverOptions' `available`; '' when they marked none. Never
 * used to order, filter or mark anyone (D23).
 */
export function availableText(available) {
    const times = (available ?? []).map((a) => spoken(a.start, a.end));
    if (!times.length) return '';
    return `Available ${times.length > 1 ? `${times.slice(0, -1).join(', ')} and ${times[times.length - 1]}` : times[0]}`;
}

/** A cover during the teacher's absence fills nothing (R3): said when any of the facts is an absence, else ''. */
export function absentText(facts, words) {
    return (facts ?? []).some((f) => f.status === 'absent') ? `${Word('absent', words)} then, so this won't count` : '';
}

/**
 * One teacher's facts for a stretch, each on a line with its times ("In Threes 2, 9:00 AM to 10:00
 * AM"); a partial fit (SHOW-101) is one line saying each part in turn, the last running to the end:
 * "Free 10:45 AM to 11:00 AM, then in Threes 2". On shift and in no room is "free" there, as its
 * group is named.
 */
export function factLines(facts, partial, words, places = {}) {
    const list = facts ?? [];
    if (!partial) return list.map((f) => `${whereWords(f, words, places).text}, ${spoken(f.start, f.end)}`);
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
