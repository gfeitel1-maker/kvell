// R46 (D203): a shift switch gives each person new hours for the day. Every name is invented.
import { planDay, usualHours, usualHoursOf, usualRoomBlocks } from 'kvell-test/testRules';
import { smallCenter, MONDAY, NEXT_MONDAY } from 'kvell-test/testCenters';

// Ana opens in Toddlers, 7:00 to 3:00 with a break at 11:00; Dov closes in Pre-K, 10:00 to 6:00 with a break at 1:00.
const center = (dayChanges = []) => {
    const data = smallCenter();
    return {
        ...data,
        usualBlocks: [
            ...data.usualBlocks.filter((b) => b.teacherId !== 't-ana' && b.teacherId !== 't-dov'),
            { id: 'a1', teacherId: 't-ana', kind: 'room', roomId: 'r-tod', weekday: 1, start: '07:00', end: '15:00' },
            { id: 'a2', teacherId: 't-ana', kind: 'break', weekday: 1, start: '11:00', end: '11:30' },
            { id: 'd1', teacherId: 't-dov', kind: 'room', roomId: 'r-pre', weekday: 1, start: '10:00', end: '18:00' },
            { id: 'd2', teacherId: 't-dov', kind: 'break', weekday: 1, start: '13:00', end: '13:30' }
        ],
        dayChanges
    };
};
const hours = (id, teacherId, usual, now, extra = {}) => ({ id, teacherId, date: MONDAY, kind: 'hours', switchKey: 'k1', usualStart: usual[0], usualEnd: usual[1], start: now[0], end: now[1], ...extra });
const whole = [hours('h1', 't-ana', ['07:00', '15:00'], ['10:00', '18:00']), hours('h2', 't-dov', ['10:00', '18:00'], ['07:00', '15:00'])];
/** A teacher's stretches that day: [start, end, room or what they're doing]. */
const day = (plan, teacherId) => plan.teachers.find((t) => t.teacherId === teacherId).segments
    .filter((s) => s.status !== 'notScheduled')
    .map((s) => [s.start, s.end, s.roomId ?? s.place ?? s.status]);

describe('R46 a shift switch: each person\'s hours set for the day', () => {
    test('R46 a teacher\'s usual hours on a date run from their first usual block to their last; none on a day they have none or a closed one', () => {
        expect(usualHours(center(), 't-ana', MONDAY)).toEqual({ start: '07:00', end: '15:00' });
        expect(usualHours(center(), 't-dov', MONDAY)).toEqual({ start: '10:00', end: '18:00' });
        expect(usualHours(center(), 't-ana', '2026-12-08')).toBeNull();
        expect(usualHours(center(), 't-nobody', MONDAY)).toBeNull();
        // The usual hours stay the usual ones once switched.
        expect(usualHours(center(whole), 't-ana', MONDAY)).toEqual({ start: '07:00', end: '15:00' });
        // Asked for several at once (T8): the same answers, in the order asked, from one question.
        expect(usualHoursOf(center(), ['t-dov', 't-nobody', 't-ana'], MONDAY)).toEqual([{ start: '10:00', end: '18:00' }, null, { start: '07:00', end: '15:00' }]);
        expect(usualHoursOf(center(), ['t-ana'], '2026-12-08')).toEqual([null]);
    });

    test('R46 R1 switched whole days: each works the other\'s hours in their own room, their break moved with them', () => {
        const plan = planDay(center(whole), MONDAY);
        expect(day(plan, 't-ana')).toEqual(expect.arrayContaining([['10:00', '14:00', 'r-tod'], ['14:00', '14:30', 'break'], ['14:30', '18:00', 'r-tod']]));
        expect(day(plan, 't-ana').some(([s]) => s < '10:00')).toBe(false);
        expect(day(plan, 't-dov')).toEqual(expect.arrayContaining([['07:00', '10:00', 'r-pre'], ['10:00', '10:30', 'break'], ['10:30', '15:00', 'r-pre']]));
        expect(day(plan, 't-dov').some(([, e]) => e > '15:00')).toBe(false);
        expect(plan.problems.filter((p) => p.rule === 'R46')).toEqual([]);
        // Only that date: next Monday is as usual.
        expect(day(planDay(center(whole), NEXT_MONDAY), 't-ana')[0]).toEqual(['07:00', '11:00', 'r-tod']);
    });

    test('R46 R4 someone out that day is out for the hours they took', () => {
        const out = { ...center(whole), absences: [{ id: 'ab1', teacherId: 't-ana', date: MONDAY }] };
        const plan = planDay(out, MONDAY);
        expect(day(plan, 't-ana').some(([, , where]) => where === 'r-tod')).toBe(false);
        // Away from 9:00 to 12:00 only: out of her switched day from 10:00 till noon.
        const part = { ...center(whole), absences: [{ id: 'ab1', teacherId: 't-ana', date: MONDAY, start: '09:00', end: '12:00' }] };
        expect(day(planDay(part, MONDAY), 't-ana').find(([, , where]) => where === 'r-tod')).toEqual(['12:00', '14:00', 'r-tod']);
    });

    test('R46 some hours: a shorter day is cut at its new end, a longer one runs on in the last room', () => {
        const shorter = planDay(center([hours('h1', 't-ana', ['07:00', '15:00'], ['07:00', '12:00'])]), MONDAY);
        expect(day(shorter, 't-ana')).toEqual([['07:00', '11:00', 'r-tod'], ['11:00', '11:30', 'break'], ['11:30', '12:00', 'r-tod']]);
        const longer = planDay(center([hours('h1', 't-ana', ['07:00', '15:00'], ['07:00', '17:00'])]), MONDAY);
        expect(day(longer, 't-ana').at(-1)).toEqual(['11:30', '17:00', 'r-tod']);
    });

    test('R46 a day that ends on a break still runs on in the last room; the day\'s rooms read with the switched hours', () => {
        const data = center([hours('h1', 't-ana', ['07:00', '15:30'], ['07:00', '17:00'])]);
        data.usualBlocks.push({ id: 'a3', teacherId: 't-ana', kind: 'break', weekday: 1, start: '15:00', end: '15:30' });
        expect(day(planDay(data, MONDAY), 't-ana').slice(-2)).toEqual([['15:00', '15:30', 'break'], ['15:30', '17:00', 'r-tod']]);
        const rooms = usualRoomBlocks(center(whole), MONDAY).filter((b) => b.teacherId === 't-ana' || b.teacherId === 't-dov');
        expect(rooms.map((b) => [b.teacherId, b.roomId, b.start, b.end])).toEqual([['t-ana', 'r-tod', '10:00', '18:00'], ['t-dov', 'r-pre', '07:00', '15:00']]);
    });

    test('R46 a second set of hours for one person that day changes nothing and is flagged', () => {
        const plan = planDay(center([...whole, hours('h3', 't-ana', ['07:00', '15:00'], ['08:00', '16:00'])]), MONDAY);
        expect(plan.problems).toEqual(expect.arrayContaining([expect.objectContaining({ rule: 'R46', kind: 'duplicate', recordId: 'h3', teacherId: 't-ana' })]));
        expect(day(plan, 't-ana')[0]).toEqual(['10:00', '14:00', 'r-tod']);
    });

    test('R46 usual hours no longer theirs, or times that can\'t be used, change nothing and are flagged', () => {
        const stale = planDay(center([hours('h1', 't-ana', ['08:00', '15:00'], ['10:00', '18:00'])]), MONDAY);
        expect(stale.problems).toEqual(expect.arrayContaining([expect.objectContaining({ rule: 'R46', kind: 'dayChangeNoBlock', recordKind: 'dayChange', recordId: 'h1', teacherId: 't-ana' })]));
        expect(day(stale, 't-ana')[0]).toEqual(['07:00', '11:00', 'r-tod']);
        const bad = planDay(center([hours('h1', 't-ana', ['07:00', '15:00'], ['18:00', '10:00'])]), MONDAY);
        expect(bad.problems).toEqual(expect.arrayContaining([expect.objectContaining({ rule: 'R11', recordId: 'h1' })]));
        expect(day(bad, 't-ana')[0]).toEqual(['07:00', '11:00', 'r-tod']);
    });

    test('R46 R43 a break moved for the day moves again with the hours; a stretch from the switch names it', () => {
        const moved = { id: 'm1', teacherId: 't-ana', date: MONDAY, kind: 'break', usualStart: '11:00', usualEnd: '11:30', start: '12:00', end: '12:30' };
        const plan = planDay(center([moved, whole[0]]), MONDAY);
        expect(day(plan, 't-ana')).toContainEqual(['15:00', '15:30', 'break']);
        const seg = plan.teachers.find((t) => t.teacherId === 't-ana').segments.find((s) => s.start === '15:00');
        expect(seg.dayChangeId).toBe('h1');
    });
});
