import {
    readCalendarFile, readIcs, readRows, csvColumns, readDate, readTime, timeInText, guessEvent, eventDates,
    fileKind, dateOf, plusDays, weekdayNumber, datesBetween
} from 'c/kvellCalendarFile';
import { readCsv, readSpreadsheet, writeZip } from 'c/kvellSheets';

const NY = 'America/New_York';
const ics = (...events) => ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Example//Invented//EN', ...events.flat(), 'END:VCALENDAR'].join('\r\n');
const vevent = (...lines) => ['BEGIN:VEVENT', ...lines, 'END:VEVENT'];
const YEAR = ['2026-09-01', '2027-08-31'];
// A CSV file's text as kvellSheets turns it into rows, then read for its events.
const fromCsv = (text, options) => readRows(readCsv(text), options);
const csvFile = (text) => ({ sheets: [{ name: 'Sheet', rows: readCsv(text) }] });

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

    test('SETUP-44 a zone named like something every object has (constructor, __proto__) is a zone Kvell doesn\'t know', () => {
        const [a, b] = readIcs(ics(
            vevent('SUMMARY:A', 'DTSTART;TZID=constructor:20261204T120000'),
            vevent('SUMMARY:B', 'DTSTART;TZID=__proto__:20261204T120000')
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
        // A FREQ named like something every object has is a pattern too, never code text.
        const [c, t] = readIcs(ics(
            vevent('SUMMARY:C', 'DTSTART;VALUE=DATE:20260915', 'RRULE:FREQ=constructor'),
            vevent('SUMMARY:T', 'DTSTART;VALUE=DATE:20260915', 'RRULE:FREQ=toString')
        ));
        expect([c.rule.unread, t.rule.unread]).toEqual(["repeats on a pattern in a way Kvell doesn't read", "repeats on a pattern in a way Kvell doesn't read"]);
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
    // The CSV grammar itself (quotes, separators, line ends, blank lines) is kvellSheets' readCsv, tested there.
    test('SETUP-45 quoted fields hold commas, line breaks and doubled quotes; Windows line endings, a BOM and blank lines are fine', () => {
        const { events } = fromCsv('\uFEFFDate,Name\r\n2026-09-07,"Labor Day, no school"\r\n\r\n2026-10-12,"Say ""hi""\nthere"\r\n');
        expect(events.map((e) => [e.start, e.name])).toEqual([['2026-09-07', 'Labor Day, no school'], ['2026-10-12', 'Say "hi"\nthere']]);
    });

    test('SETUP-45 a semicolon or tab separator is found from the header row, even with a separator quoted in it', () => {
        expect(fromCsv('Date;Name\n9/7/2026;Labor Day').events[0]).toMatchObject({ start: '2026-09-07', name: 'Labor Day' });
        expect(fromCsv('Date\tName\n9/7/2026\tLabor Day').events[0]).toMatchObject({ start: '2026-09-07', name: 'Labor Day' });
        expect(fromCsv('"Date, day";Name\n9/7/2026;Labor Day').events[0]).toMatchObject({ start: '2026-09-07', name: 'Labor Day' });
    });

    test('SETUP-45 blank rows are skipped, not counted, and an unread row is named by its row in the file', () => {
        const read = fromCsv('\n\nDate,Name\n9/7/2026,Labor Day\n\n,\nTBD,Field day\n10/12/2026,Columbus Day\nsoon,X');
        expect(read.events.map((e) => e.name)).toEqual(['Labor Day', 'Columbus Day']);
        expect([read.unread, read.unreadRows]).toEqual([2, [7, 9]]);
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

    test('SETUP-45 a date cell with words after the date, or a range, is read as its first day', () => {
        for (const text of ['9/7/2026 (Labor Day)', 'Sep 7, 2026 - Labor Day', '2026-09-07 (Mon)']) expect(readDate(text)).toBe('2026-09-07');
        expect([readDate('Dec 21 - Jan 1', 2026), readDate('December 21-January 1', 2026)]).toEqual(['2026-12-21', '2026-12-21']);
        expect([readDate('September 7-11', 2026), readDate('9/7 - 9/11', 2026), readDate('Nov 26-27', 2026)]).toEqual(['2026-09-07', '2026-09-07', '2026-11-26']);
        // A heading or a title is still no date, so the heading row is still found under a title.
        for (const text of ['Date', 'Important Dates 2026-27', 'TBD', 'Smarch 3']) expect(readDate(text, 2026)).toBeNull();
        const rows = [['Important Dates 2026-27'], ['Date', 'Event'], ['9/7/2026 (Labor Day)', 'Labor Day'], ['Dec 21 - Jan 1', 'Winter break']];
        expect(readRows(rows, { yearStart: 2026 }).events.map((e) => [e.name, e.start])).toEqual([['Labor Day', '2026-09-07'], ['Winter break', '2026-12-21']]);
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
        // SETUP-77's one rule for a time without AM or PM: 1 to 5 the afternoon, 6 to 11 the morning.
        expect([readTime('5:00'), readTime('6:30'), readTime('6')]).toEqual(['17:00', '06:30', '06:00']);
        expect(readTime('13:30')).toBe('13:30');
        expect(readTime('noon')).toBe('12:00');
        expect(readTime('midnight')).toBe('00:00');
        for (const text of ['', 'soon', '25:00', '13 pm', '9:75']) expect(readTime(text)).toBeNull();
    });

    test('SETUP-45 each row with a date is an event; an end date is the last day; rows with no readable date are counted', () => {
        const { events, unread } = fromCsv('Date,Name,End date,Time\n2026-12-21,Winter break,2027-01-01,\n9/7/2026,Labor Day,,\nTBD,Field day,,\n12/23/2026,Early dismissal,,12:00 PM\n1/5/2027,Backwards,1/1/2027,');
        expect(unread).toBe(1);
        expect(events.map((e) => [e.name, e.start, e.end, e.startTime])).toEqual([
            ['Winter break', '2026-12-21', '2027-01-01', null],
            ['Labor Day', '2026-09-07', '2026-09-07', null],
            ['Early dismissal', '2026-12-23', '2026-12-23', '12:00'],
            ['Backwards', '2027-01-05', '2027-01-05', null]
        ]);
    });

    test('SETUP-45 an Outlook all-day event ending at midnight the next day is one day', () => {
        const { events } = fromCsv('Subject,Start Date,Start Time,End Date,End Time,All day event\nLabor Day,9/7/2026,12:00:00 AM,9/8/2026,12:00:00 AM,True\nShort,9/9/2026,9:00:00 AM,9/9/2026,11:00:00 AM,False');
        expect(events.map((e) => [e.name, e.start, e.end, e.startTime, e.endTime])).toEqual([
            ['Labor Day', '2026-09-07', '2026-09-07', null, null],
            ['Short', '2026-09-09', '2026-09-09', '09:00', '11:00']
        ]);
    });

    test('SETUP-45 a sheet with no date column says so; a row with no name has an empty one', () => {
        expect(fromCsv('Name,Kind\nLabor Day,Closed').problem).toMatch(/^No date column found\. Add headings such as Date and Name\.$/);
        expect(fromCsv('').problem).toMatch(/^No date column found\. Add headings such as Date and Name\.$/);
        expect(fromCsv('Date\n2026-09-07').events[0].name).toBe('');
    });
});

describe('SETUP-43 which files Kvell reads', () => {
    test('SETUP-43 by name: .ics, .csv and Excel are read, anything else is named', () => {
        expect(fileKind('School Calendar.ICS')).toBe('ics');
        expect(fileKind('basic.ical')).toBe('ics');
        expect(fileKind('dates.csv')).toBe('csv');
        expect(fileKind('dates.xlsx')).toBe('excel');
        expect(fileKind('dates.xls')).toBe('excel');
        expect(fileKind('notes.txt')).toBe('other');
        expect(fileKind('download', 'BEGIN:VCALENDAR\r\n')).toBe('ics');
        expect(fileKind(undefined)).toBe('other');
    });

    test('SETUP-43 a file of another kind says what Kvell reads', () => {
        expect(readCalendarFile('year.pdf', { text: '%PDF' }).problem).toBe('Choose a calendar file (.ics) or a spreadsheet (.xlsx or .csv).');
    });

    test('SETUP-43 a .ics that isn\'t a calendar, or one with no events, says so; a CSV with no dates says so', () => {
        expect(readCalendarFile('a.ics', { text: 'hello' }).problem).toMatch(/^This calendar couldn't be read\. Try exporting it again as \.ics\.$/);
        expect(readCalendarFile('a.ics', { text: ics() }).problem).toMatch(/^No events found\.$/);
        expect(readCalendarFile('a.csv', csvFile('Date,Name\nsoon,X')).problem).toMatch(/^No dates found\.$/);
        expect(readCalendarFile('a.csv', csvFile('Name\nX')).problem).toMatch(/^No date column found\. Add headings such as Date and Name\.$/);
        expect(readCalendarFile('a.xlsx', { sheets: [] }).problem).toMatch(/^No date column found\. Add headings such as Date and Name\.$/);
    });

    test('SETUP-43 a readable file gives its events, in the center\'s zone, with CSV dates in the school year', () => {
        const a = readCalendarFile('a.ics', { text: ics(vevent('SUMMARY:X', 'DTSTART:20261023T160000Z')) }, { zone: NY });
        expect(a).toMatchObject({ kind: 'ics', problem: null, unread: 0 });
        expect(a.events[0].startTime).toBe('12:00');
        const b = readCalendarFile('a.csv', csvFile('Date,Name\nJan 18,MLK Day\nnope,X'), { yearStart: 2026 });
        expect(b).toMatchObject({ kind: 'csv', problem: null, unread: 1, unreadRows: [3] });
        expect(b.events[0].start).toBe('2027-01-18');
    });
});

/**
 * An Excel workbook as Excel saves a school calendar: dates in date-formatted cells (style 1, format 14),
 * a time cell (style 2, format 18), a date-and-time cell (style 3, format 22), plain numbers (style 0).
 * Parts are stored, not compressed, so no unzipping is needed here (kvellSheets' own tests unzip).
 */
function excelCalendar(sheets, { date1904 = false } = {}) {
    const NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
    const cell = (ref, v) => {
        if (v === null) return '';
        if (typeof v === 'string') return `<c r="${ref}" t="inlineStr"><is><t>${v}</t></is></c>`;
        if (typeof v === 'boolean') return `<c r="${ref}" t="b"><v>${v ? 1 : 0}</v></c>`;
        return `<c r="${ref}" s="${v.s ?? 0}"><v>${v.n}</v></c>`;
    };
    const sheetXml = (rows) => `<?xml version="1.0"?><worksheet ${NS}><sheetData>${rows
        .map((row, i) => (row.length ? `<row r="${i + 1}">${row.map((v, c) => cell(`${'ABCDEFG'[c]}${i + 1}`, v)).join('')}</row>` : ''))
        .join('')}</sheetData></worksheet>`;
    return writeZip([
        { name: '_rels/.rels', data: '<Relationships><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>' },
        { name: 'xl/workbook.xml', data: `<workbook ${NS}>${date1904 ? '<workbookPr date1904="1"/>' : ''}<sheets>${sheets.map((s, i) => `<sheet name="${s.name}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>` },
        {
            name: 'xl/_rels/workbook.xml.rels',
            data: `<Relationships>${sheets.map((s, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId9" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`
        },
        { name: 'xl/styles.xml', data: `<styleSheet ${NS}><cellXfs count="4"><xf numFmtId="0"/><xf numFmtId="14"/><xf numFmtId="18"/><xf numFmtId="22"/></cellXfs></styleSheet>` },
        ...sheets.map((s, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, data: sheetXml(s.rows) }))
    ]);
}

describe('SETUP-43 SETUP-45 an Excel calendar (.xlsx) is read like a CSV one', () => {
    test('SETUP-43 SETUP-45 date cells, a time cell, a date-and-time cell, a date kept as a plain number and a true/false all-day column', async () => {
        const date = (n) => ({ n, s: 1 });
        const bytes = excelCalendar([
            { name: 'Read me', rows: [['Calendar for the 2026-27 school year'], ['Made up for this test']] },
            {
                name: 'Calendar',
                rows: [
                    ['Date', 'Event', 'End date', 'Dismissal', 'All day'],
                    [],
                    [date(46272), 'Labor Day', null, null, true],
                    [date(46377), 'Winter break', date(46388)],
                    [{ n: 46379.5, s: 3 }, 'Early release', null, { n: 0.5, s: 2 }],
                    [{ n: 46405 }, 'MLK Day'],
                    ['TBD', 'Field day'],
                    [date(46352), 'Thanksgiving', date(46353), { n: 0.4375 }]
                ]
            }
        ]);
        const { sheets } = await readSpreadsheet('School year.xlsx', bytes);
        const read = readCalendarFile('School year.xlsx', { sheets }, { yearStart: 2026 });
        expect(read).toMatchObject({ kind: 'excel', problem: null, unread: 1, unreadRows: [7] });
        expect(read.events.map((e) => [e.name, e.start, e.end, e.endTime])).toEqual([
            ['Labor Day', '2026-09-07', '2026-09-07', null],
            ['Winter break', '2026-12-21', '2027-01-01', null],
            ['Early release', '2026-12-23', '2026-12-23', '12:00'],
            ['MLK Day', '2027-01-18', '2027-01-18', null],
            ['Thanksgiving', '2026-11-26', '2026-11-27', '10:30']
        ]);
    });

    test('SETUP-45 a date-and-time cell gives its date in a date column and its time in a time column; a small number is never taken for a date', () => {
        expect(readTime('2026-12-23 12:00')).toBe('12:00');
        expect(readTime(0.75)).toBe('18:00');
        expect(readTime(46272.5)).toBe('12:00');
        expect(readDate(46272.5)).toBe('2026-09-07');
        expect(readDate(46272)).toBe('2026-09-07');
        expect(readDate(7)).toBeNull();
        expect(readDate(73052)).toBeNull();
    });

    test('SETUP-45 a workbook saved with Excel\'s 1904 date system reads its dates as Excel shows them, plain numbers too', async () => {
        // In the 1904 system Labor Day 2026 is 44810, not 46272: read from 1900 it would be four years early.
        const rows = [
            ['Date', 'Event', 'Dismissal'],
            [{ n: 44810, s: 1 }, 'Labor Day'],
            [{ n: 44810 + 107 }, 'Early release', { n: 44917.5 }],
            [{ n: 44917.5, s: 3 }, 'Winter concert']
        ];
        const later = await readSpreadsheet('School year.xlsx', excelCalendar([{ name: 'Calendar', rows }], { date1904: true }));
        expect(later.sheets[0].date1904).toBe(true);
        const read = readCalendarFile('School year.xlsx', later, { yearStart: 2026 });
        expect(read).toMatchObject({ problem: null, unread: 0 });
        expect(read.events.map((e) => [e.name, e.start, e.endTime])).toEqual([
            ['Labor Day', '2026-09-07', null],
            ['Early release', '2026-12-23', '12:00'],
            ['Winter concert', '2026-12-23', null]
        ]);
        // The same plain number in a 1900 workbook is a date four years earlier, as Excel would show it there.
        const usual = await readSpreadsheet('School year.xlsx', excelCalendar([{ name: 'Calendar', rows: [['Date', 'Event'], [{ n: 44810 }, 'Labor Day']] }]));
        expect(usual.sheets[0].date1904).toBeUndefined();
        expect(readCalendarFile('School year.xlsx', usual, { yearStart: 2026 }).events[0].start).toBe('2022-09-06');
        expect([readDate(44810, 2026, true), readDate(44810, 2026), readTime(35100.3125, true), readTime(35100.3125)]).toEqual(['2026-09-07', '2022-09-06', '07:30', null]);
    });

    test('SETUP-45 a whole number in a time column is an hour, read as the same number written in a CSV', () => {
        expect([readTime(12), readTime(1), readTime(7), readTime(13), readTime(0)]).toEqual(['12:00', '13:00', '07:00', '13:00', '00:00']);
        expect([readTime(12), readTime(1)]).toEqual([readTime('12'), readTime('1')]);
        expect([readTime(24), readTime(-1)]).toEqual([null, null]);
        // A number with a fraction is a time only below 1 (a time of day) or as a date and time; else none, as "12.5" in a CSV.
        expect([readTime(12.5), readTime(11.3), readTime(1.5), readTime(36525.5)]).toEqual([null, null, null, null]);
        expect([readTime('12.5'), readTime(36526.25)]).toEqual([null, '06:00']);
    });

    test('SETUP-45 a title above the headings is fine: the heading row is found in the first ten rows', async () => {
        const bytes = excelCalendar([{
            name: 'Calendar',
            rows: [['Riverside School Calendar 2026-27'], [], ['Made up for this test'], ['Date', 'Event', 'Dismissal'], [{ n: 46379, s: 1 }, 'Early release', { n: 12 }], ['TBD', 'Field day']]
        }]);
        const read = readCalendarFile('School year.xlsx', await readSpreadsheet('School year.xlsx', bytes), { yearStart: 2026 });
        expect(read).toMatchObject({ problem: null, unreadRows: [6] });
        expect(read.events.map((e) => [e.name, e.start, e.endTime])).toEqual([['Early release', '2026-12-23', '12:00']]);
        // A title that itself names dates, or an event named like a heading ("Labor Day"), isn't the heading row.
        expect(readRows([['Important Dates 2026-27'], ['Date', 'Event'], ['9/7/2026', 'Labor Day']]).events.map((e) => e.name)).toEqual(['Labor Day']);
        expect(readRows([['Name', 'Kind'], ['Labor Day', 'Closed']]).problem).toMatch(/^No date column found\. Add headings such as Date and Name\.$/);
        // The first event's date not readable ("TBD") doesn't hide the headings under a title.
        const tbdFirst = [['Riverside School Calendar 2026-27'], [], ['Date', 'Event'], ['TBD', 'Field day'], ['9/7/2026', 'Labor Day']];
        expect(readRows(tbdFirst)).toMatchObject({ problem: null, unreadRows: [4] });
        expect(readRows(tbdFirst).events.map((e) => e.name)).toEqual(['Labor Day']);
        const titledTbd = [['Important Dates 2026-27'], ['Date', 'Event'], ['TBD', 'Field day'], ['9/7/2026', 'Labor Day']];
        expect(readRows(titledTbd)).toMatchObject({ problem: null, unreadRows: [3] });
        // With no date close under any heading, the first heading with a date somewhere under it is used.
        const farDates = [['Date', 'Event'], ...Array.from({ length: 6 }, (_, i) => ['TBD', `Event ${i + 1}`]), ['9/7/2026', 'Labor Day']];
        expect(readRows(farDates)).toMatchObject({ problem: null, unreadRows: [2, 3, 4, 5, 6, 7] });
        const deep = [...Array.from({ length: 10 }, (_, i) => [`Note ${i + 1}`]), ['Date', 'Event'], ['9/7/2026', 'Labor Day']];
        expect(readRows(deep).problem).toBe('No date column found. Add headings such as Date and Name.');
    });

    test('SETUP-45 a Windows-1252 CSV keeps every row and reads its accented names', async () => {
        const bytes = Uint8Array.from(Array.from('Date,Name\n9/7/2026,Caf\u00e9 closed\n9/8/2026,Fall break', (ch) => ch.charCodeAt(0)));
        const read = readCalendarFile('Dates.csv', await readSpreadsheet('Dates.csv', bytes), { yearStart: 2026 });
        expect(read.events.map((e) => [e.start, e.name])).toEqual([['2026-09-07', 'Caf\u00e9 closed'], ['2026-09-08', 'Fall break']]);
    });

    test('SETUP-43 an older .xls, or a file that isn\'t really a workbook, is refused by the spreadsheet reader in words', async () => {
        await expect(readSpreadsheet('Old.xls', new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0, 0]))).rejects.toThrow('This is an older Excel file. Save it as .xlsx and try again.');
        await expect(readSpreadsheet('Broken.xlsx', new Uint8Array([0x50, 0x4b, 3, 4, 0, 0]))).rejects.toThrow("This workbook couldn't be read. Try saving it again in Excel as .xlsx.");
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
