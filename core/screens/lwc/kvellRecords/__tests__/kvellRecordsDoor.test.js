import { toDoorSteps, undoneAsChange } from 'c/kvellRecords';
import { describeChange, recordName, noticeOf } from 'c/kvellChangeWords';

// Invented records in the rules' shape, as the screens hold them.
const MONDAY = '2026-12-07';
const DATA = {
    center: { specialDays: [{ id: 's1', label: 'Trip', date: MONDAY, roomIds: ['r1'] }] },
    words: {},
    rooms: [{ id: 'r1', name: 'Infants 3' }],
    ageGroups: [{ id: 'g1', name: 'Infants' }],
    teachers: [{ id: 't1', name: 'Avery Elmstead' }, { id: 't2', name: 'Blair Cedarline' }],
    covers: [{ id: 'v1', teacherId: 't1', roomId: 'r1', date: MONDAY, start: '10:45', end: '11:15' }],
    absences: [{ id: 'a1', teacherId: 't2', date: MONDAY, start: null, end: null, reason: 'Private reason' }],
    usualBlocks: [{ id: 'b1', teacherId: 't2', kind: 'room', roomId: 'r1', weekday: 1, start: '07:00', end: '15:00' }],
    requests: [{ id: 'q1', teacherId: 't2', status: 'new' }],
    messages: [{ id: 'm1', teacherId: 't1', date: MONDAY, status: 'draft' }]
};
const save = (kind, record) => ({ type: 'saveRecord', kind, record });
const remove = (kind, id) => ({ type: 'removeRecord', kind, id });

describe('HIST-6 a change named for the history, in the center\'s words, never with an absence reason', () => {
    test.each([
        [{ type: 'addCover', cover: { teacherId: 't1', roomId: 'r1', date: MONDAY, start: '10:45', end: '11:15' } },
            'Added a cover, Avery Elmstead in Infants 3 on Mon, Dec 7, 10:45 AM to 11:15 AM', 'Covers', 'Added'],
        [remove('cover', 'v1'), 'Removed a cover, Avery Elmstead in Infants 3 on Mon, Dec 7, 10:45 AM to 11:15 AM', 'Covers', 'Removed'],
        [save('cover', { id: 'v1', end: '12:00' }), 'Changed a cover, Avery Elmstead in Infants 3 on Mon, Dec 7, 10:45 AM to 12:00 PM', 'Covers', 'Changed'],
        [save('absence', { teacherId: 't2', date: MONDAY, start: '09:00', end: '12:00', reason: 'Private reason' }), 'Recorded an absence, Blair Cedarline on Mon, Dec 7, 9:00 AM to 12:00 PM', 'Absences', 'Added'],
        [remove('absence', 'a1'), 'Removed an absence, Blair Cedarline on Mon, Dec 7', 'Absences', 'Removed'],
        [save('usualBlock', { id: 'b1', end: '14:00' }), "Changed Blair Cedarline's usual schedule", 'Schedules', 'Changed'],
        [save('room', { name: 'Twos 1' }), 'Added a room, Twos 1', 'Rooms', 'Added'],
        [save('room', { id: 'r1', childCount: 9 }), 'Changed Infants 3', 'Rooms', 'Changed'],
        [save('ageGroup', { id: 'g1', childrenPerTeacher: 3 }), 'Changed Infants', 'Rooms', 'Changed'],
        [save('teacher', { name: 'Casey Dovetail' }), 'Added a teacher, Casey Dovetail', 'Teachers', 'Added'],
        [save('center', { openTime: '07:30' }), "Changed the center's settings", 'Setup', 'Changed'],
        [save('specialDay', { label: 'Snow day', date: '2026-12-09', closed: true }), 'Added a special day, Snow day on Wed, Dec 9', 'Setup', 'Added'],
        [save('specialDay', { id: 's1', closed: true }), 'Changed Trip on Mon, Dec 7', 'Setup', 'Changed'],
        [remove('specialDay', 's1'), 'Removed a special day, Trip on Mon, Dec 7', 'Setup', 'Removed'],
        [save('request', { teacherId: 't2', text: 'Out' }), 'Added a request from Blair Cedarline', 'Requests', 'Added'],
        [save('request', { id: 'q1', status: 'setAside' }), "Set aside Blair Cedarline's request", 'Requests', 'Changed'],
        [save('request', { id: 'q1', checked: true }), "Changed Blair Cedarline's request", 'Requests', 'Changed'],
        [save('request', { id: 'q1', status: 'new' }), "Moved Blair Cedarline's request back to new", 'Requests', 'Changed'],
        [save('request', { id: 'q1', replacesId: 'q0' }), "Linked Blair Cedarline's request to the earlier one", 'Requests', 'Changed'],
        [save('request', { id: 'q1', replacesId: null, separate: true }), "Kept Blair Cedarline's request as a separate one", 'Requests', 'Changed'],
        [save('message', { teacherId: 't1', date: MONDAY, status: 'draft' }), 'Drafted a message to Avery Elmstead on Mon, Dec 7', 'Messages', 'Added'],
        [save('message', { id: 'm1', status: 'discarded' }), "Didn't send the message to Avery Elmstead on Mon, Dec 7", 'Messages', 'Changed'],
        [save('message', { id: 'm1', body: 'New words' }), 'Changed the message to Avery Elmstead on Mon, Dec 7', 'Messages', 'Changed'],
        [save('dailyCount', { id: 'd1', count: 4 }), 'Changed the dailyCount', 'Rooms', 'Changed'],
        [{ type: 'sendMessages', ids: ['m1'] }, 'Sent 1 message', 'Messages', 'Sent'],
        [{ type: 'sendMessages', ids: ['m1', 'm2'] }, 'Sent 2 messages', 'Messages', 'Sent'],
        [{ type: 'saveRecords', fromFile: true, how: 'calendarAdded', count: 14, changes: [save('specialDay', { label: 'Snow day', date: '2026-12-09', closed: true })] }, 'Added 14 days to the calendar', 'Setup', 'Added'],
        [{ type: 'saveRecords', fromFile: true, how: 'calendarApplied', count: 1, changes: [remove('specialDay', 's1')] }, 'Applied 1 change to the calendar', 'Setup', 'Changed'],
        [{ type: 'saveRecords', changes: [] }, 'A change', 'Setup', 'Changed']
    ])('%#: %s', (change, label, area, action) => {
        const said = describeChange(change, DATA);
        expect(said).toEqual({ label, area, action });
        expect(said.label).not.toContain('Private reason');
    });

    test('several records: an Accept names its request and the absences it recorded; schedules name whose; others say how many more', () => {
        const accept = { type: 'saveRecords', changes: [save('absence', { teacherId: 't2', date: MONDAY }), save('request', { id: 'q1', status: 'accepted' })] };
        expect(describeChange(accept, DATA)).toEqual({ label: "Accepted Blair Cedarline's request, 1 absence recorded", area: 'Requests', action: 'Changed' });
        expect(describeChange({ type: 'saveRecords', changes: [save('request', { id: 'q1', status: 'accepted' })] }, DATA).label).toBe("Accepted Blair Cedarline's request");
        const schedules = { type: 'saveRecords', changes: [save('usualBlock', { teacherId: 't1', weekday: 2 }), save('usualBlock', { id: 'b1', effectiveUntil: '2026-12-06' }), remove('usualBlock', 'b9')] };
        expect(describeChange(schedules, DATA).label).toBe("Changed Avery Elmstead and Blair Cedarline's usual schedule");
        expect(describeChange({ type: 'saveRecords', changes: [remove('usualBlock', 'b9')] }, DATA).label).toBe("Removed a block from (no name)'s usual schedule");
        // TEACH-9 (SHOW-790): a block taken off is said as removed; one that already applied, from the day it stops.
        expect(describeChange(remove('usualBlock', 'b1'), DATA)).toEqual({ label: "Removed a block from Blair Cedarline's usual schedule", area: 'Schedules', action: 'Removed' });
        expect(describeChange(save('usualBlock', { id: 'b1', effectiveUntil: '2026-12-06' }), DATA).label).toBe("Removed a block from Blair Cedarline's usual schedule from Mon, Dec 7 on");
        const mixed = { type: 'saveRecords', changes: [remove('absence', 'a1'), remove('cover', 'v1')] };
        expect(describeChange(mixed, DATA)).toEqual({ label: 'Removed an absence, Blair Cedarline on Mon, Dec 7, and 1 more', area: 'Absences', action: 'Removed' });
        expect(describeChange({ type: 'saveRecords', changes: [save('usualBlock', { id: 'b1' }), remove('cover', 'v1')] }, DATA).label).toBe("Changed Blair Cedarline's usual schedule, and 1 more");
        const added = { type: 'saveRecords', changes: [save('teacher', { name: 'A' }), save('teacher', { name: 'B' })] };
        expect(describeChange(added, DATA).action).toBe('Added');
    });

    test('a block dragged or moved by Move… or Copy… is "Moved" or "Copied", in whose usual schedule', () => {
        expect(describeChange({ ...save('usualBlock', { id: 'b1', weekday: 2, start: '09:00', end: '12:00' }), how: 'move' }, DATA)).toEqual({ label: "Moved a block in Blair Cedarline's usual schedule to Tuesday, 9:00 AM to 12:00 PM", area: 'Schedules', action: 'Changed' });
        const moved = { type: 'saveRecords', changes: [save('usualBlock', { teacherId: 't2', kind: 'room', weekday: 1 }), save('usualBlock', { id: 'b1', effectiveUntil: '2026-12-06' })], how: 'move' };
        expect(describeChange(moved, DATA).label).toBe("Moved a block in Blair Cedarline's usual schedule to Monday");
        const copied = { ...save('usualBlock', { teacherId: 't2', kind: 'break', weekday: 3 }), how: 'copy' };
        expect(describeChange(copied, { ...DATA, words: { usualSchedule: 'regular week' } })).toEqual({ label: "Copied a block in Blair Cedarline's regular week to Wednesday", area: 'Schedules', action: 'Added' });
    });

    test("a center's renamed words name the change, with a or an to fit", () => {
        const words = { cover: 'sub', absence: 'out day', room: 'class' };
        expect(describeChange({ type: 'addCover', cover: { teacherId: 't1', roomId: 'r1' } }, { ...DATA, words }).label).toBe('Added a sub, Avery Elmstead in Infants 3');
        expect(describeChange(save('absence', { teacherId: 't2' }), { ...DATA, words }).label).toBe('Recorded an out day, Blair Cedarline');
        expect(describeChange(save('room', { name: 'Twos' }), { ...DATA, words }).label).toBe('Added a class, Twos');
    });
});

describe('HIST-1 HIST-5 a change as steps for Kvell\'s door', () => {
    test('a cover, a record made, changed or removed, each named for a refusal; links as the ones wanted', () => {
        expect(toDoorSteps({ type: 'addCover', cover: { teacherId: 't1', roomId: 'r1', date: MONDAY, start: '10:45', end: '11:15' } }, DATA))
            .toEqual([{ op: 'cover', ref: 'cover', teacherId: 't1', roomId: 'r1', date: MONDAY, start: '10:45', end: '11:15' }]);
        const steps = toDoorSteps({ type: 'saveRecords', changes: [
            save('specialDay', { label: 'Snow day', date: '2026-12-09', closed: true, roomIds: ['r1'] }),
            save('room', { id: 'r1', name: 'Infants Three', ageGroupIds: ['g1'] }),
            save('room', { id: 'r1', childCount: 9 }),
            remove('absence', 'a1')
        ] }, DATA);
        expect(steps).toEqual([
            { op: 'create', o: 'Kvell_Special_Day__c', ref: 'r0', fields: { Name: 'Snow day', Date__c: '2026-12-09', Closed__c: true }, name: 'Snow day' },
            { op: 'links', kind: 'specialDayRooms', parent: '@r0', wanted: ['r1'], name: 'Snow day' },
            { op: 'update', o: 'Kvell_Room__c', id: 'r1', fields: { Name: 'Infants Three' }, name: 'Infants Three' },
            { op: 'links', kind: 'roomAgeGroups', parent: 'r1', wanted: ['g1'], name: 'Infants Three' },
            { op: 'update', o: 'Kvell_Room__c', id: 'r1', fields: { Child_Count__c: 9 }, name: 'Infants 3' },
            { op: 'delete', o: 'Kvell_Absence__c', id: 'a1', name: "Blair Cedarline's absence" }
        ]);
        expect(toDoorSteps({ type: 'somethingElse' }, DATA)).toEqual([]);
    });

    test('HIST-3 what each record is called in a refusal, never with an absence reason', () => {
        expect([
            recordName(remove('cover', 'v1'), DATA),
            recordName(remove('absence', 'a1'), DATA),
            recordName(save('usualBlock', { id: 'b1' }), DATA),
            recordName(save('request', { id: 'q1' }), DATA),
            recordName(save('message', { id: 'm1' }), DATA),
            recordName(save('specialDay', { id: 's1' }), DATA),
            recordName(save('specialDay', { date: MONDAY }), DATA),
            recordName(save('center', {}), DATA),
            recordName(save('teacher', { id: 't9' }), { ...DATA, words: { teacher: 'educator' } })
        ]).toEqual(["Avery Elmstead's cover in Infants 3", "Blair Cedarline's absence", "Blair Cedarline's usual schedule", "Blair Cedarline's request",
            'the message to Avery Elmstead', 'Trip', 'the special day', "the center's settings", 'the educator']);
    });
});

describe('HIST-9 what an undo did, as a change the messages are drafted from', () => {
    test('a record removed, a record made or put back, and a special day given whole; others pass by', () => {
        const after = { center: { specialDays: [{ id: 's2', label: 'Trip', date: MONDAY, roomIds: ['r1'] }] } };
        const change = undoneAsChange([
            { o: 'Kvell_Cover__c', id: 'v1', op: 'delete', after: null },
            { o: 'Kvell_Cover__c', id: 'v2', op: 'create', after: { Teacher__c: 't1', Room__c: 'r1', Date__c: MONDAY, Start_Time__c: '10:45:00.000Z', End_Time__c: '11:15:00.000Z' } },
            { o: 'Kvell_Usual_Block__c', id: 'b1', op: 'update', after: { Weekday__c: 'Monday', End_Time__c: '15:00:00.000Z' } },
            { o: 'Kvell_Special_Day__c', id: 's2', op: 'create' },
            { o: 'Kvell_Special_Day__c', id: 's3', op: 'create' },
            { o: 'Kvell_Special_Day__c', id: 's1', op: 'delete' },
            { o: 'Kvell_Room__c', id: 'r1', op: 'update', after: { Child_Count__c: 8 } }
        ], after);
        expect(change.type).toBe('saveRecords');
        expect(change.changes).toEqual([
            { type: 'removeRecord', kind: 'cover', id: 'v1' },
            { type: 'saveRecord', kind: 'cover', record: { id: 'v2', teacherId: 't1', roomId: 'r1', date: MONDAY, start: '10:45', end: '11:15' } },
            { type: 'saveRecord', kind: 'usualBlock', record: expect.objectContaining({ id: 'b1', weekday: 1, end: '15:00' }) },
            { type: 'saveRecord', kind: 'specialDay', record: { id: 's2', label: 'Trip', date: MONDAY, roomIds: ['r1'] } },
            { type: 'saveRecord', kind: 'specialDay', record: { id: 's3' } },
            { type: 'removeRecord', kind: 'specialDay', id: 's1' }
        ]);
        expect(undoneAsChange(undefined, after)).toEqual({ type: 'saveRecords', changes: [] });
    });

    test('a record of an object named like something every object has passes by too (follow-up 42)', () => {
        const touched = ['constructor', 'toString', '__proto__'].map((o) => ({ o, id: 'x1', op: 'update', after: { Name: 'X' } }));
        expect(undoneAsChange(touched, {})).toEqual({ type: 'saveRecords', changes: [] });
    });
});

describe('HIST-11 changes made elsewhere, said in the center\'s words', () => {
    test('by whom and how many of each kind, plural in the center\'s words', () => {
        const entries = [
            { area: 'Covers', action: 'Added', by: 'Jordan', byId: 'u2' },
            { area: 'Absences', action: 'Added', by: 'Jordan', byId: 'u2' },
            { area: 'Covers', action: 'Added', by: 'Jordan', byId: 'u2' },
            { area: 'Rooms', action: 'Changed', by: 'Sam', byId: 'u3' },
            { area: 'Setup', action: 'Changed', by: 'Sam', byId: 'u3' },
            { area: 'Setup', action: 'Changed', by: 'Sam', byId: 'u3' },
            { area: 'Schedules', action: 'Undone', byId: 'u4' },
            { area: 'Messages', action: 'Sent', by: 'Dana', byId: 'u1' },
            { area: 'Elsewhere', action: 'Odd', by: 'Dana', byId: 'u1' }
        ];
        expect(noticeOf(entries, 'u1', { cover: 'sub', rooms: 'classes', room: 'class' })).toBe(
            'Updated from your other window: 1 other change, 1 message sent. Updated by someone: 1 usual schedule undone. '
            + "Updated by Sam: 2 changes to setup, 1 class changed. Updated by Jordan: 2 subs added, 1 absence recorded."
        );
        expect(noticeOf([{ area: 'Teachers', action: 'Removed', by: 'Jordan', byId: 'u2' }, { area: 'Teachers', action: 'Removed', by: 'Jordan', byId: 'u2' }], 'u1')).toBe("Updated by Jordan: 2 teachers removed.");
        // The one plural rule (kvellWords): a word whose plural isn't an added "s", as History's chips say it.
        expect(noticeOf([{ area: 'Covers', action: 'Added', by: 'Jordan', byId: 'u2' }, { area: 'Covers', action: 'Added', by: 'Jordan', byId: 'u2' }, { area: 'Absences', action: 'Added', by: 'Jordan', byId: 'u2' }, { area: 'Absences', action: 'Added', by: 'Jordan', byId: 'u2' }], 'u1', { cover: 'switch', absence: 'leave day' })).toBe("Updated by Jordan: 2 leave days recorded, 2 switches added.");
        expect(noticeOf(undefined, 'u1')).toBe('');
    });

    test('an area or action named like something every object has is said as another change (follow-up 42)', () => {
        const entries = [
            { area: 'constructor', action: 'Added', by: 'Jordan', byId: 'u2' },
            { area: 'Covers', action: 'toString', by: 'Jordan', byId: 'u2' },
            { area: 'Rooms', action: '__proto__', by: 'Jordan', byId: 'u2' }
        ];
        expect(noticeOf(entries, 'u1')).toBe('Updated by Jordan: 1 room changed, 1 cover changed, 1 other change.');
    });
});
