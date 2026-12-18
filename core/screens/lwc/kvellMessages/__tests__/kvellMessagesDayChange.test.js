import { draftsFor, touchedBy, parseDay } from 'c/kvellMessages';
import { smallCenter, MONDAY } from 'kvell-test/testCenters';

// Every name is invented. Cara floats on shift on Mondays 7:00 to 6:00, with a break 12:30 to 1:00 (D195, R43).
const SUNDAY = '2026-12-06';
const center = (dayChanges = []) => {
    const data = smallCenter();
    return {
        ...data,
        center: { ...data.center, channels: ['email'], defaultChannel: 'email' },
        teachers: data.teachers.map((t) => ({ ...t, email: `${t.id}@example.invalid` })),
        usualBlocks: [...data.usualBlocks, { id: 'b5', teacherId: 't-cara', kind: 'break', weekday: 1, start: '12:30', end: '13:00' }],
        dayChanges,
        messages: []
    };
};
const skip = { id: 'dc1', teacherId: 't-cara', date: MONDAY, kind: 'break', usualStart: '12:30', usualEnd: '13:00', start: null, end: null };

describe('MSG-62 a day change drafts that teacher\'s message', () => {
    test('MSG-62 a break skipped for the day drafts Cara\'s message, her day before keeping the break', () => {
        const change = { type: 'saveRecord', kind: 'dayChange', record: { ...skip, id: undefined } };
        expect(touchedBy(change, center(), SUNDAY)).toEqual([{ teacherId: 't-cara', date: MONDAY }]);
        const out = draftsFor({ before: center(), after: center([skip]), change, today: SUNDAY });
        expect(out.map((d) => d.record.teacherId)).toEqual(['t-cara']);
        expect(parseDay(out[0].record.before)).toEqual(expect.arrayContaining([expect.objectContaining({ place: 'break', start: '12:30', end: '13:00' })]));
    });

    test('MSG-62 put back to usual, the day change removed, drafts one too, found by the record held before', () => {
        const change = { type: 'removeRecord', kind: 'dayChange', id: 'dc1' };
        expect(touchedBy(change, center([skip]), SUNDAY)).toEqual([{ teacherId: 't-cara', date: MONDAY }]);
        const out = draftsFor({ before: center([skip]), after: center(), change, today: SUNDAY });
        expect(out.map((d) => d.record.teacherId)).toEqual(['t-cara']);
    });
});
