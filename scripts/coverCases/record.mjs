/**
 * Records the rules' cases (core/engine/rules/cases/*.json) from today's tests and today's JavaScript
 * rules, so the expected answers are what the rules answer now (characterization, the Rust plan step 1).
 *
 *   node scripts/coverCases/record.mjs
 *
 * It runs every test file that asks the rules directly (importing c/coverageRules or c/kvellRules),
 * two workers at a time, notes each call a test makes itself to a rule the doorway offers, keeps those
 * made in a test that names a coverage rule (R1 … R38), and writes one case file per test file. Each
 * case: the test it came from (its name, with its rule numbers), the rules it names, the rule asked, what
 * it was asked with (a center in the file's "centers", by key), and its answer (or what it threw).
 *
 * Record again only when the rules change what they answer on purpose, and read the difference in the
 * pull request: every changed answer is a changed behaviour.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '../..');
const OUT = path.join(root, 'core/engine/rules/cases');
const RULE = /(?<![\w-])R\d+a?(?![\w-])/g;

const testFiles = execFileSync('git', ['ls-files', '*.test.js'], { cwd: root, encoding: 'utf8' })
    .split('\n')
    .filter((f) => f && /from 'c\/(coverageRules|kvellRules)'/.test(fs.readFileSync(path.join(root, f), 'utf8')));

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

fs.mkdirSync(OUT, { recursive: true });
for (const f of fs.readdirSync(OUT)) if (f.endsWith('.json')) fs.unlinkSync(path.join(OUT, f));
for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.test.js.json')).sort()) {
    const { file, calls } = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
    const centers = {};
    const cases = [];
    const seen = new Map();
    for (const call of calls) {
        const rules = [...new Set(call.test.match(RULE) ?? [])];
        if (!rules.length) continue;
        const args = JSON.parse(call.with).map((a) => {
            if (!isCenter(a)) return a;
            const text = JSON.stringify(a);
            const key = createHash('sha256').update(text).digest('hex').slice(0, 10);
            centers[key] = a;
            return { $center: key };
        });
        const asked = JSON.stringify([call.ask, args]);
        const known = seen.get(asked);
        if (known) {
            known.rules = [...new Set([...known.rules, ...rules])];
            continue;
        }
        const one = { name: call.test, rules, ask: call.ask, with: args };
        if (call.throws) one.throws = call.throws;
        else one.answer = call.answer === '$undefined' ? '$undefined' : JSON.parse(call.answer);
        seen.set(asked, one);
        cases.push(one);
    }
    if (!cases.length) continue;
    const name = path.basename(file, '.test.js');
    const about = `The coverage rules' cases recorded from ${file} (scripts/coverCases/record.mjs): each is a rule the doorway (kvellRules) offers, asked with "with" (a center by its key in "centers"), and what today's rules answer ("answer", "$undefined" for nothing) or throw ("throws"). scripts/coverCases.test.js runs every one. Every name is invented.`;
    fs.writeFileSync(path.join(OUT, `${name}.json`), JSON.stringify({ about, centers, cases }, null, 1) + '\n');
    console.log(`${name}.json: ${cases.length} cases, ${Object.keys(centers).length} centers`);
}
fs.rmSync(dir, { recursive: true, force: true });
