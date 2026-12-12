import { toCenterData, toRecordFields } from 'c/kvellRecords';
import { planDay, coverOptions } from 'c/coverageRules';

// D154: how a usual block repeats, and availability, between Salesforce and the rules. Made-up records.
const MONDAY = '2026-12-07';
const block = (fields) => ({ Teacher__c: 't1', Kind__c: 'Room', Room__c: 'r1', Weekday__c: 'Monday', Start_Time__c: '07:00:00.000Z', End_Time__c: '12:00:00.000Z', ...fields });
function records(usualBlocks) {
    return {
        centers: [{ Id: 'c1', Name: 'Demo', Open_Time__c: '07:00:00.000Z', Close_Time__c: '18:00:00.000Z', Open_Weekdays__c: 'Monday;Tuesday;Wednesday;Thursday;Friday' }],
        ageGroups: [{ Id: 'g1', Name: 'Toddlers', Children_Per_Teacher__c: 4 }],
        rooms: [{ Id: 'r1', Name: 'Toddlers 1', Display_Order__c: 1, Active__c: true, Child_Count__c: 4 }],
        roomAgeGroups: [{ Id: 'x1', Room__c: 'r1', Age_Group__c: 'g1' }],
        teachers: [
            { Id: 't1', Name: 'Ana Example', Role__c: 'Lead', Active__c: true },
            { Id: 't2', Name: 'Sam Standby', Role__c: 'Substitute', Active__c: true }
        ],
        usualBlocks
    };
}

describe('DATA-42 R36 R37 a usual block\'s repeat and availability', () => {
    test('DATA-42 the repeat picklist, first date and chosen dates become the rules\' repeats, firstDate and dates; blank is every week', () => {
        const data = toCenterData(
            records([
                block({ Id: 'b1' }),
                block({ Id: 'b2', Repeats__c: 'Every 2 Weeks', First_Date__c: '2026-12-14' }),
                block({ Id: 'b3', Repeats__c: 'On Chosen Dates', Weekday__c: null, Dates__c: '2026-12-09,2026-12-08' }),
                block({ Id: 'b4', Teacher__c: 't2', Kind__c: 'Available', Room__c: null }),
                block({ Id: 'b5', Repeats__c: 'Every 5 Weeks' })
            ])
        );
        expect(data.usualBlocks.map((b) => [b.id, b.kind, b.weekday, b.repeats, b.firstDate, b.dates])).toEqual([
            ['b1', 'room', 1, 'weekly', null, []],
            ['b2', 'room', 1, 'every2', '2026-12-14', []],
            ['b3', 'room', null, 'dates', null, ['2026-12-09', '2026-12-08']],
            ['b4', 'available', 1, 'weekly', null, []],
            ['b5', 'room', 1, 'Every 5 Weeks', null, []]
        ]);
        // Read by the rules: b2 is on the other week, b3 on its dates only, b5 flagged, b4 places nobody.
        const plan = planDay(data, MONDAY);
        expect(plan.teachers.find((t) => t.teacherId === 't1').segments).toEqual([{ place: 'room', roomId: 'r1', start: '07:00', end: '12:00' }]);
        expect(plan.teachers.find((t) => t.teacherId === 't2').segments).toEqual([]);
        expect(plan.problems.map((p) => [p.kind, p.recordId])).toEqual([['badRepeat', 'b5']]);
        expect(coverOptions(data, MONDAY, 'r1', '13:00', '14:00').find((o) => o.teacherId === 't2').available).toEqual([{ start: '07:00', end: '12:00' }]);
    });

    test('DATA-42 written back by name: the repeat\'s picklist value, the first date, the chosen dates as one list, as written (DATA-2); every week clears them', () => {
        expect(toRecordFields('usualBlock', { kind: 'available', repeats: 'every3', firstDate: '2026-12-14' }).fields).toEqual({ Kind__c: 'Available', Repeats__c: 'Every 3 Weeks', First_Date__c: '2026-12-14' });
        expect(toRecordFields('usualBlock', { weekday: null, repeats: 'dates', dates: ['2026-12-09', '2026-12-08'] }).fields).toEqual({ Weekday__c: null, Repeats__c: 'On Chosen Dates', Dates__c: '2026-12-09,2026-12-08' });
        expect(toRecordFields('usualBlock', { repeats: 'weekly', firstDate: null, dates: [] }).fields).toEqual({ Repeats__c: 'Every Week', First_Date__c: null, Dates__c: null });
    });
});
