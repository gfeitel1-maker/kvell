// TEACH-670 (HIST-29): who could cover, go in or stand in never holds a person whose details were erased, though
// they still count on the days they worked (TEACH-671). Every name is invented.
import { choosable, activeOn, coverFor, couldGoIn, standInFor } from 'kvell-test/testRules';
import { smallCenter, MONDAY } from 'kvell-test/testCenters';

// Cara, the float, left on Tuesday, Dec 8 and was erased; on Monday she was still on shift.
const FORMER = { id: 't-cara', name: 'Former teacher', role: 'float', active: true, inactiveFrom: '2026-12-08', erased: true };
const center = (more = {}) =>
    smallCenter({
        teachers: smallCenter().teachers.map((t) => (t.id === 't-cara' ? FORMER : t)),
        absences: [{ id: 'ab1', teacherId: 't-dov', date: MONDAY, start: null, end: null, reason: 'Sick' }],
        ...more
    });
const ids = (list) => list.map((o) => o.teacherId);

describe('TEACH-670 an erased person is never chosen', () => {
    test('TEACH-670 TEACH-671 choosable: active that day and not erased; activeOn alone still counts them on the days they worked', () => {
        expect(activeOn(FORMER, MONDAY)).toBe(true);
        expect(choosable(FORMER, MONDAY)).toBe(false);
        expect(choosable({ ...FORMER, erased: false }, MONDAY)).toBe(true);
        expect(choosable({ ...FORMER, erased: false }, '2026-12-08')).toBe(false);
        expect(choosable(null, MONDAY)).toBe(false);
    });

    test('TEACH-670 Assign cover and who could go in leave them out', () => {
        const kept = smallCenter({ absences: center().absences });
        expect(ids(coverFor(kept, MONDAY, 'r-pre', '09:00', '10:00').options)).toContain('t-cara');
        expect(ids(couldGoIn(kept, MONDAY, 'r-pre', '09:00', '10:00'))).toContain('t-cara');
        expect(ids(coverFor(center(), MONDAY, 'r-pre', '09:00', '10:00').options)).not.toContain('t-cara');
        expect(ids(couldGoIn(center(), MONDAY, 'r-pre', '09:00', '10:00'))).not.toContain('t-cara');
    });

    test('TEACH-670 nobody erased is offered to stand in, and nobody is offered in an erased person\'s place', () => {
        const kept = smallCenter({ absences: center().absences });
        expect(ids(standInFor(kept, MONDAY, 't-dov').options)).toContain('t-cara');
        expect(ids(standInFor(center(), MONDAY, 't-dov').options)).not.toContain('t-cara');
        const gone = center({
            teachers: smallCenter().teachers.map((t) => (t.id === 't-dov' ? { ...t, name: 'Former teacher', inactiveFrom: '2026-12-08', erased: true } : t))
        });
        expect(standInFor(gone, MONDAY, 't-dov').options).toEqual([]);
        for (const s of standInFor(gone, MONDAY, 't-dov').shifts) expect(s.options).toEqual([]);
    });
});
