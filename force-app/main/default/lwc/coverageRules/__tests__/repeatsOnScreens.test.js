import { roundUp } from 'c/kvellRoundUp';
import { touchedBy } from 'c/kvellMessages';
import { smallCenter, MONDAY } from '../../../../../../preview/testCenters';

// R23: the screens that look special days up by date treat each repeat as that day's special day.
// Every name is invented.
const FRIDAYS = { id: 's-fri', date: '2026-11-27', repeatUntil: '2027-01-29', skippedDates: ['2026-12-25'], label: 'Friday early close', closed: false, closeTime: '15:30', roomIds: [] };
const withDays = (days) => {
    const data = smallCenter();
    return { ...data, center: { ...data.center, specialDays: days } };
};

describe('R23 a repeat on every screen that names a day\'s special days', () => {
    test('Coverage\'s week and month name the repeat on each of its days, not on a day taken off it', () => {
        const view = roundUp({ data: withDays([FRIDAYS]), today: MONDAY, calendar: true });
        const friday = view.week.find((d) => d.date === '2026-12-11');
        expect(friday.special).toBe('Friday early close');
        expect(view.week.find((d) => d.date === '2026-12-10').special).toBe('');
        const christmas = view.month.days.find((d) => d.date === '2026-12-25');
        expect(christmas.label).not.toContain('Friday early close');
        expect(view.month.days.find((d) => d.date === '2026-12-18').label).toContain('Friday early close');
    });

    test('a change to a repeat drafts messages for each of its days in the coming week, as it was and as it is now', () => {
        const before = withDays([FRIDAYS]);
        const change = { type: 'saveRecord', kind: 'specialDay', record: { id: 's-fri', closeTime: '15:00' } };
        expect(touchedBy(change, before, MONDAY)).toEqual([{ teacherId: null, date: '2026-11-27' }, { teacherId: null, date: '2026-12-11' }]);
        // A new one-day special day touches its own date, as before.
        expect(touchedBy({ type: 'saveRecord', kind: 'specialDay', record: { date: '2026-12-09', closed: true } }, before, MONDAY)).toEqual([{ teacherId: null, date: '2026-12-09' }]);
        expect(touchedBy({ type: 'removeRecord', kind: 'specialDay', id: 'gone' }, before, MONDAY)).toEqual([]);
    });
});
