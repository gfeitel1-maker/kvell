/**
 * The 30-room test fixture (30 rooms, 3 teachers each with two leads, 5 floats; the preview's demo until
 * D274, kept for its size) run through the real rules, plus a check that the fast "what would choosing
 * them do" gives the same answer as planning the whole day again with the cover added.
 */
import { usualCenter, thirtyRoomFixture, DEMO_DATE } from '../core/preview/syntheticCenter';
import { awkwardCenter } from '../core/preview/testCenters';
import { planDay, coverOptions } from '../core/preview/testRules';
import { demoExampleCenter } from '../core/preview/centers/demo';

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

    test('has 30 rooms, three teachers per room with two leads, and 5 floats (D75)', () => {
        expect(usual.rooms).toHaveLength(30);
        expect(usual.teachers).toHaveLength(95);
        expect(usual.teachers.filter((t) => t.role === 'float')).toHaveLength(5);
        for (const room of usual.rooms) {
            const staff = new Set(usual.usualBlocks.filter((b) => b.kind === 'room' && b.roomId === room.id).map((b) => b.teacherId));
            const roles = [...staff].map((id) => usual.teachers.find((t) => t.id === id).role).sort();
            expect([room.id, roles]).toEqual([room.id, ['assistant', 'lead', 'lead']]);
        }
    });

    test('R13a an ordinary day has no room under, no problems and no lead flags, with the lead check off or on (D74, D75)', () => {
        const plan = planDay(usual, DEMO_DATE);
        expect(plan.rooms.flatMap((r) => r.under)).toEqual([]);
        expect(plan.problems).toEqual([]);
        expect(plan.rooms.flatMap((r) => r.noLead)).toEqual([]);
        // With two leads a room, one lead's break or planning hour leaves the other in charge.
        const checked = planDay({ ...usual, center: { ...usual.center, leadRequired: true } }, DEMO_DATE);
        expect(checked.rooms.flatMap((r) => r.noLead)).toEqual([]);
    });

    test('ACCESS-7 the busy day, here and in the demo center (D274), has rooms under, flags, and never carries a reason', () => {
        for (const plan of [planDay(thirtyRoomFixture(), DEMO_DATE), planDay(demoExampleCenter(), DEMO_DATE)]) {
            expect(plan.rooms.filter((r) => r.under.length).length).toBeGreaterThan(0);
            expect(JSON.stringify(plan)).not.toMatch(/Sick|Planned leave|Appointment|Family|Training/);
        }
    });

    test('a whole day plans quickly at this size', () => {
        const start = performance.now();
        planDay(thirtyRoomFixture(), DEMO_DATE);
        expect(performance.now() - start).toBeLessThan(2000);
    });

    test('assign-cover options for 97 teachers (the demo day adds a substitute, D154, and an admin, D163) come back quickly', () => {
        const start = performance.now();
        const options = coverOptions(thirtyRoomFixture(), DEMO_DATE, 'room-04', '09:00', '12:00');
        expect(options).toHaveLength(97);
        expect(options.find((o) => o.teacherId === 't-096').available).toEqual([{ start: '07:30', end: '12:30' }]);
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
        const data = thirtyRoomFixture();
        for (const option of coverOptions(data, DEMO_DATE, roomId, start, end)) {
            expect([option.teacherId, fastEffects(option)]).toEqual([option.teacherId, slowEffects(data, option.teacherId, roomId, start, end)]);
        }
    });

    const awkward = [
        ['r-two', '07:30', '17:30', DEMO_DATE],
        ['r-one', '09:00', '13:00', DEMO_DATE],
        ['r-none', '08:00', '16:00', DEMO_DATE],
        ['r-shut', '09:00', '10:00', DEMO_DATE],
        ['r-one', '07:00', '08:00', DEMO_DATE],
        ['r-two', '09:00', '10:00', '2026-12-14']
    ];
    // Both with the lead check off (the default, D74) and on, so the no-lead effects are checked too.
    test.each([...awkward.map((c) => [...c, false]), ...awkward.map((c) => [...c, true])])('R14 fast effects match replanning in awkward cases (%s %s-%s on %s, lead check %s)', (roomId, start, end, date, leadRequired) => {
        const base = awkwardCenter();
        const data = { ...base, center: { ...base.center, leadRequired } };
        for (const option of coverOptions(data, date, roomId, start, end)) {
            expect([option.teacherId, fastEffects(option)]).toEqual([option.teacherId, slowEffects(data, option.teacherId, roomId, start, end, date)]);
        }
    });
});
