/**
 * Kvell's places: the rooms and the special programs (D106) a day's plan holds side by side (R27).
 *
 * Plain JavaScript with no Salesforce code and no imports, beside the coverage rules, so the
 * Windows version and the connector reuse it unchanged. It is the one place that says what a place
 * is (its id, kind, name and where it is), the one order places are shown in (R35), and which place
 * a cover staffs (R29). Every screen and the connector ask here instead of working it out again.
 */

export const NO_NAME = '(no name)';

// Names compared as a person reads them: "Room 2" before "Room 10", letter case aside.
const NAMES = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });
const byKey = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const placesCache = new WeakMap();

/** A place's name as shown: trimmed, or "(no name)", never an id. */
export function nameOf(place) {
    return (typeof place?.name === 'string' && place.name.trim()) || NO_NAME;
}

/** R35: two names in the order a person reads them ("Room 2" before "Room 10"). */
export function compareNames(a, b) {
    return NAMES.compare(a ?? '', b ?? '');
}

/**
 * R27: every room and special program by id. A room is its own record with kind 'room'; a special
 * program stands in as a room ({ id, name, kind: 'program', active, start, ageGroupIds, childCount,
 * place, placeRoomId }), because the day's rooms (plan.rooms) hold the programs running too. A
 * program sharing a room's id is left out. Worked out once per data set.
 */
export function placesById(data) {
    if (data && typeof data === 'object' && placesCache.has(data)) return placesCache.get(data);
    const places = new Map((data?.rooms ?? []).map((r) => [r.id, { ...r, kind: 'room' }]));
    for (const p of data?.programs ?? []) {
        if (places.has(p.id)) continue;
        const where = programWhere(data, p);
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

/** R27: a room's or a special program's name, as the center wrote it. */
export function placeName(data, id) {
    return nameOf(placesById(data).get(id));
}

/** R27: whether an id is a special program's rather than a room's. */
export function isProgram(data, id) {
    return placesById(data).get(id)?.kind === 'program';
}

/**
 * R27: where a special program is: its room's name when it names a room that is there with a name,
 * else the place typed; blank when neither. { text, roomId }: roomId is the room's when the text is
 * its name, else null, so the words around it can tell a room from a place typed.
 */
export function programWhere(data, program) {
    const room = program?.roomId ? (data?.rooms ?? []).find((r) => r.id === program.roomId) : null;
    const roomName = typeof room?.name === 'string' ? room.name.trim() : '';
    if (roomName) return { text: roomName, roomId: room.id };
    return { text: typeof program?.place === 'string' ? program.place.trim() : '', roomId: null };
}

/**
 * R35: the order places are shown in. Rooms first, by display order (blank as 0), then name, then
 * id; then the special programs, by start time, then name, then id. A place that isn't known sorts
 * as a room with no order and no name.
 */
export function comparePlaces(a, b) {
    const program = (p) => p?.kind === 'program';
    if (program(a) !== program(b)) return program(a) ? 1 : -1;
    if (program(a)) return byKey(a.start ?? '', b.start ?? '') || compareNames(nameOf(a), nameOf(b)) || byKey(String(a.id), String(b.id));
    return (a?.displayOrder ?? 0) - (b?.displayOrder ?? 0) || compareNames(nameOf(a), nameOf(b)) || byKey(String(a?.id ?? ''), String(b?.id ?? ''));
}

/** R35: places (records, or places from placesById) in the order they are shown, as a new list. */
export function sortPlaces(places) {
    return [...(places ?? [])].sort(comparePlaces);
}

/**
 * R35: a day's plan entries (plan.rooms) in the order they are shown: the rooms as comparePlaces
 * orders them, then the special programs running in the plan's own order (by that day's start time,
 * then name, R27). `places`: placesById's map, or a list of places.
 */
export function inPlaceOrder(planned, places) {
    const byId = places instanceof Map ? places : new Map((places ?? []).map((p) => [p.id, p]));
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
 */
export function nextPlaceUnder(planned, places, afterId) {
    const order = inPlaceOrder(planned, places);
    const after = order.findIndex((r) => r.roomId === afterId);
    const under = (r) => r.under.length > 0;
    return order.slice(after + 1).find(under) ?? order.find(under) ?? null;
}

/** R29: the place a cover staffs: its special program when it names one, else its room. */
export function coverPlaceId(cover) {
    return cover?.programId ? cover.programId : cover?.roomId;
}

/** R29: what a cover for a place names: { programId } for a special program, else { roomId } (ACT-67). */
export function coverPlaceFields(data, placeId) {
    return isProgram(data, placeId) ? { programId: placeId } : { roomId: placeId };
}
