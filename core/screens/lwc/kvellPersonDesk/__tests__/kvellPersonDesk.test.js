import { refreshDepartments, personDesk, departmentsOf } from 'c/kvellPersonDesk';

const WORDS = { of: (e) => e.message, isUnknown: (e) => e.lost === true, unknown: 'That may not have saved.' };
const EARLY = '2026-12-07T13:00:00.000Z';
const LATE = '2026-12-07T14:00:00.000Z';
const LATER = '2026-12-07T15:00:00.000Z';
const cards = (location, now = LATE) => ({ location, now, today: '2026-12-07', data: { teachers: [{ id: 'c1', name: 'Ana Example' }, { id: 'c2', name: 'Bo Example' }] } });

/** A desk over calls given by the test, everything it showed, and the last of it. */
function desk(calls = {}) {
    const shown = [];
    const all = {
        jobs: jest.fn(async () => ({ ok: true, now: LATER, jobs: [] })), cards: jest.fn(async (location) => cards(location)),
        change: jest.fn(async () => ({ ok: true })), seen: jest.fn(async () => LATER), again: jest.fn(async () => {}), workOut: jest.fn(async () => {}), ...calls
    };
    const work = personDesk(all, (p) => shown.push(p), WORDS);
    return { work, shown, calls: all, last: () => shown.at(-1) };
}
/** A promise answered when the test says. */
function later() {
    let answer;
    const promise = new Promise((resolve) => (answer = resolve));
    return { promise, answer };
}
/** The two cards side by side, as someone gets there. */
async function compared(calls) {
    const d = desk(calls);
    await d.work({ do: 'jobs', job: 'e1' });
    await d.work({ do: 'cards', job: 'e1', location: 'camp' });
    await d.work({ do: 'compare', job: 'e1', other: 'c1' });
    return d;
}

describe('SHOW-850 the departments a load tells the card of', () => {
    const locations = [{ id: 'early', name: 'Early childhood', removable: true }, { id: 'camp', name: 'Camp' }];
    test('SHOW-850 that there are several departments is told to everyone in a center moved over, their names only to who opens more than one', () => {
        expect(departmentsOf({ location: 'early', locations: locations.slice(0, 1), peopleAndAccess: 'none', severalDepartments: true })).toEqual({ severalDepartments: true });
        expect(departmentsOf({ location: 'early', locations, severalDepartments: true })).toEqual({});
    });

    test('SHOW-850 only in a center moved over, to someone who opens more than one', () => {
        expect(departmentsOf({ location: 'early', locations, peopleAndAccess: 'none' })).toEqual({ severalDepartments: true, departments: { here: 'early', all: [{ id: 'early', name: 'Early childhood' }, { id: 'camp', name: 'Camp' }] } });
        for (const answer of [null, undefined, {}, { location: 'early', locations }, { location: 'early', locations: locations.slice(0, 1), peopleAndAccess: 'all' }, { location: null, locations, peopleAndAccess: 'all' }]) expect(departmentsOf(answer)).toEqual({});
    });
});

describe('SHOW-851 to SHOW-853 one person in several departments: the calls, made one way by every part', () => {
    test('SHOW-852 two cards are shown once both and both people\'s jobs are read again', async () => {
        const d = await compared({ jobs: jest.fn(async (job) => ({ ok: true, now: LATER, jobs: job === 'c1' ? [{ id: 'c1' }, { id: 'f1' }] : [] })) });
        expect(d.last()).toMatchObject({ job: 'e1', reading: false, comparing: { other: 'c1', jobs: [{ id: 'c1' }, { id: 'f1' }] }, other: { location: 'camp', reading: false } });
        expect(d.calls.cards).toHaveBeenCalledTimes(2);
    });

    test('SHOW-852 what is sent names every job either card was said to have, and the oldest moment any of it was read', async () => {
        const d = await compared({
            jobs: jest.fn(async (job) => ({ ok: true, now: LATER, jobs: job === 'c1' ? [{ id: 'c1' }, { id: 'f1' }] : [] })), cards: jest.fn(async (l) => cards(l, EARLY)), seen: jest.fn(async () => LATE)
        });
        const answer = await d.work({ do: 'join', job: 'e1', other: 'c1', keep: 'c1' });
        expect(d.calls.change).toHaveBeenCalledWith({ do: 'join', one: 'e1', other: 'c1', keep: 'c1', jobs: ['e1', 'c1', 'f1'], seen: EARLY });
        expect(answer).toEqual({ did: 'join', ok: true });
        expect(d.calls.again).toHaveBeenCalledTimes(1);
        expect(d.last()).toMatchObject({ comparing: null, other: null, sending: false, answer: { did: 'join', ok: true } });
    });

    test('SHOW-853 a refusal is the door\'s words, the two cards are read again and stay; what taking apart says is passed on', async () => {
        const refused = await compared({ change: jest.fn(async () => ({ ok: false, kind: 'refused', message: 'No, not here.' })) });
        await refused.work({ do: 'join', job: 'e1', other: 'c1', keep: 'e1' });
        expect(refused.last()).toMatchObject({ comparing: { other: 'c1' }, sending: false, answer: { did: 'join', ok: false, message: 'No, not here.' } });
        expect(refused.calls.cards).toHaveBeenCalledTimes(3);

        const apart = desk({ jobs: jest.fn(async () => ({ ok: true, now: LATE, jobs: [{ id: 'e1' }, { id: 'c1' }] })), change: jest.fn(async () => ({ ok: true, said: 'Look at the mobile.' })) });
        await apart.work({ do: 'jobs', job: 'e1' });
        await apart.work({ do: 'apart', job: 'e1' });
        expect(apart.calls.change).toHaveBeenCalledWith({ do: 'apart', job: 'e1', jobs: ['e1', 'c1'], seen: LATE });
        expect(apart.last().answer).toEqual({ did: 'apart', ok: true, said: 'Look at the mobile.' });

        // DATA-81: and which details it can't tell of; none of them is as if it hadn't said.
        for (const [unsure, passed] of [[['name', 'email'], { unsure: ['name', 'email'] }], [[], {}]]) {
            apart.calls.change.mockResolvedValueOnce({ ok: true, said: 'Look at the mobile.', unsure });
            await apart.work({ do: 'apart', job: 'e1' });
            expect(apart.last().answer).toEqual({ did: 'apart', ok: true, said: 'Look at the mobile.', ...passed });
        }
    });

    test('SHOW-853 an answer that never came may have saved, and says so; anything else that failed is said in its words', async () => {
        const lost = desk({ change: jest.fn(async () => { throw Object.assign(new Error('x'), { lost: true }); }) });
        await lost.work({ do: 'jobs', job: 'e1' });
        expect(await lost.work({ do: 'apart', job: 'e1' })).toEqual({ did: 'apart', ok: false, message: 'That may not have saved.' });
        const failed = desk({ jobs: jest.fn(async () => { throw new Error('No answer.'); }) });
        await failed.work({ do: 'jobs', job: 'e1' });
        expect(failed.last()).toMatchObject({ jobs: null, reading: false, error: 'No answer.' });
    });

    test('SHOW-855 after a change that went through, or may have, every department of either is worked out once the records are read again, and they are read once more', async () => {
        const order = [];
        const mine = { jobs: jest.fn(async (job) => ({ ok: true, now: LATER, jobs: job === 'c1' ? [{ id: 'c1', location: 'camp' }, { id: 'f1', location: 'fit' }] : [] })) };
        const d = await compared({ ...mine, workOut: jest.fn(async (l) => Boolean(order.push(['workOut', ...l]))), again: jest.fn(async () => order.push(['again'])) });
        await d.work({ do: 'join', job: 'e1', other: 'c1', keep: 'c1' });
        await Promise.resolve();
        expect(order).toEqual([['again'], ['workOut', 'camp', 'fit'], ['again']]);

        const lost = await compared({ change: jest.fn(async () => { throw Object.assign(new Error('x'), { lost: true }); }) });
        await lost.work({ do: 'join', job: 'e1', other: 'c1', keep: 'c1' });
        expect(lost.calls.workOut).toHaveBeenCalledWith(['camp']);

        const refused = await compared({ change: jest.fn(async () => ({ ok: false, message: 'No.' })) });
        await refused.work({ do: 'join', job: 'e1', other: 'c1', keep: 'c1' });
        expect(refused.calls.workOut).not.toHaveBeenCalled();
    });

    test('SHOW-855 the answer doesn\'t wait for the other departments, and with nothing to keep there the records aren\'t read once more', async () => {
        const slow = later();
        const d = await compared({ workOut: jest.fn(() => slow.promise) });
        expect(await d.work({ do: 'join', job: 'e1', other: 'c1', keep: 'c1' })).toMatchObject({ did: 'join', ok: true });
        expect(d.last().sending).toBe(false);
        slow.answer(false);
        await slow.promise;
        await Promise.resolve();
        expect(d.calls.again).toHaveBeenCalledTimes(1);
    });

    test('SHOW-852 asking for two more cards shows none of the last two while they are read', async () => {
        const d = await compared();
        const slow = later();
        d.calls.cards.mockImplementation(() => slow.promise);
        const asking = d.work({ do: 'compare', job: 'e1', other: 'c2' });
        expect(d.last().comparing).toBeNull();
        slow.answer(cards('camp'));
        await asking;
        expect(d.last().comparing).toMatchObject({ other: 'c2' });
    });

    test('SHOW-851 a department that no longer opens gives none of its cards, nor another\'s in their place', async () => {
        const d = desk({ cards: jest.fn(async () => cards('early')) });
        await d.work({ do: 'cards', job: 'e1', location: 'camp' });
        expect(d.last().other).toEqual({ location: 'camp', reading: false, error: "Kvell couldn't read that. Please choose it again.", data: null, today: null, now: '' });
    });

    test('SHOW-851 an answer about a card no longer open changes nothing, and one change goes at a time', async () => {
        const slow = later();
        const d = desk({ jobs: jest.fn((job) => (job === 'e1' ? slow.promise : Promise.resolve({ ok: true, now: LATE, jobs: [] }))) });
        const first = d.work({ do: 'jobs', job: 'e1' });
        await d.work({ do: 'jobs', job: 'e2' });
        slow.answer({ ok: true, now: LATE, jobs: [{ id: 'e1' }, { id: 'c1' }] });
        await first;
        expect(d.last()).toMatchObject({ job: 'e2', jobs: [] });

        const waiting = later();
        const one = await compared({ change: jest.fn(() => waiting.promise) });
        const joining = one.work({ do: 'join', job: 'e1', other: 'c1', keep: 'e1' });
        await one.work({ do: 'apart', job: 'e1' });
        waiting.answer({ ok: true });
        await joining;
        expect(one.calls.change).toHaveBeenCalledTimes(1);
    });

    test('SHOW-852 whoever was chosen and is gone by now is not shown', async () => {
        const d = desk();
        await d.work({ do: 'cards', job: 'e1', location: 'camp' });
        await d.work({ do: 'compare', job: 'e1', other: 'c9' });
        expect(d.last()).toMatchObject({ comparing: null, error: "Kvell couldn't read that. Please choose it again." });
    });
});

test('A failed department never blocks the next refresh or repeats an uncertain save', async () => {
    const visited = [];
    const refresh = async (id) => {
        visited.push(id);
        if (id === 'first') throw new Error('Unavailable');
        return id === 'second';
    };
    expect(await refreshDepartments(['first', 'second', 'first', 'third'], refresh)).toBe(true);
    expect(visited).toEqual(['first', 'second', 'third']);
    expect(await refreshDepartments(['first'], refresh)).toBe(false);
    expect(await refreshDepartments(['first'], async () => true)).toBe(true);
});
