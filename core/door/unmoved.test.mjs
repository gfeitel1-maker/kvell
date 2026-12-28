/**
 * Step 3's proof (the builders' plan, 3.10): a center not moved over to People and access reads, saves and shows what it did on the
 * commit where step 3 began, record by record, in the door in memory and in the record keeper in Rust as built. One walk
 * (core/door/unmovedWalk.mjs) over that commit's Kvell and over this one, each with its own screens' code and rules, from the same
 * made-up records. The commit is taken from git; a shallow copy of the repository needs `git fetch --depth=1 origin <OLDER>` first.
 * Run with `node --no-warnings --test core/door/unmoved.test.mjs`. Every name is invented.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '../..');
// The departments branch as step 3 found it: the first parent of the merge that brought its first pull requests in (#356).
const OLDER = '038d9e83ad9ac8df305a93a2e0dcf1b494e3efba';
const WALK = path.join(ROOT, 'core/door/unmovedWalk.mjs');

const run = (root, mode, input) => JSON.parse(execFileSync(process.execPath, ['--no-warnings', WALK, root, mode], { input, maxBuffer: 1 << 29 }));

/** What the screens, the door and the rules were on that commit, in a folder of its own. */
function older() {
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'kvell-before-step3-'));
    let files;
    try {
        files = execFileSync('git', ['archive', OLDER, 'core', 'salesforce/connect', 'salesforce/force-app/main/default/lwc/kvellPart'], { cwd: ROOT, maxBuffer: 1 << 29, stdio: ['ignore', 'pipe', 'ignore'] });
    } catch {
        fs.rmSync(folder, { recursive: true, force: true });
        throw new Error(`The commit ${OLDER} isn't in this copy of the repository. Run: git fetch --depth=1 origin ${OLDER}`);
    }
    execFileSync('tar', ['-x', '-C', folder], { input: files });
    return folder;
}

test('ACCESS-73 DATA-40 HIST-25 a center not moved over reads, saves and shows what it did before step 3, record by record', () => {
    const folder = older();
    try {
        const records = JSON.stringify(run(ROOT, 'make'));
        const before = run(folder, 'walk', records);
        const after = run(ROOT, 'walk', records);
        assert.deepEqual(Object.keys(after), Object.keys(before));
        assert.equal(Object.keys(after).length, 4);
        for (const [which, was] of Object.entries(before)) {
            const is = after[which];
            assert.deepEqual(is.steps.map(([step]) => step), was.steps.map(([step]) => step), which);
            was.steps.forEach(([step, answer], i) => assert.deepEqual(is.steps[i][1], answer, `${which}: ${step}`));
            assert.deepEqual(Object.keys(is.kept.records), Object.keys(was.kept.records), which);
            for (const [list, rows] of Object.entries(was.kept.records)) {
                assert.deepEqual(is.kept.records[list].map((r) => r.Id), rows.map((r) => r.Id), `${which}: ${list}`);
                rows.forEach((r, i) => assert.deepEqual(is.kept.records[list][i], r, `${which}: ${list} ${r.Id}`));
            }
            assert.deepEqual(is.kept.history, was.kept.history, `${which}: history`);
            assert.deepEqual(is.kept.state, was.kept.state, `${which}: state`);
            // And the walk did something: it saved, erased, and showed days with people in rooms.
            const shown = was.steps.filter(([step]) => step.includes(': shown at '));
            assert.ok(shown.length > 0, `${which}: nothing shown`);
            for (const [step, days] of shown) assert.ok(days.some((d) => d.plan.rooms.some((r) => r.staffing.some((s) => s.have > 0))), `${which}: ${step}: nobody in any room`);
            assert.ok(was.kept.history.length >= 8, `${which}: ${was.kept.history.length} lines`);
            assert.ok(was.kept.records.teachers.some((t) => t.Erased__c), `${which}: nobody erased`);
        }
    } finally {
        fs.rmSync(folder, { recursive: true, force: true });
    }
});
