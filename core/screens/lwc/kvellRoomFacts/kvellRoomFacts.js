// @ts-check
/** @import { Room, AgeGroup, Center, Id } from 'kvell/types' */
/** @import { CenterWords } from 'c/kvellWords' */
import { clock, timeWords, checkTimes } from 'c/kvellDateTime';
import { word, Word } from 'c/kvellWords';
import { sortPlaces, nameOf, compareNames } from 'c/coveragePlaces';
import { lengthOf } from 'c/kvellFieldErrors';

/**
 * A room and its age groups in words, shared by the Rooms screen and one room's week so both say
 * the same thing the same way: age groups with their ratios and nap figures, child count and nap
 * window. Also the checks a room or age group must pass before it is saved, in words, matching the
 * Salesforce validation rules (objects/Kvell_Room__c and Kvell_Age_Group__c) and field sizes.
 * Plain functions, no Salesforce code. Every term goes through the center's words (D48).
 *
 * Types: written as comments the TypeScript checker reads (`npm run types`), from core/types/kvell.d.ts.
 * @typedef {{ name?: string, displayOrder?: string, childCount?: string, napStart?: string, napEnd?: string, openTime?: string, closeTime?: string, childrenPerTeacher?: string, napChildrenPerTeacher?: string, [field: string]: string | undefined }} Errors a field's key to what is wrong with it, in words
 * @typedef {{ id?: Id, name?: string, displayOrder?: unknown, childCount?: unknown, napStart?: string | null, napEnd?: string | null, active?: boolean, ageGroupIds: Id[], openTime?: string | null, closeTime?: string | null }} RoomDraft a room as typed
 * @typedef {{ id?: Id, name?: string, childrenPerTeacher?: unknown, napChildrenPerTeacher?: unknown }} AgeGroupDraft an age group as typed
 */

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const WHOLE = /^\d+$/;
const NAME_MAX = 80; // a Salesforce record name
const COUNT_MAX = 9999; // child count and display order: 4 digits
const RATIO_MAX = 999; // children per teacher: 3 digits


/** A name as shown: trimmed, or "(no name)", never an id (the places' own, R35). */
export { nameOf };

/**
 * Age groups by name.
 * @param {readonly AgeGroup[] | null | undefined} ageGroups
 * @returns {AgeGroup[]}
 */
export function sortAgeGroups(ageGroups) {
    return [...(ageGroups ?? [])].sort((a, b) => compareNames(nameOf(a), nameOf(b)));
}

/**
 * Age groups youngest first, as the rooms and the grid run (ROOMS-6): in the order of the first
 * room that uses each (the center's display order), then those no room uses, by name.
 * @param {readonly AgeGroup[] | null | undefined} ageGroups
 * @param {readonly Room[] | null | undefined} rooms
 * @returns {AgeGroup[]}
 */
export function youngestFirst(ageGroups, rooms) {
    /** @type {Map<Id, number>} */
    const first = new Map();
    sortPlaces(rooms).forEach((room, at) => {
        for (const id of room.ageGroupIds ?? []) if (!first.has(id)) first.set(id, at);
    });
    // has() has just said it is there.
    /** @type {(g: AgeGroup) => number} */
    const rank = (g) => (first.has(g.id) ? /** @type {number} */ (first.get(g.id)) : Infinity);
    return sortAgeGroups(ageGroups).sort((a, b) => rank(a) - rank(b));
}

/**
 * A room's age group names, youngest first (give `groups` in youngestFirst's order): "Infants",
 * "Toddlers, Twos"; none says so. The Rooms screen's headings (ROOMS-1) and the board's groups of rooms (D184).
 * @param {{ ageGroupIds?: readonly Id[] | null }} room
 * @param {readonly AgeGroup[]} groups
 * @param {CenterWords} [words]
 * @returns {string}
 */
export function groupNames(room, groups, words) {
    const ids = room.ageGroupIds ?? [];
    if (ids.length === 0) return `No ${word('ageGroup', words)}`;
    const known = groups.filter((g) => ids.includes(g.id)).map(nameOf);
    const missing = ids.filter((id) => !groups.some((g) => g.id === id)).map(() => `(missing ${word('ageGroup', words)})`);
    return [...known, ...missing].join(', ');
}

/** @type {(n: unknown) => string} */
// isInteger has said n is a number before it is compared.
const figure = (n) => (Number.isInteger(n) && /** @type {number} */ (n) >= 1 ? String(n) : '?');
/** @type {(v: unknown) => boolean} */
const blank = (v) => v === null || v === undefined || v === '';

/**
 * "1 to 4", or "1 to ?" when the figure can't be used.
 * @param {unknown} n
 * @returns {string}
 */
export function ratioOf(n) {
    return `1 to ${figure(n)}`;
}

/**
 * An age group's ratio and nap figure: "1 to 4, nap 1 to 8" (no nap figure when it is the same).
 * @param {AgeGroup} ageGroup
 * @param {CenterWords} [words]
 * @returns {string}
 */
export function ratioText(ageGroup, words) {
    const nap = ageGroup.napChildrenPerTeacher;
    const napPart = blank(nap) ? '' : `, ${word('nap', words)} ${ratioOf(nap)}`;
    return `${ratioOf(ageGroup.childrenPerTeacher)}${napPart}`;
}

/**
 * A room's age groups, each with its ratio: ["Toddlers, 1 to 4, nap 1 to 8"]; none says so. Given
 * the center's rooms, youngest first (youngestFirst, as the Rooms screen lists them); any missing
 * age group comes last.
 * @param {Room} room
 * @param {readonly AgeGroup[] | null | undefined} ageGroups
 * @param {CenterWords} words
 * @param {readonly Room[] | null} [rooms]
 * @returns {string[]}
 */
export function ageGroupsOf(room, ageGroups, words, rooms) {
    const byId = new Map((ageGroups ?? []).map((g) => [g.id, g]));
    const ids = room.ageGroupIds ?? [];
    if (ids.length === 0) return [`No ${word('ageGroup', words)}`];
    const order = new Map(youngestFirst(ageGroups, rooms ?? [room]).map((g, i) => [g.id, i]));
    // has() has just said it is there.
    /** @type {(id: Id) => number} */
    const rank = (id) => (order.has(id) ? /** @type {number} */ (order.get(id)) : Infinity);
    return [...ids].sort((a, b) => rank(a) - rank(b)).map((id) => {
        const group = byId.get(id);
        return group ? `${nameOf(group)}, ${ratioText(group, words)}` : `(missing ${word('ageGroup', words)})`;
    });
}

/**
 * "8 children", "1 child", or that it isn't set.
 * @param {unknown} count
 * @returns {string}
 */
export function childText(count) {
    // isInteger has said count is a number before it is compared.
    if (!Number.isInteger(count) || /** @type {number} */ (count) < 0) return 'Child count not set';
    return `${count} ${count === 1 ? 'child' : 'children'}`;
}

/**
 * "Nap 12:30 PM to 2:30 PM", "No nap", or that the nap times aren't usable.
 * @param {Room} room
 * @param {CenterWords} [words]
 * @returns {string}
 */
export function napText(room, words) {
    const { napStart, napEnd } = room;
    if (blank(napStart) && blank(napEnd)) return `No ${word('nap', words)}`;
    // TIME has just matched both, so both are times.
    if (TIME.test(napStart ?? '') && TIME.test(napEnd ?? '') && /** @type {string} */ (napEnd) > /** @type {string} */ (napStart)) return `${Word('nap', words)} ${clock(napStart)} to ${clock(napEnd)}`;
    return `${Word('nap', words)} times not usable`;
}

// ---------- checks before saving ----------

/**
 * A typed number: null when blank, the number when whole, NaN otherwise.
 * @param {unknown} value
 * @returns {number | null}
 */
export function readWhole(value) {
    const text = String(value ?? '').trim();
    if (text === '') return null;
    return WHOLE.test(text) ? Number(text) : NaN;
}

/**
 * @param {unknown} name
 * @param {Errors} errors
 * @param {string} what the thing named, in the center's words ("room")
 */
function checkName(name, errors, what) {
    const text = String(name ?? '').trim();
    // Said as Teachers and Setup say it (SHOW-182).
    if (!text) errors.name = `Give the ${what} a name.`;
    else if (lengthOf(text) > NAME_MAX) errors.name = `Use ${NAME_MAX} characters or fewer.`;
}

/**
 * @param {string | null | undefined} value
 * @param {string} key
 * @param {string} label
 * @param {Errors} errors
 */
function checkTime(value, key, label, errors) {
    if (blank(value)) return;
    // blank() has just taken null, undefined and ''.
    if (!TIME.test(/** @type {string} */ (value))) errors[key] = `${label} isn't a time.`;
    else if (Number(/** @type {string} */ (value).slice(3)) % 5) errors[key] = `${label} must be on a 5-minute mark (for example 12:30 or 12:35).`;
}

/**
 * A room's draft (as typed) checked: { errors, record }. errors maps a field to what is wrong in
 * words; record is the room in the rules' shape when there are none.
 * @param {RoomDraft} draft
 * @param {CenterWords} words
 * @param {Center} [center]
 * @returns {{ errors: Errors, record: (Omit<Room, 'id'> & { id?: Id }) | null }}
 */
export function checkRoom(draft, words, center = {}) {
    /** @type {Errors} */
    const errors = {};
    checkName(draft.name, errors, word('room', words));
    const displayOrder = readWhole(draft.displayOrder);
    // null > COUNT_MAX is false, as JavaScript compares it.
    if (Number.isNaN(displayOrder) || /** @type {number} */ (displayOrder) > COUNT_MAX) errors.displayOrder = `Display order must be a whole number from 0 to ${COUNT_MAX}, or blank.`;
    const childCount = readWhole(draft.childCount);
    if (childCount === null) errors.childCount = 'Enter the child count (0 or more).';
    else if (Number.isNaN(childCount) || childCount > COUNT_MAX) errors.childCount = `Child count must be a whole number from 0 to ${COUNT_MAX}.`;
    const nap = Word('nap', words);
    checkTime(draft.napStart, 'napStart', `${nap} start`, errors);
    checkTime(draft.napEnd, 'napEnd', `${nap} end`, errors);
    if (!errors.napStart && !errors.napEnd) {
        if (blank(draft.napStart) !== blank(draft.napEnd)) errors[blank(draft.napStart) ? 'napStart' : 'napEnd'] = `Enter both ${word('nap', words)} times, or neither.`;
        // Neither is blank here, so both are times.
        else if (!blank(draft.napStart) && /** @type {string} */ (draft.napEnd) <= /** @type {string} */ (draft.napStart)) errors.napEnd = `${nap} end must be after ${word('nap', words)} start.`;
    }
    const hours = 'openTime' in draft || 'closeTime' in draft;
    if (hours) Object.assign(errors, hoursErrors(draft, center, words));
    if (Object.keys(errors).length) return { errors, record: null };
    // No errors, so the name is there and the child count is read; a blank display order stays null.
    /** @type {Omit<Room, 'id'> & { id?: Id }} */
    const record = {
        name: /** @type {string} */ (draft.name).trim(),
        displayOrder,
        childCount: /** @type {number} */ (childCount),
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
 * @param {RoomDraft} draft
 * @param {Center} center
 * @param {CenterWords} [words]
 * @returns {Errors}
 */
function hoursErrors(draft, center, words) {
    /** @type {Errors} */
    const errors = {};
    // As const, so each key is one of RoomDraft's own fields.
    for (const key of /** @type {const} */ (['openTime', 'closeTime'])) {
        const refused = draft[key] ? checkTimes(draft[key], '24:00') : null;
        // checkTimes refuses only in the three ways timeWords words, so it never answers null here.
        if (refused) errors[key] = /** @type {string} */ (timeWords(refused, { one: true }));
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

/**
 * An age group's draft checked, the same way.
 * @param {AgeGroupDraft} draft
 * @param {CenterWords} words
 * @returns {{ errors: Errors, record: (Omit<AgeGroup, 'id'> & { id?: Id }) | null }}
 */
export function checkAgeGroup(draft, words) {
    /** @type {Errors} */
    const errors = {};
    checkName(draft.name, errors, word('ageGroup', words));
    const per = `per ${word('teacher', words)}`;
    const children = readWhole(draft.childrenPerTeacher);
    if (children === null) errors.childrenPerTeacher = `Enter children ${per} (1 or more).`;
    else if (!(children >= 1 && children <= RATIO_MAX)) errors.childrenPerTeacher = `Children ${per} must be a whole number from 1 to ${RATIO_MAX}.`;
    const nap = readWhole(draft.napChildrenPerTeacher);
    if (nap !== null && !(nap >= 1 && nap <= RATIO_MAX)) errors.napChildrenPerTeacher = `${Word('nap', words)} children ${per} must be a whole number from 1 to ${RATIO_MAX}, or blank.`;
    if (Object.keys(errors).length) return { errors, record: null };
    // No errors, so the name is there and the ratio is read; a blank nap figure stays null.
    const record = { name: /** @type {string} */ (draft.name).trim(), childrenPerTeacher: /** @type {number} */ (children), napChildrenPerTeacher: nap };
    return { errors, record: draft.id ? { id: draft.id, ...record } : record };
}
