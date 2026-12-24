import { toCenterData, wallClock, toRecordFields, apiNameOf } from 'c/kvellRecords';
import { describeChange } from 'c/kvellChangeWords';
import { planDay } from 'kvell-test/testRules';

// Made-up records shaped the way the Apex loader returns them. Every name is invented.
const MONDAY = '2026-12-07';
function records() {
    return {
        centers: [{ Id: 'c1', Name: 'Demo', Absence_Reasons__c: 'Sick\n  \nPlanned leave ', Open_Time__c: '07:00:00.000Z', Close_Time__c: '18:00:00.000Z', Open_Weekdays__c: 'Monday;Tuesday;Wednesday;Thursday;Friday', Time_Zone__c: 'America/New_York', Words__c: '{"room":"classroom"}' }],
        ageGroups: [{ Id: 'g1', Name: 'Toddlers', Children_Per_Teacher__c: 4, Nap_Children_Per_Teacher__c: 8 }],
        rooms: [{ Id: 'r1', Name: 'Toddlers 1', Display_Order__c: 1, Active__c: true, Child_Count__c: 8, Nap_Start__c: '12:30:00.000Z', Nap_End__c: '14:30:00.000Z' }],
        roomAgeGroups: [{ Id: 'x1', Room__c: 'r1', Age_Group__c: 'g1' }],
        dailyCounts: [{ Id: 'd1', Room__c: 'r1', Date__c: MONDAY, Count__c: 6, Source__c: 'Registration' }],
        teachers: [
            { Id: 't1', Name: 'Ana Example', Role__c: 'Lead', Active__c: true, Qualified_As_Lead__c: true, Email__c: 'ana@example.invalid', Mobile__c: '555-0100' },
            { Id: 't2', Name: 'Ben Sample', Role__c: 'Assistant', Active__c: true },
            { Id: 't3', Name: 'Cara Float', Role__c: 'Float', Active__c: true }
        ],
        usualBlocks: [
            { Id: 'b1', Teacher__c: 't1', Kind__c: 'Room', Room__c: 'r1', Weekday__c: 'Monday', Start_Time__c: '07:00:00.000Z', End_Time__c: '18:00:00.000Z' },
            { Id: 'b2', Teacher__c: 't2', Kind__c: 'Room', Room__c: 'r1', Weekday__c: 'Monday', Start_Time__c: '07:00:00.000Z', End_Time__c: '18:00:00.000Z', Effective_From__c: '2026-09-01' },
            { Id: 'b3', Teacher__c: 't3', Kind__c: 'On Shift', Weekday__c: 'Monday', Start_Time__c: '07:00:00.000Z', End_Time__c: '18:00:00.000Z' },
            { Id: 'b4', Teacher__c: 't2', Kind__c: 'Break', Weekday__c: 'Monday', Start_Time__c: '10:00:00.000Z', End_Time__c: '10:30:00.000Z' }
        ],
        absences: [{ Id: 'a1', Teacher__c: 't1', Date__c: MONDAY, Reason__c: 'Sick' }],
        covers: [{ Id: 'v1', Teacher__c: 't3', Room__c: 'r1', Date__c: MONDAY, Start_Time__c: '07:00:00.000Z', End_Time__c: '12:30:00.000Z' }],
        specialDays: [{ Id: 's1', Name: 'Trip', Date__c: MONDAY, Closed__c: false, Close_Time__c: '17:00:00.000Z' }],
        specialDayRooms: [{ Id: 'y1', Special_Day__c: 's1', Room__c: 'r1' }],
        requests: [{ Id: 'q1', Teacher__c: 't2', Source__c: 'Email', Kind__c: 'Sick', Status__c: 'New', Text__c: 'Out tomorrow', From__c: 'ben@example.invalid', Start_Date__c: '2026-12-08' }]
    };
}

describe('Salesforce records to rules input', () => {
    test('DATA-50 R45 a center\'s weeks of the cycle and the weeks numbered, and a block\'s weeks, read and written as Salesforce holds them', () => {
        const raw = records();
        raw.centers[0] = { ...raw.centers[0], Cycle_Weeks__c: 4, Week_Marks__c: '2026-12-07:2,2027-01-04:1, soon' };
        raw.usualBlocks[0] = { ...raw.usualBlocks[0], Weeks__c: '1,3' };
        raw.usualBlocks[1] = { ...raw.usualBlocks[1], Weeks__c: '2, x' };
        const data = toCenterData(raw);
        expect(data.center.cycleWeeks).toBe(4);
        // A mark that can't be read is left out; the rules skip one whose date isn't a date anyway.
        expect(data.center.weekMarks).toEqual([{ date: '2026-12-07', week: 2 }, { date: '2027-01-04', week: 1 }]);
        // A week that isn't a whole number passes through as typed, so the rules flag the block.
        expect(data.usualBlocks.map((b) => b.weeks)).toEqual([[1, 3], [2, 'x'], [], []]);
        expect(toRecordFields('center', { id: 'c1', cycleWeeks: 2, weekMarks: [{ date: '2026-12-07', week: 2 }, { date: '2027-01-04', week: 1 }] }).fields)
            .toEqual({ Id: 'c1', Cycle_Weeks__c: 2, Week_Marks__c: '2026-12-07:2,2027-01-04:1' });
        expect(toRecordFields('center', { weekMarks: [] }).fields).toEqual({ Week_Marks__c: null });
        expect(toRecordFields('usualBlock', { weeks: [1, 3] }).fields).toEqual({ Weeks__c: '1,3' });
        // Every week again: the field is cleared.
        expect(toRecordFields('usualBlock', { weeks: [] }).fields).toEqual({ Weeks__c: null });
    });

    test('DATA-1 names, picklists, times and links become what the rules take', () => {
        const data = toCenterData(records());
        expect(data.center).toEqual({
            id: 'c1',
            name: 'Demo',
            absenceReasons: ['Sick', 'Planned leave'],
            openTime: '07:00',
            closeTime: '18:00',
            openWeekdays: [1, 2, 3, 4, 5],
            timeZone: 'America/New_York',
            channels: [],
            defaultChannel: null,
            setupDone: [],
            draftsOff: false,
            tellRoom: false,
            payrollHours: false,
            payPeriod: 'weekly',
            payPeriodFrom: null,
            breaksInTotals: false,
            lastIdNumber: null,
            cycleWeeks: 1,
            noticeHours: null,
            formWords: null,
            noteRoomOut: false,
            centerContact: null,
            tellTeacher: false,
            teachersEmail: false,
            formOff: false,
            weekMarks: [],
            specialDays: [{ id: 's1', date: MONDAY, label: 'Trip', closed: false, noNewTimeOff: false, openTime: null, closeTime: '17:00', repeatUntil: null, skippedDates: [], fromCalendar: null, roomIds: ['r1'] }]
        });
        expect(data.words).toEqual({ room: 'classroom' });
        expect(data.rooms[0]).toEqual({ id: 'r1', name: 'Toddlers 1', displayOrder: 1, active: true, childCount: 8, napStart: '12:30', napEnd: '14:30', openTime: null, closeTime: null, ageGroupIds: ['g1'] });
        expect(data.teachers.map((t) => t.role)).toEqual(['lead', 'assistant', 'float']);
        expect(data.teachers[0]).toEqual({ id: 't1', name: 'Ana Example', role: 'lead', active: true, inactiveFrom: null, qualifiedLead: true, email: 'ana@example.invalid', mobile: '555-0100', preferredChannel: null, erased: false });
        expect(data.teachers[1].qualifiedLead).toBe(false);
        expect(data.requests).toEqual([{ id: 'q1', teacherId: 't2', source: 'email', kind: 'sick', reason: 'Sick', status: 'new', text: 'Out tomorrow', from: 'ben@example.invalid', startDate: '2026-12-08', endDate: undefined, start: null, end: null, checked: false, replacesId: undefined, separate: false, added: undefined }]);
        expect(data.links).toEqual({ roomAgeGroups: [{ id: 'x1', roomId: 'r1', ageGroupId: 'g1' }], specialDayRooms: [{ id: 'y1', specialDayId: 's1', roomId: 'r1' }] });
        expect(data.usualBlocks.map((b) => [b.kind, b.weekday])).toEqual([['room', 1], ['room', 1], ['onShift', 1], ['break', 1]]);
        expect(data.usualBlocks[1].effectiveFrom).toBe('2026-09-01');
        expect(data.absences[0]).toEqual({ id: 'a1', teacherId: 't1', date: MONDAY, start: null, end: null, reason: 'Sick', requestId: undefined });
    });

    test('SETUP-181 the items marked done are read from the center and written back, a blank one clearing it', () => {
        const raw = records();
        raw.centers[0].Setup_Done__c = 'center; rooms;;';
        expect(toCenterData(raw).center.setupDone).toEqual(['center', 'rooms']);
        expect(toRecordFields('center', { id: 'c1', setupDone: ['center', 'rooms'] }).fields).toEqual({ Id: 'c1', Setup_Done__c: 'center;rooms' });
        expect(toRecordFields('center', { id: 'c1', setupDone: [] }).fields).toEqual({ Id: 'c1', Setup_Done__c: null });
    });

    test('MSG-61 drafting turned off is read from the center and written back, off unless ticked', () => {
        const raw = records();
        expect(toCenterData(raw).center.draftsOff).toBe(false);
        raw.centers[0].Drafts_Off__c = true;
        expect(toCenterData(raw).center.draftsOff).toBe(true);
        expect(toRecordFields('center', { id: 'c1', draftsOff: true }).fields).toEqual({ Id: 'c1', Drafts_Off__c: true });
        expect(toRecordFields('center', { id: 'c1', draftsOff: false }).fields).toEqual({ Id: 'c1', Drafts_Off__c: false });
    });

    test('MSG-500 telling a room\'s other teachers about a cover is read from the center and written back, off unless ticked; a room message and its wording keep their kind', () => {
        const raw = records();
        expect(toCenterData(raw).center.tellRoom).toBe(false);
        raw.centers[0].Tell_Room__c = true;
        expect(toCenterData(raw).center.tellRoom).toBe(true);
        expect(toRecordFields('center', { id: 'c1', tellRoom: true }).fields).toEqual({ Id: 'c1', Tell_Room__c: true });
        expect(toRecordFields('message', { id: 'm1', kind: 'room' }).fields).toEqual({ Id: 'm1', Kind__c: 'Room' });
        expect(toRecordFields('messageTemplate', { id: 'w1', kind: 'room' }).fields).toEqual({ Id: 'w1', Kind__c: 'Room' });
    });

    test('SETUP-500 hours for payroll are read from the center and written back: off, weekly and breaks apart unless set', () => {
        const raw = records();
        expect(toCenterData(raw).center).toMatchObject({ payrollHours: false, payPeriod: 'weekly', payPeriodFrom: null, breaksInTotals: false });
        Object.assign(raw.centers[0], { Hours_For_Payroll__c: true, Pay_Period__c: 'Every two weeks', Pay_Period_From__c: '2026-11-30', Breaks_In_Totals__c: true });
        expect(toCenterData(raw).center).toMatchObject({ payrollHours: true, payPeriod: 'twoWeeks', payPeriodFrom: '2026-11-30', breaksInTotals: true });
        raw.centers[0].Pay_Period__c = 'Twice a month';
        expect(toCenterData(raw).center.payPeriod).toBe('twiceMonthly');
        expect(toRecordFields('center', { id: 'c1', payrollHours: true, payPeriod: 'monthly', payPeriodFrom: null, breaksInTotals: false }).fields)
            .toEqual({ Id: 'c1', Hours_For_Payroll__c: true, Pay_Period__c: 'Monthly', Pay_Period_From__c: null, Breaks_In_Totals__c: false });
    });

    test('DATA-26 R26 daily child counts in Salesforce are left unread and unused', () => {
        const data = toCenterData(records());
        expect(data).not.toHaveProperty('dailyCounts');
        expect(planDay(data, MONDAY).rooms[0].children).toBe(8);
    });

    test('DATA-25 a room\'s own hours and a special day\'s repeat are read and written like any other field', () => {
        const raw = records();
        raw.rooms[0] = { ...raw.rooms[0], Open_Time__c: '06:30:00.000Z', Close_Time__c: 23400000 };
        raw.specialDays[0] = { ...raw.specialDays[0], Repeat_Until__c: '2027-01-04', Skipped_Dates__c: '2026-12-14, 2026-12-21;oops' };
        const data = toCenterData(raw);
        expect([data.rooms[0].openTime, data.rooms[0].closeTime]).toEqual(['06:30', '06:30']);
        expect(data.center.specialDays[0].repeatUntil).toBe('2027-01-04');
        expect(data.center.specialDays[0].skippedDates).toEqual(['2026-12-14', '2026-12-21', 'oops']);
        expect(toRecordFields('room', { id: 'r1', openTime: '06:30', closeTime: null }).fields).toEqual({ Id: 'r1', Open_Time__c: '06:30:00.000Z', Close_Time__c: null });
        expect(toRecordFields('specialDay', { id: 's1', repeatUntil: '2027-01-04', skippedDates: ['2026-12-14', '2026-12-21'] }).fields)
            .toEqual({ Id: 's1', Repeat_Until__c: '2027-01-04', Skipped_Dates__c: '2026-12-14,2026-12-21' });
        expect(toRecordFields('specialDay', { id: 's1', repeatUntil: null, skippedDates: [] }).fields).toEqual({ Id: 's1', Repeat_Until__c: null, Skipped_Dates__c: null });
        // A repeat with nothing taken off, and a room with no hours of its own, read as such.
        expect(toCenterData({ specialDays: [{ Id: 's2', Date__c: MONDAY, Skipped_Dates__c: 7 }] }).center.specialDays[0].skippedDates).toEqual([]);
    });

    test('DATA-1 records straight from Salesforce plan a day with no problems', () => {
        const plan = planDay(toCenterData(records()), MONDAY);
        expect(plan.problems).toEqual([]);
        expect(plan.rooms[0].hours).toEqual({ open: '07:00', close: '17:00' });
        expect(plan.rooms[0].children).toBe(8);
    });

    test('DATA-2 odd values pass through so the rules show them instead of hiding them', () => {
        const raw = records();
        raw.usualBlocks[0].Weekday__c = 'Funday';
        raw.usualBlocks[1].Kind__c = 'Nap duty';
        raw.teachers[1].Role__c = 'Director';
        raw.usualBlocks[3].Start_Time__c = '10:00:30.000Z';
        const data = toCenterData(raw);
        expect(data.usualBlocks[0].weekday).toBe('Funday');
        expect(data.usualBlocks[1].kind).toBe('Nap duty');
        expect(data.teachers[1].role).toBe('Director');
        expect(planDay(data, MONDAY).problems).toContainEqual({ rule: 'R1', kind: 'badWeekday', recordKind: 'usualBlock', recordId: 'b1' });
        expect(planDay(data, MONDAY).problems).toContainEqual({ rule: 'R11', kind: 'notATime', recordKind: 'usualBlock', recordId: 'b4' });
    });

    test('DATA-2 odd request picklists and two centers with one id pass through as they came', () => {
        const raw = records();
        raw.requests[0] = { ...raw.requests[0], Source__c: 'Fax', Kind__c: 'Jury duty', Status__c: 'Pending' };
        raw.requests.push({ Id: 'q2', Teacher__c: 't1', Source__c: '', Kind__c: null });
        const data = toCenterData(raw);
        expect(data.requests[0]).toMatchObject({ source: 'Fax', kind: 'Jury duty', reason: 'Jury duty', status: 'Pending' });
        expect([data.requests[1].source, data.requests[1].kind, data.requests[1].status]).toEqual(['', null, undefined]);
        expect(toCenterData({ centers: [{ Id: 'c1', Name: 'A' }, { Id: 'c1', Name: 'B' }] }).center.name).toBe('A');
    });

    test('DATA-2 odd values are written back as they are, never dropped or fixed', () => {
        expect(toRecordFields('usualBlock', { kind: 'Nap duty', weekday: 'Funday', start: '' }).fields).toEqual({ Kind__c: 'Nap duty', Weekday__c: 'Funday', Start_Time__c: null });
        expect(toRecordFields('request', { source: 'fax', kind: 'jury', status: 'pending' }).fields).toEqual({ Source__c: 'fax', Kind__c: 'jury', Status__c: 'pending' });
        expect(toRecordFields('center', { openWeekdays: [1, 'Funday', 3] }).fields.Open_Weekdays__c).toBe('Monday;Funday;Wednesday');
        expect(toRecordFields('teacher', { role: 'principal' }).fields.Role__c).toBe('principal');
    });

    // Follow-up 42: every table kvellRecords reads or writes a picklist by looks up only its own names.
    const ODD = ['constructor', 'toString', 'valueOf', 'hasOwnProperty', '__proto__'];

    test.each(ODD)('DATA-2 a value named like something every object has (%s) is read as it came, from every picklist', (odd) => {
        const raw = records();
        Object.assign(raw.centers[0], { Channels__c: `Copy;${odd}`, Default_Channel__c: odd });
        Object.assign(raw.teachers[0], { Role__c: odd, Preferred_Channel__c: odd });
        Object.assign(raw.usualBlocks[0], { Kind__c: odd, Weekday__c: odd, Repeats__c: odd });
        Object.assign(raw.requests[0], { Source__c: odd, Kind__c: odd, Status__c: odd });
        raw.messages = [{ Id: 'm1', Teacher__c: 't1', Status__c: odd, Kind__c: odd, Channel__c: odd }];
        raw.messageTemplates = [{ Id: 'k1', Name: 'Hello', Kind__c: odd }];
        const data = toCenterData(raw);
        const read = [
            data.center.channels[1], data.center.defaultChannel, data.teachers[0].role, data.teachers[0].preferredChannel,
            data.usualBlocks[0].kind, data.usualBlocks[0].weekday, data.usualBlocks[0].repeats,
            data.requests[0].source, data.requests[0].kind, data.requests[0].status,
            data.messages[0].status, data.messages[0].kind, data.messages[0].channel, data.messageTemplates[0].kind
        ];
        expect(read).toEqual(read.map(() => odd));
    });

    test.each(ODD)('DATA-2 a value named like something every object has (%s) is written back as it is, to every picklist', (odd) => {
        const written = {
            center: [{ channels: ['copy', odd], defaultChannel: odd, openWeekdays: [1, odd] }, { Channels__c: `Copy;${odd}`, Default_Channel__c: odd, Open_Weekdays__c: `Monday;${odd}` }],
            teacher: [{ role: odd, preferredChannel: odd }, { Role__c: odd, Preferred_Channel__c: odd }],
            usualBlock: [{ kind: odd, weekday: odd, repeats: odd }, { Kind__c: odd, Weekday__c: odd, Repeats__c: odd }],
            request: [{ source: odd, kind: odd, status: odd }, { Source__c: odd, Kind__c: odd, Status__c: odd }],
            message: [{ status: odd, kind: odd, channel: odd }, { Status__c: odd, Kind__c: odd, Channel__c: odd }],
            messageTemplate: [{ kind: odd }, { Kind__c: odd }]
        };
        for (const [kind, [record, fields]] of Object.entries(written)) expect([kind, toRecordFields(kind, record).fields]).toEqual([kind, fields]);
    });

    test('DATA-6 a kind or a field named like something every object has is not one Kvell saves (follow-up 42)', () => {
        for (const odd of ODD) {
            expect(() => toRecordFields(odd, {})).toThrow(`Not a kind Kvell saves: ${odd}`);
            expect(apiNameOf(odd)).toBeUndefined();
        }
        expect(toRecordFields('teacher', { name: 'Ana', constructor: 'x', toString: 'y', valueOf: 'z' })).toEqual({ apiName: 'Kvell_Teacher__c', fields: { Name: 'Ana' } });
    });

    test('DATA-3 a Salesforce time in any of the forms it arrives in', () => {
        expect(wallClock('07:30:00.000Z')).toBe('07:30');
        expect(wallClock('07:30:00')).toBe('07:30');
        expect(wallClock('07:30')).toBe('07:30');
        expect(wallClock(27000000)).toBe('07:30');
        expect(wallClock(null)).toBeNull();
        expect(wallClock(undefined)).toBeNull();
        expect(wallClock('')).toBeNull();
        expect(wallClock('07:30:15.000Z')).toBe('07:30:15.000Z');
        expect(wallClock(1000)).toBe(1000);
        expect(wallClock(-60000)).toBe(-60000);
    });

    test('DATA-4 nothing loaded: the rules still get a usable shape', () => {
        const empty = toCenterData();
        expect(empty.rooms).toEqual([]);
        expect(empty.center.openWeekdays).toBeUndefined();
        expect(empty.words).toEqual({});
        expect(planDay(empty, MONDAY).rooms).toEqual([]);
    });
});

describe('DATA-28 a request\'s reason is the center\'s own, held as its name in the Kind field (D99)', () => {
    test('read and written exactly as it is; an old Sick, Vacation or Other reads as it came, never changed here', () => {
        const raw = (kind) => toCenterData({ requests: [{ Id: 'q', Kind__c: kind }] }).requests[0];
        expect(raw('Planned leave')).toMatchObject({ reason: 'Planned leave' });
        expect(raw('Vacation')).toMatchObject({ reason: 'Vacation', kind: 'vacation' });
        expect(raw(undefined).reason).toBeNull();
        expect(toRecordFields('request', { id: 'q', reason: 'Planned leave' }).fields).toEqual({ Id: 'q', Kind__c: 'Planned leave' });
        expect(toRecordFields('request', { id: 'q', reason: 'sick' }).fields).toEqual({ Id: 'q', Kind__c: 'sick' });
        expect(toRecordFields('request', { id: 'q', reason: null }).fields).toEqual({ Id: 'q', Kind__c: null });
    });
});

describe('DATA-7 LEAVE-27 a change to a request is stored as links: the request it replaces, and the request each absence came from', () => {
    test('Replaces__c, Separate__c, CreatedDate, Request__c and the Replaced status are read, and written back', () => {
        const data = records();
        data.requests.push({ ...data.requests[0], Id: 'q2', Status__c: 'Replaced', Replaces__c: 'q1', Separate__c: true, CreatedDate: '2026-12-04T15:00:00.000Z' });
        data.absences.push({ Id: 'a2', Teacher__c: 't2', Date__c: MONDAY, Request__c: 'q1' });
        const read = toCenterData(data);
        expect(read.requests.map((r) => [r.id, r.status, r.replacesId, r.separate, r.added])).toEqual([
            ['q1', 'new', undefined, false, undefined],
            ['q2', 'replaced', 'q1', true, '2026-12-04T15:00:00.000Z']
        ]);
        expect(read.absences.map((a) => a.requestId)).toEqual([undefined, 'q1']);
        expect(toRecordFields('request', { id: 'q2', status: 'replaced', replacesId: 'q1', separate: true, added: 'never written' })).toEqual({
            apiName: 'Kvell_Request__c', fields: { Id: 'q2', Status__c: 'Replaced', Replaces__c: 'q1', Separate__c: true }
        });
        expect(toRecordFields('request', { id: 'q2', replacesId: null }).fields).toEqual({ Id: 'q2', Replaces__c: null });
        expect(toRecordFields('absence', { teacherId: 't2', date: MONDAY, requestId: 'q1' }).fields).toEqual({ Teacher__c: 't2', Date__c: MONDAY, Request__c: 'q1' });
    });
});

describe('DATA-9 messages to teachers and the center\'s channels are read and written like any other record', () => {
    test('channels, a teacher\'s own channel and messages become the rules\' names, and go back as Salesforce\'s', () => {
        const raw = records();
        raw.centers[0].Channels__c = 'Salesforce Email;Copy;Teams';
        raw.centers[0].Default_Channel__c = 'Salesforce Email';
        raw.teachers[0].Preferred_Channel__c = 'Copy';
        raw.messages = [
            { Id: 'm1', Teacher__c: 't1', Date__c: MONDAY, Subject__c: 'A change', Body__c: 'Hi Ana', Kvell_Text__c: 'Hi Ana', Before__c: '[]', Status__c: 'Draft',
                Channel__c: 'Salesforce Email', Kind__c: 'Update', Edited__c: true, Changed_Since_Edit__c: false },
            { Id: 'm2', Teacher__c: 't2', Date__c: MONDAY, Status__c: 'Sent', Channel__c: 'Copy', Sent_At__c: '2026-12-06T21:05:00.000Z', Sent_By__r: { Name: 'Robin Admin' }, Result__c: 'Copied' },
            { Id: 'm3', Teacher__c: 't2', Date__c: MONDAY, Status__c: 'Held', Channel__c: 'Fax' }
        ];
        const data = toCenterData(raw);
        expect([data.center.channels, data.center.defaultChannel, data.teachers[0].preferredChannel]).toEqual([['email', 'copy', 'teams'], 'email', 'copy']);
        expect(data.messages[0]).toEqual({ id: 'm1', teacherId: 't1', date: MONDAY, subject: 'A change', body: 'Hi Ana', kvellText: 'Hi Ana', before: '[]', status: 'draft',
            channel: 'email', kind: 'update', edited: true, changedSinceEdit: false, sentAt: null, sentBy: null, result: '' });
        expect(data.messages[1]).toMatchObject({ status: 'sent', channel: 'copy', kind: 'new', subject: '', body: '', sentAt: '2026-12-06T21:05:00.000Z', sentBy: 'Robin Admin', result: 'Copied' });
        expect([data.messages[2].status, data.messages[2].channel]).toEqual(['Held', 'Fax']);
        expect(toCenterData({}).messages).toEqual([]);
        expect(toRecordFields('center', { id: 'c1', channels: ['email', 'copy'], defaultChannel: 'copy' }).fields).toEqual({ Id: 'c1', Channels__c: 'Salesforce Email;Copy', Default_Channel__c: 'Copy' });
        expect(toRecordFields('teacher', { id: 't1', preferredChannel: null }).fields).toEqual({ Id: 't1', Preferred_Channel__c: null });
        expect(toRecordFields('teacher', { preferredChannel: 'email' }).fields).toEqual({ Preferred_Channel__c: 'Salesforce Email' });
        expect(toRecordFields('message', { teacherId: 't1', date: MONDAY, status: 'draft', kind: 'new', channel: 'email', subject: 'S', body: 'B', kvellText: 'B', before: '[]', edited: false, changedSinceEdit: false })).toEqual({
            apiName: 'Kvell_Message__c',
            fields: { Teacher__c: 't1', Date__c: MONDAY, Status__c: 'Draft', Kind__c: 'New', Channel__c: 'Salesforce Email', Subject__c: 'S', Body__c: 'B', Kvell_Text__c: 'B', Before__c: '[]', Edited__c: false, Changed_Since_Edit__c: false }
        });
        expect(toRecordFields('message', { id: 'm1', status: 'discarded', kind: 'update', result: null, sentBy: 'never written' }).fields).toEqual({ Id: 'm1', Status__c: 'Discarded', Kind__c: 'Update', Result__c: null });
        expect(toRecordFields('message', { status: 'held', channel: 'fax' }).fields).toEqual({ Status__c: 'held', Channel__c: 'fax' });
    });

    test('DATA-2 a channel named like something every object has stays as it is, read or written (follow-up 42)', () => {
        const raw = records();
        raw.centers[0].Channels__c = 'Copy;constructor;toString';
        raw.centers[0].Default_Channel__c = '__proto__';
        raw.teachers[0].Preferred_Channel__c = 'constructor';
        raw.messages = [{ Id: 'm1', Teacher__c: 't1', Status__c: 'Draft', Channel__c: 'valueOf' }];
        const data = toCenterData(raw);
        expect([data.center.channels, data.center.defaultChannel, data.teachers[0].preferredChannel, data.messages[0].channel])
            .toEqual([['copy', 'constructor', 'toString'], '__proto__', 'constructor', 'valueOf']);
        expect(toRecordFields('center', { channels: ['copy', 'constructor'], defaultChannel: 'toString' }).fields).toEqual({ Channels__c: 'Copy;constructor', Default_Channel__c: 'toString' });
        expect(toRecordFields('teacher', { preferredChannel: 'constructor' }).fields).toEqual({ Preferred_Channel__c: 'constructor' });
        expect(toRecordFields('message', { channel: 'hasOwnProperty' }).fields).toEqual({ Channel__c: 'hasOwnProperty' });
    });
});

describe('LEAVE-9 the admin\'s check of a request is kept on the record', () => {
    test('Checked__c is read as checked, and written back from it', () => {
        const data = records();
        data.requests.push({ ...data.requests[0], Id: 'q2', Checked__c: true });
        expect(toCenterData(data).requests.map((r) => [r.id, r.checked])).toEqual([['q1', false], ['q2', true]]);
        expect(toRecordFields('request', { id: 'q1', checked: true })).toEqual({ apiName: 'Kvell_Request__c', fields: { Id: 'q1', Checked__c: true } });
    });
});

describe('rules input back to Salesforce records', () => {
    test('DATA-6 a record in the rules\' shape becomes Salesforce fields, only the keys given, null clearing', () => {
        expect(toRecordFields('room', { name: 'Toddlers 2', napStart: '12:30', napEnd: null, displayOrder: 3, active: true, childCount: 8, ageGroupIds: ['g1'] })).toEqual({
            apiName: 'Kvell_Room__c',
            fields: { Name: 'Toddlers 2', Nap_Start__c: '12:30:00.000Z', Nap_End__c: null, Display_Order__c: 3, Active__c: true, Child_Count__c: 8 }
        });
        expect(toRecordFields('teacher', { id: 't1', role: 'lead', qualifiedLead: true, email: 'a@example.invalid', mobile: undefined })).toEqual({
            apiName: 'Kvell_Teacher__c', fields: { Id: 't1', Role__c: 'Lead', Qualified_As_Lead__c: true, Email__c: 'a@example.invalid' }
        });
        expect(toRecordFields('usualBlock', { teacherId: 't1', kind: 'onShift', weekday: 3, start: '07:00', end: '12:00', effectiveFrom: '2026-12-01' }).fields).toEqual({
            Teacher__c: 't1', Kind__c: 'On Shift', Weekday__c: 'Wednesday', Start_Time__c: '07:00:00.000Z', End_Time__c: '12:00:00.000Z', Effective_From__c: '2026-12-01'
        });
        expect(toRecordFields('center', { id: 'c1', openWeekdays: [1, 2, 3], words: { room: 'class' }, absenceReasons: ['Sick', 'Training'], timeZone: 'America/Chicago', leadRequired: true }).fields).toEqual({
            Id: 'c1', Open_Weekdays__c: 'Monday;Tuesday;Wednesday', Words__c: '{"room":"class"}', Absence_Reasons__c: 'Sick\nTraining', Time_Zone__c: 'America/Chicago'
        });
        expect(toRecordFields('center', { words: null }).fields).toEqual({ Words__c: null });
        expect(toRecordFields('center', { name: 'Demo', openTime: '', closeTime: '18:00', words: {} }).fields).toEqual({
            Name: 'Demo', Open_Time__c: null, Close_Time__c: '18:00:00.000Z', Words__c: '{}'
        });
        expect(toRecordFields('absence', { teacherId: 't1', date: MONDAY, start: '', end: null, reason: 'Sick' }).fields).toEqual({
            Teacher__c: 't1', Date__c: MONDAY, Start_Time__c: null, End_Time__c: null, Reason__c: 'Sick'
        });
        expect(toRecordFields('request', { status: 'setAside', source: 'paste', kind: 'vacation', startDate: '2026-12-21' }).fields).toEqual({
            Status__c: 'Set aside', Source__c: 'Paste', Kind__c: 'Vacation', Start_Date__c: '2026-12-21'
        });
        expect(toRecordFields('specialDay', { label: 'Trip', date: '2026-12-08', closed: false, closeTime: '13:00' }).fields).toEqual({ Name: 'Trip', Date__c: '2026-12-08', Closed__c: false, Close_Time__c: '13:00:00.000Z' });
        // SETUP-150: a day from the school's calendar keeps its mark.
        expect(toRecordFields('specialDay', { fromCalendar: '1 a b uid:x' }).fields).toEqual({ From_Calendar__c: '1 a b uid:x' });
        for (const kind of ['ageGroup', 'absence', 'cover']) expect(toRecordFields(kind, {}).apiName).toBe(apiNameOf(kind));
        expect(() => toRecordFields('payroll', {})).toThrow('Not a kind Kvell saves: payroll');
    });
});

describe('DATA-27 a day taken off a repeat is named as that day removed', () => {
    test('the history says which day went and that the rest of the repeat stays', () => {
        const data = { words: {}, center: { specialDays: [{ id: 's1', label: 'Friday early close', date: '2026-12-11', repeatUntil: '2027-01-08', skippedDates: ['2026-12-25'] }] } };
        const skip = (skippedDates) => ({ type: 'saveRecord', kind: 'specialDay', record: { id: 's1', skippedDates } });
        expect(describeChange(skip(['2026-12-25', '2026-12-18']), data).label).toBe('Removed Friday early close on Fri, Dec 18 only');
        // Anything else changed on it is a change to the whole repeat, named by its first date.
        expect(describeChange({ type: 'saveRecord', kind: 'specialDay', record: { id: 's1', closeTime: '15:00' } }, data).label).toBe('Changed Friday early close on Fri, Dec 11');
        expect(describeChange(skip([]), data).label).toBe('Changed Friday early close on Fri, Dec 11');
        // A special day not held (or held with no days off) is named all the same.
        expect(describeChange({ type: 'saveRecord', kind: 'specialDay', record: { id: 's9', skippedDates: ['2026-12-18'] } }, { words: {} }).label).toBe('Removed the special day on Fri, Dec 18 only');
    });
});

describe('DATA-44 a teacher\'s Inactive From', () => {
    test('DATA-44 read as inactiveFrom (blank is null) and written back as Inactive_From__c, cleared with null', () => {
        const data = toCenterData({ teachers: [{ Id: 't1', Name: 'Ana Example', Active__c: true, Inactive_From__c: '2027-09-01' }, { Id: 't2', Name: 'Ben Sample', Active__c: true }] });
        expect(data.teachers.map((t) => t.inactiveFrom)).toEqual(['2027-09-01', null]);
        expect(toRecordFields('teacher', { id: 't1', inactiveFrom: '2027-09-01' }).fields).toEqual({ Id: 't1', Inactive_From__c: '2027-09-01' });
        expect(toRecordFields('teacher', { id: 't1', inactiveFrom: null }).fields).toEqual({ Id: 't1', Inactive_From__c: null });
    });
});

describe('DATA-68 a teacher\'s First Day', () => {
    test('DATA-68 read as firstDay only when there is one, and written back as First_Day__c, cleared with null', () => {
        const data = toCenterData({ teachers: [{ Id: 't1', Name: 'Ana Example', Active__c: true, First_Day__c: '2027-09-01' }, { Id: 't2', Name: 'Ben Sample', Active__c: true }] });
        expect(data.teachers.map((t) => [t.firstDay, 'firstDay' in t])).toEqual([['2027-09-01', true], [undefined, false]]);
        expect(toRecordFields('teacher', { id: 't1', firstDay: '2027-09-01' }).fields).toEqual({ Id: 't1', First_Day__c: '2027-09-01' });
        expect(toRecordFields('teacher', { id: 't1', firstDay: null }).fields).toEqual({ Id: 't1', First_Day__c: null });
    });
});

describe('DATA-63 a teacher\'s ID number', () => {
    test('DATA-63 read as employeeNumber and written back as Employee_Number__c, cleared with null (D235, D280)', () => {
        const data = toCenterData({ teachers: [{ Id: 't1', Name: 'Ana Example', Active__c: true, Employee_Number__c: '1042' }, { Id: 't2', Name: 'Ben Sample', Active__c: true }] });
        expect(data.teachers.map((t) => t.employeeNumber)).toEqual(['1042', undefined]);
        expect(toRecordFields('teacher', { id: 't1', employeeNumber: '1042' }).fields).toEqual({ Id: 't1', Employee_Number__c: '1042' });
        expect(toRecordFields('teacher', { id: 't1', employeeNumber: null }).fields).toEqual({ Id: 't1', Employee_Number__c: null });
    });

    test('DATA-63 the center\'s last ID number is read from the series\' own list as lastIdNumber (none when blank), and no location field holds it', () => {
        const centers = [{ Id: 'c1', Name: 'Birch Test Center', Time_Zone__c: 'America/New_York', Open_Time__c: '07:00:00.000Z', Close_Time__c: '18:00:00.000Z' }];
        const read = (idLast) => toCenterData({ centers, ...(idLast ? { idLast } : {}) }).center.lastIdNumber;
        expect([read([{ Last__c: 12 }]), read(undefined), read([{ Last__c: null }])]).toEqual([12, null, null]);
        expect(toRecordFields('center', { lastIdNumber: 12 }).fields).not.toHaveProperty('Last_Id_Number__c');
    });
});
