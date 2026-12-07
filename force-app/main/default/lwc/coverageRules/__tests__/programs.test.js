import { planDay, coverOptions, programDayDates, programDayOccurs } from 'c/coverageRules';
import { roundUp } from 'c/kvellRoundUp';
import { programLine, daySummary, problemStretches, problemWords } from 'c/kvellGrid';
import { placeName, placesById, sortPlaces } from 'c/coveragePlaces';

import { programCenter as center, smallCenter, MONDAY, TUESDAY, NEXT_MONDAY, SATURDAY } from '../../../../../../preview/testCenters';

const entry = (plan, id) => plan.rooms.find((r) => r.roomId === id);
const kinds = (plan) => plan.problems.map((p) => p.kind);
const segments = (plan, id) => plan.teachers.find((t) => t.teacherId === id).segments;
const cover = (id, teacherId, place, date, start, end) => ({ id, teacherId, ...place, date, start, end });
const withProgram = (changes) => {
    const data = center();
    return { ...data, programs: data.programs.map((p) => (p.id === 'p-club' ? { ...p, ...changes } : p)) };
};

describe('special programs placed on days (D106)', () => {
    test('R27 a program placed on a date is one more entry after the rooms, with its name, place, hours and need', () => {
        const plan = planDay(center(), MONDAY);
        expect(plan.rooms.map((r) => [r.roomId, r.kind])).toEqual([['r-pre', 'room'], ['r-tod', 'room'], ['p-club', 'program']]);
        const club = entry(plan, 'p-club');
        expect(club).toMatchObject({
            roomId: 'p-club', kind: 'program', programId: 'p-club', programDayId: 'pd-club', name: 'After-School Club', place: 'Pre-K',
            hours: { open: '15:30', close: '18:00' }, children: 12, staffNeeded: null, ageGroupId: 'pre'
        });
        expect(club.required).toEqual([
            { need: 0, start: '00:00', end: '15:30' },
            { need: 2, start: '15:30', end: '18:00' },
            { need: 0, start: '18:00', end: '24:00' }
        ]);
        expect(club.under).toEqual([{ short: 2, start: '15:30', end: '18:00' }]);
        expect(planDay(center(), TUESDAY).rooms.some((r) => r.kind === 'program')).toBe(false);
        expect(planDay(center(), MONDAY).rooms.filter((r) => r.kind === 'program').map((r) => r.programId)).toEqual(['p-club']);
    });

    test('R27 a program day repeats weekly to its last date, except a day taken off, and uses its own hours when it has them', () => {
        const data = center();
        expect(programDayDates(data.programDays[0], '2026-12-01', '2026-12-31')).toEqual([SATURDAY, '2026-12-19']);
        expect(programDayOccurs(data.programDays[0], '2026-12-26')).toBe(false);
        const skipped = { ...data, programDays: [{ ...data.programDays[0], skippedDates: ['2026-12-19'], start: '10:00' }, data.programDays[1]] };
        expect(planDay(skipped, '2026-12-19').rooms.filter((r) => r.kind === 'program')).toEqual([]);
        expect(entry(planDay(skipped, SATURDAY), 'p-gym').hours).toEqual({ open: '10:00', close: '12:00' });
    });

    test('R27 screens name a program where they name a room, sort it after the rooms, and say it in one plain line', () => {
        const data = center();
        expect(placeName(data, 'p-gym')).toBe('Saturday Family Gym');
        expect(placeName(data, 'r-tod')).toBe('Toddlers');
        expect(placeName(data, 'gone')).toBe('(no name)');
        expect(placesById(data).get('p-club')).toMatchObject({ kind: 'program', name: 'After-School Club', place: 'Pre-K', ageGroupIds: ['pre'], childCount: 12 });
        expect(sortPlaces([...placesById(data).values()]).at(-1).kind).toBe('program');
        expect(programLine(data, 'p-gym')).toBe('Saturday Family Gym · Gym · 9:00 AM to 12:00 PM · needs 2');
        expect(programLine(data, 'p-club', { start: '16:00', end: '18:00' })).toBe('After-School Club · Pre-K · 4:00 PM to 6:00 PM · Pre-K, 12 children');
        expect(programLine(data, 'gone')).toBe('(no name)');
    });

    test('R27 an inactive program runs nowhere, and nothing is flagged for it', () => {
        const plan = planDay(withProgram({ active: false }), MONDAY);
        expect(entry(plan, 'p-club')).toBeUndefined();
        expect(plan.problems).toEqual([]);
    });

    test('R28 a program needs the staff it says, or its age group ratio for its children, only during its hours', () => {
        const gym = entry(planDay(center(), SATURDAY), 'p-gym');
        expect(gym.required.filter((r) => r.need > 0)).toEqual([{ need: 2, start: '09:00', end: '12:00' }]);
        expect(gym).toMatchObject({ staffNeeded: 2, ageGroupId: null, place: 'Gym' });
        const fewer = entry(planDay(withProgram({ childCount: 7 }), MONDAY), 'p-club');
        expect(fewer.required.filter((r) => r.need > 0)).toEqual([{ need: 1, start: '15:30', end: '18:00' }]);
    });

    test('R28 a program naming both a staff count and an age group, or neither, needs "?" and is shown', () => {
        for (const changes of [{ staffNeeded: 3 }, { ageGroupId: null }]) {
            const plan = planDay(withProgram(changes), MONDAY);
            expect(entry(plan, 'p-club').required.find((r) => r.start === '15:30').need).toBeNull();
            expect(entry(plan, 'p-club').under).toEqual([]);
            expect(plan.problems).toEqual([{ rule: 'R28', kind: 'unclearNeed', recordKind: 'program', recordId: 'p-club', programId: 'p-club' }]);
        }
    });

    test('R28 a missing age group, an unusable ratio or a child count that is not a whole number leaves the need unknown and is shown', () => {
        expect(kinds(planDay(withProgram({ ageGroupId: 'gone' }), MONDAY))).toEqual(['missingAgeGroup']);
        expect(kinds(planDay(withProgram({ childCount: -2 }), MONDAY))).toEqual(['badCount']);
        const data = withProgram({});
        const bad = { ...data, ageGroups: data.ageGroups.map((g) => (g.id === 'pre' ? { ...g, childrenPerTeacher: 0 } : g)), rooms: data.rooms.filter((r) => r.id !== 'r-pre') };
        expect(kinds(planDay(bad, MONDAY))).toContain('invalidRatio');
        expect(entry(planDay(withProgram({ childCount: -2 }), MONDAY), 'p-club').children).toBeNull();
    });

    test.each([
        // [what the program says, why its need is unknown]
        [{}, null],
        [{ staffNeeded: 3 }, 'unclearNeed'],
        [{ ageGroupId: null }, 'unclearNeed'],
        [{ ageGroupId: null, staffNeeded: -1 }, 'badStaffCount'],
        [{ ageGroupId: 'gone' }, 'missingAgeGroup'],
        [{ childCount: -2 }, 'badCount'],
        [{ ageGroupId: 'zero' }, 'invalidRatio'],
        [{ ageGroupId: 'endless' }, 'invalidRatio']
    ])('R28 a program saying %j carries why its need is unknown: %s', (changes, why) => {
        const data = withProgram(changes);
        const odd = { ...data, ageGroups: [...data.ageGroups, { id: 'zero', name: 'Zero', childrenPerTeacher: 0 }, { id: 'endless', name: 'Endless', childrenPerTeacher: Infinity }] };
        expect(entry(planDay(odd, MONDAY), 'p-club').needUnknown).toBe(why);
    });

    test('R6 R12 a room carries why its need is unknown: the child count first, then no age group, one missing, or an unusable ratio', () => {
        const room = (changes, groups) => {
            const data = smallCenter();
            const ageGroups = groups ? groups(data.ageGroups) : data.ageGroups;
            return entry(planDay({ ...data, ageGroups, rooms: data.rooms.map((r) => (r.id === 'r-pre' ? { ...r, ...changes } : r)) }, MONDAY), 'r-pre').needUnknown;
        };
        expect([
            room({}),
            room({ childCount: -1 }),
            room({ childCount: -1, ageGroupIds: [] }),
            room({ ageGroupIds: [] }),
            room({ ageGroupIds: ['gone'] }),
            room({}, (groups) => groups.map((g) => ({ ...g, childrenPerTeacher: 0 }))),
            room({}, (groups) => groups.map((g) => ({ ...g, childrenPerTeacher: Infinity })))
        ]).toEqual([null, 'badCount', 'badCount', 'noAgeGroup', 'missingAgeGroup', 'invalidRatio', 'invalidRatio']);
    });

    test('R28 a program counted in staff has no child count (null), and its unknown need is said as the staff it needs', () => {
        expect(entry(planDay(center(), SATURDAY), 'p-gym').children).toBeNull();
        const unclear = planDay(withProgram({ staffNeeded: 3 }), MONDAY);
        const club = entry(unclear, 'p-club');
        expect(club.children).toBeNull();
        const [stretch] = problemStretches(club, { start: 15.5 * 60, end: 18 * 60 });
        expect(problemWords(stretch, club)).toBe("Need unknown: the staff it needs can't be worked out");
        const counted = entry(planDay(withProgram({ childCount: -2 }), MONDAY), 'p-club');
        expect(problemWords(problemStretches(counted, { start: 15.5 * 60, end: 18 * 60 })[0], counted)).toBe("Need unknown: the child count can't be worked out");
    });

    test('R33 the lead check never applies to a special program: no noLead, nothing counted or listed for leads, no lead lost by choosing one', () => {
        const leads = (overrides) => {
            const data = center(overrides);
            return { ...data, center: { ...data.center, leadRequired: true } };
        };
        // Cara (a float) alone in the club and Ana (a lead) covering the gym: neither program is ever without a lead.
        const data = leads({ covers: [cover('c1', 't-cara', { programId: 'p-club' }, MONDAY, '15:30', '18:00')] });
        const plan = planDay(data, MONDAY);
        expect(entry(plan, 'p-club').noLead).toEqual([]);
        expect(daySummary(plan).roomsNoLead).toBe(plan.rooms.filter((r) => r.kind === 'room' && r.noLead.length).length);
        const gym = planDay(leads({ covers: [cover('c2', 't-cara', { programId: 'p-gym' }, SATURDAY, '09:00', '12:00')] }), SATURDAY);
        expect(entry(gym, 'p-gym').noLead).toEqual([]);
        // Dov, Pre-K's lead, covering the club: choosing him for Toddlers then costs the club no lead.
        const dov = leads({ covers: [cover('c3', 't-dov', { programId: 'p-club' }, MONDAY, '15:30', '18:00')] });
        const option = coverOptions(dov, MONDAY, 'r-tod', '16:00', '17:00').find((o) => o.teacherId === 't-dov');
        expect(option.effects.filter((e) => e.roomId === 'p-club' && e.kind === 'noLead')).toEqual([]);
        // Today lists no program in "No lead at times", and Today's setup needs hold none for a program.
        const view = roundUp({ data, today: MONDAY });
        const rows = view.groups.flatMap((g) => g.rows);
        expect(rows.filter((r) => r.id === 'nolead').map((r) => r.detail).join()).not.toContain('After-School Club');
        expect(rows.some((r) => r.id === 'nolead-home-p-club')).toBe(false);
    });

    test('R29 covers to a program count toward it as room covers count toward a room, and take the teacher out of their room', () => {
        const data = center({ covers: [cover('c1', 't-ben', { programId: 'p-club' }, MONDAY, '15:30', '18:00')] });
        const plan = planDay(data, MONDAY);
        expect(entry(plan, 'p-club').staffing).toEqual([{ need: 2, have: 1, start: '15:30', end: '18:00' }]);
        expect(entry(plan, 'p-club').under).toEqual([{ short: 1, start: '15:30', end: '18:00' }]);
        expect(segments(plan, 't-ben')).toEqual([
            { place: 'room', roomId: 'r-tod', start: '07:00', end: '15:30' },
            { place: 'room', roomId: 'p-club', coverId: 'c1', start: '15:30', end: '18:00' }
        ]);
        // Toddlers (8 children, 4 per teacher) needs 2 and now has only Ana after 3:30.
        expect(entry(plan, 'r-tod').under).toEqual([{ short: 1, start: '15:30', end: '18:00' }]);
    });

    test('R29 Assign cover takes a program running that day as its place, with the same facts and effects', () => {
        const options = coverOptions(center(), MONDAY, 'p-club', '15:30', '18:00');
        const ben = options.find((o) => o.teacherId === 't-ben');
        expect(ben.facts).toEqual([{ status: 'inRoom', roomId: 'r-tod', start: '15:30', end: '18:00' }]);
        expect(ben.effects).toEqual([{ roomId: 'r-tod', kind: 'under', short: 1, start: '15:30', end: '18:00' }]);
        expect(() => coverOptions(center(), TUESDAY, 'p-club', '15:30', '18:00')).toThrow('Refused: noSuchRoom');
        const covered = center({ covers: [cover('c1', 't-cara', { programId: 'p-club' }, MONDAY, '15:30', '18:00')] });
        expect(coverOptions(covered, MONDAY, 'p-club', '15:30', '18:00').find((o) => o.teacherId === 't-cara').facts)
            .toEqual([{ status: 'inThisRoom', start: '15:30', end: '18:00' }]);
    });

    test('R29 a cover naming both a room and a program, or a program not running that day, staffs nothing and is shown; a spare one is not needed', () => {
        const data = center({
            covers: [
                cover('c1', 't-cara', { programId: 'p-club', roomId: 'r-pre' }, MONDAY, '15:30', '16:00'),
                cover('c2', 't-cara', { programId: 'p-gym' }, MONDAY, '16:00', '17:00')
            ]
        });
        const plan = planDay(data, MONDAY);
        expect(plan.problems).toEqual([
            { rule: 'R29', kind: 'programNotRunning', coverId: 'c2', programId: 'p-gym' },
            { rule: 'R29', kind: 'twoPlaces', recordKind: 'cover', recordId: 'c1' }
        ]);
        expect(entry(plan, 'p-club').staffing[0].have).toBe(0);
        const spare = center({
            programs: center().programs.map((p) => (p.id === 'p-club' ? { ...p, childCount: 5 } : p)),
            covers: [cover('c1', 't-cara', { programId: 'p-club' }, MONDAY, '15:30', '18:00'), cover('c2', 't-ben', { programId: 'p-club' }, MONDAY, '15:30', '18:00')]
        });
        expect(planDay(spare, MONDAY).problems).toEqual([{ rule: 'R13', kind: 'coverNotNeeded', coverId: 'c2', start: '15:30', end: '18:00' }]);
    });

    test('R29 Today\'s coverage counts a program that is short as it counts a room, after the rooms', () => {
        const view = roundUp({ data: center(), today: MONDAY });
        const coverage = view.groups.find((g) => g.key === 'coverage');
        expect(coverage.rows.map((r) => r.title)).toEqual(['After-School Club']);
        expect(view.roomsShort).toBe(1);
        const covered = center({ covers: [cover('c1', 't-cara', { programId: 'p-club' }, MONDAY, '15:30', '18:00'), cover('c2', 't-ben', { programId: 'p-club' }, MONDAY, '15:30', '18:00')] });
        // Ben leaves Toddlers short to cover the club: Toddlers is listed, the club no longer.
        expect(roundUp({ data: covered, today: MONDAY }).groups.find((g) => g.key === 'coverage').rows.map((r) => r.title)).toEqual(['Toddlers']);
    });

    test('R29 a program is never staffed by usual schedules: with no cover it has nobody', () => {
        const club = entry(planDay(center(), MONDAY), 'p-club');
        expect(club.staffing.every((s) => s.have === 0)).toBe(true);
    });

    test('R30 a program runs on a closed day: the center stays closed, the day holds only the programs, and its covers count', () => {
        const data = center({
            covers: [cover('c1', 't-ana', { programId: 'p-gym' }, SATURDAY, '09:00', '12:00'), cover('c2', 't-ben', { roomId: 'r-tod' }, SATURDAY, '09:00', '12:00')]
        });
        const plan = planDay(data, SATURDAY);
        expect(plan.closed).toBe(true);
        expect(plan.programsOnly).toBe(true);
        expect(plan.hours).toEqual({ open: '09:00', close: '12:00' });
        expect(plan.rooms.map((r) => r.roomId)).toEqual(['p-gym']);
        expect(entry(plan, 'p-gym').staffing).toEqual([{ need: 2, have: 1, start: '09:00', end: '12:00' }]);
        expect(plan.problems).toEqual([{ rule: 'R12', kind: 'coverOnClosedDay', coverId: 'c2' }]);
        expect(segments(plan, 't-ana')).toEqual([{ place: 'room', roomId: 'p-gym', coverId: 'c1', start: '09:00', end: '12:00' }]);
        expect(coverOptions(data, SATURDAY, 'p-gym', '09:00', '12:00').find((o) => o.teacherId === 't-ana').facts).toEqual([{ status: 'inThisRoom', start: '09:00', end: '12:00' }]);
    });

    test('R30 a closed day with no program running is as before: no programsOnly, the rooms closed', () => {
        const plan = planDay(center(), '2026-12-13');
        expect(plan.closed).toBe(true);
        expect(plan.programsOnly).toBeUndefined();
        expect(plan.hours).toBeNull();
        expect(plan.rooms.map((r) => [r.roomId, r.hours])).toEqual([['r-pre', null], ['r-tod', null]]);
        expect(planDay(smallCenter(), SATURDAY)).toEqual(planDay({ ...smallCenter(), programs: [], programDays: [] }, SATURDAY));
    });

    test('R30 a special day closing the center leaves a program on it running', () => {
        const data = center();
        const closedMonday = { ...data, center: { ...data.center, specialDays: [{ id: 's1', date: MONDAY, label: 'Staff day', closed: true }] } };
        const plan = planDay(closedMonday, MONDAY);
        expect([plan.closed, plan.programsOnly, plan.rooms.map((r) => r.roomId)]).toEqual([true, true, ['p-club']]);
    });

    test('R31 a program day naming no program, with times that cannot be used, a second day of one program, or a bad last date is shown', () => {
        const data = center();
        const odd = {
            ...data,
            programDays: [
                ...data.programDays,
                { id: 'pd-x', programId: 'gone', date: MONDAY },
                { id: 'pd-y', programId: 'p-club', date: MONDAY },
                { id: 'pd-z', programId: 'p-gym', date: MONDAY, start: '12:00', end: '11:00', repeatUntil: '2026-12-01' }
            ]
        };
        const plan = planDay(odd, MONDAY);
        expect(plan.problems).toEqual([
            { rule: 'R31', kind: 'duplicate', recordKind: 'programDay', recordId: 'pd-y', programId: 'p-club' },
            { rule: 'R31', kind: 'endNotAfterStart', recordKind: 'programDay', recordId: 'pd-z', programId: 'p-gym' },
            { rule: 'R31', kind: 'unknownProgram', recordKind: 'programDay', recordId: 'pd-x' },
            { rule: 'R31', kind: 'untilBeforeFrom', recordKind: 'programDay', recordId: 'pd-z' }
        ]);
        expect(plan.rooms.filter((r) => r.kind === 'program').map((r) => r.roomId)).toEqual(['p-club']);
    });

    test('R32 the day\'s hours widen to a program running before opening or after closing', () => {
        const plan = planDay(withProgram({ end: '19:30' }), MONDAY);
        expect(plan.hours).toEqual({ open: '07:00', close: '19:30' });
        expect(planDay(center(), NEXT_MONDAY).hours).toEqual({ open: '07:00', close: '18:00' });
    });
});
