const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const rulesDoc = fs.readFileSync(path.join(root, 'docs/rules.md'), 'utf8');
// That every built rule has a test is checked with the rest of the protocol (protocol.test.js).

const { PROBLEM_KINDS } = require('../force-app/main/default/lwc/coverageRules/coverageRules');
const kindsSection = rulesDoc.slice(rulesDoc.indexOf('## Problem kinds'));
const documented = [...kindsSection.matchAll(/^\| ([a-z][a-zA-Z]+) \| R/gm)].map((m) => m[1]);

describe('every problem kind is explained', () => {
    test('the rules page and the code list the same problem kinds', () => {
        expect([...documented].sort()).toEqual([...PROBLEM_KINDS].sort());
    });
});

describe('the coverage rules stand alone', () => {
    // Plain Node (scripts/load-demo.mjs, skills/test/morning-test) and the Windows version load the rules
    // by their path, where `c/...` names mean nothing: so the rules import nothing at all.
    test('coverageRules.js has no import or require', () => {
        const source = fs.readFileSync(path.join(root, 'force-app/main/default/lwc/coverageRules/coverageRules.js'), 'utf8');
        const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
        expect(code.match(/^\s*import\b.*$|\bimport\s*\(|\brequire\s*\(|^\s*export\s.*\bfrom\s/gm)).toBeNull();
    });
});
