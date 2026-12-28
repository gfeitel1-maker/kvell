import type { Records, Center, Room, Teacher, AgeGroup, UsualBlock, DateText, Id } from 'kvell/types';
import { Word, count, aWord } from 'c/kvellWords';
import { sheetOf } from 'c/kvellKinds';
import type { Sheet } from 'c/kvellKinds';
import { hasLeft, planDay } from 'c/kvellRules';
import { clock, weekdayOf, addDays } from 'c/kvellDateTime';

/** a card of the first setup */
export type CardKey = 'center' | 'rooms' | 'teachers' | 'schedules';

export type Card = { key: CardKey, label: string, complete: boolean, missing: number, count: number, line: string };

/** a stretch of the day with fewer teachers than the room needs */
export type Gap = { start: string, end: string, have: number, need: number };

export type RoomPreview = { id: Id, name: string, unknown: boolean, gaps: Gap[], people: { id: Id, name: string, times: string }[] };

/**
 * What the first setup's four cards say (D190; SETUP-172 to SETUP-180), worked out from the records
 * alone, so a center can be left halfway and picked up again where it stands.
 *
 * Types: written in TypeScript (`npm run types`), from core/types/kvell.d.ts.
 */

/**
 * The items the center keeps once marked done (Setup_Done__c, SETUP-181). The first setup marks
 * 'center' as it saves the center, and all four once setting up is finished (SETUP-179).
 */
export const SETUP_ITEMS: readonly string[] = ['center', 'ageGroups', 'rooms', 'teachers'];

/**
 * Saved with the center by the first setup (D190) and never by the old Mark done: a location carrying
 * it stays in the first setup until setting up is finished (SETUP-180).
 */
export const STARTED = 'started';

/** The cards, in order (SETUP-172). */
export const CARDS: readonly CardKey[] = ['center', 'rooms', 'teachers', 'schedules'];

/** The items the center has marked done, in order; a key Kvell doesn't know is left out. */
export function setupDoneOf(data: Records | null | undefined): string[] {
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
 */
export function setupUnfinished(data: Records | null | undefined): boolean {
    if (!data) return false;
    if (allMarked(data)) return false;
    if ((data.center?.setupDone ?? []).includes(STARTED)) return true;
    const placed = (data.usualBlocks ?? []).some((b) => b.roomId);
    return !(data.rooms ?? []).length || !(data.teachers ?? []).length || !placed;
}

/** All four items marked done: setting up was finished (SETUP-181). */
export function allMarked(data: Records | null | undefined): boolean {
    return setupDoneOf(data).length === SETUP_ITEMS.length;
}

/** A teacher who needs a usual week: anyone but those in a role the sheet says is called in (TEACH-52, TEACH-61, KIND-10). */
export function needsWeek(t: Teacher, sheet: Sheet = sheetOf()): boolean {
    return !sheet.roles.some((role) => role.calledIn && role.value === t.role);
}

/** Each teacher's room blocks from today on that repeat every week. */
export function weekOf(d: Records, teacherId: Id, today: DateText | undefined): UsualBlock[] {
    return (d.usualBlocks ?? []).filter((b) => b.teacherId === teacherId && (!b.effectiveUntil || !today || b.effectiveUntil >= today));
}

/** The active rooms, and the teachers not gone as of today (R5: one who starts later is set up too). */
function activeOf(d: Records, today: DateText | undefined) {
    return {
        rooms: (d.rooms ?? []).filter((r) => r.active !== false),
        teachers: (d.teachers ?? []).filter((t) => !hasLeft(t, today))
    };
}

/** The center's form is complete: a name, both hours, the days it opens and its time zone (SETUP-2). */
export function centerComplete(c: Center | undefined): boolean {
    return Boolean(c?.id && c.name?.trim() && c.openTime && c.closeTime && c.openWeekdays?.length && c.timeZone);
}

/** A room's age group, or undefined; the first when it has several (a mixed-age room, D40). */
export function groupOf(d: Records, r: Room): AgeGroup | undefined {
    const ids = r.ageGroupIds ?? [];
    return (d.ageGroups ?? []).find((g) => ids.includes(g.id));
}

/** The teachers at the center's full hours on every block (SETUP-177: "15 at the center's hours"). */
export function atCenterHours(d: Records, today: DateText | undefined): number {
    const c = d.center ?? {};
    if (!c.openTime || !c.closeTime) return 0;
    return activeOf(d, today).teachers.filter((t) => {
        const week = weekOf(d, t.id, today);
        return week.length > 0 && week.every((b) => b.start === c.openTime && b.end === c.closeTime);
    }).length;
}

/** The sheet's first steps as cards (SETUP-172, KIND-10): each complete or how many things it misses, and one line in words. */
export function cardsOf(data: Records | null | undefined, today: DateText | undefined): Card[] {
    const d: Records = data ?? {};
    const sheet = sheetOf(d.center);
    const words = d.words;
    const { rooms, teachers } = activeOf(d, today);
    const c = d.center;
    const centerDone = centerComplete(c);
    const noGroup = rooms.filter((r) => !groupOf(d, r));
    const weekly = teachers.filter((t) => needsWeek(t, sheet));
    const noWeek = weekly.filter((t) => !weekOf(d, t.id, today).length);
    const placed = weekly.length - noWeek.length;
    const hours = c?.openTime && c?.closeTime ? `${clock(c.openTime)} to ${clock(c.closeTime)}` : '';
    const cards: Card[] = [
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
    // Every step has a card above (the cast).
    return sheet.steps.map((step) => cards.find((card) => card.key === step) as Card);
}

/** The first day from today the center is open (on its open days, not closed on the calendar), for the preview of who is where. */
export function firstOpenDay(c: Center | undefined, today: DateText): DateText {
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
 */
export function roomsPreview(data: Records | null | undefined, today: DateText | undefined): RoomPreview[] {
    const d: Records = data ?? {};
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
            const gaps: Gap[] = (planned?.staffing ?? [])
                .filter((x) => typeof x.need === 'number' && x.have < x.need)
                .map((x) => ({ start: x.start, end: x.end, have: x.have, need: x.need as number }));
            const people = blocks
                .sort((x, y) => x.b.start.localeCompare(y.b.start) || (x.t.name ?? '').localeCompare(y.t.name ?? ''))
                .map(({ t, b }) => ({ id: `${t.id}|${b.id}`, name: t.name?.trim() || '(no name)', times: `${clock(b.start)} to ${clock(b.end)}` }));
            return { id: r.id, name: r.name?.trim() || '(no name)', unknown: Boolean(planned?.needUnknown), gaps, people };
        });
}
