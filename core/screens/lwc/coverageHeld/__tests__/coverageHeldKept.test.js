import { heldDay } from 'c/coverageHeld';
import { smallCenter, MONDAY, TUESDAY } from 'kvell-test/testCenters';

// Every plan asked through the rules' doorway, to count how often a day is tried.
const tried = [];
// What planDay throws instead of answering, when a test sets it: the rules not ready, or stopped.
let mockFailing = null;
jest.mock('c/kvellRules', () => {
    const actual = jest.requireActual('c/kvellRules');
    return {
        ...actual,
        planDay: (data, date) => {
            tried.push(date);
            if (mockFailing) throw mockFailing;
            return actual.planDay(data, date);
        }
    };
});

// Every name here is invented (core/preview/testCenters).
const broken = () => {
    const data = smallCenter();
    return { ...data, center: { ...data.center, openTime: 'early' } };
};

describe('ACT-2 ACT-15 a day the rules can not plan is tried once per records', () => {
    test('ACT-2 ACT-15 asking again for the same records and date does not plan it again; new records or another date do', () => {
        tried.length = 0;
        const data = broken();
        for (let i = 0; i < 5; i++) expect(heldDay(data, MONDAY).status).toBe('unworkable');
        expect(tried).toEqual([MONDAY]);
        heldDay(data, TUESDAY);
        expect(tried).toEqual([MONDAY, TUESDAY]);
        // A reload is a new data set: tried again, since its hours may have been fixed.
        const fixed = smallCenter();
        expect(heldDay(fixed, MONDAY).status).toBe('planned');
        expect(heldDay(broken(), MONDAY).status).toBe('unworkable');
        expect(tried).toEqual([MONDAY, TUESDAY, MONDAY, MONDAY]);
    });
});

describe('ACT-2 the rules not ready, or stopped by a failure of their own, never make a day unworkable', () => {
    test.each([
        ['not ready', { notReady: true }],
        ['stopped', { stopped: true }]
    ])('ACT-2 rules %s: heldDay throws, remembers nothing, and plans the day once the rules answer', (_, mark) => {
        tried.length = 0;
        const data = smallCenter();
        mockFailing = Object.assign(new Error('the rules'), mark);
        try {
            expect(() => heldDay(data, MONDAY)).toThrow('the rules');
            expect(() => heldDay(data, MONDAY)).toThrow('the rules');
        } finally {
            mockFailing = null;
        }
        expect(heldDay(data, MONDAY).status).toBe('planned');
        expect(tried).toEqual([MONDAY, MONDAY, MONDAY]);
    });
});
