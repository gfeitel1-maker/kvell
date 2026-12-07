import { planDay, coverOptions, usualRoomBlocks, specialDayOccurs, specialDaysOn, specialDayDates } from 'c/coverageRules';
import { coverageColumn, timeRange } from 'c/kvellGrid';

import { smallCenter as center, MONDAY, TUESDAY, NEXT_MONDAY } from '../../../../../../preview/testCenters';
import { exampleCenter } from '../../../../../../preview/centers/index.js';

const room = (plan, id) => plan.rooms.find((r) => r.roomId === id);
const kinds = (plan) => plan.problems.map((p) => p.kind);
const withRoom = (id, changes, extra = {}) => center({ rooms: center().rooms.map((r) => (r.id === id ? { ...r, ...changes } : r)), ...extra });
const FRIDAY = '2026-12-11';

describe('R24 each room its own hours', () => {
    test('R24 a room opening at 6:30 is judged from 6:30; one closing at 4 PM needs nobody after', () => {
        const data = center({
            rooms: center().rooms.map((r) => (r.id === 'r-tod' ? { ...r, openTime: '06:30' } : r.id === 'r-pre' ? { ...r, closeTime: '16:00' } : r))
        });
        const plan = planDay(data, MONDAY);
        expect(room(plan, 'r-tod').hours).toEqual({ open: '06:30', close: '18:00' });
        expect(room(plan, 'r-pre').hours).toEqual({ open: '07:00', close: '16:00' });
        // Toddlers needs 2 from 6:30; its teachers start at 7:00, so it is short until then.
        expect(room(plan, 'r-tod').under[0]).toEqual({ short: 2, start: '06:30', end: '07:00' });
        expect(room(plan, 'r-pre').required.find((s) => s.start === '16:00')).toEqual({ need: 0, start: '16:00', end: '24:00' });
        expect(room(plan, 'r-pre').under).toEqual([]);
    });

    test('R24 blank hours are the center\'s; one blank time takes the center\'s for that end', () => {
        const plan = planDay(withRoom('r-tod', { openTime: null, closeTime: '' }), MONDAY);
        expect(room(plan, 'r-tod').hours).toEqual({ open: '07:00', close: '18:00' });
        expect(kinds(plan)).toEqual([]);
    });

    test('R24 hours that can\'t be used are shown, and the center\'s hours are used', () => {
        for (const [changes, kind] of [[{ openTime: '06:32' }, 'notOnFiveMinutes'], [{ closeTime: '06:00' }, 'endNotAfterStart'], [{ openTime: '6:30' }, 'notATime']]) {
            const plan = planDay(withRoom('r-tod', changes), MONDAY);
            expect(plan.problems).toContainEqual({ rule: 'R24', kind, recordKind: 'room', recordId: 'r-tod' });
            expect(room(plan, 'r-tod').hours).toEqual({ open: '07:00', close: '18:00' });
        }
        // An inactive room isn't planned, so its hours aren't judged.
        expect(kinds(planDay(withRoom('r-tod', { openTime: '06:32', active: false }), MONDAY))).not.toContain('notOnFiveMinutes');
    });

    test('R24 special days still narrow a room\'s own hours', () => {
        const data = (days) => withRoom('r-tod', { openTime: '06:30', closeTime: '18:30' }, {
            center: { openTime: '07:00', closeTime: '18:00', openWeekdays: [1, 2, 3, 4, 5], specialDays: days }
        });
        expect(room(planDay(data([{ id: 's1', date: MONDAY, label: 'Late start', openTime: '09:00' }]), MONDAY), 'r-tod').hours).toEqual({ open: '09:00', close: '18:30' });
        expect(room(planDay(data([{ id: 's1', date: MONDAY, label: 'Early close', closeTime: '15:30' }]), MONDAY), 'r-tod').hours).toEqual({ open: '06:30', close: '15:30' });
        expect(room(planDay(data([{ id: 's1', date: MONDAY, label: 'Room trip', closeTime: '12:00', roomIds: ['r-tod'] }]), MONDAY), 'r-tod').hours).toEqual({ open: '06:30', close: '12:00' });
        // A whole-center early close later than the room's own closing changes nothing for it.
        const short = withRoom('r-pre', { closeTime: '13:00' }, { center: { openTime: '07:00', closeTime: '18:00', specialDays: [{ id: 's1', date: MONDAY, closeTime: '15:30' }] } });
        expect(room(planDay(short, MONDAY), 'r-pre').hours).toEqual({ open: '07:00', close: '13:00' });
        expect(planDay(data([{ id: 's1', date: MONDAY, closed: true }]), MONDAY).closed).toBe(true);
    });

    test('R24 a special day that empties a room\'s own hours closes it and is named once', () => {
        const data = withRoom('r-tod', { openTime: '06:00', closeTime: '09:00' }, {
            center: { openTime: '07:00', closeTime: '18:00', specialDays: [{ id: 's1', date: MONDAY, openTime: '10:00' }] }
        });
        const plan = planDay(data, MONDAY);
        expect(room(plan, 'r-tod').hours).toBeNull();
        expect(plan.problems).toContainEqual({ rule: 'R11', kind: 'endNotAfterStart', recordKind: 'specialDay', recordId: 's1', roomId: 'r-tod' });
        // Two whole-center days that empty the center's own hours are said once, not again for each room.
        const both = center({ center: { openTime: '07:00', closeTime: '18:00', specialDays: [{ id: 's1', date: MONDAY, openTime: '12:00' }, { id: 's2', date: MONDAY, closeTime: '11:00' }] } });
        const emptied = planDay(both, MONDAY).problems.filter((p) => p.kind === 'endNotAfterStart');
        expect(emptied).toEqual([{ rule: 'R11', kind: 'endNotAfterStart', recordKind: 'specialDay', recordId: 's2' }]);
    });

    test('R24 a usual schedule shrinks to the room\'s own hours only when a special day narrows them', () => {
        const blocks = [{ id: 'b1', teacherId: 't-ana', kind: 'room', roomId: 'r-tod', weekday: 1, start: '06:30', end: '18:00' }];
        const ordinary = withRoom('r-tod', { openTime: '06:30' }, { usualBlocks: blocks });
        const seg = (plan) => plan.teachers.find((t) => t.teacherId === 't-ana').segments;
        expect(seg(planDay(ordinary, MONDAY))).toEqual([{ place: 'room', roomId: 'r-tod', start: '06:30', end: '18:00' }]);
        const late = { ...ordinary, center: { ...ordinary.center, specialDays: [{ id: 's1', date: MONDAY, openTime: '08:00' }] } };
        expect(seg(planDay(late, MONDAY))).toEqual([{ place: 'room', roomId: 'r-tod', start: '08:00', end: '18:00' }]);
        expect(usualRoomBlocks(ordinary, MONDAY)).toEqual([{ teacherId: 't-ana', roomId: 'r-tod', start: '06:30', end: '18:00' }]);
    });

    test('R24 a cover in a room\'s own early hours is needed while it keeps the room from going under', () => {
        const data = withRoom('r-tod', { openTime: '06:30' }, { covers: [{ id: 'c1', teacherId: 't-cara', roomId: 'r-tod', date: MONDAY, start: '06:30', end: '07:30' }] });
        const plan = planDay(data, MONDAY);
        expect(plan.problems).toContainEqual({ rule: 'R13', kind: 'coverNotNeeded', coverId: 'c1', start: '07:00', end: '07:30' });
        expect(kinds(plan)).not.toContain('outsideOpeningHours');
        expect(room(plan, 'r-tod').under[0]).toEqual({ short: 1, start: '06:30', end: '07:00' });
        const options = coverOptions(data, MONDAY, 'r-tod', '06:30', '07:00');
        expect(options.map((o) => o.name)).toEqual(['Ana Example', 'Ben Sample', 'Cara Float', 'Dov Test']);
    });

    test('R24 the split-shift center\'s early and late rooms are open at their own hours, with nothing outside them', () => {
        const data = exampleCenter('split');
        const early = data.rooms.find((r) => r.name === 'Early Room');
        const late = data.rooms.find((r) => r.name === 'Late Room');
        const plan = planDay(data, TUESDAY);
        expect(room(plan, early.id).hours).toEqual({ open: '06:30', close: '18:00' });
        expect(room(plan, late.id).hours).toEqual({ open: '07:00', close: '18:30' });
        expect(plan.hours).toEqual({ open: '06:30', close: '18:30' });
        expect(kinds(plan)).toEqual([]);
        // Judged in their own early and late times: each needs one teacher then, and has one.
        expect(room(plan, early.id).staffing[0]).toEqual({ need: 1, have: 1, start: '06:30', end: '10:00' });
        expect(room(plan, late.id).staffing.at(-1)).toEqual({ need: 1, have: 1, start: '14:30', end: '18:30' });
    });
});

describe('R25 opening hours follow the rooms', () => {
    test('R25 a room block is judged against its room\'s own hours, and other blocks against the day\'s widest hours', () => {
        const blocks = [
            { id: 'b1', teacherId: 't-ana', kind: 'room', roomId: 'r-tod', weekday: 1, start: '06:30', end: '15:00' },
            { id: 'b2', teacherId: 't-ben', kind: 'room', roomId: 'r-pre', weekday: 1, start: '06:30', end: '15:00' },
            { id: 'b3', teacherId: 't-cara', kind: 'onShift', weekday: 1, start: '06:30', end: '12:00' },
            { id: 'b4', teacherId: 't-dov', kind: 'onShift', weekday: 1, start: '06:00', end: '12:00' }
        ];
        const plan = planDay(withRoom('r-tod', { openTime: '06:30' }, { usualBlocks: blocks }), MONDAY);
        const outside = plan.problems.filter((p) => p.kind === 'outsideOpeningHours').map((p) => p.recordId);
        expect(outside).toEqual(['b2', 'b4']);
    });

    test('ROOMS-42 R25 the day\'s hours widen to every open room, so the grid draws a room open early', () => {
        const data = withRoom('r-tod', { openTime: '06:30', closeTime: '18:30' });
        const plan = planDay(data, MONDAY);
        expect(plan.hours).toEqual({ open: '06:30', close: '18:30' });
        expect(timeRange({ ...plan, teachers: [] })).toEqual({ start: 6 * 60, end: 19 * 60 });
        // A room closed for the day doesn't widen them.
        const shut = { ...data, center: { ...data.center, specialDays: [{ id: 's1', date: MONDAY, closed: true, roomIds: ['r-tod'] }] } };
        expect(planDay(shut, MONDAY).hours).toEqual({ open: '07:00', close: '18:00' });
    });

    test('R25 a special day is judged against the hours of what it applies to', () => {
        const data = (day) => withRoom('r-tod', { openTime: '06:30', closeTime: '18:30' }, { center: { openTime: '07:00', closeTime: '18:00', specialDays: [{ id: 's1', date: MONDAY, label: 'x', ...day }] } });
        // Closing the late room at 6:15 narrows it: not a widening, though the center closes at 6:00.
        expect(kinds(planDay(data({ closeTime: '18:15', roomIds: ['r-tod'] }), MONDAY))).toEqual([]);
        expect(room(planDay(data({ closeTime: '18:15', roomIds: ['r-tod'] }), MONDAY), 'r-tod').hours).toEqual({ open: '06:30', close: '18:15' });
        // For a room on the center's hours, it would widen them.
        expect(kinds(planDay(data({ closeTime: '18:15', roomIds: ['r-pre'] }), MONDAY))).toEqual(['widensHours']);
        // For the whole center, the widest hours of any room count.
        expect(kinds(planDay(data({ openTime: '06:45' }), MONDAY))).toEqual([]);
        expect(kinds(planDay(data({ openTime: '06:00' }), MONDAY))).toEqual(['widensHours']);
        expect(kinds(planDay(data({ openTime: '18:30' }), MONDAY))).toEqual(['endNotAfterStart']);
    });

    test('ROOMS-42 R24 R25 Coverage\'s grey closed time follows each room\'s own hours', () => {
        const data = withRoom('r-tod', { openTime: '06:30' }, {
            rooms: [...center().rooms.map((r) => (r.id === 'r-tod' ? { ...r, openTime: '06:30' } : r.id === 'r-pre' ? { ...r, closeTime: '16:00' } : r))]
        });
        const plan = planDay(data, MONDAY);
        const range = timeRange(plan);
        const closed = (id) => coverageColumn({ planned: room(plan, id), roomName: id, range, room: data.rooms.find((r) => r.id === id) })
            .segments.filter((s) => s.closed).map((s) => `${s.start}-${s.end}`);
        expect(closed('r-tod')).toEqual(['06:00-06:30']);
        expect(closed('r-pre')).toEqual(['06:00-07:00', '16:00-18:00']);
    });
});

describe('R23 special days repeat weekly', () => {
    const repeat = { id: 's1', date: FRIDAY, label: 'Friday early close', closeTime: '15:30', repeatUntil: '2027-01-08' };

    test('R23 a repeat applies on its weekday from its date to its last date, both included', () => {
        expect(specialDayOccurs(repeat, FRIDAY)).toBe(true);
        expect(specialDayOccurs(repeat, '2026-12-18')).toBe(true);
        expect(specialDayOccurs(repeat, '2027-01-08')).toBe(true);
        expect(specialDayOccurs(repeat, '2027-01-15')).toBe(false);
        expect(specialDayOccurs(repeat, '2026-12-04')).toBe(false);
        expect(specialDayOccurs(repeat, '2026-12-17')).toBe(false);
        expect(specialDayOccurs(repeat, 'not a date')).toBe(false);
        expect(specialDayDates(repeat, '2026-12-01', '2026-12-31')).toEqual(['2026-12-11', '2026-12-18', '2026-12-25']);
        expect(specialDayDates({ ...repeat, repeatUntil: null }, '2026-12-01', '2026-12-31')).toEqual([FRIDAY]);
        expect(specialDayDates({ ...repeat, date: 'x' }, '2026-12-01', '2026-12-31')).toEqual([]);
        expect(specialDaysOn([repeat, { id: 's2', date: '2026-12-18', closed: true }], '2026-12-18').map((d) => d.id)).toEqual(['s1', 's2']);
        expect(specialDaysOn(undefined, FRIDAY)).toEqual([]);
    });

    test('R23 each repeat is that day\'s special day for the rules', () => {
        const data = center({ center: { openTime: '07:00', closeTime: '18:00', openWeekdays: [1, 2, 3, 4, 5], specialDays: [{ ...repeat, date: MONDAY, repeatUntil: '2026-12-21' }] } });
        expect(planDay(data, MONDAY).hours).toEqual({ open: '07:00', close: '15:30' });
        expect(planDay(data, NEXT_MONDAY).hours).toEqual({ open: '07:00', close: '15:30' });
        expect(planDay(data, '2026-12-28').hours).toEqual({ open: '07:00', close: '18:00' });
        expect(planDay(data, TUESDAY).hours).toEqual({ open: '07:00', close: '18:00' });
    });

    test('R23 a day taken off a repeat is skipped; the rest of the repeat stays', () => {
        const d = { ...repeat, skippedDates: ['2026-12-18'] };
        expect(specialDayOccurs(d, '2026-12-18')).toBe(false);
        expect(specialDayOccurs(d, '2026-12-25')).toBe(true);
        expect(specialDayOccurs({ ...repeat, skippedDates: [FRIDAY] }, FRIDAY)).toBe(false);
        expect(specialDayDates(d, '2026-12-01', '2026-12-31')).toEqual(['2026-12-11', '2026-12-25']);
    });

    test('R23 a repeat-until that can\'t be used repeats nothing and is shown on the first date', () => {
        const data = (repeatUntil) => center({ center: { openTime: '07:00', closeTime: '18:00', specialDays: [{ ...repeat, date: MONDAY, repeatUntil }] } });
        expect(planDay(data('soon'), MONDAY).problems).toContainEqual({ rule: 'R23', kind: 'notADate', recordKind: 'specialDay', recordId: 's1' });
        expect(planDay(data('2026-12-01'), MONDAY).problems).toContainEqual({ rule: 'R23', kind: 'untilBeforeFrom', recordKind: 'specialDay', recordId: 's1' });
        expect(planDay(data('soon'), NEXT_MONDAY).hours.close).toBe('18:00');
        expect(planDay(data('2026-12-01'), NEXT_MONDAY).problems).toEqual([]);
        // Still a special day on its own date.
        expect(planDay(data('soon'), MONDAY).hours.close).toBe('15:30');
    });

    test('R23 the large example center\'s Fridays and Wednesdays are two repeats', () => {
        const data = exampleCenter('large');
        expect(data.center.specialDays).toHaveLength(2);
        expect(data.center.specialDays.every((d) => d.repeatUntil > d.date)).toBe(true);
    });
});
