// The connector and the demo loader start in plain Node, finding the screens' code through hooks.mjs
// (Jest finds it its own way, so only this test would notice a wrong path). Run:
// node --no-warnings --test salesforce/connect/hooks.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { resolve, load, screenFile } from './hooks.mjs';

registerHooks({ resolve, load });

test('the connector loads the screens\' own code from core/screens', async () => {
    const { KvellSession } = await import('./session.ts');
    assert.equal(typeof KvellSession, 'function');
    const { toCenterData } = await import('c/kvellRecords');
    assert.equal(typeof toCenterData, 'function');
});

test('the demo loader\'s records load too', async () => {
    const { demoTreeFiles } = await import('../../core/preview/demoRecords.js');
    assert.equal(typeof demoTreeFiles, 'function');
});

test('the rules answer the connector at once: the static resource is the rules already compiled', async () => {
    const { planDay, rulesReady } = await import('c/kvellRules');
    const { smallCenter, MONDAY } = await import('../../core/preview/testCenters.js');
    assert.equal(planDay(smallCenter(), MONDAY).date, MONDAY);
    await rulesReady();
});

test('a screen is its .ts or its .js, and a .js beside a .ts is refused in words, not passed over', () => {
    const dir = mkdtempSync(join(tmpdir(), 'kvell-hooks-'));
    try {
        for (const [name, files] of [['onlyTs', ['onlyTs.ts']], ['onlyJs', ['onlyJs.js']], ['both', ['both.ts', 'both.js']]]) {
            mkdirSync(join(dir, name));
            for (const f of files) writeFileSync(join(dir, name, f), 'export default 1;\n');
        }
        assert.equal(screenFile(join(dir, 'onlyTs'), 'onlyTs'), join(dir, 'onlyTs', 'onlyTs.ts'));
        assert.equal(screenFile(join(dir, 'onlyJs'), 'onlyJs'), join(dir, 'onlyJs', 'onlyJs.js'));
        assert.throws(() => screenFile(join(dir, 'both'), 'both'), /both\.js and both\.ts: a screen has one source/);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('a helper a screen imports without an ending is its .ts when only that is there (T31), and nothing outside the screens is changed', () => {
    const folder = join(import.meta.dirname, '../../core/screens/lwc/kvellFirstSetup');
    const parentURL = pathToFileURL(join(folder, 'kvellFirstSetup.ts')).href;
    const next = () => ({ url: 'passed-on' });
    assert.equal(resolve('./setupCards', { parentURL }, next).url, pathToFileURL(join(folder, 'setupCards.ts')).href);
    // Not a helper that is a .js, a specifier with an ending, or an importer outside the screens.
    assert.equal(resolve('./nothing', { parentURL }, next).url, 'passed-on');
    assert.equal(resolve('./setupCards.ts', { parentURL }, next).url, 'passed-on');
    assert.equal(resolve('./setupCards', { parentURL: pathToFileURL(join(import.meta.dirname, 'session.ts')).href }, next).url, 'passed-on');
});
