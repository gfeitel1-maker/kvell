import { coverageColumn, dayStrip, fineWords, problemStretches, daySummary } from 'c/kvellGrid';
import { planDay } from 'c/coverageRules';
import { smallCenter as center, MONDAY } from '../../../../../../preview/testCenters';

// Ben is out 9 to 11, so Toddlers is 1 of 2 then; Dana marked it fine 9:00 to 10:15 (D92).
const benOut = { id: 'a1', teacherId: 't-ben', date: MONDAY, start: '09:00', end: '11:00' };
const mark = { id: 'o1', roomId: 'r-tod', date: MONDAY, start: '09:00', end: '10:15', by: 'Dana', note: 'Field trip' };
const range = { start: 7 * 60, end: 18 * 60 };

function column(overrides = [mark]) {
    const plan = planDay(center({ absences: [benOut], overrides }), MONDAY);
    const planned = plan.rooms.find((r) => r.roomId === 'r-tod');
    return { plan, planned, col: coverageColumn({ planned, roomName: 'Toddlers', range, words: {} }) };
}

describe('SHOW-60 a stretch marked fine is calm, with a small mark and words, never said as covered', () => {
    test('SHOW-60 the marked stretch is white and quiet, keeps its count, and says who marked it and until when', () => {
        const { col } = column();
        const fine = col.segments.find((s) => s.start === '09:00');
        expect(fine.end).toBe('10:15');
        expect(fine.className).toContain('kv-mark-ok');
        expect(fine.className).not.toContain('seg_fine');
        expect(fine.className).not.toContain('kv-mark-under');
        expect(fine.label).toBe('1 of 2');
        expect(fine.under).toBe(false);
        expect(fine.actionable).toBe(false);
        expect(fine.title).toBe('Toddlers, 9:00 AM to 10:15 AM: 1 teacher, needs 2. Marked fine by Dana until 10:15 AM: fewer children.');
        expect(fine.title).not.toMatch(/covered/i);
        expect(fine.ariaLabel).toBe(`${fine.title} Remove the mark, or assign cover.`);
        // A button, so the mark can be seen and removed (ACT-61), but never one of the rooms under.
        expect(fine.button).toBe(true);
        expect(fine.assign).toBe('false');
        expect(fine.fine).toMatchObject({ overrideId: 'o1', by: 'Dana', until: '10:15', note: 'Field trip' });
    });

    test('SHOW-60 after the mark ends the room is under again, striped and opening Assign cover', () => {
        const { col } = column();
        const after = col.segments.find((s) => s.start === '10:15');
        expect([after.end, after.under, after.actionable]).toEqual(['11:00', true, true]);
        expect(after.fine).toBeNull();
    });

    test('SHOW-60 the day strip leaves the marked stretch out of "under" and says it was marked fine', () => {
        const { col } = column();
        expect(col.strip.words).toBe('Under 10:15 AM to 11:00 AM. Marked fine 9:00 AM to 10:15 AM.');
        expect(col.strip.parts.map((p) => p.key)).toEqual(['under-615']);
        const all = column([{ ...mark, end: '11:00' }]).col;
        expect(all.strip.words).toBe('Marked fine 9:00 AM to 11:00 AM.');
        expect(dayStrip([], range, {}).words).toBe('Covered all day.');
    });

    test('SHOW-60 nobody named, the words still read; the mark lasts until the time given', () => {
        expect(fineWords({ by: '  ', until: '11:15' })).toBe('Marked fine until 11:15 AM: fewer children');
        expect(fineWords({ until: '13:00' })).toBe('Marked fine until 1:00 PM: fewer children');
        expect(fineWords({ by: 'Dana', until: '11:15' })).toBe('Marked fine by Dana until 11:15 AM: fewer children');
    });

    test('SHOW-60 an unknown need stays unknown and carries no mark', () => {
        const plan = planDay(center({ absences: [benOut], overrides: [mark], rooms: [{ ...center().rooms[0], ageGroupIds: [] }, center().rooms[1]] }), MONDAY);
        const planned = plan.rooms.find((r) => r.roomId === 'r-tod');
        const col = coverageColumn({ planned, roomName: 'Toddlers', range, words: {} });
        const fine = col.segments.find((s) => s.start === '09:00');
        expect(fine.className).toContain('kv-mark-unknown');
        expect(fine.fine).toBeNull();
        expect(col.strip.words).toBe('Need unknown.');
    });
});

describe('SHOW-61 a room marked fine is not counted short', () => {
    test('SHOW-61 the problem stretches and the day\'s count leave the marked times out', () => {
        const { plan, planned } = column([{ ...mark, end: '11:00' }]);
        expect(problemStretches(planned, range)).toEqual([]);
        expect(daySummary(plan).roomsUnder).toBe(0);
        const partly = column();
        expect(problemStretches(partly.planned, range).map((s) => [s.start, s.end])).toEqual([['10:15', '11:00']]);
        expect(daySummary(partly.plan).roomsUnder).toBe(1);
    });
});
