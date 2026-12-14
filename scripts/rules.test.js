const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const rulesDoc = fs.readFileSync(path.join(root, 'docs/rules.md'), 'utf8');
// That every built rule has a test is checked with the rest of the protocol (protocol.test.js).

const { PROBLEM_KINDS } = require('../core/screens/lwc/coverageRules/coverageRules');
const kindsSection = rulesDoc.slice(rulesDoc.indexOf('## Problem kinds'));
const documented = [...kindsSection.matchAll(/^\| ([a-z][a-zA-Z]+) \| R/gm)].map((m) => m[1]);

describe('every problem kind is explained', () => {
    test('the rules page and the code list the same problem kinds', () => {
        expect([...documented].sort()).toEqual([...PROBLEM_KINDS].sort());
    });
});

describe('the coverage rules stand alone', () => {
    // Plain Node (salesforce/load-demo.mjs, skills/test/morning-test) and the Windows version load the rules
    // by their path, where `c/...` names mean nothing: so the rules import nothing at all.
    test('coverageRules.js has no import or require', () => {
        const source = fs.readFileSync(path.join(root, 'core/screens/lwc/coverageRules/coverageRules.js'), 'utf8');
        const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
        expect(code.match(/^\s*import\b.*$|\bimport\s*\(|\brequire\s*\(|^\s*export\s.*\bfrom\s/gm)).toBeNull();
    });
});

describe('the rules have one doorway', () => {
    // The screens and the connector ask the rules through kvellRules alone, and take the plain date and
    // time helpers from kvellDateTime. Anything else that reaches coverageRules is named here, with why.
    const SKIP = ['node_modules', '.git', '.claude', '.sf', '.sfdx', 'coverage', 'dist', 'public', '.wrangler', '.screen-check', '__tests__'];
    const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
        const full = path.join(dir, e.name);
        if (e.isDirectory()) return SKIP.includes(e.name) ? [] : walk(full);
        return /\.[cm]?js$/.test(e.name) && !/\.test\.[cm]?js$/.test(e.name) ? [full] : [];
    });
    // Any way of naming the module in code: import or export from, import(), require(), in any quotes.
    const NAMES_RULES = /(['"`])(?:c\/coverageRules|[^'"`]*coverageRules\/coverageRules(?:\.js)?)\1/;
    const code = (f) => fs.readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    const REACHES = {
        'core/screens/lwc/kvellRules/kvellRules.js': 'the doorway itself',
        'core/screens/lwc/kvellDateTime/kvellDateTime.js': 'shares the plain date and time helpers kept there',
        'core/door/memoryDoor.js': 'the door in memory, loaded by its path in plain Node, uses R36 (blockAppliesOn) until it is rewritten (step 4)',
        'core/preview/demoRecords.js': 'the demo loader, run by its path in plain Node, uses addDays',
        'skills/test/morning-test/morning.mjs': 'the morning test, run by its path in plain Node, plans a day',
        'scripts/coverCases/recordCalls.js': 'records the rules\' cases from today\'s rules, wrapping each rule the doorway offers (scripts/coverCases/record.mjs)',
        'core/screens/lwc/coverageRules/coverageRules.js': 'the rules'
    };

    test('only the doorway, kvellDateTime and the named plain-Node parts reach coverageRules', () => {
        const reaching = walk(root).filter((f) => NAMES_RULES.test(code(f))).map((f) => path.relative(root, f).split(path.sep).join('/'));
        expect(reaching.sort()).toEqual(Object.keys(REACHES).filter((f) => f !== 'core/screens/lwc/coverageRules/coverageRules.js').sort());
    });

    test('the check sees every way of naming the rules', () => {
        for (const line of ["import { planDay } from 'c/coverageRules';", 'import { planDay } from "c/coverageRules";', "const r = await import('c/coverageRules');", "const r = require('../core/screens/lwc/coverageRules/coverageRules');", "export { planDay } from '../coverageRules/coverageRules.js';"]) {
            expect([line, NAMES_RULES.test(line)]).toEqual([line, true]);
        }
        expect(NAMES_RULES.test("import { planDay } from 'c/kvellRules';")).toBe(false);
    });

    test('the doorway hands on the rules unchanged, and says when they are ready', async () => {
        const rules = require('../core/screens/lwc/coverageRules/coverageRules');
        const doorway = require('../core/screens/lwc/kvellRules/kvellRules');
        for (const [name, value] of Object.entries(doorway)) if (name !== 'rulesReady') expect([name, value]).toEqual([name, rules[name]]);
        await expect(doorway.rulesReady()).resolves.toBeUndefined();
    });
});
