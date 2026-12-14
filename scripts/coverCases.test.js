/**
 * The coverage rules' cases (core/engine/rules/cases/*.json): every case asks today's rules, through
 * their one doorway (kvellRules), and must get the answer it was recorded with
 * (scripts/coverCases/record.mjs). The same files are what the rules in Rust must answer (the Rust
 * plan, step 2). scripts/protocol.test.js counts each case as a test of the rules it names.
 */
const fs = require('fs');
const path = require('path');
const doorway = require('../core/screens/lwc/kvellRules/kvellRules');

const DIR = path.join(__dirname, '../core/engine/rules/cases');
const files = fs.readdirSync(DIR).filter((f) => f.endsWith('.json')).sort();
// JSON has no Infinity or NaN: the case files write such a number { "$number": "Infinity" }.
const read = (file) => JSON.parse(fs.readFileSync(path.join(DIR, file), 'utf8'), (k, v) => (v && typeof v === 'object' && typeof v.$number === 'string' ? Number(v.$number) : v));
const plain = (x) => JSON.parse(JSON.stringify(x, (k, v) => (typeof v === 'number' && !Number.isFinite(v) ? { $number: String(v) } : v)));
const copy = (x) => (x === null || typeof x !== 'object' ? x : Array.isArray(x) ? x.map(copy) : Object.fromEntries(Object.entries(x).map(([k, v]) => [k, copy(v)])));

test('there are case files, and every case names a coverage rule and a rule the doorway offers', () => {
    expect(files.length).toBeGreaterThan(5);
    for (const f of files) {
        const { centers, cases } = read(f);
        for (const c of cases) {
            expect([f, c.name, c.rules.length > 0, typeof doorway[c.ask], 'answer' in c || 'throws' in c]).toEqual([f, c.name, true, 'function', true]);
            for (const a of c.with) if (a?.$center) expect([f, c.name, a.$center in centers]).toEqual([f, c.name, true]);
        }
    }
});

describe.each(files)('%s', (file) => {
    const { centers, cases } = read(file);
    test.each(cases.map((c, i) => [`${i + 1}. ${c.ask}: ${c.name}`, c]))('%s', (title, c) => {
        // A fresh copy of each center, as each data set is new to the rules.
        const args = c.with.map((a) => (a?.$center ? copy(centers[a.$center]) : a));
        if (c.throws) {
            let thrown;
            try {
                doorway[c.ask](...args);
            } catch (e) {
                thrown = e;
            }
            expect(thrown).toBeDefined();
            expect({ name: thrown.name, kind: thrown.kind ?? null }).toEqual(c.throws);
            return;
        }
        const answer = doorway[c.ask](...args);
        if (c.answer === '$undefined') expect(answer).toBeUndefined();
        else expect(plain(answer)).toEqual(plain(c.answer));
    });
});
