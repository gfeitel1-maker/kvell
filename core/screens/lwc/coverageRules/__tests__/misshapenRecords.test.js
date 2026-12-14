import { programWhere, absentAllDay, standInCovers, standInBlockIds, everyFewWeeks, whyClosed } from 'c/coverageRules';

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
