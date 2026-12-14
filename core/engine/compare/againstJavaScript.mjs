/**
 * For checking the recording (recorded.json) again, by hand: not part of CI.
 *
 *   node --no-warnings core/engine/compare/againstJavaScript.mjs [--wasm path/to/kvell_engine_wasm.wasm]
 *
 * The rules in JavaScript were removed when the rules in Rust replaced them (the Rust plan, step 2c).
 * This takes them from the last commit that had them (FROM, below) with `git show`, into a folder of
 * its own outside the repository, and runs compare.mjs on the recorded seeds with `--against` them: every
 * question asked of Rust is asked of JavaScript too. It passes only if every answer is JavaScript's
 * (but for the one deliberate difference, a list sent as text, which compare.mjs allows and counts) and
 * every center matches the recording, so the recording is what JavaScript answered. By default it
 * asks the WebAssembly every part ships (the static resource kvellRules). It needs the repository's
 * history (a full clone), and Node 22.23.5, as the checks use.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

/** The last commit with the rules in JavaScript (core/screens/lwc/coverageRules/coverageRules.js). */
const FROM = '28138c060dc620a9ad531033984b20a2f98aa867';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '../../..');
const given = process.argv.indexOf('--wasm');
const wasm = given > 0 ? process.argv[given + 1] : path.join(root, 'core/screens/staticresources/kvellRules.resource');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kvell-rules-in-javascript-'));
let status;
try {
    const rules = path.join(dir, 'coverageRules.mjs');
    fs.writeFileSync(rules, execFileSync('git', ['show', `${FROM}:core/screens/lwc/coverageRules/coverageRules.js`], { cwd: root }));
    console.log(`The rules in JavaScript from ${FROM.slice(0, 7)}; the rules in Rust from ${path.relative(root, wasm)}.`);
    const run = spawnSync(process.execPath, ['--no-warnings', path.join(here, 'compare.mjs'), '--seeds', '1,2,3', '--centers', '1000', '--wasm', wasm, '--against', rules], { stdio: 'inherit', cwd: root });
    status = run.status ?? 1;
} finally {
    fs.rmSync(dir, { recursive: true, force: true });
}
process.exit(status);
