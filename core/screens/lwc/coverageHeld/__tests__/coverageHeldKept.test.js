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
    const STOPPED = "Kvell's rules stopped working. Reload the page.";

    test.each([
        ['not ready', { notReady: true }],
        ['stopped', { stopped: true }]
    ])('ACT-2 rules %s: heldDay says so for this draw only, remembers nothing, and plans the day once the rules answer', (_, mark) => {
        tried.length = 0;
        const data = smallCenter();
        mockFailing = Object.assign(new Error('the rules'), mark);
        try {
            expect(heldDay(data, MONDAY)).toEqual({ status: 'unworkable', plan: null, stopped: true });
            expect(heldDay(data, MONDAY)).toEqual({ status: 'unworkable', plan: null, stopped: true });
        } finally {
            mockFailing = null;
        }
        expect(heldDay(data, MONDAY).status).toBe('planned');
        expect(tried).toEqual([MONDAY, MONDAY, MONDAY]);
    });

    test('ACT-2 every screen says the rules stopped and to reload, never to check the opening hours', () => {
        const { unworkableText, unworkableShort } = require('c/kvellGrid');
        const { roundUp, atAGlance } = require('c/kvellRoundUp');
        const { dailyPlan } = require('c/kvellPrintDay');
        const { buildWeek } = require('c/kvellTeacherWeek');
        const data = smallCenter();
        mockFailing = Object.assign(new Error('the rules'), { stopped: true });
        try {
            const held = heldDay(data, MONDAY);
            expect([unworkableText('Today', held), unworkableText(undefined, held), unworkableShort(held)]).toEqual([STOPPED, STOPPED, 'Reload page']);
            expect(roundUp({ data, today: MONDAY }).todayNote).toBe(STOPPED);
            expect(atAGlance({ data, today: MONDAY })[0].text).toBe('Reload page');
            expect(dailyPlan(data, MONDAY).note).toBe(STOPPED);
            const week = buildWeek({ data, today: MONDAY, teacherId: data.teachers[0].id, offset: 0 });
            expect(JSON.stringify(week)).toContain(STOPPED);
            expect(JSON.stringify(week)).not.toContain('opening hours');
        } finally {
            mockFailing = null;
        }
        // A day the rules can't plan still says to check the hours.
        const held = heldDay(broken(), MONDAY);
        expect([unworkableText('Today', held), unworkableShort(held)]).toEqual(["Today can't be planned yet. Check the center's opening hours in Setup.", 'Check hours']);
    });
});
