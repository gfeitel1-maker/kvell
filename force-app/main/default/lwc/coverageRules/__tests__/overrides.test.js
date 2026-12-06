import { planDay, coverOptions, problemSubjects } from 'c/coverageRules';
import { smallCenter as center, MONDAY, TUESDAY } from '../../../../../../preview/testCenters';

// Ben is out 9 to 11 on Monday, so Toddlers (8 children, 4 per teacher, needs 2) is 1 short then.
const benOut = { id: 'a1', teacherId: 't-ben', date: MONDAY, start: '09:00', end: '11:00' };
const fine = (extra = {}) => ({ id: 'o1', roomId: 'r-tod', date: MONDAY, start: '09:00', end: '10:15', by: 'Dana', note: 'Field trip', ...extra });
const room = (plan, id) => plan.rooms.find((r) => r.roomId === id);

describe('R20 an override marks a room fine for a time on its date', () => {
    test('R20 the marked times are not under; after the override ends the room is judged again', () => {
        const plan = planDay(center({ absences: [benOut], overrides: [fine()] }), MONDAY);
        expect(room(plan, 'r-tod').under).toEqual([{ short: 1, start: '10:15', end: '11:00' }]);
    });

    test('R20 without an override the same room is under for the whole absence', () => {
        const plan = planDay(center({ absences: [benOut] }), MONDAY);
        expect(room(plan, 'r-tod').under).toEqual([{ short: 1, start: '09:00', end: '11:00' }]);
        expect(room(plan, 'r-tod').overrides).toEqual([]);
    });

    test('R20 the counts stay as they are: the marked stretch names its override, never counted as covered', () => {
        const plan = planDay(center({ absences: [benOut], overrides: [fine()] }), MONDAY);
        const staffing = room(plan, 'r-tod').staffing.filter((s) => s.start >= '09:00' && s.end <= '11:00');
        expect(staffing).toEqual([
            { need: 2, have: 1, start: '09:00', end: '10:15', overrideId: 'o1' },
            { need: 2, have: 1, start: '10:15', end: '11:00' }
        ]);
    });

    test('R20 only times that would be under are marked fine; fully staffed times in the override stay as they are', () => {
        const plan = planDay(center({ absences: [benOut], overrides: [fine({ start: '08:00' })] }), MONDAY);
        const staffing = room(plan, 'r-tod').staffing.filter((s) => s.start >= '07:00' && s.end <= '10:15');
        expect(staffing).toEqual([
            { need: 2, have: 2, start: '07:00', end: '09:00' },
            { need: 2, have: 1, start: '09:00', end: '10:15', overrideId: 'o1' }
        ]);
        expect(room(plan, 'r-tod').overrides.map((o) => [o.start, o.end])).toEqual([['08:00', '10:15']]);
    });

    test('R20 an override on another date, or in another room, changes nothing', () => {
        const plan = planDay(center({ absences: [benOut], overrides: [fine({ date: TUESDAY }), fine({ id: 'o2', roomId: 'r-pre' })] }), MONDAY);
        expect(room(plan, 'r-tod').under).toEqual([{ short: 1, start: '09:00', end: '11:00' }]);
        expect(room(plan, 'r-pre').under).toEqual([]);
        expect(room(plan, 'r-pre').overrides).toHaveLength(1);
    });

    test('R20 an override only counts within the room\'s open hours', () => {
        const plan = planDay(center({ overrides: [fine({ start: '05:00', end: '07:30' })] }), MONDAY);
        expect(room(plan, 'r-tod').overrides).toEqual([{ overrideId: 'o1', start: '07:00', end: '07:30', until: '07:30', by: 'Dana', note: 'Field trip' }]);
    });

    test('R20 changing staffing does not remove it: a cover placed later leaves the override in place', () => {
        const covers = [{ id: 'c1', teacherId: 't-cara', roomId: 'r-tod', date: MONDAY, start: '09:00', end: '11:00' }];
        const plan = planDay(center({ absences: [benOut], covers, overrides: [fine()] }), MONDAY);
        expect(room(plan, 'r-tod').under).toEqual([]);
        expect(room(plan, 'r-tod').overrides.map((o) => o.overrideId)).toEqual(['o1']);
        expect(plan.problems.filter((p) => p.recordKind === 'override')).toEqual([]);
    });
});

describe('R21 an override says who marked it and until when', () => {
    test('R21 each override is listed with who marked it, its note and the time it ends', () => {
        const plan = planDay(center({ absences: [benOut], overrides: [fine()] }), MONDAY);
        expect(room(plan, 'r-tod').overrides).toEqual([{ overrideId: 'o1', start: '09:00', end: '10:15', until: '10:15', by: 'Dana', note: 'Field trip' }]);
    });

    test('R21 an override past closing is fine only until the room closes; missing words are blank', () => {
        const plan = planDay(center({ overrides: [fine({ start: '17:00', end: '20:00', by: undefined, note: null })] }), MONDAY);
        expect(room(plan, 'r-tod').overrides).toEqual([{ overrideId: 'o1', start: '17:00', end: '18:00', until: '18:00', by: '', note: '' }]);
    });

    test('R21 where two overlap, the one lasting longer is said, then the first by id', () => {
        const overrides = [fine({ id: 'o2', start: '09:30', end: '11:00', by: 'Sam' }), fine(), fine({ id: 'o3', start: '09:30', end: '11:00', by: 'Lee' })];
        const plan = planDay(center({ absences: [benOut], overrides }), MONDAY);
        expect(room(plan, 'r-tod').overrides.map((o) => [o.overrideId, o.start, o.end, o.by])).toEqual([
            ['o1', '09:00', '09:30', 'Dana'],
            ['o2', '09:30', '11:00', 'Sam']
        ]);
        expect(room(plan, 'r-tod').under).toEqual([]);
    });

    test('R21 teachers covering work as before: Assign cover still lists everyone with the same facts and effects', () => {
        const without = coverOptions(center({ absences: [benOut] }), MONDAY, 'r-tod', '09:00', '10:00');
        const marked = coverOptions(center({ absences: [benOut], overrides: [fine()] }), MONDAY, 'r-tod', '09:00', '10:00');
        expect(marked).toEqual(without);
    });
});

describe('R22 an override that cannot apply changes nothing and is shown', () => {
    test('R22 times that are not usable are refused and flagged', () => {
        const overrides = [fine({ id: 'o1', end: '09:00' }), fine({ id: 'o2', start: '09:02' }), fine({ id: 'o3', start: 'nine' })];
        const plan = planDay(center({ absences: [benOut], overrides }), MONDAY);
        expect(room(plan, 'r-tod').under).toEqual([{ short: 1, start: '09:00', end: '11:00' }]);
        expect(plan.problems).toEqual(expect.arrayContaining([
            { rule: 'R22', kind: 'endNotAfterStart', recordKind: 'override', recordId: 'o1' },
            { rule: 'R22', kind: 'notOnFiveMinutes', recordKind: 'override', recordId: 'o2' },
            { rule: 'R22', kind: 'notATime', recordKind: 'override', recordId: 'o3' }
        ]));
    });

    test('R22 an override for a room that is inactive or gone is flagged, and its room found', () => {
        const data = center({ overrides: [fine({ roomId: 'r-gone' })] });
        const plan = planDay(data, MONDAY);
        const flagged = plan.problems.find((p) => p.recordKind === 'override');
        expect(flagged).toEqual({ rule: 'R22', kind: 'inactiveRoom', recordKind: 'override', recordId: 'o1', roomId: 'r-gone' });
        expect(problemSubjects(flagged, data)).toEqual({ teacherIds: [], roomIds: ['r-gone'] });
        expect(problemSubjects({ rule: 'R22', kind: 'notATime', recordKind: 'override', recordId: 'o1' }, data)).toEqual({ teacherIds: [], roomIds: ['r-gone'] });
    });

    test('R22 on a closed day an override marks nothing', () => {
        const data = center({ center: { ...center().center, specialDays: [{ id: 's1', date: MONDAY, closed: true }] }, overrides: [fine()] });
        expect(room(planDay(data, MONDAY), 'r-tod').overrides).toEqual([]);
    });
});
