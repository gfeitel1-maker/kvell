const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const rulesDoc = fs.readFileSync(path.join(root, 'docs/rules.md'), 'utf8');
const tests = fs.readFileSync(
    path.join(root, 'force-app/main/default/lwc/coverageRules/__tests__/coverageRules.test.js'),
    'utf8'
);

const built = [...rulesDoc.matchAll(/^\| (R\d+a?) \|.*\| built \|$/gm)].map((m) => m[1]);

describe('every built rule has a test', () => {
    test('the rules page lists built rules', () => {
        expect(built.length).toBeGreaterThan(10);
    });
    test.each(built)('%s has a test named after it', (rule) => {
        expect(tests).toMatch(new RegExp(`test(\\.each\\([^)]*\\))?\\(\\s*['\`]${rule} `));
    });
});

const { PROBLEM_KINDS } = require('../force-app/main/default/lwc/coverageRules/coverageRules');
const kindsSection = rulesDoc.slice(rulesDoc.indexOf('## Problem kinds'));
const documented = [...kindsSection.matchAll(/^\| ([a-z][a-zA-Z]+) \| R/gm)].map((m) => m[1]);

describe('every problem kind is explained', () => {
    test('the rules page and the code list the same problem kinds', () => {
        expect([...documented].sort()).toEqual([...PROBLEM_KINDS].sort());
    });
});
