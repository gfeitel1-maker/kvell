import { peopleDesk } from 'c/kvellPeopleDesk';
import { flushTask } from 'kvell-test/testSupport';

const WORDS = { of: (e) => e.message, isUnknown: (e) => e.lost === true, unknown: 'That may not have saved.' };
const PAGE = { ok: true, me: 'dana', day: '2026-12-22', parts: [], positions: [], requests: [], people: [] };

/** A desk over calls given by the test, everything it showed, and the last of it. */
function desk(calls) {
    const shown = [];
    const work = peopleDesk({ page: jest.fn(async () => PAGE), older: jest.fn(), change: jest.fn(async () => ({ ok: true, alone: false, id: null })), finish: jest.fn(async () => ({ ok: true })), find: jest.fn(), jobs: jest.fn(async () => ({ ok: true, now: 'later', jobs: [] })), opensSeveral: () => true, erase: jest.fn(async () => ({ ok: true })), ...calls }, (p) => shown.push(p), WORDS);
    return { work, shown, last: () => shown.at(-1) };
}
/** A promise answered when the test says. */
function later() {
    let answer;
    const promise = new Promise((resolve) => (answer = resolve));
    return { promise, answer };
}

describe('People and access: the calls, made one way by every part', () => {
    test('the page is read; one that is refused says so, and shows nothing from before it', async () => {
        const page = jest.fn(async () => PAGE);
        const d = desk({ page });
        await d.work({ do: 'read' });
        expect(d.shown[0]).toMatchObject({ page: null, reading: true });
        expect(d.last()).toMatchObject({ page: PAGE, reading: false, error: '' });
        page.mockRejectedValueOnce(new Error('Not yours to see.'));
        await d.work({ do: 'read' });
        expect(d.last()).toMatchObject({ page: null, reading: false, error: 'Not yours to see.' });
    });

    test('an answer landing after a newer reading began changes nothing', async () => {
        const slow = later();
        const page = jest.fn().mockReturnValueOnce(slow.promise).mockResolvedValue({ ...PAGE, day: '2026-12-23' });
        const d = desk({ page });
        const first = d.work({ do: 'read' });
        await d.work({ do: 'read' });
        slow.answer(PAGE);
        await first;
        expect(d.last().page.day).toBe('2026-12-23');
    });

    test('a change is answered only once the page is read again, with its token and what the door said', async () => {
        const slow = later();
        const change = jest.fn(async () => ({ ok: true, alone: true, id: 'new-1' }));
        const page = jest.fn(() => slow.promise);
        const d = desk({ change, page });
        const answer = d.work({ do: 'change', token: 7, change: { do: 'withdraw', request: 'r1' } });
        await Promise.resolve();
        await Promise.resolve();
        expect(change).toHaveBeenCalledWith({ do: 'withdraw', request: 'r1' });
        expect(d.last().answer).toBeNull();
        slow.answer(PAGE);
        expect(await answer).toEqual({ token: 7, ok: true, alone: true, id: 'new-1' });
        expect(d.last()).toMatchObject({ page: PAGE, answer: { token: 7, ok: true } });
    });

    test('a change to check first is sent only when what was shown is still so', async () => {
        const page = jest.fn(async () => PAGE);
        const change = jest.fn(async () => ({ ok: true }));
        const d = desk({ page, change });
        const ask = (token, stillSo) => d.work({ do: 'change', token, change: { do: 'remove', user: 'x' }, stillSo });
        const isSo = jest.fn(() => true);
        expect(await ask(1, isSo)).toMatchObject({ ok: true });
        expect(isSo).toHaveBeenCalledWith(PAGE);
        expect(await ask(2, () => false)).toEqual({ token: 2, ok: false, kind: 'changed', message: 'Something changed since you opened this. Please look at it again. Nothing was saved.' });
        page.mockRejectedValue(new Error('Not now.'));
        expect(await ask(3, () => true)).toMatchObject({ ok: false, message: expect.stringMatching(/Nothing was saved\.$/) });
        expect(d.last()).toMatchObject({ page: null, answer: { token: 3 } });
        expect(change).toHaveBeenCalledTimes(1);
    });

    test('a warning waits for a yes: nothing changed, so nothing is read again', async () => {
        const page = jest.fn(async () => PAGE);
        const d = desk({ page, change: async () => ({ ok: false, kind: 'warn', message: 'This leaves one super admin.' }) });
        await d.work({ do: 'change', token: 1, change: { do: 'remove', user: 'x' } });
        expect(page).not.toHaveBeenCalled();
        expect(d.last().answer).toEqual({ token: 1, ok: false, kind: 'warn', message: 'This leaves one super admin.' });
    });

    test('a refusal is said in the door\'s words; a call that was lost, as not known to have saved, and the page read again', async () => {
        const page = jest.fn(async () => PAGE);
        const change = jest.fn().mockResolvedValueOnce({ ok: false, kind: 'changed', message: 'That changed since you looked.' })
            .mockRejectedValueOnce(Object.assign(new Error('Failed to fetch'), { lost: true })).mockRejectedValueOnce(new Error('No.'));
        const d = desk({ page, change });
        const send = (token) => d.work({ do: 'change', token, change: {} });
        expect(await send(1)).toMatchObject({ token: 1, ok: false, kind: 'changed', message: 'That changed since you looked.' });
        expect(await send(2)).toMatchObject({ token: 2, ok: false, message: 'That may not have saved.' });
        expect(await send(3)).toMatchObject({ token: 3, ok: false, message: 'No.' });
        expect(page).toHaveBeenCalledTimes(3);
    });

    test('saved, but the page couldn\'t be read again: both are said', async () => {
        const d = desk({ page: async () => { throw new Error('Try later.'); } });
        await d.work({ do: 'change', token: 1, change: {} });
        expect(d.last()).toMatchObject({ page: null, error: 'Try later.', answer: { ok: true, unread: true } });
    });

    test('older entries go before those held, until there are none; asked for only while there are', async () => {
        const held = { ...PAGE, record: [{ What: 'c' }], salesforce: { from: 2 } };
        const older = jest.fn().mockRejectedValueOnce(new Error('Not now.')).mockResolvedValue({ ok: true, from: 0, record: [{ What: 'a' }, { What: 'b' }] });
        const d = desk({ page: async () => held, older });
        await d.work({ do: 'read' });
        await d.work({ do: 'older' });
        expect(d.last()).toMatchObject({ readingOlder: false, olderError: 'Not now.' });
        await d.work({ do: 'older' });
        expect(older).toHaveBeenCalledWith(2);
        expect(d.last().page).toMatchObject({ record: [{ What: 'a' }, { What: 'b' }, { What: 'c' }], salesforce: { from: 0 } });
        await d.work({ do: 'older' });
        expect(older).toHaveBeenCalledTimes(2);
    });

    test('what a removal left is tried again for one person, or everyone checked', async () => {
        const finish = jest.fn(async () => ({ ok: true }));
        const d = desk({ finish });
        await d.work({ do: 'finish', token: 1, user: 'gus' });
        await d.work({ do: 'finish', token: 2 });
        expect(finish.mock.calls).toEqual([['gus'], [null]]);
        expect(d.last().answer).toEqual({ token: 2, ok: true });
    });

    test('someone is found by a whole name, the last one looked for, until they are erased or have changed', async () => {
        const slow = later();
        const one = { ok: true, now: 'then', found: 'one', id: 't1', name: 'Ana Example' };
        const find = jest.fn().mockReturnValueOnce(slow.promise).mockResolvedValue(one);
        const erase = jest.fn().mockResolvedValueOnce({ ok: false, kind: 'refused', message: 'Not yet.' }).mockResolvedValueOnce({ ok: false, kind: 'changed', message: 'Find them again.' }).mockResolvedValue({ ok: true, said: 'Erased.' });
        const page = jest.fn(async () => PAGE);
        const d = desk({ find, erase, page });
        const first = d.work({ do: 'find', name: 'Kim', number: null });
        expect(d.last()).toMatchObject({ finding: true, found: null });
        await d.work({ do: 'find', name: 'Ana Example', number: '41' });
        slow.answer({ ok: true, now: 'before', found: 'none' });
        await first;
        expect(find).toHaveBeenLastCalledWith('Ana Example', '41');
        expect(d.last()).toMatchObject({ finding: false, found: { ...one, jobs: [] } });
        const change = { erase: 't1', name: 'Ana Example', seen: 'then', elsewhere: true };
        const send = (token) => d.work({ do: 'erase', token, change });
        expect(await send(1)).toMatchObject({ ok: false, message: 'Not yet.' });
        expect(erase).toHaveBeenCalledWith(change);
        await flushTask();
        expect(find).toHaveBeenLastCalledWith('Ana Example', '41'); // looked for again
        expect(find).toHaveBeenCalledTimes(3);
        expect(d.last()).toMatchObject({ found: one, answer: { message: 'Not yet.' } });
        await send(2);
        expect(d.last()).toMatchObject({ found: null, answer: { kind: 'changed' } });
        await d.work({ do: 'find', name: 'Ana Example', number: null });
        expect(await send(3)).toEqual({ token: 3, ok: true, said: 'Erased.' });
        expect(d.last().found).toBeNull();
        expect(page).toHaveBeenCalledTimes(3);
        find.mockRejectedValueOnce(new Error('Only a super admin.'));
        await d.work({ do: 'find', name: 'Ana Example', number: null });
        expect(d.last()).toMatchObject({ finding: false, found: null, findError: 'Only a super admin.' });
    });

    test('DATA-82 someone found comes with the jobs the door gives of them, as of when they were found; after a refusal both are read again', async () => {
        const two = [{ id: 't1', location: 'early' }, { id: 'c1', location: 'camp' }];
        const find = jest.fn().mockResolvedValueOnce({ ok: true, now: 'first', found: 'one', id: 't1', name: 'Ana Example' }).mockResolvedValue({ ok: true, now: 'second', found: 'one', id: 't1', name: 'Ana Example' });
        const jobs = jest.fn().mockResolvedValueOnce({ ok: true, now: 'after', jobs: two }).mockResolvedValue({ ok: true, now: 'after', jobs: [] });
        const erase = jest.fn(async () => ({ ok: false, kind: 'refused', message: 'Not yet.' }));
        const d = desk({ find, jobs, erase });
        await d.work({ do: 'find', name: 'Ana Example', number: null });
        expect(d.last().found).toEqual({ ok: true, now: 'first', found: 'one', id: 't1', name: 'Ana Example', jobs: two });
        const send = async () => {
            await d.work({ do: 'erase', token: 1, change: { erase: 't1', name: 'Ana Example', seen: 'first', elsewhere: true, jobs: ['t1', 'c1'] } });
            await flushTask();
        };
        await send();
        expect(d.last().found).toMatchObject({ now: 'second', jobs: [] });
        // Someone else has the name by then, or nobody can be looked for: nobody is found.
        find.mockResolvedValueOnce({ ok: true, now: 'third', found: 'one', id: 't2', name: 'Ana Example' });
        await send();
        expect(d.last()).toMatchObject({ found: null, answer: { message: 'Not yet.' } });
        find.mockRejectedValueOnce(new Error('No answer.'));
        await send();
        expect(d.last()).toMatchObject({ found: null, answer: { message: 'Not yet.' } });
    });

    test('DATA-82 a refusal is said before they are looked for again, and whoever was found stays, still being looked for, until then', async () => {
        const one = { ok: true, now: 'first', found: 'one', id: 't1', name: 'Ana Example' };
        const slow = later();
        const find = jest.fn().mockResolvedValueOnce(one).mockReturnValueOnce(slow.promise);
        const d = desk({ find, erase: async () => ({ ok: false, kind: 'refused', message: 'Not yet.' }) });
        await d.work({ do: 'find', name: 'Ana Example', number: null });
        expect(await d.work({ do: 'erase', token: 1, change: { erase: 't1' } })).toMatchObject({ ok: false, message: 'Not yet.' });
        expect(d.last()).toMatchObject({ finding: true, found: { now: 'first' }, answer: { token: 1, message: 'Not yet.' } });
        slow.answer({ ...one, now: 'second' });
        await flushTask();
        expect(d.last()).toMatchObject({ finding: false, found: { now: 'second' }, answer: { message: 'Not yet.' } });
    });

    test('DATA-82 whoever doesn\'t open several departments has no jobs asked for, so Find works though that can\'t be answered', async () => {
        const jobs = jest.fn(async () => { throw new Error('No answer.'); });
        const one = { ok: true, now: 'first', found: 'one', id: 't1', name: 'Ana Example' };
        const d = desk({ find: async () => one, jobs, opensSeveral: () => false });
        await d.work({ do: 'find', name: 'Ana Example', number: null });
        expect(d.last()).toMatchObject({ finding: false, found: one, findError: '' });
        expect(jobs).not.toHaveBeenCalled();
    });

    test('DATA-82 when their jobs can\'t be read, nobody is found to erase, and it says why', async () => {
        const d = desk({ find: jest.fn(async () => ({ ok: true, now: 'first', found: 'one', id: 't1', name: 'Ana Example' })), jobs: jest.fn(async () => { throw new Error('No answer.'); }) });
        await d.work({ do: 'find', name: 'Ana Example', number: null });
        expect(d.last()).toMatchObject({ finding: false, found: null, findError: 'No answer.' });
    });
});
