// The save tracker every editing screen uses (HIST-3, D108). Every name here is invented.
import { NO_SAVES, send, settle, waiting, waitingFor, forget, merge, aboutFor, reasonOf, notSavedWords, idsOf, madeBy } from 'c/kvellSaveTracker';

describe('SHOW-134 one save tracker', () => {
    test('each change goes with a token of its own, and only its answer settles it', () => {
        const a = send(NO_SAVES, { type: 'saveRecord', kind: 'room', record: { name: 'Pre-K' } }, { kind: 'room', name: 'Pre-K' }, 'rooms');
        const b = send(a.saves, { type: 'saveRecord', kind: 'ageGroup', record: {} }, { kind: 'ageGroup' }, 'rooms');
        expect(a.change.token).toMatch(/^rooms-\d+$/);
        expect(b.change.token).not.toBe(a.change.token);
        expect(a.change.record.name).toBe('Pre-K');
        expect(waiting(b.saves)).toBe(true);
        expect(waiting(b.saves, { kind: 'room' })).toBe(true);
        expect(waiting(b.saves, (about) => about.kind === 'teacher')).toBe(false);
        expect(waitingFor(b.saves, { kind: 'ageGroup' })).toEqual([{ kind: 'ageGroup' }]);

        const other = settle(b.saves, { token: 'someone-else-1', ok: true });
        expect(other.settled).toBeNull();
        expect(other.saves).toBe(b.saves);
        expect(settle(b.saves, null).settled).toBeNull();
        expect(settle(undefined, { token: 'x' })).toEqual({ saves: NO_SAVES, settled: null });

        const first = settle(b.saves, { token: a.change.token, ok: true, said: 'Saved Pre-K' });
        expect(first.settled).toEqual({ kind: 'room', name: 'Pre-K', token: a.change.token, ok: true, why: '', said: 'Saved Pre-K' });
        expect(waiting(first.saves, { kind: 'room' })).toBe(false);
        const second = settle(first.saves, { token: b.change.token, ok: false, error: 'Name is too long.' });
        expect(second.settled).toMatchObject({ ok: false, why: 'Name is too long', said: null });
        expect(waiting(second.saves)).toBe(false);
    });

    test('forget stops waiting for the saves that match', () => {
        const a = send(NO_SAVES, { type: 'removeRecord' }, { id: 'x' });
        const b = send(a.saves, { type: 'removeRecord' }, { id: 'y' });
        expect(waitingFor(forget(b.saves, { id: 'x' }))).toEqual([{ id: 'y' }]);
        expect(forget(b.saves, () => true)).toBe(NO_SAVES);
        expect(waiting(undefined)).toBe(false);
        expect(waitingFor(undefined)).toEqual([]);
        expect(forget(undefined, {})).toBe(NO_SAVES);
    });

    test('merge waits for both; aboutFor looks without settling', () => {
        const a = send(NO_SAVES, { type: 'saveRecord' }, { id: 'x' });
        const b = send(NO_SAVES, { type: 'saveRecord' }, { id: 'y' });
        const both = merge(a.saves, b.saves);
        expect(waitingFor(both)).toEqual([{ id: 'x' }, { id: 'y' }]);
        expect(aboutFor(both, { token: b.change.token })).toEqual({ id: 'y' });
        expect(aboutFor(both, { token: 'nope' })).toBeNull();
        expect(aboutFor(undefined, null)).toBeNull();
        expect(merge(undefined, undefined)).toBe(NO_SAVES);
    });

    test.each([
        ['Salesforce words lose their stop', 'Child count must be a number.', 'Child count must be a number'],
        ['and an exclamation', 'Nope!', 'Nope'],
        ['blank words', '   ', 'please try again'],
        ['no words', undefined, 'please try again'],
        ['not words', { message: 'x' }, 'please try again']
    ])('reasonOf: %s', (_, error, words) => {
        expect(reasonOf(error)).toBe(words);
    });

    test('notSavedWords names what wasn\'t saved and why', () => {
        expect(notSavedWords('Pre-K', 'Too long.')).toBe("Pre-K wasn't saved: Too long.");
        // An outcome nobody can tell is said alone: never "wasn't saved" in front of "may not have saved".
        expect(notSavedWords('Pre-K', 'That may not have saved. Please check before trying again.')).toBe('That may not have saved. Please check before trying again.');
    });

    test.each([
        ['the new one with the name sent', [{ id: 'r1', name: 'A' }, { id: 'r2', name: 'B' }], (r) => r.name === 'B', 'r2'],
        ['not one known before', [{ id: 'r1', name: 'A' }], (r) => r.name === 'A', null],
        ['any new one with no match given', [{ id: 'r1' }, { id: 'r3' }], undefined, 'r3'],
        ['nothing in an empty list', undefined, undefined, null]
    ])('madeBy finds %s', (_, list, match, id) => {
        const known = idsOf([{ id: 'r1' }]);
        expect(madeBy(list, known, match)?.id ?? null).toBe(id);
    });

    test('idsOf a missing list is empty', () => {
        expect(idsOf(undefined).size).toBe(0);
    });
});
