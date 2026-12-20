import { readTime, readDate, clock, clockSpan, shortDate, shortDateYear, longDate, fullDate, monthDay, monthYear, weekdayName, weekLabel, isDate, timeWords, oneTimeWords, localToday } from 'c/kvellDateTime';
import * as plain from 'c/kvellDateTime';
import { encode, decode } from 'c/kvellEngine';
import fs from 'fs';
import path from 'path';

// Mon, Dec 7, 2026. All example values are invented.
const TODAY = '2026-12-07';

describe('SETUP-77 one reader for a typed time: the center\'s day decides a time without AM or PM', () => {
    test.each([
        ['7:30', '07:30'], ['730a', '07:30'], ['7:30 PM', '19:30'], ['7.30 p.m.', '19:30'], ['14:00', '14:00'], ['7', '07:00'],
        ['2', '14:00'], ['2:15', '14:15'], ['5:00', '17:00'], ['6:30', '06:30'], ['6', '06:00'], ['11:30', '11:30'], ['12', '12:00'],
        ['12am', '00:00'], ['12 pm', '12:00'], ['noon', '12:00'], ['12 noon', '12:00'], ['Noon', '12:00'], ['midnight', '00:00'],
        ['1430', '14:30'], ['0530', '05:30'], ['05:00', '05:00'], ['06:30', '06:30'], ['0:30', '00:30'], ['12:30:00 PM', '12:30'],
        ['7:30:00 AM', '07:30'], ['7.45a', '07:45'], ['11:30 a.m.', '11:30'], ['2026-12-23 12:00', '12:00'], ['', ''], [null, ''], [undefined, '']
    ])('reads %p as %p', (typed, read) => {
        expect(readTime(typed)).toBe(read);
    });

    test.each(['7:75', '13pm', '13 pm', '0am', '25', '25:00', '24:00', 'soon', '7:3', '7:30x', '12.5', '9:75'])('refuses %p', (typed) => {
        expect(readTime(typed)).toBeNull();
    });

    test('SETUP-45 a number from a spreadsheet: a whole number is an hour, a fraction a time of day, a date\'s number its time', () => {
        expect([readTime(12), readTime(1), readTime(7), readTime(13), readTime(0)]).toEqual(['12:00', '13:00', '07:00', '13:00', '00:00']);
        expect([readTime(24), readTime(-1), readTime(12.5), readTime(1.5), readTime(36525.5)]).toEqual([null, null, null, null, null]);
        expect([readTime(0.75), readTime(0.3125), readTime(46272.5), readTime(36526.25)]).toEqual(['18:00', '07:30', '12:00', '06:00']);
    });

    test.each([
        ['3:00', false, { am: '03:00', pm: '15:00' }],
        ['5', false, { am: '05:00', pm: '17:00' }],
        [3, false, { am: '03:00', pm: '15:00' }],
        ['7:30', false, '07:30'],
        ['6:30', false, '06:30'],
        ['7:30', true, { am: '07:30', pm: '19:30' }],
        ['11:30', true, '11:30'],
        ['07:30', true, '07:30'],
        ['0:15', true, '00:15'],
        ['7:30 PM', true, '19:30'],
        ['17:00', false, '17:00']
    ])('IMPORT-10 asked rather than guessed: %p (12-hour sheet: %p) reads as %p', (cell, twelveHour, read) => {
        expect(readTime(cell, { unsure: 'ask', twelveHour })).toEqual(read);
    });
});

describe('SETUP-77 one reader for a typed date', () => {
    test.each([
        ['2026-12-08', '2026-12-08'], ['12/8', '2026-12-08'], ['12/8/26', '2026-12-08'], ['12-8-2027', '2027-12-08'], ['Dec 8', '2026-12-08'],
        ['Tue, Dec 8, 2026', '2026-12-08'], ['8 December', '2026-12-08'], ['December 8th', '2026-12-08'], ['today', TODAY], ['tomorrow', '2026-12-08'],
        ['Jun 11', '2027-06-11'], ['Nov 30', '2026-11-30'], ['Sept. 7 2027', '2027-09-07'], ['2/29', '2028-02-29'], ['', '']
    ])('reads %p as %p', (typed, read) => {
        expect(readDate(typed, { today: TODAY })).toBe(read);
    });

    test.each(['13/1', '2/30', '2/30/2026', 'Dec', 'Dec 8 26', 'soon', '2026-02-30', 'Dec 8 2026 9am', 'TBD', 'Smarch 3', '1/1/1800'])('refuses %p', (typed) => {
        expect(readDate(typed, { today: TODAY })).toBeNull();
    });

    test('SETUP-45 dates written the ways schools write them, a date with no year in the school year from `yearStart`', () => {
        const read = (text) => readDate(text, { yearStart: 2026 });
        expect(['2026/9/7', '9/7/2026', '09-07-2026', '9/7/26', '9/7/2026 0:00', 'Sep 7, 2026', 'Monday, September 7th 2026', '7 Sept 2026', '2026-09-07T00:00:00', 'Sep 7'].map(read)).toEqual(Array(10).fill('2026-09-07'));
        expect(read('1/18')).toBe('2027-01-18');
        expect(read('today')).toBeNull();
        // A school calendar's cell may have words after its date, or be a range: its first day. A typed date may not.
        const cell = (text) => readDate(text, { yearStart: 2026, textAfter: true });
        expect(['9/7/2026 (Labor Day)', 'Sep 7, 2026 - Labor Day', '2026-09-07 (Mon)', 'September 7-11', '9/7 - 9/11', 'Monday, September 7th 2026'].map(cell)).toEqual(Array(6).fill('2026-09-07'));
        expect([cell('Dec 21 - Jan 1'), cell('December 21-January 1'), cell('Nov 26-27'), cell('Date'), cell('Important Dates 2026-27')]).toEqual(['2026-12-21', '2026-12-21', '2026-11-26', null, null]);
        expect([read('9/7/2026 (Labor Day)'), readDate('Dec 21 - Jan 1', { today: TODAY })]).toEqual([null, null]);
        expect([readDate(46272.5), readDate(46272), readDate(7), readDate(73052)]).toEqual(['2026-09-07', '2026-09-07', null, null]);
    });

    test('with neither today nor a school year, a date without a year is not read', () => {
        expect([readDate('1/18'), readDate('today'), readDate('1/18/2027')]).toEqual([null, null, '2027-01-18']);
        expect(localToday()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    });

    test('isDate: a real date written YYYY-MM-DD', () => {
        expect(['2026-12-08', '2028-02-29', '2026-02-30', '12/8', '', null, undefined].map(isDate)).toEqual([true, true, false, false, false, false, false]);
    });
});

describe('SETUP-77 times and dates shown one way', () => {
    test.each([
        ['07:30', '7:30 AM'], ['13:05', '1:05 PM'], ['00:00', '12:00 AM'], ['00:05', '12:05 AM'], ['12:00', '12:00 PM'], ['23:55', '11:55 PM'],
        ['24:00', '12:00 AM'], [450, '7:30 AM'], [1440, '12:00 AM'], ['', ''], [undefined, ''], ['soon', ''], [-5, ''], [7.5, '']
    ])('clock(%p) is %p', (time, shown) => {
        expect(clock(time)).toBe(shown);
    });

    test.each([
        ['08:00', '09:00', '8–9 AM'], ['08:30', '09:00', '8:30–9 AM'], ['11:00', '13:00', '11 AM–1 PM'], ['15:00', '16:15', '3–4:15 PM'],
        ['07:00', '18:00', '7 AM–6 PM'], ['', '09:00', ''], ['08:00', 'soon', '']
    ])('SHOW-211 clockSpan(%p, %p) is %p, a stretch written short as Coverage\'s Week lists it (D251)', (start, end, shown) => {
        expect(clockSpan(start, end)).toBe(shown);
    });

    test('date labels, with the year only when it is not this year where today is given (U11)', () => {
        expect(shortDate('2026-12-08')).toBe('Tue, Dec 8');
        expect(shortDate('2026-12-08', TODAY)).toBe('Tue, Dec 8');
        expect(shortDate('2027-06-11', TODAY)).toBe('Fri, Jun 11, 2027');
        expect(shortDate('2027-06-11')).toBe('Fri, Jun 11');
        expect(shortDateYear('2026-12-11')).toBe('Fri, Dec 11, 2026');
        expect(longDate('2026-12-07')).toBe('Mon, Dec 7');
        expect(longDate('2027-01-04', TODAY)).toBe('Mon, Jan 4, 2027');
        expect(fullDate('2026-12-24')).toBe('Thu, Dec 24, 2026');
        expect(monthDay('2026-12-08')).toBe('Dec 8');
        expect(monthYear('2026-12-08')).toBe('December 2026');
        expect(weekdayName('2026-12-13')).toBe('Sunday');
    });

    test('a value that is not a date comes back as it was, never a thrown error', () => {
        expect([shortDate(''), shortDate(undefined), longDate('soon'), fullDate('2026-02-30'), monthDay(null)]).toEqual(['', '', 'soon', '2026-02-30', '']);
    });

    test('ROOMS-8 TEACH-13 a week is named by its dates', () => {
        expect(weekLabel('2026-12-07', '2026-12-13')).toBe('Dec 7 to 13, 2026');
        expect(weekLabel('2026-11-30', '2026-12-06')).toBe('Nov 30 to Dec 6, 2026');
        expect(weekLabel('2026-12-28', '2027-01-03')).toBe('Dec 28, 2026 to Jan 3, 2027');
    });
});

describe('SETUP-77 R11 a time that can\'t be used, in one set of words', () => {
    test.each([
        ['notOnFiveMinutes', false, 'Use times on 5-minute marks, such as 7:30 or 7:35.'],
        ['notOnFiveMinutes', true, 'Use a time on a 5-minute mark, such as 7:30 or 7:35.'],
        ['notATime', false, 'Write the times such as 7:30 AM or 2:15 PM.'],
        ['notATime', true, 'Write a time such as 7:30 AM or 2:15 PM.'],
        ['endNotAfterStart', false, 'The end time must be after the start time.'],
        [null, false, null]
    ])('%p (one time: %p) is said %p', (refused, one, words) => {
        expect(timeWords(refused, { one })).toBe(words);
    });

    test('one time checked alone', () => {
        expect([oneTimeWords('07:30'), oneTimeWords('07:32'), oneTimeWords('soon')]).toEqual([null, 'Use a time on a 5-minute mark, such as 7:30 or 7:35.', 'Write a time such as 7:30 AM or 2:15 PM.']);
    });
});

describe('SHOW-163 dates are written short, "Mar 1" style (D161)', () => {
    test('SHOW-163 SHOW-41 a day or a week in a sentence or heading is never written long: no weekday or month in full', () => {
        expect([longDate('2027-03-01', TODAY), longDate('2026-12-08', TODAY), fullDate('2027-03-01'), monthDay('2027-03-01')]).toEqual(['Mon, Mar 1, 2027', 'Tue, Dec 8', 'Mon, Mar 1, 2027', 'Mar 1']);
        const LONG = /\b(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday|January|February|March|April|June|July|August|September|October|November|December)\b/;
        for (let i = 0; i < 400; i += 13) {
            const d = new Date(Date.UTC(2026, 11, 7 + i)).toISOString().slice(0, 10);
            expect([longDate(d, TODAY), fullDate(d), weekLabel(d, new Date(Date.UTC(2026, 11, 13 + i)).toISOString().slice(0, 10))].join(' ')).not.toMatch(LONG);
        }
    });
});

describe('the plain date and time helpers answer as the rules\' own copies did, before the JavaScript rules were removed', () => {
    // core/engine/rules/tests/dateHelpers.json: their answers, recorded from the rules in JavaScript
    // (the Rust plan, step 2c). The rules in Rust are held to the same file for the helpers they have.
    const file = JSON.parse(fs.readFileSync(path.join(__dirname, '../../../../engine/rules/tests/dateHelpers.json'), 'utf8'));
    const answer = (f, args) => {
        try {
            return { value: encode(f(...args)) };
        } catch (e) {
            return { threw: e.message };
        }
    };
    test('the file holds every helper, a few hundred answers', () => {
        expect([...new Set(file.cases.map((c) => c.ask))].sort()).toEqual(['addDays', 'checkTimes', 'isDate', 'splitDates', 'toMinutes', 'toTime', 'todayIn', 'weekdayOf']);
        expect(file.cases.length).toBeGreaterThan(300);
    });
    test.each(file.cases.map((c) => [c.ask, c.with, c]))('%s(%j)', (name, _, c) => {
        expect(answer(plain[name], decode(c.with))).toEqual(c.throws ? { threw: c.throws.message } : { value: encode(decode(c.answer)) });
    });
});
