/**
 * The hand checklist (skills/deliver/set-up-security/checklist.md) keeps every requirement a person has to
 * check: each one in by-hand-requirements.json has a row in its appendix with a decision for Salesforce,
 * Cloudflare and Windows, every checklist line a row names is there, and each line's "Covers:" lists
 * exactly the rows that name it. Every protocol statement it cites is a row in docs/protocol, every file it
 * cites is in the repository, every "b" names what answers it, and each "Covers:" count is right.
 */
const fs = require('fs');
const path = require('path');

const folder = path.join(__dirname, '..', 'skills', 'deliver', 'set-up-security');
const text = fs.readFileSync(path.join(folder, 'checklist.md'), 'utf8');
const ids = JSON.parse(fs.readFileSync(path.join(folder, 'by-hand-requirements.json'), 'utf8')).requirements.map((r) => r.id);
const appendix = text.split('## Appendix: every requirement and where it went')[1] ?? '';
const rows = appendix.split('\n').filter((l) => /^\| (V\d|API\d)/.test(l))
    .map((l) => l.slice(2, -2).split(/ (?<!\\)\| /).map((c) => c.trim()));
const LINE = /^(SF|CF|WIN)-\d+$/;
const headings = new Map([...text.matchAll(/^### ((?:SF|CF|WIN)-\d+) .+\n\nCovers: (.+)$/gm)]
    .map((m) => [m[1], m[2].replace(/ \(\d+\)$/, '').split(', ')]));

test('there are requirements and checklist lines to check', () => {
    expect(ids.length).toBe(194);
    expect(headings.size).toBeGreaterThan(10);
});

test('every requirement has one row, in the file\'s order, with a decision for each platform', () => {
    expect(rows.map((r) => r[0])).toEqual(ids);
    for (const r of rows) {
        expect(r).toHaveLength(4);
        for (const [i, cell] of r.slice(1).entries()) {
            expect([r[0], i, LINE.test(cell) || /^[bc](?: \(gap\))?: \S/.test(cell)]).toEqual([r[0], i, true]);
            if (LINE.test(cell)) expect(cell.startsWith(['SF-', 'CF-', 'WIN-'][i])).toBe(true);
        }
    }
});

test('every line a row names is in the checklist, and lists exactly the rows that name it', () => {
    const named = new Map();
    for (const r of rows) for (const cell of r.slice(1)) if (LINE.test(cell)) named.set(cell, [...(named.get(cell) ?? []), r[0]]);
    expect([...named.keys()].sort()).toEqual([...headings.keys()].sort());
    for (const [line, covers] of headings) expect([line, covers]).toEqual([line, named.get(line)]);
});

const root = path.join(__dirname, '..');
const protocol = fs.readdirSync(path.join(root, 'docs', 'protocol')).map((f) => fs.readFileSync(path.join(root, 'docs', 'protocol', f), 'utf8')).join('\n');
const statements = new Set([...protocol.matchAll(/^\| ([A-Z]+-\d+) \|/gm)].map((m) => m[1]));
const prefixes = new Set([...statements].map((s) => s.split('-')[0]));
const cited = [...text.matchAll(/\b([A-Z]+)-(\d+)\b/g)].filter((m) => prefixes.has(m[1])).map((m) => m[0]);
const files = [];
(function walk(dir) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        if (['node_modules', '.git', '.sfdx', '.sf', 'dist'].includes(e.name)) continue;
        const full = path.join(dir, e.name);
        if (e.isDirectory()) walk(full);
        files.push(path.relative(root, full).split(path.sep).join('/'));
    }
})(root);
const FILE = /(?<![\w/.-])((?:[\w-]+\/)*[\w-]+\.(?:js|ts|mjs|cls|md|json|jsonc))\b/g;
const exists = (f) => files.includes(f) || files.some((g) => g.endsWith(`/${f}`)) || fs.existsSync(path.join(folder, f));

test('every protocol statement the checklist cites is a row in docs/protocol', () => {
    expect(statements.size).toBeGreaterThan(100);
    expect(cited.filter((id) => !statements.has(id))).toEqual([]);
});

test('every file the appendix cites is in the repository', () => {
    const named = [...appendix.matchAll(FILE)].map((m) => m[1]);
    expect(named.length).toBeGreaterThan(10);
    expect([...new Set(named)].filter((f) => !exists(f))).toEqual([]);
});

test('every b names what answers it: a protocol statement, a file or a checklist line', () => {
    const bare = [];
    for (const r of rows) {
        for (const cell of r.slice(1)) {
            if (!/^b(?: \(gap\))?:/.test(cell)) continue;
            const named = [...cell.matchAll(/\b([A-Z]+)-\d+\b/g)].some((m) => prefixes.has(m[1])) || FILE.test(cell) || /docs\/protocol|core\/\w|time-off-site|\b(?:SF|CF|WIN)-\d+\b/.test(cell);
            FILE.lastIndex = 0;
            if (!named) bare.push(`${r[0]}: ${cell}`);
        }
    }
    expect(bare).toEqual([]);
});

test('each line\'s "Covers:" count is the number it lists', () => {
    for (const m of text.matchAll(/^### ((?:SF|CF|WIN)-\d+) .+\n\nCovers: (.+) \((\d+)\)$/gm)) {
        expect([m[1], m[2].split(', ').length]).toEqual([m[1], Number(m[3])]);
    }
    expect([...text.matchAll(/^Covers: .+ \(\d+\)$/gm)].length).toBe(headings.size);
});

test('every file:line the checklist cites names one file in the repository and a line inside it', () => {
    const bad = [];
    let count = 0;
    for (const row of text.split('\n')) {
        let last = null;
        for (const m of row.matchAll(/(?<![\w/.-])((?:[\w-]+\/)*[\w-]+\.(?:cls|js|ts|mjs|json|jsonc|md|rs)):(\d+)|(?<=, ):(\d+)/g)) {
            if (m[1]) last = m[1];
            const line = Number(m[2] ?? m[3]);
            const found = files.filter((f) => f === last || f.endsWith(`/${last}`));
            count += 1;
            if (found.length !== 1) { bad.push(`${last}: ${found.length} files`); continue; }
            const length = fs.readFileSync(path.join(root, found[0]), 'utf8').split('\n').length;
            if (line < 1 || line > length) bad.push(`${last}:${line} (the file has ${length} lines)`);
        }
    }
    expect(count).toBeGreaterThan(20);
    expect(bad).toEqual([]);
});

test('every ASVS requirement carries its text, and every API one a short Kvell note', () => {
    const all = JSON.parse(fs.readFileSync(path.join(folder, 'by-hand-requirements.json'), 'utf8')).requirements;
    const empty = all.filter((r) => (r.id.startsWith('API') ? !r.note?.trim() : !r.text?.trim())).map((r) => r.id);
    expect(empty).toEqual([]);
});
