import { toCenterData, toRecordFields, toDoorSteps, describeChange, recordName } from 'c/kvellRecords';

// Special programs (D106) between Salesforce's records and the rules. Every name here is invented.
const RAW = {
    rooms: [{ Id: 'r1', Name: 'Pre-K 1', Active__c: true, Child_Count__c: 10 }],
    ageGroups: [{ Id: 'g1', Name: 'Pre-K', Children_Per_Teacher__c: 10 }],
    teachers: [{ Id: 't1', Name: 'Avery Elmstead' }],
    programs: [
        { Id: 'p1', Name: 'Saturday Family Gym', Active__c: true, Place__c: 'Gym', Start_Time__c: '09:00:00.000Z', End_Time__c: '12:00:00.000Z', Staff_Needed__c: 2 },
        { Id: 'p2', Name: 'After-School Club', Active__c: false, Room__c: 'r1', Start_Time__c: 55800000, End_Time__c: '18:00:00.000Z', Age_Group__c: 'g1', Child_Count__c: 12 }
    ],
    programDays: [
        { Id: 'd1', Program__c: 'p1', Date__c: '2026-12-12', Repeat_Until__c: '2026-12-19', Skipped_Dates__c: '2026-12-19,someday' },
        { Id: 'd2', Program__c: 'p2', Date__c: '2026-12-07', Start_Time__c: '16:00:00.000Z' }
    ],
    covers: [
        { Id: 'v1', Teacher__c: 't1', Program__c: 'p1', Date__c: '2026-12-12', Start_Time__c: '09:00:00.000Z', End_Time__c: '12:00:00.000Z' },
        { Id: 'v2', Teacher__c: 't1', Room__c: 'r1', Date__c: '2026-12-07', Start_Time__c: '09:00:00.000Z', End_Time__c: '10:00:00.000Z' }
    ]
};

describe('special programs to and from Salesforce', () => {
    test('DATA-29 programs and the days they are placed on become the rules\' input, times and repeats translated, odd values passed through', () => {
        const data = toCenterData(RAW);
        expect(data.programs).toEqual([
            { id: 'p1', name: 'Saturday Family Gym', active: true, roomId: null, place: 'Gym', start: '09:00', end: '12:00', ageGroupId: null, childCount: null, staffNeeded: 2 },
            { id: 'p2', name: 'After-School Club', active: false, roomId: 'r1', place: '', start: '15:30', end: '18:00', ageGroupId: 'g1', childCount: 12, staffNeeded: null }
        ]);
        expect(data.programDays).toEqual([
            { id: 'd1', programId: 'p1', date: '2026-12-12', repeatUntil: '2026-12-19', skippedDates: ['2026-12-19', 'someday'], start: null, end: null },
            { id: 'd2', programId: 'p2', date: '2026-12-07', repeatUntil: null, skippedDates: [], start: '16:00', end: null }
        ]);
        expect(toCenterData({})).toMatchObject({ programs: [], programDays: [] });
    });

    test('DATA-30 a program and a program day are written back like any record: only the keys given, blank clearing, days taken off as dates with commas', () => {
        expect(toRecordFields('program', { name: 'Story Hour', roomId: '', place: 'Library', start: '10:00', end: '11:00', ageGroupId: null, childCount: null, staffNeeded: 1, active: true })).toEqual({
            apiName: 'Kvell_Program__c',
            fields: { Name: 'Story Hour', Room__c: null, Place__c: 'Library', Start_Time__c: '10:00:00.000Z', End_Time__c: '11:00:00.000Z', Age_Group__c: null, Child_Count__c: null, Staff_Needed__c: 1, Active__c: true }
        });
        expect(toRecordFields('programDay', { id: 'd1', skippedDates: ['2026-12-19'], start: null })).toEqual({
            apiName: 'Kvell_Program_Day__c',
            fields: { Id: 'd1', Skipped_Dates__c: '2026-12-19', Start_Time__c: null }
        });
        expect(toRecordFields('programDay', { skippedDates: [] }).fields).toEqual({ Skipped_Dates__c: null });
    });

    test('DATA-31 a cover is read with its room or its program, never both made up, and written back with whichever it has', () => {
        const [toProgram, toRoom] = toCenterData(RAW).covers;
        expect(toProgram).toEqual({ id: 'v1', teacherId: 't1', programId: 'p1', date: '2026-12-12', start: '09:00', end: '12:00' });
        expect(toRoom).toEqual({ id: 'v2', teacherId: 't1', roomId: 'r1', date: '2026-12-07', start: '09:00', end: '10:00' });
        expect(toRecordFields('cover', toProgram).fields).toEqual({ Id: 'v1', Teacher__c: 't1', Program__c: 'p1', Date__c: '2026-12-12', Start_Time__c: '09:00:00.000Z', End_Time__c: '12:00:00.000Z' });
    });

    test('ACT-67 a cover chosen for a special program goes to the door naming the program, not a room', () => {
        const cover = { teacherId: 't1', programId: 'p1', date: '2026-12-12', start: '09:00', end: '12:00' };
        expect(toDoorSteps({ type: 'addCover', cover }, toCenterData(RAW))).toEqual([{ op: 'cover', ref: 'cover', teacherId: 't1', programId: 'p1', date: '2026-12-12', start: '09:00', end: '12:00' }]);
        expect(describeChange({ type: 'addCover', cover }, toCenterData(RAW)).label).toBe('Added a cover, Avery Elmstead in Saturday Family Gym on Saturday, December 12, 9:00 AM to 12:00 PM');
    });

    test('HIST-15 a special program and the days it is placed on are named in the history in plain words, in the center\'s words', () => {
        const data = toCenterData(RAW);
        const save = (kind, record) => ({ type: 'saveRecord', kind, record });
        expect(describeChange(save('program', { name: 'Story Hour' }), data)).toEqual({ label: 'Added a special program, Story Hour', area: 'Setup', action: 'Added' });
        expect(describeChange(save('program', { id: 'p1', active: false }), data).label).toBe('Changed Saturday Family Gym');
        expect(describeChange({ type: 'removeRecord', kind: 'program', id: 'p1' }, data)).toEqual({ label: 'Removed Saturday Family Gym', area: 'Setup', action: 'Removed' });
        expect(describeChange(save('programDay', { programId: 'p1', date: '2026-12-26', repeatUntil: '2027-01-09' }), data).label)
            .toBe('Placed Saturday Family Gym on Saturday, December 26, every week until Saturday, January 9');
        expect(describeChange(save('programDay', { programId: 'p2', date: '2026-12-08' }), data).label).toBe('Placed After-School Club on Tuesday, December 8');
        expect(describeChange(save('programDay', { id: 'd1', skippedDates: ['2026-12-19', 'someday', '2026-12-12'] }), data).label).toBe('Took Saturday Family Gym off on Saturday, December 12 only');
        expect(describeChange({ type: 'removeRecord', kind: 'programDay', id: 'd2' }, data).label).toBe('Took After-School Club off on Monday, December 7');
        expect(describeChange(save('programDay', { id: 'd2', start: '15:00' }), data).label).toBe('Changed After-School Club on Monday, December 7');
        const renamed = { ...data, words: { program: 'event' } };
        expect(describeChange(save('program', { name: 'Open House' }), renamed).label).toBe('Added an event, Open House');
        expect(recordName({ type: 'removeRecord', kind: 'programDay', id: 'd2' }, data)).toBe('After-School Club on Monday, December 7');
        expect(recordName({ type: 'removeRecord', kind: 'cover', id: 'v1' }, data)).toBe("Avery Elmstead's cover in Saturday Family Gym");
        expect(toDoorSteps(save('programDay', { programId: 'p1', date: '2026-12-26' }), data)).toEqual([
            { op: 'create', o: 'Kvell_Program_Day__c', ref: 'r0', fields: { Program__c: 'p1', Date__c: '2026-12-26' }, name: 'Saturday Family Gym on Saturday, December 26' }
        ]);
    });
});
