// @ts-check
/**
 * Kvell's default words (D48). Each center can rename any of them (D3); screens always ask here
 * instead of writing a term themselves.
 *
 * Types: written as comments the TypeScript checker reads (`npm run types`).
 * @typedef {Readonly<Record<string, unknown>> | null | undefined} CenterWords the center's renamed words; anything not a string is not a word
 */
export const DEFAULT_WORDS = Object.freeze({
    // D265: what Kvell calls the whole place itself (a co-op, a collaborative), never its name.
    center: 'center',
    centers: 'centers',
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
    // D163: a fifth role, an admin put in a room when needed (TEACH-61).
    admin: 'admin',
    admins: 'admins',
    usualSchedule: 'usual schedule',
    break: 'break',
    planning: 'planning time',
    // D195 (R44): people out of their room together for a time.
    meeting: 'meeting',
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
    messages: 'messages',
    // D119: one of several sites, each with its own rooms, teachers and ratios.
    location: 'location',
    locations: 'locations'
});

// Each term with a plural of its own among Kvell's words: singular key to plural key.
/** @type {Readonly<Record<string, string | undefined>>} */
const PLURAL_KEYS = Object.freeze({
    center: 'centers',
    room: 'rooms',
    ageGroup: 'ageGroups',
    teacher: 'teachers',
    substitute: 'substitutes',
    admin: 'admins',
    reason: 'reasons',
    request: 'requests',
    program: 'programs',
    message: 'messages',
    location: 'locations'
});
/** @type {Readonly<Record<string, string | undefined>>} */
const SINGULAR_KEYS = Object.freeze(Object.fromEntries(Object.entries(PLURAL_KEYS).map(([one, many]) => [many, one])));

/**
 * The singular key a plural key is made from ("rooms" gives "room"), or null for any other key.
 * @param {string} key
 * @returns {string | null}
 */
export function singularKey(key) {
    return SINGULAR_KEYS[key] ?? null;
}

/**
 * The center's own word for a key, trimmed, or null when it set none.
 * @param {string | undefined} key
 * @param {CenterWords} centerWords
 * @returns {string | null}
 */
function own(key, centerWords) {
    // A missing key reads the field named "undefined", which no center sets, so it names no word.
    const custom = centerWords?.[/** @type {string} */ (key)];
    return typeof custom === 'string' && custom.trim() ? custom.trim() : null;
}

/** @type {(w: string) => string} */
const capital = (w) => w.charAt(0).toUpperCase() + w.slice(1);

/**
 * A term in the plural by English spelling ("age group" to "age groups", "class" to "classes",
 * "family" to "families"), for a center's word that has no plural of its own. Never just an added
 * "s" (TEACH-24, SETUP-8).
 * @param {string} term
 * @returns {string}
 */
export function pluralOf(term) {
    if (/(s|x|z|ch|sh)$/i.test(term)) return `${term}es`;
    if (/[^aeiou]y$/i.test(term)) return `${term.slice(0, -1)}ies`;
    return `${term}s`;
}

/**
 * The center's word for a term, falling back to the default. A plural term ("rooms") follows the
 * one plural rule: the center's own plural when it sets one, else one made from the center's
 * singular when it renamed that ("class" gives "classes"), else Kvell's.
 * @param {string} key
 * @param {CenterWords} [centerWords]
 * @returns {string}
 */
export function word(key, centerWords) {
    const custom = own(key, centerWords);
    if (custom) return custom;
    const singular = own(SINGULAR_KEYS[key], centerWords);
    if (singular) return pluralOf(singular);
    // Every key comes from Kvell's own code; one that isn't a word of Kvell's falls back to the key itself.
    return /** @type {Readonly<Record<string, string | undefined>>} */ (DEFAULT_WORDS)[key] ?? key;
}

/**
 * Same, with the first letter capitalised, for headings and labels.
 * @param {string} key
 * @param {CenterWords} [centerWords]
 * @returns {string}
 */
export function Word(key, centerWords) {
    return capital(word(key, centerWords));
}

/**
 * The center's plural for a term named by its singular key: "room" gives "rooms", or "classes" when
 * the center calls a room a class. A term with no plural among Kvell's words ("cover", "absence",
 * "usualSchedule") is made plural from the center's word for it.
 * @param {string} key
 * @param {CenterWords} [centerWords]
 * @returns {string}
 */
export function plural(key, centerWords) {
    // The ? has just said the plural key is there.
    return PLURAL_KEYS[key] ? word(/** @type {string} */ (PLURAL_KEYS[key]), centerWords) : pluralOf(word(key, centerWords));
}

/**
 * Same, capitalised, for headings.
 * @param {string} key
 * @param {CenterWords} [centerWords]
 * @returns {string}
 */
export function Plural(key, centerWords) {
    return capital(plural(key, centerWords));
}

/**
 * A count in the center's words, by the term's singular key: "1 teacher", "3 teachers", "0 classes".
 * @param {number} n
 * @param {string} key
 * @param {CenterWords} [centerWords]
 * @returns {string}
 */
export function count(n, key, centerWords) {
    return `${n} ${n === 1 ? word(key, centerWords) : plural(key, centerWords)}`;
}

// Starts said like "you" or "won", which take "a" though spelled with a vowel; any other vowel takes
// "an" ("an unassigned room", "an under-two room"). A list, not a pattern, so "un-" words read right.
const A_BEFORE = /^(unani|uni|usu|use|usa|ute|uti|uran|ure|euro|eu|ewe|uk|once|one)/i;

/**
 * The center's word with "a" or "an" before it, so a renamed term still reads ("an area"). A vowel
 * said like "you" or "won" takes "a" ("a usual schedule", "a unit", "a one-room program").
 * @param {string} key
 * @param {CenterWords} [centerWords]
 * @returns {string}
 */
export function aWord(key, centerWords) {
    const w = word(key, centerWords);
    const an = /^[aeiou]/i.test(w) && !A_BEFORE.test(w);
    return `${an ? 'an' : 'a'} ${w}`;
}

/**
 * One way to say a closed day (D104, D152), short: "Not open today." on today, else "Not open on
 * Saturday, December 12.", then the name of a special day that closes the whole center when there is
 * one ("Not open today. Labor Day."). `when` is "Today" or the full date as the screen writes it. The
 * weekday reason ("The center doesn't open on Saturdays.") is never said (D152); tiles and marks keep
 * the center's own word ("Closed day"). `centerWords` is kept for callers; the sentence uses none.
 * @param {string} when
 * @param {CenterWords} [centerWords]
 * @param {unknown} [why]
 * @returns {string}
 */
export function closedDaySentence(when, centerWords, why) {
    const reason = typeof why === 'string' && why.trim() ? ` ${why.trim().replace(/([^.!?])$/, '$1.')}` : '';
    const head = /^today$/i.test(String(when).trim()) ? 'Not open today.' : `Not open on ${when}.`;
    return `${head}${reason}`;
}

/**
 * Read the center's Words__c JSON safely; a broken value falls back to the defaults.
 * @param {string | null | undefined} json
 * @returns {Record<string, unknown>}
 */
export function parseWords(json) {
    if (!json) return {};
    try {
        const parsed = JSON.parse(json);
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch {
        return {};
    }
}
