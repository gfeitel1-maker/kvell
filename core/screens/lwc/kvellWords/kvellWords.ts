import { LAST_RESORT, sheetWords, hasPiece } from 'c/kvellKinds';
import type { Sheet, SheetWords, RoleValue } from 'c/kvellKinds';

/**
 * Kvell's default words (D48). Each center can rename any of them (D3); screens always ask here
 * instead of writing a term themselves.
 *
 * Types: written in TypeScript (`npm run types`).
 */

/** the center's renamed words; anything not a string is not a word */
export type CenterWords = Readonly<Record<string, unknown>> | null | undefined;

// The first sheet says every one of a sheet's words, and has every role Kvell stores (scripts/kinds.test.js) (the cast).
const SAID = sheetWords(LAST_RESORT) as Required<SheetWords> & Record<RoleValue | 'substitutes' | 'admins', string>;
/** Kvell's own words: a department's, read from the first sheet (kvellKinds), and those that are the same for every department. */
export const DEFAULT_WORDS = Object.freeze({
    center: SAID.center,
    centers: SAID.centers,
    room: SAID.room,
    rooms: SAID.rooms,
    ageGroup: SAID.ageGroup,
    ageGroups: SAID.ageGroups,
    ratio: SAID.ratio,
    nap: SAID.nap,
    teacher: SAID.teacher,
    teachers: SAID.teachers,
    lead: SAID.lead,
    assistant: SAID.assistant,
    float: SAID.float,
    substitute: SAID.substitute,
    substitutes: SAID.substitutes,
    admin: SAID.admin,
    admins: SAID.admins,
    usualSchedule: SAID.usualSchedule,
    break: 'break',
    planning: SAID.planning,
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
    program: SAID.program,
    programs: SAID.programs,
    message: 'message',
    messages: 'messages',
    // D119: one of several sites, each with its own rooms, teachers and ratios.
    location: 'location',
    locations: 'locations',
    // Said by the sheet, and not offered in Setup to rename (SETUP-3).
    child: SAID.child,
    children: SAID.children,
    schoolYear: SAID.schoolYear,
    school: SAID.school
});

// Each term with a plural of its own among Kvell's words: singular key to plural key.
const PLURAL_KEYS: Readonly<Record<string, string | undefined>> = Object.freeze({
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
    location: 'locations',
    child: 'children'
});
const SINGULAR_KEYS: Readonly<Record<string, string | undefined>> = Object.freeze(Object.fromEntries(Object.entries(PLURAL_KEYS).map(([one, many]) => [many, one])));

/** The singular key a plural key is made from ("rooms" gives "room"), or null for any other key. */
export function singularKey(key: string): string | null {
    return SINGULAR_KEYS[key] ?? null;
}

/** The center's own word for a key, trimmed, or null when it set none. */
function own(key: string | undefined, centerWords: CenterWords): string | null {
    // A missing key reads the field named "undefined", which no center sets, so it names no word.
    const custom = centerWords?.[(key as string)];
    return typeof custom === 'string' && custom.trim() ? custom.trim() : null;
}

const capital: (w: string) => string = (w) => w.charAt(0).toUpperCase() + w.slice(1);

/**
 * A term in the plural by English spelling ("age group" to "age groups", "class" to "classes",
 * "family" to "families"), for a center's word that has no plural of its own. Never just an added
 * "s" (TEACH-24, SETUP-8).
 */
export function pluralOf(term: string): string {
    if (/(s|x|z|ch|sh)$/i.test(term)) return `${term}es`;
    if (/[^aeiou]y$/i.test(term)) return `${term.slice(0, -1)}ies`;
    return `${term}s`;
}

/**
 * The center's word for a term, falling back to the default. A plural term ("rooms") follows the
 * one plural rule: the center's own plural when it sets one, else one made from the center's
 * singular when it renamed that ("class" gives "classes"), else Kvell's.
 */
export function word(key: string, centerWords?: CenterWords): string {
    const custom = own(key, centerWords);
    if (custom) return custom;
    const singular = own(SINGULAR_KEYS[key], centerWords);
    if (singular) return pluralOf(singular);
    // Every key comes from Kvell's own code; one that isn't a word of Kvell's falls back to the key itself.
    return (DEFAULT_WORDS as Readonly<Record<string, string | undefined>>)[key] ?? key;
}

/**
 * The words the screens ask with, for a center on a department's sheet (KIND-3): the center's own word,
 * else a plural made from its own singular, else the sheet's word, else Kvell's. Only what `word` wouldn't
 * find by itself is added to the center's own, so on the first sheet they are the center's own and no more.
 * They are for showing: what is saved is the center's own (`ownWords`, KIND-4).
 */
export function wordsFor(ownWords: CenterWords, sheet: Sheet): Record<string, unknown> {
    const said = sheetWords(sheet);
    const words: Record<string, unknown> = { ...ownWords };
    for (const key of Object.keys(DEFAULT_WORDS)) {
        const singular = own(SINGULAR_KEYS[key], ownWords);
        const wanted = own(key, ownWords) ?? (singular ? pluralOf(singular) : word(key, said));
        if (word(key, words) !== wanted) words[key] = wanted;
    }
    return words;
}

/**
 * What the Calendar's year is called (KIND-10): the center's word for a school year where the sheet has
 * one, else "year". `many`: in the plural.
 */
export function yearWord(sheet: Sheet, centerWords?: CenterWords, many: boolean = false): string {
    if (!hasPiece(sheet, 'schoolYear')) return many ? 'years' : 'year';
    return many ? plural('schoolYear', centerWords) : word('schoolYear', centerWords);
}

/** Same, with the first letter capitalised, for headings and labels. */
export function Word(key: string, centerWords?: CenterWords): string {
    return capital(word(key, centerWords));
}

/**
 * The center's plural for a term named by its singular key: "room" gives "rooms", or "classes" when
 * the center calls a room a class. A term with no plural among Kvell's words ("cover", "absence",
 * "usualSchedule") is made plural from the center's word for it.
 */
export function plural(key: string, centerWords?: CenterWords): string {
    // The ? has just said the plural key is there.
    return PLURAL_KEYS[key] ? word(PLURAL_KEYS[key] as string, centerWords) : pluralOf(word(key, centerWords));
}

/** Same, capitalised, for headings. */
export function Plural(key: string, centerWords?: CenterWords): string {
    return capital(plural(key, centerWords));
}

/** A count in the center's words, by the term's singular key: "1 teacher", "3 teachers", "0 classes". */
export function count(n: number, key: string, centerWords?: CenterWords): string {
    return `${n} ${n === 1 ? word(key, centerWords) : plural(key, centerWords)}`;
}

// Starts said like "you" or "won", which take "a" though spelled with a vowel; any other vowel takes
// "an" ("an unassigned room", "an under-two room"). A list, not a pattern, so "un-" words read right.
const A_BEFORE = /^(unani|uni|usu|use|usa|ute|uti|uran|ure|euro|eu|ewe|uk|once|one)/i;

/**
 * The center's word with "a" or "an" before it, so a renamed term still reads ("an area"). A vowel
 * said like "you" or "won" takes "a" ("a usual schedule", "a unit", "a one-room program").
 */
export function aWord(key: string, centerWords?: CenterWords): string {
    const w = word(key, centerWords);
    const an = /^[aeiou]/i.test(w) && !A_BEFORE.test(w);
    return `${an ? 'an' : 'a'} ${w}`;
}

/** Same as aWord, capitalised, to start a sentence or a label: "A room", "An age group". */
export function AWord(key: string, centerWords?: CenterWords): string {
    return capital(aWord(key, centerWords));
}

/**
 * One way to say a closed day (D104, D152), short: "Not open today." on today, else "Not open on
 * Saturday, December 12.", then the name of a special day that closes the whole center when there is
 * one ("Not open today. Labor Day."). `when` is "Today" or the full date as the screen writes it. The
 * weekday reason ("The center doesn't open on Saturdays.") is never said (D152); tiles and marks keep
 * the center's own word ("Closed day"). `centerWords` is kept for callers; the sentence uses none.
 */
export function closedDaySentence(when: string, centerWords?: CenterWords, why?: unknown): string {
    const reason = typeof why === 'string' && why.trim() ? ` ${why.trim().replace(/([^.!?])$/, '$1.')}` : '';
    const head = /^today$/i.test(String(when).trim()) ? 'Not open today.' : `Not open on ${when}.`;
    return `${head}${reason}`;
}

/** Read the center's Words__c JSON safely; a broken value falls back to the defaults. */
export function parseWords(json: string | null | undefined): Record<string, unknown> {
    if (!json) return {};
    try {
        const parsed = JSON.parse(json);
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch {
        return {};
    }
}
