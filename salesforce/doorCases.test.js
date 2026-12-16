/**
 * The door's shared cases (core/door/cases/staticresources/KvellDoorCases.json) run in Salesforce one
 * Apex test method each (KvellDoorCasesTest.cls: case01 plays case 0, and so on), and that class
 * asserts how many cases there are. A case added without its method fails only in a Salesforce dry
 * run; this catches it here, in seconds.
 */
const fs = require('fs');
const path = require('path');

const repo = path.join(__dirname, '..');
const cases = JSON.parse(fs.readFileSync(path.join(repo, 'core/door/cases/staticresources/KvellDoorCases.json'), 'utf8')).cases;
const apex = fs.readFileSync(path.join(repo, 'salesforce/force-app/main/default/classes/KvellDoorCasesTest.cls'), 'utf8');

describe('the door\'s shared cases each have their Apex test method', () => {
    const methods = [...apex.matchAll(/static void case(\d+)\(\)\s*\{\s*play\((\d+)\);\s*\}/g)].map((m) => ({ n: Number(m[1]), plays: Number(m[2]) }));

    test('one method for each case, caseNN playing case NN - 1, in order', () => {
        expect(methods.map((m) => [m.n, m.plays])).toEqual(cases.map((c, i) => [i + 1, i]));
    });

    test('the count KvellDoorCasesTest asserts is the number of cases', () => {
        const asserted = apex.match(/Assert\.areEqual\((\d+), cases\(\)\.size\(\)/);
        expect(asserted).not.toBeNull();
        expect(Number(asserted[1])).toBe(cases.length);
    });

    test('no other method plays a case', () => {
        expect((apex.match(/\bplay\(\d+\)/g) ?? []).length).toBe(cases.length);
    });
});
