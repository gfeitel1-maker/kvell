/**
 * The hand checklist (skills/deliver/set-up-security/checklist.md) keeps every requirement a person has to
 * check: each one in by-hand-requirements.json has a row in its appendix with a decision for Salesforce,
 * Cloudflare and Windows, every checklist line a row names is there, and each line's "Covers:" lists
 * exactly the rows that name it.
 */
const fs = require('fs');
const path = require('path');

const folder = path.join(__dirname, '..', 'skills', 'deliver', 'set-up-security');
const text = fs.readFileSync(path.join(folder, 'checklist.md'), 'utf8');
const ids = JSON.parse(fs.readFileSync(path.join(folder, 'by-hand-requirements.json'), 'utf8')).map((r) => r.id);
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
