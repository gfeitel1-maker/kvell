// Covering special programs (D106) through the connector, with Salesforce stood in for (fakeOrg). Every name here is invented.
import { KvellSession } from '../session.js';
import { callTool } from '../tools.js';
import { fakeOrg, centerRecords, NOW } from './fakeOrg';

function setup(covers = []) {
    const records = centerRecords();
    records.programs = [
        { Id: 'p-gym', Name: 'Saturday Family Gym', Active__c: true, Place__c: 'Gym', Start_Time__c: '09:00:00.000Z', End_Time__c: '12:00:00.000Z', Staff_Needed__c: 2 },
        { Id: 'p-old', Name: 'Old Club', Active__c: false, Place__c: 'Hall', Start_Time__c: '09:00:00.000Z', End_Time__c: '12:00:00.000Z', Staff_Needed__c: 1 }
    ];
    records.programDays = [
        { Id: 'pd-gym', Program__c: 'p-gym', Date__c: '2026-12-12', Repeat_Until__c: '2026-12-19' },
        { Id: 'pd-old', Program__c: 'p-old', Date__c: '2026-12-12' }
    ];
    records.covers = covers;
    const org = fakeOrg(records);
    const session = new KvellSession(org.api, { now: () => NOW });
    return { org, call: (name, args) => callTool(session, name, args) };
}

const anaInGym = { Id: 'v2', Teacher__c: 't-ana', Program__c: 'p-gym', Date__c: '2026-12-12', Start_Time__c: '09:00:00.000Z', End_Time__c: '10:00:00.000Z' };

describe('covering special programs through the connector', () => {
    test('API-22 reading a closed day with a special program running gives the programs needing a look, not "Nobody is planned in" alone', async () => {
        const { call } = setup([anaInGym]);
        const saturday = (await call('read_day', { date: '2026-12-12' })).text;
        expect(saturday).toContain("Saturday, December 12 is a closed day. The center doesn't open on Saturdays. Only the special programs below run; nobody else is planned in.");
        expect(saturday).toContain('Special programs needing a look · 1 special program\n- Saturday Family Gym: up to 2 under, 9:00 AM to 12:00 PM');
        expect(saturday).not.toContain('Nobody is planned in.');
        const sunday = (await call('read_day', { date: '2026-12-13' })).text;
        expect(sunday).toContain('Nobody is planned in.');
    });

    test('API-23 who could cover and assigning a cover take a special program by name, saved naming the program; not running or inactive is refused', async () => {
        const { org, call } = setup();
        const options = (await call('read_cover_options', { room: 'saturday family gym', date: '2026-12-12', start: '09:00', end: '12:00' })).text;
        expect(options).toContain('Who could cover Saturday Family Gym, 9:00 AM to 12:00 PM, grouped by where they are then, alphabetically within each group:');
        const answer = await call('assign_cover', { teacher: 'Cara Float', room: 'Saturday Family Gym', date: '2026-12-12', start: '09:00', end: '12:00' });
        expect(answer.error).toBeUndefined();
        expect(answer.text).toContain('Cara Float is now covering Saturday Family Gym, 9:00 AM to 12:00 PM.');
        const step = org.posts()[0].change.steps[0];
        expect(step).toMatchObject({ op: 'cover', teacherId: 't-cara', programId: 'p-gym', date: '2026-12-12' });
        expect(step.roomId).toBeUndefined();
        expect(answer.text).toContain('A message to Cara Float is waiting in To send.');

        expect((await call('assign_cover', { teacher: 'Cara Float', room: 'Saturday Family Gym', date: '2026-12-08', start: '09:00', end: '10:00' })).text)
            .toBe("Saturday Family Gym doesn't run on Tue, Dec 8, so nobody can cover it then. Nothing was saved.");
        expect((await call('assign_cover', { teacher: 'Cara Float', room: 'Old Club', date: '2026-12-12', start: '09:00', end: '10:00' })).text)
            .toBe("Old Club isn't an active special program, so nobody can cover it. Nothing was saved.");
        expect((await call('read_cover_options', { room: 'Gym', date: '2026-12-12', start: '09:00', end: '10:00' })).text)
            .toBe('No room or special program is called "Gym" in Kvell. The rooms are: Infants 3, Old Room, Toddlers 1. The special programs are: Old Club, Saturday Family Gym.');
        // Only the one cover (and its drafted message) went to Salesforce.
        expect(org.posts().map((p) => p.change.area)).toEqual(['Covers', 'Messages']);
    });

    test('API-24 removing a cover finds one in a special program by the program\'s name', async () => {
        const { org, call } = setup([anaInGym]);
        expect((await call('remove_cover', { teacher: 'Ana Example', room: 'Toddlers 1', date: '2026-12-12' })).text).toContain("Ana Example isn't covering Toddlers 1 on Sat, Dec 12. That day's covers: Ana Example in Saturday Family Gym, 9:00 AM to 10:00 AM.");
        const answer = await call('remove_cover', { teacher: 'Ana Example', room: 'Saturday Family Gym', date: '2026-12-12' });
        expect(answer.error).toBeUndefined();
        expect(org.posts()[0].change.steps.some((s) => s.op === 'delete' && s.id === 'v2')).toBe(true);
    });
});
