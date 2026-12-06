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
