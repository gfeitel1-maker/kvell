#!/usr/bin/env node
/**
 * Fails on high or critical npm advisories, unless waived in scripts/audit-allow.json.
 * Run from a folder with a package-lock.json: `node scripts/audit.mjs` (CI runs it for the root and cloudflare/).
 *
 * To waive an advisory that has no fix yet, add an entry to scripts/audit-allow.json:
 *   { "id": "https://github.com/advisories/GHSA-xxxx-xxxx-xxxx", "reason": "why it can't reach Kvell", "expires": "YYYY-MM-DD" }
 * `id` is the advisory's URL (or its GHSA id). An entry past its expiry date fails the check, so each waiver is looked at again.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const SERIOUS = new Set(['high', 'critical']);

/** The advisories in `npm audit --json` output, each { id, url, name, severity }, once each. */
export function advisoriesOf(report) {
    const seen = new Map();
    for (const vuln of Object.values(report.vulnerabilities ?? {})) {
        for (const via of vuln.via ?? []) {
            if (typeof via !== 'object' || !via.url) continue;
            const ghsa = /GHSA-[\w-]+/i.exec(via.url)?.[0] ?? String(via.source);
            seen.set(via.url, { id: ghsa, url: via.url, name: via.name, severity: via.severity });
        }
    }
    return [...seen.values()];
}

/** The allow-list's problems: entries missing id, reason or a valid expiry, or expired on `today` (YYYY-MM-DD). */
export function allowProblems(allow, today) {
    const problems = [];
    for (const [i, e] of allow.entries()) {
        const label = e?.id ?? `entry ${i + 1}`;
        if (!e?.id || !e?.reason || !/^\d{4}-\d{2}-\d{2}$/.test(e?.expires ?? '')) problems.push(`${label}: needs id, reason and expires (YYYY-MM-DD)`);
        else if (e.expires < today) problems.push(`${label}: waiver expired on ${e.expires}`);
    }
    return problems;
}

/** The high or critical advisories not waived by a live allow-list entry. */
export function unwaived(advisories, allow, today) {
    const live = allow.filter((e) => e?.id && e?.reason && e?.expires >= today);
    const waived = (a) => live.some((e) => e.id === a.url || e.id.toUpperCase() === a.id.toUpperCase());
    return advisories.filter((a) => SERIOUS.has(a.severity) && !waived(a));
}

function main() {
    let out;
    try {
        out = execFileSync('npm', ['audit', '--json'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    } catch (e) {
        out = e.stdout; // npm audit exits non-zero when it finds anything
        if (!out) throw e;
    }
    const allowFile = new URL('./audit-allow.json', import.meta.url);
    const allow = JSON.parse(readFileSync(allowFile, 'utf8'));
    const today = new Date().toISOString().slice(0, 10);
    const problems = allowProblems(allow, today);
    const bad = unwaived(advisoriesOf(JSON.parse(out)), allow, today);
    for (const p of problems) console.error(`audit-allow.json: ${p}`);
    for (const a of bad) console.error(`${a.severity}: ${a.name} ${a.url}`);
    if (problems.length || bad.length) process.exit(1);
    console.log('No unwaived high or critical advisories.');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
