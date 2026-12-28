/**
 * The example centers (D95): each is invented, each has the unevenness it was made for, each loads
 * by the same path a real org does, and the coverage rules run over every day of its week with the
 * results a center admin would expect. Also the scale test: the large center over a month.
 */
const { EXAMPLE_CENTERS, DEFAULT_CENTER, OLD_KEYS, centerKey, knownKey, exampleCenter } = require('../core/preview/centers');
const { demoExampleCenter } = require('../core/preview/centers/demo');
const { smallExampleCenter } = require('../core/preview/centers/small');
const { FIRST_NAMES, SURNAMES, personName } = require('../core/preview/centers/people');
const { FIRST, LAST, DEMO_DATE, shownDay, openDaysFrom, thirtyRoomFixture } = require('../core/preview/syntheticCenter');
const fs = require('fs');
const path = require('path');
const { demoTreeFiles, refOf } = require('../core/preview/demoRecords');
const { exampleLocations } = require('../core/preview/centers/locations');
const { recordsOfLocations } = require('../core/preview/previewCenter');
const { memoryDoor } = require('../core/door/memoryDoor');
const { asLoaded, withRefIds } = require('../core/preview/testRecords');
const { toCenterData } = require('../core/screens/lwc/kvellRecords/kvellRecords');
const { planDay, coverOptions, addDays } = require('../core/preview/testRules');

const KEYS = Object.keys(EXAMPLE_CENTERS);
const WEEK = [0, 1, 2, 3, 4, 5, 6].map((n) => addDays(DEMO_DATE, n)); // Monday to Sunday
const [MON, TUE, WED, THU, FRI] = WEEK;

const roomByName = (data, name) => data.rooms.find((r) => r.name === name).id;
/** Each room under that day, by name, as "start-end xshort" stretches. */
function underOn(data, date) {
    const out = {};
    for (const r of planDay(data, date).rooms) {
        if (r.under.length) out[r.kind === 'program' ? r.name : data.rooms.find((x) => x.id === r.roomId).name] = r.under.map((u) => `${u.start}-${u.end} x${u.short}`);
    }
    return out;
}
const kindsOn = (data, date) => [...new Set(planDay(data, date).problems.map((p) => p.kind))].sort();
const blocksOf = (data, teacherId) => data.usualBlocks.filter((b) => b.teacherId === teacherId);

describe('the example centers', () => {
    test('DATA-61 there are six, the demo (the 10-room school, D274) is the default, an old link to the small center opens it, and an unknown key falls back to it', () => {
        expect(KEYS).toEqual(['demo', 'split', 'large', 'messy', 'cycle', 'empty']);
        expect(DEFAULT_CENTER).toBe('demo');
        expect(EXAMPLE_CENTERS.demo.label).toBe('Demo center');
        // "Small center" is no longer a second entry in the picker: the small school is the demo.
        expect(Object.values(EXAMPLE_CENTERS).map((c) => c.label)).not.toContain('Small center');
        expect(centerKey('large')).toBe('large');
        expect(centerKey('small')).toBe('demo');
        expect(OLD_KEYS).toEqual({ small: 'demo' });
        expect([knownKey('small'), knownKey('demo'), knownKey('nope'), knownKey(undefined)]).toEqual(['demo', 'demo', null, null]);
        expect(centerKey('nope')).toBe('demo');
        expect(centerKey(undefined)).toBe('demo');
        expect(centerKey('toString')).toBe('demo');
        expect(exampleCenter('demo')).toEqual(demoExampleCenter());
        expect(exampleCenter()).toEqual(demoExampleCenter());
        expect(exampleCenter('small')).toEqual(demoExampleCenter());
        expect(exampleCenter().center.name).toBe('Demo Center (synthetic)');
        for (const key of KEYS) expect(EXAMPLE_CENTERS[key].label).toBeTruthy();
        // The 30-room fixture it replaced opens only by its own key, and never in the trial (TRIAL, cloudflare/trial).
        const app = fs.readFileSync(path.join(__dirname, '..', 'core/preview/app.js'), 'utf8');
        expect(app).toMatch(/!TRIAL && new URLSearchParams\(window\.location\.search\)\.get\('center'\) === 'thirty-rooms' \? thirtyRoomFixture\(SHOWN\)/);
        expect(app).toMatch(/new Option\(c\.label, k/);
        // Opened so, the picker names the fixture (never the demo), and its name says it is no demo.
        expect(app).toMatch(/=== 'thirty-rooms'\) select\.append\(new Option\('30-room test fixture', 'thirty-rooms', false, true\)\)/);
        expect(thirtyRoomFixture().center.name).toBe('Thirty-Room Fixture (synthetic)');
    });

    test.each(KEYS)('DATA-20 %s is invented: made-up names, unreachable addresses, marked synthetic', (key) => {
        const data = exampleCenter(key);
        const firsts = new Set([...FIRST_NAMES, ...FIRST]);
        const lasts = new Set([...SURNAMES, ...LAST]);
        for (const t of data.teachers) {
            const [first, last, ...rest] = t.name.split(' ');
            expect([t.name, firsts.has(first), lasts.has(last), rest]).toEqual([t.name, true, true, []]);
            if (t.email) expect(t.email).toMatch(/@example\.invalid$/);
        }
        expect(new Set(data.teachers.map((t) => t.name)).size).toBe(data.teachers.length);
        if (key !== 'empty') expect(data.center.name).toMatch(/\(synthetic\)$/);
        // The invented surnames aren't the demo center's, so the centers don't share people by accident.
        expect(SURNAMES.filter((s) => LAST.includes(s))).toEqual([]);
        expect(personName(0)).toBe('Ari Acornvale');
    });

    test('the same input gives the same center', () => {
        for (const key of KEYS) expect(exampleCenter(key)).toEqual(exampleCenter(key));
    });
});

describe('each center has the unevenness it was made for (D95)', () => {
    test('the demo is the small school (D273, D274): its rooms and usual weeks, with a substitute and an admin added', () => {
        const demo = exampleCenter('demo');
        const school = smallExampleCenter();
        expect(demo.rooms).toEqual(school.rooms);
        expect(demo.ageGroups).toEqual(school.ageGroups);
        expect(demo.teachers.slice(0, 25).map((t) => [t.id, t.name, t.role])).toEqual(school.teachers.map((t) => [t.id, t.name, t.role]));
        expect(demo.teachers.slice(25).map((t) => t.role)).toEqual(['substitute', 'admin']);
        expect(demo.usualBlocks.filter((b) => !b.id.startsWith('ub-s'))).toEqual(school.usualBlocks);
    });

    test('small (D273): 10 rooms (three infant rooms, two each of ones, twos and threes, one pre-K), 25 teachers, part-timers on mornings three days a week, floats covering lunches', () => {
        const data = smallExampleCenter();
        expect([data.rooms.length, data.teachers.length]).toEqual([10, 25]);
        const groupOf = (r) => data.ageGroups.find((g) => g.id === r.ageGroupIds[0]).name;
        const count = {};
        for (const r of data.rooms) count[groupOf(r)] = (count[groupOf(r)] ?? 0) + 1;
        expect(count).toEqual({ Infants: 3, Ones: 2, Twos: 2, Threes: 2, 'Pre-K': 1 });
        // Each age group its own ratio.
        expect(new Set(data.ageGroups.map((g) => g.childrenPerTeacher)).size).toBe(5);
        // A lead in every room.
        const leads = data.teachers.filter((t) => t.role === 'lead');
        expect(new Set(leads.flatMap((t) => blocksOf(data, t.id).filter((b) => b.kind === 'room').map((b) => b.roomId))).size).toBe(10);
        const threeMornings = data.teachers.filter((t) => {
            const blocks = blocksOf(data, t.id);
            return blocks.length === 3 && blocks.every((b) => b.kind === 'room' && b.end <= '12:30');
        });
        expect(threeMornings.length).toBeGreaterThanOrEqual(2);
        const floats = data.teachers.filter((t) => t.role === 'float');
        expect(floats).toHaveLength(2);
        const lunchRooms = floats.flatMap((f) => blocksOf(data, f.id)).filter((b) => b.kind === 'room' && b.start >= '11:00' && b.end <= '13:30');
        expect(new Set(lunchRooms.map((b) => b.roomId)).size).toBeGreaterThanOrEqual(3);
    });

    test('split: split shifts with a gap, a teacher in two rooms in a day, a mixed-age room, a 6:30 opening and a 6:30 PM close', () => {
        const data = exampleCenter('split');
        const monday = (t) => blocksOf(data, t.id).filter((b) => b.weekday === 1 && b.kind === 'room').sort((a, b) => (a.start < b.start ? -1 : 1));
        const split = data.teachers.filter((t) => {
            const b = monday(t);
            return b.length === 2 && b[0].end === '11:00' && b[1].start === '14:00';
        });
        expect(split.length).toBeGreaterThanOrEqual(2);
        expect(split.some((t) => new Set(monday(t).map((b) => b.roomId)).size === 2)).toBe(true);
        expect(data.rooms.find((r) => r.name === 'Twos and Threes').ageGroupIds).toEqual(['ag-two', 'ag-thr']);
        expect(data.usualBlocks.some((b) => b.roomId === roomByName(data, 'Early Room') && b.start === '06:30')).toBe(true);
        expect(data.usualBlocks.some((b) => b.roomId === roomByName(data, 'Late Room') && b.end === '18:30')).toBe(true);
    });

    test('large: 60 rooms in two buildings, 140 teachers, 10 substitutes with no usual week, short Fridays, a room shut Wednesday afternoons', () => {
        const data = exampleCenter('large');
        expect(data.rooms).toHaveLength(60);
        expect(data.rooms.filter((r) => r.name.startsWith('North ')).length).toBe(30);
        expect(data.rooms.filter((r) => r.name.startsWith('South ')).length).toBe(30);
        expect(data.teachers).toHaveLength(140);
        const noWeek = data.teachers.filter((t) => blocksOf(data, t.id).length === 0);
        expect(noWeek).toHaveLength(10);
        expect(noWeek.every((t) => t.role === 'substitute')).toBe(true);
        expect(planDay(data, FRI).hours).toEqual({ open: '07:30', close: '15:30' });
        expect(planDay(data, addDays(FRI, 28)).hours).toEqual({ open: '07:30', close: '15:30' });
        const shut = roomByName(data, 'South Pre-K 7');
        const wednesday = planDay(data, WED).rooms.find((r) => r.roomId === shut);
        expect(wednesday.hours).toEqual({ open: '07:30', close: '12:30' });
        expect(planDay(data, TUE).rooms.find((r) => r.roomId === shut).hours).toEqual({ open: '07:30', close: '17:30' });
    });

    test('messy: missing emails, a teacher with no week, an inactive room still used, an age group with no rooms, overlaps, one leaving, one starting', () => {
        const data = exampleCenter('messy');
        expect(data.teachers.filter((t) => !t.email).length).toBeGreaterThanOrEqual(3);
        expect(data.teachers.some((t) => t.active && blocksOf(data, t.id).length === 0)).toBe(true);
        const annex = data.rooms.find((r) => !r.active);
        expect(data.usualBlocks.some((b) => b.roomId === annex.id)).toBe(true);
        const used = new Set(data.rooms.flatMap((r) => r.ageGroupIds));
        expect(data.ageGroups.filter((g) => !used.has(g.id)).map((g) => g.name)).toEqual(['School-age']);
        expect(data.usualBlocks.some((b) => b.effectiveUntil && b.effectiveUntil > addDays(DEMO_DATE, 25) && b.effectiveUntil < addDays(DEMO_DATE, 60))).toBe(true);
        expect(data.usualBlocks.some((b) => b.effectiveFrom === addDays(DEMO_DATE, 7))).toBe(true);
    });

    test('DATA-21 the empty center is exactly what an org with no Kvell records gives', () => {
        expect(exampleCenter('empty')).toEqual(toCenterData({}));
    });

    test('a center built around another day keeps its shape there', () => {
        const day = '2027-01-06'; // a Wednesday
        const messy = exampleCenter('messy', day);
        expect(messy.usualBlocks.some((b) => b.effectiveFrom === '2027-01-11')).toBe(true);
        const large = exampleCenter('large', day);
        expect(planDay(large, '2027-01-08').hours.close).toBe('15:30');
        expect(exampleCenter('demo', day).absences[0].date).toBe(day);
    });
});

describe('DATA-21 every example center loads by the same path as a real org', () => {
    test.each(KEYS.filter((k) => k !== 'empty'))('%s, written as records and read back, plans its week as it does itself', (key) => {
        const data = exampleCenter(key);
        const loaded = toCenterData(asLoaded(demoTreeFiles(data)));
        const expected = withRefIds(data);
        for (const date of WEEK) expect(planDay(loaded, date)).toEqual(planDay(expected, date));
        expect(loaded.center.name).toBe(data.center.name);
        // Emails, qualified-as-lead marks and effective dates arrive as they were (missing stays missing).
        const byRef = new Map(loaded.teachers.map((t) => [t.id, t]));
        for (const t of data.teachers) {
            const back = byRef.get(refOf(t.id));
            expect([t.name, back.email ?? null, back.qualifiedLead]).toEqual([t.name, t.email ?? null, Boolean(t.qualifiedLead)]);
        }
        const dated = (list) => list.filter((b) => b.effectiveFrom || b.effectiveUntil).map((b) => [refOf(b.id), b.effectiveFrom ?? null, b.effectiveUntil ?? null]);
        expect(dated(loaded.usualBlocks)).toEqual(dated(data.usualBlocks));
    });

    test('the messy center\'s leaving and starting dates reach the records', () => {
        const blocks = demoTreeFiles(exampleCenter('messy')).filter((f) => f.sobject === 'Kvell_Usual_Block__c').flatMap((f) => f.records);
        expect(blocks.some((b) => b.Effective_From__c === '2026-12-14')).toBe(true);
        expect(blocks.some((b) => b.Effective_Until__c === '2027-01-15')).toBe(true);
    });
});

describe('DATA-22 the coverage rules run over every day of the week for every example center', () => {
    test.each(KEYS)('%s plans Monday to Sunday without failing, closed at the weekend', (key) => {
        const data = exampleCenter(key);
        for (const date of WEEK) {
            const plan = planDay(data, date);
            // A closed day with a special program running holds only the programs (R30).
            expect(plan.rooms.filter((r) => r.kind === 'room')).toHaveLength(plan.programsOnly ? 0 : data.rooms.filter((r) => r.active).length);
            expect(plan.closed).toBe(date >= addDays(DEMO_DATE, 5));
        }
        // At the weekend nothing is under but a special program nobody covers yet (the demo center's family gym, DATA-32).
        for (const date of WEEK.slice(5)) expect(underOn(data, date)).toEqual(key === 'demo' && date === WEEK[5] ? { 'Saturday Family Gym': ['09:00-12:00 x2'] } : {});
    });

    test('demo: the demo day leaves Ones 2 short in the morning and Twos 1 and Threes 1 in the afternoon, with nothing to fix; the rest of the week is the school\'s', () => {
        const data = exampleCenter('demo');
        expect(underOn(data, MON)).toEqual({ 'Ones 2': ['07:30-12:00 x1'], 'Twos 1': ['13:30-14:00 x1', '14:30-17:30 x1'], 'Threes 1': ['13:30-14:00 x1', '14:30-17:30 x1'] });
        expect(kindsOn(data, MON)).toEqual([]);
        // Threes 2's field trip closes it at 1:00 PM; the After-School Club runs in Pre-K, covered.
        const plan = planDay(data, MON);
        expect(plan.rooms.find((r) => r.roomId === roomByName(data, 'Threes 2')).hours).toEqual({ open: '07:30', close: '13:00' });
        for (const date of [TUE, WED, THU, FRI]) {
            expect(underOn(data, date)).toEqual(underOn(smallExampleCenter(), date));
            expect(kindsOn(data, date)).toEqual([]);
        }
    });

    test('small: the Ones 2 assistant\'s morning out on the demo day, and Pre-K short on Tuesday and Thursday mornings', () => {
        const data = smallExampleCenter();
        expect(underOn(data, MON)).toEqual({ 'Ones 2': ['07:30-12:00 x1'] });
        expect(underOn(data, TUE)).toEqual({ 'Pre-K': ['07:30-12:30 x1'] });
        expect(underOn(data, WED)).toEqual({});
        expect(underOn(data, THU)).toEqual({ 'Pre-K': ['07:30-12:30 x1'] });
        expect(underOn(data, FRI)).toEqual({});
        for (const date of WEEK) expect(kindsOn(data, date)).toEqual([]);
    });

    test('split: the early and late rooms are open at their own hours (R24), covered and never outside them; the demo day leaves Pre-K and Infants short', () => {
        const data = exampleCenter('split');
        const early = roomByName(data, 'Early Room');
        const late = roomByName(data, 'Late Room');
        for (const date of [TUE, WED, THU, FRI]) {
            expect(underOn(data, date)).toEqual({});
            expect(kindsOn(data, date)).toEqual([]);
            const plan = planDay(data, date);
            expect(plan.rooms.find((r) => r.roomId === early).hours).toEqual({ open: '06:30', close: '18:00' });
            expect(plan.rooms.find((r) => r.roomId === late).hours).toEqual({ open: '07:00', close: '18:30' });
            // Judged then: each needs a teacher in its own early or late time, and has one.
            expect(plan.rooms.find((r) => r.roomId === early).staffing[0]).toMatchObject({ need: 1, have: 1, start: '06:30' });
            expect(plan.rooms.find((r) => r.roomId === late).staffing.at(-1)).toMatchObject({ need: 1, have: 1, end: '18:30' });
        }
        // The Pre-K closer is out; the float covers 12:30 to 5:00, so the room is short either side. The
        // Infants split-shift teacher is out all day (R40's stand-in), so Infants is short in their shifts.
        expect(underOn(data, MON)).toEqual({ 'Pre-K': ['10:30-12:30 x1', '17:00-18:00 x1'], Infants: ['07:00-10:00 x1', '10:30-11:00 x1', '14:30-18:00 x1'] });
        // A teacher in two rooms on one day is not double-booked.
        expect(kindsOn(data, MON)).not.toContain('doubleBooked');
    });

    test('large: an ordinary week has nothing under; the demo day is short only where nobody was called in', () => {
        const data = exampleCenter('large');
        for (const date of [TUE, WED, THU, FRI]) {
            expect(underOn(data, date)).toEqual({});
            expect(kindsOn(data, date)).toEqual([]);
        }
        // Four out: two covered by substitutes, two not (one all day, one for the afternoon).
        expect(Object.keys(underOn(data, MON)).sort()).toEqual(['South Threes 5', 'South Toddlers 5']);
        expect(kindsOn(data, MON)).toEqual(['coverNotNeeded']);
    });

    test('messy: Preschool A short until the new teacher starts, Preschool B short once its assistant leaves, and the record problems on Mondays', () => {
        const data = exampleCenter('messy');
        for (const date of [MON, TUE, WED, THU, FRI]) {
            expect(underOn(data, date)).toEqual({ 'Preschool A': ['07:30-13:30 x1', '14:30-17:30 x1'] });
        }
        expect(kindsOn(data, MON)).toEqual(['doubleBooked', 'inactiveRoom']);
        expect(kindsOn(data, TUE)).toEqual([]);
        const nextMonday = addDays(MON, 7);
        expect(underOn(data, nextMonday)).toEqual({});
        expect(underOn(data, '2027-01-15')).toEqual({});
        expect(Object.keys(underOn(data, '2027-01-18'))).toEqual(['Preschool B']);
        // Nothing is planned in the inactive room, and the double-booked float counts in neither room.
        expect(planDay(data, MON).rooms.map((r) => r.roomId)).not.toContain(data.rooms.find((r) => !r.active).id);
    });

    test('empty: no rooms, nothing under, no problems', () => {
        const data = exampleCenter('empty');
        for (const date of WEEK) {
            expect(planDay(data, date).rooms).toEqual([]);
            expect(planDay(data, date).problems).toEqual([]);
        }
    });
});

describe('DATA-32 the demo center has one special program of each kind (D106)', () => {
    test('a family gym in the gym on two Saturdays needing 2, not yet covered, and an after-school club in a room, covered', () => {
        const data = exampleCenter('demo');
        const saturdays = planDay(data, WEEK[5]);
        expect([saturdays.closed, saturdays.programsOnly]).toEqual([true, true]);
        expect(saturdays.rooms).toEqual([expect.objectContaining({ kind: 'program', name: 'Saturday Family Gym', place: 'Gym', hours: { open: '09:00', close: '12:00' }, staffNeeded: 2 })]);
        expect(planDay(data, addDays(WEEK[5], 7)).rooms.map((r) => r.name)).toEqual(['Saturday Family Gym']);
        expect(planDay(data, addDays(WEEK[5], 14)).programsOnly).toBeUndefined();
        const club = planDay(data, MON).rooms.find((r) => r.kind === 'program');
        expect(club).toMatchObject({ name: 'After-School Club', place: 'Pre-K', children: 12, ageGroupId: 'ag-prk', hours: { open: '15:30', close: '17:30' } });
        expect(club.staffing).toEqual([{ need: 1, have: 1, start: '15:30', end: '17:30' }]);
        expect(planDay(data, TUE).rooms.some((r) => r.kind === 'program')).toBe(false);
        // Every other center has none.
        for (const key of KEYS.filter((k) => k !== 'demo')) expect(exampleCenter(key).programs ?? []).toEqual([]);
    });
});

describe('the large center at scale', () => {
    test('building it, loading it back and planning a whole month stay fast', () => {
        const timings = {};
        let start = performance.now();
        const data = exampleCenter('large');
        timings.build = performance.now() - start;

        start = performance.now();
        const loaded = toCenterData(asLoaded(demoTreeFiles(data)));
        timings.recordsAndBack = performance.now() - start;

        start = performance.now();
        let openRooms = 0;
        for (let n = 0; n < 31; n++) {
            const plan = planDay(loaded, addDays('2026-12-01', n));
            if (!plan.closed) openRooms += plan.rooms.length;
        }
        timings.month = performance.now() - start;
        expect(openRooms).toBe(60 * 23); // 23 weekdays in December 2026

        start = performance.now();
        expect(coverOptions(loaded, DEMO_DATE, refOf(roomByName(data, 'South Threes 5')), '07:30', '17:30')).toHaveLength(140);
        timings.coverOptions = performance.now() - start;

        // Generous so a slow CI machine can't fail it; the report gives the real figures.
        expect(timings.month).toBeLessThan(15000);
        expect(timings.coverOptions).toBeLessThan(3000);
        console.log(`large center timings (ms): ${Object.entries(timings).map(([k, v]) => `${k} ${Math.round(v)}`).join(', ')}`);
    });
});

describe('DATA-40 D126 three example locations, nothing shared between them', () => {
    const day = '2026-12-07';
    const locations = exampleLocations(day);

    test('of different shapes, and every record\'s id used at one alone', () => {
        expect(locations.map((l) => l.data.center.name)).toEqual(['Birch Example', 'Maple Example', 'Willow Example']);
        const shape = (f) => new Set(locations.map(({ data }) => JSON.stringify(f(data)))).size;
        expect([shape((d) => [d.center.openTime, d.center.closeTime]), shape((d) => d.ageGroups.map((g) => g.childrenPerTeacher)), shape((d) => d.teachers.length)]).toEqual([3, 3, 3]);
        expect(locations[2].data.teachers).toEqual([]);
        const records = recordsOfLocations(locations);
        for (const list of Object.values(records)) expect(new Set(list.map((r) => r.Id)).size).toBe(list.length);
    });

    test('each read back plans its own day, as it would alone', () => {
        const door = memoryDoor(recordsOfLocations(locations));
        for (const { id, data } of locations) {
            const read = door.load('2026-12-01', '2026-12-31', id);
            expect(read.location).toBe(id);
            const found = toCenterData(read.records);
            expect(underOn(found, day)).toEqual(underOn(data, day));
            expect(found.teachers.length).toBe(data.teachers.length);
        }
    });
});

describe('DATA-60 the preview runs on the real date, its made-up records placed from the day shown (D255)', () => {
    const weekday = (date) => new Date(`${date}T00:00:00Z`).getUTCDay();
    const open = (date) => weekday(date) >= 1 && weekday(date) <= 5;

    test('the day shown is today when the center is open, else the next open day', () => {
        expect(shownDay('2026-12-07')).toBe('2026-12-07');
        expect(shownDay('2026-12-10')).toBe('2026-12-10');
        expect(shownDay('2026-12-19')).toBe('2026-12-21'); // a Saturday
        expect(shownDay('2026-12-20')).toBe('2026-12-21'); // a Sunday
        expect(openDaysFrom('2026-12-10', 2)).toBe('2026-12-14');
        expect(openDaysFrom('2026-12-07', -1)).toBe('2026-12-04');
    });

    test('with the demo day (the tests and the screen check), every record is where it always was', () => {
        const data = demoExampleCenter(DEMO_DATE);
        expect(data).toEqual(demoExampleCenter());
        expect(data.requests.map((r) => [r.startDate, r.endDate, r.added])).toEqual([
            ['2026-12-08', null, '2026-12-06T21:10:00.000Z'],
            ['2026-12-21', '2026-12-23', '2026-12-05T14:00:00.000Z'],
            ['2026-12-14', '2026-12-16', '2026-12-02T15:00:00.000Z'],
            ['2026-12-15', '2026-12-18', '2026-12-06T16:30:00.000Z']
        ]);
        expect(data.requests.map((r) => r.text)).toEqual([
            "Hi, I'm not feeling well and won't be in tomorrow. Sorry!",
            'Family trip, back on the 28th.',
            'Subject: Time off\n\nCould I take Mon Dec 14 to Wed Dec 16 off? Thank you!',
            'Subject: Re: Time off\n\nSorry to change it: could I move that to Tue Dec 15 to Fri Dec 18 instead?'
        ]);
        expect(data.messages.map((m) => [m.date, m.subject, m.sentAt])).toEqual([
            ['2026-12-07', 'A change to your day on Mon, Dec 7', '2026-12-06T21:05:00.000Z'],
            ['2026-12-07', 'A change to your day on Mon, Dec 7', null],
            ['2026-12-07', 'A change to your day on Mon, Dec 7', null],
            ['2026-12-04', 'A change to your day on Fri, Dec 4', '2026-12-03T22:40:00.000Z']
        ]);
        expect(data.programDays.map((d) => [d.date, d.repeatUntil])).toEqual([['2026-12-12', '2026-12-19'], ['2026-12-07', null]]);
        expect(data.usualBlocks.find((b) => b.id === 'ub-s03').dates).toEqual(['2026-12-10', '2026-12-17']);
    });

    test.each(['2026-12-10', '2026-12-18', '2027-03-01'])('built around %s, the demo center keeps the same mix there, on open days', (day) => {
        const data = demoExampleCenter(day);
        const before = demoExampleCenter(DEMO_DATE);
        // The day's absences, covers, special day, club and drafts are on the day shown, as many as on the demo day.
        expect(data.absences.filter((a) => a.date === day)).toHaveLength(before.absences.filter((a) => a.date === DEMO_DATE).length);
        expect(data.covers.every((c) => c.date === day)).toBe(true);
        expect(data.center.specialDays.map((d) => d.date)).toEqual([day]);
        expect(data.messages.slice(0, 3).every((m) => m.date === day)).toBe(true);
        // Everything else lands on an open day after it (the failed message the open day before), never a weekend.
        const dates = [...data.absences.map((a) => a.date), ...data.requests.flatMap((r) => [r.startDate, r.endDate]).filter(Boolean),
            ...data.messages.map((m) => m.date), ...data.usualBlocks.flatMap((b) => b.dates ?? [])];
        expect(dates.filter((d) => !open(d))).toEqual([]);
        expect(data.messages[3].date).toBe(openDaysFrom(day, -1));
        expect(data.requests[0].startDate).toBe(openDaysFrom(day, 1));
        expect(data.absences.filter((a) => a.requestId === 'rq-03').map((a) => a.date)).toEqual([5, 6, 7].map((n) => openDaysFrom(day, n)));
        // The words name the same days the records hold.
        const words = (date, comma) => new Date(`${date}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' }).replace(',', comma ? ',' : '');
        expect(data.messages[0].subject).toBe(`A change to your day on ${words(day, true)}`);
        expect(data.messages[3].body).toContain(words(openDaysFrom(day, -1), true));
        expect(data.requests[2].text).toContain(`${words(openDaysFrom(day, 5), false)} to ${words(openDaysFrom(day, 7), false)}`);
        // The Saturday gym is the shown week's Saturday and the next; what was sent or asked for came before the day.
        expect(weekday(data.programDays[0].date)).toBe(6);
        expect(data.programDays[0].repeatUntil).toBe(addDays(data.programDays[0].date, 7));
        expect([...data.requests.map((r) => r.added), ...data.messages.map((m) => m.sentAt).filter(Boolean)].every((at) => at.slice(0, 10) < day)).toBe(true);
    });

    test.each(KEYS.filter((k) => k !== 'empty'))('%s, built around a Thursday, has the demo day\'s absences and covers on that day', (key) => {
        const day = '2027-01-14';
        const data = exampleCenter(key, day);
        const ref = exampleCenter(key);
        expect(data.absences.filter((a) => a.date === day)).toHaveLength(ref.absences.filter((a) => a.date === DEMO_DATE).length);
        expect(data.covers.filter((c) => c.date === day)).toHaveLength(ref.covers.filter((c) => c.date === DEMO_DATE).length);
    });

    test('the preview takes the computer\'s date, or outside the trial a fixed ?today=, and places every center from the day shown', () => {
        const app = fs.readFileSync(path.join(__dirname, '..', 'core/preview/app.js'), 'utf8');
        expect(app).toMatch(/const TODAY = todayAsked\(\) \?\? localToday\(\);/);
        expect(app).toMatch(/const SHOWN = shownDay\(TODAY\);/);
        expect(app).toMatch(/const asked = TRIAL \? null : new URLSearchParams\(window\.location\.search\)\.get\('today'\);/);
        expect(app).toMatch(/exampleLocations\(SHOWN\)/);
        expect(app).toMatch(/exampleCenter\(key, SHOWN\)/);
        expect(app).toMatch(/app\.today = TODAY;/);
        expect(app).not.toMatch(/DEMO_DATE/);
        // The screen check and the morning test fix the day, so their pictures and counts never follow the clock.
        const check = fs.readFileSync(path.join(__dirname, '..', 'skills/test/screen-check/check.mjs'), 'utf8');
        expect(fs.readFileSync(path.join(__dirname, '..', 'skills/test/screen-check/page.mjs'), 'utf8')).toMatch(/const DAY = '2026-12-07';/);
        expect(check).toMatch(/url: `\$\{base\}\?today=\$\{DAY\}/);
        expect(fs.readFileSync(path.join(__dirname, '..', 'skills/test/morning-test/morning.mjs'), 'utf8')).toMatch(/&today=\$\{DAY\}/);
    });
});
