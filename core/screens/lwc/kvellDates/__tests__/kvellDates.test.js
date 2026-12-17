import { readRequest, readableText, closestReason, requestReason } from 'c/kvellDates';
import { weekLabel } from 'c/kvellDateTime';

// Mon, Dec 7, 2026. Every address and name here is invented.
const TODAY = '2026-12-07';
const TEACHERS = [
    { id: 't-ana', email: 'Ana.Example@Center.test' },
    { id: 't-ben', email: 'ben@center.test' },
    { id: 't-twin1', email: 'shared@center.test' },
    { id: 't-twin2', email: 'SHARED@center.test' },
    { id: 't-none' },
    null
];
// The center's own absence reasons (D99), as the demo center has them.
const REASONS = ['Sick', 'Planned leave', 'Appointment', 'Family', 'Training'];
const read = (text, today = TODAY) => readRequest(text, today, TEACHERS, undefined, undefined, REASONS);
const dates = (text, today) => {
    const r = read(text, today);
    return [r.startDate, r.endDate];
};
const times = (text) => {
    const r = read(text);
    return [r.start, r.end];
};

describe('LEAVE-1 who sent it', () => {
    test('a From line is matched to a teacher by address, without case', () => {
        expect(read('From: Ana Example <ana.example@center.test>\nOut today')).toMatchObject({ from: 'ana.example@center.test', teacherId: 't-ana' });
        expect(read('from: BEN@CENTER.TEST\n\nhi')).toMatchObject({ from: 'BEN@CENTER.TEST', teacherId: 't-ben' });
    });

    test('a forwarded email: the first From line that is a teacher\'s, not the admin who forwarded it', () => {
        const text = 'From: Office <office@center.test>\nSubject: Fwd: out\n\n---------- Forwarded message ---------\n> From: Ben <ben@center.test>\n> I am sick today';
        expect(read(text)).toMatchObject({ from: 'ben@center.test', teacherId: 't-ben', reason: 'Sick' });
    });

    test('an unknown address, a shared address and a From line without an address are not matched', () => {
        expect(read('From: someone@else.test\nhello')).toMatchObject({ from: 'someone@else.test', teacherId: null });
        expect(read('From: Twins <shared@center.test>')).toMatchObject({ from: 'shared@center.test', teacherId: null });
        expect(read('From: Ana Example\nOut today')).toMatchObject({ from: 'Ana Example', teacherId: null });
        expect(read('From:   \nOut today')).toMatchObject({ from: null, teacherId: null });
        expect(read('No header at all')).toMatchObject({ from: null, teacherId: null });
        expect(readRequest('From: ben@center.test', TODAY, undefined)).toMatchObject({ from: 'ben@center.test', teacherId: null });
    });

    test('a very long From line is cut to what the record holds', () => {
        expect(read(`From: ${'x'.repeat(400)}`).from).toHaveLength(255);
    });
});

describe('LEAVE-2 which days', () => {
    test('today, tomorrow, the day after tomorrow', () => {
        expect(dates("I won't be in today")).toEqual([TODAY, null]);
        expect(dates('Out tomorrow, sorry')).toEqual(['2026-12-08', null]);
        expect(dates('Out the day after tomorrow')).toEqual(['2026-12-09', null]);
    });

    test('a weekday is the next one on or after today; "next" is strictly after', () => {
        expect(dates('Out Monday')).toEqual([TODAY, null]);
        expect(dates('Out next Monday')).toEqual(['2026-12-14', null]);
        expect(dates('Out this Friday')).toEqual(['2026-12-11', null]);
        expect(dates('Out on Sunday')).toEqual(['2026-12-13', null]);
        expect(dates('Out Tuesday', '2026-12-09')).toEqual(['2026-12-15', null]);
    });

    test('LEAVE-2 D82 "next Tuesday" sent on a Sunday is the coming Tuesday: weeks run Monday to Sunday', () => {
        // Sun, Dec 6, 2026: next week starts the next day, so its Tuesday is two days later.
        expect(dates('Out next Tuesday', '2026-12-06')).toEqual(['2026-12-08', null]);
        expect(dates('Out Tuesday', '2026-12-06')).toEqual(['2026-12-08', null]);
        expect(dates('Out Tuesday next week', '2026-12-06')).toEqual(['2026-12-08', null]);
    });

    test('month and day in the ways people write them', () => {
        expect(dates('Off Dec 9')).toEqual(['2026-12-09', null]);
        expect(dates('Off December 9th')).toEqual(['2026-12-09', null]);
        expect(dates('Off on 9 December')).toEqual(['2026-12-09', null]);
        expect(dates('Off the 9th of Dec.')).toEqual(['2026-12-09', null]);
        expect(dates('Off 12/9')).toEqual(['2026-12-09', null]);
        expect(dates('Off Sept 3')).toEqual(['2027-09-03', null]);
    });

    test('a date already past this year is next year\'s; a written year is kept', () => {
        expect(dates('Off Jan 4')).toEqual(['2027-01-04', null]);
        expect(dates('Off Dec 1')).toEqual(['2027-12-01', null]);
        expect(dates('Off December 9, 2027')).toEqual(['2027-12-09', null]);
        expect(dates('Off 12/9/27')).toEqual(['2027-12-09', null]);
        expect(dates('Off 1/5/2027')).toEqual(['2027-01-05', null]);
    });

    test('ranges: "Dec 21-23", "21st to 23rd", "12/21-12/23", weekdays, across the new year', () => {
        expect(dates('Vacation Dec 21-23')).toEqual(['2026-12-21', '2026-12-23']);
        expect(dates('Vacation December 21 through 23rd')).toEqual(['2026-12-21', '2026-12-23']);
        expect(dates('Away the 21st to 23rd')).toEqual(['2026-12-21', '2026-12-23']);
        expect(dates('Away the 21st to the 23rd of January')).toEqual(['2027-01-21', '2027-01-23']);
        expect(dates('Away 12/21-12/23')).toEqual(['2026-12-21', '2026-12-23']);
        expect(dates('Away 12/21-23')).toEqual(['2026-12-21', '2026-12-23']);
        expect(dates('Away Dec 30 - Jan 2')).toEqual(['2026-12-30', '2027-01-02']);
        expect(dates('Away Dec 28 to 3 Jan')).toEqual(['2026-12-28', '2027-01-03']);
        expect(dates('Away Wednesday until Friday')).toEqual(['2026-12-09', '2026-12-11']);
        expect(dates('Away Friday to Monday', '2026-12-12')).toEqual(['2026-12-18', '2026-12-21']);
        expect(dates('Away Dec 9 - Dec 9')).toEqual(['2026-12-09', null]);
        // A number after a weekday is no day of a month.
        expect(dates('Away Friday to 23 kids')).toEqual(['2026-12-11', null]);
    });

    test('short weekdays, a weekday with its day number, a list of days, and "until" with no first day', () => {
        // Short weekday names, as words of their own.
        expect(dates('Out Mon-Wed')).toEqual([TODAY, '2026-12-09']);
        expect(dates('Out tues')).toEqual(['2026-12-08', null]);
        expect(dates('Out Thurs. and back Fri')).toEqual(['2026-12-10', null]);
        expect(dates('Out thu')).toEqual(['2026-12-10', null]);
        expect(dates('A friend asked; a month off maybe')).toEqual([null, null]);
        // The day number written after a weekday wins over the weekday.
        expect(dates('out monday the 14th', '2026-12-06')).toEqual(['2026-12-14', null]);
        expect(dates('Out Mon, Dec 14', '2026-12-06')).toEqual(['2026-12-14', null]);
        expect(dates('Out Monday 14th to Wednesday the 16th', '2026-12-06')).toEqual(['2026-12-14', '2026-12-16']);
        expect(dates('Out Monday 9-11am', '2026-12-06')).toEqual([TODAY, null]);
        // Consecutive days listed are a range; any other list keeps only its first day.
        expect(dates('out Dec 9, 10 and 11')).toEqual(['2026-12-09', '2026-12-11']);
        expect(dates('out Dec 9 and 10')).toEqual(['2026-12-09', '2026-12-10']);
        expect(dates('out Dec 9, and 10')).toEqual(['2026-12-09', '2026-12-10']);
        expect(dates('out Dec 9 and 11')).toEqual(['2026-12-09', null]);
        expect(dates('out Dec 9, 1-5pm')).toEqual(['2026-12-09', null]);
        expect(times('out Dec 9, 10 and 11, 1-5pm')).toEqual(['13:00', '17:00']);
        // A date after "until" with none before it is the last day; the first is left to the admin.
        expect(dates('Out until Dec 10', '2026-12-06')).toEqual([null, '2026-12-10']);
        expect(dates('Off till the 10th', '2026-12-06')).toEqual([null, '2026-12-10']);
        expect(dates('Out Dec 8 until Dec 10', '2026-12-06')).toEqual(['2026-12-08', '2026-12-10']);
    });

    test('"sat" and "sun" are everyday words too: read as days only with a sign they are', () => {
        // Sun, Dec 6, 2026: a sick note's first day must not jump to the weekend.
        expect(dates('I sat up all night with a fever, I will not be in today', '2026-12-06')).toEqual(['2026-12-06', null]);
        expect(dates('I am sick. My kids sat with me. Out Dec 9', '2026-12-06')).toEqual(['2026-12-09', null]);
        expect(dates('Too much sun yesterday, I am sick, out tomorrow', '2026-12-06')).toEqual(['2026-12-07', null]);
        expect(dates('Too much sun.', '2026-12-06')).toEqual([null, null]);
        expect(dates('Sat up all night. Sun burned too.', '2026-12-06')).toEqual([null, null]);
        expect(dates('Sat with a fever, the sun hurt my eyes, out today', '2026-12-06')).toEqual(['2026-12-06', null]);
        // With a sign, they are days.
        expect(dates('Out on sat', TODAY)).toEqual(['2026-12-12', null]);
        expect(dates('away sat-sun', TODAY)).toEqual(['2026-12-12', '2026-12-13']);
        expect(dates('Out this sun', TODAY)).toEqual(['2026-12-13', null]);
        expect(dates('Out sat Dec 19', TODAY)).toEqual(['2026-12-19', null]);
        expect(dates('I am out Sat.', TODAY)).toEqual(['2026-12-12', null]);
        expect(dates('Out Thu-sat', TODAY)).toEqual(['2026-12-10', '2026-12-12']);
        expect(dates('Out Saturday', TODAY)).toEqual(['2026-12-12', null]);
    });

    test('a day number before a joint takes the month of the date after it ("9-11 Dec")', () => {
        expect(dates('Out 9-11 Dec', TODAY)).toEqual(['2026-12-09', '2026-12-11']);
        expect(dates('Away 21 to 23 December, back the 28th', TODAY)).toEqual(['2026-12-21', '2026-12-23']);
        expect(dates('Out 11 Dec', TODAY)).toEqual(['2026-12-11', null]);
        expect(times('Out 9-11 Dec')).toEqual([null, null]);
    });

    test('the day they come back is not a day off', () => {
        expect(dates('Family trip, back on the 28th.')).toEqual([null, null]);
        expect(dates('Out tomorrow, returning Thursday')).toEqual(['2026-12-08', null]);
        expect(dates('Back Monday, out Dec 21')).toEqual(['2026-12-21', null]);
    });

    test('the date an email was sent is never read as a day off; "tomorrow" counts from it', () => {
        expect(dates('Date: Fri, 4 Dec 2026 08:14:00 -0500\nSubject: out\n\nI will be out tomorrow')).toEqual(['2026-12-05', null]);
        expect(dates('Sent: Fri, Dec 4, 2026 8:14 AM\nTo: office@center.test\n\nOut Monday')).toEqual([TODAY, null]);
        // A sent date after today (a wrong clock) is ignored; so is one with no year.
        expect(dates('Date: Thu, 10 Dec 2026 08:14\n\nout tomorrow')).toEqual(['2026-12-08', null]);
        expect(dates('Date: Friday Dec 4\n\nout tomorrow')).toEqual(['2026-12-08', null]);
        // A header folded onto the next line is skipped too.
        expect(dates('Received: by mail.test;\n    Mon, 30 Nov 2026 10:00\nSubject: Dec 9\n\nhi')).toEqual(['2026-12-09', null]);
    });

    test('dates that aren\'t real, fractions and lone numbers are not days', () => {
        expect(dates('Off Feb 30')).toEqual([null, null]);
        expect(dates('Off 13/40')).toEqual([null, null]);
        expect(dates('Off 2/29')).toEqual(['2028-02-29', null]);
        expect(dates('Off 2/29/2027')).toEqual([null, null]);
        expect(dates('Need a 1/2 day on 12/10')).toEqual(['2026-12-10', null]);
        expect(dates('Room 12 has 9 kids')).toEqual([null, null]);
        expect(dates('Off the 31st', '2026-11-05')).toEqual(['2026-12-31', null]);
        expect(dates('Off the 30th', '2027-01-31')).toEqual(['2027-03-30', null]);
        expect(dates('Off the 45th')).toEqual([null, null]);
        expect(dates('Dismay 5 and summary 3')).toEqual([null, null]);
        expect(dates('Off Dec 21-45')).toEqual(['2026-12-21', null]);
    });

    test('without a usable today, no day is guessed (the rest still is)', () => {
        expect(read('From: ben@center.test\nsick tomorrow', 'soon')).toMatchObject({ teacherId: 't-ben', reason: 'Sick', startDate: null });
    });
});

describe('LEAVE-3 which times', () => {
    test('ranges with am or pm, with minutes, or after "from" or "between"', () => {
        expect(times('Doctor 1-5pm')).toEqual(['13:00', '17:00']);
        expect(times('Out from 9 to 11:30')).toEqual(['09:00', '11:30']);
        // An hour alone is read as SETUP-77 reads any time: 1 to 5 the afternoon, 6 to 11 the morning.
        expect([times('Out from 2 to 5'), times('Out from 6 to 11')]).toEqual([['14:00', '17:00'], ['06:00', '11:00']]);
        // With no am or pm at either end, an end of 1 to 6 at or before the start is the afternoon's ("11 to 9" stays unread).
        expect([times('Out from 12 to 6'), times('from 3 to 6'), times('from 10 to 6'), times('from 1 to 6')]).toEqual([['12:00', '18:00'], ['15:00', '18:00'], ['10:00', '18:00'], ['13:00', '18:00']]);
    });

    test('LEAVE-3 LEAVE-21 a 24-hour time beside an am or pm never breaks the reading', () => {
        expect(times('Out tomorrow 13:00-5pm')).toEqual(['13:00', '17:00']);
        expect(times('Doctor 13:30 to 3pm on Tuesday')).toEqual(['13:30', '15:00']);
        expect(() => read('Out 0:00-5pm')).not.toThrow();
        expect(() => read('Out 0:00 to 23:00pm')).not.toThrow();
        expect(times('Out 9am - 12:15pm')).toEqual(['09:00', '12:15']);
        expect(times('Out 11-2pm')).toEqual(['11:00', '14:00']);
        expect(times('Out 9-1pm')).toEqual(['09:00', '13:00']);
        expect(times('Out 10am to 2')).toEqual(['10:00', '14:00']);
        expect(times('Out 1pm to 3')).toEqual(['13:00', '15:00']);
        expect(times('Out from 1 to 5')).toEqual(['13:00', '17:00']);
        expect(times('Out from 10 to 2')).toEqual(['10:00', '14:00']);
        expect(times('Out between 9 and 12')).toEqual(['09:00', '12:00']);
        expect(times('Out 8:30 a.m. until 10 a.m.')).toEqual(['08:30', '10:00']);
        expect(times('Out from 13:00 to 17:00')).toEqual(['13:00', '17:00']);
    });

    test('dates and plain numbers are not times; impossible times are not read', () => {
        expect(times('Vacation Dec 21-23')).toEqual([null, null]);
        expect(times('Away the 21st to 23rd')).toEqual([null, null]);
        expect(times('Ages 2-5 in my room')).toEqual([null, null]);
        expect(times('Call 555-1234')).toEqual([null, null]);
        expect(times('Room 3 and 4 from me')).toEqual([null, null]);
        expect(times('Out 13pm-15pm')).toEqual([null, null]);
        expect(times('Out from 25 to 26')).toEqual([null, null]);
        expect(times('Out 5pm-1pm')).toEqual([null, null]);
        expect(times('Out 0am-3am')).toEqual([null, null]);
        expect(times('Out 5pm to 1')).toEqual([null, null]);
        expect(times('Out 11-2am')).toEqual([null, null]);
        expect(times('Out from 12 to 12')).toEqual([null, null]);
        expect(times('Out from 14:00 to 13:00')).toEqual([null, null]);
        expect(times('Out from 11 to 9')).toEqual([null, null]);
        expect(times('Out 2am to 1')).toEqual(['02:00', '13:00']);
    });

    test('the first readable range is used', () => {
        expect(times('Ages 2-5. Out 1-5pm, then 6-7pm')).toEqual(['13:00', '17:00']);
    });
});

describe('LEAVE-70 the closest of the center\'s own reasons', () => {
    test('from the words, the first one mentioned that the center has a reason for', () => {
        const reason = (text) => read(text).reason;
        expect(reason('I feel ill')).toBe('Sick');
        expect(reason('Doctor appointment')).toBe('Sick');
        expect(reason('Not feeling well')).toBe('Sick');
        expect(reason('Dentist at 2')).toBe('Appointment');
        expect(reason('I have an appointment Thursday')).toBe('Appointment');
        expect(reason('Holiday plans')).toBe('Planned leave');
        expect(reason('VACATION')).toBe('Planned leave');
        expect(reason("I'll be on leave next week")).toBe('Planned leave');
        expect(reason('Family trip')).toBe('Family');
        expect(reason('My child has a fever')).toBe('Family');
        expect(reason('A funeral on Monday')).toBe('Family');
        expect(reason('The state training day')).toBe('Training');
        expect(reason('Out for a conference')).toBe('Training');
        expect(reason('Sick before my trip')).toBe('Sick');
        expect(reason('My trip got me sick')).toBe('Planned leave');
        expect(reason('Subject: Sick day\n\nsee above')).toBe('Sick');
    });

    test('nothing close stays empty for the admin: other words, leaving early, ill inside a word, or no list', () => {
        expect(read('Jury duty').reason).toBeNull();
        expect(read("I'll still need the day; I will bill it").reason).toBeNull();
        expect(read('I need to leave early on Friday').reason).toBeNull();
        expect(read('Can I leave at 2 for the dentist?').reason).toBe('Appointment');
        expect(readRequest('I am sick', TODAY, TEACHERS).reason).toBeNull();
        expect(readRequest('I am sick', TODAY, TEACHERS, undefined, undefined, ['Personal', 'Jury duty']).reason).toBeNull();
    });

    test('the center\'s own names decide: "medical", "vacation", "holiday", "leave"; the first in its list wins', () => {
        expect(closestReason('sick today', ['Vacation', 'Medical'])).toBe('Medical');
        expect(closestReason('sick today', ['Sick child', 'Sick'])).toBe('Sick child');
        expect(closestReason('a trip', ['Personal', 'Vacation day'])).toBe('Vacation day');
        expect(closestReason('a trip', ['Holiday'])).toBe('Holiday');
        expect(closestReason('a trip', ['Annual leave'])).toBe('Annual leave');
        expect(closestReason('ill', ['Planned', 'Sick'])).toBe('Sick');
        // Only the topics the center has a reason for count, so the next one mentioned is used.
        expect(closestReason('sick before my trip', ['Vacation'])).toBe('Vacation');
    });

    test('a reason named exactly is it, without regard to case: an old Sick, Vacation or Other maps to the closest', () => {
        expect(closestReason('Sick', REASONS)).toBe('Sick');
        expect(closestReason(' planned LEAVE ', REASONS)).toBe('Planned leave');
        expect(closestReason('Vacation', REASONS)).toBe('Planned leave');
        expect(closestReason('Other', REASONS)).toBeNull();
        expect(closestReason('Other', [...REASONS, 'Other'])).toBe('Other');
    });

    test('odd input gives null, and the list is read safely', () => {
        for (const text of [undefined, null, '', '  ', 42]) expect(closestReason(text, REASONS)).toBeNull();
        expect(closestReason('sick', undefined)).toBeNull();
        expect(closestReason('sick', [null, 7, '  ', ' Sick '])).toBe('Sick');
    });
});

describe('LEAVE-71 a request\'s reason as shown and accepted', () => {
    test('the center\'s own in any case; anything else the closest with what it came as; the old kind when that is all it has', () => {
        expect(requestReason({ reason: 'sick ' }, REASONS)).toEqual({ reason: 'Sick', was: '' });
        expect(requestReason({ reason: 'Vacation' }, REASONS)).toEqual({ reason: 'Planned leave', was: 'Vacation' });
        expect(requestReason({ reason: 'Other' }, REASONS)).toEqual({ reason: '', was: 'Other' });
        expect(requestReason({ kind: 'vacation' }, REASONS)).toEqual({ reason: 'Planned leave', was: 'Vacation' });
        expect(requestReason({ kind: 'Jury duty' }, REASONS)).toEqual({ reason: '', was: 'Jury duty' });
        for (const r of [{ reason: null }, { reason: '  ' }, {}, null, { kind: 7 }]) expect(requestReason(r, REASONS)).toEqual({ reason: '', was: '' });
        expect(requestReason({ reason: 'Sick' }, undefined)).toEqual({ reason: '', was: 'Sick' });
    });

    test('an old kind named like something every object has (constructor, toString) shows as written, never breaks it', () => {
        expect(requestReason({ kind: 'constructor' }, REASONS)).toEqual({ reason: '', was: 'constructor' });
        expect(requestReason({ kind: 'toString' }, REASONS)).toEqual({ reason: '', was: 'toString' });
        expect(requestReason({ kind: '__proto__' }, REASONS)).toEqual({ reason: '', was: '__proto__' });
    });
});

describe('LEAVE-5 what it can\'t read stays empty, and the answer never changes', () => {
    test('days listed that are not in a row: only the first is read, the last left empty, and it says so', () => {
        expect(read('Out Dec 9 and 11')).toMatchObject({ startDate: '2026-12-09', endDate: null, scattered: true });
        expect(read('Out Dec 9, 11 and 14, 1-5pm')).toMatchObject({ startDate: '2026-12-09', endDate: null, scattered: true, start: '13:00', end: '17:00' });
        expect(read('Out Dec 9, 10 and 11')).toMatchObject({ endDate: '2026-12-11', scattered: false });
        expect(read('Out Dec 9, 1-5pm')).toMatchObject({ endDate: null, scattered: false, start: '13:00' });
        expect(read('Back on Dec 9 and 11. Out Dec 3')).toMatchObject({ startDate: '2027-12-03', scattered: false });
    });

    test('empty, blank and non-text input gives an empty guess', () => {
        const empty = { from: null, teacherId: null, startDate: null, endDate: null, start: null, end: null, reason: null, scattered: false };
        for (const input of [undefined, null, '', '   \n ', 42, {}]) expect(readRequest(input, TODAY, TEACHERS)).toEqual(empty);
    });

    test('the same text and day always give the same guess', () => {
        const text = 'From: Ana <ana.example@center.test>\r\nSubject: trip\r\n\r\nOut Dec 21-23 from 9 to 11:30';
        const first = read(text);
        expect(first).toEqual({ from: 'ana.example@center.test', teacherId: 't-ana', startDate: '2026-12-21', endDate: '2026-12-23', start: '09:00', end: '11:30', reason: 'Planned leave', scattered: false });
        expect(read(text)).toEqual(first);
    });

    test('awkward text doesn\'t break it', () => {
        expect(() => read('<<>> ((( 99/99/9999 -- to to -- 12:: am pm From: From:')).not.toThrow();
        expect(() => read('x'.repeat(50000))).not.toThrow();
        expect(read('🙂 out tomorrow 🙂').startDate).toBe('2026-12-08');
    });
});

describe('LEAVE-6 the readable part of an email file', () => {
    test('plain text is kept as it is, trimmed', () => {
        expect(readableText('  Out tomorrow\n')).toBe('Out tomorrow');
        expect(readableText('Note: out tomorrow')).toBe('Note: out tomorrow');
        expect(readableText(undefined)).toBe('');
        expect(readableText('  \n ')).toBe('');
    });

    test('an email file shows its From, Date and Subject and its body', () => {
        const eml = 'Return-Path: <ben@center.test>\r\nFrom: Ben <ben@center.test>\r\nTo: office@center.test\r\nSubject: Out\r\n tomorrow\r\nDate: Mon, 7 Dec 2026 07:01:00 -0500\r\n\r\nSorry, sick.\r\n';
        expect(readableText(eml)).toBe('From: Ben <ben@center.test>\nDate: Mon, 7 Dec 2026 07:01:00 -0500\nSubject: Out tomorrow\n\nSorry, sick.');
        expect(readableText('Subject: only a subject')).toBe('Subject: only a subject');
    });

    test('a multipart email: its plain-text part, decoded; HTML only when there is no plain text', () => {
        const qp = [
            'From: ana.example@center.test', 'Content-Type: multipart/alternative; boundary="b1"', '',
            '--b1', 'Content-Type: text/plain; charset=utf-8', 'Content-Transfer-Encoding: quoted-printable', '',
            'Out Dec 9, caf=C3=A9 trip, see you =', 'soon', '--b1', 'Content-Type: text/html', '', '<p>ignored</p>', '--b1--'
        ].join('\n');
        expect(readableText(qp)).toBe('From: ana.example@center.test\n\nOut Dec 9, café trip, see you soon');
        const html = [
            'From: a@center.test', 'Content-Type: multipart/mixed; boundary=outer', '',
            '--outer', 'Content-Type: multipart/alternative; boundary="inner"', '',
            '--inner', 'Content-Type: text/html', 'Content-Transfer-Encoding: base64', '',
            btoa('<style>p{}</style><p>Out&nbsp;Friday &amp; Monday</p><br>&lt;b&gt; &quot;x&quot; &#39;y&#39;'), '--inner--', '--outer--'
        ].join('\n');
        expect(readableText(html)).toBe('From: a@center.test\n\nOut Friday & Monday\n\n<b> "x" \'y\'');
        const broken = ['From: a@center.test', 'Content-Transfer-Encoding: base64', '', '***not base64***'].join('\n');
        expect(readableText(broken)).toBe('From: a@center.test\n\n***not base64***');
        const latin = ['From: a@center.test', 'Content-Transfer-Encoding: quoted-printable', '', 'caf=E9'].join('\n');
        expect(readableText(latin)).toBe('From: a@center.test\n\ncafé');
        const noParts = ['From: a@center.test', 'Content-Type: multipart/mixed; boundary=x', '', 'no parts here'].join('\n');
        expect(readableText(noParts)).toBe('From: a@center.test');
        const bare = ['From: a@center.test', 'Content-Type: multipart/mixed; boundary=x', '', '--x', '', 'A part with no headers', '--x--'].join('\n');
        expect(readableText(bare)).toBe('From: a@center.test\n\nA part with no headers');
        expect(readableText('From: a@center.test\nSubject: s')).toBe('From: a@center.test\nSubject: s');
    });
});

describe('LEAVE-1 LEAVE-2 header lines count only where an email has them', () => {
    test('B10: a teacher\'s own "From:", "To:" and "Date:" lines are the request, not headers', () => {
        const form = read('Time off request\nFrom: Dec 21\nTo: Dec 23\nReason: family trip');
        expect([form.startDate, form.endDate, form.from]).toEqual(['2026-12-21', '2026-12-23', null]);
        expect(dates('From: ana.example@center.test\n\nName: Ana\nDate: Friday Dec 11\nReason: sick')).toEqual(['2026-12-11', null]);
        expect(read('From: Dec 21\nTo: Dec 23')).toMatchObject({ from: null, startDate: '2026-12-21', endDate: '2026-12-23' });
        // A From line that is not a date starts an email's headers anywhere (Outlook, pasted).
        expect(dates('Please see below\n\nFrom: Ana Example\nSent: Tue, Dec 1, 2026 7:00 AM\nTo: Office\nSubject: out\n\nOut tomorrow')).toEqual(['2026-12-02', null]);
        expect(read('See below\n\nFrom: Ben <ben@center.test>\nDate: Fri, 4 Dec 2026 10:00\nTo: office@center.test\n\nOut tomorrow')).toMatchObject({ teacherId: 't-ben', startDate: '2026-12-05' });
    });

    test('B12: in a forwarded email, "tomorrow" counts from the teacher\'s own email', () => {
        const g = read('From: director@center.test\nDate: Fri, 4 Dec 2026 10:00:00 -0500\n\nFYI\n\n---------- Forwarded message ---------\nFrom: Ana <ana.example@center.test>\nDate: Tue, 1 Dec 2026 07:00:00 -0500\nSubject: out\n\nI will be out tomorrow');
        expect([g.teacherId, g.startDate]).toEqual(['t-ana', '2026-12-02']);
        const outlook = read('From: office@center.test\nDate: Fri, 4 Dec 2026 10:00\n\n________________________________\nFrom: Ben <ben@center.test>\nSent: Tue, Dec 1, 2026 7:00 AM\n\nOut tomorrow');
        expect([outlook.teacherId, outlook.startDate]).toEqual(['t-ben', '2026-12-02']);
        // No date with the teacher's From line: the first one given.
        expect(read('From: office@center.test\nDate: Fri, 4 Dec 2026 10:00\n\n-----Original Message-----\nFrom: Ben <ben@center.test>\n\nOut tomorrow').startDate).toBe('2026-12-05');
    });
});

describe('LEAVE-2 more ways days are written', () => {
    test('S3: a date written out in the message beats "tomorrow" or a weekday in the subject', () => {
        const sunday = 'From: Ben <ben@center.test>\nDate: Sun, 6 Dec 2026 19:02:00 -0500\nSubject: sick tomorrow\n\n';
        expect(dates(`${sunday}Sorry, I won't be in on Tuesday Dec 8.`)).toEqual(['2026-12-08', null]);
        expect(dates('Subject: out Monday\n\nI need Dec 9-10 off')).toEqual(['2026-12-09', '2026-12-10']);
        // With no date written out in the message, the subject's word still counts.
        expect(dates(`${sunday}Sorry, I won't be in.`)).toEqual(['2026-12-07', null]);
        expect(dates(`${sunday}I won't be in Tuesday either.`)).toEqual(['2026-12-07', null]);
        // A date written out in the subject is still the first day.
        expect(dates('Subject: out Dec 9\n\nback on Dec 14, out tomorrow too')).toEqual(['2026-12-09', null]);
        // Inside a forwarded email, its own subject counts the same way.
        expect(dates('From: Office <office@center.test>\nSubject: Fwd: sick today\n\n---------- Forwarded message ---------\nFrom: Ben <ben@center.test>\nSubject: sick today\n\nOut 12/10')).toEqual(['2026-12-10', null]);
    });

    test('B5: a reply\'s "On ... wrote:" line is not a day off', () => {
        expect(dates('From: ana.example@center.test\n\nSee below, same as I said.\n\nOn Mon, Dec 7, 2026 at 8:14 AM Ana <ana.example@center.test> wrote:\n> I need Dec 18 off')).toEqual(['2026-12-18', null]);
        expect(dates('See below.\n\nOn Dec 4, 2026, at 9:02 AM, Ana <ana.example@center.test> wrote:\n> Out Friday')).toEqual(['2026-12-11', null]);
        // Wrapped onto two lines, as Gmail does with a long name.
        expect(dates('See below.\n\nOn Fri, Dec 4, 2026 at 9:02 AM Ana Example <\nana.example@center.test> wrote:\n> Out Dec 18')).toEqual(['2026-12-18', null]);
        expect(dates('On Friday I will be out')).toEqual(['2026-12-11', null]);
    });

    test('B6: a weekday with its date written in numbers is that date', () => {
        expect(dates('I will be out Mon 12/14')).toEqual(['2026-12-14', null]);
        expect(dates('Out Mon 12/14 - Wed 12/16')).toEqual(['2026-12-14', '2026-12-16']);
        expect(dates('Out Monday, 12/14/27')).toEqual(['2027-12-14', null]);
    });

    test('B8: weekdays listed in a row are a range', () => {
        expect(dates("I'll be out Thursday and Friday")).toEqual(['2026-12-10', '2026-12-11']);
        expect(dates('Out Wednesday, Thursday and Friday')).toEqual(['2026-12-09', '2026-12-11']);
        expect(dates('Out today and tomorrow')).toEqual([TODAY, '2026-12-08']);
        expect(dates('Out Mon, Dec 14 and Tue, Dec 15')).toEqual(['2026-12-14', '2026-12-15']);
        expect(dates('Out Dec 9 and Dec 10')).toEqual(['2026-12-09', '2026-12-10']);
    });

    test('B9: "between" one date "and" another is a range', () => {
        expect(dates('Away between Dec 21 and Dec 23')).toEqual(['2026-12-21', '2026-12-23']);
        expect(dates('Away between Dec 21 and 23')).toEqual(['2026-12-21', '2026-12-23']);
        expect(dates('Away between Monday and Wednesday')).toEqual([TODAY, '2026-12-09']);
        expect(dates('Away between Dec 21 and 9am')).toEqual(['2026-12-21', null]);
    });

    test('B11: "back to work" and "return to work" give the day they return, not a day off', () => {
        expect(read('I have the flu. I will be back to work on Thursday.').startDate).toBeNull();
        expect(read('Surgery recovery, I return to work Dec 14').startDate).toBeNull();
        expect(dates('Out tomorrow, returning to work on Thursday')).toEqual(['2026-12-08', null]);
    });

    test('LEAVE-2 "won\'t be back until Thursday" gives the day they return, so the last day off is the day before', () => {
        expect(dates("I won't be back to work until Thursday")).toEqual([null, '2026-12-09']);
        expect(dates('Not back until Dec 14, sorry')).toEqual([null, '2026-12-13']);
        expect(dates('I am not returning till the 10th')).toEqual([null, '2026-12-09']);
        // "Out until" names the last day off (LEAVE-2), weekday or date.
        expect(dates('Out until Thursday')).toEqual([null, '2026-12-10']);
    });

    test('B19: a range\'s last day number smaller than its first is in the next month', () => {
        expect(dates('Out Dec 30-2', '2026-12-28')).toEqual(['2026-12-30', '2027-01-02']);
    });

    test('Outlook\'s "Sent:" line with its year is the date the email was sent', () => {
        expect(dates('Sent: Fri, Dec 4, 2026 8:14 AM\nTo: office@center.test\n\nOut tomorrow')).toEqual(['2026-12-05', null]);
    });
});

describe('LEAVE-5 listed days that are not in a row say so', () => {
    test('B7: days listed with their month repeated', () => {
        expect(read('Out Dec 9 and Dec 11')).toMatchObject({ startDate: '2026-12-09', endDate: null, scattered: true });
        expect(read('Out 12/9 and 12/11')).toMatchObject({ startDate: '2026-12-09', endDate: null, scattered: true });
        expect(read('Out Dec 9, 10 and Dec 14')).toMatchObject({ endDate: null, scattered: true });
        expect(read('Out Dec 9 and Feb 30')).toMatchObject({ endDate: null, scattered: true });
        expect(read('Days off:\nDec 9\nDec 11')).toMatchObject({ startDate: '2026-12-09', scattered: true });
        expect(read('Days off:\n• Dec 9\n• Dec 10')).toMatchObject({ startDate: '2026-12-09', endDate: '2026-12-10', scattered: false });
    });

    test('B8: weekdays listed that are not in a row', () => {
        expect(read('Out Monday and Wednesday')).toMatchObject({ startDate: TODAY, endDate: null, scattered: true });
        // A different kind of date after it is not part of a list.
        expect(read('Out Dec 9, Thursday is fine too')).toMatchObject({ endDate: null, scattered: false });
        expect(read('Out Thursday and sun burned')).toMatchObject({ endDate: null, scattered: false });
    });
});

describe('LEAVE-3 a time "to close" ends at the center\'s closing time', () => {
    test('H3: "from 1 to close" is 1 PM to closing when the closing time is known', () => {
        const at = (text, closes) => {
            const r = readRequest(text, TODAY, TEACHERS, closes);
            return [r.start, r.end];
        };
        expect(at('out Thursday afternoon from 1 to close', '18:00')).toEqual(['13:00', '18:00']);
        expect(at('out from 2:30pm until closing', '17:30')).toEqual(['14:30', '17:30']);
        expect(at('leaving at 3 to end of day', '18:00')).toEqual(['15:00', '18:00']);
        // Not known, or not after the start: no times (a whole day, for the admin to check).
        expect(at('out from 1 to close')).toEqual([null, null]);
        expect(at('out from 1 to close', 'soon')).toEqual([null, null]);
        expect(at('out from 7pm to close', '18:00')).toEqual([null, null]);
        // A written range still comes first.
        expect(at('out 9-11am, then from 1 to close', '18:00')).toEqual(['09:00', '11:00']);
    });
});

describe('LEAVE-6 more email files', () => {
    test('B13: a file saved with a "From - " line first is still decoded', () => {
        const raw = 'From - Mon Dec 07 08:14:00 2026\nX-Mozilla-Status: 0001\nFrom: Ana <ana.example@center.test>\nDate: Mon, 7 Dec 2026 08:14:00 -0500\nSubject: =?UTF-8?B?T3V0IERlYyAxOA==?=\nContent-Type: text/plain\nContent-Transfer-Encoding: base64\n\nT3V0IERlYyAxOCBmb3IgYSB3ZWRkaW5n\n';
        expect(readableText(raw)).toBe('From: Ana <ana.example@center.test>\nDate: Mon, 7 Dec 2026 08:14:00 -0500\nSubject: Out Dec 18\n\nOut Dec 18 for a wedding');
        expect(read(readableText(raw)).startDate).toBe('2026-12-18');
        // A note that only starts like one is kept as it is.
        expect(readableText('From Monday to Wednesday I am out')).toBe('From Monday to Wednesday I am out');
    });

    test('B14: encoded From and Subject lines are decoded', () => {
        const raw = 'From: =?UTF-8?Q?Ana_Ex=C3=A1mple?= <ana.example@center.test>\nDate: Mon, 7 Dec 2026 08:14:00 -0500\nSubject: =?UTF-8?B?T3V0IERlYyAxOA==?=\n\nSee subject.';
        expect(readableText(raw)).toContain('Subject: Out Dec 18');
        expect(readableText(raw)).toContain('From: Ana Exámple <ana.example@center.test>');
        expect(readableText('From: a@center.test\nSubject: =?utf-8?q?Out_Dec?= =?utf-8?q?_18?=\n\nx')).toContain('Subject: Out Dec 18');
        expect(readableText('From: a@center.test\nSubject: =?iso-8859-1?q?caf=E9?=\n\nx')).toContain('Subject: café');
        expect(readableText('From: a@center.test\nSubject: =?utf-8?b?***?=\n\nx')).toContain('Subject: =?utf-8?b?***?=');
    });

    test('B15: the message is shown, not a text file attached to it', () => {
        const raw = ['From: ana.example@center.test', 'Content-Type: multipart/mixed; boundary="MIX"', '', '--MIX', 'Content-Type: multipart/alternative; boundary="ALT"', '', '--ALT', 'Content-Type: text/plain', '', 'Out Dec 18 please', '--ALT', 'Content-Type: text/html', '', '<p>Out Dec 18 please</p>', '--ALT--', '--MIX', 'Content-Type: text/plain; name="lesson-plan.txt"', 'Content-Disposition: attachment; filename="lesson-plan.txt"', '', 'Lesson plan for Jan 5 to Jan 9', '--MIX--', ''].join('\n');
        expect(readableText(raw)).toBe('From: ana.example@center.test\n\nOut Dec 18 please');
        const htmlOnly = ['From: a@center.test', 'Content-Type: multipart/mixed; boundary="M"', '', '--M', 'Content-Type: text/plain; name="notes.txt"', '', 'Notes for Jan 5', '--M', 'Content-Type: text/html', '', '<p>Out Dec 18</p>', '--M--'].join('\n');
        expect(readableText(htmlOnly)).toBe('From: a@center.test\n\nOut Dec 18');
        const onlyAttached = ['From: a@center.test', 'Content-Type: multipart/mixed; boundary="M"', '', '--M', 'Content-Disposition: attachment', '', 'Notes', '--M--'].join('\n');
        expect(readableText(onlyAttached)).toBe('From: a@center.test');
    });

    test('B16: HTML entities are decoded and list items are lines of their own', () => {
        const raw = 'From: ana.example@center.test\nContent-Type: text/html\n\n<p>Away Dec 21&ndash;23</p>';
        expect(dates(readableText(raw))).toEqual(['2026-12-21', '2026-12-23']);
        expect(readableText('From: a@center.test\nContent-Type: text/html\n\nAway Dec 21&#8211;23 &#x2014; caf&eacute; &mdash; &rsquo;&hellip; &bogus; &#9999999;')).toBe('From: a@center.test\n\nAway Dec 21–23 — café — ’… &bogus; &#9999999;');
        const list = 'From: a@center.test\nContent-Type: text/html\n\n<p>Days off:</p><ul><li>Dec 9</li><li>Dec 11</li></ul>';
        expect(read(readableText(list))).toMatchObject({ startDate: '2026-12-09', scattered: true });
    });

    test('an HTML name that is no character it knows stays as written, also one every object has (&constructor;)', () => {
        expect(readableText('From: a@center.test\nContent-Type: text/html\n\n&constructor; &toString; &valueOf; &amp;')).toBe('From: a@center.test\n\n&constructor; &toString; &valueOf; &');
    });

    test('B17: a quoted-printable body keeps characters written as they are', () => {
        const raw = 'From: ana.example@center.test\nContent-Type: text/plain; charset=utf-8\nContent-Transfer-Encoding: quoted-printable\n\nAway Dec 21—23 caf=C3=A9';
        expect(readableText(raw)).toBe('From: ana.example@center.test\n\nAway Dec 21—23 café');
        expect(readableText('From: a@center.test\nContent-Transfer-Encoding: quoted-printable\n\nhi \uD800 there 🙂')).toBe('From: a@center.test\n\nhi � there 🙂');
    });
});

describe('LEAVE-6 LEAVE-13 a large broken file is read quickly', () => {
    test('B20: HTML with no closing ">" or unclosed style blocks does not stall the screen', () => {
        const t0 = Date.now();
        readableText(`From: a@b.test\nContent-Type: text/html\n\n${'<'.repeat(200000)}`);
        readableText(`From: a@b.test\nContent-Type: text/html\n\n${'<style'.repeat(150000)}`);
        expect(Date.now() - t0).toBeLessThan(1000);
        expect(readableText('From: a@b.test\nContent-Type: text/html\n\n<p>a</p><style>p{}</style><p>b</p><script>x()')).toBe('From: a@b.test\n\na\nb');
        expect(readableText('From: a@b.test\nContent-Type: text/html\n\n<p>a</p><style>p{}</style')).toBe('From: a@b.test\n\na');
    });
});

describe('ROOMS-8 TEACH-13 a week is named by its dates the same way on both week views', () => {
    test('one month says it once; across months both months; across years both years', () => {
        expect(weekLabel('2026-12-07', '2026-12-13')).toBe('Dec 7 to 13, 2026');
        expect(weekLabel('2026-11-30', '2026-12-06')).toBe('Nov 30 to Dec 6, 2026');
        expect(weekLabel('2026-12-28', '2027-01-03')).toBe('Dec 28, 2026 to Jan 3, 2027');
    });
});

// Sunday December 6, Wednesday December 9 and Wednesday December 30, 2026 (the year's end).
const SUN = '2026-12-06';
const WED = '2026-12-09';
const YEAR_END = '2026-12-30';

describe('LEAVE-2 the days people say without a date', () => {
    test('"next Tuesday" is the Tuesday of next week (weeks run Monday to Sunday), still a guess to check', () => {
        expect(dates('Out next Tuesday', SUN)).toEqual(['2026-12-08', null]);
        expect(dates('Out next Tuesday', WED)).toEqual(['2026-12-15', null]);
        expect(dates('Out next Tuesday', YEAR_END)).toEqual(['2027-01-05', null]);
        // Monday: "next Friday" is next week's, not this week's.
        expect(dates('Out next Friday')).toEqual(['2026-12-18', null]);
        expect(read('Out next Tuesday', WED)).toMatchObject({ scattered: false });
    });

    test('"next week" and "all next week" are Monday to Friday of next week', () => {
        for (const text of ['I am out next week', 'Out all next week', 'I need the whole of next week off']) {
            expect(dates(text, SUN)).toEqual(['2026-12-07', '2026-12-11']);
            expect(dates(text, WED)).toEqual(['2026-12-14', '2026-12-18']);
            expect(dates(text, YEAR_END)).toEqual(['2027-01-04', '2027-01-08']);
        }
    });

    test('"next week" is the center\'s open days when they are known', () => {
        // Open Tuesday to Saturday, given out of order and with a repeat.
        expect(readRequest('Out next week', WED, [], null, [6, 2, 3, 4, 5, 2])).toMatchObject({ startDate: '2026-12-15', endDate: '2026-12-19' });
        expect(readRequest('Out next week', WED, [], null, [3])).toMatchObject({ startDate: '2026-12-16', endDate: null });
        // Nothing usable reads as Monday to Friday.
        for (const open of [[], [0, 8, 'Mon', 2.5], 'Mon-Fri']) expect(readRequest('Out next week', WED, [], null, open)).toMatchObject({ startDate: '2026-12-14', endDate: '2026-12-18' });
    });

    test('"next week" talked about with no sign anyone is away is not a day off', () => {
        expect(dates('Can we talk next week about my schedule?', WED)).toEqual([null, null]);
        expect(dates('Out Friday. See you next week', WED)).toEqual(['2026-12-11', null]);
        expect(dates('Out tomorrow, back next week', WED)).toEqual(['2026-12-10', null]);
    });

    test('a weekday with "next week" in the same sentence is in next week', () => {
        expect(dates('Out Tuesday next week', SUN)).toEqual(['2026-12-08', null]);
        expect(dates('Out Tuesday next week')).toEqual(['2026-12-15', null]);
        expect(dates('Next week I am out Monday and Tuesday', WED)).toEqual(['2026-12-14', '2026-12-15']);
        expect(dates('Out Monday through Wednesday next week', YEAR_END)).toEqual(['2027-01-04', '2027-01-06']);
        // "except Tuesday" doesn't narrow the week.
        expect(dates('Out next week except Tuesday', WED)).toEqual(['2026-12-14', '2026-12-18']);
        // "sat" as a word is not a weekday narrowing it.
        expect(dates('I sat down and decided I need next week off', WED)).toEqual(['2026-12-14', '2026-12-18']);
    });

    test('"this Friday" is the next Friday on or after today', () => {
        expect(dates('Out this Friday', SUN)).toEqual(['2026-12-11', null]);
        expect(dates('Out this Friday', WED)).toEqual(['2026-12-11', null]);
        expect(dates('Out this Friday', YEAR_END)).toEqual(['2027-01-01', null]);
    });

    test('"the 14th and 15th" and "14th-15th" are a range', () => {
        for (const text of ['Out the 14th and 15th', 'Out 14th-15th', 'Out the 14th and the 15th']) {
            expect(dates(text, SUN)).toEqual(['2026-12-14', '2026-12-15']);
            expect(dates(text, WED)).toEqual(['2026-12-14', '2026-12-15']);
            expect(dates(text, YEAR_END)).toEqual(['2027-01-14', '2027-01-15']);
        }
        expect(dates('Out the 31st and 1st', YEAR_END)).toEqual(['2026-12-31', '2027-01-01']);
        // A number that isn't written as a day isn't listed.
        expect(read('Out the 14th, 2 kids sick', WED)).toMatchObject({ startDate: '2026-12-14', endDate: null, scattered: false });
    });

    test('"Monday through Wednesday" is a range', () => {
        expect(dates('Out Monday through Wednesday', SUN)).toEqual(['2026-12-07', '2026-12-09']);
        expect(dates('Out Monday through Wednesday', WED)).toEqual(['2026-12-14', '2026-12-16']);
        expect(dates('Out Monday through Wednesday', YEAR_END)).toEqual(['2027-01-04', '2027-01-06']);
        expect(dates('Out next Monday to next Wednesday', WED)).toEqual(['2026-12-14', '2026-12-16']);
        // A week is not the end of a range.
        expect(dates('Out Monday to next week', WED)).toEqual(['2026-12-14', null]);
        expect(read('Out Monday and next week', WED)).toMatchObject({ startDate: '2026-12-14', endDate: null, scattered: false });
    });

    test('"the rest of the week" is today to the last open day of this week', () => {
        expect(dates('Sick, out the rest of the week', WED)).toEqual(['2026-12-09', '2026-12-11']);
        expect(dates('Sick, out for rest of this week', YEAR_END)).toEqual(['2026-12-30', '2027-01-01']);
        expect(dates('Sick, out the rest of the week', '2026-12-11')).toEqual(['2026-12-11', null]);
        // A center open on Saturday: Saturday is the last day.
        expect(readRequest('Out the rest of the week', WED, [], null, [1, 2, 3, 4, 5, 6])).toMatchObject({ startDate: '2026-12-09', endDate: '2026-12-12' });
    });

    test('"out until Thursday" and "not back until next week" still name the last day off', () => {
        expect(dates('Out until Thursday', SUN)).toEqual([null, '2026-12-10']);
        expect(dates('Out until Thursday', WED)).toEqual([null, '2026-12-10']);
        expect(dates('Out until Thursday', YEAR_END)).toEqual([null, '2026-12-31']);
        expect(dates("Won't be back until next week", WED)).toEqual([null, '2026-12-13']);
    });
});

describe('LEAVE-5 the days people say without a date', () => {
    test('"tomorrow and Wednesday" is a range when in a row, otherwise the first day and the note to check', () => {
        expect(read('Out tomorrow and Wednesday')).toMatchObject({ startDate: '2026-12-08', endDate: '2026-12-09', scattered: false });
        expect(read('Out tomorrow and Wednesday', SUN)).toMatchObject({ startDate: '2026-12-07', endDate: null, scattered: true });
        expect(read('Out tomorrow and Wednesday', WED)).toMatchObject({ startDate: '2026-12-10', endDate: null, scattered: true });
        expect(read('Out tomorrow and Wednesday', YEAR_END)).toMatchObject({ startDate: '2026-12-31', endDate: null, scattered: true });
        expect(read('Out the 14th and 16th', WED)).toMatchObject({ startDate: '2026-12-14', endDate: null, scattered: true });
    });

    test('"the rest of the week" with no open day left this week stays empty', () => {
        expect(dates('Sick, out the rest of the week', SUN)).toEqual([null, null]);
        expect(dates('Sick, out the rest of the week', '2026-12-12')).toEqual([null, null]);
    });
});
