import {
    specialDayProblems, usualHours, repeatChoice, repeatFields, programProblems, placementProblems, placedHours,
    otherSpecialDays, sentSpecialDays, specialDayDraft, specialDayRecord
} from 'c/kvellCalendarRules';
import { NO_NAME } from 'c/coveragePlaces';
import { smallCenter, programCenter, SATURDAY } from '../../../../../../preview/testCenters';

// The Calendar's rules on their own: the checks Setup and the Calendar share (D109). Every name is invented.

const GYM = { id: 'p-gym', name: 'Saturday Family Gym', active: true, roomId: null, place: 'Gym', start: '09:00', end: '12:00', ageGroupId: null, childCount: null, staffNeeded: 2 };
const GYM_DAYS = { id: 'pd-gym', programId: 'p-gym', date: SATURDAY, repeatUntil: '2026-12-19', skippedDates: [], start: null, end: null };

// A center with a few special days already on the calendar.
function calendarCenter(extra = {}, rest = {}) {
    const data = smallCenter();
    data.center = {
        ...data.center,
        id: 'ctr',
        timeZone: 'America/New_York',
        specialDays: [
            { id: 's-thx', date: '2026-11-26', label: 'Thanksgiving', closed: true, roomIds: [] },
            { id: 's-pre', date: '2026-12-18', label: 'Pre-K trip', closed: true, roomIds: ['r-pre'] },
            { id: 's-early', date: '2026-12-24', label: 'Early close', closed: false, openTime: null, closeTime: '13:00', roomIds: [] },
            { id: 's-late', date: '2027-01-11', label: 'Late start', closed: false, openTime: '09:30', closeTime: null, roomIds: [] }
        ],
        ...extra
    };
    return { ...data, ...rest };
}

// A center with no special days, and these rooms.
function repeatsCenter(rooms) {
    const data = smallCenter();
    data.center = { ...data.center, id: 'ctr', timeZone: 'America/New_York', specialDays: [] };
    data.rooms = rooms;
    return data;
}

// A center with special programs placed on days.
function programsCenter(overrides = {}) {
    const data = programCenter(overrides);
    data.center = { ...data.center, id: 'ctr', timeZone: 'America/New_York', specialDays: data.center.specialDays ?? [] };
    return data;
}

describe('SETUP-41 the checks the Calendar shares with Setup (SETUP-6, SETUP-13)', () => {
    const data = calendarCenter({}, { range: { from: '2026-11-30', to: '2027-01-31' } });
    const day1 = (extra) => ({ date: '2026-12-08', label: 'X', closed: false, openTime: '', closeTime: '', roomIds: [], ...extra });
    const check = (d, others = []) => specialDayProblems(d, { data, words: { rooms: 'classes' }, others });
    const pre = { id: 'a', label: 'Trip', closed: true, roomIds: ['r-pre'] };

    test('SETUP-41 a date before those held, or on a weekday the center never opens, is refused', () => {
        expect(check(day1({ date: '2026-11-02', closed: true })).date).toBe('Kvell holds special days from Mon, Nov 30, 2026 on: choose that date or a later one.');
        expect(check(day1({ date: '2026-12-12', closed: true })).date).toBe('The center is closed on Saturdays already: a special day must change something.');
        expect(check(day1({ date: 'soon', closed: true })).date).toBe('Choose a date.');
        expect(check(day1({ closed: true, label: 'x'.repeat(81) })).label).toBe('Use 80 characters or fewer.');
    });

    test('SETUP-41 rooms other special days already close, alone or between them, are refused', () => {
        expect(check(day1({ closed: true, roomIds: ['r-pre'] }), [pre]).date).toBe('Trip already closes those classes that day: a special day must change something.');
        const tod = { id: 'b', label: 'Paint', closed: true, roomIds: ['r-tod'] };
        expect(check(day1({ closed: true, roomIds: ['r-pre', 'r-tod'] }), [pre, tod]).date).toBe('Trip and Paint already close those classes that day: a special day must change something.');
        expect(check(day1({ closed: true, roomIds: ['r-pre', 'r-tod'] }), [pre]).date).toBeUndefined();
        expect(check(day1({ closed: true }), [pre]).date).toBeUndefined();
    });

    test('SETUP-41 hours other special days already shorten as much, or the usual hours, change nothing', () => {
        const early = { id: 'c', label: 'Early', closed: false, closeTime: '12:00', roomIds: [] };
        expect(check(day1({ closeTime: '13:00' }), [early]).change).toBe("Early already shortens the center's hours that day at least as much: a special day must change something.");
        expect(check(day1({ closeTime: '11:00' }), [early]).change).toBeUndefined();
        const late = { id: 'd', label: 'Late', closed: false, openTime: '10:00', roomIds: [] };
        expect(check(day1({ openTime: '09:00' }), [late]).change).toBe("Late already shortens the center's hours that day at least as much: a special day must change something.");
        expect(check(day1({ closeTime: '13:00', roomIds: ['r-pre', 'r-tod'] }), [pre, early]).change).toBe('Trip and Early already close or shorten the hours of those classes that day at least as much: a special day must change something.');
        expect(check(day1({ openTime: '07:00', closeTime: '18:00' })).change).toBe('Those are the usual hours: a special day must change something.');
    });

    test('SETUP-41 times that leave no open hours are refused', () => {
        expect(check(day1({ openTime: '12:00', closeTime: '11:00' })).closeTime).toBe('Closing must be after opening.');
        expect(check(day1({ closeTime: '07:00' })).closeTime).toBe('That leaves no open hours. To close for the day, choose "Closed all day".');
        expect(check(day1({ openTime: '06:00' })).openTime).toBe('The center usually opens at 7:00 AM. A special day can open later, not earlier.');
        expect(check(day1({ closed: true, roomIds: ['gone', 'r-x'] })).rooms).toBe(`${NO_NAME}, ${NO_NAME} are no longer in use: untick them to save.`);
    });
});

describe('SETUP-70 a special day can repeat every week until a chosen day', () => {
    test('the shared pieces: the choice\'s words, and what a save sends about repeating', () => {
        expect(repeatChoice('2026-12-08')).toBe('Repeats every Tuesday');
        expect(repeatChoice('')).toBe('Repeats every week');
        expect(repeatFields({ repeats: true, repeatUntil: '2027-01-01' }, null)).toEqual({ repeatUntil: '2027-01-01' });
        expect(repeatFields({ repeats: false }, { skippedDates: ['2026-12-18'] })).toEqual({ repeatUntil: null, skippedDates: [] });
        expect(repeatFields({ repeats: false }, { id: 'x' })).toEqual({});
        expect(repeatFields({ repeats: false }, undefined)).toEqual({});
    });
});

describe('SETUP-6 R25 a special day stays within the usual hours of what it applies to', () => {
    const rooms = smallCenter().rooms.map((r) => (r.id === 'r-tod' ? { ...r, openTime: '06:30', closeTime: '18:30' } : r));
    const base = { label: 'x', date: '2026-12-08', closed: false, roomIds: [], repeats: false };
    const check = (d) => specialDayProblems({ ...base, ...d }, { data: repeatsCenter(rooms), words: {}, others: [] });

    test('a room\'s own hours widen what the whole center and that room may narrow; another room keeps the center\'s', () => {
        expect(usualHours(repeatsCenter(rooms))).toEqual({ open: 390, close: 1110 });
        expect(usualHours(repeatsCenter(rooms), ['r-pre'])).toEqual({ open: 420, close: 1080 });
        expect(usualHours(repeatsCenter(rooms), ['r-tod'])).toEqual({ open: 390, close: 1110 });
        expect(check({ closeTime: '18:15', roomIds: ['r-tod'] })).toEqual({});
        expect(check({ closeTime: '18:15', roomIds: ['r-pre'] }).closeTime).toBe('That room usually closes at 6:00 PM. A special day can close earlier, not later.');
        expect(check({ openTime: '06:00' }).openTime).toBe('The center usually opens at 6:30 AM. A special day can open later, not earlier.');
        expect(check({ openTime: '06:00', roomIds: ['r-tod', 'r-pre'] }).openTime).toBe('Those rooms usually open at 6:30 AM. A special day can open later, not earlier.');
        expect(check({ closeTime: '19:00', roomIds: ['r-tod', 'r-pre'] }).closeTime).toBe('Those rooms usually close at 6:30 PM. A special day can close earlier, not later.');
        // A room whose own hours can't be used counts with the center's.
        const odd = smallCenter().rooms.map((r) => (r.id === 'r-tod' ? { ...r, openTime: '06:32' } : r));
        expect(usualHours(repeatsCenter(odd))).toEqual({ open: 420, close: 1080 });
        expect(usualHours({})).toEqual({ open: 0, close: 1440 });
    });
});

describe('SETUP-83 SETUP-87 a special program and placing it on days', () => {
    test('SETUP-83 the checks: one way for where and one for who, hours on 5-minute marks and in order, names not repeated', () => {
        const data = programsCenter();
        const ok = { name: 'Story Hour', where: 'place', place: 'Library', roomId: '', start: '10:00', end: '11:00', who: 'staff', staffNeeded: '1', ageGroupId: '', childCount: '' };
        expect(programProblems(ok, { data })).toEqual({});
        expect(programProblems({ ...ok, name: 'saturday family gym' }, { data })).toEqual({ name: 'There is already a special program called saturday family gym.' });
        expect(programProblems({ ...ok, id: 'p-gym', name: 'Saturday Family Gym' }, { data })).toEqual({});
        expect(programProblems({ ...ok, where: 'room', roomId: '' }, { data })).toEqual({ roomId: 'Choose a room.' });
        const gone = programsCenter({ rooms: [...data.rooms, { id: 'r-old', name: 'Old Room', active: false, ageGroupIds: [] }] });
        expect(programProblems({ ...ok, where: 'room', roomId: 'r-old' }, { data: gone })).toEqual({ roomId: 'Old Room is no longer in use: choose another.' });
        expect(programProblems({ ...ok, place: '  ' }, { data })).toEqual({ place: 'Type where it is, such as Gym.' });
        expect(programProblems({ ...ok, start: '10:02' }, { data })).toEqual({ start: 'Use a time on a 5-minute mark, such as 7:30 or 7:35.' });
        expect(programProblems({ ...ok, end: '09:00' }, { data })).toEqual({ end: 'It must end after it starts.' });
        expect(programProblems({ ...ok, staffNeeded: '0' }, { data })).toEqual({ staffNeeded: 'Enter how many staff it needs, a whole number from 1 to 999.' });
        expect(programProblems({ ...ok, staffNeeded: '1.5' }, { data })).toEqual({ staffNeeded: 'Enter how many staff it needs, a whole number from 1 to 999.' });
        expect(programProblems({ ...ok, who: 'group', ageGroupId: '', childCount: '' }, { data })).toEqual({
            ageGroupId: 'Choose an age group.',
            childCount: 'Enter how many children, a whole number from 1 to 999.'
        });
        expect(programProblems({ ...ok, name: 'x'.repeat(81) }, { data }).name).toBe('Use 80 characters or fewer.');
    });

    test('SETUP-87 a program and a date are needed; hours on marks and in order (blank ones its usual); a last day after the first; never twice on one date; never before the dates held', () => {
        const data = programsCenter();
        const ok = { programId: 'p-gym', date: '2027-01-09', start: '', end: '', repeats: false, repeatUntil: '' };
        expect(placementProblems(ok, { data })).toEqual({});
        expect(placementProblems({ ...ok, programId: '' }, { data })).toEqual({ programId: 'Choose a special program.' });
        expect(placementProblems({ ...ok, date: '' }, { data })).toEqual({ date: 'Choose a date.' });
        expect(placementProblems({ ...ok, start: '12:30' }, { data })).toEqual({ start: 'It must end after it starts: it usually runs 9:00 AM to 12:00 PM.' });
        expect(placementProblems({ ...ok, start: '11:00', end: '10:00' }, { data })).toEqual({ end: 'It must end after it starts.' });
        expect(placementProblems({ ...ok, end: '10:03' }, { data })).toEqual({ end: 'Use a time on a 5-minute mark, such as 7:30 or 7:35.' });
        expect(placementProblems({ ...ok, repeats: true }, { data })).toEqual({ repeatUntil: 'Choose the last day it repeats.' });
        expect(placementProblems({ ...ok, repeats: true, repeatUntil: '2027-01-09' }, { data })).toEqual({ repeatUntil: 'Choose a day after Sat, Jan 9, 2027.' });
        expect(placementProblems({ ...ok, date: '2026-12-19' }, { data })).toEqual({ date: 'Saturday Family Gym is already on Sat, Dec 19, 2026.' });
        expect(placementProblems({ ...ok, date: '2026-12-05', repeats: true, repeatUntil: '2027-01-02' }, { data })).toEqual({ date: 'Saturday Family Gym is already on Sat, Dec 12, 2026.' });
        // A day taken off the repeat is free again; a day being changed isn't checked against itself.
        const off = programsCenter({ programDays: [{ ...GYM_DAYS, skippedDates: ['2026-12-19'] }] });
        expect(placementProblems({ ...ok, date: '2026-12-19' }, { data: off })).toEqual({});
        expect(placementProblems({ ...ok, id: 'pd-gym', date: SATURDAY, repeats: true, repeatUntil: '2027-01-30' }, { data })).toEqual({});
        expect(placementProblems(ok, { data: { ...data, range: { from: '2027-02-01', to: '2027-06-30' } } })).toEqual({ date: 'Kvell holds days from Mon, Feb 1, 2027 on: choose that date or a later one.' });
        expect(placedHours({ start: '10:00', end: null }, GYM)).toEqual({ start: '10:00', end: '12:00' });
    });
});

describe('SETUP-7 a new special day sent and not yet saved counts among the others', () => {
    const FRIDAYS = { id: 's-fri', date: '2026-12-04', repeatUntil: '2027-01-29', skippedDates: ['2026-12-25'], label: 'Friday early close', closed: false, openTime: null, closeTime: '15:30', roomIds: [] };
    const data = calendarCenter({ specialDays: [FRIDAYS] });
    const snow = { date: '2026-12-08', label: 'Snow', closed: true, openTime: null, closeTime: null, roomIds: [] };

    test('SETUP-7 the special days a screen sent, from its saves waiting for an answer: new ones only, a file\'s days included, until the records hold them', () => {
        const pending = {
            one: { change: { type: 'saveRecord', kind: 'specialDay', record: snow }, matches: () => false },
            held: { change: { type: 'saveRecord', kind: 'specialDay', record: { ...snow, id: 's-1' } }, matches: () => false },
            done: { change: { type: 'saveRecord', kind: 'specialDay', record: { ...snow, label: 'Saved' } }, matches: () => true },
            file: { change: { type: 'saveRecords', changes: [{ type: 'saveRecord', kind: 'specialDay', record: { ...snow, date: '2026-12-09' } }, { type: 'removeRecord', kind: 'cover', id: 'c1' }] }, matches: () => false },
            other: { change: { type: 'saveRecord', kind: 'program', record: { name: 'Gym' } }, matches: () => false }
        };
        expect(sentSpecialDays(pending, data)).toEqual([{ ...snow, id: 'sent:one:0' }, { ...snow, date: '2026-12-09', id: 'sent:file:0' }]);
        expect(sentSpecialDays({}, data)).toEqual([]);
    });

    test('SETUP-7 SETUP-6 the others: the records\' (a repeat on every day it applies) and those sent, never the day itself; so the same day again is refused', () => {
        expect(otherSpecialDays({ date: '2026-12-11' }, data).map((d) => d.id)).toEqual(['s-fri']);
        expect(otherSpecialDays({ id: 's-fri', date: '2026-12-11' }, data)).toEqual([]);
        expect(otherSpecialDays({ date: '2026-12-25' }, data)).toEqual([]);
        const sent = [{ ...snow, id: 'sent:a:0' }];
        const again = { ...snow, repeats: false };
        expect(specialDayProblems(again, { data, words: {}, others: otherSpecialDays(again, data, sent) }).date).toBe('Snow already closes the center that day: a special day must change something.');
        expect(specialDayProblems(again, { data, words: {}, others: otherSpecialDays(again, data) })).toEqual({});
    });
});

describe('SETUP-5 SETUP-70 a special day\'s draft, and the record it saves', () => {
    test('SETUP-5 a new draft is closed all day for the whole center; a held day opens as it is', () => {
        expect(specialDayDraft(null, '2026-12-08')).toEqual({ date: '2026-12-08', label: '', closed: true, openTime: '', closeTime: '', roomIds: [], repeats: false, repeatUntil: '' });
        expect(specialDayDraft(null).date).toBe('');
        const held = { id: 's1', date: '2026-12-04', repeatUntil: '2027-01-29', label: ' Early ', closed: false, openTime: null, closeTime: '15:30', roomIds: ['r-pre'] };
        expect(specialDayDraft(held)).toEqual({ id: 's1', original: 'Early', date: '2026-12-04', label: ' Early ', closed: false, openTime: '', closeTime: '15:30', roomIds: ['r-pre'], repeats: true, repeatUntil: '2027-01-29' });
        expect(specialDayDraft({ id: 's2', date: '2026-12-04' }).original).toBe('Special day');
    });

    test('SETUP-70 the record: its name trimmed, times only when it doesn\'t close, its last day when it repeats, and none when a repeat is turned off', () => {
        const draft = { date: '2026-12-08', label: ' Snow ', closed: true, openTime: '09:00', closeTime: '', roomIds: [], repeats: false, repeatUntil: '' };
        expect(specialDayRecord(draft)).toEqual({ date: '2026-12-08', label: 'Snow', closed: true, openTime: null, closeTime: null, roomIds: [] });
        expect(specialDayRecord({ ...draft, id: 's1', closed: false, openTime: '09:00', repeats: true, repeatUntil: '2027-01-05' })).toEqual({
            id: 's1', date: '2026-12-08', label: 'Snow', closed: false, openTime: '09:00', closeTime: null, roomIds: [], repeatUntil: '2027-01-05'
        });
        expect(specialDayRecord({ ...draft, id: 's1' }, { id: 's1', repeatUntil: '2027-01-05' })).toMatchObject({ repeatUntil: null, skippedDates: [] });
    });
});
