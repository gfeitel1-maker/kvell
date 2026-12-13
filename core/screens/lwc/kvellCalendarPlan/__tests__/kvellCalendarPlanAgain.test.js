import { importPlan, eventKey, readMark, dayPrint, fileGroups } from 'c/kvellCalendarPlan';
import { readCalendarFile } from 'c/kvellCalendarFile';
import { smallCenter } from 'kvell-test/testCenters';

// D158: the school's calendar imported again, on its own: what is new, changed and no longer in the
// file, matched to the days the last version added. Every name is invented.

const FROM = '2026-09-01';
const TO = '2027-08-31';

function center(specialDays = []) {
    const data = smallCenter();
    data.center = { ...data.center, id: 'ctr', timeZone: 'America/New_York', specialDays };
    return data;
}

/** An event as kvellCalendarFile reads it: all day from `start` to `end`, with a UID when given. */
const ev = (name, start, end = start, more = {}) => ({ name, start, end, startTime: null, endTime: null, rule: null, exdates: [], uid: null, recurrenceId: null, ...more });

/** The records a plan adds, as the records come back once saved (ids given, as Salesforce reads them). */
function saved(data, plan, prefix) {
    const added = plan.rows.filter((r) => r.ticked !== false).flatMap((r) => r.records).map((r, i) => ({ id: `${prefix}${i}`, repeatUntil: null, skippedDates: [], ...r }));
    const removed = new Set(plan.rows.filter((r) => r.ticked).flatMap((r) => r.removes ?? []));
    return center([...data.center.specialDays.filter((d) => !removed.has(d.id)), ...added]);
}

const HAND = { id: 'h1', date: '2027-02-15', label: 'Presidents Day', closed: true, openTime: null, closeTime: null, roomIds: [], fromCalendar: null };

const V1 = [
    ev('Winter break', '2026-12-21', '2026-12-25', { uid: 'a@school.example' }),
    ev('Early release at 12:00', '2026-12-09', '2026-12-09', { uid: 'b@school.example' }),
    ev('Teacher planning day', '2027-01-04', '2027-01-04', { uid: 'c@school.example' }),
    ev('Picture day', '2026-10-01', '2026-10-01', { uid: 'd@school.example' })
];

function firstImport(events = V1, edits = {}) {
    const plan = importPlan({ events }, { data: center([HAND]), from: FROM, to: TO, edits });
    return saved(center([HAND]), plan, 'f');
}

describe('SETUP-150 a day from the file carries its event\'s mark; one added by hand none', () => {
    test('SETUP-150 SETUP-154 the first time: listed and added as before, each day marked with its event', () => {
        const plan = importPlan({ events: V1 }, { data: center([HAND]), from: FROM, to: TO });
        expect(plan.again).toBe(false);
        expect(plan.rows.map((r) => r.group)).toEqual([undefined, undefined, undefined, undefined]);
        const records = plan.rows.flatMap((r) => r.records);
        expect(records.map((r) => readMark(r.fromCalendar).key)).toEqual([...Array(5).fill('uid:a@school.example'), 'uid:b@school.example', 'uid:c@school.example']);
        for (const r of records) expect(readMark(r.fromCalendar).day).toBe(dayPrint(r));
        // Every day of one event carries the same print of the event as the file said it.
        expect(new Set(records.slice(0, 5).map((r) => readMark(r.fromCalendar).event)).size).toBe(1);
        expect(readMark(null)).toBeNull();
        expect(readMark('not a mark')).toBeNull();
        // Only the file's days are its; the day added by hand is in no group.
        const groups = fileGroups(firstImport(), FROM, TO);
        expect([...groups.keys()].sort()).toEqual(['uid:a@school.example', 'uid:b@school.example', 'uid:c@school.example']);
        expect([...groups.values()].some((g) => g.days.some((d) => d.id === 'h1'))).toBe(false);
        // A change by hand keeps the mark but no longer matches its print.
        const day = firstImport().center.specialDays.find((d) => d.date === '2026-12-21');
        expect(dayPrint({ ...day, label: 'Winter recess' })).not.toBe(readMark(day.fromCalendar).day);
    });

    test('SETUP-154 days from before marks were kept are never offered, and still keep a day from being added twice', () => {
        const old = center([{ id: 'o1', date: '2026-12-21', label: 'Winter break', closed: true, roomIds: [] }]);
        const plan = importPlan({ events: [ev('Winter break', '2026-12-21', '2026-12-22')] }, { data: old, from: FROM, to: TO });
        expect(plan.again).toBe(false);
        expect([plan.rows[0].facts, plan.rows[0].adds]).toEqual(['2 days · 1 already on the calendar', ['2026-12-22']]);
    });
});

describe('SETUP-151 an event is found again by its key, else by its name nearby', () => {
    test('SETUP-151 the key: a UID (with its RECURRENCE-ID), else the name and first day', () => {
        expect(eventKey(ev('Winter break', '2026-12-21', '2026-12-25', { uid: 'a@x' }))).toBe('uid:a@x');
        expect(eventKey(ev('Story time', '2026-12-11', '2026-12-11', { uid: 'r@x', recurrenceId: '2026-12-11' }))).toBe('uid:r@x@2026-12-11');
        expect(eventKey(ev('  Spring   Break ', '2027-03-22'))).toBe('name:spring break@2027-03-22');
        expect(eventKey(ev('', '2027-03-22'))).toBe('name:from the school calendar@2027-03-22');
        expect(eventKey(ev('x', '2027-03-22', '2027-03-22', { uid: 'u'.repeat(300) }))).toMatch(/^hash:[0-9a-z]+$/);
        // The iCalendar reader keeps both.
        const ics = ['BEGIN:VCALENDAR', 'BEGIN:VEVENT', 'UID:w@x', 'SUMMARY:Story time', 'DTSTART;VALUE=DATE:20261204', 'RRULE:FREQ=WEEKLY;COUNT=3', 'END:VEVENT',
            'BEGIN:VEVENT', 'UID:w@x', 'RECURRENCE-ID;VALUE=DATE:20261211', 'SUMMARY:Story time moved', 'DTSTART;VALUE=DATE:20261210', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
        const read = readCalendarFile('s.ics', { text: ics }, { zone: 'America/New_York', yearStart: 2026 });
        expect(read.events.map((e) => [e.uid, e.recurrenceId])).toEqual([['w@x', null], ['w@x', '2026-12-11']]);
    });

    test('SETUP-151 a spreadsheet\'s event moved within a month is the same event changed; moved further, it is new and the old days gone', () => {
        const v1 = [ev('Spring break', '2027-03-22', '2027-03-26')];
        const data = saved(center(), importPlan({ events: v1 }, { data: center(), from: FROM, to: TO }), 's');
        const near = importPlan({ events: [ev('Spring break', '2027-03-29', '2027-04-02')] }, { data, from: FROM, to: TO });
        expect(near.rows.map((r) => [r.group, r.name, r.when, r.was])).toEqual([['changed', 'Spring break', 'Mon, Mar 29 to Fri, Apr 2', 'Was Mon, Mar 22 to Fri, Mar 26, Closed']]);
        const far = importPlan({ events: [ev('Spring break', '2027-05-03', '2027-05-07')] }, { data, from: FROM, to: TO });
        expect(far.rows.map((r) => [r.group, r.when])).toEqual([['new', 'Mon, May 3 to Fri, May 7'], ['gone', 'Mon, Mar 22 to Fri, Mar 26']]);
        // A calendar that gave its events new UIDs: found by the name, nearby.
        const uids = saved(center(), importPlan({ events: [ev('Spring break', '2027-03-22', '2027-03-26', { uid: 'old' })] }, { data: center(), from: FROM, to: TO }), 'u');
        const fresh = importPlan({ events: [ev('Spring break', '2027-03-22', '2027-03-26', { uid: 'new' })] }, { data: uids, from: FROM, to: TO });
        expect([fresh.rows, fresh.unchanged]).toEqual([[], 1]);
        // Not by anything else: another name on the same days is not the same event. Its days are already
        // closed by the old ones, so it adds nothing, until the old ones are ticked to be removed.
        const renamed = importPlan({ events: [ev('Spring recess', '2027-03-22', '2027-03-26')] }, { data, from: FROM, to: TO });
        expect([renamed.rows.map((r) => [r.group, r.ticked]), renamed.notAdded]).toEqual([[['gone', false]], 1]);
        const instead = importPlan({ events: [ev('Spring recess', '2027-03-22', '2027-03-26')] }, { data, from: FROM, to: TO, ticks: { [renamed.rows[0].key]: true } });
        expect(instead.rows.map((r) => [r.group, r.adds.length, r.ticked])).toEqual([['new', 5, true], ['gone', 0, true]]);
    });
});

describe('SETUP-152 a file read again lists what is new, changed and no longer in it', () => {
    const V2 = [
        ev('Winter break', '2026-12-21', '2026-12-31', { uid: 'a@school.example' }),
        ev('Early release at 12:00', '2026-12-09', '2026-12-09', { uid: 'b@school.example' }),
        ev('Picture day', '2026-10-01', '2026-10-01', { uid: 'd@school.example' }),
        ev('No school, staff day', '2027-03-01', '2027-03-01', { uid: 'e@school.example' }),
        ev('Presidents Day', '2027-02-15', '2027-02-15', { uid: 'f@school.example' })
    ];

    test('SETUP-152 new, changed with was, gone; unchanged and not added counted; ticks start as the owner\'s rule says', () => {
        const data = firstImport();
        const plan = importPlan({ events: V2 }, { data, from: FROM, to: TO });
        expect([plan.again, plan.unchanged, plan.notAdded]).toEqual([true, 1, 2]);
        expect(plan.rows.map((r) => [r.group, r.name, r.when, r.facts, r.was, r.ticked])).toEqual([
            ['new', 'No school, staff day', 'Mon, Mar 1', '1 day', '', true],
            ['changed', 'Winter break', 'Mon, Dec 21 to Thu, Dec 31', '9 days, plus 2 already closed', 'Was Mon, Dec 21 to Fri, Dec 25, Closed', true],
            ['gone', 'Teacher planning day', 'Mon, Jan 4', '1 day', '', false]
        ]);
        const winter = data.center.specialDays.filter((d) => d.label === 'Winter break').map((d) => d.id);
        expect(plan.rows[1].removes).toEqual(winter);
        expect(plan.rows[1].adds).toHaveLength(9);
        expect(plan.rows[1].records.every((r) => readMark(r.fromCalendar).key === 'uid:a@school.example')).toBe(true);
        expect(plan.rows[2].removes).toEqual([data.center.specialDays.find((d) => d.label === 'Teacher planning day').id]);
        // The day added by hand is never listed, and the file's day on it is not added again.
        expect(plan.rows.some((r) => r.removes.includes('h1') || r.name === 'Presidents Day')).toBe(false);
        // The admin's ticks win.
        const ticked = importPlan({ events: V2 }, { data, from: FROM, to: TO, ticks: { 'ev-0': false, 'gone-f6': true } });
        expect(ticked.rows.map((r) => [r.key, r.ticked])).toEqual([['ev-3', true], ['ev-0', false], ['gone-f6', true]]);
        // The same file again: nothing to list.
        const same = importPlan({ events: V1 }, { data, from: FROM, to: TO });
        expect([same.rows, same.unchanged, same.notAdded]).toEqual([[], 3, 1]);
    });

    test('SETUP-152 a day changed by hand: kept when the file didn\'t change; shown, unticked, when it did', () => {
        const data = firstImport();
        data.center.specialDays = data.center.specialDays.map((d) => (d.date === '2026-12-24' ? { ...d, closed: false, closeTime: '12:00' } : d));
        const same = importPlan({ events: V1 }, { data, from: FROM, to: TO });
        expect([same.rows, same.unchanged]).toEqual([[], 3]);
        const changed = importPlan({ events: [ev('Winter break', '2026-12-21', '2026-12-31', { uid: 'a@school.example' })] }, { data, from: FROM, to: TO });
        const winter = changed.rows.find((r) => r.group === 'changed');
        expect([winter.facts, winter.ticked]).toEqual(['9 days, plus 2 already closed · changed here by hand', false]);
        expect(changed.rows.filter((r) => r.group === 'gone').map((r) => r.ticked)).toEqual([false, false]);
    });

    test('SETUP-152 a changed event starts from its days\' kind and time, the admin\'s choice last time; a time the file now writes is read again', () => {
        const v1 = [ev('Parent conferences', '2026-11-05', '2026-11-05', { uid: 'p' }), ev('Early release at 12:00', '2026-12-09', '2026-12-09', { uid: 'b' })];
        const data = firstImport(v1, { 'ev-0': { kind: 'early', time: '13:00' } });
        const v2 = [ev('Parent conferences', '2026-11-06', '2026-11-06', { uid: 'p' }), ev('Early release at 11:30', '2026-12-09', '2026-12-09', { uid: 'b' })];
        const plan = importPlan({ events: v2 }, { data, from: FROM, to: TO });
        expect(plan.rows.map((r) => [r.name, r.kind, r.time, r.edited, r.was])).toEqual([
            ['Parent conferences', 'early', '13:00', false, 'Was Thu, Nov 5, Early release at 1:00 PM'],
            ['Early release at 11:30', 'early', '11:30', false, 'Was Early release at 12:00, Wed, Dec 9, Early release at 12:00 PM']
        ]);
        expect(plan.rows[0].records[0]).toMatchObject({ date: '2026-11-06', closed: false, closeTime: '13:00' });
        // Changed on its row, it stays in its group.
        const edited = importPlan({ events: v2 }, { data, from: FROM, to: TO, edits: { 'ev-0': { kind: 'none', time: '' } } });
        expect(edited.rows.map((r) => [r.group, r.adds.length, r.removes.length])).toEqual([['changed', 0, 1], ['changed', 1, 1]]);
    });

    test('SETUP-152 SETUP-73 a weekly event: unchanged with a day taken off by hand; changed, one repeat replaced by another', () => {
        const weekly = (until) => ev('Early release at 3:30', '2026-12-04', '2026-12-04', { uid: 'w', rule: { freq: 'WEEKLY', interval: 1, byDay: [], until, count: null } });
        const data = firstImport([weekly('2027-01-29')]);
        const repeat = data.center.specialDays.find((d) => d.repeatUntil);
        expect([repeat.date, repeat.repeatUntil]).toEqual(['2026-12-04', '2027-01-29']);
        data.center.specialDays = data.center.specialDays.map((d) => (d === repeat ? { ...d, skippedDates: ['2026-12-18'] } : d));
        expect(importPlan({ events: [weekly('2027-01-29')] }, { data, from: FROM, to: TO }).unchanged).toBe(1);
        const longer = importPlan({ events: [weekly('2027-02-26')] }, { data, from: FROM, to: TO });
        expect(longer.rows.map((r) => [r.group, r.facts, r.ticked, r.removes])).toEqual([['changed', '13 days · repeats weekly · changed here by hand', false, [repeat.id]]]);
        expect(longer.rows[0].records).toEqual([expect.objectContaining({ date: '2026-12-04', repeatUntil: '2027-02-26', closeTime: '15:30' })]);
    });
});
