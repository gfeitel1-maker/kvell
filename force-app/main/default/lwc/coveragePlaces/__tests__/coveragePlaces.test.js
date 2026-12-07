import { planDay } from 'c/coverageRules';
import { placesById, placeName, isProgram, programWhere, comparePlaces, sortPlaces, inPlaceOrder, nextPlaceUnder, coverPlaceId, coverPlaceFields, NO_NAME } from 'c/coveragePlaces';

import { programCenter, MONDAY } from '../../../../../../preview/testCenters';

const rooms = (list) => list.map(([id, name, displayOrder]) => ({ id, name, displayOrder }));

describe('R27 R35 places: rooms and special programs side by side', () => {
    test('R27 each place by id: a room with kind "room", a program standing in as one, with where it is', () => {
        const data = programCenter();
        const places = placesById(data);
        expect(places.get('r-tod')).toMatchObject({ id: 'r-tod', kind: 'room', name: 'Toddlers', displayOrder: 1 });
        expect(places.get('p-gym')).toMatchObject({ id: 'p-gym', kind: 'program', name: 'Saturday Family Gym', place: 'Gym', placeRoomId: null, start: '09:00' });
        expect(places.get('p-club')).toMatchObject({ kind: 'program', place: 'Pre-K', placeRoomId: 'r-pre' });
        expect(placesById(data)).toBe(places); // worked out once per data set
        expect([placeName(data, 'p-gym'), placeName(data, 'r-tod'), placeName(data, 'gone')]).toEqual(['Saturday Family Gym', 'Toddlers', NO_NAME]);
        expect([isProgram(data, 'p-gym'), isProgram(data, 'r-tod'), isProgram(data, 'gone')]).toEqual([true, false, false]);
        expect(placesById(undefined).size).toBe(0);
    });

    test('R27 where a program is: its room\'s name, else the place typed (a room missing or unnamed falls back to it), else blank', () => {
        const data = programCenter();
        expect(programWhere(data, { roomId: 'r-pre', place: 'Gym' })).toEqual({ text: 'Pre-K', roomId: 'r-pre' });
        expect(programWhere(data, { roomId: 'gone', place: ' Gym ' })).toEqual({ text: 'Gym', roomId: null });
        expect(programWhere({ rooms: [{ id: 'r1', name: ' ' }] }, { roomId: 'r1', place: 'Hall' })).toEqual({ text: 'Hall', roomId: null });
        expect(programWhere(data, { place: 7 })).toEqual({ text: '', roomId: null });
        // The rules' plan says the same place.
        expect(planDay(data, MONDAY).rooms.find((r) => r.roomId === 'p-club').place).toBe('Pre-K');
    });

    test('R35 one order: rooms by display order then name ("Room 2" before "Room 10"), then programs by start time then name', () => {
        const list = [
            ...rooms([['r10', 'Room 10', 1], ['r2', 'Room 2', 1], ['ra', 'art room', 1], ['rz', 'Zebras'], ['rb', ' Bees ', 0]]),
            { id: 'p2', kind: 'program', name: 'Club 10', start: '15:00' },
            { id: 'p1', kind: 'program', name: 'Club 2', start: '15:00' },
            { id: 'p0', kind: 'program', name: 'Zumba', start: '09:00' }
        ];
        expect(sortPlaces(list).map((p) => p.id)).toEqual(['rb', 'rz', 'ra', 'r2', 'r10', 'p0', 'p1', 'p2']);
        expect(sortPlaces(undefined)).toEqual([]);
        // A place not on the list sorts as a room with no order and no name.
        expect(comparePlaces(undefined, { id: 'r', name: 'A', displayOrder: 1 })).toBeLessThan(0);
    });

    test('R35 a day\'s plan in that order: rooms as above, then the programs as the rules planned them; Next … under follows it', () => {
        const data = programCenter({ rooms: programCenter().rooms.map((r) => ({ ...r, displayOrder: 1 })) });
        const plan = planDay(data, MONDAY);
        const ordered = inPlaceOrder(plan.rooms, placesById(data));
        expect(ordered.map((r) => r.roomId)).toEqual(['r-pre', 'r-tod', 'p-club']);
        // A list of places does as well as the map, and a place not on it keeps its plan name.
        expect(inPlaceOrder(plan.rooms, [...placesById(data).values()]).map((r) => r.roomId)).toEqual(['r-pre', 'r-tod', 'p-club']);
        const under = (ids) => ordered.map((r) => ({ ...r, under: ids.includes(r.roomId) ? [{ short: 1, start: '09:00', end: '10:00' }] : [] }));
        const places = placesById(data);
        expect(nextPlaceUnder(under(['r-pre', 'p-club']), places, 'r-pre').roomId).toBe('p-club');
        expect(nextPlaceUnder(under(['r-pre', 'p-club']), places, 'p-club').roomId).toBe('r-pre');
        expect(nextPlaceUnder(under(['r-tod']), places, 'gone').roomId).toBe('r-tod');
        expect(nextPlaceUnder(under([]), places, 'r-pre')).toBeNull();
        expect(nextPlaceUnder(undefined, places, 'r-pre')).toBeNull();
    });

    test('R29 the place a cover staffs is its program when it names one, else its room; a cover for a place names one or the other', () => {
        const data = programCenter();
        expect([coverPlaceId({ roomId: 'r-tod' }), coverPlaceId({ programId: 'p-gym' }), coverPlaceId({ roomId: 'r-tod', programId: 'p-gym' }), coverPlaceId({ roomId: 'r-tod', programId: '' })])
            .toEqual(['r-tod', 'p-gym', 'p-gym', 'r-tod']);
        expect([coverPlaceFields(data, 'p-gym'), coverPlaceFields(data, 'r-tod')]).toEqual([{ programId: 'p-gym' }, { roomId: 'r-tod' }]);
    });
});
