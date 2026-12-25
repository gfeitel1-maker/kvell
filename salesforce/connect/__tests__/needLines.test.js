// SHOW-810 through the connector. Nothing keeps need lines yet, so one is added to the records as read.
import { KvellSession } from '../session.ts';
import { callTool } from '../tools.ts';
import { fakeOrg, NOW } from './fakeOrg';

jest.mock('c/kvellRecords', () => {
    const real = jest.requireActual('c/kvellRecords');
    return {
        ...real,
        toCenterData: (records) => {
            const data = real.toCenterData(records);
            const needs = [{ name: 'Swim', start: '10:00', end: '10:45', childrenPerPerson: 3 }];
            return { ...data, rooms: data.rooms.map((r) => (r.id === 'r1' ? { ...r, needs } : r)) };
        }
    };
});

test('SHOW-810 one room\'s week, read by an assistant, names the line', async () => {
    const session = new KvellSession(fakeOrg().api, { now: () => NOW });
    const { text } = await callTool(session, 'read_room_week', { room: 'Toddlers 1' });
    expect(text).toContain('Mon, Dec 7: Needs 2, 3 at Swim, open');
});
