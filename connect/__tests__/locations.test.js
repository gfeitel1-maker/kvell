// The connector with several locations (D119, D126). Every name here is invented.
import { KvellSession } from '../session.js';
import { TOOLS, callTool } from '../tools.js';
import { centerRecords, fakeOrg, NOW } from './fakeOrg';

/** The connector's invented center, and a second with a room and a teacher of the same names. */
function twoLocations() {
    const records = centerRecords();
    for (const list of ['ageGroups', 'rooms', 'teachers', 'requests']) for (const r of records[list]) r.Center__c = 'c1';
    records.centers.push({ ...records.centers[0], Id: 'c2', Name: 'Birch Test Center' });
    records.ageGroups.push({ Id: 'g9', Center__c: 'c2', Name: 'Toddlers', Children_Per_Teacher__c: 5 });
    records.rooms.push({ Id: 'r9', Center__c: 'c2', Name: 'Infants 3', Active__c: true, Child_Count__c: 5 });
    records.roomAgeGroups.push({ Id: 'l9', Room__c: 'r9', Age_Group__c: 'g9' });
    records.teachers.push({ Id: 't-9', Center__c: 'c2', Name: 'Cara Float', Role__c: 'Float', Active__c: true, Email__c: 'cara@center.test' });
    records.usualBlocks.push({ Id: 'b-9', Teacher__c: 't-9', Kind__c: 'On Shift', Weekday__c: 'Monday', Start_Time__c: '07:00:00.000Z', End_Time__c: '18:00:00.000Z' });
    const org = fakeOrg(records);
    const session = new KvellSession(org.api, { now: () => NOW });
    return { org, call: (name, args, ctx) => callTool(session, name, args, ctx) };
}

const LISTED = 'The locations are: Birch Test Center, Maple Test Center. Nothing was done.';

describe('API-26 API-27 a location is named, never guessed', () => {
    test('every tool takes one', () => {
        for (const tool of TOOLS) expect([tool.name, Object.keys(tool.params ?? tool.inputSchema?.properties ?? {}).includes('location')]).toEqual([tool.name, true]);
    });

    test('none named, or one Kvell doesn\'t have: refused in words that list them, with nothing changed', async () => {
        const { org, call } = twoLocations();
        const args = { teacher: 'Cara Float', room: 'Infants 3', date: 'today', start: '09:00', end: '10:00' };
        expect(await call('read_day', {})).toEqual({ text: `Kvell holds more than one location, so say which one. ${LISTED}`, error: true });
        expect(await call('assign_cover', args)).toMatchObject({ text: `Kvell holds more than one location, so say which one. ${LISTED}` });
        expect(await call('assign_cover', { ...args, location: 'Cedar' })).toMatchObject({ text: `No location is called "Cedar" in Kvell. ${LISTED}` });
        expect(org.door.history).toEqual([]);
        expect(org.door.records.covers).toEqual([]);
    });

    test('a change is made at the location named, with its own teacher and room, and the next call starts again', async () => {
        const { org, call } = twoLocations();
        expect((await call('read_day', { location: 'maple test center' })).text).toContain('Maple Test Center · ');
        const args = { teacher: 'Cara Float', room: 'Infants 3', date: 'today', start: '09:00', end: '10:00', location: 'Birch Test Center' };
        expect((await call('read_day', { location: 'Birch Test Center' })).text).toContain('Birch Test Center · ');
        const answer = await call('assign_cover', args);
        expect(answer.error).toBeUndefined();
        expect(org.door.records.covers).toEqual([expect.objectContaining({ Teacher__c: 't-9', Room__c: 'r9' })]);
        expect(org.door.history.map((e) => e.location)).toEqual(expect.arrayContaining(['c2']));
        expect(org.door.history.some((e) => e.location === 'c1')).toBe(false);
        expect((await call('read_history', { location: 'Maple Test Center' })).text).not.toContain('Cara Float');
        expect((await call('read_day', {})).error).toBe(true);
    });
});
