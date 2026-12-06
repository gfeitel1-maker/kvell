import { toCenterData, wallClock } from 'c/kvellRecords';
import { planDay } from 'c/coverageRules';

// Made-up records shaped the way the Apex loader returns them. Every name is invented.
const MONDAY = '2026-12-07';
function records() {
    return {
        centers: [{ Id: 'c1', Open_Time__c: '07:00:00.000Z', Close_Time__c: '18:00:00.000Z', Open_Weekdays__c: 'Monday;Tuesday;Wednesday;Thursday;Friday', Time_Zone__c: 'America/New_York', Words__c: '{"room":"classroom"}' }],
        ageGroups: [{ Id: 'g1', Name: 'Toddlers', Children_Per_Teacher__c: 4, Nap_Children_Per_Teacher__c: 8 }],
        rooms: [{ Id: 'r1', Name: 'Toddlers 1', Display_Order__c: 1, Active__c: true, Child_Count__c: 8, Nap_Start__c: '12:30:00.000Z', Nap_End__c: '14:30:00.000Z' }],
        roomAgeGroups: [{ Id: 'x1', Room__c: 'r1', Age_Group__c: 'g1' }],
        dailyCounts: [{ Id: 'd1', Room__c: 'r1', Date__c: MONDAY, Count__c: 6, Source__c: 'Registration' }],
        teachers: [
            { Id: 't1', Name: 'Ana Example', Role__c: 'Lead', Active__c: true },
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
        specialDayRooms: [{ Id: 'y1', Special_Day__c: 's1', Room__c: 'r1' }]
    };
}

describe('Salesforce records to rules input', () => {
    test('DATA-1 names, picklists, times and links become what the rules take', () => {
        const data = toCenterData(records());
        expect(data.center).toEqual({
            openTime: '07:00',
            closeTime: '18:00',
            openWeekdays: [1, 2, 3, 4, 5],
            timeZone: 'America/New_York',
            specialDays: [{ id: 's1', date: MONDAY, label: 'Trip', closed: false, openTime: null, closeTime: '17:00', roomIds: ['r1'] }]
        });
        expect(data.words).toEqual({ room: 'classroom' });
        expect(data.rooms[0]).toEqual({ id: 'r1', name: 'Toddlers 1', displayOrder: 1, active: true, childCount: 8, napStart: '12:30', napEnd: '14:30', ageGroupIds: ['g1'] });
        expect(data.teachers.map((t) => t.role)).toEqual(['lead', 'assistant', 'float']);
        expect(data.usualBlocks.map((b) => [b.kind, b.weekday])).toEqual([['room', 1], ['room', 1], ['onShift', 1], ['break', 1]]);
        expect(data.usualBlocks[1].effectiveFrom).toBe('2026-09-01');
        expect(data.absences[0]).toEqual({ id: 'a1', teacherId: 't1', date: MONDAY, start: null, end: null, reason: 'Sick' });
        expect(data.dailyCounts[0]).toEqual({ id: 'd1', roomId: 'r1', date: MONDAY, count: 6, source: 'Registration' });
    });

    test('DATA-1 records straight from Salesforce plan a day with no problems', () => {
        const plan = planDay(toCenterData(records()), MONDAY);
        expect(plan.problems).toEqual([]);
        expect(plan.rooms[0].hours).toEqual({ open: '07:00', close: '17:00' });
        expect(plan.rooms[0].children).toBe(6);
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

    test('DATA-4 nothing loaded, or several centers: the rules still get a usable shape', () => {
        const empty = toCenterData();
        expect(empty.rooms).toEqual([]);
        expect(empty.center.openWeekdays).toBeUndefined();
        expect(empty.words).toEqual({});
        expect(planDay(empty, MONDAY).rooms).toEqual([]);
        const two = toCenterData({ centers: [{ Id: 'c2', Open_Time__c: '08:00:00.000Z' }, { Id: 'c1', Open_Time__c: '07:00:00.000Z' }, { Id: 'c3' }] });
        expect(two.center.openTime).toBe('07:00');
    });
});
