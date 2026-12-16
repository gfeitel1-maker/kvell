import { planDay, coverOptions, absentAllDay, standInOptions } from 'kvell-test/testRules';
import { smallCenter, programCenter, MONDAY, TUESDAY, SATURDAY } from 'kvell-test/testCenters';

// R39 (D174): an absence with only one of its two times counts as the whole shift its one time falls
// in, never the teacher's other shift, and is said so the admin confirms or fixes the times. Every name
// is invented. Avery Example works two shifts on Mondays: 7:00 to 12:00 in Toddlers (a break from 10:00
// to 10:15 inside it), and 15:00 to 18:00 in Pre-K. Ana and Dov keep both rooms staffed all day.
function twoShifts(absences, extra = {}) {
    const data = smallCenter();
    return {
        ...data,
        teachers: [...data.teachers, { id: 't-avery', name: 'Avery Example', role: 'assistant', active: true }],
        usualBlocks: [
            ...data.usualBlocks,
            { id: 'av1', teacherId: 't-avery', kind: 'room', roomId: 'r-tod', weekday: 1, start: '07:00', end: '12:00' },
            { id: 'av2', teacherId: 't-avery', kind: 'break', weekday: 1, start: '10:00', end: '10:15' },
            { id: 'av3', teacherId: 't-avery', kind: 'room', roomId: 'r-pre', weekday: 1, start: '15:00', end: '18:00' },
            // Availability places nobody (R37), so it is no shift.
            { id: 'av4', teacherId: 't-avery', kind: 'available', weekday: 1, start: '12:30', end: '14:30' }
        ],
        absences: absences.map((a, i) => ({ id: `a${i + 1}`, teacherId: 't-avery', date: MONDAY, start: null, end: null, ...a })),
        ...extra
    };
}
const absentTimes = (plan) => plan.teachers.find((t) => t.teacherId === 't-avery').segments.filter((s) => s.place === 'absent').map((s) => [s.start, s.end]);
const plan = (p) => p.teachers.find((t) => t.teacherId === 't-avery').segments;
const said = (plan) => plan.problems.filter((p) => p.kind === 'oneTimeAbsence');

describe('R39 an absence with only one of its two times counts as one whole shift (D174)', () => {
    test('R39 a start alone inside a shift counts that whole shift, never the other one', () => {
        const plan = planDay(twoShifts([{ start: '09:00' }]), MONDAY);
        expect(absentTimes(plan)).toEqual([['07:00', '12:00']]);
        expect(said(plan)).toEqual([{ rule: 'R39', kind: 'oneTimeAbsence', teacherId: 't-avery', recordId: 'a1', given: 'start', shift: true, cover: false, start: '07:00', end: '12:00' }]);
        expect(plan.teachers.find((t) => t.teacherId === 't-avery').segments).toContainEqual({ place: 'room', roomId: 'r-pre', start: '15:00', end: '18:00' });
    });

    test('R39 an end alone inside a shift counts that whole shift, never the other one', () => {
        const plan = planDay(twoShifts([{ end: '16:00' }]), MONDAY);
        expect(absentTimes(plan)).toEqual([['15:00', '18:00']]);
        expect(said(plan)).toEqual([{ rule: 'R39', kind: 'oneTimeAbsence', teacherId: 't-avery', recordId: 'a1', given: 'end', shift: true, cover: false, start: '15:00', end: '18:00' }]);
    });

    test('R39 a shift is the usual blocks that place the teacher, joined where they meet: a break inside it is part of it; availability is not', () => {
        // 12:45 is inside availability (12:30 to 14:30), which is no shift: from 12:45 takes the next shift.
        expect(absentTimes(planDay(twoShifts([{ start: '12:45' }]), MONDAY))).toEqual([['15:00', '18:00']]);
        // A start inside the break is in the morning shift, the break with it.
        expect(absentTimes(planDay(twoShifts([{ start: '10:05' }]), MONDAY))).toEqual([['07:00', '12:00']]);
        // Two blocks that meet are one shift: 7:00 to 12:00 and 12:00 to 13:00 make 7:00 to 13:00.
        const meeting = twoShifts([{ end: '08:00' }]);
        meeting.usualBlocks.push({ id: 'av5', teacherId: 't-avery', kind: 'onShift', weekday: 1, start: '12:00', end: '13:00' });
        expect(absentTimes(planDay(meeting, MONDAY))).toEqual([['07:00', '13:00']]);
    });

    test('R39 a time exactly on a shift\'s edge: a start at its end or an end at its start belongs to the other side', () => {
        // From 12:00, when the morning shift ends: the afternoon shift.
        expect(absentTimes(planDay(twoShifts([{ start: '12:00' }]), MONDAY))).toEqual([['15:00', '18:00']]);
        // From 7:00, when the morning shift starts: the morning shift.
        expect(absentTimes(planDay(twoShifts([{ start: '07:00' }]), MONDAY))).toEqual([['07:00', '12:00']]);
        // Until 15:00, when the afternoon shift starts: the morning shift.
        expect(absentTimes(planDay(twoShifts([{ end: '15:00' }]), MONDAY))).toEqual([['07:00', '12:00']]);
        // Until 12:00, when the morning shift ends: the morning shift.
        expect(absentTimes(planDay(twoShifts([{ end: '12:00' }]), MONDAY))).toEqual([['07:00', '12:00']]);
    });

    test('R39 a time between shifts: a start takes the next shift, an end the one before', () => {
        expect(absentTimes(planDay(twoShifts([{ start: '13:00' }]), MONDAY))).toEqual([['15:00', '18:00']]);
        expect(absentTimes(planDay(twoShifts([{ end: '13:00' }]), MONDAY))).toEqual([['07:00', '12:00']]);
        expect(absentTimes(planDay(twoShifts([{ start: '06:00' }]), MONDAY))).toEqual([['07:00', '12:00']]);
    });

    test('R39 with no shift that way, it runs from a start to the day\'s end, or from the day\'s start to an end, and says it took no shift', () => {
        const late = planDay(twoShifts([{ start: '18:30' }]), MONDAY);
        expect(said(late)).toEqual([{ rule: 'R39', kind: 'oneTimeAbsence', teacherId: 't-avery', recordId: 'a1', given: 'start', shift: false, cover: false, start: '18:30', end: '24:00' }]);
        // Drawn as an absence to the day's end (as a whole-day one runs midnight to midnight); nothing of theirs is in it.
        expect(absentTimes(late)).toEqual([['18:30', '24:00']]);
        expect(plan(late).filter((s) => s.place === 'room').map((s) => s.start)).toEqual(['07:00', '10:15', '15:00']);
        const early = planDay(twoShifts([{ end: '06:30' }]), MONDAY);
        expect(said(early)[0]).toMatchObject({ given: 'end', shift: false, start: '00:00', end: '06:30' });
    });

    test('R39 a teacher with no usual block or cover that day has no shift: the absence runs to the day\'s end or from its start; a cover not holding the time is no shift, and one in the absence is said (R3)', () => {
        const none = planDay(twoShifts([{ start: '09:00', date: TUESDAY }]), TUESDAY);
        expect(said(none)).toEqual([{ rule: 'R39', kind: 'oneTimeAbsence', teacherId: 't-avery', recordId: 'a1', given: 'start', shift: false, cover: false, start: '09:00', end: '24:00' }]);
        const data = twoShifts([{ start: '09:00', date: TUESDAY }], {
            covers: [{ id: 'c1', teacherId: 't-avery', roomId: 'r-tod', date: TUESDAY, start: '10:00', end: '11:00' }]
        });
        const plan = planDay(data, TUESDAY);
        // The 10:00 to 11:00 cover doesn't hold 9:00, so it is not the shift counted: from 9:00 to the day's end.
        expect(said(plan)).toEqual([{ rule: 'R39', kind: 'oneTimeAbsence', teacherId: 't-avery', recordId: 'a1', given: 'start', shift: false, cover: false, start: '09:00', end: '24:00' }]);
        expect(plan.problems).toContainEqual({ rule: 'R3', kind: 'coverDuringAbsence', teacherId: 't-avery', coverId: 'c1' });
    });

    test('R39 R3 coverage: the shift counted is out of the room (the room short then), the other shift stays in it', () => {
        // Without Ana, Toddlers (8 children, 1 to 4) has Ben all day and Avery in the morning: short only
        // after Avery's morning shift. Avery out 7:00 to 12:00 leaves it short from 7:00 too.
        const without = (absences) => {
            const data = twoShifts(absences);
            data.usualBlocks = data.usualBlocks.filter((b) => b.id !== 'b1');
            return planDay(data, MONDAY).rooms.find((r) => r.roomId === 'r-tod').under;
        };
        expect(without([]).some((u) => u.start === '07:00')).toBe(false);
        expect(without([{ start: '09:00' }])[0]).toEqual({ short: 1, start: '07:00', end: '12:30' });
        // The afternoon shift is in Pre-K either way: one absence never takes it out of there.
        expect(without([{ start: '09:00' }]).slice(1)).toEqual(without([]).filter((u) => u.start >= '12:30'));
    });

    test('R39 R37 cover options: the teacher is out only for the shift counted, so can be asked for the other', () => {
        const data = twoShifts([{ start: '09:00' }]);
        // Asked for 15:00 to 16:00 in Toddlers: Avery is in Pre-K then, so "away", never "absent".
        const status = (placeId, start, end) => coverOptions(data, MONDAY, placeId, start, end).find((o) => o.teacherId === 't-avery').facts.map((f) => f.status);
        expect(status('r-tod', '15:00', '16:00')).not.toContain('absent');
        expect(status('r-pre', '08:00', '09:00')).toEqual(['absent']);
    });

    test('R39 R38 an absence with one time is not a whole day: no stand-in, and the teacher may stand in for someone else in their other shift', () => {
        const data = twoShifts([{ start: '09:00' }, { teacherId: 't-ben' }]);
        expect(absentAllDay(data, MONDAY, 't-avery')).toBe(false);
        expect(standInOptions(data, MONDAY, 't-ben').options.some((o) => o.teacherId === 't-avery')).toBe(true);
    });

    test('R39 R5 R2 an inactive teacher\'s absence counts for nothing and is not said; on a closed day nothing is counted or said', () => {
        const inactive = twoShifts([{ start: '09:00' }]);
        inactive.teachers = inactive.teachers.map((t) => (t.id === 't-avery' ? { ...t, active: false } : t));
        expect(said(planDay(inactive, MONDAY))).toEqual([]);
        const closed = twoShifts([{ start: '09:00' }]);
        closed.center = { ...closed.center, specialDays: [{ id: 's', date: MONDAY, closed: true }] };
        expect(said(planDay(closed, MONDAY))).toEqual([]);
    });

    test('R39 R4 a teacher no usual block places that day has their covers as shifts: a substitute covering 7:30 to 12:00 from 9:00 is out 7:30 to 12:00, not to the day\'s end', () => {
        const data = twoShifts([{ start: '09:00', date: TUESDAY }], {
            covers: [{ id: 'c1', teacherId: 't-avery', roomId: 'r-tod', date: TUESDAY, start: '07:30', end: '12:00' }]
        });
        const plan = planDay(data, TUESDAY);
        expect(said(plan)).toEqual([{ rule: 'R39', kind: 'oneTimeAbsence', teacherId: 't-avery', recordId: 'a1', given: 'start', shift: true, cover: true, start: '07:30', end: '12:00' }]);
        expect(absentTimes(plan)).toEqual([['07:30', '12:00']]);
    });

    test('R39 R4 with no usual block that day, only the cover holding the time counts, alone: covers assigned later never move the absence', () => {
        const sub = (covers) =>
            planDay(
                twoShifts([{ start: '09:00', date: TUESDAY }], {
                    covers: covers.map(([start, end], i) => ({ id: `c${i + 1}`, teacherId: 't-avery', roomId: 'r-tod', date: TUESDAY, start, end }))
                }),
                TUESDAY
            );
        const counted = (plan) => [said(plan)[0].start, said(plan)[0].end, said(plan)[0].shift];
        // Covering 7:30 to 12:00: a 12:00 to 13:00 cover assigned after the absence is not joined to it.
        expect(counted(sub([['07:30', '12:00']]))).toEqual(['07:30', '12:00', true]);
        expect(counted(sub([['07:30', '12:00'], ['12:00', '13:00']]))).toEqual(['07:30', '12:00', true]);
        // Covering only 13:00 to 15:00: 9:00 is in no cover, so it runs to the day's end, never taking the next
        // cover; a 10:00 to 11:00 cover assigned after it doesn't become the shift counted either.
        expect(counted(sub([['13:00', '15:00']]))).toEqual(['09:00', '24:00', false]);
        expect(counted(sub([['13:00', '15:00'], ['10:00', '11:00']]))).toEqual(['09:00', '24:00', false]);
        // An end alone takes only the cover it falls in too.
        const ending = twoShifts([{ end: '14:00', date: TUESDAY }], { covers: [{ id: 'c1', teacherId: 't-avery', roomId: 'r-tod', date: TUESDAY, start: '13:00', end: '15:00' }, { id: 'c2', teacherId: 't-avery', roomId: 'r-tod', date: TUESDAY, start: '07:30', end: '12:00' }] });
        expect(said(planDay(ending, TUESDAY))[0]).toMatchObject({ shift: true, start: '13:00', end: '15:00' });
    });

    test('R39 R4 a substitute: covers that overlap and all hold the time count joined, so a later one never shrinks what was counted; a later cover holding the time is counted', () => {
        const sub = (covers) =>
            said(
                planDay(
                    twoShifts([{ start: '09:00', date: TUESDAY }], {
                        covers: covers.map(([start, end], i) => ({ id: `c${i + 1}`, teacherId: 't-avery', roomId: i % 2 ? 'r-pre' : 'r-tod', date: TUESDAY, start, end }))
                    }),
                    TUESDAY
                )
            )[0];
        // Covering 7:30 to 12:00; a later 8:00 to 10:00 cover also holds 9:00: still 7:30 to 12:00, never 8:00 to 10:00.
        expect(sub([['07:30', '12:00'], ['08:00', '10:00']])).toMatchObject({ shift: true, cover: true, start: '07:30', end: '12:00' });
        // A later 7:00 to 9:30 cover holding 9:00 never cuts it to itself: joined, 7:00 to 12:00.
        expect(sub([['07:30', '12:00'], ['07:00', '09:30']])).toMatchObject({ shift: true, cover: true, start: '07:00', end: '12:00' });
        // A later 8:30 to 13:00 cover holding 9:00 widens it, joined: 7:30 to 13:00.
        expect(sub([['07:30', '12:00'], ['08:30', '13:00']])).toMatchObject({ shift: true, cover: true, start: '07:30', end: '13:00' });
        // Covering only 13:00 to 15:00, from 9:00 runs to the day's end; a later 8:00 to 10:00 cover holding 9:00 is
        // where Assign cover already showed them absent, and is then the stretch counted.
        expect(sub([['13:00', '15:00']])).toMatchObject({ shift: false, cover: false, start: '09:00', end: '24:00' });
        expect(sub([['13:00', '15:00'], ['08:00', '10:00']])).toMatchObject({ shift: true, cover: true, start: '08:00', end: '10:00' });
    });

    test('R39 R4 R38 a substitute standing in for someone is counted by those covers, as any cover', () => {
        const data = twoShifts([{ start: '09:00' }, { teacherId: 't-ben' }], {
            covers: [{ id: 'c1', teacherId: 't-avery', roomId: 'r-tod', date: MONDAY, start: '07:00', end: '18:00', standsInFor: 't-ben' }]
        });
        data.usualBlocks = data.usualBlocks.filter((b) => b.teacherId !== 't-avery');
        expect(said(planDay(data, MONDAY))).toEqual([{ rule: 'R39', kind: 'oneTimeAbsence', teacherId: 't-avery', recordId: 'a1', given: 'start', shift: true, cover: true, start: '07:00', end: '18:00' }]);
    });

    test('R39 R4 R12 a teacher whose usual blocks are all cut away that day is counted by their covers, as a substitute', () => {
        // Avery's only block is Pre-K 15:00 to 18:00, and Pre-K is shut that day; she covers Toddlers 7:30 to 12:00.
        const data = twoShifts([{ start: '09:00' }], {
            covers: [{ id: 'c1', teacherId: 't-avery', roomId: 'r-tod', date: MONDAY, start: '07:30', end: '12:00' }]
        });
        data.usualBlocks = data.usualBlocks.filter((b) => b.teacherId !== 't-avery' || b.id === 'av3');
        data.center = { ...data.center, specialDays: [{ id: 's', date: MONDAY, label: 'Pre-K shut', closed: true, roomIds: ['r-pre'] }] };
        expect(said(planDay(data, MONDAY))[0]).toMatchObject({ shift: true, cover: true, start: '07:30', end: '12:00' });
    });

    test('R39 R4 with usual blocks that day, a cover never changes the shifts: one assigned after the absence never grows it or joins the two shifts', () => {
        const cover = (start, end, extra = {}) => ({ covers: [{ id: 'c1', teacherId: 't-avery', roomId: 'r-pre', date: MONDAY, start, end, ...extra }] });
        // Avery, out 7:00 to 12:00 from 9:00, is offered for 12:00 to 13:00 and chosen: still out 7:00 to 12:00, in Pre-K 12:00 to 13:00.
        expect(coverOptions(twoShifts([{ start: '09:00' }]), MONDAY, 'r-pre', '12:00', '13:00').find((o) => o.teacherId === 't-avery').facts.map((f) => f.status)).not.toContain('absent');
        const after = planDay(twoShifts([{ start: '09:00' }], cover('12:00', '13:00')), MONDAY);
        expect([said(after)[0], absentTimes(after)]).toEqual([expect.objectContaining({ start: '07:00', end: '12:00' }), [['07:00', '12:00']]]);
        expect(plan(after)).toContainEqual(expect.objectContaining({ place: 'room', roomId: 'r-pre', start: '12:00', end: '13:00' }));
        // A cover 12:00 to 15:00 filling the gap never joins the two shifts: from 9:00 is still the morning.
        const gap = planDay(twoShifts([{ start: '09:00' }], cover('12:00', '15:00')), MONDAY);
        expect(said(gap)[0]).toMatchObject({ shift: true, start: '07:00', end: '12:00' });
        expect(plan(gap)).toContainEqual(expect.objectContaining({ place: 'room', roomId: 'r-pre', start: '15:00', end: '18:00' }));
        // Nor do a stand-in's covers in someone else's place (R38).
        const standing = twoShifts([{ start: '09:00' }, { teacherId: 't-ben' }], cover('12:00', '15:00', { roomId: 'r-tod', standsInFor: 't-ben' }));
        expect(absentTimes(planDay(standing, MONDAY))).toEqual([['07:00', '12:00']]);
    });

    test('R39 R30 R2 on a closed day a special program\'s cover is the teacher\'s shift; with none, nothing is counted or said', () => {
        // Saturday is closed; the family gym runs 9:00 to 12:00, and Avery covers it.
        const gym = (covers) =>
            programCenter({
                teachers: [...smallCenter().teachers, { id: 't-avery', name: 'Avery Example', role: 'assistant', active: true }],
                absences: [{ id: 'a1', teacherId: 't-avery', date: SATURDAY, start: '10:00', end: null }],
                covers
            });
        const covered = planDay(gym([{ id: 'c1', teacherId: 't-avery', programId: 'p-gym', date: SATURDAY, start: '09:00', end: '12:00' }]), SATURDAY);
        expect(said(covered)).toEqual([{ rule: 'R39', kind: 'oneTimeAbsence', teacherId: 't-avery', recordId: 'a1', given: 'start', shift: true, cover: true, start: '09:00', end: '12:00' }]);
        expect(said(planDay(gym([]), SATURDAY))).toEqual([]);
    });

    test('R39 R2a R12 a shift is cut to a special day\'s hours, and a block in a room closed or inactive that day is no shift', () => {
        // Closing at 17:00: the afternoon shift is 15:00 to 17:00.
        const short = twoShifts([{ start: '16:00' }]);
        short.center = { ...short.center, specialDays: [{ id: 's', date: MONDAY, label: 'Early close', closed: false, closeTime: '17:00' }] };
        expect(said(planDay(short, MONDAY))[0]).toMatchObject({ shift: true, start: '15:00', end: '17:00' });
        // Pre-K closed that day: the afternoon block is no shift, so from 13:00 there is none after it.
        const shut = twoShifts([{ start: '13:00' }]);
        shut.center = { ...shut.center, specialDays: [{ id: 's', date: MONDAY, label: 'Pre-K shut', closed: true, roomIds: ['r-pre'] }] };
        expect(said(planDay(shut, MONDAY))[0]).toMatchObject({ shift: false, start: '13:00', end: '24:00' });
        // Pre-K inactive: likewise.
        const gone = twoShifts([{ start: '13:00' }]);
        gone.rooms = gone.rooms.map((r) => (r.id === 'r-pre' ? { ...r, active: false } : r));
        expect(said(planDay(gone, MONDAY))[0]).toMatchObject({ shift: false, start: '13:00', end: '24:00' });
    });

    test('R39 R38 a stand-in option out for part of the day is out for the shift its one-time absence counts', () => {
        const data = twoShifts([{ start: '09:00' }, { teacherId: 't-ben' }]);
        expect(standInOptions(data, MONDAY, 't-ben').options.find((o) => o.teacherId === 't-avery').out).toEqual([{ start: '07:00', end: '12:00' }]);
    });

    test('R39 R11 a start at midnight at the day\'s end, or an end at midnight at its start, is no time to begin or end an absence', () => {
        for (const times of [{ start: '24:00' }, { end: '00:00' }]) {
            const plan = planDay(twoShifts([times]), MONDAY);
            expect([said(plan), plan.problems.filter((p) => p.recordId === 'a1').map((p) => [p.rule, p.kind])]).toEqual([[], [['R11', 'notATime']]]);
        }
    });
});
