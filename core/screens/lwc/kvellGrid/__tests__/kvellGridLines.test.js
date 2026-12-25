// SHOW-810: what a room needs, said with need lines (R64). The plans are the rules' own, so the words are
// checked against what the rules answer. Made-up records: July 15, 2026 is a Wednesday.
import { needsText, coverageColumn, timeRange } from 'c/kvellGrid';
import { dailyPlan } from 'c/kvellPrintDay';
import { planDay } from 'kvell-test/testRules';

const DAY = '2026-07-15';
const center = (room) => ({
    center: { openTime: '08:00', closeTime: '16:00', openWeekdays: [1, 2, 3, 4, 5], specialDays: [] },
    ageGroups: [
        { id: 'six', name: 'Ages 6 to 8', childrenPerTeacher: 8, napChildrenPerTeacher: 24 },
        // No nap ratio of its own: nap changes nothing.
        { id: 'same', name: 'Ages 9 to 11', childrenPerTeacher: 8 }
    ],
    rooms: [{ id: 'r', name: 'Red Maples', active: true, ageGroupIds: ['six'], childCount: 24, ...room }],
    teachers: [],
    usualBlocks: [],
    absences: [],
    covers: []
});
const planned = (room) => planDay(center(room), DAY).rooms.find((r) => r.roomId === 'r');
const needs = (room) => needsText(planned(room), undefined, center(room).rooms[0]);
const said = (room) => {
    const plan = planDay(center(room), DAY);
    return coverageColumn({ planned: planned(room), room: center(room).rooms[0], roomName: 'Red Maples', range: timeRange(plan) })
        .segments.map((s) => s.title);
};

const SWIM = { name: 'Swim', start: '10:00', end: '10:45', childrenPerPerson: 6 };
const GATE = { ageGroupIds: [], childCount: null, needs: [{ name: 'Arrival', start: '08:00', end: '09:15', atLeast: 2 }, { name: 'Going home', start: '15:00', atLeast: 2 }] };

describe('SHOW-810 a need line is said by its name', () => {
    test('SHOW-810 the rest of the day first, then each line that makes it otherwise, once', () => {
        expect(needs({ needs: [SWIM] })).toBe('Needs 3, 4 at Swim');
        expect(needs({ needs: [SWIM, { ...SWIM, start: '14:00', end: '14:45' }] })).toBe('Needs 3, 4 at Swim');
        expect(needs({ needs: [SWIM, { name: 'Archery', start: '14:00', end: '15:00', atLeast: 5 }] })).toBe('Needs 3, 4 at Swim, 5 at Archery');
    });

    test('SHOW-810 a line all day says the whole need, and a gate says its two times', () => {
        expect(needs({ needs: [{ name: 'Trip to the lake', from: DAY, until: DAY, childrenPerPerson: 5 }] })).toBe('Needs 5 at Trip to the lake');
        expect(needs(GATE)).toBe('Needs 2 at Arrival, 2 at Going home');
    });

    test('SHOW-810 nap is still said beside a line', () => {
        const nap = { napStart: '12:00', napEnd: '13:00' };
        expect(needs({ ...nap, needs: [SWIM] })).toBe('Needs 3, 1 at nap, 4 at Swim');
        // Swim over every minute but nap's: the rest is nap's alone, and says so.
        expect(needs({ ...nap, needs: [{ ...SWIM, start: '08:00', end: '12:00' }, { ...SWIM, start: '13:00', end: '16:00' }] })).toBe('Needs 1 at nap, 4 at Swim');
    });

    test('SHOW-810 a need that holds on past nap is not said as only at nap', () => {
        // Nap changes nothing here, so the rules answer one stretch from the line's end to closing.
        const same = { ageGroupIds: ['same'], napStart: '12:00', napEnd: '13:00' };
        expect(needs({ ...same, needs: [{ ...SWIM, start: '08:00', end: '12:00' }] })).toBe('Needs 3, 4 at Swim');
        expect(needs({ ...same, needs: [{ ...SWIM, start: '08:00', end: '12:30' }] })).toBe('Needs 3, 4 at Swim');
        // Held no longer than nap, it is nap's.
        expect(needs({ ...same, needs: [{ ...SWIM, start: '08:00', end: '12:00' }, { ...SWIM, start: '13:00', end: '16:00' }] })).toBe('Needs 3 at nap, 4 at Swim');
    });

    test('SHOW-810 a line that brings the need down to nobody is named too', () => {
        const away = { name: 'Away', start: '10:00', end: '12:00', children: 0 };
        expect(needs({ needs: [away] })).toBe('Needs 3, no teachers at Away');
        expect(needs({ needs: [{ name: 'Away', from: DAY, until: DAY, children: 0 }] })).toBe('Needs no teachers at Away');
        expect(needsText(planned({ needs: [away] }), { teachers: 'staff' }, center({}).rooms[0])).toBe('Needs 3, no staff at Away');
        expect(needs({ needs: [{ ...away, name: '' }] })).toBe('Needs 3');
    });

    test('SHOW-810 a line with no name is part of the rest, and a room with no line in force reads as before', () => {
        expect(needs({ needs: [{ ...SWIM, name: '' }] })).toBe('Needs up to 4');
        expect(needs({ needs: [{ ...SWIM, name: '' }, { name: 'Archery', start: '14:00', end: '15:00', atLeast: 5 }] })).toBe('Needs up to 5');
        expect(needs({ needs: [{ ...SWIM, weekdays: [2] }] })).toBe('Needs 3');
        expect(needs({})).toBe('Needs 3');
    });

    test('SHOW-810 in a room with lines, nobody needed is not put down to no children', () => {
        expect(said(GATE)).toContain('Red Maples, 9:15 AM to 3:00 PM: nobody needed.');
        expect(said({ childCount: 0 })).toContain('Red Maples, 8:00 AM to 4:00 PM: no children, nobody needed.');
        expect(said({ childCount: 0, needs: [] })).toContain('Red Maples, 8:00 AM to 4:00 PM: no children, nobody needed.');
    });

    test('SHOW-810 the printed day says the same', () => {
        expect(dailyPlan(center({ needs: [SWIM] }), DAY).rooms[0].needs).toBe('Needs 3, 4 at Swim');
    });
});
