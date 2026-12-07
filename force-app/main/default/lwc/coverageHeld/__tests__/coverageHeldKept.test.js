import { heldDay } from 'c/coverageHeld';
import { smallCenter, MONDAY, TUESDAY } from '../../../../../../preview/testCenters';

// Every plan asked of the rules, to count how often a day is tried.
const tried = [];
jest.mock('c/coverageRules', () => {
    const actual = jest.requireActual('c/coverageRules');
    return {
        ...actual,
        planDay: (data, date) => {
            tried.push(date);
            return actual.planDay(data, date);
        }
    };
});

// Every name here is invented (preview/testCenters).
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
