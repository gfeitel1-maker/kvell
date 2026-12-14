import { createElement } from 'lwc';
import KvellApp from 'c/kvellApp';
import { smallCenter, MONDAY } from 'kvell-test/testCenters';
import { clearPage } from 'kvell-test/testSupport';

// Every plan asked for, with the data set it was asked from and the plan given back.
const asked = [];
jest.mock('c/kvellRules', () => {
    const actual = jest.requireActual('c/kvellRules');
    return {
        ...actual,
        planDay: (data, date) => {
            const plan = actual.planDay(data, date);
            asked.push({ data, date, plan });
            return plan;
        }
    };
});

// Every planDay question that reaches the rules themselves, by the records' token in the rules: so a
// day's plan counted here is work inside the rules, not a call to the doorway that kept answer met.
// Other questions (a stretch's cover, a stand-in, the next open day) plan their day inside the rules
// too, which ACT-15 allows; they are not counted here.
const mockWorked = [];
jest.mock('c/kvellEngine', () => {
    const real = jest.requireActual('c/kvellEngine');
    const watch = (engine) => ({
        ...engine,
        ask: (question, ...args) => {
            if (question === 'planDay') mockWorked.push({ token: args[0], date: args[1] });
            return engine.ask(question, ...args);
        }
    });
    return { ...real, startEngineNow: (m) => watch(real.startEngineNow(m)), startEngine: async (m) => watch(await real.startEngine(m)) };
});

/** Each date's planDay question reached the rules at most once for each data set held. */
const workedOnce = () => {
    const byToken = new Map();
    for (const { token, date } of mockWorked) {
        if (!byToken.has(token)) byToken.set(token, new Set());
        if (byToken.get(token).has(date)) return false;
        byToken.get(token).add(date);
    }
    return mockWorked.length > 0;
};

const RANGE = { from: '2026-12-01', to: '2027-01-07' };
// Its own strength (four microtasks), not testSupport's flush: a screen inside the app renders after the app does.
const flush = async () => {
    for (let i = 0; i < 4; i++) await Promise.resolve();
};

async function onScreen(screen) {
    const el = createElement('c-kvell-app', { is: KvellApp });
    el.data = { ...smallCenter(), range: RANGE };
    el.today = MONDAY;
    document.body.appendChild(el);
    el.shadowRoot.querySelector('c-kvell-nav').dispatchEvent(new CustomEvent('navigate', { detail: { screen } }));
    await flush();
    return el;
}

/** A reload as the holder sends it: today, then a new data set. Returns what it asked to plan. */
async function reload(el) {
    asked.length = 0;
    mockWorked.length = 0;
    el.today = MONDAY;
    el.data = { ...smallCenter(), range: RANGE };
    await flush();
    return [...asked];
}

/** Each day of one data set has one plan, however many screens asked for it. */
function plannedOnce(calls) {
    const plans = new Map();
    for (const { data, date, plan } of calls) {
        if (!plans.has(data)) plans.set(data, new Map());
        const byDate = plans.get(data);
        if (byDate.has(date) && byDate.get(date) !== plan) return false;
        byDate.set(date, plan);
    }
    return true;
}

const dates = (calls) => [...new Set(calls.map((c) => c.date))].sort();

afterEach(() => {
    clearPage();
});

describe('ACT-15 a reload plans each day at most once, and only the days shown', () => {
    test('the home and the counts beside the screens plan only today, and share its plan', async () => {
        const calls = await reload(await onScreen('home'));
        expect(dates(calls)).toEqual([MONDAY]);
        expect(new Set(calls.map((c) => c.data)).size).toBe(1);
        expect(plannedOnce(calls)).toBe(true);
        expect(workedOnce()).toBe(true);
    });

    test('the grid plans its day once, shared with the counts', async () => {
        const calls = await reload(await onScreen('day'));
        expect(dates(calls)).toEqual([MONDAY]);
        expect(new Set(calls.map((c) => c.data)).size).toBe(1);
        expect(plannedOnce(calls)).toBe(true);
        expect(workedOnce()).toBe(true);
    });

    test('the Teachers view plans its day once, shared with the counts; Calendar (the school year) plans no days', async () => {
        const el = await onScreen('day');
        el.shadowRoot.querySelector('[data-view="teachers"]').click();
        await flush();
        const calls = await reload(el);
        expect(dates(calls)).toEqual([MONDAY]);
        expect(plannedOnce(calls)).toBe(true);
        expect(workedOnce()).toBe(true);
        expect(dates(await reload(await onScreen('calendar')))).toEqual([MONDAY]);
    });

    test('Coverage\'s Week and Month plan the days of the week and month once each', async () => {
        const el = await onScreen('day');
        el.shadowRoot.querySelector('[data-view="month"]').click();
        await flush();
        const calls = await reload(el);
        expect(dates(calls)).toEqual(Array.from({ length: 31 }, (_, i) => `2026-12-${String(i + 1).padStart(2, '0')}`));
        expect(new Set(calls.map((c) => c.data)).size).toBe(1);
        expect(plannedOnce(calls)).toBe(true);
        expect(workedOnce()).toBe(true);
    });

    test('the answer to a save plans nothing again', async () => {
        const el = await onScreen('rooms');
        await reload(el);
        asked.length = 0;
        el.saved = { token: 't1', ok: true, error: null };
        await flush();
        expect(plannedOnce(asked)).toBe(true);
        expect(dates(asked).filter((d) => d !== MONDAY)).toEqual([]);
        expect(workedOnce()).toBe(true);
        // Inside the rules too, only the day shown, and only for the records the save brought.
        expect([...new Set(mockWorked.map((w) => w.date))].filter((d) => d !== MONDAY)).toEqual([]);
    });
});
