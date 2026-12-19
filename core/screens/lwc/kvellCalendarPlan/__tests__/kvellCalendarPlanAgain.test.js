import { importPlan, eventKey, readMark, dayPrint, fileGroups, addedIn } from 'c/kvellCalendarPlan';
import { readCalendarFile } from 'c/kvellCalendarFile';
import { describeChange } from 'c/kvellChangeWords';
import { smallCenter } from 'kvell-test/testCenters';

// D158: the school's calendar imported again, on its own: what is new, changed and no longer in the
// file, matched to the days the last version added. Every name is invented.

const FROM = '2026-09-01';
const TO = '2027-08-31';

function center(specialDays = [], calendarEvents = []) {
    const data = smallCenter();
    data.center = { ...data.center, id: 'ctr', timeZone: 'America/New_York', specialDays };
    data.calendarEvents = calendarEvents;
    return data;
}

/** SETUP-155: the records of the events added from files, once a plan's saves of them are made. */
function applied(list, saves = [], prefix = 'e') {
    let out = [...list];
    saves.forEach((c, i) => {
        if (c.type === 'removeRecord') out = out.filter((a) => a.id !== c.id);
        else if (c.record.id) out = out.map((a) => (a.id === c.record.id ? { ...a, ...c.record } : a));
        else out.push({ ...c.record, id: `${prefix}e${i}` });
    });
    return out;
}
const byKey = (list) => new Map(list.map((a) => [a.key, a]));

/** An event as kvellCalendarFile reads it: all day from `start` to `end`, with a UID when given. */
const ev = (name, start, end = start, more = {}) => ({ name, start, end, startTime: null, endTime: null, rule: null, exdates: [], uid: null, recurrenceId: null, ...more });

/** The records a plan adds, as the records come back once saved (ids given, as Salesforce reads them). */
function saved(data, plan, prefix) {
    const added = plan.rows.filter((r) => r.ready !== false).flatMap((r) => r.records).map((r, i) => ({ id: `${prefix}${i}`, repeatUntil: null, skippedDates: [], ...r }));
    const removed = new Set(plan.rows.filter((r) => r.ready).flatMap((r) => r.removes ?? []));
    return center([...data.center.specialDays.filter((d) => !removed.has(d.id)), ...added], applied(data.calendarEvents, plan.calendarEvents, prefix));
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
        // SETUP-186: so does marking it No new time off, and unmarking it is as it was.
        expect(dayPrint({ ...day, noNewTimeOff: true })).not.toBe(readMark(day.fromCalendar).day);
        expect(dayPrint({ ...day, noNewTimeOff: false })).toBe(readMark(day.fromCalendar).day);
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
        const labor = ev('Labor Day', '2026-09-07');
        const v1 = [labor, ev('Spring break', '2027-03-22', '2027-03-26')];
        const data = saved(center(), importPlan({ events: v1 }, { data: center(), from: FROM, to: TO }), 's');
        const near = importPlan({ events: [labor, ev('Spring break', '2027-03-29', '2027-04-02')] }, { data, from: FROM, to: TO });
        // Found by its name only, it may be a removal and a new day: unticked, and said so.
        expect(near.rows.map((r) => [r.group, r.name, r.when, r.was, r.facts, r.ticked])).toEqual([['changed', 'Spring break', 'Mon, Mar 29 to Fri, Apr 2', 'Was Mon, Mar 22 to Fri, Mar 26, Closed',
            '5 days · matched by name: Spring break, Mon, Mar 22 → Mon, Mar 29?', false]]);
        const far = importPlan({ events: [labor, ev('Spring break', '2027-05-03', '2027-05-07')] }, { data, from: FROM, to: TO });
        expect(far.rows.map((r) => [r.group, r.when])).toEqual([['new', 'Mon, May 3 to Fri, May 7'], ['gone', 'Mon, Mar 22 to Fri, Mar 26']]);
        // A calendar that gave its events new UIDs: found by the name, nearby.
        const uids = saved(center(), importPlan({ events: [ev('Spring break', '2027-03-22', '2027-03-26', { uid: 'old' })] }, { data: center(), from: FROM, to: TO }), 'u');
        const fresh = importPlan({ events: [ev('Spring break', '2027-03-22', '2027-03-26', { uid: 'new' })] }, { data: uids, from: FROM, to: TO });
        expect([fresh.rows, fresh.unchanged]).toEqual([[], 1]);
        // Not by anything else: another name on the same days is not the same event. Its days are already
        // closed by the old ones, so it adds nothing, until the old ones are ticked to be removed.
        const renamed = importPlan({ events: [labor, ev('Spring recess', '2027-03-22', '2027-03-26')] }, { data, from: FROM, to: TO });
        expect([renamed.rows.map((r) => [r.group, r.ticked]), renamed.notAdded]).toEqual([[['gone', false]], 1]);
        const instead = importPlan({ events: [labor, ev('Spring recess', '2027-03-22', '2027-03-26')] }, { data, from: FROM, to: TO, ticks: { [renamed.rows[0].key]: true } });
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
        // SETUP-152: the file covers Dec 21 to 31 only, so the days of the others are counted, not gone.
        expect([changed.rows.filter((r) => r.group === 'gone'), changed.outsideFile]).toEqual([[], 2]);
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

describe('SETUP-155 Kvell remembers what a file added, so what the admin removed by hand stays removed', () => {
    test('SETUP-155 a record an event: its key, name, first and last day, its print and the days it added; saved only when it changes', () => {
        const plan = importPlan({ events: V1 }, { data: center([HAND]), from: FROM, to: TO });
        expect(plan.calendarEvents.every((c) => c.type === 'saveRecord' && c.kind === 'calendarEvent' && !c.record.id)).toBe(true);
        const added = byKey(plan.calendarEvents.map((c) => c.record));
        expect([...added.keys()].sort()).toEqual(['uid:a@school.example', 'uid:b@school.example', 'uid:c@school.example']);
        expect(added.get('uid:a@school.example')).toEqual({ key: 'uid:a@school.example', name: 'Winter break', first: '2026-12-21', last: '2026-12-25', eventPrint: expect.any(String), datesPrint: expect.any(String) });
        expect(importPlan({ events: V1 }, { data: firstImport(), from: FROM, to: TO }).calendarEvents).toEqual([]);
    });

    test('SETUP-155 the records of the events go with the days but aren\'t among the things the history says changed', () => {
        const day = { type: 'saveRecord', kind: 'specialDay', record: { label: 'Winter break', date: '2026-12-21', closed: true } };
        const event = { type: 'saveRecord', kind: 'calendarEvent', record: { name: 'Winter break', key: 'uid:a@school.example' } };
        const gone = { type: 'removeRecord', kind: 'calendarEvent', id: 'ce1' };
        const said = describeChange({ type: 'saveRecords', fromFile: true, changes: [day, event, gone] }, center());
        expect(said).toEqual(describeChange({ type: 'saveRecords', fromFile: true, changes: [day] }, center()));
        expect(said.area).toBe('Setup');
    });

    test('SETUP-155 one event (one UID) in two school years has a record in each; one year\'s file never changes the other\'s', () => {
        const NEXT = ['2027-09-01', '2028-08-31'];
        const v1next = [ev('Winter break', '2027-12-20', '2027-12-24', { uid: 'a@school.example' }), ev('Teacher planning day', '2028-01-03', '2028-01-03', { uid: 'c@school.example' })];
        const both = [...V1, ...v1next];
        const first = firstImport(both);
        const plan = importPlan({ events: both }, { data: first, from: NEXT[0], to: NEXT[1] });
        expect(plan.again).toBe(false);
        expect(plan.calendarEvents.map((c) => [c.type, c.record.id ?? null, c.record.key])).toEqual([['saveRecord', null, 'uid:a@school.example'], ['saveRecord', null, 'uid:c@school.example']]);
        const data = saved(first, plan, 'n');
        expect(data.calendarEvents.filter((a) => a.key === 'uid:a@school.example').map((a) => a.first)).toEqual(['2026-12-21', '2027-12-20']);
        expect([...addedIn(data, FROM, TO).values()].map((a) => a.first).sort()).toEqual(['2026-12-09', '2026-12-21', '2027-01-04']);
        // Each year's file reads as unchanged, and an event removed by hand this year stays removed.
        for (const [from, to] of [[FROM, TO], NEXT]) {
            const again = importPlan({ events: both }, { data, from, to });
            expect([again.rows, again.calendarEvents]).toEqual([[], []]);
        }
        data.center.specialDays = data.center.specialDays.filter((d) => !(d.label === 'Teacher planning day' && d.date < '2027-09-01'));
        const thisYear = importPlan({ events: both }, { data, from: FROM, to: TO });
        expect([thisYear.rows, thisYear.removedByHand, thisYear.calendarEvents]).toEqual([[], 1, []]);
        // Next year's file moved its planning day: offered as changed there, this year's record untouched.
        const moved = [...V1, v1next[0], ev('Teacher planning day', '2028-01-04', '2028-01-04', { uid: 'c@school.example' })];
        const nextYear = importPlan({ events: moved }, { data, from: NEXT[0], to: NEXT[1] });
        expect(nextYear.rows.map((r) => [r.group, r.ticked])).toEqual([['changed', true]]);
        const kept = data.calendarEvents.filter((a) => a.first < '2027-09-01').map((a) => a.id);
        expect(nextYear.calendarEvents.every((c) => !kept.includes(c.id ?? c.record.id))).toBe(true);
    });

    test('SETUP-155 SETUP-152 a day of an event removed by hand: kept when the file didn\'t change it; changed, it starts unticked', () => {
        const data = firstImport();
        data.center.specialDays = data.center.specialDays.filter((d) => d.date !== '2026-12-23');
        expect(importPlan({ events: V1 }, { data, from: FROM, to: TO }).rows).toEqual([]);
        const longer = importPlan({ events: [...V1.slice(1), ev('Winter break', '2026-12-21', '2026-12-31', { uid: 'a@school.example' })] }, { data, from: FROM, to: TO });
        expect(longer.rows.map((r) => [r.group, r.facts, r.ticked])).toEqual([['changed', '9 days, plus 2 already closed · changed here by hand', false]]);
    });

    test('SETUP-155 SETUP-152 every day of an event removed by hand: counted, not offered, while the file hasn\'t changed it; changed, offered unticked', () => {
        const data = firstImport();
        data.center.specialDays = data.center.specialDays.filter((d) => d.label !== 'Teacher planning day');
        const same = importPlan({ events: V1 }, { data, from: FROM, to: TO });
        expect([same.rows, same.removedByHand, same.unchanged]).toEqual([[], 1, 2]);
        const moved = [...V1.slice(0, 2), ev('Teacher planning day', '2027-01-05', '2027-01-05', { uid: 'c@school.example' }), V1[3]];
        const plan = importPlan({ events: moved }, { data, from: FROM, to: TO });
        expect(plan.rows.map((r) => [r.group, r.name, r.facts, r.ticked, r.ready])).toEqual([['new', 'Teacher planning day', '1 day · removed here by hand', false, false]]);
        // Ticked and applied, the list takes its new days.
        const ticked = importPlan({ events: moved }, { data, from: FROM, to: TO, ticks: { 'ev-2': true } });
        const record = data.calendarEvents.find((a) => a.key === 'uid:c@school.example');
        expect(ticked.calendarEvents).toEqual([{ type: 'saveRecord', kind: 'calendarEvent', record: expect.objectContaining({ id: record.id, first: '2027-01-05', last: '2027-01-05' }) }]);
        // Gone from the file too: it drops off the list once the next file is applied.
        // (Within the dates the file covers: a file ending before Jan 4 would leave it on the list.)
        const later = [...V1.filter((e) => e.uid !== 'c@school.example'), ev('Picnic', '2027-05-14')];
        const gone = importPlan({ events: later }, { data, from: FROM, to: TO });
        expect([gone.rows, byKey(applied(data.calendarEvents, gone.calendarEvents)).has('uid:c@school.example')]).toEqual([[], false]);
        expect(byKey(applied(data.calendarEvents, importPlan({ events: V1.filter((e) => e.uid !== 'c@school.example') }, { data, from: FROM, to: TO }).calendarEvents)).has('uid:c@school.example')).toBe(true);
    });

    test('SETUP-155 SETUP-151 every day removed by hand, then moved in a spreadsheet or given a new UID: found by its name, never ticked', () => {
        const sheet = [ev('Winter break', '2026-12-21', '2026-12-25'), ev('Teacher planning day', '2027-01-04'), ev('Spring break', '2027-03-22', '2027-03-26')];
        const data = firstImport(sheet);
        data.center.specialDays = data.center.specialDays.filter((d) => d.label !== 'Teacher planning day');
        const moved = [sheet[0], ev('Teacher planning day', '2027-01-06'), sheet[2]];
        const plan = importPlan({ events: moved }, { data, from: FROM, to: TO });
        expect(plan.rows.map((r) => [r.group, r.facts, r.ticked, r.ready])).toEqual([['new', '1 day · removed here by hand', false, false]]);
        // Left unticked, its record stays, so the next file still finds it.
        expect(plan.calendarEvents).toEqual([]);
        // Ticked, its days are added and its record follows it.
        const ticked = importPlan({ events: moved }, { data, from: FROM, to: TO, ticks: { 'ev-1': true } });
        const after = byKey(applied(data.calendarEvents, ticked.calendarEvents));
        expect([after.has('name:teacher planning day@2027-01-04'), after.get('name:teacher planning day@2027-01-06')?.first]).toEqual([false, '2027-01-06']);
        // A calendar that gave it a new UID, the same day: unchanged, so counted and left alone.
        const uids = [...sheet.slice(0, 1), ev('Teacher planning day', '2027-01-04', '2027-01-04', { uid: 'new@school.example' }), sheet[2]];
        const same = importPlan({ events: uids }, { data, from: FROM, to: TO });
        expect([same.rows, same.removedByHand, same.calendarEvents]).toEqual([[], 1, []]);
    });
});

describe('SETUP-151 SETUP-152 SETUP-153 the review\'s fixes', () => {
    test('SETUP-151 an identical file is all unchanged, two events with one UID included', () => {
        const twice = [ev('No school', '2026-10-09', '2026-10-09', { uid: 'x' }), ev('No school', '2026-11-13', '2026-11-13', { uid: 'x' })];
        const plan = importPlan({ events: twice }, { data: center(), from: FROM, to: TO });
        expect(plan.rows.flatMap((r) => r.records).map((r) => readMark(r.fromCalendar).key)).toEqual(['uid:x', 'uid:x#2']);
        const again = importPlan({ events: twice }, { data: saved(center(), plan, 'x'), from: FROM, to: TO });
        expect([again.rows, again.unchanged]).toEqual([[], 2]);
    });

    test('SETUP-153 a changed event that still needs a time isn\'t applied, so its days still keep another event\'s out', () => {
        const data = firstImport();
        const v2 = [...V1, ev('Half day at 12:00', '2026-12-09', '2026-12-09', { uid: 'h@school.example' })];
        v2[1] = ev('Early release at 12:00', '2026-12-10', '2026-12-10', { uid: 'b@school.example' });
        const needs = importPlan({ events: v2 }, { data, from: FROM, to: TO, edits: { 'ev-1': { kind: 'early', time: '' } } });
        expect(needs.rows.map((r) => [r.group, r.ticked, r.ready, r.problem])).toEqual([['changed', true, false, 'Choose the time it closes.']]);
        expect(needs.notAdded).toBe(2); // Picture day, and the half day on a day still shortened
        const fine = importPlan({ events: v2 }, { data, from: FROM, to: TO });
        expect(fine.rows.map((r) => [r.group, r.name, r.ready, r.adds])).toEqual([['new', 'Half day at 12:00', true, ['2026-12-09']], ['changed', 'Early release at 12:00', true, ['2026-12-10']]]);
    });

    test('SETUP-152 only days within the dates the file covers are gone; the rest are counted, and a file for another year lists nothing', () => {
        const data = firstImport();
        const autumn = importPlan({ events: [ev('Picture day', '2026-10-01'), ev('Early release at 12:00', '2026-12-09', '2026-12-09', { uid: 'b@school.example' })] }, { data, from: FROM, to: TO });
        expect([autumn.rows, autumn.unchanged, autumn.outsideFile]).toEqual([[], 1, 2]);
        const other = importPlan({ events: [ev('Labor Day', '2027-09-06')] }, { data, from: FROM, to: TO });
        expect([other.rows, other.outside, other.outsideFile, other.calendarEvents]).toEqual([[], 1, 3, []]);
    });

    test('SETUP-46 a name is cut to 80 characters and trimmed', () => {
        const long = `${'a'.repeat(79)} and more words`;
        const plan = importPlan({ events: [ev(long, '2026-10-12', '2026-10-12', { uid: 'l' })] }, { data: center(), from: FROM, to: TO, edits: { 'ev-0': { kind: 'closed' } } });
        expect(plan.rows[0].records[0].label).toBe('a'.repeat(79));
    });
});
