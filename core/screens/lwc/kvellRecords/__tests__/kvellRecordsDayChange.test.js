import { toCenterData, toDoorSteps, toRecordFields } from 'c/kvellRecords';
import { describeChange, recordName } from 'c/kvellChangeWords';
import { planDay } from 'kvell-test/testRules';

// Invented records: Ana's break, moved, skipped or added for Monday only (D195, R43).
const MONDAY = '2026-12-07';
const DATA = {
    center: { specialDays: [] },
    words: {},
    rooms: [{ id: 'r1', name: 'Infants 3' }],
    teachers: [{ id: 't1', name: 'Ana Example' }],
    dayChanges: [{ id: 'dc1', teacherId: 't1', date: MONDAY, kind: 'break', usualStart: '12:30', usualEnd: '13:00', start: '13:30', end: '14:00' }]
};

describe('DATA-48 a day change, read and written', () => {
    test('DATA-48 a day change record becomes the rules\' shape; blank times are null', () => {
        const data = toCenterData({
            dayChanges: [
                { Id: 'dc1', Teacher__c: 't1', Date__c: MONDAY, Kind__c: 'Break', Usual_Start_Time__c: '12:30:00.000Z', Usual_End_Time__c: '13:00:00.000Z', Start_Time__c: '13:30:00.000Z', End_Time__c: '14:00:00.000Z' },
                { Id: 'dc2', Teacher__c: 't1', Date__c: MONDAY, Kind__c: 'Planning', Usual_Start_Time__c: '15:00:00.000Z', Usual_End_Time__c: '15:30:00.000Z' }
            ]
        });
        expect(data.dayChanges).toEqual([
            { id: 'dc1', teacherId: 't1', date: MONDAY, kind: 'break', usualStart: '12:30', usualEnd: '13:00', start: '13:30', end: '14:00', switchKey: null },
            { id: 'dc2', teacherId: 't1', date: MONDAY, kind: 'planning', usualStart: '15:00', usualEnd: '15:30', start: null, end: null, switchKey: null }
        ]);
        expect(toCenterData({}).dayChanges).toEqual([]);
    });

    test('DATA-48 R43 what is loaded reaches the plan', () => {
        const data = toCenterData({
            teachers: [{ Id: 't1', Name: 'Ana Example', Active__c: true, Role__c: 'Lead' }],
            usualBlocks: [{ Id: 'b1', Teacher__c: 't1', Kind__c: 'On Shift', Weekday__c: 'Monday', Start_Time__c: '08:00:00.000Z', End_Time__c: '16:00:00.000Z' },
                { Id: 'b2', Teacher__c: 't1', Kind__c: 'Break', Weekday__c: 'Monday', Start_Time__c: '12:30:00.000Z', End_Time__c: '13:00:00.000Z' }],
            dayChanges: [{ Id: 'dc1', Teacher__c: 't1', Date__c: MONDAY, Kind__c: 'Break', Usual_Start_Time__c: '12:30:00.000Z', Usual_End_Time__c: '13:00:00.000Z' }]
        });
        const ana = planDay(data, MONDAY).teachers.find((t) => t.teacherId === 't1');
        expect(ana.segments.some((s) => s.place === 'break')).toBe(false);
    });

    test('DATA-48 a new day change is one create of Kvell Day Change; a skip writes its times blank', () => {
        const record = { teacherId: 't1', date: MONDAY, kind: 'break', usualStart: '12:30', usualEnd: '13:00', start: null, end: null };
        expect(toRecordFields('dayChange', record)).toEqual({
            apiName: 'Kvell_Day_Change__c',
            fields: { Teacher__c: 't1', Date__c: MONDAY, Kind__c: 'Break', Usual_Start_Time__c: '12:30:00.000Z', Usual_End_Time__c: '13:00:00.000Z', Start_Time__c: null, End_Time__c: null }
        });
        expect(toDoorSteps({ type: 'saveRecord', kind: 'dayChange', record }, DATA)).toEqual([expect.objectContaining({ op: 'create', o: 'Kvell_Day_Change__c', name: 'Ana Example\'s break on Mon, Dec 7' })]);
        expect(recordName({ kind: 'dayChange', type: 'removeRecord', id: 'dc1' }, DATA)).toBe('Ana Example\'s break on Mon, Dec 7');
    });
});

describe('TEACH-65 a day change in the history', () => {
    test('TEACH-65 moved, skipped, added and put back, each under Schedules', () => {
        const moved = { type: 'saveRecord', kind: 'dayChange', record: { teacherId: 't1', date: MONDAY, kind: 'break', usualStart: '12:30', usualEnd: '13:00', start: '13:30', end: '14:00' } };
        expect(describeChange(moved, DATA)).toEqual({ label: 'Changed Ana Example\'s break on Mon, Dec 7 only, now 1:30 PM to 2:00 PM', area: 'Schedules', action: 'Added' });
        const skipped = { type: 'saveRecord', kind: 'dayChange', record: { id: 'dc1', start: null, end: null } };
        expect(describeChange(skipped, DATA)).toEqual({ label: 'Skipped Ana Example\'s break on Mon, Dec 7, 12:30 PM to 1:00 PM', area: 'Schedules', action: 'Changed' });
        const added = { type: 'saveRecord', kind: 'dayChange', record: { teacherId: 't1', date: MONDAY, kind: 'planning', start: '15:00', end: '15:30' } };
        expect(describeChange(added, DATA).label).toBe('Added planning time for Ana Example on Mon, Dec 7, 3:00 PM to 3:30 PM');
        expect(describeChange({ type: 'removeRecord', kind: 'dayChange', id: 'dc1' }, DATA)).toEqual({ label: 'Put Ana Example\'s break back to usual on Mon, Dec 7', area: 'Schedules', action: 'Removed' });
    });
});

describe('ACT-83 a cover with the break it skips', () => {
    test('ACT-83 the cover and the skip are one change: the cover step, then the day change, named together', () => {
        const skip = { type: 'saveRecord', kind: 'dayChange', record: { teacherId: 't1', date: MONDAY, kind: 'break', usualStart: '12:30', usualEnd: '13:00', start: null, end: null } };
        const change = { type: 'addCover', cover: { teacherId: 't1', roomId: 'r1', date: MONDAY, start: '12:30', end: '13:00' }, dayChanges: [skip] };
        const steps = toDoorSteps(change, DATA);
        expect(steps.map((s) => [s.op, s.o])).toEqual([['cover', undefined], ['create', 'Kvell_Day_Change__c']]);
        expect(describeChange(change, DATA)).toEqual({ label: 'Added a cover, Ana Example in Infants 3 on Mon, Dec 7, 12:30 PM to 1:00 PM, skipping their break', area: 'Covers', action: 'Added' });
        // A break moved for the cover says where it went.
        const move = { ...skip, record: { ...skip.record, start: '13:30', end: '14:00' } };
        expect(describeChange({ ...change, dayChanges: [move] }, DATA).label).toBe('Added a cover, Ana Example in Infants 3 on Mon, Dec 7, 12:30 PM to 1:00 PM, moving their break to 1:30 PM to 2:00 PM');
        // Without one, as before.
        expect(toDoorSteps({ ...change, dayChanges: undefined }, DATA)).toHaveLength(1);
    });
});

describe('DATA-51 R46 a person\'s hours set for one day, read and written', () => {
    test('DATA-51 the Hours kind and the switch\'s key are read and written; one without a key reads as none', () => {
        const data = toCenterData({
            dayChanges: [
                { Id: 'h1', Teacher__c: 't1', Date__c: MONDAY, Kind__c: 'Hours', Switch_Key__c: 's1', Usual_Start_Time__c: '07:00:00.000Z', Usual_End_Time__c: '15:00:00.000Z', Start_Time__c: '10:00:00.000Z', End_Time__c: '18:00:00.000Z' },
                { Id: 'dc2', Teacher__c: 't1', Date__c: MONDAY, Kind__c: 'Break', Usual_Start_Time__c: '12:30:00.000Z', Usual_End_Time__c: '13:00:00.000Z' }
            ]
        });
        expect(data.dayChanges.map((d) => [d.kind, d.switchKey])).toEqual([['hours', 's1'], ['break', null]]);
        expect(toRecordFields('dayChange', { teacherId: 't1', date: MONDAY, kind: 'hours', switchKey: 's1', usualStart: '07:00', usualEnd: '15:00', start: '10:00', end: '18:00' }).fields)
            .toMatchObject({ Kind__c: 'Hours', Switch_Key__c: 's1', Start_Time__c: '10:00:00.000Z' });
    });
});
