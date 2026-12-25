/**
 * The erasure's seeded check (core/door/compare/eraseFuzz.mjs) on a few fixed seeds, so every pull request runs it:
 * memoryDoor and the keeper in Rust as built (core/door/kvellDoor.wasm), the Rust one left out only with
 * KVELL_FUZZ_RUST=0. Run with `node --no-warnings --test core/door/eraseFuzz.test.mjs`. Every name is invented.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { eraseFuzz } from './compare/eraseFuzz.mjs';

test('HIST-26 HIST-27 HIST-28 HIST-30 HIST-32 HIST-34 an erasure over made-up centers leaves every record and history entry as its pieces say, says what it knowingly left, and leaves others\' changes undoable', () => {
    const { byKeeper, wrong } = eraseFuzz({ seeds: [1, 2, 3], runs: 60 });
    for (const [keeper, { runs }] of Object.entries(byKeeper)) assert.ok(runs >= 180, `${keeper}: only ${runs} runs were made`);
    assert.deepEqual(wrong.slice(0, 20), [], `${wrong.length} faults`);
});

test('DATA-82 the same over someone with two jobs or three, erased from any of them: the first department as with one job, and nothing of them left at the others', () => {
    for (const jobs of [2, 3]) {
        const { byKeeper, wrong } = eraseFuzz({ seeds: [1, 2, 3], runs: 30, jobs });
        for (const [keeper, { runs }] of Object.entries(byKeeper)) assert.ok(runs >= 90, `${keeper}: only ${runs} runs were made`);
        assert.deepEqual(wrong.slice(0, 20), [], `${wrong.length} faults`);
    }
});
