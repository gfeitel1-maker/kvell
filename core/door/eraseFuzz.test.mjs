/**
 * The erasure's seeded check (core/door/compare/eraseFuzz.mjs) on a few fixed seeds, so every pull request runs it:
 * memoryDoor always, and the keeper in Rust as built (core/door/kvellDoor.wasm) unless KVELL_FUZZ_RUST=0. Run with
 * `node --no-warnings --test core/door/eraseFuzz.test.mjs`. Every name is invented.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { eraseFuzz } from './compare/eraseFuzz.mjs';

test('HIST-26 HIST-27 HIST-28 HIST-30 HIST-32 an erasure over made-up centers changes nothing of anyone else, leaves nothing of the person where it goes, and leaves others\' changes undoable', () => {
    const { made, wrong } = eraseFuzz({ seeds: [1, 2, 3], runs: 60 });
    assert.ok(made >= 180, `only ${made} runs were made`);
    assert.deepEqual(wrong.slice(0, 20), [], `${wrong.length} faults`);
});
