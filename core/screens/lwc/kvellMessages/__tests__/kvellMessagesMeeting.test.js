import { draftsFor, touchedBy, parseDay } from 'c/kvellMessages';
import { smallCenter, MONDAY } from 'kvell-test/testCenters';

// Every name is invented. Cara floats on shift on Mondays 7:00 to 6:00 (D195, R44).
const SUNDAY = '2026-12-06';
const center = (meetings = []) => {
    const data = smallCenter();
    return {
        ...data,
        center: { ...data.center, channels: ['email'], defaultChannel: 'email' },
        teachers: data.teachers.map((t) => ({ ...t, email: `${t.id}@example.invalid` })),
        meetings,
        messages: []
    };
};
const training = { id: 'm1', teacherId: 't-cara', name: 'Training', key: 'k1', repeats: 'dates', dates: [MONDAY], start: '10:00', end: '11:00' };
const weekly = { id: 'm2', teacherId: 't-cara', name: 'Staff meeting', key: 'k2', repeats: 'weekly', weekday: 1, dates: [], start: '13:00', end: '14:00' };

describe('MSG-63 a one-day meeting drafts its people\'s messages; a weekly one drafts nothing', () => {
    test('MSG-63 a meeting added on Monday drafts Cara\'s message for Monday, the meeting named in her day', () => {
        const change = { type: 'saveRecord', kind: 'meeting', record: { ...training, id: undefined } };
        expect(touchedBy(change, center(), SUNDAY)).toEqual([{ teacherId: 't-cara', date: MONDAY }]);
        const out = draftsFor({ before: center(), after: center([training]), change, today: SUNDAY });
        expect(out.map((d) => d.record.teacherId)).toEqual(['t-cara']);
        expect(out[0].record.body).toContain('in Training');
        expect(parseDay(out[0].record.before).some((s) => s.place === 'meeting')).toBe(false);
    });

    test('MSG-63 removing it drafts one too; a weekly meeting, added or removed, drafts nothing', () => {
        expect(touchedBy({ type: 'removeRecord', kind: 'meeting', id: 'm1' }, center([training]), SUNDAY)).toEqual([{ teacherId: 't-cara', date: MONDAY }]);
        expect(touchedBy({ type: 'saveRecord', kind: 'meeting', record: { ...weekly, id: undefined } }, center(), SUNDAY)).toEqual([]);
        expect(touchedBy({ type: 'removeRecord', kind: 'meeting', id: 'm2' }, center([weekly]), SUNDAY)).toEqual([]);
    });
});

describe('MSG-64 R45 renumbering the weeks drafts the messages of the days it changes', () => {
    test('MSG-64 a center going to a cycle, or a week numbered, moves anyone on each coming day whose week changes; nothing else about the center does', () => {
        const data = center();
        const cycled = { ...data, center: { ...data.center, id: 'ctr', cycleWeeks: 2, weekMarks: [{ date: MONDAY, week: 1 }] } };
        // Today is Thursday, Dec 10: the coming week is Dec 10 to 16.
        const days = (change, before) => touchedBy(change, before, '2026-12-10').map((t) => [t.teacherId, t.date]);
        // From every week to 2: every coming day now has a week.
        expect(days({ type: 'saveRecord', kind: 'center', record: { id: 'ctr', cycleWeeks: 2 } }, data)).toHaveLength(7);
        // Numbering next week week 1 (it was week 2): next week's days change, this week's don't.
        const renumbered = days({ type: 'saveRecord', kind: 'center', record: { id: 'ctr', weekMarks: [{ date: MONDAY, week: 1 }, { date: '2026-12-14', week: 1 }] } }, cycled);
        expect(renumbered).toEqual([[null, '2026-12-14'], [null, '2026-12-15'], [null, '2026-12-16']]);
        // From 4 weeks to 2, this week staying week 1: every coming day, since a block in week 3 stops counting.
        const four = { ...cycled, center: { ...cycled.center, cycleWeeks: 4 } };
        expect(days({ type: 'saveRecord', kind: 'center', record: { id: 'ctr', cycleWeeks: 2 } }, four)).toHaveLength(7);
        // The same cycle sent again, with no week changed: nothing.
        expect(days({ type: 'saveRecord', kind: 'center', record: { id: 'ctr', cycleWeeks: 2 } }, cycled)).toEqual([]);
        expect(days({ type: 'saveRecord', kind: 'center', record: { id: 'ctr', name: 'Elm' } }, cycled)).toEqual([]);
    });

    test('MSG-64 a teacher whose day differs between the weeks gets a message for the day renumbered; one the same every week gets none', () => {
        const data = center();
        const ana = data.usualBlocks.find((b) => b.teacherId === 't-ana' && b.weekday === 1 && b.kind === 'room');
        const before = {
            ...data,
            center: { ...data.center, id: 'ctr', cycleWeeks: 2, weekMarks: [{ date: MONDAY, week: 1 }] },
            usualBlocks: [...data.usualBlocks.map((b) => (b === ana ? { ...b, weeks: [1] } : b)), { ...ana, id: 'ana-2', roomId: 'r-pre', weeks: [2] }]
        };
        const marks = [{ date: MONDAY, week: 1 }, { date: '2026-12-14', week: 1 }];
        const change = { type: 'saveRecord', kind: 'center', record: { id: 'ctr', weekMarks: marks } };
        const after = { ...before, center: { ...before.center, weekMarks: marks } };
        const out = draftsFor({ before, after, change, today: '2026-12-10' });
        expect(out.map((d) => [d.record.teacherId, d.record.date])).toEqual([['t-ana', '2026-12-14']]);
    });
});
