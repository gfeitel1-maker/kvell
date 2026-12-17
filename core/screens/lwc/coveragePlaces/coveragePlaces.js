// @ts-check
/** @import { Records, Room, Id, DayPlan, PlannedPlace, Frozen } from 'kvell/types' */
/**
 * Kvell's places: the rooms and the special programs (D106) a day's plan holds side by side (R27).
 *
 * Plain JavaScript with no Salesforce code, over the coverage rules, so the Windows version and the
 * connector reuse it unchanged. It is the one place screens and the connector ask what a place is
 * (its id, kind, name and where it is), the one order places are shown in (R35), and which place a
 * cover staffs (R29). The few pieces the rules' own plan needs (where a program is, the name order,
 * a cover's place) are the rules' own, asked through their doorway (kvellRules) and handed on from here.
 *
 * Types: written as comments the TypeScript checker reads (`npm run types`), from core/types/kvell.d.ts.
 * @typedef {Room & { kind: 'room' }} RoomPlace
 * @typedef {{ id: Id, name?: string, kind: 'program', active: boolean, start?: string, ageGroupIds: Id[], childCount: number | null | '', place: string, placeRoomId: Id | null, displayOrder?: undefined }} ProgramPlace
 *   (its childCount '' only on Windows, as Program's)
 * @typedef {RoomPlace | ProgramPlace} Place a room, or a special program standing in as one
 * @typedef {{ id?: Id, name?: unknown, kind?: string, start?: string, displayOrder?: number | null }} PlaceLike anything sorted as a place (a blank order sorts as 0)
 * @typedef {PlannedPlace | Frozen<PlannedPlace>} Planned a day's plan entry
 */

import { coverPlaceId, programWhere, compareNames } from 'c/kvellRules';

export { coverPlaceId, programWhere, compareNames };

export const NO_NAME = '(no name)';

/** @type {(a: string, b: string) => number} */
const byKey = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
/** @type {WeakMap<object, Map<Id, Place>>} */
const placesCache = new WeakMap();

/**
 * A place's name as shown: trimmed, or "(no name)", never an id.
 * @param {{ name?: unknown } | null | undefined} place
 * @returns {string}
 */
export function nameOf(place) {
    return (typeof place?.name === 'string' && place.name.trim()) || NO_NAME;
}

/**
 * R27: every room and special program by id. A room is its own record with kind 'room'; a special
 * program stands in as a room ({ id, name, kind: 'program', active, start, ageGroupIds, childCount,
 * place, placeRoomId }), because the day's rooms (plan.rooms) hold the programs running too. A
 * program sharing a room's id is left out. Worked out once per data set.
 * @param {Records | null | undefined} data
 * @returns {Map<Id, Place>}
 */
export function placesById(data) {
    // has() just said it is there.
    if (data && typeof data === 'object' && placesCache.has(data)) return /** @type {Map<Id, Place>} */ (placesCache.get(data));
    /** @type {Map<Id, Place>} */
    const places = new Map((data?.rooms ?? []).map((r) => [r.id, { ...r, kind: 'room' }]));
    for (const p of data?.programs ?? []) {
        if (places.has(p.id)) continue;
        // A program came from data, so data is there.
        const where = programWhere(/** @type {Records} */ (data), p);
        places.set(p.id, {
            id: p.id,
            name: p.name,
            kind: 'program',
            active: p.active !== false,
            start: p.start,
            ageGroupIds: p.ageGroupId ? [p.ageGroupId] : [],
            childCount: p.childCount ?? null,
            place: where.text,
            placeRoomId: where.roomId
        });
    }
    if (data && typeof data === 'object') placesCache.set(data, places);
    return places;
}

/**
 * R27: a room's or a special program's name, as the center wrote it; "(no name)" for none.
 * @param {Records | null | undefined} data
 * @param {Id | null | undefined} id none (a cover with no place, coverPlaceId) finds none, as isProgram
 * @returns {string}
 */
export function placeName(data, id) {
    // A Map finds nothing for null or undefined.
    return nameOf(placesById(data).get(/** @type {Id} */ (id)));
}

/**
 * R27: whether an id is a special program's rather than a room's.
 * @param {Records | null | undefined} data
 * @param {Id | null | undefined} id
 * @returns {boolean}
 */
export function isProgram(data, id) {
    // A missing id is asked of the map as it is, as before; the cast only lets it be asked.
    return placesById(data).get(/** @type {Id} */ (id))?.kind === 'program';
}

/**
 * R35: the order places are shown in. Rooms first, by display order (blank as 0), then name, then
 * id; then the special programs, by start time, then name, then id. A place that isn't known sorts
 * as a room with no order and no name.
 * @param {PlaceLike | null | undefined} a
 * @param {PlaceLike | null | undefined} b
 * @returns {number}
 */
export function comparePlaces(a, b) {
    /** @type {(p: PlaceLike | null | undefined) => boolean} */
    const program = (p) => p?.kind === 'program';
    if (program(a) !== program(b)) return program(a) ? 1 : -1;
    // Both are programs here (the line above), so both are there.
    if (program(a)) return byKey(/** @type {PlaceLike} */ (a).start ?? '', /** @type {PlaceLike} */ (b).start ?? '') || compareNames(nameOf(a), nameOf(b)) || byKey(String(/** @type {PlaceLike} */ (a).id), String(/** @type {PlaceLike} */ (b).id));
    return (a?.displayOrder ?? 0) - (b?.displayOrder ?? 0) || compareNames(nameOf(a), nameOf(b)) || byKey(String(a?.id ?? ''), String(b?.id ?? ''));
}

/**
 * R35: places (records, or places from placesById) in the order they are shown, as a new list.
 * @template {PlaceLike} P
 * @param {readonly P[] | null | undefined} places
 * @returns {P[]}
 */
export function sortPlaces(places) {
    return [...(places ?? [])].sort(comparePlaces);
}

/**
 * R35: a day's plan entries (plan.rooms) in the order they are shown: the rooms as comparePlaces
 * orders them, then the special programs running in the plan's own order (by that day's start time,
 * then name, R27). `places`: placesById's map, or a list of places.
 * @template {Planned} R
 * @param {readonly R[] | null | undefined} planned
 * @param {Map<Id, PlaceLike> | readonly PlaceLike[] | null | undefined} places
 * @returns {R[]}
 */
export function inPlaceOrder(planned, places) {
    /** @type {Map<Id | undefined, PlaceLike>} */
    const byId = places instanceof Map ? places : new Map((places ?? []).map((p) => [p.id, p]));
    /** @type {(r: R) => boolean} */
    const program = (r) => r.kind === 'program';
    return (planned ?? [])
        .map((r, i) => ({ r, i, place: byId.get(r.roomId) ?? { id: r.roomId, name: r.name } }))
        .sort((a, b) => Number(program(a.r)) - Number(program(b.r)) || (program(a.r) ? a.i - b.i : comparePlaces(a.place, b.place)))
        .map((x) => x.r);
}

/**
 * R35: the place under that comes next after `afterId` in the order shown, starting again from the
 * first (U12): a plan entry with a stretch under, or null when none is. "Next … under" names it and
 * opens it, so the words and the place opened always agree.
 * @template {Planned} R
 * @param {readonly R[] | null | undefined} planned
 * @param {Map<Id, PlaceLike> | readonly PlaceLike[] | null | undefined} places
 * @param {Id | null | undefined} afterId
 * @returns {R | null}
 */
export function nextPlaceUnder(planned, places, afterId) {
    const order = inPlaceOrder(planned, places);
    const after = order.findIndex((r) => r.roomId === afterId);
    /** @type {(r: R) => boolean} */
    const under = (r) => r.under.length > 0;
    return order.slice(after + 1).find(under) ?? order.find(under) ?? null;
}

/**
 * R29: what a cover for a place names: { programId } for a special program, else { roomId } (ACT-67).
 * @param {Records | null | undefined} data
 * @param {Id} placeId
 * @returns {{ programId: Id } | { roomId: Id }}
 */
export function coverPlaceFields(data, placeId) {
    return isProgram(data, placeId) ? { programId: placeId } : { roomId: placeId };
}
