/**
 * Loads an example center into a Salesforce org: node salesforce/load-demo.mjs [center] [YYYY-MM-DD]
 * The center is one of the example centers' keys (core/preview/centers/index.js: demo, split, large,
 * messy, cycle, empty; "small", its old key, loads the demo, D274); it defaults to demo. The date is the demo day (absences, covers, a field
 * trip); it defaults to the coming Monday (today, on a Monday). Always into the org with alias "kvell". Refuses if the org has any Kvell
 * record at all, so it never doubles up; it only adds records, never changes or deletes them.
 * Steps: salesforce/skills/load-demo-center.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { resolve, load } from './connect/hooks.mjs';
import { EXAMPLE_CENTERS, DEFAULT_CENTER, knownKey } from '../core/preview/centers/index.js';

// The records are written by kvellRecords (`c/kvellRecords`), which Node finds through the connector's hooks.
registerHooks({ resolve, load });
const { demoTreeFiles, demoDayProblem, KVELL_OBJECTS } = await import('../core/preview/demoRecords.js');

const ORG = 'kvell';

function comingMonday() {
    const d = new Date();
    d.setDate(d.getDate() + ((8 - d.getDay()) % 7));
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Runs sf against the kvell org; on failure, stops with Salesforce's own message. */
function sf(args, during) {
    try {
        return JSON.parse(execFileSync('sf', [...args, '--target-org', ORG, '--json'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }));
    } catch (error) {
        let message = error.message;
        try {
            message = JSON.parse(error.stdout).message ?? message;
        } catch {
            // not JSON: keep the error's own message
        }
        console.error(`Failed while ${during}: ${message}`);
        process.exit(1);
    }
}

const args = process.argv.slice(2);
const asked = args.find((a) => !/^\d/.test(a)) ?? DEFAULT_CENTER;
const date = args.find((a) => /^\d/.test(a)) ?? comingMonday();
const key = knownKey(asked);
if (!key) {
    console.error(`No example center called "${asked}". Choose one of: ${Object.keys(EXAMPLE_CENTERS).join(', ')}.`);
    process.exit(1);
}
// Every example center is open Monday to Friday; the date is checked before anything is built.
const problem = demoDayProblem(date, { center: { openWeekdays: [1, 2, 3, 4, 5] } });
if (problem) {
    console.error(problem);
    process.exit(1);
}
// Every center is built around its demo day (D255), so its dates need no moving afterwards.
const data = EXAMPLE_CENTERS[key].build(date);
const empty = data.rooms.length === 0 && data.teachers.length === 0;

for (const object of KVELL_OBJECTS) {
    const found = sf(['data', 'query', '--query', `SELECT COUNT() FROM ${object}`], `checking ${object}`).result.totalSize;
    if (found > 0) {
        console.error(`Refused: the org already has ${found} ${object} record(s). Nothing was loaded.`);
        process.exit(1);
    }
}

if (empty) {
    console.log(`Nothing to load: the ${key} center has no records, and the org has none, so Kvell opens on its first setup to work through.`);
    process.exit(0);
}

const dir = mkdtempSync(path.join(tmpdir(), 'kvell-demo-'));
const files = demoTreeFiles(data);
for (const f of files) writeFileSync(path.join(dir, f.name), JSON.stringify({ records: f.records }));
const plan = files.map((f) => ({ sobject: f.sobject, files: [f.name] }));
writeFileSync(path.join(dir, 'plan.json'), JSON.stringify(plan, null, 2));

const result = sf(['data', 'import', 'tree', '--plan', path.join(dir, 'plan.json')], 'loading (records saved before the failure stay in the org)');
const total = files.reduce((n, f) => n + f.records.length, 0);
console.log(`Loaded ${result.result.length} of ${total} records. Center: ${key}. Demo day: ${date}.`);
if (result.result.length !== total) process.exit(1);
