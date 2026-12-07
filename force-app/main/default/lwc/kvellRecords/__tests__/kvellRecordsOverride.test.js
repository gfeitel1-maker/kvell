import { toCenterData, toDoorSteps, toRecordFields } from 'c/kvellRecords';
import { describeChange, recordName } from 'c/kvellChangeWords';
import { planDay } from 'c/coverageRules';

// Invented records: a room marked fine on Monday by Dana (D92).
const MONDAY = '2026-12-07';
const DATA = {
    center: { specialDays: [] },
    words: { room: 'classroom' },
    rooms: [{ id: 'r1', name: 'Infants 3' }],
    teachers: [],
    overrides: [{ id: 'o1', roomId: 'r1', date: MONDAY, start: '09:00', end: '10:15', note: 'Field trip', by: 'Dana' }]
};

describe('ACT-63 the rooms marked fine arrive with who marked them', () => {
    test('ACT-63 an override record becomes the rules\' shape, by first name, else full name', () => {
        const data = toCenterData({
            overrides: [
                { Id: 'o1', Room__c: 'r1', Date__c: MONDAY, Start_Time__c: '09:00:00.000Z', End_Time__c: '10:15:00.000Z', Note__c: 'Field trip', CreatedById: 'u1', CreatedDate: '2026-12-07T13:00:00.000Z', CreatedBy: { FirstName: 'Dana', Name: 'Dana Example' } },
                { Id: 'o2', Room__c: 'r1', Date__c: MONDAY, Start_Time__c: '13:00:00.000Z', End_Time__c: '14:00:00.000Z', CreatedBy: { Name: 'Jordan Example' } },
                { Id: 'o3', Room__c: 'r1', Date__c: MONDAY, Start_Time__c: '15:00:00.000Z', End_Time__c: '15:30:00.000Z' }
            ]
        });
        expect(data.overrides).toEqual([
            { id: 'o1', roomId: 'r1', date: MONDAY, start: '09:00', end: '10:15', note: 'Field trip', by: 'Dana', byId: 'u1', at: '2026-12-07T13:00:00.000Z' },
            { id: 'o2', roomId: 'r1', date: MONDAY, start: '13:00', end: '14:00', note: '', by: 'Jordan Example', byId: null, at: null },
            { id: 'o3', roomId: 'r1', date: MONDAY, start: '15:00', end: '15:30', note: '', by: '', byId: null, at: null }
        ]);
        expect(toCenterData({}).overrides).toEqual([]);
    });

    test('ACT-63 what is loaded reaches the plan', () => {
        const data = toCenterData({
            rooms: [{ Id: 'r1', Name: 'Infants 3', Active__c: true, Child_Count__c: 6 }],
            overrides: [{ Id: 'o1', Room__c: 'r1', Date__c: MONDAY, Start_Time__c: '09:00:00.000Z', End_Time__c: '10:15:00.000Z', CreatedBy: { FirstName: 'Dana' } }]
        });
        expect(planDay(data, MONDAY).rooms[0].overrides).toEqual([{ overrideId: 'o1', start: '09:00', end: '10:15', until: '10:15', by: 'Dana', note: '' }]);
    });
});

describe('ACT-60 ACT-61 marking a room fine, and removing the mark, through the door', () => {
    test('ACT-60 a new mark is one create of Kvell Override with its fields; who and when are left to Salesforce', () => {
        const record = { roomId: 'r1', date: MONDAY, start: '09:00', end: '10:15', note: 'Field trip', by: 'Dana' };
        expect(toRecordFields('override', record)).toEqual({
            apiName: 'Kvell_Override__c',
            fields: { Room__c: 'r1', Date__c: MONDAY, Start_Time__c: '09:00:00.000Z', End_Time__c: '10:15:00.000Z', Note__c: 'Field trip' }
        });
        expect(toDoorSteps({ type: 'saveRecord', kind: 'override', record }, DATA)).toEqual([{
            op: 'create', o: 'Kvell_Override__c', ref: 'r0', name: 'the fine mark on Infants 3',
            fields: { Room__c: 'r1', Date__c: MONDAY, Start_Time__c: '09:00:00.000Z', End_Time__c: '10:15:00.000Z', Note__c: 'Field trip' }
        }]);
    });

    test('ACT-60 the history names the room, the day and the times, under Rooms', () => {
        const change = { type: 'saveRecord', kind: 'override', record: { roomId: 'r1', date: MONDAY, start: '09:00', end: '10:15', note: '' } };
        expect(describeChange(change, DATA)).toEqual({ label: 'Marked Infants 3 fine on Monday, December 7, 9:00 AM to 10:15 AM: fewer children', area: 'Rooms', action: 'Added' });
    });

    test('ACT-61 removing a mark is one delete, named for a refusal and for the history', () => {
        const change = { type: 'removeRecord', kind: 'override', id: 'o1' };
        expect(toDoorSteps(change, DATA)).toEqual([{ op: 'delete', o: 'Kvell_Override__c', id: 'o1', name: 'the fine mark on Infants 3' }]);
        expect(recordName(change, DATA)).toBe('the fine mark on Infants 3');
        expect(describeChange(change, DATA)).toEqual({ label: 'Removed the fine mark on Infants 3 on Monday, December 7, 9:00 AM to 10:15 AM', area: 'Rooms', action: 'Removed' });
    });
});
