import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { publish } from './assets.mjs';

test('old and new documents load their own startup files across one rollout', t => {
    const files = ['camp.js', 'camp.wasm', 'kvellRules.wasm'];
    function build(changed, previous, standalone = false) {
        const out = mkdtempSync(join(tmpdir(), 'kvell-release-'));
        t.after(() => rmSync(out, {recursive:true, force:true}));
        for (const name of files) writeFileSync(join(out, name), name === changed ? 'new' : name);
        const template = readFileSync('cloudflare/combined/camp.html', 'utf8');
        const page = publish(out, template, standalone, previous);
        writeFileSync(join(out, 'index.html'), page);
        return {out, src: page.match(/src="(\/[^"]*camp\.js)"/)[1]};
    }
    const first = build();
    const version = /^\/v-[a-f0-9]{64}\/camp\.js$/;
    assert.match(first.src, version);
    assert.equal(build().src, first.src);
    for (const changed of files) {
        const next = build(changed, first.out);
        assert.match(next.src, version);
        assert.notEqual(first.src, next.src);
        for (const name of files) {
            for (const src of [first.src, next.src]) {
                const path = new URL(name, 'https://example.invalid' + src).pathname;
                assert.equal(readFileSync(join(next.out, path), 'utf8'), src === next.src && name === changed ? 'new' : name);
            }
        }
        const third = build(changed, next.out);
        assert.deepEqual(readdirSync(third.out).sort(), ['index.html', next.src.split('/')[1]]);
    }
    const legacy = build(undefined, undefined, true);
    assert.equal(legacy.src, '/camp.js');
    const migrated = build('camp.js', legacy.out);
    assert.equal(readFileSync(join(migrated.out, 'camp.js'), 'utf8'), 'camp.js');
    const linked = mkdtempSync(join(tmpdir(), 'kvell-link-'));
    t.after(() => rmSync(linked, {recursive:true, force:true}));
    writeFileSync(join(linked, 'index.html'), readFileSync(join(first.out, 'index.html')));
    const dir = first.src.split('/')[1];
    symlinkSync(join(first.out, dir), join(linked, dir), 'junction');
    assert.throws(() => build('camp.js', linked), /directory/i);
    writeFileSync(join(first.out, first.src), 'unexpected');
    assert.throws(() => build('camp.js', first.out), /previous/i);
});
