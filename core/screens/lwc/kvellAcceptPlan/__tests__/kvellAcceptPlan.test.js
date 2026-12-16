import { acceptPlan, alreadyAbsent, draftOf, oneTimeWords } from 'c/kvellAcceptPlan';

// Every name here is invented. 2026-12-07 is a Monday.
const TEACHERS = [
    { id: 't-ana', name: 'Ana Example', active: true },
    { id: 't-ben', name: 'Ben Sample', active: true },
    { id: 't-old', name: 'Old Teacher', active: false }
];
const RANGE = { from: '2026-11-30', to: '2027-01-07' };
const DRAFT = { teacherId: 't-ana', reason: 'Sick', startDate: '2026-12-09', endDate: '', wholeDay: true, start: '', end: '' };

function data(fields = {}) {
    return { teachers: TEACHERS, absences: [], requests: [], center: { specialDays: [], absenceReasons: ['Sick', 'Planned leave'] }, range: RANGE, ...fields };
}
const times = (start, end) => ({ wholeDay: false, start, end });
const plan = (draft = {}, fields = {}, options) => acceptPlan(data(fields), { id: 'rq-1' }, { ...DRAFT, ...draft }, options);
const errorsOf = (p) => p.errors.map((e) => [e.field, e.text]);
const recordedDays = (p) => p.changes.filter((c) => c.kind === 'absence' && c.type === 'saveRecord').map((c) => c.record.date);

describe('LEAVE-11 R34 Accept records one absence per open day not already recorded, then the request', () => {
    test.each([
        ['one whole day', {}, {}, ['2026-12-09'], 'Accepted. Recorded for Ana Example on 1 day (Wed, Dec 9).'],
        [
            'days the center is closed are skipped (a closing for some rooms only is not one), and a day held whole counts as recorded',
            { startDate: '2026-12-21', endDate: '2026-12-28' },
            { center: { specialDays: [{ date: '2026-12-22', closed: true }, { date: '2026-12-23', closed: true, roomIds: ['r-pre'] }] }, absences: [{ id: 'a', teacherId: 't-ana', date: '2026-12-21' }] },
            ['2026-12-23', '2026-12-24', '2026-12-25', '2026-12-28'],
            'Accepted. Recorded for Ana Example on 4 days (Wed, Dec 23 to Mon, Dec 28); 3 closed days skipped, 1 day already recorded.'
        ],
        [
            'one closed day, and two days held by a whole day and by a stretch taking in the times asked',
            { startDate: '2026-12-21', endDate: '2026-12-24', ...times('13:00', '15:00') },
            {
                center: { specialDays: [{ date: '2026-12-22', closed: true, roomIds: [] }] },
                absences: [{ id: 'a', teacherId: 't-ana', date: '2026-12-21' }, { id: 'b', teacherId: 't-ana', date: '2026-12-23', start: '12:00', end: '15:00' }]
            },
            ['2026-12-24'],
            'Accepted. Recorded for Ana Example on 1 day (Thu, Dec 24); 1 closed day skipped, 2 days already recorded.'
        ],
        [
            'two back-to-back absences together cover the time asked',
            { startDate: '2026-12-08', endDate: '2026-12-09', ...times('13:00', '17:00') },
            { absences: [{ id: 'x', teacherId: 't-ana', date: '2026-12-08', start: '15:00', end: '17:00' }, { id: 'y', teacherId: 't-ana', date: '2026-12-08', start: '13:00', end: '15:00' }] },
            ['2026-12-09'],
            'Accepted. Recorded for Ana Example on 1 day (Wed, Dec 9); 1 day already recorded.'
        ],
        [
            'every open day already recorded: only the request is marked accepted',
            { startDate: '2026-12-08', ...times('09:30', '11:00') },
            { absences: [{ id: 'a', teacherId: 't-ana', date: '2026-12-08', start: '09:00', end: '11:00' }] },
            [],
            'Accepted. Nothing new to record for Ana Example; 1 day already recorded.'
        ],
        [
            "another teacher's absence is not this one's",
            {},
            { absences: [{ id: 'a', teacherId: 't-ben', date: '2026-12-09' }] },
            ['2026-12-09'],
            'Accepted. Recorded for Ana Example on 1 day (Wed, Dec 9).'
        ],
        [
            'a center without open weekdays set opens Monday to Friday (R34)',
            { startDate: '2026-12-12', endDate: '2026-12-14' },
            { center: undefined, absences: undefined },
            ['2026-12-14'],
            'Accepted. Recorded for Ana Example on 1 day (Mon, Dec 14); 2 closed days skipped.'
        ]
    ])('%s', (_, draft, fields, days, done) => {
        const p = plan(draft, fields);
        expect([errorsOf(p), p.need, recordedDays(p), p.done]).toEqual([[], null, days, done]);
        expect(p.changes.at(-1)).toEqual({ type: 'saveRecord', kind: 'request', record: expect.objectContaining({ id: 'rq-1', status: 'accepted', checked: true }) });
        expect(p.saying).toBe(days.length ? `Saving ${days.length} ${days.length === 1 ? 'day' : 'days'} for Ana Example…` : 'Saving…');
        expect(p.date).toBe(days[0] ?? null);
    });

    test('LEAVE-73 the change: each absence with its times and exactly the reason chosen, then the request as checked', () => {
        expect(plan({ ...times('13:00', '17:00'), reason: 'vacation' }).changes).toEqual([
            { type: 'saveRecord', kind: 'absence', record: { teacherId: 't-ana', date: '2026-12-09', start: '13:00', end: '17:00', reason: 'vacation', requestId: 'rq-1' } },
            { type: 'saveRecord', kind: 'request', record: { id: 'rq-1', teacherId: 't-ana', reason: 'vacation', startDate: '2026-12-09', endDate: null, start: '13:00', end: '17:00', status: 'accepted', checked: true } }
        ]);
        // None given is none, with no mapping; a whole day has no times, even with times left in the form.
        const none = plan({ reason: '', endDate: '2026-12-10', start: '13:00', end: '17:00' });
        expect(none.changes.map((c) => [c.record.reason, c.record.start, c.record.end])).toEqual([[null, null, null], [null, null, null], [null, null, null]]);
    });

    test('LEAVE-71 a request as its form starts: the closest of the center\'s reasons, whole day when it has no times', () => {
        expect(draftOf({ teacherId: 't-ana', reason: 'Vacation', startDate: '2026-12-09' }, ['Sick', 'Planned leave'])).toEqual({
            teacherId: 't-ana', reason: 'Planned leave', startDate: '2026-12-09', endDate: '', wholeDay: true, start: '', end: ''
        });
        expect(draftOf(null, [])).toBeNull();
    });
});

describe('LEAVE-10 LEAVE-11 Accept refuses in words, and then sends nothing', () => {
    test.each([
        ['times off the five-minute marks', times('13:02', '17:00'), {}, [['times', 'Use times on 5-minute marks, such as 7:30 or 7:35.']]],
        ['an end before the start', times('18:00', '17:00'), {}, [['times', 'The end time must be after the start time.']]],
        ['24:00 typed as the end, no time an absence keeps (SETUP-77 FILE-4)', times('13:00', '24:00'), {}, [['times', 'Write the times such as 7:30 AM or 2:15 PM.']]],
        ['a missing time', times('', '17:00'), {}, [['times', 'Enter a start and an end time, or choose whole day.']]],
        ['a last day before the first', { endDate: '2026-12-01' }, {}, [['endDate', 'The last day is before the first day.']]],
        ['more than 60 days', { endDate: '2027-03-01' }, {}, [['endDate', 'That is more than 60 days. Check the dates.']]],
        ['days that aren\'t dates', { startDate: 'soon', endDate: '2026-13-01' }, {}, [['startDate', 'The first day is not a date.'], ['endDate', 'The last day is not a date.']]],
        ['no teacher and no first day', { teacherId: '', startDate: '' }, {}, [['teacherId', 'Choose the teacher it is from.'], ['startDate', 'Enter the first day.']]],
        ['a teacher no longer active', { teacherId: 't-old' }, {}, [['teacherId', 'Old Teacher is no longer an active teacher. Choose who it is from.']]],
        ['no open day at all', { startDate: '2026-12-12', endDate: '2026-12-13' }, {}, [[null, 'The center is closed on every one of these days.']]],
        [
            'a day only partly recorded, never skipped as already recorded',
            { endDate: '2026-12-10' },
            { absences: [{ id: 'a', teacherId: 't-ana', date: '2026-12-09', start: '09:00', end: '11:00' }] },
            [[null, 'Wed, Dec 9: Ana Example already has an absence recorded (9:00 AM to 11:00 AM). Please change that one, or the times here.']]
        ],
        [
            'a gap between two absences still leaves part unrecorded',
            { startDate: '2026-12-08', ...times('13:00', '17:00') },
            { absences: [{ id: 'x', teacherId: 't-ana', date: '2026-12-08', start: '15:00', end: '17:00' }, { id: 'y', teacherId: 't-ana', date: '2026-12-08', start: '13:00', end: '14:30' }] },
            [[null, 'Tue, Dec 8: Ana Example already has an absence recorded (3:00 PM to 5:00 PM). Please change that one, or the times here.']]
        ]
    ])('%s', (_, draft, fields, errors) => {
        const p = plan(draft, fields);
        expect([errorsOf(p), p.need]).toEqual([errors, null]);
    });

    test('times inside what is already held count as recorded', () => {
        const p = plan({ endDate: '2026-12-10', ...times('09:30', '11:00') }, { absences: [{ id: 'a', teacherId: 't-ana', date: '2026-12-09', start: '09:00', end: '11:00' }] });
        expect([errorsOf(p), recordedDays(p)]).toEqual([[], ['2026-12-10']]);
    });
});

describe('LEAVE-22 days outside the records held are asked for, and refused in words until they are held', () => {
    const loading = (span) => [[null, `Still loading ${span}. Please try again in a moment.`]];
    test.each([
        ['days all outside', { startDate: '2027-01-11', endDate: '2027-01-12' }, RANGE, loading('Mon, Jan 11 to Tue, Jan 12'), { date: '2027-01-11', to: '2027-01-12' }],
        ['starting inside and ending outside: its first day to its last', { startDate: '2026-12-28', endDate: '2027-01-05' }, { from: '2026-12-01', to: '2026-12-31' }, loading('Fri, Jan 1 to Tue, Jan 5'), { date: '2026-12-28', to: '2027-01-05' }],
        ['to the 31st day after the first, it still asks', { startDate: '2026-12-28', endDate: '2027-01-28' }, { from: '2026-12-01', to: '2026-12-31' }, loading('Fri, Jan 1 to Thu, Jan 28'), { date: '2026-12-28', to: '2027-01-28' }],
        ['one day outside is named on its own', { startDate: '2027-01-28', endDate: '2027-01-29' }, { from: '2026-12-01', to: '2027-01-28' }, loading('Fri, Jan 29'), { date: '2027-01-28', to: '2027-01-29' }],
        [
            'longer than one load can hold: refused at once, saying what to do, nothing asked',
            { startDate: '2026-12-28', endDate: '2027-01-29' },
            { from: '2026-12-01', to: '2026-12-31' },
            [[null, "This is too many days to accept at once. Shorten it to Mon, Dec 28 to Thu, Jan 28, then add the rest as another request."]],
            null
        ]
    ])('%s', (_, draft, range, errors, need) => {
        const p = plan(draft, { range });
        expect([errorsOf(p), p.need]).toEqual([errors, need]);
    });

    test('once held, they are checked and recorded', () => {
        const p = plan({ startDate: '2027-01-11', endDate: '2027-01-12' }, { range: { from: '2027-01-01', to: '2027-02-11' }, absences: [{ id: 'j', teacherId: 't-ana', date: '2027-01-11' }] });
        expect([errorsOf(p), p.need, recordedDays(p)]).toEqual([[], null, ['2027-01-12']]);
    });
});

/** A request (rq-c) that changes Ana's earlier one (rq-e, Dec 14 to 16), whose absences name it. */
function changing({ earlier = {}, absences, range = RANGE } = {}) {
    return data({
        range,
        requests: [{ id: 'rq-e', teacherId: 't-ana', reason: 'Planned leave', status: 'accepted', startDate: '2026-12-14', endDate: '2026-12-16', start: null, end: null, ...earlier }],
        absences: absences ?? [
            { id: 'a-e1', teacherId: 't-ana', date: '2026-12-14', start: null, end: null, requestId: 'rq-e' },
            { id: 'a-e2', teacherId: 't-ana', date: '2026-12-15', start: null, end: null, requestId: 'rq-e' },
            { id: 'a-e3', teacherId: 't-ana', date: '2026-12-16', start: '09:00', end: '12:00', requestId: 'rq-e' }
        ]
    });
}
const CHANGE = { id: 'rq-c', replacesId: 'rq-e' };
const changeDraft = (fields = {}) => ({ ...DRAFT, reason: 'Planned leave', startDate: '2026-12-15', endDate: '2026-12-18', ...fields });
const linesOf = (p) => [p.heading, ...p.lines.map((l) => l.text)];

describe('LEAVE-27 accepting a change: what it will do, worked out before the yes', () => {
    test('days to record, the earlier absences no longer covered, and the earlier request marked replaced, as one change in order', () => {
        const p = acceptPlan(changing(), CHANGE, changeDraft());
        expect([errorsOf(p), p.earlier.id, p.yesLabel]).toEqual([[], 'rq-e', 'Accept']);
        expect(linesOf(p)).toEqual([
            "Accept this change to Ana Example's request?",
            'Add 3 days: Wed, Dec 16 to Fri, Dec 18 (1 day already recorded).',
            'Remove 2 days: Mon, Dec 14; Wed, Dec 16 (9:00 AM to 12:00 PM).'
        ]);
        const absence = (date) => ({ type: 'saveRecord', kind: 'absence', record: { teacherId: 't-ana', date, start: null, end: null, reason: 'Planned leave', requestId: 'rq-c' } });
        expect(p.changes).toEqual([
            { type: 'removeRecord', kind: 'absence', id: 'a-e1' },
            { type: 'removeRecord', kind: 'absence', id: 'a-e3' },
            absence('2026-12-16'), absence('2026-12-17'), absence('2026-12-18'),
            { type: 'saveRecord', kind: 'request', record: { id: 'rq-e', status: 'replaced' } },
            { type: 'saveRecord', kind: 'request', record: { id: 'rq-c', teacherId: 't-ana', reason: 'Planned leave', startDate: '2026-12-15', endDate: '2026-12-18', start: null, end: null, status: 'accepted', checked: true } }
        ]);
        expect(p.done).toBe('Accepted. Recorded for Ana Example on 3 days (Wed, Dec 16 to Fri, Dec 18); 1 day already recorded; removed 2 days from the earlier request.');
    });

    test.each([
        [
            'nothing new to record',
            changing(), changeDraft({ startDate: '2026-12-14', endDate: '2026-12-15' }),
            ['Remove 1 day: Wed, Dec 16 (9:00 AM to 12:00 PM).'],
            'Accepted. Nothing new to record for Ana Example; 2 days already recorded; removed 1 day from the earlier request.'
        ],
        [
            'and nothing to remove (its absences removed by hand)',
            changing({ absences: [{ id: 'a-e1', teacherId: 't-ana', date: '2026-12-14', requestId: 'rq-e' }, { id: 'a-e2', teacherId: 't-ana', date: '2026-12-15', requestId: 'rq-e' }] }),
            changeDraft({ startDate: '2026-12-14', endDate: '2026-12-15' }),
            [],
            'Accepted. Nothing new to record for Ana Example; 2 days already recorded.'
        ],
        [
            'an earlier request with only a last day',
            changing({ earlier: { startDate: null, endDate: '2026-12-16' }, range: { from: '2026-12-15', to: '2027-01-15' } }), changeDraft(),
            ['Add 3 days: Wed, Dec 16 to Fri, Dec 18 (1 day already recorded).', 'Remove 2 days: Mon, Dec 14; Wed, Dec 16 (9:00 AM to 12:00 PM).'],
            'Accepted. Recorded for Ana Example on 3 days (Wed, Dec 16 to Fri, Dec 18); 1 day already recorded; removed 2 days from the earlier request.'
        ],
        [
            'an earlier request whose dates can\'t be read is still replaced, by what it recorded',
            changing({ earlier: { startDate: 'soon', endDate: null } }), changeDraft(),
            ['Add 3 days: Wed, Dec 16 to Fri, Dec 18 (1 day already recorded).', 'Remove 2 days: Mon, Dec 14; Wed, Dec 16 (9:00 AM to 12:00 PM).'],
            'Accepted. Recorded for Ana Example on 3 days (Wed, Dec 16 to Fri, Dec 18); 1 day already recorded; removed 2 days from the earlier request.'
        ]
    ])('%s', (_, records, draft, lines, done) => {
        const p = acceptPlan(records, CHANGE, draft);
        expect([errorsOf(p), p.lines.map((l) => l.text), p.done]).toEqual([[], lines, done]);
    });

    test('LEAVE-22 the earlier request\'s days are asked for when they are not held', () => {
        const p = acceptPlan(changing({ range: { from: '2026-12-15', to: '2027-01-15' } }), CHANGE, changeDraft());
        expect([errorsOf(p), p.need]).toEqual([
            [[null, 'Still loading Mon, Dec 14. Please try again in a moment.']],
            { date: '2026-12-14', to: '2026-12-18' }
        ]);
    });

    test('an earlier request not in the records held is refused in words', () => {
        const p = acceptPlan(changing(), { id: 'rq-c', replacesId: 'rq-gone' }, changeDraft());
        expect(errorsOf(p)).toEqual([[null, "The earlier request can't be found. To accept this one on its own, choose It's a separate request."]]);
        // The earlier request is looked for where it is said to be: the screen's own list of requests.
        expect(errorsOf(acceptPlan(changing(), CHANGE, changeDraft(), { requests: [] }))).toEqual(errorsOf(p));
    });
});

describe('LEAVE-28 a change with no days cancels the earlier request', () => {
    const cancelDraft = changeDraft({ startDate: '', endDate: '' });

    test('it removes every absence the earlier request recorded, marks it replaced, and this one accepted', () => {
        const p = acceptPlan(changing(), CHANGE, cancelDraft, { cancel: true });
        expect([errorsOf(p), p.cancel, p.yesLabel, p.saying, p.date]).toEqual([[], true, 'Yes, cancel it', 'Saving…', null]);
        expect(linesOf(p)).toEqual([
            "Cancel Ana Example's earlier request?",
            'Remove 3 days: Mon, Dec 14; Tue, Dec 15; Wed, Dec 16 (9:00 AM to 12:00 PM).'
        ]);
        expect(p.changes).toEqual([
            { type: 'removeRecord', kind: 'absence', id: 'a-e1' },
            { type: 'removeRecord', kind: 'absence', id: 'a-e2' },
            { type: 'removeRecord', kind: 'absence', id: 'a-e3' },
            { type: 'saveRecord', kind: 'request', record: { id: 'rq-e', status: 'replaced' } },
            { type: 'saveRecord', kind: 'request', record: { id: 'rq-c', teacherId: 't-ana', reason: 'Planned leave', startDate: null, endDate: null, start: null, end: null, status: 'accepted', checked: true } }
        ]);
        expect(p.done).toBe("Canceled Ana Example's earlier request. Removed 3 days (Mon, Dec 14; Tue, Dec 15; Wed, Dec 16 (9:00 AM to 12:00 PM)).");
    });

    test('with nothing recorded for the earlier request, it only says it was canceled', () => {
        const p = acceptPlan(changing({ absences: [] }), CHANGE, cancelDraft, { cancel: true });
        expect([p.lines, p.done]).toEqual([[], "Canceled Ana Example's earlier request."]);
    });
});

describe('LEAVE-16 an absence clashes with one held for that teacher, that day, at an overlapping time', () => {
    const held = [{ id: 'a', teacherId: 't-ana', date: '2026-12-09', start: '09:00', end: '11:00' }];
    test.each([
        ['overlapping times', { start: '10:00', end: '12:00' }, null, true],
        ['a whole day over a stretch', { start: null, end: null }, null, true],
        ['back to back', { start: '11:00', end: '12:00' }, null, false],
        ['another day', { date: '2026-12-10', start: null, end: null }, null, false],
        ['another teacher', { teacherId: 't-ben', start: null, end: null }, null, false],
        ['the absence being changed, never with itself', { start: '10:00', end: '12:00' }, 'a', false]
    ])('%s', (_, fields, exceptId, clash) => {
        expect(alreadyAbsent(held, { teacherId: 't-ana', date: '2026-12-09', ...fields }, exceptId)).toBe(clash);
    });
});

describe('LEAVE-79 a clash with an absence held with one time is judged by the shift it counts as (R39)', () => {
    // Ana works 7:00 to 12:00 and 15:00 to 18:00 on Mondays; her absence on Monday, Dec 7 has only a start, 9:00.
    const twoShifts = () =>
        data({
            center: { openWeekdays: [1, 2, 3, 4, 5], openTime: '07:00', closeTime: '18:00', specialDays: [], absenceReasons: ['Sick'] },
            rooms: [{ id: 'r', name: 'Room', active: true, childCount: 4, ageGroupIds: [] }],
            usualBlocks: [
                { id: 'am', teacherId: 't-ana', kind: 'room', roomId: 'r', weekday: 1, start: '07:00', end: '12:00' },
                { id: 'pm', teacherId: 't-ana', kind: 'room', roomId: 'r', weekday: 1, start: '15:00', end: '18:00' }
            ],
            absences: [{ id: 'one', teacherId: 't-ana', date: '2026-12-07', start: '09:00', end: null }]
        });
    test.each([
        ['inside the shift it counts as', '10:00', '11:00', true],
        ['its own time', '09:00', '09:30', true],
        ['in the other shift', '15:00', '16:00', false]
    ])('LEAVE-79 alreadyAbsent: %s', (_, start, end, clash) => {
        const d = twoShifts();
        expect(alreadyAbsent(d.absences, { teacherId: 't-ana', date: '2026-12-07', start, end }, null, d)).toBe(clash);
    });

    test('LEAVE-79 Accept counts a day already recorded when the shift counted takes in the times asked, and records the other shift', () => {
        const morning = acceptPlan(twoShifts(), { id: 'rq-1' }, { ...DRAFT, startDate: '2026-12-07', ...times('10:00', '11:00') });
        expect([recordedDays(morning), morning.errors]).toEqual([[], []]);
        expect(morning.done).toMatch(/1 day already recorded/);
        const afternoon = acceptPlan(twoShifts(), { id: 'rq-1' }, { ...DRAFT, startDate: '2026-12-07', ...times('15:00', '16:00') });
        expect(recordedDays(afternoon)).toEqual(['2026-12-07']);
    });

    test('LEAVE-79 a partial clash names the times it counts, never "9:00 AM to ?"', () => {
        const partly = acceptPlan(twoShifts(), { id: 'rq-1' }, { ...DRAFT, startDate: '2026-12-07', ...times('11:00', '13:00') });
        expect(partly.errors.map((e) => e.text)).toContainEqual(
            'Mon, Dec 7: Ana Example already has an absence recorded (7:00 AM to 12:00 PM, as Kvell counts its one time). Please change that one, or the times here.'
        );
    });
});

describe('LEAVE-78 TEACH-64 SHOW-176 R39 the words for an absence with one time', () => {
    const words = (oneTime, options) => oneTimeWords({ start: '07:30', end: '12:00', oneTime }, 'This absence', options);
    test('a shift is "their whole shift"; a teacher counted by a cover (no usual block that day) is "their cover", never a shift', () => {
        expect(words({ given: 'start', shift: true, cover: false })).toBe('This absence has only a start time, so Kvell counts their whole shift, 7:30 AM to 12:00 PM.');
        expect(words({ given: 'start', shift: true, cover: true })).toBe('This absence has only a start time, so Kvell counts their cover, 7:30 AM to 12:00 PM.');
        expect(words({ given: 'end', shift: true, cover: true }, { times: false })).toBe('This absence has only an end time, so Kvell counts their cover.');
    });
});
