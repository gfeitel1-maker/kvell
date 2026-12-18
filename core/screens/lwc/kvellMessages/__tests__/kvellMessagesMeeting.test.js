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
