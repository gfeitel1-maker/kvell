import {
    readCalendarFile, readIcs, readCsv, csvRows, csvColumns, readDate, readTime, timeInText, guessEvent, eventDates,
    fileKind, dateOf, plusDays, weekdayNumber, datesBetween
} from 'c/kvellCalendarFile';

const NY = 'America/New_York';
const ics = (...events) => ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Example//Invented//EN', ...events.flat(), 'END:VCALENDAR'].join('\r\n');
const vevent = (...lines) => ['BEGIN:VEVENT', ...lines, 'END:VEVENT'];
const YEAR = ['2026-09-01', '2027-08-31'];

describe('SETUP-44 reading an iCalendar file', () => {
    test('SETUP-44 an all-day event: DTEND is the day after, so a one-day event is one day', () => {
        const [e] = readIcs(ics(vevent('SUMMARY:Labor Day', 'DTSTART;VALUE=DATE:20260907', 'DTEND;VALUE=DATE:20260908')), { zone: NY });
        expect(e).toMatchObject({ name: 'Labor Day', start: '2026-09-07', end: '2026-09-07', startTime: null, endTime: null });
    });

    test('SETUP-44 a multi-day all-day range ends the day before DTEND', () => {
        const [e] = readIcs(ics(vevent('SUMMARY:Winter break', 'DTSTART;VALUE=DATE:20261221', 'DTEND;VALUE=DATE:20270102')));
        expect([e.start, e.end]).toEqual(['2026-12-21', '2027-01-01']);
    });

    test('SETUP-44 a date written without VALUE=DATE is still a whole day, and no DTEND means one day', () => {
        const [e] = readIcs(ics(vevent('SUMMARY:No school', 'DTSTART:20261111')));
        expect(e).toMatchObject({ start: '2026-11-11', end: '2026-11-11', startTime: null });
    });

    test('SETUP-44 a UTC time (Z) is moved into the center\'s time zone, across the date line too', () => {
        const [a, b] = readIcs(ics(
            vevent('SUMMARY:Early dismissal', 'DTSTART:20261023T160000Z', 'DTEND:20261023T163000Z'),
            vevent('SUMMARY:Late night', 'DTSTART:20261024T020000Z', 'DTEND:20261024T030000Z')
        ), { zone: NY });
        expect(a).toMatchObject({ start: '2026-10-23', startTime: '12:00', endTime: '12:30' });
        expect(b).toMatchObject({ start: '2026-10-23', startTime: '22:00' }); // 2am UTC is 10pm the day before in New York
    });

    test('SETUP-44 a TZID time is read in its zone and moved into the center\'s; Outlook\'s Windows zone names are known', () => {
        const [a, b, c] = readIcs(ics(
            vevent('SUMMARY:Early release', 'DTSTART;TZID=America/Chicago:20261204T110000', 'DTEND;TZID=America/Chicago:20261204T113000'),
            vevent('SUMMARY:Early release', 'DTSTART;TZID="Pacific Standard Time":20270115T090000'),
            vevent('SUMMARY:Early release', 'DTSTART;TZID=America/New_York:20261204T120000')
        ), { zone: NY });
        expect(a.startTime).toBe('12:00');
        expect(b.startTime).toBe('12:00');
        expect(c.startTime).toBe('12:00');
    });

    test('SETUP-44 a time with no zone, or a zone the browser doesn\'t know, is the center\'s own time', () => {
        const [a, b] = readIcs(ics(
            vevent('SUMMARY:A', 'DTSTART:20261204T120000'),
            vevent('SUMMARY:B', 'DTSTART;TZID=Nowhere/Invented:20261204T120000')
        ), { zone: NY });
        expect([a.startTime, b.startTime]).toEqual(['12:00', '12:00']);
    });

    test('SETUP-44 the clocks changing is handled: a summer UTC time and a winter one both read as noon', () => {
        const [summer, winter] = readIcs(ics(
            vevent('SUMMARY:S', 'DTSTART:20260910T160000Z'),
            vevent('SUMMARY:W', 'DTSTART:20270114T170000Z')
        ), { zone: NY });
        expect([summer.startTime, winter.startTime]).toEqual(['12:00', '12:00']);
    });

    test('SETUP-44 a timed event ending at midnight ends the day before; one over several days covers each', () => {
        const [a, b] = readIcs(ics(
            vevent('SUMMARY:A', 'DTSTART:20261204T180000', 'DTEND:20261205T000000'),
            vevent('SUMMARY:B', 'DTSTART:20261207T080000', 'DTEND:20261209T170000')
        ));
        expect([a.start, a.end]).toEqual(['2026-12-04', '2026-12-04']);
        expect([b.start, b.end]).toEqual(['2026-12-07', '2026-12-09']);
    });

    test('SETUP-44 DURATION stands in for DTEND', () => {
        const [a, b] = readIcs(ics(
            vevent('SUMMARY:Break', 'DTSTART;VALUE=DATE:20270405', 'DURATION:P5D'),
            vevent('SUMMARY:Short', 'DTSTART:20270405T110000', 'DURATION:PT1H30M')
        ));
        expect([a.start, a.end]).toEqual(['2027-04-05', '2027-04-09']);
        expect([b.startTime, b.endTime]).toEqual(['11:00', '12:30']);
    });

    test('SETUP-44 folded lines are joined, escaped commas and semicolons read as written, Windows line endings and a BOM are fine', () => {
        const text = `\uFEFF${ics(vevent('SUMMARY:Thanksgiving break\\, no school\\; offi', ' ce closed too \\\\ really\\nyes', 'DTSTART;VALUE=DATE:20261126'))}`;
        const [e] = readIcs(text);
        expect(e.name).toBe('Thanksgiving break, no school; office closed too \\ really\nyes');
    });

    test('SETUP-44 a cancelled event is left out, and an alarm inside an event doesn\'t change it', () => {
        const events = readIcs(ics(
            vevent('SUMMARY:Gone', 'STATUS:CANCELLED', 'DTSTART;VALUE=DATE:20261001'),
            vevent('SUMMARY:Kept', 'DTSTART;VALUE=DATE:20261002', 'BEGIN:VALARM', 'SUMMARY:Reminder', 'DTSTART:20200101T000000', 'END:VALARM')
        ));
        expect(events.map((e) => [e.name, e.start])).toEqual([['Kept', '2026-10-02']]);
    });

    test('SETUP-44 lines it can\'t read, an event with no start and one with a broken date are skipped', () => {
        const events = readIcs(ics('garbage line', vevent('SUMMARY:No start'), vevent('SUMMARY:Bad', 'DTSTART:20261340'), vevent('DTSTART:20261005')));
        expect(events).toEqual([expect.objectContaining({ name: '', start: '2026-10-05' })]);
    });

    test('SETUP-44 a weekly repeat is expanded within the school year, with its skipped dates (EXDATE) left out', () => {
        const [e] = readIcs(ics(vevent('SUMMARY:Early release', 'DTSTART;TZID=America/New_York:20260904T120000', 'RRULE:FREQ=WEEKLY;BYDAY=FR;UNTIL=20261002T235959Z', 'EXDATE;TZID=America/New_York:20260918T120000')), { zone: NY });
        expect(eventDates(e, ...YEAR)).toEqual({ dates: ['2026-09-04', '2026-09-11', '2026-09-25', '2026-10-02'], unread: null });
    });

    test('SETUP-44 a weekly repeat on several days, every other week, with a count', () => {
        const [e] = readIcs(ics(vevent('SUMMARY:X', 'DTSTART;VALUE=DATE:20260902', 'RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE;COUNT=3')));
        // Starts on a Wednesday: that week's Monday is before the start and doesn't count.
        expect(eventDates(e, ...YEAR).dates).toEqual(['2026-09-02', '2026-09-14', '2026-09-16']);
    });

    test('SETUP-44 a weekly repeat with no BYDAY repeats on its own weekday, stopping at the school year\'s end', () => {
        const [e] = readIcs(ics(vevent('SUMMARY:X', 'DTSTART;VALUE=DATE:20270811', 'RRULE:FREQ=WEEKLY')));
        expect(eventDates(e, ...YEAR).dates).toEqual(['2027-08-11', '2027-08-18', '2027-08-25']);
    });

    test('SETUP-44 a daily repeat, and a yearly one (only its dates in the school year count)', () => {
        const [d, y] = readIcs(ics(
            vevent('SUMMARY:Camp week', 'DTSTART;VALUE=DATE:20270614', 'RRULE:FREQ=DAILY;COUNT=5'),
            vevent('SUMMARY:Founders day', 'DTSTART;VALUE=DATE:20190310', 'RRULE:FREQ=YEARLY')
        ));
        expect(eventDates(d, ...YEAR).dates).toEqual(['2027-06-14', '2027-06-15', '2027-06-16', '2027-06-17', '2027-06-18']);
        expect(eventDates(y, ...YEAR).dates).toEqual(['2027-03-10']);
    });

    test('SETUP-44 a daily repeat ending on UNTIL', () => {
        const [d] = readIcs(ics(vevent('SUMMARY:X', 'DTSTART;VALUE=DATE:20261228', 'RRULE:FREQ=DAILY;INTERVAL=2;UNTIL=20270102')));
        expect(eventDates(d, ...YEAR).dates).toEqual(['2026-12-28', '2026-12-30', '2027-01-01']);
    });

    test('SETUP-44 a repeat Kvell doesn\'t expand (monthly, or by month day) says so and counts only its first days', () => {
        const [m, w] = readIcs(ics(
            vevent('SUMMARY:Staff meeting', 'DTSTART;VALUE=DATE:20260915', 'RRULE:FREQ=MONTHLY;BYDAY=3TU'),
            vevent('SUMMARY:Odd', 'DTSTART;VALUE=DATE:20260915', 'RRULE:FREQ=WEEKLY;BYSETPOS=1')
        ));
        expect(eventDates(m, ...YEAR)).toEqual({ dates: ['2026-09-15'], unread: "repeats every month in a way Kvell doesn't read" });
        expect(eventDates(w, ...YEAR).unread).toBe("repeats every week in a way Kvell doesn't read");
        const [p] = readIcs(ics(vevent('SUMMARY:P', 'DTSTART;VALUE=DATE:20260915', 'RRULE:FREQ=HOURLY')));
        expect(p.rule.unread).toBe("repeats on a pattern in a way Kvell doesn't read");
    });

    test('SETUP-44 a changed occurrence (RECURRENCE-ID) replaces that date of its repeating event', () => {
        const events = readIcs(ics(
            vevent('UID:abc', 'SUMMARY:Early release', 'DTSTART:20260904T120000', 'RRULE:FREQ=WEEKLY;COUNT=3'),
            vevent('UID:abc', 'RECURRENCE-ID:20260911T120000', 'SUMMARY:Early release', 'DTSTART:20260910T120000')
        ));
        expect(eventDates(events[0], ...YEAR).dates).toEqual(['2026-09-04', '2026-09-18']);
        expect(events[1].start).toBe('2026-09-10');
    });

    test('SETUP-44 a multi-day event that repeats covers each day of each repeat, inside the dates asked for', () => {
        const [e] = readIcs(ics(vevent('SUMMARY:X', 'DTSTART;VALUE=DATE:20260831', 'DTEND;VALUE=DATE:20260902', 'RRULE:FREQ=WEEKLY;COUNT=2')));
        expect(eventDates(e, ...YEAR).dates).toEqual(['2026-09-01', '2026-09-07', '2026-09-08']);
    });
});

describe('SETUP-45 reading a CSV file', () => {
    test('SETUP-45 quoted fields hold commas, line breaks and doubled quotes; Windows line endings, a BOM and blank lines are fine', () => {
        expect(csvRows('\uFEFFDate,Name\r\n2026-09-07,"Labor Day, no school"\r\n\r\n2026-10-12,"Say ""hi""\nthere"\r\n')).toEqual([
            ['Date', 'Name'], ['2026-09-07', 'Labor Day, no school'], ['2026-10-12', 'Say "hi"\nthere']
        ]);
    });

    test('SETUP-45 a semicolon or tab separator is found from the header row', () => {
        expect(csvRows('Date;Name\n9/7/2026;Labor Day')).toEqual([['Date', 'Name'], ['9/7/2026', 'Labor Day']]);
        expect(csvRows('Date\tName\n9/7/2026\tLabor Day')[1]).toEqual(['9/7/2026', 'Labor Day']);
        expect(csvRows('Date\n9/7/2026')).toEqual([['Date'], ['9/7/2026']]);
    });

    test('SETUP-45 column names are flexible: an Outlook or Google export, and a hand-made sheet', () => {
        expect(csvColumns(['Subject', 'Start Date', 'Start Time', 'End Date', 'End Time', 'All Day Event', 'Description'])).toEqual({ name: 0, start: 1, startTime: 2, end: 3, endTime: 4, allDay: 5 });
        expect(csvColumns(['When', 'Event', 'Last day', 'Dismissal'])).toEqual({ start: 0, name: 1, end: 2, endTime: 3 });
        expect(csvColumns(['From', 'Through', 'Holiday'])).toEqual({ start: 0, end: 1, name: 2 });
        expect(csvColumns(['Day', 'Notes', 'Opens'])).toEqual({ start: 0, name: 1, startTime: 2 });
        expect(csvColumns(['Date', 'Event name', 'Details'])).toEqual({ start: 0, name: 1 });
    });

    test('SETUP-45 dates written in the ways schools write them', () => {
        expect(readDate('2026-09-07')).toBe('2026-09-07');
        expect(readDate('2026/9/7')).toBe('2026-09-07');
        expect(readDate('9/7/2026')).toBe('2026-09-07');
        expect(readDate('09-07-2026')).toBe('2026-09-07');
        expect(readDate('9/7/26')).toBe('2026-09-07');
        expect(readDate('9/7/2026 0:00')).toBe('2026-09-07');
        expect(readDate('Sep 7, 2026')).toBe('2026-09-07');
        expect(readDate('Monday, September 7th 2026')).toBe('2026-09-07');
        expect(readDate('7 Sept 2026')).toBe('2026-09-07');
        expect(readDate('2026-09-07T00:00:00')).toBe('2026-09-07');
    });

    test('SETUP-45 a date with no year falls in the school year: September to December the first year, January to August the next', () => {
        expect(readDate('Sep 7', 2026)).toBe('2026-09-07');
        expect(readDate('1/18', 2026)).toBe('2027-01-18');
        expect(readDate('1/18')).toBeNull();
    });

    test('SETUP-45 what isn\'t a date is not one', () => {
        for (const text of ['', 'TBD', '2/30/2026', '13/1/2026', 'Smarch 3', null, '1/1/1800']) expect(readDate(text)).toBeNull();
    });

    test('SETUP-45 times as written', () => {
        expect(readTime('12:00')).toBe('12:00');
        expect(readTime('12:00 PM')).toBe('12:00');
        expect(readTime('12:30:00 PM')).toBe('12:30');
        expect(readTime('11:30 a.m.')).toBe('11:30');
        expect(readTime('12 AM')).toBe('00:00');
        expect(readTime('1pm')).toBe('13:00');
        expect(readTime('1:30')).toBe('13:30');
        expect(readTime('06:30')).toBe('06:30');
        expect(readTime('13:30')).toBe('13:30');
        expect(readTime('noon')).toBe('12:00');
        expect(readTime('midnight')).toBe('00:00');
        for (const text of ['', 'soon', '25:00', '13 pm', '9:75']) expect(readTime(text)).toBeNull();
    });

    test('SETUP-45 each row with a date is an event; an end date is the last day; rows with no readable date are counted', () => {
        const { events, unread } = readCsv('Date,Name,End date,Time\n2026-12-21,Winter break,2027-01-01,\n9/7/2026,Labor Day,,\nTBD,Field day,,\n12/23/2026,Early dismissal,,12:00 PM\n1/5/2027,Backwards,1/1/2027,');
        expect(unread).toBe(1);
        expect(events.map((e) => [e.name, e.start, e.end, e.startTime])).toEqual([
            ['Winter break', '2026-12-21', '2027-01-01', null],
            ['Labor Day', '2026-09-07', '2026-09-07', null],
            ['Early dismissal', '2026-12-23', '2026-12-23', '12:00'],
            ['Backwards', '2027-01-05', '2027-01-05', null]
        ]);
    });

    test('SETUP-45 an Outlook all-day event ending at midnight the next day is one day', () => {
        const { events } = readCsv('Subject,Start Date,Start Time,End Date,End Time,All day event\nLabor Day,9/7/2026,12:00:00 AM,9/8/2026,12:00:00 AM,True\nShort,9/9/2026,9:00:00 AM,9/9/2026,11:00:00 AM,False');
        expect(events.map((e) => [e.name, e.start, e.end, e.startTime, e.endTime])).toEqual([
            ['Labor Day', '2026-09-07', '2026-09-07', null, null],
            ['Short', '2026-09-09', '2026-09-09', '09:00', '11:00']
        ]);
    });

    test('SETUP-45 a sheet with no date column says so; a row with no name has an empty one', () => {
        expect(readCsv('Name,Kind\nLabor Day,Closed').problem).toMatch(/no date column/);
        expect(readCsv('Date\n2026-09-07').events[0].name).toBe('');
    });
});

describe('SETUP-43 which files Kvell reads', () => {
    test('SETUP-43 by name: .ics and .csv are read, Excel is asked for as CSV, anything else is named', () => {
        expect(fileKind('School Calendar.ICS')).toBe('ics');
        expect(fileKind('basic.ical')).toBe('ics');
        expect(fileKind('dates.csv')).toBe('csv');
        expect(fileKind('dates.xlsx')).toBe('excel');
        expect(fileKind('dates.xls')).toBe('excel');
        expect(fileKind('notes.txt')).toBe('other');
        expect(fileKind('download', 'BEGIN:VCALENDAR\r\n')).toBe('ics');
        expect(fileKind(undefined)).toBe('other');
    });

    test('SETUP-43 an Excel file says plainly to save it as CSV first; a file of another kind says what Kvell reads', () => {
        expect(readCalendarFile('year.xlsx', 'PK...').problem).toMatch(/^Kvell doesn't read Excel files yet\. Save it as CSV first/);
        expect(readCalendarFile('year.pdf', '%PDF').problem).toMatch(/calendar files \(\.ics/);
    });

    test('SETUP-43 a .ics that isn\'t a calendar, or one with no events, says so; a CSV with no dates says so', () => {
        expect(readCalendarFile('a.ics', 'hello').problem).toMatch(/isn't a calendar/);
        expect(readCalendarFile('a.ics', ics()).problem).toMatch(/no events/);
        expect(readCalendarFile('a.csv', 'Date,Name\nsoon,X').problem).toMatch(/no dates/);
        expect(readCalendarFile('a.csv', 'Name\nX').problem).toMatch(/no date column/);
    });

    test('SETUP-43 a readable file gives its events, in the center\'s zone, with CSV dates in the school year', () => {
        const a = readCalendarFile('a.ics', ics(vevent('SUMMARY:X', 'DTSTART:20261023T160000Z')), { zone: NY });
        expect(a).toMatchObject({ kind: 'ics', problem: null, unread: 0 });
        expect(a.events[0].startTime).toBe('12:00');
        const b = readCalendarFile('a.csv', 'Date,Name\nJan 18,MLK Day\nnope,X', { yearStart: 2026 });
        expect(b).toMatchObject({ kind: 'csv', problem: null, unread: 1 });
        expect(b.events[0].start).toBe('2027-01-18');
    });
});

describe('SETUP-46 Kvell\'s guess from each event', () => {
    const guess = (name, extra = {}) => guessEvent({ name, startTime: null, ...extra }, { openTime: '07:30' });

    test('SETUP-46 closures: closed, no school, holiday, break, recess, PD day, staff development and the like', () => {
        for (const name of ['Center closed', 'No School', 'Thanksgiving Holiday', 'Winter Break', 'Spring recess', 'PD Day', 'Staff Development Day', 'Professional development', 'Teacher work day', 'In-service', 'Veterans Day (observed)', 'Summer vacation', 'Memorial Day', 'Labor Day', 'MLK Day', "Presidents' Day", 'Rosh Hashanah', 'Thanksgiving']) {
            expect(guess(name)).toEqual({ kind: 'closed', time: null });
        }
    });

    test('SETUP-46 an early release with the time in its name, or the event\'s own start time, or none to fill in', () => {
        expect(guess('Early Release 12:00')).toEqual({ kind: 'early', time: '12:00' });
        expect(guess('Early dismissal at noon')).toEqual({ kind: 'early', time: '12:00' });
        expect(guess('Half day - dismissal at 11:30am')).toEqual({ kind: 'early', time: '11:30' });
        expect(guess('Center closes at 3')).toEqual({ kind: 'early', time: '15:00' });
        expect(guess('Early dismissal', { startTime: '13:00' })).toEqual({ kind: 'early', time: '13:00' });
        expect(guess('Early dismissal before winter break')).toEqual({ kind: 'early', time: null });
    });

    test('SETUP-46 opens late, with the time written, the event\'s start, or a delay of hours after the usual opening', () => {
        expect(guess('Late opening 10:00 AM')).toEqual({ kind: 'late', time: '10:00' });
        expect(guess('Delayed opening', { startTime: '09:30' })).toEqual({ kind: 'late', time: '09:30' });
        expect(guess('Two-hour delay')).toEqual({ kind: 'late', time: '09:30' });
        expect(guessEvent({ name: '2 hour delay' }, {})).toEqual({ kind: 'late', time: null });
        expect(guessEvent({ name: '3 hour delay' }, { openTime: '22:00' })).toEqual({ kind: 'late', time: null });
    });

    test('SETUP-46 anything else is not a closure; a word inside another word ("breakfast") doesn\'t count', () => {
        for (const name of ['Picture day', 'Pancake breakfast', 'Back to school night', '', undefined]) expect(guess(name)).toEqual({ kind: 'none', time: null });
    });

    test('SETUP-46 times inside words', () => {
        expect(timeInText('closes by 2')).toBe('14:00');
        expect(timeInText('dismissal 09:45')).toBe('09:45');
        expect(timeInText('ends 12:30 p.m.')).toBe('12:30');
        expect(timeInText('on 12/23')).toBeNull();
        expect(timeInText(null)).toBeNull();
    });
});

describe('date helpers', () => {
    test('SETUP-44 real dates only, days added, weekdays from Monday, and runs of dates', () => {
        expect(dateOf(2027, 2, 29)).toBeNull();
        expect(dateOf(2028, 2, 29)).toBe('2028-02-29');
        expect(plusDays('2026-12-31', 1)).toBe('2027-01-01');
        expect(weekdayNumber('2026-12-06')).toBe(7);
        expect(weekdayNumber('2026-12-07')).toBe(1);
        expect(datesBetween('2026-12-30', '2027-01-02')).toEqual(['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02']);
    });
});
