import { test } from 'node:test';
import assert from 'node:assert/strict';
import { selection } from './editions.mjs';

test('only selected departments appear in owner order with no implicit dependency', () => {
    const ids = ['security', 'camp', 'eclc', 'front-desk'];
    for (let mask = 1; mask < 16; mask++) {
        const chosen = ids.filter((_, i) => mask & (1 << i));
        assert.deepEqual([...selection(chosen).keys()], chosen);
    }
    for (const invalid of [[], ['camp', 'camp'], ['unknown'], ['../camp'], ['eclc', '']]) {
        assert.throws(() => selection(invalid));
    }
});
