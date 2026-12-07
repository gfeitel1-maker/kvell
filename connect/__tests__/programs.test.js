// Special programs (D106) through the connector, with Salesforce stood in for (fakeOrg). Every name here is invented.
import { KvellSession } from '../session.js';
import { callTool } from '../tools.js';
import { fakeOrg, centerRecords, NOW } from './fakeOrg';

function setup() {
    const records = centerRecords();
    records.programs = [
        { Id: 'p-gym', Name: 'Saturday Family Gym', Active__c: true, Place__c: 'Gym', Start_Time__c: '09:00:00.000Z', End_Time__c: '12:00:00.000Z', Staff_Needed__c: 2 },
        { Id: 'p-club', Name: 'After-School Club', Active__c: true, Room__c: 'r1', Start_Time__c: '15:30:00.000Z', End_Time__c: '18:00:00.000Z', Age_Group__c: 'g1', Child_Count__c: 6 }
    ];
    records.programDays = [
        { Id: 'pd-gym', Program__c: 'p-gym', Date__c: '2026-12-12', Repeat_Until__c: '2026-12-19' },
        { Id: 'pd-club', Program__c: 'p-club', Date__c: '2026-12-07' }
    ];
    records.covers = [
        { Id: 'v1', Teacher__c: 't-cara', Program__c: 'p-club', Date__c: '2026-12-07', Start_Time__c: '15:30:00.000Z', End_Time__c: '18:00:00.000Z' },
        { Id: 'v2', Teacher__c: 't-ana', Program__c: 'p-gym', Date__c: '2026-12-12', Start_Time__c: '09:00:00.000Z', End_Time__c: '12:00:00.000Z' }
    ];
    const org = fakeOrg(records);
    const session = new KvellSession(org.api, { now: () => NOW });
    return { call: (name, args) => callTool(session, name, args) };
}

describe('special programs through the connector', () => {
    test('API-20 the connector reads special programs and their days, and names a program wherever it names a room', async () => {
        const { call } = setup();
        const day = (await call('read_day', {})).text;
        expect(day).toContain('- Cara Float covering After-School Club, 3:30 PM to 6:00 PM');
        const week = (await call('read_teacher_week', { teacher: 'Cara Float' })).text;
        expect(week).toContain('Covering After-School Club 3:30 PM to 6:00 PM');
        const options = (await call('read_cover_options', { date: '2026-12-07', room: 'Toddlers 1', start: '16:00', end: '17:00' })).text;
        expect(options).toContain('Cara Float: Covering After-School Club, 4:00 PM to 5:00 PM');
        expect(`${day}${week}${options}`).not.toContain('(no name)');
        // R30: on a closed day a program runs, the teacher covering it is said there, not "Closed".
        const anaWeek = (await call('read_teacher_week', { teacher: 'Ana Example', date: '2026-12-12' })).text;
        expect(anaWeek).toContain('Sat, Dec 12: Covering Saturday Family Gym 9:00 AM to 12:00 PM');
        expect(anaWeek).toContain('Sun, Dec 13: Closed');
    });

    test('API-21 reading a day lists the special programs running, each in one line, on a closed day too', async () => {
        const { call } = setup();
        const monday = (await call('read_day', {})).text;
        expect(monday).toContain('Special programs running\n- After-School Club · Toddlers 1 · 3:30 PM to 6:00 PM · Toddlers, 6 children');
        const saturday = (await call('read_day', { date: '2026-12-12' })).text;
        expect(saturday).toContain('Saturday, December 12 is a closed day.');
        expect(saturday).toContain('Special programs running\n- Saturday Family Gym · Gym · 9:00 AM to 12:00 PM · needs 2');
        expect(saturday).toContain('- Ana Example covering Saturday Family Gym, 9:00 AM to 12:00 PM');
        const tuesday = (await call('read_day', { date: '2026-12-08' })).text;
        expect(tuesday).not.toContain('Special programs running');
    });

    test('API-23 reading a room\'s week takes a special program by its name: the days it runs, who covers it, and "Not running" otherwise', async () => {
        const { call } = setup();
        const week = (await call('read_room_week', { room: 'saturday family gym', date: '2026-12-12' })).text;
        expect(week).toContain("Saturday Family Gym's week");
        expect(week).toContain('- Mon, Dec 7: Not running');
        expect(week).toContain('- Sat, Dec 12: Needs 2, runs 9:00 AM to 12:00 PM. 1 of 2 (1 under), 9:00 AM to 12:00 PM. Ana Example covering 9:00 AM to 12:00 PM.');
        expect(week).toContain('This is the special program as Kvell');
    });
});
