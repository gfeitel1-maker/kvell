import { planDay, problemSubjects, PROBLEM_KINDS } from 'c/coverageRules';
import { smallCenter, awkwardCenter, MONDAY } from '../../../../../../preview/testCenters';

describe('what a problem is about', () => {
    const data = smallCenter({
        usualBlocks: [
            ...smallCenter().usualBlocks,
            { id: 'k1', teacherId: 't-ana', kind: 'break', weekday: 1, start: '11:00', end: '11:30' },
            { id: 'k2', teacherId: 't-ana', kind: 'break', weekday: 1, start: '11:00', end: '11:30' }
        ],
        covers: [{ id: 'c1', teacherId: 't-cara', roomId: 'r-pre', date: MONDAY, start: '09:00', end: '10:00' }],
        absences: [{ id: 'a1', teacherId: 't-ben', date: MONDAY, start: '09:00', end: '09:07' }],
        center: { ...smallCenter().center, specialDays: [{ id: 's1', date: MONDAY, closeTime: '19:00', roomIds: ['r-tod'] }] }
    });
    const about = (p) => problemSubjects(p, data);

    test('a teacher, a room, a cover, or records, whichever the problem names', () => {
        expect(about({ kind: 'inactiveTeacher', teacherId: 't-ben' })).toEqual({ teacherIds: ['t-ben'], roomIds: [] });
        expect(about({ kind: 'noAgeGroup', roomId: 'r-pre' })).toEqual({ teacherIds: [], roomIds: ['r-pre'] });
        expect(about({ kind: 'coverNotNeeded', coverId: 'c1' })).toEqual({ teacherIds: ['t-cara'], roomIds: ['r-pre'] });
        expect(about({ kind: 'notOnFiveMinutes', recordKind: 'absence', recordId: 'a1' })).toEqual({ teacherIds: ['t-ben'], roomIds: [] });
        expect(about({ kind: 'doubleBooked', teacherId: 't-ana', recordKind: 'usualBlock', recordIds: ['b1', 'b4'] }))
            .toEqual({ teacherIds: ['t-ana', 't-dov'], roomIds: ['r-pre', 'r-tod'] });
        expect(about({ kind: 'duplicate', recordKind: 'teacher', recordId: 't-dov' })).toEqual({ teacherIds: ['t-dov'], roomIds: [] });
        expect(about({ kind: 'invalidRatio', recordKind: 'room', recordId: 'r-tod' })).toEqual({ teacherIds: [], roomIds: ['r-tod'] });
        expect(about({ kind: 'duplicate', recordKind: 'ageGroup', recordId: 'tod' })).toEqual({ teacherIds: [], roomIds: ['r-tod'] });
        expect(about({ kind: 'widensHours', recordKind: 'specialDay', recordId: 's1' })).toEqual({ teacherIds: [], roomIds: ['r-tod'] });
        expect(about({ kind: 'notOnFiveMinutes', recordKind: 'center' })).toEqual({ teacherIds: [], roomIds: [] });
        expect(about({ kind: 'badCount', recordKind: 'dailyCount', roomId: 'r-tod', recordId: 'd1' })).toEqual({ teacherIds: [], roomIds: ['r-tod'] });
        expect(about({ kind: 'unknownTeacher', recordKind: 'cover', recordId: 'gone' })).toEqual({ teacherIds: [], roomIds: [] });
        expect(problemSubjects({ kind: 'widensHours', recordKind: 'specialDay', recordId: 's1' }, {})).toEqual({ teacherIds: [], roomIds: [] });
        expect(problemSubjects({ kind: 'coverNotNeeded', coverId: 'c1' }, {})).toEqual({ teacherIds: [], roomIds: [] });
        expect(problemSubjects({ kind: 'duplicate', recordKind: 'ageGroup', recordId: 'g' }, {})).toEqual({ teacherIds: [], roomIds: [] });
        expect(problemSubjects({ kind: 'duplicate', recordKind: 'ageGroup', recordId: 'g' }, { rooms: [{ id: 'r' }] })).toEqual({ teacherIds: [], roomIds: [] });
    });

    test('every problem the rules report on real days resolves to someone or something it names', () => {
        for (const [input, date] of [[data, MONDAY], [awkwardCenter(), MONDAY]]) {
            for (const p of planDay(input, date).problems) {
                expect(PROBLEM_KINDS).toContain(p.kind);
                const { teacherIds, roomIds } = problemSubjects(p, input);
                if (p.recordKind !== 'center') expect(teacherIds.length + roomIds.length).toBeGreaterThan(0);
            }
        }
    });
});
