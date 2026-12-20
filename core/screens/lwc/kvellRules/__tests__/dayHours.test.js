// R60 (D199): each person's hours on a day, for hours for payroll. Every name is invented.
import { dayHours } from 'kvell-test/testRules';
import { smallCenter, MONDAY } from 'kvell-test/testCenters';

// Ana opens in Toddlers, 7:00 to 3:00 with a break at 11:00; Dov closes in Pre-K, 10:00 to 6:00 with a
// break at 1:00; Sam is a substitute with no usual week.
const center = (more = {}) => {
    const data = smallCenter();
    return {
        ...data,
        teachers: [...data.teachers, { id: 't-sam', name: 'Sam Example', role: 'substitute', active: true }],
        usualBlocks: [
            { id: 'a1', teacherId: 't-ana', kind: 'room', roomId: 'r-tod', weekday: 1, start: '07:00', end: '15:00' },
            { id: 'a2', teacherId: 't-ana', kind: 'break', weekday: 1, start: '11:00', end: '11:30' },
            { id: 'd1', teacherId: 't-dov', kind: 'room', roomId: 'r-pre', weekday: 1, start: '10:00', end: '18:00' },
            { id: 'd2', teacherId: 't-dov', kind: 'break', weekday: 1, start: '13:00', end: '13:30' }
        ],
        ...more
    };
};
const cover = (id, teacherId, roomId, start, end) => ({ id, teacherId, roomId, date: MONDAY, start, end });
const of = (answer, teacherId) => answer.find((h) => h.teacherId === teacherId);
const usualAna = { teacherId: 't-ana', worked: 450, break: 30, timeOut: [], usual: 450, beyond: 0, asNeeded: 0, breakLost: false, breakLostMinutes: 0, breakLostTo: [] };

describe('R60 a day\'s hours, counted from the day as planned', () => {
    test('R60 a usual day: its worked minutes, its break apart, nothing beyond; only people with hours that day are listed', () => {
        const answer = dayHours(center(), MONDAY);
        expect(answer.map((h) => h.teacherId)).toEqual(['t-ana', 't-dov']);
        expect(of(answer, 't-ana')).toEqual(usualAna);
        expect(of(answer, 't-dov')).toEqual({ ...usualAna, teacherId: 't-dov' });
        // A day they don't work is no one's.
        expect(dayHours(center(), '2026-12-08')).toEqual([]);
    });

    test('R60 a cover after their usual day is worked beyond it; one inside it changes nothing', () => {
        const later = of(dayHours(center({ covers: [cover('c1', 't-ana', 'r-pre', '15:00', '17:00')] }), MONDAY), 't-ana');
        expect(later).toEqual({ ...usualAna, worked: 570, beyond: 120 });
        const inside = of(dayHours(center({ covers: [cover('c1', 't-ana', 'r-pre', '08:00', '10:00')] }), MONDAY), 't-ana');
        expect(inside).toEqual(usualAna);
    });

    test('R60 time out is the worked minutes of their usual day an absence took, by absence; a break inside it is neither', () => {
        const part = of(dayHours(center({ absences: [{ id: 'ab1', teacherId: 't-ana', date: MONDAY, start: '09:00', end: '12:00', reason: 'Sick' }] }), MONDAY), 't-ana');
        expect(part).toEqual({ ...usualAna, worked: 300, break: 0, timeOut: [{ absenceId: 'ab1', minutes: 150 }] });
        const whole = of(dayHours(center({ absences: [{ id: 'ab2', teacherId: 't-ana', date: MONDAY }] }), MONDAY), 't-ana');
        expect(whole).toEqual({ ...usualAna, worked: 0, break: 0, timeOut: [{ absenceId: 'ab2', minutes: 450 }] });
        // Two absences, each its own.
        const two = of(dayHours(center({ absences: [
            { id: 'ab3', teacherId: 't-ana', date: MONDAY, start: '07:00', end: '08:00' },
            { id: 'ab4', teacherId: 't-ana', date: MONDAY, start: '14:00', end: '15:00' }
        ] }), MONDAY), 't-ana');
        expect(two.timeOut).toEqual([{ absenceId: 'ab3', minutes: 60 }, { absenceId: 'ab4', minutes: 60 }]);
        expect(two.worked).toBe(330);
    });

    test('R60 R10 a cover over a break nobody chose to skip is worked, the break 0 and the day marked; a skipped break is just worked, as the day now is', () => {
        const lost = of(dayHours(center({ covers: [cover('c1', 't-ana', 'r-pre', '11:00', '11:30')] }), MONDAY), 't-ana');
        expect(lost).toEqual({ ...usualAna, worked: 480, break: 0, beyond: 30, breakLost: true, breakLostMinutes: 30, breakLostTo: ['cover'] });
        const skipped = of(dayHours(center({ dayChanges: [{ id: 'dc1', teacherId: 't-ana', date: MONDAY, kind: 'break', usualStart: '11:00', usualEnd: '11:30' }] }), MONDAY), 't-ana');
        expect(skipped).toEqual({ ...usualAna, worked: 480, break: 0, usual: 480 });
        // A break moved for the day is no time beyond.
        const moved = of(dayHours(center({ dayChanges: [{ id: 'dc2', teacherId: 't-ana', date: MONDAY, kind: 'break', usualStart: '11:00', usualEnd: '11:30', start: '12:00', end: '12:30' }] }), MONDAY), 't-ana');
        expect(moved).toEqual(usualAna);
    });

    test('R60 R10 R44 a break is lost to whatever duty takes it, in whole or in part: a cover, a meeting or both, with the minutes taken', () => {
        const meeting = (id, start, end) => ({ id, teacherId: 't-ana', name: 'Staff meeting', key: 'm', repeats: 'dates', dates: [MONDAY], start, end });
        const toMeeting = of(dayHours(center({ meetings: [meeting('m1', '11:00', '11:30')] }), MONDAY), 't-ana');
        expect(toMeeting).toEqual({ ...usualAna, worked: 480, break: 0, beyond: 30, breakLost: true, breakLostMinutes: 30, breakLostTo: ['meeting'] });
        const part = of(dayHours(center({ covers: [cover('c1', 't-ana', 'r-pre', '11:15', '11:30')] }), MONDAY), 't-ana');
        expect(part).toEqual({ ...usualAna, worked: 465, break: 15, beyond: 15, breakLost: true, breakLostMinutes: 15, breakLostTo: ['cover'] });
        const both = of(dayHours(center({ meetings: [meeting('m1', '11:00', '11:10')], covers: [cover('c1', 't-ana', 'r-pre', '11:20', '11:30')] }), MONDAY), 't-ana');
        expect(both).toEqual({ ...usualAna, worked: 470, break: 10, beyond: 20, breakLost: true, breakLostMinutes: 20, breakLostTo: ['cover', 'meeting'] });
        // A break moved for the day is the break: a cover where it used to be takes nothing from it.
        const moved = center({
            dayChanges: [{ id: 'dc2', teacherId: 't-ana', date: MONDAY, kind: 'break', usualStart: '11:00', usualEnd: '11:30', start: '12:00', end: '12:30' }],
            covers: [cover('c1', 't-ana', 'r-pre', '11:00', '11:30')]
        });
        expect(of(dayHours(moved, MONDAY), 't-ana')).toEqual(usualAna);
        // Moving a break doesn't lose it, but a duty at its new time does (here a meeting over half of it).
        const movedTaken = center({
            dayChanges: [{ id: 'dc2', teacherId: 't-ana', date: MONDAY, kind: 'break', usualStart: '11:00', usualEnd: '11:30', start: '12:00', end: '12:30' }],
            meetings: [meeting('m1', '12:15', '12:30')]
        });
        expect(of(dayHours(movedTaken, MONDAY), 't-ana')).toEqual({ ...usualAna, worked: 465, break: 15, beyond: 15, breakLost: true, breakLostMinutes: 15, breakLostTo: ['meeting'] });
        // A cover over their meeting over their break: both took it.
        const stacked = of(dayHours(center({ meetings: [meeting('m1', '11:00', '11:30')], covers: [cover('c1', 't-ana', 'r-pre', '11:00', '11:30')] }), MONDAY), 't-ana');
        expect(stacked).toMatchObject({ worked: 480, break: 0, breakLost: true, breakLostMinutes: 30, breakLostTo: ['cover', 'meeting'] });
        // An absence over part of the break and a cover over the rest: what the cover took is lost, the rest is neither.
        const split = of(dayHours(center({ absences: [{ id: 'ab1', teacherId: 't-ana', date: MONDAY, start: '07:00', end: '11:15' }], covers: [cover('c1', 't-ana', 'r-pre', '11:15', '11:30')] }), MONDAY), 't-ana');
        expect(split).toMatchObject({ break: 0, breakLost: true, breakLostMinutes: 15, breakLostTo: ['cover'] });
        // A day with no break has none to lose.
        const none = center({ usualBlocks: center().usualBlocks.filter((b) => b.id !== 'a2'), meetings: [meeting('m1', '11:00', '11:30')] });
        expect(of(dayHours(none, MONDAY), 't-ana')).toEqual({ ...usualAna, worked: 480, break: 0, usual: 480 });
    });

    test('R60 a cover over planning time is worked, and no break is lost', () => {
        const planning = center({ covers: [cover('c1', 't-ana', 'r-pre', '13:00', '13:30')] });
        planning.usualBlocks = [...planning.usualBlocks, { id: 'a3', teacherId: 't-ana', kind: 'planning', weekday: 1, start: '13:00', end: '13:30' }];
        expect(of(dayHours(planning, MONDAY), 't-ana')).toEqual(usualAna);
    });

    test('R60 R44 a meeting is worked, counted once with what it overlaps', () => {
        const meeting = (id, start, end) => ({ id, teacherId: 't-ana', name: 'Staff meeting', key: 'm', repeats: 'dates', dates: [MONDAY], start, end });
        const during = of(dayHours(center({ meetings: [meeting('m1', '09:00', '10:00')] }), MONDAY), 't-ana');
        expect(during).toEqual(usualAna);
        const after = of(dayHours(center({ meetings: [meeting('m2', '16:00', '17:00')] }), MONDAY), 't-ana');
        expect(after).toEqual({ ...usualAna, worked: 510, beyond: 60 });
    });

    test('R60 someone with no usual week shows all their time as needed', () => {
        const sam = of(dayHours(center({ covers: [cover('c1', 't-sam', 'r-pre', '09:00', '13:00')] }), MONDAY), 't-sam');
        expect(sam).toEqual({ teacherId: 't-sam', worked: 240, break: 0, timeOut: [], usual: 0, beyond: 0, asNeeded: 240, breakLost: false, breakLostMinutes: 0, breakLostTo: [] });
    });

    test('R60 R46 a shift switch: their day that date is the switched one, so the same hours are nothing beyond, and time out is against it', () => {
        const switched = { id: 'h1', teacherId: 't-ana', date: MONDAY, kind: 'hours', switchKey: 'k1', usualStart: '07:00', usualEnd: '15:00', start: '10:00', end: '18:00' };
        expect(of(dayHours(center({ dayChanges: [switched] }), MONDAY), 't-ana')).toEqual(usualAna);
        const out = of(dayHours(center({ dayChanges: [switched], absences: [{ id: 'ab1', teacherId: 't-ana', date: MONDAY, start: '07:00', end: '10:00' }] }), MONDAY), 't-ana');
        expect(out).toEqual(usualAna);
        const later = of(dayHours(center({ dayChanges: [switched], absences: [{ id: 'ab2', teacherId: 't-ana', date: MONDAY, start: '16:00', end: '18:00' }] }), MONDAY), 't-ana');
        expect(later).toEqual({ ...usualAna, worked: 330, timeOut: [{ absenceId: 'ab2', minutes: 120 }] });
    });

    test('R60 R2 a closed day has no hours; R5 an inactive person none', () => {
        const closed = center({ center: { ...smallCenter().center, specialDays: [{ id: 'sd1', date: MONDAY, label: 'Closed', closed: true }] } });
        expect(dayHours(closed, MONDAY)).toEqual([]);
        const gone = center();
        gone.teachers = gone.teachers.map((t) => (t.id === 't-dov' ? { ...t, active: false } : t));
        expect(dayHours(gone, MONDAY).map((h) => h.teacherId)).toEqual(['t-ana']);
    });
});
