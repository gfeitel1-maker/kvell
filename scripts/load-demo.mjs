/**
 * Loads the synthetic demo center into a Salesforce org: node scripts/load-demo.mjs [YYYY-MM-DD]
 * The date is the demo day (absences, covers, a field trip); it defaults to the coming Monday.
 * Always into the org with alias "kvell". Refuses if the org already has any Kvell center or
 * teacher, so it never doubles up or touches existing records. Steps: skills/load-demo-center.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { demoCenter } from '../preview/syntheticCenter.js';
import { demoTreeFiles } from '../preview/demoRecords.js';

const ORG = 'kvell';

function comingMonday() {
    const d = new Date();
    d.setDate(d.getDate() + ((8 - d.getDay()) % 7));
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function sf(args) {
    return JSON.parse(execFileSync('sf', [...args, '--target-org', ORG, '--json'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }));
}

const date = process.argv[2] ?? comingMonday();
if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    console.error(`Not a date: ${date} (use YYYY-MM-DD)`);
    process.exit(1);
}

for (const object of ['Kvell_Center__c', 'Kvell_Teacher__c']) {
    const found = sf(['data', 'query', '--query', `SELECT COUNT() FROM ${object}`]).result.totalSize;
    if (found > 0) {
        console.error(`Refused: the org already has ${found} ${object} record(s). Nothing was loaded.`);
        process.exit(1);
    }
}

const dir = mkdtempSync(path.join(tmpdir(), 'kvell-demo-'));
const files = demoTreeFiles(demoCenter(), { date });
for (const f of files) writeFileSync(path.join(dir, f.name), JSON.stringify({ records: f.records }));
const plan = files.map((f) => ({ sobject: f.sobject, files: [f.name] }));
writeFileSync(path.join(dir, 'plan.json'), JSON.stringify(plan, null, 2));

const result = sf(['data', 'import', 'tree', '--plan', path.join(dir, 'plan.json')]);
const total = files.reduce((n, f) => n + f.records.length, 0);
console.log(`Loaded ${result.result.length} of ${total} records. Demo day: ${date}.`);
if (result.result.length !== total) process.exit(1);
