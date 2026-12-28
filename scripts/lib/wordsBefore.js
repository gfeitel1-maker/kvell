/**
 * Kvell's words and the way they were found before there were sheets (kvellWords at b0e4462c), kept as it was so
 * scripts/kinds.test.js can hold the first sheet to it: a center that is early childhood sees no word change.
 */
const SAID_BEFORE = Object.freeze({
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
    admin: 'admin',
    admins: 'admins',
    usualSchedule: 'usual schedule',
    break: 'break',
    planning: 'planning time',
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
    program: 'special program',
    programs: 'special programs',
    message: 'message',
    messages: 'messages',
    location: 'location',
    locations: 'locations'
});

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
const SINGULAR_KEYS = Object.fromEntries(Object.entries(PLURAL_KEYS).map(([one, many]) => [many, one]));

function own(key, centerWords) {
    const custom = centerWords?.[key];
    return typeof custom === 'string' && custom.trim() ? custom.trim() : null;
}

function pluralOf(term) {
    if (/(s|x|z|ch|sh)$/i.test(term)) return `${term}es`;
    if (/[^aeiou]y$/i.test(term)) return `${term.slice(0, -1)}ies`;
    return `${term}s`;
}

function wordBefore(key, centerWords) {
    const custom = own(key, centerWords);
    if (custom) return custom;
    const singular = own(SINGULAR_KEYS[key], centerWords);
    if (singular) return pluralOf(singular);
    return SAID_BEFORE[key] ?? key;
}

function pluralBefore(key, centerWords) {
    return PLURAL_KEYS[key] ? wordBefore(PLURAL_KEYS[key], centerWords) : pluralOf(wordBefore(key, centerWords));
}

module.exports = { SAID_BEFORE, wordBefore, pluralBefore };
