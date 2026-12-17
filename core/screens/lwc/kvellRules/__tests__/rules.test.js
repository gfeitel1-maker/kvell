import {
    planDay,
    activeOn,
    teachersAsOf,
    coverOptions,
    coverFor,
    requiredTeachers,
    checkTimes,
    toMinutes,
    toTime,
    weekdayOf,
    addDays,
    todayIn,
    usualRoomBlocks
} from 'kvell-test/testRules';

import { smallCenter as center, leadCenter, MONDAY, TUESDAY } from 'kvell-test/testCenters';

const room = (plan, id) => plan.rooms.find((r) => r.roomId === id);
const kinds = (plan) => plan.problems.map((p) => p.kind);
const segments = (plan, id) => plan.teachers.find((t) => t.teacherId === id).segments;

describe('helpers', () => {
    test('times and dates convert without any time zone', () => {
        expect(toMinutes('07:30')).toBe(450);
        expect(toTime(450)).toBe('07:30');
        expect(toMinutes('24:00')).toBe(1440);
        expect(weekdayOf(MONDAY)).toBe(1);
        expect(weekdayOf('2026-12-13')).toBe(7);
        expect(() => toMinutes('7:30')).toThrow();
        expect(() => toMinutes('10:75')).toThrow();
        expect(() => toMinutes('24:05')).toThrow();
        expect(() => weekdayOf('12/07/2026')).toThrow();
    });
});

describe('who is where', () => {
    test('R1 a usual block applies only on its weekday', () => {
        const plan = planDay(center(), TUESDAY);
        expect(segments(plan, 't-ana')).toEqual([]);
        expect(segments(planDay(center(), MONDAY), 't-ana')).toEqual([
            { place: 'room', roomId: 'r-tod', start: '07:00', end: '18:00' }
        ]);
    });

    test('R1 effective dates include both ends', () => {
        // A changed record makes a new data set, as every change does in Kvell (planDay keeps plans per data set).
        const from = (effectiveFrom, effectiveUntil) => {
            const data = center();
            return { ...data, usualBlocks: [{ ...data.usualBlocks[0], effectiveFrom, effectiveUntil }, ...data.usualBlocks.slice(1)] };
        };
        const data = from(MONDAY, MONDAY);
        expect(segments(planDay(data, MONDAY), 't-ana')).toHaveLength(1);
        expect(segments(planDay(data, '2026-12-14'), 't-ana')).toEqual([]);
        expect(segments(planDay(from('2026-12-14', null), MONDAY), 't-ana')).toEqual([]);
    });

    test('R2 a closed day plans nobody, has no rooms under, and flags covers but not usual schedules (D50)', () => {
        const data = center({
            center: { openTime: '07:00', closeTime: '18:00', openWeekdays: [1, 2, 3, 4, 5], specialDays: [{ id: 's1', date: MONDAY, label: 'Holiday', closed: true }] },
            covers: [{ id: 'c1', teacherId: 't-cara', roomId: 'r-tod', date: MONDAY, start: '09:00', end: '10:00' }]
        });
        const plan = planDay(data, MONDAY);
        expect(plan.closed).toBe(true);
        expect(plan.rooms.every((r) => r.under.length === 0 && r.noLead.length === 0)).toBe(true);
        expect(plan.teachers.every((t) => t.segments.length === 0)).toBe(true);
        expect(plan.problems).toEqual([{ rule: 'R12', kind: 'coverOnClosedDay', coverId: 'c1' }]);
    });

    test('R2 a weekday the center is not open counts as closed', () => {
        expect(planDay(center(), '2026-12-12').closed).toBe(true);
    });

    const special = (...days) => ({ openTime: '07:00', closeTime: '18:00', openWeekdays: [1, 2, 3, 4, 5], specialDays: days });

    test('R2a the center can close early: rooms need nobody after, schedules shrink, no false flags (D51)', () => {
        const data = center({
            center: special({ id: 's1', date: MONDAY, label: 'Half day', closeTime: '12:00' }),
            covers: [{ id: 'c1', teacherId: 't-cara', roomId: 'r-tod', date: MONDAY, start: '11:00', end: '13:00' }]
        });
        const plan = planDay(data, MONDAY);
        expect(plan.hours).toEqual({ open: '07:00', close: '12:00' });
        expect(room(plan, 'r-tod').required[room(plan, 'r-tod').required.length - 1]).toEqual({ need: 0, start: '12:00', end: '24:00' });
        expect(segments(plan, 't-ana')).toEqual([{ place: 'room', roomId: 'r-tod', start: '07:00', end: '12:00' }]);
        expect(plan.problems.filter((p) => p.recordKind === 'usualBlock')).toEqual([]);
        expect(plan.problems).toContainEqual({ rule: 'R11', kind: 'outsideOpeningHours', recordKind: 'cover', recordId: 'c1' });
        expect(planDay(data, '2026-12-14').hours).toEqual({ open: '07:00', close: '18:00' });
    });

    test('R2a the center can open late', () => {
        const plan = planDay(center({ center: special({ id: 's1', date: MONDAY, label: 'Late start', openTime: '09:00' }) }), MONDAY);
        expect(segments(plan, 't-ana')).toEqual([{ place: 'room', roomId: 'r-tod', start: '09:00', end: '18:00' }]);
        expect(room(plan, 'r-tod').required[0]).toEqual({ need: 0, start: '00:00', end: '09:00' });
    });

    test('R2a one room can end early or close for the day, like a half-day group', () => {
        const early = planDay(center({ center: special({ id: 's1', date: MONDAY, label: 'Pre-K half day', closeTime: '12:00', roomIds: ['r-pre'] }) }), MONDAY);
        expect(room(early, 'r-pre').hours).toEqual({ open: '07:00', close: '12:00' });
        expect(room(early, 'r-tod').hours).toEqual({ open: '07:00', close: '18:00' });
        expect(segments(early, 't-dov')).toEqual([{ place: 'room', roomId: 'r-pre', start: '07:00', end: '12:00' }]);
        expect(early.hours).toEqual({ open: '07:00', close: '18:00' });

        const shut = planDay(center({ center: special({ id: 's1', date: MONDAY, label: 'Pre-K trip', closed: true, roomIds: ['r-pre'] }) }), MONDAY);
        expect(room(shut, 'r-pre').hours).toBeNull();
        expect(room(shut, 'r-pre').children).toBe(0);
        expect(segments(shut, 't-dov')).toEqual([]);
        expect(shut.closed).toBe(false);
    });

    test('R2a a teacher whose room closes has no break or planning after it', () => {
        const blocks = [...center().usualBlocks, { id: 'b5', teacherId: 't-dov', kind: 'break', weekday: 1, start: '13:00', end: '13:30' }];
        const shut = planDay(center({ usualBlocks: blocks, center: special({ id: 's1', date: MONDAY, label: 'Trip', closed: true, roomIds: ['r-pre'] }) }), MONDAY);
        expect(segments(shut, 't-dov')).toEqual([]);
        const early = planDay(center({ usualBlocks: blocks, center: special({ id: 's1', date: MONDAY, label: 'Half', closeTime: '12:00', roomIds: ['r-pre'] }) }), MONDAY);
        expect(segments(early, 't-dov')).toEqual([{ place: 'room', roomId: 'r-pre', start: '07:00', end: '12:00' }]);
        // A float keeps the center's hours.
        expect(segments(early, 't-cara')).toEqual([{ place: 'onShift', start: '07:00', end: '18:00' }]);
    });

    test('R2a center and room special days combine', () => {
        const plan = planDay(center({ center: special(
            { id: 's1', date: MONDAY, label: 'Center', closeTime: '14:00' },
            { id: 's2', date: MONDAY, label: 'Pre-K', closeTime: '12:00', roomIds: ['r-pre'] }
        ) }), MONDAY);
        expect(room(plan, 'r-pre').hours).toEqual({ open: '07:00', close: '12:00' });
        expect(room(plan, 'r-tod').hours).toEqual({ open: '07:00', close: '14:00' });
    });

    test('R2a a special day that names a missing room, or widens the hours, is flagged', () => {
        const plan = planDay(center({ center: special(
            { id: 's1', date: MONDAY, label: 'Typo', closed: true, roomIds: ['r-nope'] },
            { id: 's2', date: MONDAY, label: 'Long day', openTime: '06:00', closeTime: '20:00' }
        ) }), MONDAY);
        expect(plan.problems).toContainEqual({ rule: 'R12', kind: 'inactiveRoom', recordKind: 'specialDay', recordId: 's1', roomId: 'r-nope' });
        expect(plan.problems).toContainEqual({ rule: 'R11', kind: 'widensHours', recordKind: 'specialDay', recordId: 's2' });
        expect(plan.hours).toEqual({ open: '07:00', close: '18:00' });
    });

    test('R2a a cover in a room closed by its times is flagged once', () => {
        const plan = planDay(center({
            center: special({ id: 's1', date: MONDAY, label: 'x', openTime: '12:00', roomIds: ['r-pre'] }, { id: 's2', date: MONDAY, label: 'y', closeTime: '11:00', roomIds: ['r-pre'] }),
            covers: [{ id: 'c1', teacherId: 't-cara', roomId: 'r-pre', date: MONDAY, start: '09:00', end: '10:00' }]
        }), MONDAY);
        expect(plan.problems.filter((p) => p.recordId === 'c1' || p.coverId === 'c1')).toEqual([{ rule: 'R12', kind: 'coverInClosedRoom', coverId: 'c1' }]);
    });

    test('R11 the center\'s own hours must be on 5-minute marks', () => {
        const plan = planDay(center({ center: { openTime: '07:03', closeTime: '18:00', openWeekdays: [1, 2, 3, 4, 5] } }), MONDAY);
        expect(plan.problems).toContainEqual({ rule: 'R11', kind: 'notOnFiveMinutes', recordKind: 'center' });
    });

    test('R2a a cover in a room closed for the day is flagged and ignored', () => {
        const data = center({
            center: special({ id: 's1', date: MONDAY, label: 'Pre-K trip', closed: true, roomIds: ['r-pre'] }),
            covers: [{ id: 'c1', teacherId: 't-cara', roomId: 'r-pre', date: MONDAY, start: '09:00', end: '10:00' }]
        });
        const plan = planDay(data, MONDAY);
        expect(plan.problems).toContainEqual({ rule: 'R12', kind: 'coverInClosedRoom', coverId: 'c1' });
        expect(segments(plan, 't-cara')).toEqual([{ place: 'onShift', start: '07:00', end: '18:00' }]);
    });

    test('R2a special hours that leave no time close the day; unusable ones are flagged and ignored', () => {
        expect(planDay(center({ center: special({ id: 's1', date: MONDAY, label: 'x', openTime: '12:00', closeTime: '12:00' }) }), MONDAY).problems)
            .toContainEqual({ rule: 'R11', kind: 'endNotAfterStart', recordKind: 'specialDay', recordId: 's1' });
        const both = center({ center: special({ id: 's1', date: MONDAY, label: 'a', openTime: '12:00' }, { id: 's2', date: MONDAY, label: 'b', closeTime: '11:00' }) });
        expect(planDay(both, MONDAY).closed).toBe(true);
        const odd = planDay(center({ center: special({ id: 's1', date: MONDAY, label: 'x', closeTime: '12:03' }, { id: 's2', date: MONDAY, label: 'y' }) }), MONDAY);
        expect(odd.problems).toContainEqual({ rule: 'R11', kind: 'notOnFiveMinutes', recordKind: 'specialDay', recordId: 's1' });
        expect(odd.problems).toContainEqual({ rule: 'R11', kind: 'nothingToChange', recordKind: 'specialDay', recordId: 's2' });
        expect(odd.hours).toEqual({ open: '07:00', close: '18:00' });
        expect(planDay(center({ center: special({ id: 's1', date: MONDAY, label: 'x', openTime: '12:00', closeTime: '12:00' }) }), MONDAY).closed).toBe(false);
    });

    // Break round 2026-12-06 (B1): on-shift time isn't room time, so it keeps the center's hours.
    test('R2a a room closing early keeps its teacher\'s on-shift time, and breaks in it, elsewhere in the center', () => {
        const blocks = [
            { id: 'x1', teacherId: 't-cara', kind: 'room', roomId: 'r-pre', weekday: 1, start: '07:00', end: '11:00' },
            { id: 'x2', teacherId: 't-cara', kind: 'onShift', weekday: 1, start: '12:00', end: '18:00' },
            { id: 'x3', teacherId: 't-cara', kind: 'break', weekday: 1, start: '14:00', end: '14:30' }
        ];
        const data = center({ usualBlocks: blocks, center: special({ id: 's1', date: MONDAY, label: 'Pre-K half day', closeTime: '11:00', roomIds: ['r-pre'] }) });
        const plan = planDay(data, MONDAY);
        expect(segments(plan, 't-cara')).toEqual([
            { place: 'room', roomId: 'r-pre', start: '07:00', end: '11:00' },
            { place: 'onShift', start: '12:00', end: '14:00' },
            { place: 'break', start: '14:00', end: '14:30' },
            { place: 'onShift', start: '14:30', end: '18:00' }
        ]);
        expect(coverOptions(data, MONDAY, 'r-tod', '12:00', '13:00').find((o) => o.teacherId === 't-cara').facts)
            .toEqual([{ status: 'onShift', start: '12:00', end: '13:00' }]);
    });

    // Fix round 2026-12-06: on-shift time keeps the center's hours, but doesn't widen the teacher's own.
    test('R2a an early on-shift stretch doesn\'t keep a break that falls after the teacher\'s room closed', () => {
        const blocks = [
            { id: 'x1', teacherId: 't-cara', kind: 'onShift', weekday: 1, start: '06:00', end: '07:00' },
            { id: 'x2', teacherId: 't-cara', kind: 'room', roomId: 'r-pre', weekday: 1, start: '07:00', end: '18:00' },
            { id: 'x3', teacherId: 't-cara', kind: 'break', weekday: 1, start: '15:00', end: '15:30' }
        ];
        const data = center({ usualBlocks: blocks, center: special({ id: 's1', date: MONDAY, label: 'Pre-K half day', closeTime: '12:00', roomIds: ['r-pre'] }) });
        expect(segments(planDay(data, MONDAY), 't-cara')).toEqual([
            { place: 'onShift', start: '06:00', end: '07:00' },
            { place: 'room', roomId: 'r-pre', start: '07:00', end: '12:00' }
        ]);
    });

    // Break round 2026-12-06 (B2): a teacher whose only room is closed for the day isn't scheduled.
    test('R2a a teacher whose rooms are all closed for the day is not scheduled, so an absence is not counted', () => {
        const data = center({
            center: special({ id: 's1', date: MONDAY, label: 'Pre-K trip', closed: true, roomIds: ['r-pre'] }),
            absences: [{ id: 'a1', teacherId: 't-dov', date: MONDAY }]
        });
        const plan = planDay(data, MONDAY);
        expect(plan.teachers.find((t) => t.teacherId === 't-dov').scheduled).toBe(false);
        expect(plan.teachers.find((t) => t.teacherId === 't-ana').scheduled).toBe(true);
        expect(plan.teachers.find((t) => t.teacherId === 't-cara').scheduled).toBe(true);
        const early = planDay(center({ center: special({ id: 's1', date: MONDAY, label: 'Half', closeTime: '12:00', roomIds: ['r-pre'] }) }), MONDAY);
        expect(early.teachers.find((t) => t.teacherId === 't-dov').scheduled).toBe(true);
    });

    // Break round 2026-12-06 (B3): two special days that together leave no hours are shown, not silent.
    test('R2a special days that together leave no hours close the day or room and name the one that emptied it', () => {
        const day = planDay(center({ center: special({ id: 's1', date: MONDAY, label: 'a', openTime: '12:00' }, { id: 's2', date: MONDAY, label: 'b', closeTime: '11:00' }) }), MONDAY);
        expect(day.closed).toBe(true);
        expect(day.problems).toContainEqual({ rule: 'R11', kind: 'endNotAfterStart', recordKind: 'specialDay', recordId: 's2' });
        const one = planDay(center({ center: special({ id: 's1', date: MONDAY, label: 'a', openTime: '10:00' }, { id: 's2', date: MONDAY, label: 'b', closeTime: '09:00', roomIds: ['r-pre'] }) }), MONDAY);
        expect(one.closed).toBe(false);
        expect(room(one, 'r-pre').hours).toBeNull();
        expect(one.problems).toContainEqual({ rule: 'R11', kind: 'endNotAfterStart', recordKind: 'specialDay', recordId: 's2', roomId: 'r-pre' });
        // A day already closed is not flagged again by later special days.
        const shut = planDay(center({ center: special({ id: 's1', date: MONDAY, label: 'a', closed: true }, { id: 's2', date: MONDAY, label: 'b', closeTime: '11:00' }) }), MONDAY);
        expect(shut.problems.filter((p) => p.kind === 'endNotAfterStart')).toEqual([]);
    });

    // Break round 2026-12-06 (B4): the home room counts only the hours left after a special day.
    test('R2a the home room counts each room\'s hours left after special days', () => {
        const blocks = [
            { id: 'x1', teacherId: 't-cara', kind: 'room', roomId: 'r-tod', weekday: 1, start: '07:00', end: '12:00' },
            { id: 'x2', teacherId: 't-cara', kind: 'room', roomId: 'r-pre', weekday: 1, start: '12:00', end: '18:00' }
        ];
        const usual = planDay(center({ usualBlocks: blocks }), MONDAY);
        expect(usual.teachers.find((t) => t.teacherId === 't-cara').homeRoomId).toBe('r-pre');
        const early = planDay(center({ usualBlocks: blocks, center: special({ id: 's1', date: MONDAY, label: 'Half', closeTime: '13:00', roomIds: ['r-pre'] }) }), MONDAY);
        expect(early.teachers.find((t) => t.teacherId === 't-cara').homeRoomId).toBe('r-tod');
    });

    test('R3 a part-day absence removes the teacher for those hours only', () => {
        const data = center({ absences: [{ id: 'a1', teacherId: 't-ben', date: MONDAY, start: '09:00', end: '11:00' }] });
        const plan = planDay(data, MONDAY);
        expect(segments(plan, 't-ben')).toEqual([
            { place: 'room', roomId: 'r-tod', start: '07:00', end: '09:00' },
            { place: 'absent', start: '09:00', end: '11:00' },
            { place: 'room', roomId: 'r-tod', start: '11:00', end: '18:00' }
        ]);
        expect(room(plan, 'r-tod').under).toEqual([{ short: 1, start: '09:00', end: '11:00' }]);
    });

    test('R3 a whole-day absence covers the whole day, overlapping absences merge', () => {
        const data = center({
            absences: [
                { id: 'a1', teacherId: 't-ben', date: MONDAY, start: null, end: null },
                { id: 'a2', teacherId: 't-ben', date: MONDAY, start: '09:00', end: '10:00' }
            ]
        });
        const plan = planDay(data, MONDAY);
        expect(segments(plan, 't-ben')).toEqual([{ place: 'absent', start: '00:00', end: '24:00' }]);
        expect(room(plan, 'r-tod').under).toEqual([
            { short: 1, start: '07:00', end: '12:30' },
            { short: 1, start: '14:30', end: '18:00' }
        ]);
    });

    test('R3 a cover during its teacher\'s absence fills nothing and is a problem', () => {
        const data = center({
            absences: [
                { id: 'a1', teacherId: 't-ben', date: MONDAY, start: null, end: null },
                { id: 'a2', teacherId: 't-cara', date: MONDAY, start: null, end: null }
            ],
            covers: [{ id: 'c1', teacherId: 't-cara', roomId: 'r-tod', date: MONDAY, start: '09:00', end: '10:00' }]
        });
        const plan = planDay(data, MONDAY);
        expect(plan.problems).toContainEqual({ rule: 'R3', kind: 'coverDuringAbsence', teacherId: 't-cara', coverId: 'c1' });
        expect(room(plan, 'r-tod').under[0]).toEqual({ short: 1, start: '07:00', end: '12:30' });
    });

    test('R3 an absence with impossible times is refused and ignored', () => {
        const data = center({ absences: [{ id: 'a1', teacherId: 't-ben', date: MONDAY, start: '11:00', end: '09:00' }] });
        const plan = planDay(data, MONDAY);
        expect(plan.problems).toContainEqual({ rule: 'R11', kind: 'endNotAfterStart', recordKind: 'absence', recordId: 'a1' });
        expect(room(plan, 'r-tod').under).toEqual([]);
    });

    test('R3 R39 an absence with only one of its times counts as the whole shift it falls in, and is said (D174)', () => {
        const data = center({ absences: [{ id: 'a1', teacherId: 't-ben', date: MONDAY, start: '09:00', end: null }] });
        const plan = planDay(data, MONDAY);
        expect(plan.problems).toContainEqual({ rule: 'R39', kind: 'oneTimeAbsence', teacherId: 't-ben', recordId: 'a1', given: 'start', shift: true, cover: false, start: '07:00', end: '18:00' });
        expect(plan.problems.filter((p) => p.recordId === 'a1' && p.rule === 'R11')).toEqual([]);
        expect(segments(plan, 't-ben')).toEqual([{ place: 'absent', start: '07:00', end: '18:00' }]);
    });

    test('R11 R39 an absence whose one time isn\'t a time is still refused and counts for nothing', () => {
        const data = center({ absences: [{ id: 'a1', teacherId: 't-ben', date: MONDAY, start: 'nine', end: null }, { id: 'a2', teacherId: 't-ana', date: MONDAY, start: null, end: '09:03' }] });
        const plan = planDay(data, MONDAY);
        expect(plan.problems).toContainEqual({ rule: 'R11', kind: 'notATime', recordKind: 'absence', recordId: 'a1' });
        expect(plan.problems).toContainEqual({ rule: 'R11', kind: 'notOnFiveMinutes', recordKind: 'absence', recordId: 'a2' });
        expect(kinds(plan)).not.toContain('oneTimeAbsence');
        expect(room(plan, 'r-tod').under).toEqual([]);
    });

    test('R3 a double-booked cover during an absence is still flagged', () => {
        const data = center({
            absences: [{ id: 'a1', teacherId: 't-cara', date: MONDAY, start: '09:00', end: '10:00' }],
            covers: [{ id: 'c1', teacherId: 't-cara', roomId: 'r-tod', date: MONDAY, start: '09:00', end: '10:00' },
                { id: 'c2', teacherId: 't-cara', roomId: 'r-pre', date: MONDAY, start: '09:00', end: '10:00' }]
        });
        const plan = planDay(data, MONDAY);
        expect(plan.problems).toContainEqual({ rule: 'R3', kind: 'coverDuringAbsence', teacherId: 't-cara', coverId: 'c1' });
        expect(plan.problems).toContainEqual({ rule: 'R3', kind: 'coverDuringAbsence', teacherId: 't-cara', coverId: 'c2' });
    });

    test('R3 absence reasons never appear in any result (D25)', () => {
        const data = center({
            absences: [{ id: 'a1', teacherId: 't-ben', date: MONDAY, start: null, end: null, reason: 'PRIVATE-REASON' }]
        });
        const out = JSON.stringify([planDay(data, MONDAY), coverOptions(data, MONDAY, 'r-tod', '09:00', '10:00')]);
        expect(out).not.toContain('PRIVATE-REASON');
    });

    test('R4 a cover moves its teacher, which can leave their own room under', () => {
        const data = center({
            covers: [{ id: 'c1', teacherId: 't-dov', roomId: 'r-tod', date: MONDAY, start: '09:00', end: '10:00' }]
        });
        const plan = planDay(data, MONDAY);
        expect(segments(plan, 't-dov')).toContainEqual({ place: 'room', roomId: 'r-tod', coverId: 'c1', start: '09:00', end: '10:00' });
        expect(room(plan, 'r-pre').under).toEqual([{ short: 1, start: '09:00', end: '10:00' }]);
    });

    test('R4 moving a teacher leaves their room fine when its ratio is still met', () => {
        const data = center({
            covers: [{ id: 'c1', teacherId: 't-ben', roomId: 'r-pre', date: MONDAY, start: '13:00', end: '14:00' }]
        });
        // Toddlers at nap: 8 children at 1 to 8 need one teacher, and Ana stays.
        expect(room(planDay(data, MONDAY), 'r-tod').under).toEqual([]);
    });

    test('R4 a cover over the teacher\'s own break counts and is flagged', () => {
        const data = center({
            usualBlocks: [
                ...center().usualBlocks,
                { id: 'b5', teacherId: 't-cara', kind: 'break', weekday: 1, start: '12:00', end: '12:30' }
            ],
            covers: [{ id: 'c1', teacherId: 't-cara', roomId: 'r-pre', date: MONDAY, start: '12:00', end: '13:00' }]
        });
        const plan = planDay(data, MONDAY);
        expect(plan.problems).toContainEqual({
            rule: 'R10', kind: 'coverOverBreak', teacherId: 't-cara', coverId: 'c1', start: '12:00', end: '12:30'
        });
        expect(segments(plan, 't-cara')).toContainEqual({ place: 'room', roomId: 'r-pre', coverId: 'c1', start: '12:00', end: '13:00' });
    });

    test('R5 an inactive teacher\'s blocks and covers count for nothing and are flagged', () => {
        const data = center({
            teachers: center().teachers.map((t) => (t.id === 't-ben' ? { ...t, active: false } : t)),
            covers: [{ id: 'c1', teacherId: 't-ben', roomId: 'r-pre', date: MONDAY, start: '09:00', end: '10:00' }]
        });
        const plan = planDay(data, MONDAY);
        expect(segments(plan, 't-ben')).toEqual([]);
        expect(plan.problems).toContainEqual({ rule: 'R12', kind: 'inactiveTeacher', teacherId: 't-ben' });
        expect(plan.problems).toContainEqual({ rule: 'R12', kind: 'inactiveTeacher', teacherId: 't-ben', coverId: 'c1' });
        expect(room(plan, 'r-tod').under[0]).toEqual({ short: 1, start: '07:00', end: '12:30' });
    });

    test('R5 one inactive from a day (D153) counts before it and is inactive on it and after', () => {
        const data = center({ teachers: center().teachers.map((t) => (t.id === 't-ben' ? { ...t, inactiveFrom: '2026-12-14' } : t)) });
        expect(segments(planDay(data, MONDAY), 't-ben')).not.toEqual([]);
        const later = planDay(data, '2026-12-14');
        expect(segments(later, 't-ben')).toEqual([]);
        expect(later.problems).toContainEqual({ rule: 'R12', kind: 'inactiveTeacher', teacherId: 't-ben' });
        expect([activeOn(data.teachers[1], MONDAY), activeOn(data.teachers[1], '2026-12-14'), activeOn({ active: false }, MONDAY), activeOn({}, MONDAY), activeOn(null, MONDAY)]).toEqual([true, false, false, true, false]);
        // For the screens: as of a day, the same records when nobody's day has come, else one inactive.
        expect(teachersAsOf(data, MONDAY)).toBe(data);
        const asOf = teachersAsOf(data, '2026-12-15');
        expect(asOf.teachers.find((t) => t.id === 't-ben')).toMatchObject({ active: false, inactiveFrom: '2026-12-14' });
        expect(teachersAsOf(data, '2026-12-15')).toBe(asOf);
    });
});

describe('required teachers and under', () => {
    const groups = new Map(center().ageGroups.map((g) => [g.id, g]));
    const tod = center().rooms[0];

    test('R6 rounds up (D32)', () => {
        expect(requiredTeachers(tod, groups, 5, toMinutes('09:00'))).toBe(2);
        expect(requiredTeachers(tod, groups, 4, toMinutes('09:00'))).toBe(1);
        expect(requiredTeachers(tod, groups, 9, toMinutes('09:00'))).toBe(3);
    });

    test('R6 uses the nap figure in the room\'s own nap window (D33)', () => {
        expect(requiredTeachers(tod, groups, 8, toMinutes('12:30'))).toBe(1);
        expect(requiredTeachers(tod, groups, 8, toMinutes('14:25'))).toBe(1);
        expect(requiredTeachers(tod, groups, 8, toMinutes('14:30'))).toBe(2);
    });

    test('R6 a blank nap figure means the normal one', () => {
        const pre = { ...center().rooms[1], napStart: '12:00', napEnd: '14:00' };
        expect(requiredTeachers(pre, groups, 11, toMinutes('13:00'))).toBe(2);
    });

    test('R6 no children need no teachers; no usable age group means no requirement', () => {
        expect(requiredTeachers(tod, groups, 0, 600)).toBe(0);
        expect(requiredTeachers({ ...tod, ageGroupIds: [] }, groups, 8, 600)).toBeNull();
        expect(requiredTeachers({ ...tod, ageGroupIds: ['missing'] }, groups, 8, 600)).toBeNull();
    });

    test('R26 a daily child count is never read: the room is judged by its set child count (D92)', () => {
        const plain = planDay(center(), MONDAY);
        for (const count of [12, 2, 'abc', -5, null]) {
            const data = center({ dailyCounts: [{ id: 'd1', roomId: 'r-tod', date: MONDAY, count }, { id: 'd2', roomId: 'r-tod', date: MONDAY, count: 4 }] });
            const plan = planDay(data, MONDAY);
            expect(room(plan, 'r-tod').children).toBe(8);
            // Nothing about the daily counts reaches the plan: no count over the limit (D34 is set aside), no duplicate, no bad count.
            expect(JSON.stringify(plan)).toBe(JSON.stringify(plain));
        }
    });

    test('R26 a day with fewer children is the admin\'s override, never a smaller count (R20)', () => {
        const data = center({ overrides: [{ id: 'o1', roomId: 'r-tod', date: MONDAY, start: '07:00', end: '18:00', by: 'Dana', note: '' }] });
        const r = room(planDay(data, MONDAY), 'r-tod');
        expect(r.children).toBe(8);
        expect(r.under).toEqual([]);
    });

    test('R6 rooms need nobody outside opening hours', () => {
        const required = room(planDay(center(), MONDAY), 'r-tod').required;
        expect(required[0]).toEqual({ need: 0, start: '00:00', end: '07:00' });
        expect(required).toContainEqual({ need: 1, start: '12:30', end: '14:30' });
        expect(required[required.length - 1]).toEqual({ need: 0, start: '18:00', end: '24:00' });
    });

    test('R6 a room with no age group shows "?" and is a problem', () => {
        const data = center({ rooms: [{ ...center().rooms[0], ageGroupIds: [] }, center().rooms[1]] });
        const plan = planDay(data, MONDAY);
        expect(room(plan, 'r-tod').required).toContainEqual({ need: null, start: '07:00', end: '18:00' });
        expect(room(plan, 'r-tod').under).toEqual([]);
        expect(plan.problems).toContainEqual({ rule: 'R12', kind: 'noAgeGroup', roomId: 'r-tod' });
    });

    test('R6 an age group that does not exist is flagged', () => {
        const data = center({ rooms: [{ ...center().rooms[0], ageGroupIds: ['tod', 'gone'] }, center().rooms[1]] });
        expect(planDay(data, MONDAY).problems).toContainEqual({ rule: 'R12', kind: 'missingAgeGroup', roomId: 'r-tod' });
    });

    test('R6 a ratio below one child per teacher is unusable and flagged', () => {
        const data = center({
            ageGroups: [...center().ageGroups, { id: 'bad', name: 'Bad', childrenPerTeacher: 0 }],
            rooms: [{ ...center().rooms[0], ageGroupIds: ['tod', 'bad'] }, center().rooms[1]]
        });
        const plan = planDay(data, MONDAY);
        expect(plan.problems).toContainEqual({ rule: 'R12', kind: 'invalidRatio', roomId: 'r-tod' });
        expect(room(plan, 'r-tod').under).toEqual([]);
    });

    test('R7 breaks are sliced out of room time; covers add a teacher', () => {
        const data = center({
            usualBlocks: [
                ...center().usualBlocks,
                { id: 'b5', teacherId: 't-ben', kind: 'break', weekday: 1, start: '10:00', end: '10:30' },
                { id: 'b6', teacherId: 't-ana', kind: 'planning', weekday: 1, start: '15:00', end: '15:30' }
            ],
            covers: [{ id: 'c1', teacherId: 't-cara', roomId: 'r-tod', date: MONDAY, start: '15:00', end: '15:30' }]
        });
        const plan = planDay(data, MONDAY);
        expect(room(plan, 'r-tod').under).toEqual([{ short: 1, start: '10:00', end: '10:30' }]);
        expect(segments(plan, 't-ben')).toContainEqual({ place: 'break', start: '10:00', end: '10:30' });
    });

    test('R8 each room reports teachers present against required through the day', () => {
        const data = center({ absences: [{ id: 'a1', teacherId: 't-ben', date: MONDAY, start: '09:00', end: '10:00' }] });
        expect(room(planDay(data, MONDAY), 'r-tod').staffing).toEqual([
            { need: 2, have: 2, start: '07:00', end: '09:00' },
            { need: 2, have: 1, start: '09:00', end: '10:00' },
            { need: 2, have: 2, start: '10:00', end: '12:30' },
            { need: 1, have: 2, start: '12:30', end: '14:30' },
            { need: 2, have: 2, start: '14:30', end: '18:00' }
        ]);
    });

    test('R8 consecutive minutes with the same shortfall are one stretch', () => {
        const data = center({
            absences: [
                { id: 'a1', teacherId: 't-ben', date: MONDAY, start: '08:00', end: '10:00' },
                { id: 'a2', teacherId: 't-ana', date: MONDAY, start: '09:00', end: '10:00' }
            ]
        });
        expect(room(planDay(data, MONDAY), 'r-tod').under).toEqual([
            { short: 1, start: '08:00', end: '09:00' },
            { short: 2, start: '09:00', end: '10:00' }
        ]);
    });

    test('R9 in a mixed-age room the strictest ratio wins, nap included (D40)', () => {
        const mixed = { ...tod, ageGroupIds: ['tod', 'inf'] };
        expect(requiredTeachers(mixed, groups, 9, toMinutes('09:00'))).toBe(3);
        // At nap toddlers need 2 for 9 children (1 to 8), infants still 3 (1 to 3).
        expect(requiredTeachers(mixed, groups, 9, toMinutes('13:00'))).toBe(3);
        const mixedPre = { ...tod, ageGroupIds: ['tod', 'pre'] };
        expect(requiredTeachers(mixedPre, groups, 9, toMinutes('13:00'))).toBe(2);
    });

    test('R9 the plan judges a mixed-age room by its strictest age group, nap window included', () => {
        const base = center();
        const rooms = base.rooms.map((r) => (r.id === 'r-tod' ? { ...r, childCount: 9, ageGroupIds: ['tod', 'pre'] } : r));
        // Toddlers need 3 for 9 children (1 to 4), 2 at nap (1 to 8); Pre-K only 1 (1 to 10).
        expect(room(planDay({ ...base, rooms }, MONDAY), 'r-tod').required).toEqual([
            { need: 0, start: '00:00', end: '07:00' },
            { need: 3, start: '07:00', end: '12:30' },
            { need: 2, start: '12:30', end: '14:30' },
            { need: 3, start: '14:30', end: '18:00' },
            { need: 0, start: '18:00', end: '24:00' }
        ]);
    });
});

describe('problems', () => {
    test('R10 in two rooms at once counts in neither and is flagged with its times', () => {
        const data = center({
            covers: [{ id: 'c1', teacherId: 't-cara', roomId: 'r-tod', date: MONDAY, start: '09:00', end: '10:00' },
                { id: 'c2', teacherId: 't-cara', roomId: 'r-pre', date: MONDAY, start: '09:30', end: '10:30' }]
        });
        const plan = planDay(data, MONDAY);
        expect(plan.problems).toContainEqual({
            rule: 'R10', kind: 'doubleBooked', teacherId: 't-cara', recordKind: 'cover', recordIds: ['c1', 'c2'], start: '09:30', end: '10:00'
        });
        expect(segments(plan, 't-cara')).toContainEqual({ place: 'conflict', roomIds: ['r-pre', 'r-tod'], start: '09:30', end: '10:00' });
    });

    test('R10 two room blocks in different rooms are double-booked', () => {
        const data = center({
            usualBlocks: [...center().usualBlocks, { id: 'b9', teacherId: 't-ana', kind: 'room', roomId: 'r-pre', weekday: 1, start: '09:00', end: '09:30' }]
        });
        const plan = planDay(data, MONDAY);
        expect(kinds(plan)).toContain('doubleBooked');
        expect(room(plan, 'r-tod').under).toEqual([{ short: 1, start: '09:00', end: '09:30' }]);
    });

    test('R10 the same room twice counts once and is flagged as a duplicate', () => {
        const data = center({
            usualBlocks: [...center().usualBlocks, { id: 'b0', teacherId: 't-ana', kind: 'room', roomId: 'r-tod', weekday: 1, start: '07:00', end: '18:00' }]
        });
        const plan = planDay(data, MONDAY);
        expect(plan.problems).toContainEqual({
            rule: 'R10', kind: 'duplicate', teacherId: 't-ana', recordKind: 'usualBlock', recordIds: ['b0', 'b1'], start: '07:00', end: '18:00'
        });
        expect(room(plan, 'r-tod').under).toEqual([]);
    });

    test('R11 an end not after its start is refused', () => {
        expect(checkTimes('09:00', '09:00')).toBe('endNotAfterStart');
        expect(checkTimes('10:00', '09:00')).toBe('endNotAfterStart');
        expect(checkTimes('9:00', '10:00')).toBe('notATime');
        expect(checkTimes('09:00', '10:00')).toBeNull();
        expect(() => coverOptions(center(), MONDAY, 'r-tod', '10:00', '09:00')).toThrow('endNotAfterStart');
    });

    test('R11 times off a 5-minute mark are refused', () => {
        expect(checkTimes('09:02', '10:00')).toBe('notOnFiveMinutes');
        expect(checkTimes('09:00', '09:57')).toBe('notOnFiveMinutes');
        const data = center({ covers: [{ id: 'c1', teacherId: 't-cara', roomId: 'r-tod', date: MONDAY, start: '09:02', end: '10:00' }] });
        const plan = planDay(data, MONDAY);
        expect(plan.problems).toContainEqual({ rule: 'R11', kind: 'notOnFiveMinutes', recordKind: 'cover', recordId: 'c1' });
        expect(segments(plan, 't-cara')).toEqual([{ place: 'onShift', start: '07:00', end: '18:00' }]);
    });

    test('R11 a nap window that cannot be used is ignored and flagged', () => {
        const data = center({ rooms: [{ ...center().rooms[0], napStart: '12:32', napEnd: '14:30' }, center().rooms[1]] });
        const plan = planDay(data, MONDAY);
        expect(plan.problems).toContainEqual({ rule: 'R11', kind: 'notOnFiveMinutes', recordKind: 'room', recordId: 'r-tod' });
        expect(room(plan, 'r-tod').required).toContainEqual({ need: 2, start: '07:00', end: '18:00' });
    });

    test('R11 an impossible block is flagged and ignored', () => {
        const data = center({ covers: [{ id: 'c1', teacherId: 't-cara', roomId: 'r-tod', date: MONDAY, start: '10:00', end: '09:00' }] });
        const plan = planDay(data, MONDAY);
        expect(plan.problems).toContainEqual({ rule: 'R11', kind: 'endNotAfterStart', recordKind: 'cover', recordId: 'c1' });
        expect(segments(plan, 't-cara')).toEqual([{ place: 'onShift', start: '07:00', end: '18:00' }]);
    });

    test('R11 outside opening hours is allowed and flagged (D39)', () => {
        const data = center({ covers: [{ id: 'c1', teacherId: 't-cara', roomId: 'r-tod', date: MONDAY, start: '06:30', end: '07:30' }] });
        const plan = planDay(data, MONDAY);
        expect(plan.problems).toContainEqual({ rule: 'R11', kind: 'outsideOpeningHours', recordKind: 'cover', recordId: 'c1' });
        expect(segments(plan, 't-cara')[0]).toEqual({ place: 'room', roomId: 'r-tod', coverId: 'c1', start: '06:30', end: '07:30' });
    });

    test('R12 a block or cover in an inactive room is flagged and ignored', () => {
        const data = center({
            rooms: [center().rooms[0], { ...center().rooms[1], active: false }],
            covers: [{ id: 'c1', teacherId: 't-cara', roomId: 'r-pre', date: MONDAY, start: '09:00', end: '10:00' }]
        });
        const plan = planDay(data, MONDAY);
        expect(plan.problems).toContainEqual({ rule: 'R12', kind: 'inactiveRoom', recordKind: 'usualBlock', recordId: 'b4' });
        expect(plan.problems).toContainEqual({ rule: 'R12', kind: 'inactiveRoom', recordKind: 'cover', recordId: 'c1' });
        expect(plan.rooms.map((r) => r.roomId)).toEqual(['r-tod']);
    });

    test('R13 the parts of a cover the room does not need are flagged (D38)', () => {
        const data = center({ covers: [{ id: 'c1', teacherId: 't-cara', roomId: 'r-tod', date: MONDAY, start: '12:00', end: '15:00' }] });
        const plan = planDay(data, MONDAY);
        // Two regular teachers already meet the toddler ratio all day; the cover adds a third.
        expect(plan.problems).toContainEqual({ rule: 'R13', kind: 'coverNotNeeded', coverId: 'c1', start: '12:00', end: '15:00' });
    });

    test('R13 a cover into the teacher\'s own usual room is never needed', () => {
        const data = center({ covers: [{ id: 'c1', teacherId: 't-ana', roomId: 'r-tod', date: MONDAY, start: '13:00', end: '14:00' }] });
        expect(planDay(data, MONDAY).problems).toContainEqual({ rule: 'R13', kind: 'coverNotNeeded', coverId: 'c1', start: '13:00', end: '14:00' });
    });

    test('R13 covers outside opening hours are never called not needed (D49)', () => {
        const data = center({ covers: [{ id: 'c1', teacherId: 't-cara', roomId: 'r-tod', date: MONDAY, start: '06:30', end: '07:00' }] });
        expect(kinds(planDay(data, MONDAY))).not.toContain('coverNotNeeded');
    });

    test('R13 a cover is needed while it keeps the room from going under', () => {
        const data = center({
            absences: [{ id: 'a1', teacherId: 't-ben', date: MONDAY, start: null, end: null }],
            covers: [{ id: 'c1', teacherId: 't-cara', roomId: 'r-tod', date: MONDAY, start: '12:00', end: '15:00' }]
        });
        const plan = planDay(data, MONDAY);
        expect(plan.problems.filter((p) => p.kind === 'coverNotNeeded')).toEqual([
            { rule: 'R13', kind: 'coverNotNeeded', coverId: 'c1', start: '12:30', end: '14:30' }
        ]);
    });

    test('R13 a cover that brings the room\'s only lead is still needed', () => {
        const data = leadCenter({
            absences: [{ id: 'a1', teacherId: 't-ana', date: MONDAY, start: null, end: null }],
            covers: [{ id: 'c1', teacherId: 't-dov', roomId: 'r-tod', date: MONDAY, start: '13:00', end: '14:00' }]
        });
        expect(kinds(planDay(data, MONDAY))).not.toContain('coverNotNeeded');
        // Without the lead check (the default, D74) the ratio alone decides: at nap Ben meets it.
        const off = center({ absences: data.absences, covers: data.covers });
        expect(planDay(off, MONDAY).problems.filter((p) => p.kind === 'coverNotNeeded')).toEqual([
            { rule: 'R13', kind: 'coverNotNeeded', coverId: 'c1', start: '13:00', end: '14:00' }
        ]);
    });

    test('R13a without the lead check (the default, D74) no lead is ever flagged, nor counted against a cover', () => {
        const data = center({ absences: [{ id: 'a1', teacherId: 't-ana', date: MONDAY, start: '13:00', end: '14:00' }] });
        expect(planDay(data, MONDAY).rooms.flatMap((r) => r.noLead)).toEqual([]);
        const effects = coverOptions(center(), MONDAY, 'r-tod', '09:00', '10:00').find((o) => o.teacherId === 't-dov').effects;
        expect(effects.map((e) => e.kind)).toEqual(['under']);
    });

    test('R13a with the lead check on, a room needing a teacher with no lead present is flagged, ratio met or not', () => {
        const data = leadCenter({ absences: [{ id: 'a1', teacherId: 't-ana', date: MONDAY, start: '13:00', end: '14:00' }] });
        const plan = planDay(data, MONDAY);
        // At nap Ben alone meets the ratio, but there is no lead.
        expect(room(plan, 'r-tod').under).toEqual([]);
        expect(room(plan, 'r-tod').noLead).toEqual([{ start: '13:00', end: '14:00' }]);
        expect(room(plan, 'r-pre').noLead).toEqual([]);
    });

    test('R13a only a role of exactly "lead" counts as a lead: "Lead" and " lead" do not', () => {
        const withRole = (role) => leadCenter({ teachers: center().teachers.map((t) => (t.id === 't-ana' ? { ...t, role } : t)) });
        for (const role of ['Lead', ' lead']) {
            expect(room(planDay(withRole(role), MONDAY), 'r-tod').noLead).toEqual([{ start: '07:00', end: '18:00' }]);
        }
    });
});

describe('finding cover', () => {
    test('R14 lists every active teacher alphabetically, never ranked (D23)', () => {
        const data = center({
            teachers: [...center().teachers, { id: 't-zed', name: 'aaron Lower', role: 'assistant', active: true },
                { id: 't-old', name: 'Abe Gone', role: 'lead', active: false }]
        });
        const names = coverOptions(data, MONDAY, 'r-pre', '09:00', '10:00').map((o) => o.name);
        expect(names).toEqual(['aaron Lower', 'Ana Example', 'Ben Sample', 'Cara Float', 'Dov Test']);
    });

    test('R14 shows plain facts for the window', () => {
        const data = center({
            usualBlocks: [...center().usualBlocks, { id: 'b5', teacherId: 't-ben', kind: 'break', weekday: 1, start: '09:30', end: '10:00' }],
            absences: [{ id: 'a1', teacherId: 't-ana', date: MONDAY, start: '09:00', end: '09:30' }]
        });
        const options = Object.fromEntries(coverOptions(data, MONDAY, 'r-pre', '09:00', '10:00').map((o) => [o.teacherId, o.facts]));
        expect(options['t-cara']).toEqual([{ status: 'onShift', start: '09:00', end: '10:00' }]);
        expect(options['t-ben']).toEqual([
            { status: 'inRoom', roomId: 'r-tod', start: '09:00', end: '09:30' },
            { status: 'break', start: '09:30', end: '10:00' }
        ]);
        expect(options['t-ana']).toEqual([
            { status: 'absent', start: '09:00', end: '09:30' },
            { status: 'inRoom', roomId: 'r-tod', start: '09:30', end: '10:00' }
        ]);
        expect(options['t-dov']).toEqual([{ status: 'inThisRoom', start: '09:00', end: '10:00' }]);
    });

    test('R14 shows a teacher who is not scheduled, and one already covering', () => {
        const data = center({
            usualBlocks: center().usualBlocks.filter((b) => b.teacherId !== 't-cara'),
            covers: [{ id: 'c1', teacherId: 't-ben', roomId: 'r-pre', date: MONDAY, start: '09:00', end: '09:30' }]
        });
        const options = Object.fromEntries(coverOptions(data, MONDAY, 'r-tod', '09:00', '10:00').map((o) => [o.teacherId, o.facts]));
        expect(options['t-cara']).toEqual([{ status: 'notScheduled', start: '09:00', end: '10:00' }]);
        expect(options['t-ben'][0]).toEqual({ status: 'covering', roomId: 'r-pre', start: '09:00', end: '09:30' });
    });

    test('R14 shows what choosing each teacher would do to other rooms (D36)', () => {
        const options = Object.fromEntries(coverOptions(leadCenter(), MONDAY, 'r-tod', '09:00', '10:00').map((o) => [o.teacherId, o.effects]));
        expect(options['t-cara']).toEqual([]);
        expect(options['t-dov']).toEqual([
            { roomId: 'r-pre', kind: 'under', short: 1, start: '09:00', end: '10:00' },
            { roomId: 'r-pre', kind: 'noLead', start: '09:00', end: '10:00' }
        ]);
    });

    test('R14 shows a teacher who is double-booked in the window', () => {
        const data = center({
            covers: [{ id: 'c1', teacherId: 't-cara', roomId: 'r-tod', date: MONDAY, start: '09:00', end: '10:00' },
                { id: 'c2', teacherId: 't-cara', roomId: 'r-pre', date: MONDAY, start: '09:00', end: '10:00' }]
        });
        const cara = coverOptions(data, MONDAY, 'r-tod', '09:00', '10:00').find((o) => o.teacherId === 't-cara');
        expect(cara.facts).toEqual([{ status: 'doubleBooked', start: '09:00', end: '10:00' }]);
    });
});

describe('missing or partial data', () => {
    test('R2 with no settings at all, weekdays are open and the day runs midnight to midnight', () => {
        const plan = planDay({}, MONDAY);
        expect(plan).toEqual({ date: MONDAY, closed: false, hours: { open: '00:00', close: '24:00' }, rooms: [], teachers: [], problems: [] });
        expect(planDay({}, '2026-12-12').closed).toBe(true);
    });

    test('R6 a room with no child count needs nobody', () => {
        const data = center({
            rooms: [{ id: 'r-x', name: 'X', active: true, ageGroupIds: ['tod'] }]
        });
        const r = room(planDay(data, MONDAY), 'r-x');
        expect(r.children).toBe(0);
        expect(r.under).toEqual([]);
        expect(r.noLead).toEqual([]);
        const noGroups = center({ rooms: [{ id: 'r-y', name: 'Y', active: true }] });
        expect(room(planDay(noGroups, MONDAY), 'r-y').required).toContainEqual({ need: null, start: '07:00', end: '18:00' });
    });

    test('R12 a block or cover naming a room that does not exist is flagged and ignored', () => {
        const data = center({
            usualBlocks: [{ id: 'b1', teacherId: 't-ana', kind: 'room', roomId: 'nowhere', weekday: 1, start: '09:00', end: '10:00' }],
            covers: [{ id: 'c1', teacherId: 't-ben', roomId: 'nowhere', date: MONDAY, start: '09:00', end: '10:00' }]
        });
        const plan = planDay(data, MONDAY);
        expect(plan.problems).toContainEqual({ rule: 'R12', kind: 'inactiveRoom', recordKind: 'usualBlock', recordId: 'b1' });
        expect(plan.problems).toContainEqual({ rule: 'R12', kind: 'inactiveRoom', recordKind: 'cover', recordId: 'c1' });
    });

    test('R14 works when there are no covers or teachers yet', () => {
        const { covers, ...noCovers } = center();
        expect(covers).toEqual([]);
        expect(coverOptions(noCovers, MONDAY, 'r-tod', '09:00', '10:00')).toHaveLength(4);
        expect(coverOptions({ rooms: center().rooms }, MONDAY, 'r-tod', '09:00', '10:00')).toEqual([]);
    });
});

describe('determinism', () => {
    test('the same input gives the same output, and the input is never changed', () => {
        const data = center({
            absences: [
                { id: 'a1', teacherId: 't-ben', date: MONDAY, start: '09:00', end: '11:00' },
                { id: 'a2', teacherId: 't-dov', date: MONDAY, start: '15:00', end: '16:00' }
            ],
            covers: [
                { id: 'c1', teacherId: 't-cara', roomId: 'r-tod', date: MONDAY, start: '09:00', end: '12:00' },
                { id: 'c2', teacherId: 't-cara', roomId: 'r-tod', date: MONDAY, start: '09:00', end: '12:00' },
                { teacherId: 't-cara', roomId: 'r-tod', date: MONDAY, start: '09:00', end: '12:00' }
            ]
        });
        const before = JSON.stringify(data);
        const first = JSON.stringify([planDay(data, MONDAY), coverOptions(data, MONDAY, 'r-pre', '13:00', '14:00')]);
        const reversed = {
            ...data,
            teachers: [...data.teachers].reverse(),
            rooms: [...data.rooms].reverse(),
            usualBlocks: [...data.usualBlocks].reverse(),
            absences: [...data.absences].reverse(),
            covers: [...data.covers].reverse()
        };
        const second = JSON.stringify([planDay(reversed, MONDAY), coverOptions(reversed, MONDAY, 'r-pre', '13:00', '14:00')]);
        expect(second).toBe(first);
        expect(JSON.stringify(data)).toBe(before);
    });
});

describe('ACT-15 each day planned once per data set', () => {
    test('asking again for a day gives the same plan without reading the records again; a new data set plans afresh', () => {
        const data = center({ absences: [{ id: 'a1', teacherId: 't-ben', date: MONDAY, start: '09:00', end: '11:00' }] });
        let reads = 0;
        const blocks = data.usualBlocks;
        const same = { ...data };
        Object.defineProperty(data, 'usualBlocks', { enumerable: true, get: () => (reads++, blocks) });
        const monday = planDay(data, MONDAY);
        const tuesday = planDay(data, TUESDAY);
        expect(reads).toBe(1); // copied once, then every day plans from the copy
        expect(planDay(data, MONDAY)).toBe(monday);
        expect(planDay(data, TUESDAY)).toBe(tuesday);
        expect(usualRoomBlocks(data, MONDAY)).toEqual(usualRoomBlocks(same, MONDAY));
        coverFor(data, MONDAY, 'r-tod', '09:00', '10:00');
        expect(reads).toBe(1);
        // A reload is a new data set: its days are planned from its own records.
        const reloaded = { ...same, absences: [] };
        expect(planDay(reloaded, MONDAY)).not.toBe(monday);
        expect(segments(planDay(reloaded, MONDAY), 't-ben')).toEqual([{ place: 'room', roomId: 'r-tod', start: '07:00', end: '18:00' }]);
        expect(segments(monday, 't-ben').some((s) => s.place === 'absent')).toBe(true);
    });

    test('the copy keeps every value as it came, so odd values are still shown (DATA-2)', () => {
        // An endless count stays endless (a copy through text would make it blank, which is never flagged).
        const odd = center({ rooms: center().rooms.map((r) => (r.id === 'r-tod' ? { ...r, childCount: Infinity } : r)) });
        expect(planDay(odd, MONDAY).problems).toContainEqual({ rule: 'R12', kind: 'badCount', recordKind: 'room', roomId: 'r-tod' });
    });
});

// Cases an adversarial test round found (2026-12-05); each was wrong or silent before.
describe('break round', () => {
    const special = (...days) => ({ openTime: '07:00', closeTime: '18:00', openWeekdays: [1, 2, 3, 4, 5], specialDays: days });
    const allDay = (id, teacherId, roomId) => ({ id, teacherId, roomId, date: MONDAY, start: '09:00', end: '10:00' });

    test('R13 two covers only needed together are not both called not needed', () => {
        const data = center({
            absences: [{ id: 'a1', teacherId: 't-dov', date: MONDAY, start: null, end: null }],
            teachers: [...center().teachers, { id: 't-eli', name: 'Eli Example', role: 'lead', active: true }],
            covers: [allDay('c1', 't-cara', 'r-pre'), allDay('c2', 't-eli', 'r-pre')]
        });
        const flagged = planDay(data, MONDAY).problems.filter((p) => p.kind === 'coverNotNeeded');
        expect(flagged).toHaveLength(1);
    });

    test('R6 a blank child count needs nobody and is not a problem', () => {
        for (const childCount of ['', '  ', null, NaN]) {
            const rooms = center().rooms.map((r) => (r.id === 'r-tod' ? { ...r, childCount } : r));
            const plan = planDay(center({ rooms }), MONDAY);
            expect(room(plan, 'r-tod').children).toBe(0);
            expect(kinds(plan)).not.toContain('badCount');
        }
    });

    test('R12 a child count that is text, negative or endless is flagged and leaves the need unknown', () => {
        const withCount = (childCount) => center({ rooms: center().rooms.map((r) => (r.id === 'r-pre' ? { ...r, childCount } : r)) });
        for (const count of ['abc', -8, Infinity, 2.5, '1e3', '0x10']) {
            const plan = planDay(withCount(count), MONDAY);
            expect(plan.problems).toContainEqual({ rule: 'R12', kind: 'badCount', recordKind: 'room', roomId: 'r-pre' });
            expect(room(plan, 'r-pre').required.find((r) => r.start === '07:00').need).toBeNull();
            expect(room(plan, 'r-pre').under).toEqual([]);
        }
        expect(room(planDay(withCount('4'), MONDAY), 'r-pre').children).toBe(4);
    });

    test('R12 records naming a teacher who is not on the list are flagged', () => {
        const plan = planDay(center({
            usualBlocks: [...center().usualBlocks, { id: 'b9', teacherId: 't-ghost', kind: 'room', roomId: 'r-tod', weekday: 1, start: '09:00', end: '10:00' }],
            absences: [{ id: 'a9', teacherId: 't-ghost', date: MONDAY, start: null, end: null }],
            covers: [allDay('c9', 't-ghost', 'r-pre')]
        }), MONDAY);
        for (const [recordKind, recordId] of [['usualBlock', 'b9'], ['absence', 'a9'], ['cover', 'c9']]) {
            expect(plan.problems).toContainEqual({ rule: 'R12', kind: 'unknownTeacher', recordKind, recordId });
        }
    });

    test('R12 a repeated teacher id counts once and is flagged', () => {
        const plan = planDay(center({ teachers: [...center().teachers, { id: 't-ben', name: 'Ben Sample', role: 'assistant', active: true }] }), MONDAY);
        expect(room(plan, 'r-tod').staffing[0].have).toBe(2);
        expect(plan.problems).toContainEqual({ rule: 'R12', kind: 'duplicate', recordKind: 'teacher', recordId: 't-ben' });
    });

    test('R10 identical breaks or on-shift blocks count once and are flagged', () => {
        const brk = { teacherId: 't-ana', kind: 'break', weekday: 1, start: '11:00', end: '11:30' };
        const plan = planDay(center({ usualBlocks: [...center().usualBlocks, { id: 'k1', ...brk }, { id: 'k2', ...brk }] }), MONDAY);
        const once = planDay(center({ usualBlocks: [...center().usualBlocks, { id: 'k1', ...brk }] }), MONDAY);
        expect(plan.rooms).toEqual(once.rooms);
        expect(plan.teachers).toEqual(once.teachers);
        expect(plan.problems).toContainEqual({ rule: 'R10', kind: 'duplicate', teacherId: 't-ana', recordKind: 'usualBlock', recordIds: ['k1', 'k2'], start: '11:00', end: '11:30' });
    });

    test('R1 a weekday sent as text still applies; impossible weekdays and dates are flagged', () => {
        const asText = center().usualBlocks.map((b) => ({ ...b, weekday: String(b.weekday) }));
        expect(planDay(center({ usualBlocks: asText }), MONDAY)).toEqual(planDay(center(), MONDAY));
        const odd = [
            { id: 'w1', teacherId: 't-ana', kind: 'break', weekday: 8, start: '11:00', end: '11:30' },
            { id: 'w2', teacherId: 't-ana', kind: 'break', weekday: 1, start: '11:00', end: '11:30', effectiveFrom: '2026-12-10', effectiveUntil: '2026-12-01' },
            { id: 'w3', teacherId: 't-ana', kind: 'break', weekday: 1, start: '11:00', end: '11:30', effectiveFrom: '2026-02-30' }
        ];
        const plan = planDay(center({ usualBlocks: [...center().usualBlocks, ...odd] }), MONDAY);
        expect(plan.problems).toContainEqual({ rule: 'R1', kind: 'badWeekday', recordKind: 'usualBlock', recordId: 'w1' });
        expect(plan.problems).toContainEqual({ rule: 'R1', kind: 'untilBeforeFrom', recordKind: 'usualBlock', recordId: 'w2' });
        expect(plan.problems).toContainEqual({ rule: 'R1', kind: 'notADate', recordKind: 'usualBlock', recordId: 'w3' });
        const late = { id: 'w4', teacherId: 't-cara', kind: 'room', roomId: 'r-pre', weekday: 1, start: '09:00', end: '10:00', effectiveUntil: '2026-12-99' };
        const lateDay = planDay(center({ usualBlocks: [...center().usualBlocks, late] }), MONDAY);
        expect(segments(lateDay, 't-cara')).toEqual(segments(planDay(center(), MONDAY), 't-cara'));
        const texts = planDay(center({ center: { ...center().center, openWeekdays: ['1', '2', '3', '4', '5'] } }), MONDAY);
        expect(texts.closed).toBe(false);
        const truthy = planDay(center({ usualBlocks: [{ ...center().usualBlocks[0], weekday: true }] }), MONDAY);
        expect(truthy.problems).toContainEqual({ rule: 'R1', kind: 'badWeekday', recordKind: 'usualBlock', recordId: 'b1' });
        expect(() => weekdayOf('2026-02-30')).toThrow();
        expect(() => weekdayOf('2026-13-45')).toThrow();
        expect(() => weekdayOf(undefined)).toThrow();
    });

    test('R11 a special day that alone leaves no hours is refused, not a quiet closed day', () => {
        for (const sd of [{ openTime: '19:00' }, { closeTime: '06:00' }]) {
            const plan = planDay(center({ center: special({ id: 's1', date: MONDAY, label: 'x', ...sd }) }), MONDAY);
            expect(plan.closed).toBe(false);
            expect(plan.problems).toContainEqual(expect.objectContaining({ rule: 'R11', recordKind: 'specialDay', recordId: 's1' }));
        }
    });

    test('R10 a cover over a break lost to an absence is not also a cover over a break', () => {
        const plan = planDay(center({
            usualBlocks: [...center().usualBlocks, { id: 'k1', teacherId: 't-cara', kind: 'break', weekday: 1, start: '09:00', end: '09:30' }],
            absences: [{ id: 'a1', teacherId: 't-cara', date: MONDAY, start: '09:00', end: '10:00' }],
            covers: [allDay('c1', 't-cara', 'r-pre')]
        }), MONDAY);
        expect(kinds(plan)).toContain('coverDuringAbsence');
        expect(kinds(plan)).not.toContain('coverOverBreak');
    });

    test('R5 a teacher or room with no "active" value counts as active', () => {
        const teachers = center().teachers.map((t) => ({ ...t, active: undefined }));
        const rooms = center().rooms.map((r) => ({ ...r, active: undefined }));
        expect(planDay(center({ teachers, rooms }), MONDAY)).toEqual(planDay(center(), MONDAY));
    });

    test('R14 cover options refuse a room that does not exist; a teacher with no name sorts first', () => {
        expect(() => coverOptions(center(), MONDAY, 'r-nowhere', '09:00', '10:00')).toThrow('noSuchRoom');
        const teachers = [...center().teachers, { id: 't-x', name: null, role: 'float', active: true }, { id: 't-y', role: 'float', active: true }];
        expect(coverOptions(center({ teachers }), MONDAY, 'r-pre', '09:00', '10:00')[0].teacherId).toBe('t-x');
    });
});

describe('calendar', () => {
    test('days add across months and years with no time zone involved', () => {
        expect(addDays(MONDAY, 1)).toBe(TUESDAY);
        expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
        expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
        expect(addDays('2026-11-01', 7)).toBe('2026-11-08');
        expect(() => addDays('2026-02-30', 1)).toThrow();
    });

    test("ACT-1 today is the center's date, from a clock passed in", () => {
        const lateEvening = Date.UTC(2026, 11, 8, 2, 30); // 2:30 AM UTC on 8 December
        expect(todayIn('America/New_York', lateEvening)).toBe('2026-12-07');
        expect(todayIn('Asia/Jerusalem', lateEvening)).toBe('2026-12-08');
        expect(todayIn(undefined, lateEvening)).toBe('2026-12-08');
    });
});

describe('home room', () => {
    test('each teacher\'s home room is where their usual plan has them longest today, whatever absences and covers do', () => {
        const data = center({
            absences: [{ id: 'a1', teacherId: 't-ana', date: MONDAY, start: null, end: null }],
            covers: [{ id: 'c1', teacherId: 't-ben', roomId: 'r-pre', date: MONDAY, start: '09:00', end: '17:00' }]
        });
        data.usualBlocks = [...data.usualBlocks, { id: 'bx', teacherId: 't-dov', kind: 'room', roomId: 'r-tod', weekday: 1, start: '07:00', end: '08:00' }];
        const homes = Object.fromEntries(planDay(data, MONDAY).teachers.map((t) => [t.teacherId, t.homeRoomId]));
        expect(homes).toEqual({ 't-ana': 'r-tod', 't-ben': 'r-tod', 't-cara': null, 't-dov': 'r-pre' });
    });

    test('a tie goes to the first room by id; an inactive teacher or a closed day has none', () => {
        const data = center();
        data.usualBlocks = [
            { id: 'x1', teacherId: 't-ana', kind: 'room', roomId: 'r-tod', weekday: 1, start: '07:00', end: '12:00' },
            { id: 'x2', teacherId: 't-ana', kind: 'room', roomId: 'r-pre', weekday: 1, start: '12:00', end: '17:00' },
            { id: 'x3', teacherId: 't-ana', kind: 'room', roomId: 'r-pre', weekday: 1, start: '25:00', end: '26:00' }
        ];
        expect(planDay(data, MONDAY).teachers.find((t) => t.teacherId === 't-ana').homeRoomId).toBe('r-pre');
        const off = center({ teachers: center().teachers.map((t) => ({ ...t, active: false })) });
        expect(planDay(off, MONDAY).teachers.every((t) => t.homeRoomId === null)).toBe(true);
        expect(planDay(center(), '2026-12-12').teachers.every((t) => t.homeRoomId === null)).toBe(true);
    });
});

describe('usual room blocks', () => {
    test('the usual room blocks that apply on a date, read-only: weekday, usable times, active teacher and open active room', () => {
        const data = center();
        data.usualBlocks = [
            ...data.usualBlocks,
            { id: 'x1', teacherId: 't-cara', kind: 'room', roomId: 'r-pre', weekday: '1', start: '07:00', end: '09:00' },
            { id: 'x2', teacherId: 't-cara', kind: 'room', roomId: 'r-pre', weekday: 1, start: '25:00', end: '26:00' },
            { id: 'x3', teacherId: 't-cara', kind: 'room', roomId: 'r-pre', weekday: 2, start: '07:00', end: '09:00' }
        ];
        const before = JSON.stringify(data);
        expect(usualRoomBlocks(data, MONDAY)).toEqual([
            { teacherId: 't-ana', roomId: 'r-tod', start: '07:00', end: '18:00' },
            { teacherId: 't-ben', roomId: 'r-tod', start: '07:00', end: '18:00' },
            { teacherId: 't-dov', roomId: 'r-pre', start: '07:00', end: '18:00' },
            { teacherId: 't-cara', roomId: 'r-pre', start: '07:00', end: '09:00' }
        ]);
        expect(JSON.stringify(data)).toBe(before);
        expect(usualRoomBlocks(data, '2026-12-12')).toEqual([]);
        const shut = center({ teachers: center().teachers.map((t) => (t.id === 't-ben' ? { ...t, active: false } : t)) });
        shut.rooms = shut.rooms.map((r) => (r.id === 'r-pre' ? { ...r, active: false } : r));
        expect(usualRoomBlocks(shut, MONDAY).map((b) => b.teacherId)).toEqual(['t-ana']);
        const closed = { ...shut, center: { ...shut.center, specialDays: [{ id: 's', date: MONDAY, closed: true, roomIds: ['r-tod'] }] } };
        expect(usualRoomBlocks(closed, MONDAY)).toEqual([]);
    });
});
