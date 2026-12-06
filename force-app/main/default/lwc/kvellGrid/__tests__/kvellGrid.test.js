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
        ageGroups: data.ageGroups,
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
    });

    test('SHOW-13 the day summary counts rooms under, rooms with no lead, unknown needs, teachers absent and covers', () => {
        const data = smallCenter({
            absences: [{ id: 'a1', teacherId: 't-dov', date: MONDAY, start: '09:00', end: '10:00' }],
            covers: [{ id: 'c1', teacherId: 't-cara', roomId: 'r-tod', date: MONDAY, start: '13:00', end: '14:00' }]
        });
        const plan = planDay(data, MONDAY);
        expect(daySummary(plan)).toEqual({ roomsUnder: 1, roomsNoLead: 1, roomsUnknown: 0, teachersAbsent: 1, covers: 1 });
        expect(plan.rooms.map((r) => [r.roomId, needsAttention(r)])).toEqual([['r-pre', true], ['r-tod', false]]);
    });

    test('a room\'s needs read in words: none, one figure, a range, or a different figure at nap', () => {
        const none = smallCenter();
        none.rooms = none.rooms.map((r) => ({ ...r, childCount: 0 }));
        expect(columnFor(none, 'r-pre').header.needs).toBe('Needs no teachers');
        const counted = smallCenter({ dailyCounts: [] });
        counted.rooms = counted.rooms.map((r) => (r.id === 'r-tod' ? { ...r, napStart: undefined, napEnd: undefined } : r));
        counted.center = { ...counted.center, specialDays: [] };
        counted.ageGroups = counted.ageGroups.map((g) => (g.id === 'tod' ? { ...g, napChildrenPerTeacher: 8 } : g));
        expect(columnFor(counted, 'r-tod').header.needs).toBe('Needs 2 teachers');
        const ranged = smallCenter();
        ranged.rooms = ranged.rooms.map((r) => (r.id === 'r-tod' ? { ...r, napStart: '12:30', napEnd: '14:30', ageGroupIds: ['tod', 'pre'] } : r));
        ranged.ageGroups = ranged.ageGroups.map((g) => (g.id === 'tod' ? { ...g, napChildrenPerTeacher: 2 } : g));
        expect(columnFor(ranged, 'r-tod').header.needs).toBe('Needs 2 to 4 teachers');
        const unknown = smallCenter();
        unknown.rooms = unknown.rooms.map((r) => (r.id === 'r-pre' ? { ...r, ageGroupIds: [] } : r));
        expect(columnFor(unknown, 'r-pre').header.needs).toBe('');
    });

    test('a room under many times lists the first two and counts the rest', () => {
        const data = smallCenter({ absences: ['09:00', '10:00', '11:00', '12:00'].map((start, i) => ({
            id: `a${i}`, teacherId: 't-dov', date: MONDAY, start, end: `${start.slice(0, 2)}:30`
        })) });
        const statuses = columnFor(data, 'r-pre').header.statuses.map((s) => s.text);
        expect(statuses[0]).toBe('⚠ Under: 9:00 AM to 9:30 AM, 10:00 AM to 10:30 AM and 2 more');
    });

    test('lanes: a float covering in has their role, a teacher with no known role has none, planning time is named', () => {
        const data = smallCenter({ covers: [{ id: 'c1', teacherId: 't-cara', roomId: 'r-pre', date: MONDAY, start: '09:00', end: '10:00' }] });
        data.teachers = data.teachers.map((t) => (t.id === 't-dov' ? { ...t, role: 'principal' } : t));
        data.usualBlocks = [...data.usualBlocks, block('b7', 't-dov', 'planning', '15:00', '16:00')];
        const column = columnFor(data, 'r-pre');
        expect(column.header.laneNames.map((l) => [l.name, l.role])).toEqual([['Dov Test', ''], ['Cara Float', 'Float']]);
        expect(column.items.find((i) => i.teacherId === 't-dov' && i.sub === '').ariaLabel).toBe('Dov Test: here, 7:00 AM to 3:00 PM');
        expect(column.items.map((i) => i.label)).toContain('Planning time');
        expect(column.lanes).toBe(2);
    });

    test('a room with nobody in it still has one lane and an honest header', () => {
        const data = smallCenter();
        data.rooms = [...data.rooms, { id: 'r-new', name: 'New room', displayOrder: 3, active: true, childCount: 0, ageGroupIds: ['inf'] }];
        const column = columnFor(data, 'r-new');
        expect(column.lanes).toBe(1);
        expect(column.header.details).toBe('0 children · Infants: 1 teacher to 3');
        expect(column.header.statuses.map((s) => s.text)).toEqual(['✓ Fully staffed all day']);
        expect(column.items).toEqual([]);
    });

    test('an age group with no name, and an alert lane with nothing past the end of the day', () => {
        const data = smallCenter();
        data.ageGroups = data.ageGroups.map((g) => (g.id === 'pre' ? { ...g, name: ' ' } : g));
        expect(columnFor(data, 'r-pre').header.details).toBe('10 children · (no name): 1 teacher to 10');
        const plan = planDay(smallCenter(), MONDAY);
        const empty = roomColumn({ plan, planned: plan.rooms[0], room: undefined, roomsById: new Map(), teachersById: new Map(), ageGroups: [], range: { start: 600, end: 600 } });
        expect([empty.alerts, empty.items]).toEqual([[], []]);
    });
});
