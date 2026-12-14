import { programWhere, absentAllDay, standInCovers, standInBlockIds, everyFewWeeks, whyClosed, planDay, nextOpenDay, problemSubjects, usualDay, usualRoomBlocks, standInPieces, standInOptions } from 'kvell-test/testRules';

import { smallCenter, MONDAY } from 'kvell-test/testCenters';

// Records not shaped as docs/data.md says. The rules refuse them (a TypeError) rather than answer; the
// rules in Rust must refuse them too, never quietly answer (core/engine/rules/cases/README.md).
const DATE = '2026-12-07';

describe('records not shaped as docs/data.md says are refused', () => {
    test('R27 a missing room in the list is refused when the program names a room', () => {
        expect(() => programWhere({ rooms: [null, { id: 'r1', name: 'Room 1' }] }, { roomId: 'r1' })).toThrow(TypeError);
        // Found before the missing one, or not looked for: answered.
        expect(programWhere({ rooms: [{ id: 'r1', name: 'Room 1' }, null] }, { roomId: 'r1' })).toEqual({ text: 'Room 1', roomId: 'r1' });
        expect(programWhere({ rooms: [null] }, { place: 'Gym' })).toEqual({ text: 'Gym', roomId: null });
    });

    test('R38 a missing absence, cover or usual block is refused', () => {
        expect(() => absentAllDay({ absences: [null] }, DATE, 't1')).toThrow(TypeError);
        expect(absentAllDay({ absences: [{ teacherId: 't1', date: DATE }, null] }, DATE, 't1')).toBe(true);
        expect(() => standInCovers({ covers: [{ id: 'c1', date: DATE, standsInFor: 't1' }, undefined] }, DATE, 't1')).toThrow(TypeError);
        expect(() => standInBlockIds({ usualBlocks: [null] }, DATE, 't1')).toThrow(TypeError);
    });

    test('R38 a stand-in\'s day from records that aren\'t a record, or with a missing absence, is refused', () => {
        for (const records of ['x', '', 5, true, null]) {
            expect(() => standInPieces(records, DATE, 't1')).toThrow(TypeError);
            expect(() => standInOptions(records, DATE, 't1')).toThrow(TypeError);
        }
        expect(() => standInPieces({ absences: [null] }, DATE, 't1')).toThrow(TypeError);
    });
});

describe('a day planned from records not shaped as docs/data.md says is refused', () => {
    test('R3 R4 R22 a missing absence, cover or override in the list is refused', () => {
        for (const list of ['absences', 'covers', 'overrides']) {
            const data = smallCenter();
            data[list] = [...(data[list] ?? []), null];
            expect(() => planDay(data, MONDAY)).toThrow(TypeError);
        }
    });

    test('R25 a special day naming its rooms as text is refused', () => {
        const data = smallCenter();
        data.center = { ...data.center, specialDays: [{ id: 's1', date: MONDAY, openTime: '09:00', roomIds: 'r-pre' }] };
        expect(() => planDay(data, MONDAY)).toThrow(TypeError);
    });

    test('R12 records that are missing are refused, and so is a day with nothing to plan', () => {
        expect(() => planDay(null, MONDAY)).toThrow(TypeError);
        expect(() => planDay(undefined, MONDAY)).toThrow(TypeError);
        expect(() => nextOpenDay(null, MONDAY)).toThrow(TypeError);
        for (const records of ['x', '', 5, true]) {
            expect(() => planDay(records, MONDAY)).toThrow(TypeError);
            expect(() => usualDay(records, MONDAY)).toThrow(TypeError);
            expect(() => usualRoomBlocks(records, MONDAY)).toThrow(TypeError);
            expect(() => nextOpenDay(records, MONDAY)).toThrow(TypeError);
        }
        const data = smallCenter();
        data.teachers = [...data.teachers, null];
        expect(() => planDay(data, MONDAY)).toThrow(TypeError);
        expect(() => planDay(smallCenter(), undefined)).toThrow('Not a date: undefined');
    });

    test('R12 a problem is answered from itself when it needs no records, and refused when it needs missing ones', () => {
        expect(problemSubjects({ kind: 'inactiveTeacher', teacherId: 't1', roomId: 'r1' }, undefined)).toEqual({ teacherIds: ['t1'], roomIds: ['r1'] });
        expect(problemSubjects({ kind: 'inactiveTeacher', teacherId: 't1' }, null)).toEqual({ teacherIds: ['t1'], roomIds: [] });
        expect(() => problemSubjects({ kind: 'coverNotNeeded', coverId: 'c1' }, undefined)).toThrow(TypeError);
        expect(() => problemSubjects({ kind: 'duplicate', recordKind: 'ageGroup', recordId: 'g1' }, null)).toThrow(TypeError);
        expect(() => problemSubjects({ kind: 'coverNotNeeded', coverId: 'c1' }, { covers: [null, { id: 'c1' }] })).toThrow(TypeError);
        expect(problemSubjects({ kind: 'coverNotNeeded', coverId: 'c1' }, { covers: [{ id: 'c1', teacherId: 't1' }, null] })).toEqual({ teacherIds: ['t1'], roomIds: [] });
        expect(() => problemSubjects({ kind: 'duplicate', recordKind: 'ageGroup', recordId: 'g1' }, { rooms: [null] })).toThrow(TypeError);
        expect(() => problemSubjects({ kind: 'widensHours', recordKind: 'specialDay', recordId: 's1' }, { center: { specialDays: [null] } })).toThrow(TypeError);
        expect(() => problemSubjects(null, {})).toThrow(TypeError);
    });
});

describe('repeats and dates read only as they are written', () => {
    test('R36 a repeat named like a part of every JavaScript object is no retired repeat', () => {
        for (const repeat of ['constructor', 'toString', '__proto__', 'hasOwnProperty']) expect(everyFewWeeks({ repeats: repeat })).toBeNull();
        expect(everyFewWeeks({ repeats: 'every3' })).toBe(3);
    });

    test('R34 a date that is missing is named in the words a person reads', () => {
        expect(() => whyClosed({}, undefined)).toThrow('Not a date: undefined');
        expect(() => whyClosed({}, null)).toThrow('Not a date: null');
        expect(() => whyClosed({}, '2026-02-30')).toThrow('Not a date: 2026-02-30');
    });
});
