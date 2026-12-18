import { setupUnfinished, allMarked, setupDoneOf, cardsOf, roomsPreview, firstOpenDay, atCenterHours } from '../setupCards';
import { smallCenter, MONDAY, SATURDAY } from 'kvell-test/testCenters';

// The first setup's cards worked out from the records alone (D190). Every name is invented.
const CENTER = { id: 'ctr', name: 'Birch Example', openTime: '07:00', closeTime: '18:00', openWeekdays: [1, 2, 3, 4, 5], timeZone: 'America/New_York', specialDays: [] };
const set = (center = {}, more = {}) => ({ ...smallCenter(), ...more, center: { ...CENTER, ...center } });
const lines = (data) => cardsOf(data, MONDAY).map((c) => [c.key, c.complete, c.missing, c.line]);

describe('SETUP-180 whether setting up is finished', () => {
    test('SETUP-180 judged by the records: not set up with no center, rooms, teachers or a teacher placed; set up once all four are marked or all of those are in', () => {
        expect(setupUnfinished(undefined)).toBe(false);
        expect(setupUnfinished({ center: { setupDone: [] }, rooms: [], teachers: [] })).toBe(true);
        expect(setupUnfinished(set({ setupDone: ['center'] }, { usualBlocks: [] }))).toBe(true);
        expect(setupUnfinished(set({ setupDone: ['center', 'ageGroups', 'rooms', 'teachers'] }))).toBe(false);
        expect(setupUnfinished(set({ setupDone: ['center', 'ageGroups', 'rooms', 'teachers'] }, { rooms: [] }))).toBe(false);
        expect(setupUnfinished(set({}, { teachers: [] }))).toBe(true);
        // Teachers with blocks but none in a room: no one placed yet.
        expect(setupUnfinished(set({}, { usualBlocks: smallCenter().usualBlocks.map((b) => ({ ...b, roomId: null })) }))).toBe(true);
        // Set up before D190: rooms, teachers and schedules, nothing marked.
        expect(setupUnfinished(set())).toBe(false);
        expect(setupDoneOf(set({ setupDone: ['teachers', 'odd', 'center'] }))).toEqual(['center', 'teachers']);
    });

    test('SETUP-180 a center partly marked under the old Mark done, with rooms, teachers and schedules, is set up: the marks never lock it', () => {
        for (const marks of [['center'], ['center', 'rooms'], ['ageGroups', 'rooms', 'teachers']]) {
            expect([marks, setupUnfinished(set({ setupDone: marks }))]).toEqual([marks, false]);
        }
        expect(allMarked(set({ setupDone: ['center', 'rooms'] }))).toBe(false);
    });

    test('SETUP-180 a location the first setup started stays in it until finished, its records complete or not', () => {
        expect(setupUnfinished(set({ setupDone: ['center', 'started'] }))).toBe(true);
        expect(setupUnfinished(set({ setupDone: ['started', 'center', 'ageGroups', 'rooms', 'teachers'] }))).toBe(false);
    });
});

describe('SETUP-172 the four cards', () => {
    test('SETUP-172 an empty center: only the center has anything to say, nothing is done', () => {
        expect(lines({ center: { setupDone: [] } })).toEqual([
            ['center', false, 0, 'Its name, hours and days'],
            ['rooms', false, 0, '0 rooms'],
            ['teachers', false, 0, '0 teachers'],
            ['schedules', false, 0, '0 placed']
        ]);
    });

    test('SETUP-172 every card done for a center set up; a room without an age group and a teacher without a week are counted as missing', () => {
        expect(lines(set())).toEqual([
            ['center', true, 0, '7:00 AM to 6:00 PM'],
            ['rooms', true, 0, '2 rooms'],
            ['teachers', true, 0, '4 teachers'],
            ['schedules', true, 0, '4 placed']
        ]);
        const data = set();
        data.rooms.push({ id: 'r-new', name: 'Robins', childCount: 6, ageGroupIds: [] }, { id: 'r-old', name: 'Gone', active: false, ageGroupIds: [] });
        data.teachers.push({ id: 't-eli', name: 'Eli Newman', role: 'lead', active: true });
        expect(lines(data).slice(1)).toEqual([
            ['rooms', false, 1, '1 without an age group'],
            ['teachers', true, 0, '5 teachers'],
            ['schedules', false, 1, '1 without a usual schedule']
        ]);
        // The center lacking its time zone isn't done.
        expect(lines(set({ timeZone: '' }))[0]).toEqual(['center', false, 0, 'Its name, hours and days']);
    });

    test('TEACH-52 TEACH-61 a substitute or an admin with no usual week is never missing', () => {
        const data = set();
        data.teachers.push({ id: 't-sub', name: 'Sol Sub', role: 'substitute', active: true }, { id: 't-adm', name: 'Ada Admin', role: 'admin', active: true });
        expect(lines(data)[3]).toEqual(['schedules', true, 0, '4 placed']);
    });

    test('SETUP-177 those at the center\'s full hours are counted', () => {
        expect(atCenterHours(set(), MONDAY)).toBe(4);
        const data = set();
        data.usualBlocks = data.usualBlocks.map((b) => (b.id === 'b1' ? { ...b, end: '15:00' } : b));
        expect(atCenterHours(data, MONDAY)).toBe(3);
        expect(atCenterHours(set({ openTime: null }), MONDAY)).toBe(0);
    });
});

describe('SETUP-179 who is where', () => {
    test('SETUP-179 each room with who is in it on the first open day, and the stretches it is short by the day Coverage plans', () => {
        expect(firstOpenDay(CENTER, SATURDAY)).toBe('2026-12-14');
        // A day closed on the calendar is not the first open day.
        expect(firstOpenDay({ ...CENTER, specialDays: [{ id: 's1', date: '2026-12-14', label: 'Closed', closed: true }] }, SATURDAY)).toBe('2026-12-15');
        const rooms = roomsPreview(set(), MONDAY);
        expect(rooms.map((r) => [r.name, r.unknown, r.gaps, r.people.map((p) => [p.name, p.times])])).toEqual([
            ['Toddlers', false, [], [['Ana Example', '7:00 AM to 6:00 PM'], ['Ben Sample', '7:00 AM to 6:00 PM']]],
            ['Pre-K', false, [], [['Dov Test', '7:00 AM to 6:00 PM']]]
        ]);
        // Ben leaves at noon: Toddlers (8 children, 1 to 4) has one of two from then, but at nap (1 to 8).
        const data = set();
        data.usualBlocks = data.usualBlocks.map((b) => (b.id === 'b2' ? { ...b, end: '12:00' } : b));
        expect(roomsPreview(data, MONDAY)[0].gaps).toEqual([{ start: '12:00', end: '12:30', have: 1, need: 2 }, { start: '14:30', end: '18:00', have: 1, need: 2 }]);
    });

    test('SETUP-179 R6 a room whose need can\'t be worked out says so, with no count', () => {
        const data = set();
        data.rooms = data.rooms.map((r) => (r.id === 'r-pre' ? { ...r, ageGroupIds: [] } : r));
        const pre = roomsPreview(data, MONDAY).find((r) => r.id === 'r-pre');
        expect([pre.unknown, pre.gaps]).toEqual([true, []]);
    });
});
