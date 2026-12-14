// When the rules refuse a stretch that the connector's own checks let through, the connector refuses
// it in words, as before, and lists nobody: the rules' mockRefusal is never read as "no active teachers".
// The rules are made to refuse here, since the connector's checks catch every mockRefusal today. Every name is invented.
import { KvellSession } from '../session.js';
import { callTool } from '../tools.js';
import { fakeOrg, NOW } from './fakeOrg';

let mockRefusal = null;
jest.mock('c/kvellRules', () => {
    const real = jest.requireActual('c/kvellRules');
    return { ...real, coverFor: (...args) => (mockRefusal ? { refused: mockRefusal, options: [] } : real.coverFor(...args)) };
});

function call(name, args) {
    const org = fakeOrg();
    const session = new KvellSession(org.api, { now: () => NOW });
    return callTool(session, name, args);
}

afterEach(() => {
    mockRefusal = null;
});

describe('R14 R11 API-23 a stretch the rules refuse is refused through the connector, never listed as nobody', () => {
    test.each([
        ['noSuchRoom', 'Toddlers 1 isn\'t an active room, so nobody can cover it.'],
        ['notOnFiveMinutes', 'Use times on 5-minute marks, such as 7:30 or 7:35.'],
        ['endNotAfterStart', 'The end time must be after the start time.'],
        ['notATime', 'Write the times such as 7:30 AM or 2:15 PM.']
    ])('R14 the rules refuse %s: read_cover_options says why', async (kind, words) => {
        mockRefusal = kind;
        const answer = await call('read_cover_options', { room: 'Toddlers 1', date: 'today', start: '13:00', end: '15:00' });
        expect([answer.text, answer.error]).toEqual([words, true]);
    });

    test('R14 assign_cover refuses too, and saves nothing', async () => {
        mockRefusal = 'noSuchRoom';
        const answer = await call('assign_cover', { teacher: 'Ana Example', room: 'Toddlers 1', date: 'today', start: '13:00', end: '15:00' });
        expect([answer.text, answer.error]).toEqual(['Toddlers 1 isn\'t an active room, so nobody can cover it. Nothing was saved.', true]);
    });
});
