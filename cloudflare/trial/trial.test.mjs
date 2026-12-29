// The trial site (D202, docs/protocol/cloud.md CLOUD-580 to CLOUD-582): built here as `npm run trial:build`
// builds it, then read for anything that could reach past the visitor's browser, keep what they did, or
// open a tool for builders. Run from the kvell folder: `node --test cloudflare/trial/trial.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { rollup } from 'rollup';
import config from './rollup.config.mjs';

const here = (f) => new URL(f, import.meta.url);
const bundle = await rollup({ ...config, onwarn: () => {} });
const { output } = await bundle.generate(config.output);
await bundle.close();
// Read whole, comments too, so nothing can hide in what looks like one.
const code = output.find((o) => o.type === 'chunk').code;
const page = fs.readFileSync(here('index.html'), 'utf8');
const previewPage = fs.readFileSync(here('../../core/preview/index.html'), 'utf8');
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
    // ...and read as Salesforce's result does, with no note that it is a preview (D228).
    assert.match(code, /function sendInPreview[\s\S]*?return \{\s*status: 'Sent',\s*result: 'Sent by email\.'\s*\};\s*\}/);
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

test('CLOUD-582 FORM-30 DATA-61 the trial site has none of the preview\'s tools for builders, and says only that it is a preview, in its title (D228)', () => {
    for (const tool of ['kvellPreviewLoadMs', "get('screen')", "has('form')", "get('other')", "get('today')", 'until reload', 'You (preview)', 'Invented, no Salesforce', 'no real people', 'Opens on Monday', 'Three locations: a small center', 'Preview only', 'really sent', 'sendRequest = (', 'thirty-rooms', "'Quillfeather'"]) {
        assert.ok(!code.includes(tool), tool);
    }
    // What stays: the picker of example centers, and the teacher form a link made in Setup opens (FORM-30).
    assert.ok(code.includes("'Example center'"));
    // D274: the demo it opens on is the 10-room school, named "Demo center"; the old 30-room demo (a test fixture, above) and a
    // second "Small center" are not in it.
    assert.ok(code.includes("'Demo center'"));
    assert.ok(code.includes("'Threes 2 field trip'"));
    assert.ok(!code.includes("'Small center'"));
    assert.ok(code.includes('#form='));
    // The title says it is a preview, and nothing else on the page describes it: the header holds the title alone.
    assert.match(page, /<title>Kvell \(preview\)<\/title>/);
    // The preview it is built from has the same title (D228).
    assert.match(previewPage, /<title>Kvell \(preview\)<\/title>/);
    assert.match(previewPage, /<header>\s*<h1>Kvell \(preview\)<\/h1>\s*<\/header>/);
    assert.match(page, /<header>\s*<h1>Kvell \(preview\)<\/h1>\s*<\/header>/);
    assert.doesNotMatch(page.replace(/<title>Kvell \(preview\)<\/title>|<h1>Kvell \(preview\)<\/h1>/g, ''), /preview|trial|made.up|invented|synthetic|salesforce|reload/i);
});

test('Only the combined preview includes the department examples. The host owns department links', async () => {
    const { combinedPreview } = await import('./rollup.config.mjs');
    const combined = combinedPreview();
    assert.notEqual(combined.output.file, config.output.file);
    const bundle = await rollup({ ...combined, onwarn: () => {} });
    try {
        const result = await bundle.generate(combined.output);
        const site = result.output.find((item) => item.type === 'chunk').code;
        for (const feature of ["new Option('Shared staff'", "new Option('People and access'"]) {
            assert.equal(code.includes(feature), false, feature);
            assert.ok(site.includes(feature), feature);
        }
        for (const script of [code, site]) assert.doesNotMatch(script, /['"]\/camp(?:\.html)?['"]/);
        assert.doesNotMatch(page, /data-directory/);
        for (const tool of ['kvellPreviewLoadMs', 'thirty-rooms', 'moveCenter(', 'localStorage', 'sessionStorage',
            'indexedDB', 'document.cookie', 'sendBeacon', 'WebSocket', 'XMLHttpRequest', 'serviceWorker']) {
            assert.equal(site.includes(tool), false, tool);
        }
        assert.deepEqual(site.match(/\bfetch\b/g), ['fetch']);
        assert.match(site, /deliver: sendInPreview/);
    } finally {
        await bundle.close();
    }
});
