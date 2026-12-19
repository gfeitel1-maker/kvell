import { toCenterData, toDoorSteps, toRecordFields } from 'c/kvellRecords';
import { recordName } from 'c/kvellChangeWords';
import { planDay } from 'kvell-test/testRules';

// Invented records: Ana in the Monday staff meeting (D195, R44).
const MONDAY = '2026-12-07';
const DATA = {
    center: { specialDays: [] },
    words: {},
    rooms: [{ id: 'r1', name: 'Infants 3' }],
    teachers: [{ id: 't1', name: 'Ana Example' }],
    meetings: [{ id: 'm1', teacherId: 't1', name: 'Staff meeting', key: 'k1', repeats: 'weekly', weekday: 1, dates: [], start: '13:00', end: '14:00' }]
};

describe('DATA-49 a meeting, read and written', () => {
    test('DATA-49 a meeting record becomes the rules\' shape, its key and name kept', () => {
        const data = toCenterData({
            meetings: [
                { Id: 'm1', Teacher__c: 't1', Label__c: 'Staff meeting', Meeting_Key__c: 'k1', Repeats__c: 'Every Week', Weekday__c: 'Monday', Start_Time__c: '13:00:00.000Z', End_Time__c: '14:00:00.000Z' },
                { Id: 'm2', Teacher__c: 't1', Label__c: 'Training', Meeting_Key__c: 'k2', Repeats__c: 'On Chosen Dates', Dates__c: '2026-12-09,2026-12-10', Start_Time__c: '10:00:00.000Z', End_Time__c: '11:00:00.000Z' }
            ]
        });
        expect(data.meetings[0]).toMatchObject({ id: 'm1', teacherId: 't1', name: 'Staff meeting', key: 'k1', repeats: 'weekly', weekday: 1, start: '13:00', end: '14:00' });
        expect(data.meetings[1]).toMatchObject({ repeats: 'dates', dates: ['2026-12-09', '2026-12-10'] });
        expect(toCenterData({}).meetings).toEqual([]);
    });

    test('DATA-49 R44 what is loaded reaches the plan', () => {
        const data = toCenterData({
            teachers: [{ Id: 't1', Name: 'Ana Example', Active__c: true, Role__c: 'Lead' }],
            usualBlocks: [{ Id: 'b1', Teacher__c: 't1', Kind__c: 'On Shift', Weekday__c: 'Monday', Start_Time__c: '08:00:00.000Z', End_Time__c: '16:00:00.000Z' }],
            meetings: [{ Id: 'm1', Teacher__c: 't1', Label__c: 'Staff meeting', Meeting_Key__c: 'k1', Repeats__c: 'Every Week', Weekday__c: 'Monday', Start_Time__c: '13:00:00.000Z', End_Time__c: '14:00:00.000Z' }]
        });
        const ana = planDay(data, MONDAY).teachers.find((t) => t.teacherId === 't1');
        expect(ana.segments.find((s) => s.place === 'meeting')).toMatchObject({ start: '13:00', end: '14:00', meetingId: 'm1' });
    });

    test('DATA-49 a new meeting record is one create of Kvell Meeting, named by its person and meeting', () => {
        const record = { teacherId: 't1', name: 'Training', key: 'k2', repeats: 'dates', dates: ['2026-12-09'], weekday: null, start: '10:00', end: '11:00' };
        expect(toRecordFields('meeting', record)).toEqual({
            apiName: 'Kvell_Meeting__c',
            fields: { Teacher__c: 't1', Label__c: 'Training', Meeting_Key__c: 'k2', Repeats__c: 'On Chosen Dates', Dates__c: '2026-12-09', Weekday__c: null, Start_Time__c: '10:00:00.000Z', End_Time__c: '11:00:00.000Z' }
        });
        expect(toRecordFields('meeting', { teacherId: 't1', repeats: 'weekly', weekday: 1 }).fields).toMatchObject({ Repeats__c: 'Every Week', Weekday__c: 'Monday' });
        expect(toDoorSteps({ type: 'saveRecord', kind: 'meeting', record }, DATA)).toEqual([expect.objectContaining({ op: 'create', o: 'Kvell_Meeting__c', name: 'Ana Example in Training' })]);
        expect(recordName({ kind: 'meeting', type: 'removeRecord', id: 'm1' }, DATA)).toBe('Ana Example in Staff meeting');
    });
});

describe('DATA-52 R45 a meeting\'s weeks, read and written', () => {
    test('DATA-52 a weekly meeting\'s weeks are read as numbers and written as one text; none is blank', () => {
        const data = toCenterData({
            meetings: [
                { Id: 'm1', Teacher__c: 't1', Label__c: 'Staff meeting', Meeting_Key__c: 'k1', Repeats__c: 'Every Week', Weekday__c: 'Monday', Weeks__c: '1,3', Start_Time__c: '13:00:00.000Z', End_Time__c: '14:00:00.000Z' },
                { Id: 'm2', Teacher__c: 't1', Label__c: 'Staff meeting', Meeting_Key__c: 'k2', Repeats__c: 'Every Week', Weekday__c: 'Tuesday', Start_Time__c: '13:00:00.000Z', End_Time__c: '14:00:00.000Z' }
            ]
        });
        expect(data.meetings.map((m) => m.weeks)).toEqual([[1, 3], []]);
        expect(toRecordFields('meeting', { teacherId: 't1', weeks: [1, 3] }).fields.Weeks__c).toBe('1,3');
        expect(toRecordFields('meeting', { teacherId: 't1', weeks: [] }).fields.Weeks__c).toBeNull();
    });
});

describe('DATA-53 R47 the teacher form\'s rules and no-new-time-off days, read and written', () => {
    test('DATA-53 notice, the form\'s words and the room note are read (none by default) and written; a special day\'s tick too', () => {
        const raw = { centers: [{ Id: 'c1', Name: 'Example', Notice_Needed__c: 30, Form_Words__c: 'Call us.', Note_Room_Out__c: true }], specialDays: [{ Id: 's1', Name: 'Inspection', Date__c: '2026-12-10', No_New_Time_Off__c: true }] };
        expect(toCenterData(raw).center).toMatchObject({ noticeHours: 30, formWords: 'Call us.', noteRoomOut: true });
        expect(toCenterData(raw).center.specialDays[0].noNewTimeOff).toBe(true);
        expect(toCenterData({ centers: [{ Id: 'c1' }], specialDays: [{ Id: 's1', Date__c: '2026-12-10' }] }).center).toMatchObject({ noticeHours: null, formWords: null, noteRoomOut: false, specialDays: [expect.objectContaining({ noNewTimeOff: false })] });
        expect(toRecordFields('center', { id: 'c1', noticeHours: 48, formWords: 'Call us.', noteRoomOut: true }).fields).toEqual({ Id: 'c1', Notice_Needed__c: 48, Form_Words__c: 'Call us.', Note_Room_Out__c: true });
        expect(toRecordFields('center', { id: 'c1', noticeHours: null, formWords: '', noteRoomOut: false }).fields).toEqual({ Id: 'c1', Notice_Needed__c: null, Form_Words__c: null, Note_Room_Out__c: false });
        expect(toRecordFields('specialDay', { id: 's1', noNewTimeOff: true }).fields).toEqual({ Id: 's1', No_New_Time_Off__c: true });
    });
});

describe('DATA-54 D199 telling the teacher, the center contact and the decisions, read and written', () => {
    test('DATA-54 the center\'s two settings are read (none by default) and written; Not approved, a time-off message and its wordings are kinds Kvell knows', () => {
        const raw = { centers: [{ Id: 'c1', Name: 'Example', Center_Contact__c: 'Robin', Tell_Teacher__c: true }] };
        expect(toCenterData(raw).center).toMatchObject({ centerContact: 'Robin', tellTeacher: true });
        expect(toCenterData({ centers: [{ Id: 'c1' }] }).center).toMatchObject({ centerContact: null, tellTeacher: false });
        expect(toRecordFields('center', { id: 'c1', centerContact: '', tellTeacher: true }).fields).toEqual({ Id: 'c1', Center_Contact__c: null, Tell_Teacher__c: true });
        expect(toRecordFields('request', { id: 'q1', status: 'notApproved' }).fields).toEqual({ Id: 'q1', Status__c: 'Not approved' });
        expect(toRecordFields('message', { id: 'm1', kind: 'timeOff' }).fields).toEqual({ Id: 'm1', Kind__c: 'Time off' });
        expect(toRecordFields('messageTemplate', { id: 't1', kind: 'notApproved' }).fields).toEqual({ Id: 't1', Kind__c: 'Not approved' });
        const read = toCenterData({ centers: [{ Id: 'c1' }], requests: [{ Id: 'q1', Status__c: 'Not approved' }], messages: [{ Id: 'm1', Kind__c: 'Time off' }], messageTemplates: [{ Id: 't1', Kind__c: 'Approved', Body__c: 'Yes.' }] });
        expect([read.requests[0].status, read.messages[0].kind, read.messageTemplates[0].kind]).toEqual(['notApproved', 'timeOff', 'approved']);
    });
});

describe('DATA-55 D199 teachers emailing requests, read and written', () => {
    test('DATA-55 the center\'s switch is read (off by default) and written; a teacher\'s own email is a source Kvell knows', () => {
        expect(toCenterData({ centers: [{ Id: 'c1', Teachers_Email__c: true }] }).center.teachersEmail).toBe(true);
        expect(toCenterData({ centers: [{ Id: 'c1' }] }).center.teachersEmail).toBe(false);
        expect(toRecordFields('center', { id: 'c1', teachersEmail: false }).fields).toEqual({ Id: 'c1', Teachers_Email__c: false });
        expect(toRecordFields('request', { id: 'q1', source: 'teacherEmail' }).fields).toEqual({ Id: 'q1', Source__c: 'Teacher email' });
        expect(toCenterData({ centers: [{ Id: 'c1' }], requests: [{ Id: 'q1', Source__c: 'Teacher email' }] }).requests[0].source).toBe('teacherEmail');
    });
});

describe('DATA-56 D199 the teacher form turned off, read and written', () => {
    test('DATA-56 the center\'s switch is read (off by default) and written', () => {
        expect(toCenterData({ centers: [{ Id: 'c1', Form_Off__c: true }] }).center.formOff).toBe(true);
        expect(toCenterData({ centers: [{ Id: 'c1' }] }).center.formOff).toBe(false);
        expect(toRecordFields('center', { id: 'c1', formOff: true }).fields).toEqual({ Id: 'c1', Form_Off__c: true });
    });
});
