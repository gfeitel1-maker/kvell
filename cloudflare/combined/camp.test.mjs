// Run with node --test cloudflare/combined/camp.test.mjs from the repository root.
// Test the actual WebAssembly exports including refused commands with no UI present.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const temp = mkdtempSync(join(tmpdir(), 'kvell-camp-'));
function compile() {
    try {
        const path = join(temp, 'camp.wasm');
        execFileSync(
            'rustc',
            [
                '--edition',
                '2024',
                '--crate-type',
                'cdylib',
                '--target',
                'wasm32-unknown-unknown',
                '-C',
                'opt-level=s',
                '-C',
                'strip=symbols',
                'door/examples/camp.rs',
                '-o',
                path,
            ],
            { cwd: 'core/engine' },
        );
        return new WebAssembly.Module(readFileSync(path));
    } finally {
        rmSync(temp, { recursive: true, force: true });
    }
}
const module = compile();
function camp() {
    const { change, camp_read: read } = new WebAssembly.Instance(module).exports;
    assert.equal(change(1), 0);
    assert.equal(change(2), 0);
    return { change, read };
}
test('new jobs stay separate until an owner confirms, even with a candidate ID', () => {
    const { change, read } = camp();
    assert.equal(read(6), 0);
    assert.equal(change(4, 0, 1), 5);
    assert.equal(change(13, 0, 1), 0);
    assert.equal(change(4, 0, 0), 8);
    assert.equal(read(6), 0);
    assert.equal(change(4, 0, 1), 0);
    assert.equal(change(4, 0, 1), 8);
    assert.equal(read(6), 1);
});
test('stale and conflicting assignments leave no record, while removal works', () => {
    const { change, read } = camp();
    change(13, 0, 1);
    change(4, 0, 1);
    assert.equal(change(3, 0, 1, 0), 3);
    assert.equal(change(14, 0, 1), 3);
    assert.equal(read(10), 0);
    change(6);
    assert.equal(change(3, 0, 1, 2), 4);
    assert.equal(change(3, 0, 1, 0), 0);
    change(5);
    assert.equal(change(3, 0, 0, 0), 0);
    assert.equal(read(9, 0, 0), 0);
});
test('resuming recovery requires every link and cannot bypass authorization', () => {
    const { change, read } = camp();
    change(13, 0, 1);
    change(2);
    change(4, 0, 1);
    change(4, 1, 1);
    assert.equal(change(7), 0);
    change(8, 0, 1);
    change(13);
    assert.equal(change(8, 1, 1), 5);
    assert.equal(change(9), 5);
    assert.equal(change(3, 0, 1, 1), 2);
    change(13, 0, 1);
    assert.equal(change(9), 6);
    assert.equal(read(5, 0), 0);
    assert.equal(read(5, 1), 1);
    change(8, 1, 1);
    assert.equal(change(9), 0);
    assert.equal(change(3, 0, 1, 1), 3);
});
test('new work invalidates review and disabling keeps assignments and history', () => {
    const { change, read } = camp();
    assert.equal(change(10), 5);
    change(13, 0, 1);
    assert.equal(change(11), 6);
    change(10);
    change(3, 0, 1, 4);
    assert.equal(change(11), 6);
    change(10);
    assert.equal(change(11), 0);
    assert.equal(change(3, 0, 0, 4), 2);
    assert.equal(change(2), 2);
    assert.equal(read(10), 1);
    assert.equal(read(11, 0, 2), 1);
    change(12);
    assert.equal(read(9, 0, 4), 1);
});

test('whole weeks are atomic and a late summer change invalidates a prior review', () => {
    const { change, read } = camp();
    change(13, 0, 1);
    change(4, 0, 1);
    change(6);
    assert.equal(change(15, 0, 1, 35), 4);
    assert.equal(read(10), 0);
    change(10);
    assert.equal(change(3, 0, 1, 39), 0);
    assert.equal(change(11), 6);
    assert.equal(read(9, 0, 0), 0);
    assert.equal(read(9, 0, 39), 1);
});

test('clearing a day or a week never cancels time off implicitly', () => {
    const { change, read } = camp();
    const off = 0xffffffff;
    assert.equal(change(15, 0, 1, 0), 0);
    assert.equal(change(3, 0, off, 1), 0);
    assert.equal(change(15, 0, 0, 0), 0);
    assert.equal(read(9, 0, 0), 0);
    assert.equal(read(9, 0, 1) >>> 0, off);
    assert.equal(change(3, 0, 0, 1), 7);
    assert.equal(read(9, 0, 1) >>> 0, off);
    assert.equal(change(16, 0, 0, 1), 0);
    assert.equal(read(9, 0, 1), 0);
    assert.notEqual(change(16, 0, 0, 1), 0);
});
test('season availability blocks day and week moves, even after clearing time off', () => {
    const {change, read} = camp();
    assert.equal(change(17, 0, 129), 0);
    assert.equal(read(12,0,0), 1);
    assert.equal(read(12,0,5), 0);
    assert.equal(change(3,0,1,5), 9);
    assert.equal(change(15,0,1,5), 9);
    assert.equal(change(3,0,4294967295,5), 9);
    assert.equal(change(16,0,0,5), 9);
    assert.equal(read(9,0,5), 0);
    assert.equal(change(15,0,1,35), 0);
    assert.equal(read(9,0,39), 1);
    assert.notEqual(change(17,0,1), 0);
    assert.notEqual(change(17,0,256), 0);
});
test('coverage counts only people assigned on that day, with two as baseline and three preferred', () => {
    const {change, read} = camp();
    for(let i=0;i<3;i++) {
        assert.equal(read(13,1,0),i);
        assert.equal(read(14,1,0), i<2 ? 1 : 0);
        assert.equal(change(2,0,1),0);
        assert.equal(change(3,i,1,0),0);
    }
    assert.equal(read(13,1,0),3);
    assert.equal(read(15,1,0),1);
    assert.equal(change(3,0,4294967295,0),0);
    assert.equal(read(15,1,0),0);
    assert.equal(read(14,1,0),0);
    assert.equal(read(13,1,1),0);
});

test('call-out restores the actual day and replacement cannot export a gap', () => {
    const {change,read} = camp();
    change(1);
    change(3,0,2,0);
    change(3,0,0xffffffff,0);
    assert.equal(read(16,0,0),2);
    for(let i=1;i<=3;i++){
        change(2);
        change(3,i,1,0);
    }
    assert.equal(change(19,3,2,0),0);
    assert.notEqual(change(19,2,2,0),0);
    assert.equal(read(13,1,0),2);
    assert.equal(change(18,0,0,0),0);
    assert.equal(read(9,0,0),2);
    assert.equal(read(9,3,1),0);
});

test('stale or conflicting staff do not inflate counts or silently return from leave', () => {
    const { change, read } = camp();
    change(3,0,1,2);
    change(13,0,1);
    change(4,0,1);
    assert.equal(read(13,1,2),0);
    change(3,0,0xffffffff,2);
    assert.equal(change(18,0,0,2),3);
    change(6,0);
    assert.equal(change(18,0,0,2),4);
    assert.equal(read(9,0,2)>>>0,0xffffffff);
    assert.equal(change(16,0,0,2),0);
    assert.equal(read(9,0,2),0);
});
