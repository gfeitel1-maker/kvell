/**
 * Records the rules' cases (core/engine/rules/cases/*.json) from today's tests and today's rules, so the
 * expected answers are what the rules answer now. They were first recorded from the rules in JavaScript
 * (characterization, the Rust plan step 1); since step 2c removed those, from the rules in Rust.
 *
 *   node scripts/coverCases/record.mjs
 *
 * It runs every test file outside scripts/ that asks the rules directly (importing kvell-test/testRules or c/kvellRules),
 * two workers at a time, notes each call a test makes itself to one of the rules' questions (questions.js), keeps those
 * made in a test that names a coverage rule (R1 … R38), and writes one case file per test file
 * (core/engine/rules/cases/README.md says how to read one). A call the test checks proves the rules
 * its test names; one that only sets up another proves none, and is kept to pin its answer.
 *
 * Record again only when the rules change what they answer on purpose. It ends by listing every case
 * whose answer changed, every case gone or new, and every change to the rules a case proves: read that
 * list, and the answers of the cases it names, rather than the whole difference.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '../..');
// Recorded on the pinned Node only (.nvmrc): name order depends on Node's language data (scripts/pinnedNode.js).
const refusal = createRequire(import.meta.url)(path.join(root, 'scripts/pinnedNode.js')).recordingRefusal();
if (refusal) {
    console.log(refusal);
    process.exit(1);
}
const OUT = path.join(root, 'core/engine/rules/cases');
const RULE = /(?<![\w-])R\d+a?(?![\w-])/g;

const testFiles = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '*.test.js'], { cwd: root, encoding: 'utf8' })
    .split('\n')
        // The tests of the screens and the rules, never scripts/ (whose own tests ask every case, or whole made-up centers).
    .filter((f) => f && !f.startsWith('scripts/') && /from '(kvell-test\/testRules|c\/kvellRules)'/.test(fs.readFileSync(path.join(root, f), 'utf8')));

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kvell-cases-'));
const config = path.join(dir, 'jest.config.js');
const base = path.join(root, 'jest.config.js');
fs.writeFileSync(config, `const c = require(${JSON.stringify(base)});
module.exports = { ...c, rootDir: ${JSON.stringify(root)}, setupFilesAfterEnv: [...(c.setupFilesAfterEnv ?? []), ${JSON.stringify(path.join(root, 'scripts/coverCases/recordCalls.js'))}] };
`);
// A test that counts how often its records are read fails here (the recording reads them too); its
// calls are still recorded, so the run goes on.
try {
    execFileSync(path.join(root, 'node_modules/.bin/jest'), ['--config', config, '--maxWorkers=2', ...testFiles], {
        cwd: root,
        stdio: 'inherit',
        env: { ...process.env, KVELL_RECORD_DIR: dir }
    });
} catch {
    console.log('Some tests failed under the recording; the calls they made are kept.');
}

/** A center (any object with rooms or teachers) is kept once in the file's centers, by a short hash. */
const isCenter = (x) => x && typeof x === 'object' && !Array.isArray(x) && ('rooms' in x || 'teachers' in x);

/** Every case already written, by where it came from and what it asked: to say what changed. */
const key = (file, c, centers) => JSON.stringify([file, c.ask, c.with.map((a) => (a?.$center ? centers[a.$center] : a))]);
const outcome = (c) => JSON.stringify(c.throws ? { throws: c.throws } : { answer: c.answer });
const before = new Map();
fs.mkdirSync(OUT, { recursive: true });
for (const f of fs.readdirSync(OUT).filter((x) => x.endsWith('.json'))) {
    const old = JSON.parse(fs.readFileSync(path.join(OUT, f), 'utf8'));
    for (const c of old.cases) before.set(key(f, c, old.centers), { name: c.name, outcome: outcome(c), rules: c.rules });
    fs.unlinkSync(path.join(OUT, f));
}

const changed = [];
const added = [];
const rulesChanged = [];
for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.test.js.json')).sort()) {
    const { file, calls } = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
    const centers = {};
    const cases = [];
    const seen = new Map();
    for (const call of calls) {
        const named = [...new Set(call.test.match(RULE) ?? [])];
        if (!named.length) continue;
        // Only a call the test checks proves the rules it names; one that only sets up another pins its answer, proving none.
        const rules = call.checked ? named : [];
        const args = JSON.parse(call.with).map((a) => {
            if (!isCenter(a)) return a;
            const k = createHash('sha256').update(JSON.stringify(a)).digest('hex').slice(0, 10);
            centers[k] = a;
            return { $center: k };
        });
        const asked = JSON.stringify([call.ask, args]);
        const known = seen.get(asked);
        if (known) {
            if (!known.rules.length && rules.length) known.name = call.test;
            known.rules = [...new Set([...known.rules, ...rules])];
            continue;
        }
        const one = { name: call.test, rules, ask: call.ask, with: args };
        if (call.throws) one.throws = call.throws;
        else one.answer = JSON.parse(call.answer);
        seen.set(asked, one);
        cases.push(one);
    }
    if (!cases.length) continue;
    const name = path.basename(file, '.test.js');
    if (fs.existsSync(path.join(OUT, `${name}.json`))) throw new Error(`Two test files are named ${name}.test.js; give one another name.`);
    const about = `The coverage rules' cases recorded from ${file} by scripts/coverCases/record.mjs; README.md beside this file says how to read them. Every name is invented.`;
    fs.writeFileSync(path.join(OUT, `${name}.json`), JSON.stringify({ about, centers, cases }, null, 1) + '\n');
    console.log(`${name}.json: ${cases.length} cases (${cases.filter((c) => c.rules.length).length} proving a rule), ${Object.keys(centers).length} centers`);
    for (const c of cases) {
        const k = key(`${name}.json`, c, centers);
        const was = before.get(k);
        before.delete(k);
        if (!was) added.push(`${name}.json: ${c.ask}: ${c.name}`);
        else if (was.outcome !== outcome(c)) changed.push(`${name}.json: ${c.ask}: ${c.name}`);
        else if (JSON.stringify(was.rules) !== JSON.stringify(c.rules)) rulesChanged.push(`${name}.json: ${c.ask}: ${c.name} (${was.rules.join(' ') || 'none'} -> ${c.rules.join(' ') || 'none'})`);
    }
}
fs.rmSync(dir, { recursive: true, force: true });

// What changed, case by case: the review reads this, then the answers of the cases it names.
const say = (title, list) => {
    console.log(`\n${title}: ${list.length}`);
    for (const line of list) console.log(`  ${line}`);
};
say('Answers changed (each is a changed behaviour of the rules)', changed);
say('Cases gone', [...before.values()].map((c) => c.name));
say('Cases new', added);
say('Rules a case proves, changed', rulesChanged);
