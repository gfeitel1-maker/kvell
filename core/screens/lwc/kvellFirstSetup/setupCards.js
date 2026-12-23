// @ts-check
/** @import { Records, Center, Room, Teacher, AgeGroup, UsualBlock, DateText, Id } from 'kvell/types' */
import { Word, count, aWord } from 'c/kvellWords';
import { activeOn, planDay } from 'c/kvellRules';
import { clock, weekdayOf, addDays } from 'c/kvellDateTime';

/**
 * What the first setup's four cards say (D190; SETUP-172 to SETUP-180), worked out from the records
 * alone, so a center can be left halfway and picked up again where it stands.
 *
 * Types: written as comments the TypeScript checker reads (`npm run types`), from core/types/kvell.d.ts.
 * @typedef {'center' | 'rooms' | 'teachers' | 'schedules'} CardKey a card of the first setup
 * @typedef {{ key: CardKey, label: string, complete: boolean, missing: number, count: number, line: string }} Card
 * @typedef {{ start: string, end: string, have: number, need: number }} Gap a stretch of the day with fewer teachers than the room needs
 * @typedef {{ id: Id, name: string, unknown: boolean, gaps: Gap[], people: { id: Id, name: string, times: string }[] }} RoomPreview
 */

/**
 * The items the center keeps once marked done (Setup_Done__c, SETUP-181). The first setup marks
 * 'center' as it saves the center, and all four once setting up is finished (SETUP-179).
 * @type {readonly string[]}
 */
export const SETUP_ITEMS = ['center', 'ageGroups', 'rooms', 'teachers'];

/**
 * Saved with the center by the first setup (D190) and never by the old Mark done: a location carrying
 * it stays in the first setup until setting up is finished (SETUP-180).
 */
export const STARTED = 'started';

/** The cards, in order (SETUP-172). @type {readonly CardKey[]} */
export const CARDS = ['center', 'rooms', 'teachers', 'schedules'];

/**
 * The items the center has marked done, in order; a key Kvell doesn't know is left out.
 * @param {Records | null | undefined} data
 * @returns {string[]}
 */
export function setupDoneOf(data) {
    const marked = new Set(data?.center?.setupDone ?? []);
    return SETUP_ITEMS.filter((key) => marked.has(key));
}

/**
 * SETUP-180: whether the location isn't set up, so the first setup takes Kvell's place. Set up once
 * all four items are marked done. A location the first setup started (marked STARTED) is not set up
 * until then. Any other, set up before D190, is judged by its records alone, never by marks it left:
 * set up once it has rooms, teachers and at least one teacher placed in a room on a usual schedule,
 * not while any of those is missing (so with no center yet, since nothing is saved before it, HIST-22).
 * The frame also holds the first setup it has opened until it is finished (kvellApp).
 * @param {Records | null | undefined} data
 * @returns {boolean}
 */
export function setupUnfinished(data) {
    if (!data) return false;
    if (allMarked(data)) return false;
    if ((data.center?.setupDone ?? []).includes(STARTED)) return true;
    const placed = (data.usualBlocks ?? []).some((b) => b.roomId);
    return !(data.rooms ?? []).length || !(data.teachers ?? []).length || !placed;
}

/**
 * All four items marked done: setting up was finished (SETUP-181).
 * @param {Records | null | undefined} data
 * @returns {boolean}
 */
export function allMarked(data) {
    return setupDoneOf(data).length === SETUP_ITEMS.length;
}

/**
 * A teacher who needs a usual week: anyone but a substitute or an admin, who are called in (TEACH-52, TEACH-61).
 * @param {Teacher} t
 * @returns {boolean}
 */
export function needsWeek(t) {
    return !['substitute', 'admin'].includes(/** @type {string} */ (t.role));
}

/**
 * Each teacher's room blocks from today on that repeat every week.
 * @param {Records} d
 * @param {Id} teacherId
 * @param {DateText | undefined} today
 * @returns {UsualBlock[]}
 */
export function weekOf(d, teacherId, today) {
    return (d.usualBlocks ?? []).filter((b) => b.teacherId === teacherId && (!b.effectiveUntil || !today || b.effectiveUntil >= today));
}

/**
 * The active rooms and teachers, as of today (R5).
 * @param {Records} d
 * @param {DateText | undefined} today
 */
function activeOf(d, today) {
    return {
        rooms: (d.rooms ?? []).filter((r) => r.active !== false),
        teachers: (d.teachers ?? []).filter((t) => activeOn(t, today))
    };
}

/**
 * The center's form is complete: a name, both hours, the days it opens and its time zone (SETUP-2).
 * @param {Center | undefined} c
 * @returns {boolean}
 */
export function centerComplete(c) {
    return Boolean(c?.id && c.name?.trim() && c.openTime && c.closeTime && c.openWeekdays?.length && c.timeZone);
}

/**
 * A room's age group, or undefined; the first when it has several (a mixed-age room, D40).
 * @param {Records} d
 * @param {Room} r
 * @returns {AgeGroup | undefined}
 */
export function groupOf(d, r) {
    const ids = r.ageGroupIds ?? [];
    return (d.ageGroups ?? []).find((g) => ids.includes(g.id));
}

/**
 * The teachers at the center's full hours on every block (SETUP-177: "15 at the center's hours").
 * @param {Records} d
 * @param {DateText | undefined} today
 * @returns {number}
 */
export function atCenterHours(d, today) {
    const c = d.center ?? {};
    if (!c.openTime || !c.closeTime) return 0;
    return activeOf(d, today).teachers.filter((t) => {
        const week = weekOf(d, t.id, today);
        return week.length > 0 && week.every((b) => b.start === c.openTime && b.end === c.closeTime);
    }).length;
}

/**
 * The four cards (SETUP-172): each complete or how many things it misses, and one line in words.
 * @param {Records | null | undefined} data
 * @param {DateText | undefined} today
 * @returns {Card[]}
 */
export function cardsOf(data, today) {
    /** @type {Records} */
    const d = data ?? {};
    const words = d.words;
    const { rooms, teachers } = activeOf(d, today);
    const c = d.center;
    const centerDone = centerComplete(c);
    const noGroup = rooms.filter((r) => !groupOf(d, r));
    const weekly = teachers.filter(needsWeek);
    const noWeek = weekly.filter((t) => !weekOf(d, t.id, today).length);
    const placed = weekly.length - noWeek.length;
    const hours = c?.openTime && c?.closeTime ? `${clock(c.openTime)} to ${clock(c.closeTime)}` : '';
    return [
        {
            key: 'center',
            label: Word('center', words),
            complete: centerDone,
            missing: 0,
            count: 0,
            line: centerDone ? hours : 'Its name, hours and days'
        },
        {
            key: 'rooms',
            label: Word('rooms', words),
            complete: rooms.length > 0 && !noGroup.length,
            missing: noGroup.length,
            count: rooms.length,
            line: noGroup.length ? `${noGroup.length} without ${aWord('ageGroup', words)}` : count(rooms.length, 'room', words)
        },
        {
            key: 'teachers',
            label: Word('teachers', words),
            complete: teachers.length > 0,
            missing: 0,
            count: teachers.length,
            line: count(teachers.length, 'teacher', words)
        },
        {
            key: 'schedules',
            label: 'Schedules',
            // At least one in a room, and nobody who needs a week without one (D183's "set up done").
            complete: placed > 0 && !noWeek.length,
            missing: noWeek.length,
            count: placed,
            line: noWeek.length ? `${noWeek.length} without ${aWord('usualSchedule', words)}` : `${placed} placed`
        }
    ];
}

/**
 * The first day from today the center is open (on its open days, not closed on the calendar), for the preview of who is where.
 * @param {Center | undefined} c
 * @param {DateText} today
 * @returns {DateText}
 */
export function firstOpenDay(c, today) {
    const open = c?.openWeekdays ?? [];
    // A day the center is closed for (a holiday on the calendar) is skipped too.
    const closed = new Set((c?.specialDays ?? []).filter((d) => d.closed).map((d) => d.date));
    for (let i = 0; i < 14; i++) {
        const day = addDays(today, i);
        if (open.includes(weekdayOf(day)) && !closed.has(day)) return day;
    }
    return today;
}

/**
 * SETUP-179 (D190, the board's idea kept): each room with the teachers placed in it on the first open
 * day, their times, and the stretches of that day when fewer are there than its ratio needs, as the
 * rules plan the day Coverage shows (breaks and nap counted): `gaps`, or `unknown` when what it needs
 * can't be worked out. Facts only, never who should go where (D23).
 * @param {Records | null | undefined} data
 * @param {DateText | undefined} today
 * @returns {RoomPreview[]}
 */
export function roomsPreview(data, today) {
    /** @type {Records} */
    const d = data ?? {};
    if (!today) return [];
    const c = d.center ?? {};
    const day = firstOpenDay(c, today);
    const weekday = weekdayOf(day);
    const { rooms, teachers } = activeOf(d, today);
    const plan = d.center?.id ? planDay(d, day) : null;
    return [...rooms]
        .sort((a, b) => (a.displayOrder ?? 0) - (b.displayOrder ?? 0) || (a.name ?? '').localeCompare(b.name ?? ''))
        .map((r) => {
            const planned = plan?.rooms.find((p) => p.roomId === r.id);
            const blocks = teachers.flatMap((t) =>
                weekOf(d, t.id, today)
                    .filter((b) => b.kind === 'room' && b.roomId === r.id && Number(b.weekday) === weekday && (b.repeats ?? 'weekly') === 'weekly')
                    .map((b) => ({ t, b }))
            );
            /** @type {Gap[]} */
            const gaps = (planned?.staffing ?? [])
                .filter((x) => typeof x.need === 'number' && x.have < x.need)
                .map((x) => ({ start: x.start, end: x.end, have: x.have, need: /** @type {number} */ (x.need) }));
            const people = blocks
                .sort((x, y) => x.b.start.localeCompare(y.b.start) || (x.t.name ?? '').localeCompare(y.t.name ?? ''))
                .map(({ t, b }) => ({ id: `${t.id}|${b.id}`, name: t.name?.trim() || '(no name)', times: `${clock(b.start)} to ${clock(b.end)}` }));
            return { id: r.id, name: r.name?.trim() || '(no name)', unknown: Boolean(planned?.needUnknown), gaps, people };
        });
}
