// R43 (D195): a break or planning time changed for one day only. Every name is invented.
import { planDay, problemSubjects } from 'kvell-test/testRules';
import { smallCenter, MONDAY, NEXT_MONDAY } from 'kvell-test/testCenters';

// Ana's break, 12:30 to 13:00, every Monday, out of Toddlers; Ben's planning time 15:00 to 15:30.
const center = (dayChanges = [], more = {}) => {
    const base = smallCenter();
    return smallCenter({
        usualBlocks: [
            ...base.usualBlocks,
            { id: 'b5', teacherId: 't-ana', kind: 'break', weekday: 1, start: '12:30', end: '13:00' },
            { id: 'b6', teacherId: 't-ben', kind: 'planning', weekday: 1, start: '15:00', end: '15:30' }
        ],
        dayChanges,
        ...more
    });
};
const segmentsOf = (plan, teacherId) => plan.teachers.find((t) => t.teacherId === teacherId).segments;
const at = (plan, teacherId, time) => segmentsOf(plan, teacherId).find((s) => s.start <= time && time < s.end);
const room = (plan, id) => plan.rooms.find((r) => r.roomId === id);
const kinds = (plan) => plan.problems.map((p) => p.kind);

describe('R43 a break or planning time changed for one day only', () => {
    test('R43 with no day change, the usual break takes Ana out of Toddlers', () => {
        const plan = planDay(center(), MONDAY);
        expect(at(plan, 't-ana', '12:30')).toMatchObject({ place: 'break', start: '12:30', end: '13:00' });
        expect(at(plan, 't-ana', '12:30').dayChangeId).toBeUndefined();
    });

    test('R43 usual times and new times move the break that day only, the stretch naming the day change', () => {
        const moved = [{ id: 'dc1', teacherId: 't-ana', date: MONDAY, kind: 'break', usualStart: '12:30', usualEnd: '13:00', start: '13:30', end: '14:15' }];
        const plan = planDay(center(moved), MONDAY);
        expect(at(plan, 't-ana', '12:30')).toMatchObject({ place: 'room', roomId: 'r-tod' });
        expect(at(plan, 't-ana', '13:30')).toMatchObject({ place: 'break', start: '13:30', end: '14:15', dayChangeId: 'dc1' });
        expect(kinds(plan)).toEqual([]);
        // The next Monday is the usual week again.
        expect(at(planDay(center(moved), NEXT_MONDAY), 't-ana', '12:30')).toMatchObject({ place: 'break', start: '12:30', end: '13:00' });
    });

    test('R43 usual times alone skip the break, so Ana counts in her own room through it', () => {
        const skipped = [{ id: 'dc1', teacherId: 't-ana', date: MONDAY, kind: 'break', usualStart: '12:30', usualEnd: '13:00', start: null, end: null }];
        const plan = planDay(center(skipped), MONDAY);
        expect(segmentsOf(plan, 't-ana').some((s) => s.place === 'break')).toBe(false);
        expect(at(plan, 't-ana', '12:45')).toMatchObject({ place: 'room', roomId: 'r-tod' });
        // With no nap then, Toddlers needs both its teachers: under through the usual break, not through the skipped one.
        const noNap = { rooms: smallCenter().rooms.map((r) => ({ ...r, napStart: null, napEnd: null })) };
        const underThen = (p) => room(p, 'r-tod').under.some((u) => u.start < '13:00' && u.end > '12:30');
        expect(underThen(planDay(center(skipped, noNap), MONDAY))).toBe(false);
        expect(underThen(planDay(center([], noNap), MONDAY))).toBe(true);
    });

    test('R43 a cover over a skipped break is no longer a cover over a break (R10)', () => {
        const cover = { id: 'c1', teacherId: 't-ana', roomId: 'r-pre', date: MONDAY, start: '12:30', end: '13:00' };
        const over = planDay(center([], { covers: [cover] }), MONDAY);
        expect(kinds(over)).toContain('coverOverBreak');
        const skipped = [{ id: 'dc1', teacherId: 't-ana', date: MONDAY, kind: 'break', usualStart: '12:30', usualEnd: '13:00' }];
        const plan = planDay(center(skipped, { covers: [cover] }), MONDAY);
        expect(kinds(plan)).not.toContain('coverOverBreak');
        expect(at(plan, 't-ana', '12:45')).toMatchObject({ roomId: 'r-pre', coverId: 'c1' });
    });

    test('R43 new times alone add a break for that day; planning time works the same way', () => {
        const added = [
            { id: 'dc1', teacherId: 't-cara', date: MONDAY, kind: 'break', start: '11:00', end: '11:30' },
            { id: 'dc2', teacherId: 't-ben', date: MONDAY, kind: 'planning', usualStart: '15:00', usualEnd: '15:30', start: '16:00', end: '16:30' }
        ];
        const plan = planDay(center(added), MONDAY);
        expect(at(plan, 't-cara', '11:00')).toMatchObject({ place: 'break', start: '11:00', end: '11:30', dayChangeId: 'dc1' });
        expect(at(plan, 't-ben', '15:00')).toMatchObject({ place: 'room', roomId: 'r-tod' });
        expect(at(plan, 't-ben', '16:00')).toMatchObject({ place: 'planning', dayChangeId: 'dc2' });
        expect(kinds(plan)).toEqual([]);
    });

    test('R43 a day change on another date, or on a closed day, changes nothing', () => {
        const other = [{ id: 'dc1', teacherId: 't-ana', date: NEXT_MONDAY, kind: 'break', usualStart: '12:30', usualEnd: '13:00' }];
        expect(at(planDay(center(other), MONDAY), 't-ana', '12:30')).toMatchObject({ place: 'break' });
        const closed = smallCenter().center;
        const shut = center([{ id: 'dc1', teacherId: 't-ana', date: MONDAY, kind: 'break', usualStart: '12:30', usualEnd: '13:00' }], {
            center: { ...closed, specialDays: [{ id: 's1', date: MONDAY, closed: true }] }
        });
        expect(kinds(planDay(shut, MONDAY))).toEqual([]);
        const unmatched = center([{ id: 'dc2', teacherId: 't-ana', date: MONDAY, kind: 'break', usualStart: '09:00', usualEnd: '09:15' }], {
            center: { ...closed, specialDays: [{ id: 's1', date: MONDAY, closed: true }] }
        });
        expect(kinds(planDay(unmatched, MONDAY))).toEqual([]);
    });

    test('R43 usual times no block has, no times at all, or another kind change nothing and are flagged', () => {
        const unusable = [
            { id: 'dc1', teacherId: 't-ana', date: MONDAY, kind: 'break', usualStart: '12:00', usualEnd: '12:30' },
            { id: 'dc2', teacherId: 't-ben', date: MONDAY, kind: 'planning' },
            { id: 'dc3', teacherId: 't-dov', date: MONDAY, kind: 'room', start: '09:00', end: '10:00' }
        ];
        const plan = planDay(center(unusable), MONDAY);
        expect(plan.problems).toEqual(expect.arrayContaining([
            expect.objectContaining({ rule: 'R43', kind: 'dayChangeNoBlock', teacherId: 't-ana', recordKind: 'dayChange', recordId: 'dc1' }),
            expect.objectContaining({ rule: 'R43', kind: 'dayChangeNoBlock', teacherId: 't-ben', recordKind: 'dayChange', recordId: 'dc2' }),
            expect.objectContaining({ rule: 'R43', kind: 'dayChangeKind', teacherId: 't-dov', recordKind: 'dayChange', recordId: 'dc3' })
        ]));
        // The usual breaks stand.
        expect(at(plan, 't-ana', '12:30')).toMatchObject({ place: 'break', start: '12:30', end: '13:00' });
        expect(at(plan, 't-ben', '15:00')).toMatchObject({ place: 'planning' });
        expect(problemSubjects(plan.problems.find((p) => p.recordId === 'dc1'), center(unusable)).teacherIds).toEqual(['t-ana']);
    });

    test('R43 times that cannot be used, or a teacher not on the list, are refused (R11, R12)', () => {
        const bad = [
            { id: 'dc1', teacherId: 't-ana', date: MONDAY, kind: 'break', usualStart: '12:30', usualEnd: '13:00', start: '13:02', end: '13:30' },
            { id: 'dc2', teacherId: 't-ben', date: MONDAY, kind: 'planning', start: '16:00', end: '15:00' },
            { id: 'dc3', teacherId: 't-gone', date: MONDAY, kind: 'break', start: '10:00', end: '10:30' }
        ];
        const plan = planDay(center(bad), MONDAY);
        expect(plan.problems).toEqual(expect.arrayContaining([
            expect.objectContaining({ rule: 'R11', kind: 'notOnFiveMinutes', recordKind: 'dayChange', recordId: 'dc1' }),
            expect.objectContaining({ rule: 'R11', kind: 'endNotAfterStart', recordKind: 'dayChange', recordId: 'dc2' }),
            expect.objectContaining({ rule: 'R12', kind: 'unknownTeacher', recordKind: 'dayChange', recordId: 'dc3' })
        ]));
        expect(at(plan, 't-ana', '12:30')).toMatchObject({ place: 'break', start: '12:30', end: '13:00' });
    });
});
