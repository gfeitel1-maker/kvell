/**
 * The door's shared cases (core/door/cases/staticresources/KvellDoorCases.json) run in Salesforce one
 * Apex test method each (KvellDoorCasesTest.cls: case01 plays case 0, and so on), and that class
 * asserts how many cases there are. A case added or removed without its method fails only in a
 * Salesforce dry run; this catches it here, in seconds.
 */
const fs = require('fs');
const path = require('path');

const repo = path.join(__dirname, '..');
const cases = JSON.parse(fs.readFileSync(path.join(repo, 'core/door/cases/staticresources/KvellDoorCases.json'), 'utf8')).cases;
const source = fs.readFileSync(path.join(repo, 'salesforce/force-app/main/default/classes/KvellDoorCasesTest.cls'), 'utf8');

/**
 * Apex with its comments taken out (block and line comments; Apex strings are in single quotes, so
 * a `//` inside one is kept), so a commented-out method or count is not counted.
 * @param {string} text
 * @returns {string}
 */
function withoutComments(text) {
    return text.replace(/'(?:\\.|[^'\\])*'|\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, (m) => (m.startsWith("'") ? m : ' '));
}

const apex = withoutComments(source);

describe('the door\'s shared cases each have their Apex test method', () => {
    // A test method only counts with @IsTest before it (Apex runs no other); spacing and case are Apex's own.
    const methods = [...apex.matchAll(/@IsTest\s+static\s+void\s+case(\d+)\s*\(\s*\)\s*\{\s*play\s*\(\s*(\d+)\s*\)\s*;\s*\}/gi)]
        .map((m) => [Number(m[1]), Number(m[2])])
        .sort((a, b) => a[0] - b[0]);

    test('one method for each case, caseNN playing case NN - 1 (in any order in the file)', () => {
        expect(methods).toEqual(cases.map((c, i) => [i + 1, i]));
    });

    test('the count KvellDoorCasesTest asserts is kept equal to the number of cases', () => {
        const asserted = [...apex.matchAll(/Assert\s*\.\s*areEqual\s*\(\s*(\d+)\s*,\s*cases\s*\(\s*\)\s*\.\s*size\s*\(\s*\)/gi)];
        expect(asserted).toHaveLength(1);
        expect(Number(asserted[0][1])).toBe(cases.length);
    });

    test('nothing else plays a case: no method without @IsTest, none commented in', () => {
        expect((apex.match(/\bplay\s*\(\s*\d+\s*\)/gi) ?? []).length).toBe(cases.length);
    });
});
