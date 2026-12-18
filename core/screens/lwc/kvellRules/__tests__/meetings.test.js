// R44 (D195): people out of their rooms together for a meeting. Every name is invented.
import { planDay, problemSubjects, coverOptions, couldGoIn } from 'kvell-test/testRules';
import { smallCenter, MONDAY, NEXT_MONDAY } from 'kvell-test/testCenters';

// A staff meeting for Ana and Ben, Mondays 13:00 to 14:00 (nap time in the small center is 12:30 to 14:30, so
// rooms are judged by their nap ratio then), and a one-day meeting for Cara.
const weekly = [
    { id: 'm1', teacherId: 't-ana', name: 'Staff meeting', key: 'k1', repeats: 'weekly', weekday: 1, start: '13:00', end: '14:00' },
    { id: 'm2', teacherId: 't-ben', name: 'Staff meeting', key: 'k1', repeats: 'weekly', weekday: 1, start: '13:00', end: '14:00' }
];
const center = (meetings = weekly, more = {}) => smallCenter({ meetings, ...more });
const segmentsOf = (plan, teacherId) => plan.teachers.find((t) => t.teacherId === teacherId).segments;
const at = (plan, teacherId, time) => segmentsOf(plan, teacherId).find((s) => s.start <= time && time < s.end);
const room = (plan, id) => plan.rooms.find((r) => r.roomId === id);
const kinds = (plan) => plan.problems.map((p) => p.kind);
const noNap = { rooms: smallCenter().rooms.map((r) => ({ ...r, napStart: null, napEnd: null })) };

describe('R44 a meeting takes its people out of their rooms', () => {
    test('R44 each person in a weekly meeting is in the meeting for its time, naming it, and back in their room after', () => {
        const plan = planDay(center(), MONDAY);
        expect(at(plan, 't-ana', '13:00')).toMatchObject({ place: 'meeting', start: '13:00', end: '14:00', meetingId: 'm1' });
        expect(at(plan, 't-ben', '13:30')).toMatchObject({ place: 'meeting', meetingId: 'm2' });
        expect(at(plan, 't-ana', '14:00')).toMatchObject({ place: 'room', roomId: 'r-tod' });
        expect(kinds(plan)).toEqual([]);
        // The same next Monday; never on another weekday.
        expect(at(planDay(center(), NEXT_MONDAY), 't-ana', '13:00')).toMatchObject({ place: 'meeting' });
        expect(segmentsOf(planDay(center(), '2026-12-08'), 't-ana').some((s) => s.place === 'meeting')).toBe(false);
    });

    test('R44 a room is judged without the people in a meeting, so it can go under (R7)', () => {
        const underThen = (p) => room(p, 'r-tod').under.some((u) => u.start < '14:00' && u.end > '13:00');
        expect(underThen(planDay(center(weekly, noNap), MONDAY))).toBe(true);
        expect(underThen(planDay(center([], noNap), MONDAY))).toBe(false);
    });

    test('R44 a meeting on chosen dates is only on those dates', () => {
        const once = [{ id: 'm3', teacherId: 't-cara', name: 'Training', key: 'k2', repeats: 'dates', dates: [MONDAY], start: '10:00', end: '11:00' }];
        expect(at(planDay(center(once), MONDAY), 't-cara', '10:30')).toMatchObject({ place: 'meeting', meetingId: 'm3' });
        expect(segmentsOf(planDay(center(once), NEXT_MONDAY), 't-cara').some((s) => s.place === 'meeting')).toBe(false);
    });

    test('R44 a meeting wins over a break at the same time', () => {
        const breakToo = { usualBlocks: [...smallCenter().usualBlocks, { id: 'b9', teacherId: 't-ana', kind: 'break', weekday: 1, start: '13:00', end: '13:30' }] };
        expect(at(planDay(center(weekly, breakToo), MONDAY), 't-ana', '13:00')).toMatchObject({ place: 'meeting' });
    });

    test('R44 an absence takes them out of the meeting too, and a cover over a meeting is shown as two places at once', () => {
        const absent = { absences: [{ id: 'a1', teacherId: 't-ana', date: MONDAY, start: null, end: null }] };
        expect(at(planDay(center(weekly, absent), MONDAY), 't-ana', '13:00')).toMatchObject({ place: 'absent' });
        const cover = { covers: [{ id: 'c1', teacherId: 't-ana', roomId: 'r-pre', date: MONDAY, start: '13:30', end: '14:30' }] };
        const plan = planDay(center(weekly, cover), MONDAY);
        expect(plan.problems).toEqual(expect.arrayContaining([
            expect.objectContaining({ rule: 'R44', kind: 'coverOverMeeting', teacherId: 't-ana', coverId: 'c1', meetingId: 'm1', start: '13:30', end: '14:00' })
        ]));
        expect(at(plan, 't-ana', '13:30')).toMatchObject({ roomId: 'r-pre', coverId: 'c1' });
    });

    test('R44 someone in a meeting is not free to go into a room then (R41)', () => {
        const options = coverOptions(center(), MONDAY, 'r-pre', '13:00', '14:00');
        const ana = options.find((o) => o.teacherId === 't-ana');
        expect(ana?.facts?.[0] ?? ana).toMatchObject({ status: 'meeting' });
    });

    test('R44 R41 in the pop-up, someone in a meeting for the whole gap could not go in, the fact saying "meeting"', () => {
        const cara = [{ id: 'm3', teacherId: 't-cara', name: 'Training', key: 'k2', repeats: 'weekly', weekday: 1, start: '13:00', end: '14:00' }];
        const before = couldGoIn(center([]), MONDAY, 'r-pre', '13:00', '14:00').find((o) => o.teacherId === 't-cara');
        expect(before).toMatchObject({ can: true });
        const then = couldGoIn(center(cara), MONDAY, 'r-pre', '13:00', '14:00').find((o) => o.teacherId === 't-cara');
        expect(then).toMatchObject({ can: false, fact: { kind: 'meeting' } });
    });

    test('R44 R41 SHOW-294 in a meeting for part of the gap, they could go in only for the rest of it, as with a break', () => {
        const half = [{ id: 'm3', teacherId: 't-cara', name: 'Training', key: 'k2', repeats: 'weekly', weekday: 1, start: '13:00', end: '13:30' }];
        const cara = couldGoIn(center(half), MONDAY, 'r-pre', '13:00', '14:00').find((o) => o.teacherId === 't-cara');
        expect(cara).toMatchObject({ can: true, whole: false, gives: [{ start: '13:30', end: '14:00' }] });
    });

    test('R44 R12 a teacher no longer active is in no meeting, and a meeting alone is no usual schedule to flag', () => {
        const gone = { teachers: smallCenter().teachers.map((t) => (t.id === 't-cara' ? { ...t, active: false } : t)), usualBlocks: smallCenter().usualBlocks.filter((b) => b.teacherId !== 't-cara') };
        const once = [{ id: 'm3', teacherId: 't-cara', name: 'Training', key: 'k2', repeats: 'weekly', weekday: 1, start: '10:00', end: '11:00' }];
        const plan = planDay(center(once, gone), MONDAY);
        expect(kinds(plan)).toEqual([]);
        expect(segmentsOf(plan, 't-cara').some((s) => s.place === 'meeting')).toBe(false);
    });

    test('R44 times that cannot be used, a day missing, or a teacher not on the list are flagged, naming the meeting (R11, R12, R1)', () => {
        const bad = [
            { id: 'm4', teacherId: 't-ana', name: 'A', key: 'k4', repeats: 'weekly', weekday: 1, start: '13:02', end: '14:00' },
            { id: 'm5', teacherId: 't-ben', name: 'B', key: 'k5', repeats: 'weekly', start: '13:00', end: '14:00' },
            { id: 'm6', teacherId: 't-gone', name: 'C', key: 'k6', repeats: 'weekly', weekday: 1, start: '13:00', end: '14:00' }
        ];
        const plan = planDay(center(bad), MONDAY);
        expect(plan.problems).toEqual(expect.arrayContaining([
            expect.objectContaining({ rule: 'R11', kind: 'notOnFiveMinutes', recordKind: 'meeting', recordId: 'm4' }),
            expect.objectContaining({ recordKind: 'meeting', recordId: 'm5' }),
            expect.objectContaining({ rule: 'R12', kind: 'unknownTeacher', recordKind: 'meeting', recordId: 'm6' })
        ]));
        expect(problemSubjects(plan.problems.find((p) => p.recordId === 'm4'), center(bad)).teacherIds).toEqual(['t-ana']);
        expect(at(plan, 't-ana', '13:00')).toMatchObject({ place: 'room' });
    });
});

describe('R44 R45 a meeting in certain weeks of the cycle', () => {
    // A cycle of 2 weeks, Mon, Dec 7 in week 1 and Mon, Dec 14 in week 2.
    const cycle = { cycleWeeks: 2, weekMarks: [{ date: '2026-12-07', week: 1 }] };
    const inWeeks = (weeks) => [{ ...weekly[0], weeks }];
    const withCycle = (meetings, more = cycle) => { const data = center(meetings); return { ...data, center: { ...data.center, ...more } }; };

    test('R44 R45 a weekly meeting in week 2 only is on week 2\'s Mondays, not week 1\'s; every week when it names none', () => {
        expect(at(planDay(withCycle(inWeeks([2])), MONDAY), 't-ana', '13:00')).toMatchObject({ place: 'room' });
        expect(at(planDay(withCycle(inWeeks('2')), NEXT_MONDAY), 't-ana', '13:00')).toMatchObject({ place: 'meeting', meetingId: 'm1' });
        expect(at(planDay(withCycle(inWeeks([])), MONDAY), 't-ana', '13:00')).toMatchObject({ place: 'meeting' });
        // While the center repeats every week, its weeks aren't read.
        expect(at(planDay(withCycle(inWeeks([2]), { cycleWeeks: 1 }), MONDAY), 't-ana', '13:00')).toMatchObject({ place: 'meeting' });
    });

    test('R44 R45 a week the cycle doesn\'t have is flagged on the meeting, which then counts on no day', () => {
        const plan = planDay(withCycle(inWeeks([3])), MONDAY);
        expect(plan.problems).toEqual(expect.arrayContaining([expect.objectContaining({ rule: 'R45', kind: 'badWeeks', recordKind: 'meeting', recordId: 'm1' })]));
        expect(at(plan, 't-ana', '13:00')).toMatchObject({ place: 'room' });
    });
});
