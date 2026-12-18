// R41 (D187): who could go in to a gap, and the list a center can turn on in Setup. Every name is invented.
import { couldGoIn, groupCouldGoIn, coverFor } from 'kvell-test/testRules';
import { smallCenter, MONDAY } from 'kvell-test/testCenters';

// Dov, Pre-K's only teacher, out 9:00 to 10:00 and again 12:30 to 13:30: Pre-K is under both times.
const center = (more = {}) =>
    smallCenter({
        absences: [
            { id: 'ab1', teacherId: 't-dov', date: MONDAY, start: '09:00', end: '10:00', reason: 'Dentist' },
            { id: 'ab2', teacherId: 't-dov', date: MONDAY, start: '12:30', end: '13:30', reason: 'Dentist' }
        ],
        ...more
    });
const byId = (all) => Object.fromEntries(all.map((o) => [o.teacherId, o]));

describe('R41 who could go in', () => {
    test('R41 everyone active is answered, in name order, with one plain fact each', () => {
        const all = couldGoIn(center(), MONDAY, 'r-pre', '09:00', '10:00');
        expect(all.map((o) => o.name)).toEqual(['Ana Example', 'Ben Sample', 'Cara Float', 'Dov Test']);
        const o = byId(all);
        // Toddlers needs both its teachers then: moving either leaves it 1 short.
        expect(o['t-ana']).toMatchObject({ group: 'teachers', can: false, fact: { kind: 'short', roomId: 'r-tod', short: 1 } });
        expect(o['t-cara']).toMatchObject({ group: 'subs', can: true, whole: true, gives: [{ start: '09:00', end: '10:00' }], fact: { kind: 'free' } });
        expect(o['t-dov']).toMatchObject({ can: false, fact: { kind: 'absent' } });
    });

    test('R41 a room with one to spare at nap gives its teachers then, saying it is during nap', () => {
        const o = byId(couldGoIn(center(), MONDAY, 'r-pre', '12:30', '13:30'));
        expect(o['t-ana']).toMatchObject({ can: true, whole: true, fact: { kind: 'spare', roomId: 'r-tod', spare: 1, nap: true } });
        expect(o['t-ben']).toMatchObject({ can: true, whole: true, fact: { kind: 'spare', roomId: 'r-tod', spare: 1, nap: true } });
    });

    test('R41 someone on a break is left out, and able to give part of the gap gives only that part', () => {
        const data = center({
            usualBlocks: [...smallCenter().usualBlocks, { id: 'b5', teacherId: 't-cara', kind: 'break', weekday: 1, start: '09:30', end: '10:00' }]
        });
        expect(byId(couldGoIn(data, MONDAY, 'r-pre', '09:00', '10:00'))['t-cara']).toMatchObject({ can: true, whole: false, gives: [{ start: '09:00', end: '09:30' }], fact: { kind: 'free' } });
        expect(byId(couldGoIn(data, MONDAY, 'r-pre', '09:30', '10:00'))['t-cara']).toMatchObject({ can: false, gives: [], fact: { kind: 'break' } });
    });

    test('R41 less than 15 minutes to give is not enough', () => {
        const data = center({
            usualBlocks: [...smallCenter().usualBlocks, { id: 'b5', teacherId: 't-cara', kind: 'break', weekday: 1, start: '09:10', end: '10:00' }]
        });
        expect(byId(couldGoIn(data, MONDAY, 'r-pre', '09:00', '10:00'))['t-cara']).toMatchObject({ can: false, fact: { kind: 'break' } });
    });

    test('R41 a substitute or admin not scheduled could go in, each in their group', () => {
        const data = center({
            teachers: [...smallCenter().teachers, { id: 't-eve', name: 'Eve Sub', role: 'substitute', active: true }, { id: 't-fin', name: 'Fin Office', role: 'admin', active: true }]
        });
        const o = byId(couldGoIn(data, MONDAY, 'r-pre', '09:00', '10:00'));
        expect(o['t-eve']).toMatchObject({ group: 'subs', can: true, whole: true, fact: { kind: 'notScheduled' } });
        expect(o['t-fin']).toMatchObject({ group: 'admins', can: true, whole: true, fact: { kind: 'notScheduled' } });
    });

    test('R41 a place the rules refuse is refused as Assign cover refuses it', () => {
        expect(coverFor(center(), MONDAY, 'r-gone', '09:00', '10:00').refused).toBe('noSuchRoom');
        expect(() => couldGoIn(center(), MONDAY, 'r-gone', '09:00', '10:00')).toThrow(expect.objectContaining({ name: 'CoverRefused', kind: 'noSuchRoom' }));
    });
});

describe('R41 the list a center can turn on', () => {
    test('R41 only those who could go in, in three groups, whole gap first, then A to Z, never ranked otherwise', () => {
        const data = center({
            teachers: [...smallCenter().teachers, { id: 't-eve', name: 'Eve Sub', role: 'substitute', active: true }, { id: 't-fin', name: 'Fin Office', role: 'admin', active: true }],
            usualBlocks: [...smallCenter().usualBlocks, { id: 'b5', teacherId: 't-cara', kind: 'break', weekday: 1, start: '13:00', end: '13:30' }]
        });
        const groups = groupCouldGoIn(couldGoIn(data, MONDAY, 'r-pre', '12:30', '13:30'));
        expect(groups.map((g) => [g.key, g.options.map((o) => o.name)])).toEqual([
            // Cara can give only half the gap (her break): after Eve, who can take it all.
            ['subs', ['Eve Sub', 'Cara Float']],
            ['teachers', ['Ana Example', 'Ben Sample']],
            ['admins', ['Fin Office']]
        ]);
    });

    test('R41 an empty group is left out, and nobody who could not go in is listed', () => {
        const groups = groupCouldGoIn(couldGoIn(center(), MONDAY, 'r-pre', '09:00', '10:00'));
        expect(groups).toEqual([{ key: 'subs', options: [expect.objectContaining({ teacherId: 't-cara' })] }]);
    });
});
