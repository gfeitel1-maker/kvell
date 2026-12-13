// The throwaway Chrome's profile is removed after a run; one that can't be (Chrome's helpers still
// writing to it) is left behind and said, never failing the run that used it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, chmodSync, existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { removeProfile } from './browser.mjs';

test('a profile is removed, and says nothing was left', () => {
    const dir = mkdtempSync(join(tmpdir(), 'kvell-profile-'));
    mkdirSync(join(dir, 'Default', 'Network'), { recursive: true });
    writeFileSync(join(dir, 'Default', 'Network', 'Cookies'), 'x');
    assert.equal(removeProfile(dir), '');
    assert.equal(existsSync(dir), false);
});

test('a profile that can\'t be removed is left behind and said, never thrown', () => {
    const dir = mkdtempSync(join(tmpdir(), 'kvell-profile-'));
    const locked = join(dir, 'Default', 'Network');
    mkdirSync(locked, { recursive: true });
    writeFileSync(join(locked, 'Cookies'), 'x');
    chmodSync(locked, 0o555); // its file can't be removed, as when Chrome still holds it
    try {
        let left;
        assert.doesNotThrow(() => {
            left = removeProfile(dir, { retries: 1 });
        });
        assert.match(left, /left/);
    } finally {
        chmodSync(locked, 0o755);
        rmSync(dir, { recursive: true, force: true });
    }
});
