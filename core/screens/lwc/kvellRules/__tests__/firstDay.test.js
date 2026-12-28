import { planDay, teachersAsOf, coverFor, activeOn, hasLeft, startsOn, choosable, onTheList } from 'kvell-test/testRules';
import { smallCenter, MONDAY } from 'kvell-test/testCenters';

// R5 (DATA-68): a teacher's first day. Ben starts Tuesday 8 December 2026, the day after MONDAY. Every name is invented.
const TUESDAY = '2026-12-08';
const BEN = { id: 't-ben', name: 'Ben Sample', role: 'assistant', active: true, firstDay: TUESDAY };

function center(over = {}) {
    const data = smallCenter(over);
    const blocks = data.usualBlocks.flatMap((b) => [b, { ...b, id: `${b.id}-tue`, weekday: 2 }]);
    return { ...data, teachers: data.teachers.map((t) => (t.id === 't-ben' ? BEN : t)), usualBlocks: blocks };
}

describe('DATA-68 active, and gone, are two questions', () => {
    test('R5 active from the first day on; before it not active, and not gone', () => {
        expect([activeOn(BEN, MONDAY), activeOn(BEN, TUESDAY), activeOn(BEN, '2026-12-09')]).toEqual([false, true, true]);
        expect([hasLeft(BEN, MONDAY), hasLeft(BEN, TUESDAY)]).toEqual([false, false]);
        const both = { ...BEN, inactiveFrom: '2026-12-09' };
        expect([activeOn(both, TUESDAY), activeOn(both, '2026-12-09'), hasLeft(both, MONDAY), hasLeft(both, '2026-12-09')]).toEqual([true, false, false, true]);
    });

    test('R5 someone marked inactive has gone, and so has nobody at all; no first day means always', () => {
        expect([hasLeft({ ...BEN, active: false }, MONDAY), hasLeft(null, MONDAY), hasLeft({}, MONDAY)]).toEqual([true, true, false]);
        expect([activeOn({ ...BEN, firstDay: null }, '2020-01-06'), activeOn({ ...BEN, firstDay: 'soon' }, '2020-01-06')]).toEqual([true, true]);
    });

    test('R5 the records as of a day before it keep them as they are, the very same records', () => {
        const data = center();
        expect(teachersAsOf(data, MONDAY)).toBe(data);
    });
});

describe('DATA-68 a plan counts them from their first day', () => {
    const inTod = (data, date) => planDay(data, date).teachers.find((t) => t.teacherId === 't-ben').segments.some((s) => s.roomId === 'r-tod');

    test('R5 R12 their usual schedule waits for it, with no problem to say', () => {
        expect([inTod(center(), MONDAY), inTod(center(), TUESDAY)]).toEqual([false, true]);
        expect([planDay(center(), MONDAY).problems, planDay(center(), TUESDAY).problems]).toEqual([[], []]);
    });

    test('R5 R12 a cover before it fills nothing, and is said', () => {
        const data = center({ covers: [{ id: 'c1', teacherId: 't-ben', roomId: 'r-pre', date: MONDAY, start: '09:00', end: '10:00' }] });
        expect(planDay(data, MONDAY).problems).toEqual([expect.objectContaining({ kind: 'notStarted', teacherId: 't-ben', coverId: 'c1' })]);
    });

    test('R5 R14 they are offered as cover from it on, never before', () => {
        const offered = (date) => coverFor(center(), date, 'r-pre', '09:00', '10:00').options.some((o) => o.teacherId === 't-ben');
        expect([offered(MONDAY), offered(TUESDAY)]).toEqual([false, true]);
    });
});

describe('DATA-68 what the screens ask', () => {
    test('DATA-68 TEACH-670 a choice for a date leaves them out before it; a plain list of names keeps them, and never someone gone or erased', () => {
        expect([choosable(BEN, MONDAY), choosable(BEN, TUESDAY), onTheList(BEN, MONDAY)]).toEqual([false, true, true]);
        expect([onTheList({ ...BEN, active: false }, MONDAY), onTheList({ ...BEN, erased: true }, MONDAY), onTheList(null, MONDAY)]).toEqual([false, false, false]);
    });

    test('DATA-68 the day they start is said only while it is still to come and they have not left', () => {
        expect([startsOn(BEN, MONDAY), startsOn(BEN, TUESDAY), startsOn({ ...BEN, active: false }, MONDAY), startsOn({ ...BEN, firstDay: null }, MONDAY), startsOn({ ...BEN, firstDay: 'soon' }, MONDAY), startsOn(null, MONDAY)])
            .toEqual([TUESDAY, null, null, null, null, null]);
    });
});
