/**
 * The door's shared cases (core/door/cases/staticresources/KvellDoorCases.json) run in Salesforce one
 * Apex test method each (KvellDoorCasesTest.cls: case01 plays case 0, and so on), and that class
 * asserts how many cases there are; the field cases likewise (fieldNN plays field case NN - 1). A case added or removed without its method fails only in a
 * Salesforce dry run; this catches it here, in seconds.
 */
const fs = require('fs');
const path = require('path');

const repo = path.join(__dirname, '..');
const table = JSON.parse(fs.readFileSync(path.join(repo, 'core/door/cases/staticresources/KvellDoorCases.json'), 'utf8'));
const { cases, fieldCases } = table;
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

describe('DATA-47 the field cases each have their Apex test method, and pin only what every keeper answers alike', () => {
    test('one method for each field case, fieldNN playing field case NN - 1, and the count asserted kept equal', () => {
        const methods = [...apex.matchAll(/@IsTest\s+static\s+void\s+field(\d+)\s*\(\s*\)\s*\{\s*playField\s*\(\s*(\d+)\s*\)\s*;\s*\}/gi)]
            .map((m) => [Number(m[1]), Number(m[2])])
            .sort((a, b) => a[0] - b[0]);
        expect(methods).toEqual(fieldCases.map((c, i) => [i + 1, i]));
        expect((apex.match(/\bplayField\s*\(\s*\d+\s*\)/gi) ?? []).length).toBe(fieldCases.length);
        const asserted = [...apex.matchAll(/Assert\s*\.\s*areEqual\s*\(\s*(\d+)\s*,\s*fieldCases\s*\(\s*\)\s*\.\s*size\s*\(\s*\)/gi)];
        expect(asserted.map((m) => Number(m[1]))).toEqual([fieldCases.length]);
    });

    test('a field case answers only ok and kind (each keeper words a refusal its own way), names DATA-47, and changes through the door', () => {
        expect(fieldCases.length).toBeGreaterThan(0);
        for (const c of fieldCases) {
            expect([c.name, Object.keys(c.answer).sort()]).toEqual([c.name, c.answer.ok ? ['ok'] : ['kind', 'ok']]);
            if (!c.answer.ok) expect([c.name, c.answer.kind]).toEqual([c.name, 'refused']);
            expect(c.name).toMatch(/^DATA-47 /);
            expect(Array.isArray(c.change.steps)).toBe(true);
        }
        expect(new Set(fieldCases.map((c) => c.name)).size).toBe(fieldCases.length);
    });

    test('every field a field case writes is in the contract, but for the cases of a field the record doesn\'t have', () => {
        const contract = JSON.parse(fs.readFileSync(path.join(repo, 'core/door/fields.json'), 'utf8')).objects;
        const unknown = fieldCases.flatMap((c) => c.change.steps.flatMap((s) => Object.keys(s.fields).filter((f) => !(f in contract[s.o]))));
        expect(unknown).toEqual(['Shoe_Size__c', 'Center__c']); // a made-up field, and a location on a record with none
    });
});

describe('a case never asks Salesforce for a record it would refuse for a missing required field', () => {
    const objects = path.join(repo, 'salesforce/force-app/main/default/objects');
    /** The fields an object requires of every record made (required, no default), by name. */
    const requiredOf = (o) => {
        const dir = path.join(objects, o, 'fields');
        if (!fs.existsSync(dir)) return [];
        return fs.readdirSync(dir).filter((f) => {
            const xml = fs.readFileSync(path.join(dir, f), 'utf8');
            return /<required>true<\/required>/.test(xml) && !/<defaultValue>/.test(xml) && !/<type>Checkbox<\/type>/.test(xml);
        }).map((f) => f.replace('.field-meta.xml', ''));
    };
    /** Every record a case's steps make: [object, fields, where]. */
    const made = (c, i) => {
        const out = [];
        const steps = (change, where) => {
            for (const s of change?.steps ?? []) {
                if (s.op === 'create') out.push([s.o, s.fields ?? {}, `${where} create ${s.ref ?? ''}`]);
                if (s.op === 'fill') for (const r of s.records ?? []) out.push([s.o, r.fields ?? {}, `${where} fill ${r.ref ?? ''}`]);
            }
        };
        (c.earlier ?? []).forEach((e, j) => steps(e.change, `earlier ${j}`));
        if (c.answer?.ok !== false) steps(c.change, 'change'); // a refused change makes nothing
        return out.map(([o, f, w]) => [`case ${i + 1} (${c.name.slice(0, 50)}) ${w} ${o}`, o, f]);
    };
    test('every record a case or field case creates carries each field its object requires', () => {
        const missing = [];
        [...cases, ...fieldCases].forEach((c, i) => {
            if (!c.name) return;
            for (const [where, o, fields] of made(c, i)) {
                // Salesforce's own names are filled for an auto-numbered name field; a Name is only required when it is text.
                for (const f of requiredOf(o)) if (fields[f] === undefined || fields[f] === null || fields[f] === '') missing.push(`${where} lacks ${f}`);
            }
        });
        expect(missing).toEqual([]);
    });

    test('ACCESS-9 every record a case removes is of a kind Kvell Admin may delete, or its earlier change runs as a remover (asRemover)', () => {
        const admin = fs.readFileSync(path.join(repo, 'salesforce/force-app/main/default/permissionsets/Kvell_Admin.permissionset-meta.xml'), 'utf8');
        const deletable = new Set([...admin.matchAll(/<objectPermissions>([\s\S]*?)<\/objectPermissions>/g)]
            .filter(([, p]) => /<allowDelete>true<\/allowDelete>/.test(p))
            .map(([, p]) => /<object>([^<]+)<\/object>/.exec(p)[1]));
        expect(deletable.size).toBeGreaterThan(0);
        const refused = [];
        cases.forEach((c, i) => {
            const removes = (change, where, remover) => {
                for (const s of change?.steps ?? []) if (s.op === 'delete' && !remover && !deletable.has(s.o)) refused.push(`case ${i + 1} ${where} deletes ${s.o}`);
            };
            (c.earlier ?? []).forEach((e, j) => removes(e.change, `earlier ${j}`, e.asRemover === true));
            if (c.answer?.ok !== false) removes(c.change, 'change', false);
        });
        expect(refused).toEqual([]);
    });
});
