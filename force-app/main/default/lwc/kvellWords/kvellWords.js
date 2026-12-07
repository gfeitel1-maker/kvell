/**
 * Kvell's default words (D48). Each center can rename any of them (D3); screens always ask here
 * instead of writing a term themselves.
 */
export const DEFAULT_WORDS = Object.freeze({
    room: 'room',
    rooms: 'rooms',
    ageGroup: 'age group',
    ageGroups: 'age groups',
    ratio: 'ratio',
    nap: 'nap',
    teacher: 'teacher',
    teachers: 'teachers',
    lead: 'lead',
    assistant: 'assistant',
    float: 'float',
    substitute: 'substitute',
    substitutes: 'substitutes',
    usualSchedule: 'usual schedule',
    break: 'break',
    planning: 'planning time',
    absence: 'absence',
    absent: 'absent',
    reason: 'reason',
    reasons: 'reasons',
    timeOff: 'time off',
    request: 'request',
    requests: 'requests',
    cover: 'cover',
    covering: 'covering',
    under: 'under',
    problem: 'problem',
    closedDay: 'closed day',
    // D106: a program the center staffs now and then, placed on days (a weekend family gym).
    program: 'special program',
    programs: 'special programs',
    message: 'message',
    messages: 'messages'
});

/** The center's word for a term, falling back to the default. */
export function word(key, centerWords) {
    const custom = centerWords?.[key];
    if (typeof custom === 'string' && custom.trim()) return custom.trim();
    return DEFAULT_WORDS[key] ?? key;
}

/** Same, with the first letter capitalised, for headings and labels. */
export function Word(key, centerWords) {
    const w = word(key, centerWords);
    return w.charAt(0).toUpperCase() + w.slice(1);
}

// Starts said like "you" or "won", which take "a" though spelled with a vowel; any other vowel takes
// "an" ("an unassigned room", "an under-two room"). A list, not a pattern, so "un-" words read right.
const A_BEFORE = /^(unani|uni|usu|use|usa|ute|uti|uran|ure|euro|eu|ewe|uk|once|one)/i;

/**
 * The center's word with "a" or "an" before it, so a renamed term still reads ("an area"). A vowel
 * said like "you" or "won" takes "a" ("a usual schedule", "a unit", "a one-room program").
 */
export function aWord(key, centerWords) {
    const w = word(key, centerWords);
    const an = /^[aeiou]/i.test(w) && !A_BEFORE.test(w);
    return `${an ? 'an' : 'a'} ${w}`;
}

/**
 * One way to say a closed day (D104), in the center's words: "Today is a closed day." or "Sunday,
 * December 6 is a closed day.", then why when it is known ("The center doesn't open on Sundays." or
 * the special day's name). `when` is "Today" or the full date as the screen writes it.
 */
export function closedDaySentence(when, centerWords, why) {
    const reason = typeof why === 'string' && why.trim() ? ` ${why.trim().replace(/([^.!?])$/, '$1.')}` : '';
    return `${when} is ${aWord('closedDay', centerWords)}.${reason}`;
}

/** Why a day is closed, when the center simply doesn't open on that weekday ("Sunday"). */
export function closedWeekdayReason(weekdayName) {
    return `The center doesn't open on ${weekdayName}s.`;
}

/** Read the center's Words__c JSON safely; a broken value falls back to the defaults. */
export function parseWords(json) {
    if (!json) return {};
    try {
        const parsed = JSON.parse(json);
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch {
        return {};
    }
}
