import { planDay, coverOptions, coverRefusal, CoverRefused, usualRoomBlocks } from 'c/coverageRules';
import { smallCenter, programCenter, MONDAY, TUESDAY } from '../../../../../../preview/testCenters';

// Every name here is invented (preview/testCenters).
const inactivePre = () => smallCenter({ rooms: smallCenter().rooms.map((r) => (r.id === 'r-pre' ? { ...r, active: false } : r)) });

describe('R14 why Assign cover is refused, as a value', () => {
    test.each([
        ['an active room, usable times', smallCenter, MONDAY, 'r-tod', '09:00', '10:00', null],
        ['an end not after its start', smallCenter, MONDAY, 'r-tod', '10:00', '09:00', 'endNotAfterStart'],
        ['a time off the 5-minute marks', smallCenter, MONDAY, 'r-tod', '09:02', '10:00', 'notOnFiveMinutes'],
        ['something that is not a time', smallCenter, MONDAY, 'r-tod', 'nine', '10:00', 'notATime'],
        ['a room that is not there', smallCenter, MONDAY, 'r-nowhere', '09:00', '10:00', 'noSuchRoom'],
        ['an inactive room', inactivePre, MONDAY, 'r-pre', '09:00', '10:00', 'noSuchRoom'],
        ['a special program running that day (R29)', programCenter, MONDAY, 'p-club', '15:30', '18:00', null],
        ['a special program on a day it does not run', programCenter, TUESDAY, 'p-club', '15:30', '18:00', 'noSuchRoom']
    ])('R14 %s', (_, center, date, roomId, start, end, refused) => {
        const data = center();
        expect(coverRefusal(data, date, roomId, start, end)).toBe(refused);
        if (refused === null) {
            expect(Array.isArray(coverOptions(data, date, roomId, start, end))).toBe(true);
            return;
        }
        // A caller that didn't ask first gets a typed error carrying the same value.
        let thrown;
        try {
            coverOptions(data, date, roomId, start, end);
        } catch (e) {
            thrown = e;
        }
        expect(thrown).toBeInstanceOf(CoverRefused);
        expect(thrown.kind).toBe(refused);
    });
});

describe('ACT-15 Assign cover asks about a day without planning it again', () => {
    test('ACT-15 several stretches of one day give the same answers as fresh records, from the one shared plan', () => {
        const data = smallCenter({ absences: [{ id: 'a1', teacherId: 't-ben', date: MONDAY, start: '09:00', end: '12:00' }] });
        const plan = planDay(data, MONDAY);
        const stretches = [['09:00', '10:00'], ['10:00', '12:00'], ['13:00', '14:00']];
        for (const [start, end] of stretches) {
            // Asked of the same records again and again, and of a fresh copy: the same answer.
            expect(coverOptions(data, MONDAY, 'r-tod', start, end)).toEqual(coverOptions({ ...data }, MONDAY, 'r-tod', start, end));
        }
        // Asking never replaces the day's shared plan.
        expect(planDay(data, MONDAY)).toBe(plan);
    });

    test('ACT-15 a day asked about first by Assign cover is the plan screens then share', () => {
        const data = smallCenter();
        coverOptions(data, MONDAY, 'r-tod', '09:00', '10:00');
        expect(planDay(data, MONDAY)).toEqual(planDay({ ...data }, MONDAY));
        expect(planDay(data, MONDAY)).toBe(planDay(data, MONDAY));
    });

    test('ACT-15 the usual room blocks of a day are worked out once per records and shared, frozen', () => {
        const data = smallCenter();
        const blocks = usualRoomBlocks(data, MONDAY);
        expect(usualRoomBlocks(data, MONDAY)).toBe(blocks);
        expect(Object.isFrozen(blocks)).toBe(true);
        expect(Object.isFrozen(blocks[0])).toBe(true);
        expect(blocks).toEqual(usualRoomBlocks({ ...data }, MONDAY));
        expect(usualRoomBlocks(data, TUESDAY)).toEqual([]);
    });
});
