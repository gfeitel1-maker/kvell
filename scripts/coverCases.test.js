/**
 * The coverage rules' cases (core/engine/rules/cases/*.json): every case asks today's rules one of their
 * questions (scripts/coverCases/questions.js), by its name in the rules, and must get the answer it was
 * recorded with (scripts/coverCases/record.mjs). The same files are what the rules in Rust must answer
 * (the Rust plan, step 2). scripts/protocol.test.js counts each case as a test of the rules it names.
 */
const fs = require('fs');
const path = require('path');
const rules = require('../core/screens/lwc/coverageRules/coverageRules');
const QUESTIONS = require('./coverCases/questions');

const DIR = path.join(__dirname, '../core/engine/rules/cases');
const files = fs.readdirSync(DIR).filter((f) => f.endsWith('.json')).sort();
// The case files write undefined as "$undefined" and a number JSON can't hold as { "$number": "Infinity" }
// (core/engine/rules/cases/README.md): `encode` writes an answer that way, `decode` reads a center or an argument back.
const read = (file) => JSON.parse(fs.readFileSync(path.join(DIR, file), 'utf8'));
const encode = (x) => JSON.parse(JSON.stringify(x, (k, v) => (v === undefined ? '$undefined' : typeof v === 'number' && !Number.isFinite(v) ? { $number: String(v) } : v)));
function decode(x) {
    if (x === '$undefined') return undefined;
    if (x === null || typeof x !== 'object') return x;
    if (typeof x.$number === 'string') return Number(x.$number);
    return Array.isArray(x) ? x.map(decode) : Object.fromEntries(Object.entries(x).map(([k, v]) => [k, decode(v)]));
}

test('there are case files, and every case asks one of the rules\' questions and lists the coverage rules it proves', () => {
    expect(files.length).toBeGreaterThan(5);
    for (const f of files) {
        const { centers, cases } = read(f);
        for (const c of cases) {
            expect([f, c.name, Array.isArray(c.rules) && c.rules.every((r) => /^R\d+a?$/.test(r)), QUESTIONS.includes(c.ask) && typeof rules[c.ask], 'answer' in c || 'throws' in c]).toEqual([f, c.name, true, 'function', true]);
            for (const a of c.with) if (a?.$center) expect([f, c.name, a.$center in centers]).toEqual([f, c.name, true]);
        }
    }
});

describe.each(files)('%s', (file) => {
    const { centers, cases } = read(file);
    test.each(cases.map((c, i) => [`${i + 1}. ${c.ask}: ${c.name}`, c]))('%s', (title, c) => {
        // A fresh copy of each center, as each data set is new to the rules.
        const args = c.with.map((a) => decode(a?.$center ? centers[a.$center] : a));
        if (c.throws) {
            let thrown;
            try {
                rules[c.ask](...args);
            } catch (e) {
                thrown = e;
            }
            expect(thrown).toBeDefined();
            const words = thrown.name === 'Error' || thrown.name === 'CoverRefused' ? { message: thrown.message } : {};
            expect({ name: thrown.name, kind: thrown.kind ?? null, ...words }).toEqual(c.throws);
            return;
        }
        const answer = rules[c.ask](...args);
        expect(encode(answer)).toEqual(c.answer);
    });
});
