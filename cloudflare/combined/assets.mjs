import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { lstatSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const files = ['camp.js', 'camp.wasm', 'kvellRules.wasm'];
const digest = bytes => createHash('sha256').update(bytes).digest();
const integrity = hash => 'sha256-' + hash.toString('base64');
const folder = hashes => 'v-' + digest(Buffer.concat(hashes)).toString('hex') + '/';

// Keep exactly the last document's files, never a recursive copy of the last build.
function retain(out, previous, current, security) {
    const html = readFileSync(join(previous, 'index.html'), 'utf8');
    const match = html.match(/<script type="module" integrity="([^"]+)" data-engine="([^"]+)" src="\/(?:security\/)?(v-[a-f0-9]{64}\/)?camp\.js">/);
    assert(match && (security ? html.includes('data-edition="security"') : html.includes('id="staffing"')), 'Expected a previous combined preview');
    const [, script, engine, dir = ''] = match;
    assert(lstatSync(join(previous, dir.slice(0, -1))).isDirectory(), 'Expected a previous release directory');
    const assets = files.map(name => {
        const path = join(previous, dir, name);
        assert(lstatSync(path).isFile());
        return readFileSync(path);
    });
    const hashes = assets.map(digest);
    assert(script === integrity(hashes[0]) && engine === integrity(hashes[1]) &&
        (!dir || dir === folder(hashes)), 'Previous preview files disagree');
    if (dir === current) return;
    if (dir) mkdirSync(join(out, dir));
    files.forEach((name, i) => writeFileSync(join(out, dir, name), assets[i], {flag:'wx'}));
}

// Both engines load beside the script. Any byte change gives all three a new URL.
export function publish(out, template, standalone, previous, security = false) {
    const hashes = files.map(name => digest(readFileSync(join(out, name))));
    const dir = standalone ? '' : folder(hashes);
    if (dir) {
        mkdirSync(join(out, dir));
        for (const name of files) renameSync(join(out, name), join(out, dir, name));
        if (previous) retain(out, previous, dir, security);
    }
    return template.replace('SCRIPT_HASH', integrity(hashes[0]))
        .replace('ENGINE_HASH', integrity(hashes[1]))
        .replace('src="/camp.js"', 'src="/' + (security ? 'security/' : '') + dir + 'camp.js"');
}
