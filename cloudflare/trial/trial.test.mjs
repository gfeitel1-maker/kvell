// The trial site (D202, docs/protocol/cloud.md CLOUD-580 to CLOUD-582): built here as `npm run trial:build`
// builds it, then read for anything that could reach past the visitor's browser, keep what they did, or
// open a tool for builders. Run from the kvell folder: `node --test cloudflare/trial/trial.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { rollup } from 'rollup';
import config from './rollup.config.mjs';
import { EXAMPLE_CENTERS, exampleCenter } from '../../core/preview/centers/index.js';
import { exampleLocations } from '../../core/preview/centers/locations.js';
import { DEMO_DATE } from '../../core/preview/syntheticCenter.js';
import { withoutSynthetic } from '../../core/preview/plain.js';

const here = (f) => new URL(f, import.meta.url);
const bundle = await rollup({ ...config, onwarn: () => {} });
const { output } = await bundle.generate(config.output);
await bundle.close();
// Read whole, comments too, so nothing can hide in what looks like one.
const code = output.find((o) => o.type === 'chunk').code;
const page = fs.readFileSync(here('index.html'), 'utf8');
const headers = fs.readFileSync(here('_headers'), 'utf8');
const wrangler = JSON.parse(fs.readFileSync(here('wrangler.jsonc'), 'utf8').replace(/^\s*\/\/.*$/gm, ''));

/** The policy's directives, by name. */
const policy = (text) => Object.fromEntries(text.split(';').map((d) => d.trim().split(/\s+/)).filter((d) => d[0]).map(([name, ...values]) => [name, values]));
const policies = [
    policy(/http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(page)[1]),
    policy(/Content-Security-Policy: (.+)/.exec(headers)[1])
];

test('CLOUD-580 the trial site asks for nothing but its own files, and the browser is told to let it reach nothing else', () => {
    // The one request the page makes itself is for the rules, beside it (kvellRules.wasm).
    assert.deepEqual(code.match(/\bfetch\b/g), ['fetch']);
    assert.match(code, /await fetch\(\s*(\/\*.*?\*\/)?\s*RULES\)/);
    assert.ok(output.some((o) => o.fileName === 'kvellRules.wasm'));
    for (const way of ['XMLHttpRequest', 'sendBeacon', 'WebSocket', 'EventSource', 'importScripts', 'Worker(', 'serviceWorker', 'window.open', 'postMessage', 'RTCPeerConnection']) assert.ok(!code.includes(way), way);
    // No file loaded later: import( appears only in the type comments.
    assert.deepEqual(code.replace(/\/\*\*? @type \{[^}]*\}\s*\*\//g, '').split('\n').filter((line) => line.includes('import(') && !/^\s*(\*|\/\/|\/\*)/.test(line)), []);
    // Messages go nowhere: the preview's sending marks them in the page (MSG-12), never through the door's own email.
    assert.match(code, /deliver: sendInPreview/);
    for (const p of policies) {
        assert.deepEqual(p['default-src'], ["'self'"]);
        assert.deepEqual(p['connect-src'], ["'self'"]);
        assert.deepEqual(p['script-src'], ["'self'", "'wasm-unsafe-eval'"]);
        assert.deepEqual(p['form-action'], ["'none'"]);
        assert.deepEqual(p['img-src'], ["'self'", 'data:', 'blob:']);
    }
    assert.deepEqual(policy(/Content-Security-Policy: (.+)/.exec(headers)[1])['frame-ancestors'], ["'none'"]);
    assert.match(headers, /^\/\*$/m);
    assert.match(headers, /Referrer-Policy: no-referrer/);
});

test('CLOUD-581 the trial site keeps nothing: no storage in the browser, and no code or storage of its own on Cloudflare', () => {
    for (const keep of ['localStorage', 'sessionStorage', 'indexedDB', 'document.cookie', 'caches.open', 'serviceWorker']) assert.ok(!code.includes(keep), keep);
    // Its own Worker, apart from Kvell on Cloudflare (`kvell`), serving files only.
    assert.equal(wrangler.name, 'kvell-try');
    assert.deepEqual(Object.keys(wrangler).sort(), ['assets', 'compatibility_date', 'name', 'preview_urls']);
    assert.deepEqual(wrangler.assets, { directory: 'public' });
    assert.equal(wrangler.preview_urls, false);
});

test('CLOUD-582 the trial site has none of the preview\'s tools for builders, and no line saying it is a trial or a preview', () => {
    for (const tool of ['kvellPreviewLoadMs', "get('screen')", "has('form')", "get('other')", "createElement('c-kvell-time-off-form'", '(until reload)', 'You (preview)', 'Invented, no Salesforce', 'Preview only', 'sendRequest = (']) {
        assert.ok(!code.includes(tool), tool);
    }
    // The example centers as it shows them: nothing in them says they are made up, and nothing else changed.
    for (const center of [...Object.keys(EXAMPLE_CENTERS).map((k) => exampleCenter(k)), exampleLocations(DEMO_DATE)]) {
        const shown = withoutSynthetic(center);
        assert.doesNotMatch(JSON.stringify(shown), /synthetic/i);
        assert.deepEqual(JSON.parse(JSON.stringify(shown)), JSON.parse(JSON.stringify(center).replaceAll(' (synthetic)', '')));
    }
    assert.equal(withoutSynthetic(exampleCenter('demo')).center.name, 'Demo Center');
    assert.match(code, /plain = center => withoutSynthetic\(center\)/);
    // What stays: the picker of example centers, and the line about the one shown.
    assert.ok(code.includes("'Example center'"));
    assert.ok(code.includes('Opens on Monday 7 December 2026.'));
    assert.match(page, /<title>Kvell<\/title>/);
    assert.match(page, /<h1>Kvell<\/h1>/);
    assert.doesNotMatch(page, /preview|trial|made.up|invented/i);
});
