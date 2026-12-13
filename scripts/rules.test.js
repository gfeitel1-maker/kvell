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
    // time helpers from kvellDateTime, so the rules can be built another way by changing one module.
    // Tests may reach coverageRules itself; so may the parts that load it by its path in plain Node
    // (core/door/memoryDoor.js, core/preview/demoRecords.js, skills/test/morning-test).
    const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
        const full = path.join(dir, e.name);
        if (e.isDirectory()) return e.name === '__tests__' ? [] : walk(full);
        return /\.(m?js)$/.test(e.name) ? [full] : [];
    });

    test('only kvellRules and kvellDateTime import coverageRules', () => {
        const importers = [...walk(path.join(root, 'core/screens/lwc')), ...walk(path.join(root, 'salesforce/connect'))]
            .filter((f) => /from 'c\/coverageRules'|coverageRules\/coverageRules/.test(fs.readFileSync(f, 'utf8')))
            .map((f) => path.relative(root, f));
        expect(importers.sort()).toEqual(['core/screens/lwc/kvellDateTime/kvellDateTime.js', 'core/screens/lwc/kvellRules/kvellRules.js']);
    });

    test('the doorway hands on the rules unchanged, and says when they are ready', async () => {
        const rules = require('../core/screens/lwc/coverageRules/coverageRules');
        const doorway = require('../core/screens/lwc/kvellRules/kvellRules');
        for (const [name, value] of Object.entries(doorway)) if (name !== 'rulesReady') expect([name, value]).toEqual([name, rules[name]]);
        await expect(doorway.rulesReady()).resolves.toBeUndefined();
    });
});
