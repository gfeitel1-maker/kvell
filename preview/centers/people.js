/**
 * What the example centers (D95) are built from: invented names, unreachable addresses, and a small
 * helper that writes a teacher's usual week. Nothing here is random, so the same input always gives
 * the same center.
 */

/** First names: common given names, never paired with a real surname. */
export const FIRST_NAMES = ['Ari', 'Bo', 'Cam', 'Devi', 'Ellis', 'Frankie', 'Gale', 'Hollis', 'Ira', 'Jordan', 'Kit', 'Lou', 'Max',
    'Nico', 'Ollie', 'Pat', 'Remy', 'Sam', 'Teo', 'Val', 'Wynn', 'Ash', 'Bryn', 'Cody', 'Drew', 'Emery'];

/** Surnames made up for Kvell's examples: compounds of plant and landscape words. */
export const SURNAMES = ['Acornvale', 'Bramblecot', 'Cloverdell', 'Dapplewick', 'Emberlea', 'Fennelbrook', 'Gorsemoor', 'Hazelwick',
    'Inkwillow', 'Juniperdale', 'Kettlewren', 'Lindenmoss', 'Marrowfield', 'Nettlecomb', 'Orchardine', 'Pebblegate', 'Quincewood',
    'Rushmeadow', 'Sorrelby', 'Thimbleton', 'Umberlake', 'Velvetfern', 'Willowmere', 'Yarrowby'];

/**
 * The i-th invented name; `shift` starts each center somewhere else in the lists. First name and
 * surname both step on, so neighbours don't share a surname; 312 names in a row before one repeats.
 */
export function personName(i, shift = 0) {
    const n = i + shift;
    return `${FIRST_NAMES[n % FIRST_NAMES.length]} ${SURNAMES[n % SURNAMES.length]}`;
}

/** An address that can never reach anyone (the .invalid domain is reserved). */
export function unreachableEmail(name) {
    return `${name.toLowerCase().replace(/ /g, '.')}@example.invalid`;
}

export const WEEKDAYS = [1, 2, 3, 4, 5];

/** Add minutes to an "HH:MM" time. */
export function plus(time, minutes) {
    const [h, m] = time.split(':').map(Number);
    const total = h * 60 + m + minutes;
    return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

/** The date n days after a "YYYY-MM-DD" date, with no time zone involved. */
export function addDays(date, n) {
    const d = new Date(`${date}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
}

/** The Monday of the week a date falls in (weeks run Monday to Sunday, D82). */
export function mondayOf(date) {
    const weekday = new Date(`${date}T00:00:00Z`).getUTCDay() || 7;
    return addDays(date, 1 - weekday);
}

/** A two-digit or three-digit id: id('t', 7) is "t-007". */
export function id(prefix, n, width = 3) {
    return `${prefix}-${String(n).padStart(width, '0')}`;
}

/**
 * Builds one center's teachers and usual blocks. `person(role, extra)` adds a teacher with the
 * next invented name and returns their id; `block(teacherId, kind, start, end, options)` adds the
 * block on each weekday given (Monday to Friday unless `days` says otherwise), with its room and
 * effective dates.
 */
export function staffBuilder(shift = 0) {
    const teachers = [];
    const usualBlocks = [];
    const person = (role, extra = {}) => {
        const n = teachers.length;
        const name = personName(n, shift);
        const teacherId = id('t', n + 1);
        teachers.push({ id: teacherId, name, role, active: true, qualifiedLead: role === 'lead', email: unreachableEmail(name), ...extra });
        return teacherId;
    };
    const block = (teacherId, kind, start, end, { roomId, days = WEEKDAYS, from, until } = {}) => {
        for (const weekday of days) {
            usualBlocks.push({
                id: id('ub', usualBlocks.length + 1, 4),
                teacherId,
                kind,
                roomId: kind === 'room' ? roomId : undefined,
                weekday,
                start,
                end,
                ...(from ? { effectiveFrom: from } : {}),
                ...(until ? { effectiveUntil: until } : {})
            });
        }
    };
    return { teachers, usualBlocks, person, block };
}

/** The parts every center has, empty, around the ones a center fills in. */
export function centerData({ center, ageGroups, rooms, teachers, usualBlocks, absences = [], covers = [], dailyCounts = [] }) {
    return {
        center: {
            timeZone: 'America/New_York',
            absenceReasons: ['Sick', 'Planned leave', 'Appointment', 'Family', 'Training'],
            channels: ['email', 'copy'],
            defaultChannel: 'email',
            specialDays: [],
            ...center
        },
        ageGroups,
        rooms,
        dailyCounts,
        teachers,
        usualBlocks,
        absences,
        covers,
        requests: [],
        messages: [],
        links: { roomAgeGroups: [], specialDayRooms: [] }
    };
}
