import { importPlan, eventRecords, dayOutcome, importTimeProblem, guessWords, KINDS } from 'c/kvellCalendarPlan';
import { smallCenter } from 'kvell-test/testCenters';

// The plan for a school's calendar dropped in on the Calendar, on its own: which events become which
// special days. Every name is invented.

const FROM = '2026-09-01';
const TO = '2027-08-31';

function center(specialDays = [], range = null) {
    const data = smallCenter();
    data.center = { ...data.center, id: 'ctr', timeZone: 'America/New_York', specialDays };
    if (range) data.range = range;
    return data;
}

/** An event as kvellCalendarFile reads it: an all-day event from `start` to `end` (both included). */
const ev = (name, start, end = start, more = {}) => ({ name, start, end, startTime: null, endTime: null, rule: null, ...more });

describe('SETUP-47 which days a file adds', () => {
    test('SETUP-47 each event\'s open days in the school year, said with what is left out and why', () => {
        const data = center([{ id: 's-thx', date: '2026-11-26', label: 'Thanksgiving', closed: true, roomIds: [] }], { from: '2026-09-07', to: '2027-08-31' });
        const read = {
            events: [
                ev('Thanksgiving break', '2026-11-26', '2026-11-29'),
                ev('Teacher planning day', '2026-11-27'),
                ev('Labor Day', '2026-09-07'),
                ev('Summer camp kickoff', '2026-09-03'),
                ev('Old field day', '2025-06-01'),
                ev('Spirit week', '2027-02-01', '2027-02-05')
            ],
            unreadRows: [4]
        };
        const plan = importPlan(read, { data, from: FROM, to: TO });
        expect([plan.outside, plan.unreadRows, plan.unread]).toEqual([1, [4], []]);
        expect(plan.rows.map((r) => [r.key, r.name, r.when, r.kind, r.facts, r.adds])).toEqual([
            ['ev-0', 'Thanksgiving break', 'Thu, Nov 26 to Sun, Nov 29', 'closed', '2 days, plus 2 already closed · 1 already on the calendar', ['2026-11-27']],
            ['ev-1', 'Teacher planning day', 'Fri, Nov 27', 'closed', '1 day · already added from this file', []],
            ['ev-2', 'Labor Day', 'Mon, Sep 7', 'closed', '1 day', ['2026-09-07']],
            ['ev-3', 'Summer camp kickoff', 'Thu, Sep 3', 'none', '1 day', []],
            ['ev-5', 'Spirit week', 'Mon, Feb 1 to Fri, Feb 5', 'none', '5 days', []]
        ]);
        expect(plan.rows[0].records).toEqual([{ label: 'Thanksgiving break', closed: true, openTime: null, closeTime: null, roomIds: [], date: '2026-11-27', fromCalendar: expect.any(String) }]);
        const before = importPlan({ events: [ev('Labor Day', '2026-09-07'), ev('Field trip day off', '2026-09-04')] }, { data, from: FROM, to: TO });
        // A day before the dates Kvell holds is added like any other (SETUP-13).
        expect([before.rows[1].facts, before.rows[1].adds]).toEqual(['1 day', ['2026-09-04']]);
    });

    test('SETUP-46 SETUP-47 the admin\'s change replaces the guess; an early release needs a time inside the usual hours', () => {
        const data = center();
        const read = { events: [ev('Early release', '2026-12-09'), ev('Snow', '2026-12-10')] };
        const guessed = importPlan(read, { data, from: FROM, to: TO });
        expect(guessed.rows.map((r) => [r.kind, r.time, r.problem, r.edited, r.adds.length])).toEqual([['early', '', 'Choose the time it closes.', false, 0], ['none', '', null, false, 0]]);
        const edited = importPlan(read, { data, from: FROM, to: TO, edits: { 'ev-0': { kind: 'early', time: '12:00' }, 'ev-1': { kind: 'closed' } } });
        expect(edited.rows.map((r) => [r.kind, r.time, r.problem, r.edited, r.guess, r.adds])).toEqual([
            ['early', '12:00', null, true, 'Early release at 12:00 PM', ['2026-12-09']],
            ['closed', '', null, true, 'Closed', ['2026-12-10']]
        ]);
        expect(edited.rows[0].records[0]).toMatchObject({ closed: false, openTime: null, closeTime: '12:00' });
        expect(importTimeProblem('early', '19:00', data)).toBe('Choose a time inside the usual hours (7:00 AM to 6:00 PM).');
        expect(importTimeProblem('late', '09:02', data)).toBe('Use a time on a 5-minute mark, such as 7:30 or 7:35.');
        expect(importTimeProblem('late', '', data)).toBe('Choose the time it opens.');
        expect(importTimeProblem('closed', '', data)).toBeNull();
        expect([guessWords('late', '10:00'), guessWords('none', '')]).toEqual(['Opens late at 10:00 AM', 'Not a closure']);
        expect(KINDS.map((k) => k.label)).toEqual(['Closed', 'Early release', 'Opens late', 'Not a closure']);
    });

    test('SETUP-47 a day is already on the calendar when a whole-center special day closes it, has its name, or shortens it as much', () => {
        const data = center([
            { id: 'a', date: '2026-12-09', label: 'Pipes', closed: true, roomIds: [] },
            { id: 'b', date: '2026-12-10', label: 'Early close', closed: false, closeTime: '12:00', roomIds: [] },
            { id: 'c', date: '2026-12-11', label: 'Pre-K trip', closed: true, roomIds: ['r-pre'] }
        ]);
        const none = new Map();
        expect(dayOutcome('2026-12-09', { kind: 'early', time: '13:00', name: 'Half day' }, data, none)).toBe('already');
        expect(dayOutcome('2026-12-10', { kind: 'early', time: '13:00', name: 'Half day' }, data, none)).toBe('already');
        expect(dayOutcome('2026-12-10', { kind: 'early', time: '11:00', name: 'Half day' }, data, none)).toBe('add');
        expect(dayOutcome('2026-12-10', { kind: 'closed', time: '', name: 'early close' }, data, none)).toBe('already');
        expect(dayOutcome('2026-12-11', { kind: 'closed', time: '', name: 'Snow' }, data, none)).toBe('add');
        expect(dayOutcome('2026-12-11', { kind: 'late', time: '09:00', name: 'Snow' }, data, new Map([['2026-12-11', ['closed']]]))).toBe('twice');
    });
});

describe('SETUP-73 a school calendar\'s weekly events become repeats', () => {
    test('SETUP-73 one repeat for each weekday, a week left out kept as a day taken off; anything else a day each', () => {
        const record = { label: 'Friday early close', closed: false, openTime: null, closeTime: '15:30', roomIds: [] };
        const weekly = ev('Friday early close', '2026-12-04', '2026-12-04', { rule: { freq: 'WEEKLY', interval: 1, byDay: [], until: null, count: null } });
        expect(eventRecords(weekly, ['2026-12-04', '2026-12-11', '2026-12-25', '2027-01-01'], record)).toEqual([
            { ...record, date: '2026-12-04', repeatUntil: '2027-01-01', skippedDates: ['2026-12-18'] }
        ]);
        expect(eventRecords(weekly, ['2026-12-04'], record)).toEqual([{ ...record, date: '2026-12-04' }]);
        expect(eventRecords(ev('Break', '2026-12-21', '2026-12-22'), ['2026-12-21', '2026-12-22'], record)).toEqual([{ ...record, date: '2026-12-21' }, { ...record, date: '2026-12-22' }]);
        const plan = importPlan({ events: [{ ...weekly, name: 'Early release at 3:30' }] }, { data: center(), from: '2026-12-01', to: '2026-12-31' });
        expect(plan.rows[0].facts).toBe('4 days · repeats weekly');
        expect(plan.rows[0].records).toEqual([{ label: 'Early release at 3:30', closed: false, openTime: null, closeTime: '15:30', roomIds: [], date: '2026-12-04', repeatUntil: '2026-12-25', fromCalendar: expect.any(String) }]);
    });
});
