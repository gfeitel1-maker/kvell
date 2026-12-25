/**
 * The door's shared cases (core/door/cases/staticresources/KvellDoorCases.json) run in Salesforce one
 * Apex test method each (KvellDoorCasesTest.cls: case01 plays case 0, and so on), and that class
 * asserts how many cases there are; the field cases likewise (fieldNN plays field case NN - 1). A case added or removed without its method fails only in a
 * Salesforce dry run; this catches it here, in seconds.
 */
const fs = require('fs');
const path = require('path');
const { memoryDoor } = require('../core/door/memoryDoor');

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

describe('the access door\'s shared cases are each played in Apex, or listed with why not', () => {
    const access = JSON.parse(fs.readFileSync(path.join(repo, 'core/door/cases/staticresources/KvellAccessDoorCases.json'), 'utf8'));
    const code = withoutComments(fs.readFileSync(path.join(repo, 'salesforce/force-app/main/default/classes/KvellAccessDoorCasesTest.cls'), 'utf8'));
    const numbers = (text) => [...text.matchAll(/\d+/g)].map((m) => Number(m[0]));
    const sorted = (list) => [...list].sort((a, b) => a - b);
    const constant = (name) => new RegExp(`private static final [^=;]+ ${name} = ([\\s\\S]*?);\\n`).exec(code)[1];
    const played = [...code.matchAll(/@IsTest\s+static\s+void\s+case(\d{3})\s*\(\s*\)\s*\{\s*play\s*\(\s*(\d+)\s*\)\s*;\s*\}/gi)].map((m) => [Number(m[1]), Number(m[2])]);
    const reasons = [...constant('NOT_PLAYED').matchAll(/'((?:\\.|[^'\\])*)' => new List<Integer>\{([^}]*)\}/g)].map((m) => [m[1].replace(/\\'/g, "'"), numbers(m[2])]);
    const notPlayed = reasons.flatMap(([, list]) => list);
    const page = fs.readFileSync(path.join(repo, 'docs/engineering/access-salesforce.md'), 'utf8');
    const section = page.slice(page.indexOf('## The shared door cases'), page.indexOf('## The pull requests'));

    test('played and not played make up the whole table, each case once, caseNNN playing case NNN', () => {
        expect(played.filter(([name, plays]) => name !== plays)).toEqual([]);
        expect((code.match(/\bplay\s*\(\s*\d+\s*\)/gi) ?? []).length).toBe(played.length);
        expect(sorted([...played.map(([, plays]) => plays), ...notPlayed])).toEqual(access.cases.map((c, i) => i));
        const asserted = [...code.matchAll(/Assert\.areEqual\((\d+), \(\(List<Object>\) table\(\)\.get\('cases'\)\)\.size\(\)/g)].map((m) => Number(m[1]));
        expect(asserted).toEqual([access.cases.length]);
        expect(code).toContain(`Assert.areEqual(${notPlayed.length}, listed.size(), 'the ${played.length} others have a method each')`);
    });

    test('the page lists the same cases not played, by the same reasons, and says how many are played', () => {
        const rows = [...section.matchAll(/^\| (\d[\d, ]*) \| (.+) \|$/gm)].map((m) => [m[2], numbers(m[1])]);
        expect(rows).toEqual(reasons);
        expect(section).toContain(`**Not played: ${notPlayed.length}**`);
        expect(section).toContain(`**Played: ${played.length}**`);
        expect(section).toContain(`plays the ${access.cases.length} cases`);
    });

    test('someone turned off asks only by the call itself, where the test freezes them', () => {
        const all = access.cases.map((c, i) => ({ i, base: access.bases[c.base], call: c.call, earlier: c.earlier ?? [] }));
        expect(all.filter(({ base, earlier }) => earlier.some((x) => base.left.includes(x.by))).map(({ i }) => i)).toEqual([]);
        const asking = all.filter(({ base, call }) => base.left.includes(call.by)).map(({ i }) => i);
        expect(asking.length).toBeGreaterThan(0);
        expect(asking.filter((i) => notPlayed.includes(i))).toEqual([]);
        expect(code).toMatch(/for \(Object one : left\) if \(\(String\) one == asker \|\| [^;]+\) frozen\.add\(\(String\) one\);/);
        expect(code).toMatch(/for \(UserLogin login : logins\) login\.IsFrozen = true;\s+update logins;/);
    });

    test('the accounts made once are of bases the table has, and given no Kvell permission nor frozen there', () => {
        const names = [...constant('MADE_ONCE').matchAll(/'([^']+)'/g)].map((m) => m[1]);
        expect(names.length).toBeGreaterThan(0);
        expect(names.filter((name) => !access.bases[name])).toEqual([]);
        const [, setup] = /@TestSetup\s+static void \w+\(\) \{([\s\S]*?)\n {4}\}/.exec(code);
        expect(setup).toMatch(/accountsOf\(/);
        expect(setup).not.toMatch(/PermissionSet|UserLogin|IsFrozen|makePeople|makeRecords|moveOver/);
        expect(code.match(/@TestSetup/gi)).toHaveLength(1);
    });

    test('an earlier call goes through, but in the cases listed, where every one is refused', () => {
        const refused = new Set(numbers(constant('REFUSED_BEFORE')));
        const clone = (x) => JSON.parse(JSON.stringify(x));
        const wrong = [];
        access.cases.forEach((c, i) => {
            if (notPlayed.includes(i) || !c.earlier) return;
            const base = clone(access.bases[c.base]);
            const door = memoryDoor(base.records, { me: null, users: base.users, overseers: base.overseers ?? [], left: base.left ?? [], saved: base.state });
            for (const { by, do: what, with: given } of c.earlier) {
                const done = what === 'accessPage' ? door.accessPage({ by }) : what === 'changeAccess' ? door.changeAccess(clone(given), { by }) : what === 'changePerson' ? door.changePerson(clone(given), { by }) : door.apply(clone(given), { by });
                if (done.ok === refused.has(i)) wrong.push([i, what, done]);
            }
        });
        expect(wrong).toEqual([]);
        expect([...refused].filter((i) => !access.cases[i].earlier)).toEqual([]);
    });

    test('where Salesforce answers otherwise the table says why, and the page names the case', () => {
        const otherwise = access.cases.flatMap((c, i) => (c.keepers ? [[i, c.keepers]] : []));
        expect(otherwise.map(([, keepers]) => Object.keys(keepers))).toEqual(otherwise.map(() => ['salesforce']));
        expect(otherwise.filter(([, { salesforce }]) => !salesforce.why || !salesforce.answer)).toEqual([]);
        const [, named] = /^\*\*Answered otherwise: \d+\*\*, cases ([\d, and]+)/m.exec(section);
        expect(numbers(named)).toEqual(otherwise.map(([i]) => i));
        expect(section).toContain(`**Answered otherwise: ${otherwise.length}**`);
        // The words Salesforce says for someone it doesn't know are KvellPeople's own.
        const people = fs.readFileSync(path.join(repo, 'salesforce/force-app/main/default/classes/KvellPeople.cls'), 'utf8');
        const [, words] = /'unknownPerson' => '((?:\\.|[^'\\])*)'/.exec(people);
        const said = access.cases.filter((c) => c.answer.why === 'unknownPerson').map((c) => c.keepers?.salesforce.answer);
        expect(said.length).toBeGreaterThan(0);
        for (const answer of said) expect(answer).toEqual({ ok: false, kind: 'refused', why: 'unknownPerson', message: `${words.replace(/\\'/g, "'")} Nothing was saved.` });
    });

    test('what Salesforce requires and the table leaves out is filled in by the test', () => {
        const needed = Object.fromEntries([...constant('NEEDED').matchAll(/'(Kvell_\w+)' => new Map<String, Object>\{([^}]*)\}/g)].map((m) => [m[1], [...m[2].matchAll(/'(\w+__c)' =>/g)].map((f) => f[1])]));
        expect(Object.keys(needed)).toEqual(['Kvell_Center__c', 'Kvell_Room__c', 'Kvell_Request__c']);
        const objectOf = Object.fromEntries([...constant('OBJECT_OF').matchAll(/'(\w+)' => '(Kvell_\w+)'/g)].map((m) => [m[1], m[2]]));
        const plays = new Set(played.map(([, i]) => i));
        const missing = new Set();
        const look = (o, fields) => requiredOf(o).filter((f) => (fields[f] ?? '') === '' && !needed[o]?.includes(f)).forEach((f) => missing.add(`${o}.${f}`));
        access.cases.forEach((c, i) => {
            if (!plays.has(i)) return;
            // A block is of a teacher who isn't there, so none is made.
            for (const [name, rows] of Object.entries(access.bases[c.base].records)) if (name !== 'usualBlocks') rows.forEach((r) => look(objectOf[name], r));
            for (const call of [c.call, ...(c.earlier ?? [])]) {
                for (const s of call.with?.steps ?? []) {
                    if (s.op === 'create' && s.o.startsWith('Kvell_')) look(s.o, s.fields);
                    if (s.op === 'fill') s.records.forEach((r) => look(s.o, r.fields));
                }
            }
        });
        expect([...missing]).toEqual([]);
    });
});

describe('a case never asks Salesforce for a record it would refuse for a missing required field', () => {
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
