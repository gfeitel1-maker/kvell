import { clock, timeWords, checkTimes } from 'c/kvellDateTime';
import { word, Word } from 'c/kvellWords';
import { sheetOf, hasPiece } from 'c/kvellKinds';
import type { Sheet } from 'c/kvellKinds';
import { sortPlaces, nameOf, compareNames } from 'c/coveragePlaces';
import { lengthOf } from 'c/kvellFieldErrors';
import type { Room, AgeGroup, Center, Id } from 'kvell/types';
import type { CenterWords } from 'c/kvellWords';

/** a field's key to what is wrong with it, in words */
export type Errors = { name?: string, displayOrder?: string, childCount?: string, napStart?: string, napEnd?: string, openTime?: string, closeTime?: string, childrenPerTeacher?: string, napChildrenPerTeacher?: string, [field: string]: string | undefined };
/** a room as typed */
export type RoomDraft = { id?: Id, name?: string, displayOrder?: unknown, childCount?: unknown, napStart?: string | null, napEnd?: string | null, active?: boolean, ageGroupIds: Id[], openTime?: string | null, closeTime?: string | null };
/** an age group as typed */
export type AgeGroupDraft = { id?: Id, name?: string, childrenPerTeacher?: unknown, napChildrenPerTeacher?: unknown };

/**
 * A room and its age groups in words, shared by the Rooms screen and one room's week so both say
 * the same thing the same way: age groups with their ratios and nap figures, child count and nap
 * window. Also the checks a room or age group must pass before it is saved, in words, matching the
 * Salesforce validation rules (objects/Kvell_Room__c and Kvell_Age_Group__c) and field sizes.
 * Plain functions, no Salesforce code. Every term goes through the center's words (D48).
 *
 * Types: written in TypeScript (`npm run types`), from core/types/kvell.d.ts.
 */

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const WHOLE = /^\d+$/;
const NAME_MAX = 80; // a Salesforce record name
const COUNT_MAX = 9999; // child count and display order: 4 digits
const RATIO_MAX = 999; // children per teacher: 3 digits


/** A name as shown: trimmed, or "(no name)", never an id (the places' own, R35). */
export { nameOf };

/** Age groups by name. */
export function sortAgeGroups(ageGroups: readonly AgeGroup[] | null | undefined): AgeGroup[] {
    return [...(ageGroups ?? [])].sort((a, b) => compareNames(nameOf(a), nameOf(b)));
}

/**
 * Age groups youngest first, as the rooms and the grid run (ROOMS-6): in the order of the first
 * room that uses each (the center's display order), then those no room uses, by name.
 */
export function youngestFirst(ageGroups: readonly AgeGroup[] | null | undefined, rooms: readonly Room[] | null | undefined): AgeGroup[] {
    const first: Map<Id, number> = new Map();
    sortPlaces(rooms).forEach((room, at) => {
        for (const id of room.ageGroupIds ?? []) if (!first.has(id)) first.set(id, at);
    });
    // has() has just said it is there.
    const rank: (g: AgeGroup) => number = (g) => (first.has(g.id) ? (first.get(g.id) as number) : Infinity);
    return sortAgeGroups(ageGroups).sort((a, b) => rank(a) - rank(b));
}

/**
 * A room's age group names, youngest first (give `groups` in youngestFirst's order): "Infants",
 * "Toddlers, Twos"; none says so. The Rooms screen's headings (ROOMS-1) and the board's groups of rooms (D184).
 */
export function groupNames(room: { ageGroupIds?: readonly Id[] | null }, groups: readonly AgeGroup[], words?: CenterWords): string {
    const ids = room.ageGroupIds ?? [];
    if (ids.length === 0) return `No ${word('ageGroup', words)}`;
    const known = groups.filter((g) => ids.includes(g.id)).map(nameOf);
    const missing = ids.filter((id) => !groups.some((g) => g.id === id)).map(() => `(missing ${word('ageGroup', words)})`);
    return [...known, ...missing].join(', ');
}

// isInteger has said n is a number before it is compared.
const figure: (n: unknown) => string = (n) => (Number.isInteger(n) && (n as number) >= 1 ? String(n) : '?');
const blank: (v: unknown) => boolean = (v) => v === null || v === undefined || v === '';

/** "1 to 4", or "1 to ?" when the figure can't be used. */
export function ratioOf(n: unknown): string {
    return `1 to ${figure(n)}`;
}

/**
 * The ratio a room's age groups ask of it, the strictest of theirs (D40): "1 to 6", "1 to ?" when one of
 * them can't be used. "" for a room with need lines (R64): a line may set a ratio in their place, and which
 * holds is the rules' to say (SETUP-175).
 */
export function roomRatio(room: Room, ageGroups: readonly AgeGroup[]): string {
    if (room.needs?.length) return '';
    return ratioOf(Math.min(...ageGroups.filter((g) => room.ageGroupIds?.includes(g.id)).map((g) => g.childrenPerTeacher ?? NaN)));
}

/** An age group's ratio and nap figure: "1 to 4, nap 1 to 8" (no nap figure when it is the same). */
export function ratioText(ageGroup: AgeGroup, words?: CenterWords): string {
    const nap = ageGroup.napChildrenPerTeacher;
    const napPart = blank(nap) ? '' : `, ${word('nap', words)} ${ratioOf(nap)}`;
    return `${ratioOf(ageGroup.childrenPerTeacher)}${napPart}`;
}

/**
 * A room's age groups, each with its ratio: ["Toddlers, 1 to 4, nap 1 to 8"]; none says so. Given
 * the center's rooms, youngest first (youngestFirst, as the Rooms screen lists them); any missing
 * age group comes last.
 */
export function ageGroupsOf(room: Room, ageGroups: readonly AgeGroup[] | null | undefined, words: CenterWords, rooms?: readonly Room[] | null): string[] {
    const byId = new Map((ageGroups ?? []).map((g) => [g.id, g]));
    const ids = room.ageGroupIds ?? [];
    if (ids.length === 0) return [`No ${word('ageGroup', words)}`];
    const order = new Map(youngestFirst(ageGroups, rooms ?? [room]).map((g, i) => [g.id, i]));
    // has() has just said it is there.
    const rank: (id: Id) => number = (id) => (order.has(id) ? (order.get(id) as number) : Infinity);
    return [...ids].sort((a, b) => rank(a) - rank(b)).map((id) => {
        const group = byId.get(id);
        return group ? `${nameOf(group)}, ${ratioText(group, words)}` : `(missing ${word('ageGroup', words)})`;
    });
}

/** "8 children", "1 child", or that it isn't set. */
export function childText(count: unknown, words?: CenterWords): string {
    // isInteger has said count is a number before it is compared.
    if (!Number.isInteger(count) || (count as number) < 0) return `${Word('child', words)} count not set`;
    return `${count} ${word(count === 1 ? 'child' : 'children', words)}`;
}

/** "Nap 12:30 PM to 2:30 PM", "No nap", or that the nap times aren't usable; nothing where the sheet has no nap (KIND-10). */
export function napText(room: Room, words?: CenterWords, sheet: Sheet = sheetOf()): string {
    if (!hasPiece(sheet, 'nap')) return '';
    const { napStart, napEnd } = room;
    if (blank(napStart) && blank(napEnd)) return `No ${word('nap', words)}`;
    // TIME has just matched both, so both are times.
    if (TIME.test(napStart ?? '') && TIME.test(napEnd ?? '') && (napEnd as string) > (napStart as string)) return `${Word('nap', words)} ${clock(napStart)} to ${clock(napEnd)}`;
    return `${Word('nap', words)} times not usable`;
}

// ---------- checks before saving ----------

/** A typed number: null when blank, the number when whole, NaN otherwise. */
export function readWhole(value: unknown): number | null {
    const text = String(value ?? '').trim();
    if (text === '') return null;
    return WHOLE.test(text) ? Number(text) : NaN;
}

/**
 * @param what the thing named, in the center's words ("room")
 */
function checkName(name: unknown, errors: Errors, what: string) {
    const text = String(name ?? '').trim();
    // Said as Teachers and Setup say it (SHOW-182).
    if (!text) errors.name = `Give the ${what} a name.`;
    else if (lengthOf(text) > NAME_MAX) errors.name = `Use ${NAME_MAX} characters or fewer.`;
}

function checkTime(value: string | null | undefined, key: string, label: string, errors: Errors) {
    if (blank(value)) return;
    // blank() has just taken null, undefined and ''.
    if (!TIME.test(value as string)) errors[key] = `${label} isn't a time.`;
    else if (Number((value as string).slice(3)) % 5) errors[key] = `${label} must be on a 5-minute mark (for example 12:30 or 12:35).`;
}

/**
 * A room's draft (as typed) checked: { errors, record }. errors maps a field to what is wrong in
 * words; record is the room in the rules' shape when there are none.
 */
export function checkRoom(draft: RoomDraft, words: CenterWords, center: Center = {}): { errors: Errors, record: (Omit<Room, 'id'> & { id?: Id }) | null } {
    const errors: Errors = {};
    checkName(draft.name, errors, word('room', words));
    const displayOrder = readWhole(draft.displayOrder);
    // null > COUNT_MAX is false, as JavaScript compares it.
    if (Number.isNaN(displayOrder) || (displayOrder as number) > COUNT_MAX) errors.displayOrder = `Display order must be a whole number from 0 to ${COUNT_MAX}, or blank.`;
    const childCount = readWhole(draft.childCount);
    if (childCount === null) errors.childCount = `Enter the ${word('child', words)} count (0 or more).`;
    else if (Number.isNaN(childCount) || childCount > COUNT_MAX) errors.childCount = `${Word('child', words)} count must be a whole number from 0 to ${COUNT_MAX}.`;
    const nap = Word('nap', words);
    checkTime(draft.napStart, 'napStart', `${nap} start`, errors);
    checkTime(draft.napEnd, 'napEnd', `${nap} end`, errors);
    if (!errors.napStart && !errors.napEnd) {
        if (blank(draft.napStart) !== blank(draft.napEnd)) errors[blank(draft.napStart) ? 'napStart' : 'napEnd'] = `Enter both ${word('nap', words)} times, or neither.`;
        // Neither is blank here, so both are times.
        else if (!blank(draft.napStart) && (draft.napEnd as string) <= (draft.napStart as string)) errors.napEnd = `${nap} end must be after ${word('nap', words)} start.`;
    }
    const hours = 'openTime' in draft || 'closeTime' in draft;
    if (hours) Object.assign(errors, hoursErrors(draft, center, words));
    if (Object.keys(errors).length) return { errors, record: null };
    // No errors, so the name is there and the child count is read; a blank display order stays null.
    const record: Omit<Room, 'id'> & { id?: Id } = {
        name: (draft.name as string).trim(),
        displayOrder,
        childCount: childCount as number,
        napStart: draft.napStart || null,
        napEnd: draft.napEnd || null,
        active: draft.active,
        ageGroupIds: [...draft.ageGroupIds]
    };
    // ROOMS-40: the room's own hours go with it; a blank one is saved blank (the center's).
    if (hours) Object.assign(record, { openTime: draft.openTime || null, closeTime: draft.closeTime || null });
    return { errors, record: draft.id ? { id: draft.id, ...record } : record };
}

/**
 * ROOMS-40: a room's own hours, checked as Salesforce checks them (on 5-minute marks, closing after
 * opening), a blank one standing for the center's, so a room closing before the center opens is refused.
 */
function hoursErrors(draft: RoomDraft, center: Center, words?: CenterWords): Errors {
    const errors: Errors = {};
    // As const, so each key is one of RoomDraft's own fields.
    for (const key of (['openTime', 'closeTime'] as const)) {
        const refused = draft[key] ? checkTimes(draft[key], '24:00') : null;
        // checkTimes refuses only in the three ways timeWords words, so it never answers null here.
        if (refused) errors[key] = timeWords(refused, { one: true }) as string;
    }
    if (Object.keys(errors).length || (!draft.openTime && !draft.closeTime)) return errors;
    const open = draft.openTime || center.openTime;
    const close = draft.closeTime || center.closeTime;
    if (open && close && checkTimes(open, close)) {
        errors.closeTime = draft.openTime && draft.closeTime
            ? 'Closing must be after opening.'
            : `Closing must be after opening: the ${word('center', words)}'s ${draft.openTime ? 'closing' : 'opening'} time is ${clock(draft.openTime ? close : open)}.`;
    }
    return errors;
}

/** An age group's draft checked, the same way. */
export function checkAgeGroup(draft: AgeGroupDraft, words: CenterWords): { errors: Errors, record: (Omit<AgeGroup, 'id'> & { id?: Id }) | null } {
    const errors: Errors = {};
    checkName(draft.name, errors, word('ageGroup', words));
    const per = `per ${word('teacher', words)}`;
    const children = readWhole(draft.childrenPerTeacher);
    if (children === null) errors.childrenPerTeacher = `Enter ${word('children', words)} ${per} (1 or more).`;
    else if (!(children >= 1 && children <= RATIO_MAX)) errors.childrenPerTeacher = `${Word('children', words)} ${per} must be a whole number from 1 to ${RATIO_MAX}.`;
    const nap = readWhole(draft.napChildrenPerTeacher);
    if (nap !== null && !(nap >= 1 && nap <= RATIO_MAX)) errors.napChildrenPerTeacher = `${Word('nap', words)} ${word('children', words)} ${per} must be a whole number from 1 to ${RATIO_MAX}, or blank.`;
    if (Object.keys(errors).length) return { errors, record: null };
    // No errors, so the name is there and the ratio is read; a blank nap figure stays null.
    const record = { name: (draft.name as string).trim(), childrenPerTeacher: children as number, napChildrenPerTeacher: nap };
    return { errors, record: draft.id ? { id: draft.id, ...record } : record };
}
