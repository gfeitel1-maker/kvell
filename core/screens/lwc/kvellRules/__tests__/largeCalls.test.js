// The rules' large calls (the doorway, kvellRules): one call for each question a screen asks, answering
// what the smaller rules answer for it, so a call into the rules built as WebAssembly copies the records
// across once. Each is held here to the smaller rules' own answers. Every name is invented.
import {
    coverFor,
    coverOptions,
    coverRefusal,
    standInFor,
    standInOptions,
    standInPieces,
    standInCovers,
    standInBlockIds,
    absentAllDay
} from 'kvell-test/testRules';
import { smallCenter, programCenter, MONDAY, SATURDAY } from 'kvell-test/testCenters';

const OUT = { id: 'ab-ana', teacherId: 't-ana', date: MONDAY, start: null, end: null, reason: 'Sick' };
const PART = { ...OUT, start: '09:00', end: '10:00' };

describe('R14 R11 cover for a stretch, in one call: the refusal, or everyone who could cover it', () => {
    const asks = [
        [smallCenter(), MONDAY, 'r-tod', '07:00', '09:00'],
        [smallCenter(), MONDAY, 'r-pre', '12:00', '12:30'],
        [smallCenter({ absences: [PART] }), MONDAY, 'r-tod', '08:30', '10:30'],
        [smallCenter(), MONDAY, 'r-tod', '09:00', '09:00'],
        [smallCenter(), MONDAY, 'r-tod', '09:02', '10:00'],
        [smallCenter(), MONDAY, 'r-tod', 'nine', '10:00'],
        [smallCenter(), MONDAY, 'r-gone', '09:00', '10:00'],
        [programCenter(), SATURDAY, 'p-gym', '09:00', '10:00'],
        [programCenter(), MONDAY, 'p-club', '15:30', '16:30'],
        [programCenter(), MONDAY, 'p-gym', '09:00', '10:00']
    ];

    test.each(asks)('R14 R11 coverFor answers as coverRefusal and coverOptions (%#)', (data, date, placeId, start, end) => {
        const refused = coverRefusal(data, date, placeId, start, end);
        const answer = coverFor(data, date, placeId, start, end);
        expect(answer).toEqual({ refused, options: refused ? [] : coverOptions(data, date, placeId, start, end) });
    });

    test('R14 a refused stretch is said, never thrown', () => {
        expect(coverFor(smallCenter(), MONDAY, 'r-gone', '09:00', '10:00')).toEqual({ refused: 'noSuchRoom', options: [] });
        expect(coverFor(smallCenter(), MONDAY, 'r-tod', '10:00', '09:00')).toEqual({ refused: 'endNotAfterStart', options: [] });
    });
});

describe('R38 a stand-in for an absent teacher, in one call: whether they are out all day, who is in their place, the day to take, and who could take it', () => {
    const covers = [{ id: 'cv1', teacherId: 't-cara', date: MONDAY, roomId: 'r-tod', start: '07:00', end: '12:00', standsInFor: 't-ana' }];
    const asks = [
        [smallCenter({ absences: [OUT] }), MONDAY, 't-ana'],
        [smallCenter({ absences: [OUT], covers }), MONDAY, 't-ana'],
        [smallCenter({ absences: [PART] }), MONDAY, 't-ana'],
        [smallCenter(), MONDAY, 't-ana'],
        [smallCenter({ absences: [OUT] }), SATURDAY, 't-ana'],
        [smallCenter({ absences: [OUT] }), MONDAY, 't-nobody']
    ];

    test.each(asks)('R38 R40 standInFor answers as absentAllDay, standInCovers, standInPieces, standInBlockIds and standInOptions (%#)', (data, date, teacherId) => {
        const answer = standInFor(data, date, teacherId);
        // R40: a day of one shift has no shifts.
        const { pieces, options, shifts = [], byShift = false } = standInOptions(data, date, teacherId);
        expect({ ...answer }).toEqual({
            allDay: absentAllDay(data, date, teacherId),
            covers: standInCovers(data, date, teacherId),
            pieces: standInPieces(data, date, teacherId),
            blockIds: standInBlockIds(data, date, teacherId),
            options,
            shifts,
            byShift
        });
        expect(answer.pieces).toEqual(pieces);
    });

    test('R38 the same question for the same records gives the same answer, its day worked out once', () => {
        const data = smallCenter({ absences: [OUT] });
        const first = standInFor(data, MONDAY, 't-ana');
        expect(standInFor(data, MONDAY, 't-ana')).toBe(first);
        expect(first.options).toBe(first.options);
        expect(first.pieces).toBe(first.pieces);
        expect(standInFor(smallCenter({ absences: [OUT] }), MONDAY, 't-ana')).not.toBe(first);
    });

    test('R38 a day the rules can\'t plan throws each time its stand-in is read, never an empty answer after', () => {
        const data = smallCenter({ absences: [OUT], center: { ...smallCenter().center, openTime: 'seven' } });
        const answer = standInFor(data, MONDAY, 't-ana');
        expect(() => standInPieces(data, MONDAY, 't-ana')).toThrow('Not a time: seven');
        for (const part of ['pieces', 'options']) {
            expect(() => answer[part]).toThrow('Not a time: seven');
            expect(() => answer[part]).toThrow('Not a time: seven');
        }
    });
});
