// The connector and the demo loader start in plain Node, finding the screens' code through hooks.mjs
// (Jest finds it its own way, so only this test would notice a wrong path). Run:
// node --no-warnings --test salesforce/connect/hooks.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { resolve, load } from './hooks.mjs';

registerHooks({ resolve, load });

test('the connector loads the screens\' own code from core/screens', async () => {
    const { KvellSession } = await import('./session.js');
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
