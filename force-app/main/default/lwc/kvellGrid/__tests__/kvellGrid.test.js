import { timeRange, hourMarks, daySummary, needsAttention, problemStretches, problemWords, clock, spoken, coverRemovedText } from 'c/kvellGrid';
import { planDay } from 'c/coverageRules';
import { smallCenter, leadCenter, MONDAY } from '../../../../../../preview/testCenters';

const block = (id, teacherId, kind, start, end, roomId) => ({ id, teacherId, kind, roomId, weekday: 1, start, end });

describe('room column layout', () => {
    test('SHOW-10 time is shown and read the American way', () => {
        expect(clock('07:30')).toBe('7:30 AM');
        expect(clock('12:00')).toBe('12:00 PM');
        expect(clock('00:05')).toBe('12:05 AM');
        expect(clock('24:00')).toBe('12:00 AM');
        expect(spoken('13:05', '18:00')).toBe('1:05 PM to 6:00 PM');
    });

    test('SHOW-12 the drawn span is whole hours around opening hours and anyone outside them, with a line each half hour', () => {
        const data = smallCenter({ covers: [{ id: 'c1', teacherId: 't-cara', roomId: 'r-pre', date: MONDAY, start: '18:00', end: '18:30' }] });
        const range = timeRange(planDay(data, MONDAY));
        expect(range).toEqual({ start: 7 * 60, end: 19 * 60 });
        const marks = hourMarks(range);
        expect(marks.labels.map((h) => h.label)).toEqual(['7 AM', '8 AM', '9 AM', '10 AM', '11 AM', '12 PM', '1 PM', '2 PM', '3 PM', '4 PM', '5 PM', '6 PM']);
        expect(marks.lines.slice(0, 2).map((l) => l.className)).toEqual(['line line_half', 'line line_hour']);
        expect(timeRange(null)).toEqual({ start: 7 * 60, end: 18 * 60 });
        const early = smallCenter({ absences: [{ id: 'a1', teacherId: 't-ben', date: MONDAY, start: null, end: null }] });
        early.usualBlocks = [...early.usualBlocks, block('b8', 't-cara', 'break', '06:30', '06:45')];
        expect(timeRange(planDay(early, MONDAY))).toEqual({ start: 6 * 60, end: 18 * 60 });
    });

    test('the day summary counts rooms under, rooms with no lead, unknown needs, teachers absent and covers', () => {
        const data = leadCenter({
            absences: [{ id: 'a1', teacherId: 't-dov', date: MONDAY, start: '09:00', end: '10:00' }],
            covers: [{ id: 'c1', teacherId: 't-cara', roomId: 'r-tod', date: MONDAY, start: '13:00', end: '14:00' }]
        });
        const plan = planDay(data, MONDAY);
        expect(daySummary(plan)).toEqual({ roomsUnder: 1, roomsNoLead: 1, roomsUnknown: 0, teachersAbsent: 1, teachersCovering: 1 });
        expect(plan.rooms.map((r) => [r.roomId, needsAttention(r)])).toEqual([['r-pre', true], ['r-tod', false]]);
    });

    test('problem stretches split where the kind of problem changes, and read in words', () => {
        const data = leadCenter({ absences: [
            { id: 'a1', teacherId: 't-ben', date: MONDAY, start: '09:00', end: '10:00' },
            { id: 'a2', teacherId: 't-ana', date: MONDAY, start: '09:00', end: '09:30' }
        ], dailyCounts: [{ roomId: 'r-tod', date: MONDAY, count: 12 }] });
        const planned = planDay(data, MONDAY).rooms.find((r) => r.roomId === 'r-tod');
        const stretches = problemStretches(planned, { start: 420, end: 1080 });
        expect(stretches.slice(0, 3)).toEqual([
            { start: '07:00', end: '09:00', short: 1, uniform: true, noLead: false, unknown: false },
            { start: '09:00', end: '09:30', short: 3, uniform: true, noLead: true, unknown: false },
            { start: '09:30', end: '12:30', short: 2, uniform: false, noLead: false, unknown: false }
        ]);
        expect(stretches.slice(0, 3).map((p) => problemWords(p, planned))).toEqual(['1 under', '3 under, no lead', 'up to 2 under']);
        const unknown = leadCenter();
        unknown.rooms = unknown.rooms.map((r) => (r.id === 'r-pre' ? { ...r, childCount: -1 } : r));
        const bad = planDay(unknown, MONDAY).rooms.find((r) => r.roomId === 'r-pre');
        expect(problemStretches(bad, { start: 420, end: 1080 }).map((p) => problemWords(p, bad))).toEqual(["Need unknown: the child count can't be worked out"]);
        const noGroup = leadCenter();
        noGroup.rooms = noGroup.rooms.map((r) => (r.id === 'r-pre' ? { ...r, ageGroupIds: [] } : r));
        const ratio = planDay(noGroup, MONDAY).rooms.find((r) => r.roomId === 'r-pre');
        expect(problemWords(problemStretches(ratio, { start: 420, end: 1080 })[0], ratio, { ratio: 'rule' })).toBe("Need unknown: the rule can't be worked out");
    });
});

describe('ACT-18 what is said once a cover is removed', () => {
    const pending = { teacher: 'Avery Elmstead', room: 'Infants 3', start: '10:45', end: '11:15' };

    test('removed, in the center\'s words, naming the day when given', () => {
        expect(coverRemovedText(pending, { ok: true })).toBe('Removed: Avery Elmstead is no longer covering Infants 3, 10:45 AM to 11:15 AM.');
        expect(coverRemovedText({ ...pending, on: ' on Tuesday, December 8' }, { ok: true }, { covering: 'subbing' }))
            .toBe('Removed: Avery Elmstead is no longer subbing Infants 3 on Tuesday, December 8, 10:45 AM to 11:15 AM.');
    });

    test('refused, with the refusal\'s own words, or a plain reason when it has none', () => {
        expect(coverRemovedText(pending, { ok: false, error: ' insufficient access rights on object id. ' }))
            .toBe("Cover for Avery Elmstead in Infants 3 wasn't removed: insufficient access rights on object id.");
        expect(coverRemovedText(pending, { ok: false, error: null }, { cover: 'sub' }))
            .toBe("Sub for Avery Elmstead in Infants 3 wasn't removed: it could not be removed.");
    });
});
