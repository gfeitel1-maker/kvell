/**
 * The synthetic center (30 rooms, 3 teachers each with one lead, 5 floats) run through the real
 * rules, plus a check that the fast "what would choosing them do" gives the same answer as planning
 * the whole day again with the cover added.
 */
import { usualCenter, demoCenter, DEMO_DATE } from '../preview/syntheticCenter';
import { planDay, coverOptions } from '../force-app/main/default/lwc/coverageRules/coverageRules';

/** The slow, obviously correct way: plan the day again with the trial cover in it. */
function slowEffects(data, teacherId, roomId, start, end) {
    const before = planDay(data, DEMO_DATE);
    const after = planDay({ ...data, covers: [...data.covers, { id: 'zz-trial', teacherId, roomId, date: DEMO_DATE, start, end }] }, DEMO_DATE);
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

    test('an ordinary day has no room under and no other problems', () => {
        const plan = planDay(usual, DEMO_DATE);
        expect(plan.rooms.flatMap((r) => r.under)).toEqual([]);
        expect(plan.problems).toEqual([]);
    });

    test('the demo day has rooms under, flags, and never carries a reason', () => {
        const plan = planDay(demoCenter(), DEMO_DATE);
        expect(plan.rooms.filter((r) => r.under.length).length).toBeGreaterThan(0);
        expect(JSON.stringify(plan)).not.toMatch(/Sick|Planned leave|Appointment|Family|Training/);
    });

    test('a whole day plans quickly at this size', () => {
        const start = performance.now();
        planDay(demoCenter(), DEMO_DATE);
        expect(performance.now() - start).toBeLessThan(500);
    });

    test('assign-cover options for 95 teachers come back quickly', () => {
        const start = performance.now();
        expect(coverOptions(demoCenter(), DEMO_DATE, 'room-04', '09:00', '12:00')).toHaveLength(95);
        expect(performance.now() - start).toBeLessThan(500);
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
});
