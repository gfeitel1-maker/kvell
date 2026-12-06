/**
 * Loads the synthetic demo center into a Salesforce org: node scripts/load-demo.mjs [YYYY-MM-DD]
 * The date is the demo day (absences, covers, a field trip); it defaults to the coming Monday
 * (today, on a Monday). Always into the org with alias "kvell". Refuses if the org has any Kvell
 * record at all, so it never doubles up; it only adds records, never changes or deletes them.
 * Steps: skills/load-demo-center.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { demoCenter } from '../preview/syntheticCenter.js';
import { demoTreeFiles, demoDayProblem, KVELL_OBJECTS } from '../preview/demoRecords.js';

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

const data = demoCenter();
const date = process.argv[2] ?? comingMonday();
const problem = demoDayProblem(date, data);
if (problem) {
    console.error(problem);
    process.exit(1);
}

for (const object of KVELL_OBJECTS) {
    const found = sf(['data', 'query', '--query', `SELECT COUNT() FROM ${object}`], `checking ${object}`).result.totalSize;
    if (found > 0) {
        console.error(`Refused: the org already has ${found} ${object} record(s). Nothing was loaded.`);
        process.exit(1);
    }
}

const dir = mkdtempSync(path.join(tmpdir(), 'kvell-demo-'));
const files = demoTreeFiles(data, { date });
for (const f of files) writeFileSync(path.join(dir, f.name), JSON.stringify({ records: f.records }));
const plan = files.map((f) => ({ sobject: f.sobject, files: [f.name] }));
writeFileSync(path.join(dir, 'plan.json'), JSON.stringify(plan, null, 2));

const result = sf(['data', 'import', 'tree', '--plan', path.join(dir, 'plan.json')], 'loading (records saved before the failure stay in the org)');
const total = files.reduce((n, f) => n + f.records.length, 0);
console.log(`Loaded ${result.result.length} of ${total} records. Demo day: ${date}.`);
if (result.result.length !== total) process.exit(1);
