import { timeRange, hourLabels, shownNames, roomColumn, clock, spoken, PX_PER_MINUTE } from 'c/kvellGrid';
import { planDay } from 'c/coverageRules';
import { smallCenter, MONDAY } from '../../../../../../preview/testCenters';

const byId = (list) => new Map(list.map((x) => [x.id, x]));

describe('room column layout', () => {
    test('SHOW-10 time is shown and read the American way', () => {
        expect(clock('07:30')).toBe('7:30 AM');
        expect(clock('12:00')).toBe('12:00 PM');
        expect(clock('00:05')).toBe('12:05 AM');
        expect(clock('24:00')).toBe('12:00 AM');
        expect(spoken('13:05', '18:00')).toBe('1:05 PM to 6:00 PM');
    });

    test('the drawn span is whole hours around opening hours and anyone outside them', () => {
        const data = smallCenter({ covers: [{ id: 'c1', teacherId: 't-cara', roomId: 'r-pre', date: MONDAY, start: '18:00', end: '18:30' }] });
        const range = timeRange(planDay(data, MONDAY));
        expect(range).toEqual({ start: 7 * 60, end: 19 * 60 });
        expect(hourLabels(range).map((h) => h.label)).toEqual(['7 AM', '8 AM', '9 AM', '10 AM', '11 AM', '12 PM', '1 PM', '2 PM', '3 PM', '4 PM', '5 PM', '6 PM']);
        expect(timeRange(null)).toEqual({ start: 7 * 60, end: 18 * 60 });
    });

    test('one room column: blocks, staffing and lead marks for a room, from the plan alone', () => {
        const data = smallCenter({ absences: [{ id: 'a1', teacherId: 't-dov', date: MONDAY, start: '09:00', end: '10:00' }] });
        const plan = planDay(data, MONDAY);
        const teachersById = byId(data.teachers);
        const range = timeRange(plan);
        const column = roomColumn({
            plan,
            planned: plan.rooms.find((r) => r.roomId === 'r-pre'),
            roomName: 'Pre-K',
            teachersById,
            names: shownNames(plan, teachersById),
            range
        });
        expect(column.needs).toBe('needs 1');
        expect(column.blocks.map((b) => b.label)).toEqual(['Dov T.', 'Dov T.']);
        const under = column.staffing.find((s) => s.under);
        expect(under).toMatchObject({ start: '09:00', end: '10:00', label: '⚠ 0 of 1' });
        expect(under.style).toBe(`top:${120 * PX_PER_MINUTE}px;height:${60 * PX_PER_MINUTE}px`);
        expect(column.leadMarks.map((m) => m.label)).toEqual(['Pre-K: no lead, 9:00 AM to 10:00 AM.']);
    });
});
