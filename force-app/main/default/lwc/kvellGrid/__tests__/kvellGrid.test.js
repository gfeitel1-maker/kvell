import { timeRange, hourMarks, roomColumn, daySummary, needsAttention, clock, spoken } from 'c/kvellGrid';
import { planDay } from 'c/coverageRules';
import { smallCenter, MONDAY } from '../../../../../../preview/testCenters';

const byId = (list) => new Map(list.map((x) => [x.id, x]));
const block = (id, teacherId, kind, start, end, roomId) => ({ id, teacherId, kind, roomId, weekday: 1, start, end });

function columnFor(data, roomId, words) {
    const plan = planDay(data, MONDAY);
    return roomColumn({
        plan,
        planned: plan.rooms.find((r) => r.roomId === roomId),
        room: data.rooms.find((r) => r.id === roomId),
        roomsById: byId(data.rooms),
        teachersById: byId(data.teachers),
        range: timeRange(plan),
        words
    });
}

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
        const data = smallCenter({
            absences: [{ id: 'a1', teacherId: 't-dov', date: MONDAY, start: '09:00', end: '10:00' }],
            covers: [{ id: 'c1', teacherId: 't-cara', roomId: 'r-tod', date: MONDAY, start: '13:00', end: '14:00' }]
        });
        const plan = planDay(data, MONDAY);
        expect(daySummary(plan)).toEqual({ roomsUnder: 1, roomsNoLead: 1, roomsUnknown: 0, teachersAbsent: 1, teachersCovering: 1 });
        expect(plan.rooms.map((r) => [r.roomId, needsAttention(r)])).toEqual([['r-pre', true], ['r-tod', false]]);
    });

    test('a room\'s needs read as a decision needs them: none, one figure, a range, unknown or closed', () => {
        const none = smallCenter();
        none.rooms = none.rooms.map((r) => ({ ...r, childCount: 0 }));
        expect(columnFor(none, 'r-pre').needs).toBe('Needs no teachers');
        expect(columnFor(smallCenter(), 'r-tod').needs).toBe('Needs 1 to 2');
        expect(columnFor(smallCenter(), 'r-pre').needs).toBe('Needs 1');
        const unknown = smallCenter();
        unknown.rooms = unknown.rooms.map((r) => (r.id === 'r-pre' ? { ...r, ageGroupIds: [] } : r));
        expect(columnFor(unknown, 'r-pre').needs).toBe('Needs ?');
    });

    test('lanes: a float covering in has their role, a teacher with no known role has none', () => {
        const data = smallCenter({ covers: [{ id: 'c1', teacherId: 't-cara', roomId: 'r-pre', date: MONDAY, start: '09:00', end: '10:00' }] });
        data.teachers = data.teachers.map((t) => (t.id === 't-dov' ? { ...t, role: 'principal' } : t));
        const column = columnFor(data, 'r-pre');
        expect(column.laneNames.map((l) => [l.name, l.role])).toEqual([['Dov Test', ''], ['Cara Float', 'Float']]);
        expect(column.items.find((i) => i.teacherId === 't-dov').ariaLabel).toBe('Dov Test: here, 7:00 AM to 6:00 PM');
        expect(column.lanes).toBe(2);
    });

    test('a room with nobody in it still has one lane', () => {
        const data = smallCenter();
        data.rooms = [...data.rooms, { id: 'r-new', name: 'New room', displayOrder: 3, active: true, childCount: 0, ageGroupIds: ['inf'] }];
        const column = columnFor(data, 'r-new');
        expect([column.lanes, column.items, column.bands]).toEqual([1, [], []]);
    });

    test('nothing is drawn past the end of the drawn day', () => {
        const plan = planDay(smallCenter(), MONDAY);
        const empty = roomColumn({ plan, planned: plan.rooms[0], room: undefined, roomsById: new Map(), teachersById: new Map(), range: { start: 600, end: 600 } });
        expect([empty.bands, empty.items]).toEqual([[], []]);
    });
});
