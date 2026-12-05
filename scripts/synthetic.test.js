/**
 * The synthetic center (30 rooms, 3 teachers each with one lead, 5 floats) run through the real
 * rules, plus a check that the fast "what would choosing them do" gives the same answer as planning
 * the whole day again with the cover added.
 */
import { usualCenter, demoCenter, DEMO_DATE } from '../preview/syntheticCenter';
import { planDay, coverOptions } from '../force-app/main/default/lwc/coverageRules/coverageRules';

/** The slow, obviously correct way: plan the day again with the trial cover in it. */
function slowEffects(data, teacherId, roomId, start, end, date = DEMO_DATE) {
    const before = planDay(data, date);
    const after = planDay({ ...data, covers: [...data.covers, { id: 'zz-trial', teacherId, roomId, date, start, end }] }, date);
    const slots = (list, value) => {
        const out = Array(288).fill(0);
        for (const x of list) {
            const [sh, sm] = x.start.split(':').map(Number);
            const [eh, em] = x.end.split(':').map(Number);
            for (let i = (sh * 60 + sm) / 5; i < (eh * 60 + em) / 5; i++) out[i] = value(x);
        }
        return out;
    };
    const result = [];
    for (const room of after.rooms) {
        if (room.roomId === roomId) continue;
        const was = before.rooms.find((r) => r.roomId === room.roomId);
        const sb = slots(was.under, (u) => u.short);
        const sa = slots(room.under, (u) => u.short);
        const lb = slots(was.noLead, () => 1);
        const la = slots(room.noLead, () => 1);
        for (let i = 0; i < 288; i++) {
            if (sa[i] > sb[i]) result.push(`${room.roomId}|under|${sa[i]}|${i}`);
            if (la[i] > lb[i]) result.push(`${room.roomId}|noLead|${i}`);
        }
    }
    return result.sort();
}

function fastEffects(option) {
    const result = [];
    for (const e of option.effects) {
        const [sh, sm] = e.start.split(':').map(Number);
        const [eh, em] = e.end.split(':').map(Number);
        for (let i = (sh * 60 + sm) / 5; i < (eh * 60 + em) / 5; i++) {
            result.push(e.kind === 'under' ? `${e.roomId}|under|${e.short}|${i}` : `${e.roomId}|noLead|${i}`);
        }
    }
    return result.sort();
}

describe('synthetic center', () => {
    const usual = usualCenter();

    test('has 30 rooms, three teachers per room with one lead, and 5 floats', () => {
        expect(usual.rooms).toHaveLength(30);
        expect(usual.teachers).toHaveLength(95);
        expect(usual.teachers.filter((t) => t.role === 'float')).toHaveLength(5);
        for (const room of usual.rooms) {
            const staff = new Set(usual.usualBlocks.filter((b) => b.kind === 'room' && b.roomId === room.id).map((b) => b.teacherId));
            const roles = [...staff].map((id) => usual.teachers.find((t) => t.id === id).role).sort();
            expect([room.id, roles]).toEqual([room.id, ['assistant', 'assistant', 'lead']]);
        }
    });

    test('an ordinary day has no room under and no problems, but every lead break shows no lead', () => {
        const plan = planDay(usual, DEMO_DATE);
        expect(plan.rooms.flatMap((r) => r.under)).toEqual([]);
        expect(plan.problems).toEqual([]);
        // One lead per room: each lead's break and planning hour leaves the room without a lead
        // (D35). Kept visible here on purpose; whether that is too strict is Greg's call.
        expect(plan.rooms.map((r) => r.noLead.length)).toEqual(Array(30).fill(2));
    });

    test('the demo day has rooms under, flags, and never carries a reason', () => {
        const plan = planDay(demoCenter(), DEMO_DATE);
        expect(plan.rooms.filter((r) => r.under.length).length).toBeGreaterThan(0);
        expect(JSON.stringify(plan)).not.toMatch(/Sick|Planned leave|Appointment|Family|Training/);
    });

    test('a whole day plans quickly at this size', () => {
        const start = performance.now();
        planDay(demoCenter(), DEMO_DATE);
        expect(performance.now() - start).toBeLessThan(2000);
    });

    test('assign-cover options for 95 teachers come back quickly', () => {
        const start = performance.now();
        expect(coverOptions(demoCenter(), DEMO_DATE, 'room-04', '09:00', '12:00')).toHaveLength(95);
        // Generous so a slow CI machine can't fail it; locally this is about 30 ms.
        expect(performance.now() - start).toBeLessThan(2000);
    });

    test.each([
        ['room-04', '09:00', '12:00'],
        ['room-22', '12:30', '17:30'],
        ['room-11', '10:00', '11:00'],
        ['room-30', '07:30', '17:30'],
        ['room-01', '06:30', '08:00']
    ])('R14 fast effects match replanning the whole day (%s %s-%s)', (roomId, start, end) => {
        const data = demoCenter();
        for (const option of coverOptions(data, DEMO_DATE, roomId, start, end)) {
            expect([option.teacherId, fastEffects(option)]).toEqual([option.teacherId, slowEffects(data, option.teacherId, roomId, start, end)]);
        }
    });

    /**
     * A small hand-made center with the awkward cases the synthetic one never has: two leads in one
     * room, a room closed for the day, a room with no age group, a double-booked teacher, a teacher
     * covering elsewhere already, a partial absence, a break, and a closed day.
     */
    function awkward() {
        const block = (id, teacherId, kind, start, end, roomId) => ({ id, teacherId, kind, roomId, weekday: 1, start, end });
        return {
            center: { openTime: '07:30', closeTime: '17:30', openWeekdays: [1, 2, 3, 4, 5],
                specialDays: [{ id: 's1', date: DEMO_DATE, closed: true, roomIds: ['r-shut'] }, { id: 's2', date: '2026-12-14', closed: true }] },
            ageGroups: [{ id: 'g', childrenPerTeacher: 4, napChildrenPerTeacher: 8 }],
            rooms: [
                { id: 'r-two', name: 'Two leads', active: true, childCount: 8, napStart: '12:00', napEnd: '13:00', ageGroupIds: ['g'] },
                { id: 'r-one', name: 'One lead', active: true, childCount: 4, ageGroupIds: ['g'] },
                { id: 'r-none', name: 'No age group', active: true, childCount: 4, ageGroupIds: [] },
                { id: 'r-shut', name: 'Closed today', active: true, childCount: 4, ageGroupIds: ['g'] }
            ],
            dailyCounts: [],
            teachers: [
                { id: 'a', name: 'A', role: 'lead', active: true },
                { id: 'b', name: 'B', role: 'lead', active: true },
                { id: 'c', name: 'C', role: 'lead', active: true },
                { id: 'd', name: 'D', role: 'assistant', active: true },
                { id: 'e', name: 'E', role: 'float', active: true },
                { id: 'f', name: 'F', role: 'assistant', active: true }
            ],
            usualBlocks: [
                block('1', 'a', 'room', '07:30', '17:30', 'r-two'),
                block('2', 'b', 'room', '07:30', '17:30', 'r-two'),
                block('3', 'c', 'room', '07:30', '12:00', 'r-one'),
                block('4', 'c', 'room', '12:00', '17:30', 'r-two'),
                block('5', 'd', 'room', '07:30', '17:30', 'r-none'),
                block('6', 'e', 'onShift', '07:30', '17:30'),
                block('7', 'b', 'break', '10:00', '10:30'),
                block('8', 'f', 'room', '07:30', '17:30', 'r-shut')
            ],
            absences: [{ id: 'x1', teacherId: 'a', date: DEMO_DATE, start: '09:00', end: '11:00' }],
            covers: [
                { id: 'y1', teacherId: 'e', roomId: 'r-one', date: DEMO_DATE, start: '08:00', end: '10:00' },
                { id: 'y2', teacherId: 'd', roomId: 'r-one', date: DEMO_DATE, start: '14:00', end: '15:00' },
                { id: 'y3', teacherId: 'd', roomId: 'r-two', date: DEMO_DATE, start: '14:00', end: '15:00' }
            ]
        };
    }

    test.each([
        ['r-two', '07:30', '17:30', DEMO_DATE],
        ['r-one', '09:00', '13:00', DEMO_DATE],
        ['r-none', '08:00', '16:00', DEMO_DATE],
        ['r-shut', '09:00', '10:00', DEMO_DATE],
        ['r-one', '07:00', '08:00', DEMO_DATE],
        ['r-two', '09:00', '10:00', '2026-12-14']
    ])('R14 fast effects match replanning in awkward cases (%s %s-%s on %s)', (roomId, start, end, date) => {
        const data = awkward();
        for (const option of coverOptions(data, date, roomId, start, end)) {
            expect([option.teacherId, fastEffects(option)]).toEqual([option.teacherId, slowEffects(data, option.teacherId, roomId, start, end, date)]);
        }
    });
});
