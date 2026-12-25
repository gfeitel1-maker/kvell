/**
 * Local checks on the Salesforce files. They catch what a deploy would reject, so problems show
 * up before a deploy to Kvell's org (D53).
 */
const fs = require('fs');
const path = require('path');
const { toCenterData, toRecordFields } = require('../core/screens/lwc/kvellRecords/kvellRecords');

const repo = path.join(__dirname, '..');
const root = path.join(repo, 'salesforce/force-app/main/default');
// The screens are shared by every part (core/), and Salesforce deploys them from there too.
const screensDir = path.join(repo, 'core/screens/lwc');
const objectsDir = path.join(root, 'objects');

function walk(dir) {
    return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
        e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]
    );
}

function parse(file) {
    const doc = new DOMParser().parseFromString(fs.readFileSync(file, 'utf8'), 'application/xml');
    return doc;
}

const text = (doc, tag) => doc.getElementsByTagName(tag)[0]?.textContent;

// The Kvell Form Link setting (FORM-25) is a custom setting, not records: it is held to its own test below.
const SETTINGS = ['Kvell_Form_Link__c'];
const objects = fs.readdirSync(objectsDir).filter((api) => !SETTINGS.includes(api)).map((api) => {
    const dir = path.join(objectsDir, api);
    const fieldFiles = fs.existsSync(path.join(dir, 'fields')) ? fs.readdirSync(path.join(dir, 'fields')) : [];
    const fields = fieldFiles.map((f) => ({ file: f, doc: parse(path.join(dir, 'fields', f)) }));
    const ruleDir = path.join(dir, 'validationRules');
    const rules = fs.existsSync(ruleDir) ? fs.readdirSync(ruleDir).map((f) => ({ file: f, doc: parse(path.join(ruleDir, f)) })) : [];
    return { api, doc: parse(path.join(dir, `${api}.object-meta.xml`)), fields, rules };
});
const permissionSet = parse(path.join(root, 'permissionsets/Kvell_Admin.permissionset-meta.xml'));
// The history and the support log are written once and never changed (ACCESS-20, ACCESS-21).
// D119: the objects that name their location themselves; every other hangs off one of them. The support log has none.
const AT_A_LOCATION = ['Kvell_Age_Group__c', 'Kvell_Calendar_Event__c', 'Kvell_Change__c', 'Kvell_Message_Template__c', 'Kvell_Program_Day__c', 'Kvell_Program__c', 'Kvell_Request__c', 'Kvell_Room__c', 'Kvell_Special_Day__c', 'Kvell_Teacher__c'];
const READ_AND_CREATE_ONLY = ['Kvell_Change__c', 'Kvell_Support_Log__c'];
// DATA-63: the center's one series of ID numbers is kept by Kvell's door (Apex without sharing) alone; the admin may only read it.
const READ_ONLY = ['Kvell_Id_Series__c'];
// Who may do what in a center moved over (docs/engineering/access-salesforce.md), and its move (access-move.md): no permission set may cover any; KvellAccessStore alone reads and saves the first two, KvellMove the third but for the copy of the records in it, which is KvellAccessStore's. KvellPersonJobs alone reads and saves the last, which jobs are one person's (access-one-person.md).
const NOBODYS = ['Kvell_Access__c', 'Kvell_Access_Entry__c', 'Kvell_Move__c', 'Kvell_Person_Job__c'];

describe('Salesforce files', () => {
    test('every file is well-formed XML', () => {
        for (const file of walk(root).filter((f) => f.endsWith('.xml'))) {
            expect([file, parse(file).getElementsByTagName('parsererror').length]).toEqual([file, 0]);
        }
    });

    test('every object and field uses the Kvell_ prefix and its file name matches', () => {
        for (const o of objects) {
            expect(o.api).toMatch(/^Kvell_[A-Za-z_]+__c$/);
            for (const f of o.fields) expect(`${text(f.doc, 'fullName')}.field-meta.xml`).toBe(f.file);
            for (const r of o.rules) expect(`${text(r.doc, 'fullName')}.validationRule-meta.xml`).toBe(r.file);
        }
    });

    test('every field explains itself to admins and builders', () => {
        for (const o of objects) {
            for (const f of o.fields) {
                expect([f.file, Boolean(text(f.doc, 'description')), Boolean(text(f.doc, 'inlineHelpText'))]).toEqual([f.file, true, true]);
            }
        }
    });

    test('ACCESS-41 ACCESS-42 detail objects are controlled by their parent; a location and the support log are private', () => {
        for (const o of objects) {
            const isDetail = o.fields.some((f) => text(f.doc, 'type') === 'MasterDetail');
            expect([o.api, text(o.doc, 'sharingModel')]).toEqual([o.api, isDetail ? 'ControlledByParent' : 'Private']);
        }
    });

    test('DATA-40 ACCESS-40 every record belongs to one location, which it never leaves, and the location says who may open it; the support log names none', () => {
        const parentsOf = (o) => o.fields.filter((f) => text(f.doc, 'type') === 'MasterDetail').map((f) => text(f.doc, 'referenceTo'));
        const named = objects.filter((o) => o.fields.some((f) => f.file === 'Center__c.field-meta.xml'));
        expect(named.map((o) => o.api).sort()).toEqual([...AT_A_LOCATION].sort());
        for (const o of named) {
            const f = o.fields.find((x) => x.file === 'Center__c.field-meta.xml').doc;
            expect([o.api, ...['type', 'referenceTo', 'reparentableMasterDetail', 'writeRequiresMasterRead'].map((t) => text(f, t))])
                .toEqual([o.api, 'MasterDetail', 'Kvell_Center__c', 'false', String(o.api === 'Kvell_Change__c')]);
        }
        // No record is ever moved to another parent, so none can leave its location.
        for (const o of objects) for (const f of o.fields.filter((x) => text(x.doc, 'type') === 'MasterDetail')) expect([o.api, f.file, text(f.doc, 'reparentableMasterDetail')]).toEqual([o.api, f.file, 'false']);
        // Up through its parents, every object but the support log, the ID series and the access records reaches the location, by one way only.
        for (const o of objects) {
            let at = o;
            while (at && at.api !== 'Kvell_Center__c') {
                const parents = parentsOf(at);
                expect([at.api, parents.length]).toEqual([at.api, ['Kvell_Support_Log__c', 'Kvell_Id_Series__c', ...NOBODYS].includes(at.api) ? 0 : 1]);
                at = objects.find((x) => x.api === parents[0]);
            }
        }
    });

    test('every relationship points at a Kvell object that exists, or at the Salesforce user who sent or edited a message', () => {
        const names = new Set(objects.map((o) => o.api));
        for (const o of objects) {
            for (const f of o.fields.filter((x) => ['Lookup', 'MasterDetail'].includes(text(x.doc, 'type')))) {
                expect([f.file, names.has(text(f.doc, 'referenceTo')) || (o.api === 'Kvell_Message__c' && ['Sent_By__c.field-meta.xml', 'Edited_By__c.field-meta.xml'].includes(f.file) && text(f.doc, 'referenceTo') === 'User')]).toEqual([f.file, true]);
            }
        }
    });

    test('validation rules only name fields their object has', () => {
        for (const o of objects) {
            const fields = new Set(o.fields.map((f) => text(f.doc, 'fullName')));
            for (const r of o.rules) {
                const used = text(r.doc, 'errorConditionFormula').match(/[A-Za-z_]+__c/g) ?? [];
                for (const name of [...used, text(r.doc, 'errorDisplayField')]) {
                    expect([r.file, name, fields.has(name)]).toEqual([r.file, name, true]);
                }
            }
        }
    });

    test('ACCESS-2 the admin permission set covers every object, and every field that can carry access', () => {
        const objectPerms = [...permissionSet.getElementsByTagName('objectPermissions')].map((p) => text(p, 'object'));
        const fieldPerms = new Set([...permissionSet.getElementsByTagName('fieldPermissions')].map((p) => text(p, 'field')));
        // Checked both ways: an object left out of the set is on NOBODYS, and one on NOBODYS is left out (of every set, below).
        expect(objectPerms.sort()).toEqual(objects.map((o) => o.api).filter((api) => !NOBODYS.includes(api)).sort());
        for (const p of permissionSet.getElementsByTagName('objectPermissions')) {
            if (READ_AND_CREATE_ONLY.includes(text(p, 'object'))) continue; // ACCESS-20, ACCESS-21
            if (READ_ONLY.includes(text(p, 'object'))) {
                expect([text(p, 'object'), ['allowRead', 'allowCreate', 'allowEdit', 'allowDelete'].map((g) => text(p, g))]).toEqual([text(p, 'object'), ['true', 'false', 'false', 'false']]);
                continue;
            }
            const grants = ['allowRead', 'allowCreate', 'allowEdit'].map((g) => text(p, g));
            expect([text(p, 'object'), grants]).toEqual([text(p, 'object'), ['true', 'true', 'true']]);
        }
        for (const p of permissionSet.getElementsByTagName('fieldPermissions')) {
            // ACCESS-43: who may open a location is read, never changed; nor whether a person was erased (ACCESS-53).
            const changed = String(!['Kvell_Center__c.Only_People_Chosen__c', 'Kvell_Id_Series__c.Last__c', 'Kvell_Teacher__c.Erased__c'].includes(text(p, 'field')));
            expect([text(p, 'field'), text(p, 'readable'), text(p, 'editable')]).toEqual([text(p, 'field'), 'true', changed]);
        }
        for (const o of objects.filter((x) => !NOBODYS.includes(x.api))) {
            for (const f of o.fields) {
                const name = `${o.api}.${text(f.doc, 'fullName')}`;
                // Master-detail and required fields can't have field access entries; they are always visible.
                const canCarry = text(f.doc, 'type') !== 'MasterDetail' && text(f.doc, 'required') !== 'true';
                expect([name, fieldPerms.has(name)]).toEqual([name, canCarry]);
            }
        }
    });

    test('times are Time fields, so they stay in the center\'s own wall-clock time', () => {
        for (const o of objects) {
            for (const f of o.fields.filter((x) => /(Time|Nap_Start|Nap_End)__c\.field/.test(x.file))) {
                if (f.file.startsWith('Time_Zone')) continue;
                expect([f.file, text(f.doc, 'type')]).toEqual([f.file, 'Time']);
            }
        }
    });

    test('DATA-28 a request\'s reason is text labelled Reason, as long as an absence\'s, so any of the center\'s reasons (and an old Sick, Vacation or Other) fits', () => {
        const field = (api, file) => objects.find((o) => o.api === api).fields.find((f) => f.file === file).doc;
        const request = field('Kvell_Request__c', 'Kind__c.field-meta.xml');
        const absence = field('Kvell_Absence__c', 'Reason__c.field-meta.xml');
        expect([text(request, 'type'), text(request, 'label'), text(request, 'length')]).toEqual(['Text', 'Reason', text(absence, 'length')]);
        expect(request.getElementsByTagName('valueSet').length).toBe(0);
    });

    test('auto-numbered names start at 1, set inside the name field (the org refuses it outside); unique comes after type', () => {
        for (const o of objects) {
            const top = [...o.doc.documentElement.children].map((e) => e.tagName);
            expect([o.api, top.includes('startingNumber')]).toEqual([o.api, false]);
            const nameField = o.doc.getElementsByTagName('nameField')[0];
            if (text(nameField, 'type') === 'AutoNumber') expect([o.api, text(nameField, 'startingNumber')]).toEqual([o.api, '1']);
            for (const f of o.fields) {
                const raw = fs.readFileSync(path.join(objectsDir, o.api, 'fields', f.file), 'utf8');
                if (raw.includes('<unique>')) expect([f.file, raw.indexOf('<unique>') > raw.indexOf('<type>')]).toEqual([f.file, true]);
            }
        }
    });

    test('ACCESS-3 an admin cannot delete teachers, rooms or the center; teachers and rooms are made inactive instead', () => {
        const perms = [...permissionSet.getElementsByTagName('objectPermissions')];
        for (const api of ['Kvell_Teacher__c', 'Kvell_Room__c', 'Kvell_Center__c']) {
            const p = perms.find((x) => text(x, 'object') === api);
            expect([api, text(p, 'allowDelete'), text(p, 'modifyAllRecords')]).toEqual([api, 'false', 'false']);
        }
        for (const api of ['Kvell_Teacher__c', 'Kvell_Room__c']) {
            expect([api, objects.find((o) => o.api === api).fields.some((f) => f.file === 'Active__c.field-meta.xml')]).toEqual([api, true]);
        }
    });

    test('ACCESS-9 an admin can delete only what a screen removes (covers among them), never daily counts or requests', () => {
        const removedByScreens = ['Kvell_Age_Group__c', 'Kvell_Absence__c', 'Kvell_Cover__c', 'Kvell_Override__c', 'Kvell_Usual_Block__c', 'Kvell_Special_Day__c', 'Kvell_Room_Age_Group__c', 'Kvell_Special_Day_Room__c', 'Kvell_Program__c', 'Kvell_Program_Day__c', 'Kvell_Message_Template__c', 'Kvell_Calendar_Event__c', 'Kvell_Day_Change__c', 'Kvell_Meeting__c'];
        for (const p of permissionSet.getElementsByTagName('objectPermissions')) {
            const api = text(p, 'object');
            expect([api, text(p, 'allowDelete')]).toEqual([api, removedByScreens.includes(api) ? 'true' : 'false']);
        }
        const perms = [...permissionSet.getElementsByTagName('objectPermissions')];
        for (const api of ['Kvell_Daily_Count__c', 'Kvell_Request__c']) {
            expect([api, text(perms.find((x) => text(x, 'object') === api), 'allowDelete')]).toEqual([api, 'false']);
        }
        expect(text(perms.find((x) => text(x, 'object') === 'Kvell_Cover__c'), 'allowDelete')).toBe('true');
    });

    test('ACCESS-33 any admin may mark a room fine and remove a mark whoever made it: an override belongs to its room, and holds no child', () => {
        const o = objects.find((x) => x.api === 'Kvell_Override__c');
        const room = o.fields.find((f) => f.file === 'Room__c.field-meta.xml');
        expect([text(room.doc, 'type'), text(room.doc, 'referenceTo')]).toEqual(['MasterDetail', 'Kvell_Room__c']);
        expect(o.fields.map((f) => f.file).sort()).toEqual(['Date__c', 'End_Time__c', 'Note__c', 'Room__c', 'Start_Time__c'].map((f) => `${f}.field-meta.xml`));
        expect(o.rules.map((r) => r.file).sort()).toEqual(['End_After_Start.validationRule-meta.xml', 'On_Five_Minutes.validationRule-meta.xml']);
        const p = [...permissionSet.getElementsByTagName('objectPermissions')].find((x) => text(x, 'object') === 'Kvell_Override__c');
        const grants = ['allowRead', 'allowCreate', 'allowEdit', 'allowDelete', 'modifyAllRecords', 'viewAllRecords'].map((g) => text(p, g));
        expect(grants).toEqual(['true', 'true', 'true', 'true', 'false', 'false']);
        expect(text(o.fields.find((f) => f.file === 'Note__c.field-meta.xml').doc, 'inlineHelpText')).toMatch(/Don't write children's names/);
        const door = fs.readFileSync(path.join(root, 'classes/KvellDoor.cls'), 'utf8');
        expect(/OBJECTS = new Set<String>\{([^}]+)\}/.exec(door)[1]).toContain('Kvell_Override__c');
    });

    test('ACCESS-6 SETUP-500 no field for hours, pay or HR records (D5); hours for payroll have only the center\'s settings (D199)', () => {
        const banned = /salary|wage|pay|hours|weekly|ssn|birth|address|emergency|payroll|review|overtime/i;
        const settings = ['Hours_For_Payroll__c', 'Pay_Period__c', 'Pay_Period_From__c', 'Breaks_In_Totals__c'];
        for (const o of objects) {
            for (const f of o.fields) {
                const allowed = o.api === 'Kvell_Center__c' && settings.some((s) => f.file.startsWith(`${s}.`));
                expect([o.api, f.file, banned.test(f.file) && !allowed]).toEqual([o.api, f.file, false]);
            }
        }
        const center = objects.find((o) => o.api === 'Kvell_Center__c').fields.map((f) => f.file);
        for (const s of settings) expect(center).toContain(`${s}.field-meta.xml`);
    });
    test('ACCESS-5 DATA-5 DATA-39 the Apex loader only queries fields its objects have, in user mode, with sharing', () => {
        const apex = fs.readFileSync(path.join(root, 'classes/KvellController.cls'), 'utf8');
        expect(apex).toMatch(/public with sharing class KvellController/);
        const queries = [...apex.matchAll(/SELECT ([\s\S]+?)\s+FROM (\w+)([\s\S]*?)\]/g)];
        // 19 in the loader (requests twice: those in view, then the earlier ones they change), sendMessages'
        // messages and teachers, changesSince's entries, and loadHistory's entries and their undos.
        expect(queries.length).toBe(25);
        // DATA-39: every one of the loader's is of the one location asked for, itself or through its parent.
        const loading = [...apex.slice(apex.indexOf('records(Date fromDate'), apex.indexOf('applyChange(')).matchAll(/SELECT [\s\S]+?FROM (\w+)([\s\S]*?)\]/g)];
        for (const [, objectApi, rest] of loading.filter(([, api]) => api.startsWith('Kvell_'))) {
            const path = objectApi === 'Kvell_Center__c' ? 'Id = :here' : objectApi === 'Kvell_Special_Day_Room__c' ? 'Special_Day__c IN' : 'Center__c = :here';
            expect([objectApi, rest.includes(path)]).toEqual([objectApi, true]);
        }
        expect(loading.length).toBe(20);
        for (const [, fieldList, objectApi, rest] of queries) {
            expect([objectApi, /WITH USER_MODE/.test(rest)]).toEqual([objectApi, true]);
            const o = objects.find((x) => x.api === objectApi);
            expect([objectApi, Boolean(o)]).toEqual([objectApi, true]);
            // A lookup's own name may be read through it (who sent a message: Sent_By__r.Name; who edited it: Edited_By__r.FirstName).
            const lookups = o.fields.filter((f) => text(f.doc, 'type') === 'Lookup').flatMap((f) => ['Name', 'FirstName'].map((n) => f.file.replace('__c.field-meta.xml', `__r.${n}`)));
            const known = new Set(['Id', 'Name', 'CreatedDate', 'CreatedById', 'CreatedBy.FirstName', 'CreatedBy.Name', ...o.fields.map((f) => f.file.replace('.field-meta.xml', '')), ...lookups, ...(AT_A_LOCATION.includes(objectApi) ? [] : ['Teacher__r.Center__c', 'Teacher__r.Center__r.Name'])]);
            for (const field of fieldList.split(',').map((f) => f.trim())) {
                expect([objectApi, field, known.has(field)]).toEqual([objectApi, field, true]);
            }
        }
        const access = [...permissionSet.getElementsByTagName('classAccesses')].map((c) => text(c, 'apexClass'));
        // The screens' Apex, who can open a location among it (ACCESS-46), and the connector's REST door (API-2) so an admin, not only a system administrator, can use it.
        // KvellFormLink: Setup's form link (FORM-26, FORM-27). KvellPeople: People and access, which asks who may at every call. KvellMove: the page of the move, for whoever opened it alone. KvellOnePerson: one person's jobs, which asks who may at every call.
        expect(access).toEqual(['KvellAccess', 'KvellApi', 'KvellController', 'KvellFile', 'KvellFormLink', 'KvellMove', 'KvellOnePerson', 'KvellPeople']);
        const saves = [...apex.matchAll(/\b(insert|update|upsert|delete|merge)\b(\s+as\s+user)?\s+\w+;/gi)];
        expect(saves.map((m) => [m[1], Boolean(m[2])])).toEqual([['update', true]]); // sendMessages' results; a cover is saved only by the door (HIST-19)
        expect(apex).not.toMatch(/Database\.(insert|update|upsert|delete)/);
    });

    test('DATA-1 DATA-5 every field kvellRecords reads from the loader\'s answer is one the loader queries', () => {
        const apex = fs.readFileSync(path.join(root, 'classes/KvellController.cls'), 'utf8');
        const body = /Map<String, List<SObject>> records\(Date fromDate, Date toDate, Id here, Date firstDay\) \{([\s\S]+?)\n {4}\}/.exec(apex)[1];
        // Each list the loader answers with, and each query that fills it, separately: a query in the
        // answer itself, or one put into a list it answers with (the earlier requests added to requests).
        // A lookup's own name, Sent_By__r.Name, counts as Sent_By__r.
        const fieldsOf = (query) => new Set(/SELECT ([\s\S]+?)\s+FROM \w+/.exec(query)[1].split(',').map((f) => f.trim().split('.')[0]));
        const lists = {};
        for (const [, list, inline, variable] of body.matchAll(/result\.put\('(\w+)', (?:(\[\s*SELECT [\s\S]+?FROM \w+)|(\w+)\))/g)) {
            lists[list] = inline
                ? [fieldsOf(inline)]
                : [...body.matchAll(new RegExp(`\\b${variable}(?: =|\\.addAll\\()\\s*\\[\\s*(SELECT [\\s\\S]+?FROM \\w+)`, 'g'))].map((m) => fieldsOf(m[1]));
        }
        expect(lists.requests.length).toBe(2);
        expect(Object.values(lists).every((queries) => queries.length > 0)).toBe(true);
        expect(Object.keys(lists).length).toBe(19);
        // toCenterData given one record in each list, noting every field it reads.
        const read = {};
        const record = (list) => new Proxy({}, { get: (target, key) => (typeof key === 'string' ? (read[list] ??= new Set()).add(key) && undefined : undefined) });
        toCenterData(Object.fromEntries(Object.keys(lists).map((list) => [list, [record(list)]])));
        expect(Object.keys(read).sort()).toEqual(Object.keys(lists).sort());
        for (const [list, fields] of Object.entries(read)) {
            lists[list].forEach((queried, n) => {
                for (const field of fields) expect([list, n, field, queried.has(field)]).toEqual([list, n, field, true]);
            });
        }
    });

    test('ACCESS-3 ACCESS-9 ACCESS-37 ACCESS-40 a special day, a special program and its days, and an age group can be removed by any admin, whoever made them (two admins, D93, D114), with no View All or Modify All on anything', () => {
        const perms = [...permissionSet.getElementsByTagName('objectPermissions')];
        // They belong to their location, not to whoever made them, so nothing needs View All or Modify
        // All, which would see past the wall between locations.
        for (const p of perms) expect([text(p, 'object'), text(p, 'viewAllRecords'), text(p, 'modifyAllRecords')]).toEqual([text(p, 'object'), 'false', 'false']);
        for (const api of ['Kvell_Special_Day__c', 'Kvell_Program__c', 'Kvell_Program_Day__c', 'Kvell_Age_Group__c', 'Kvell_Message_Template__c']) {
            const p = perms.find((x) => text(x, 'object') === api);
            const grants = ['allowRead', 'allowCreate', 'allowEdit', 'allowDelete'].map((g) => text(p, g));
            expect([api, grants]).toEqual([api, ['true', 'true', 'true', 'true']]);
        }
        const door = fs.readFileSync(path.join(root, 'classes/KvellDoor.cls'), 'utf8');
        const allowed = /OBJECTS = new Set<String>\{([^}]+)\}/.exec(door)[1];
        for (const api of ['Kvell_Program__c', 'Kvell_Program_Day__c', 'Kvell_Age_Group__c', 'Kvell_Room_Age_Group__c']) expect(allowed).toContain(api);
    });

    test('DATA-38 ACCESS-39 MSG-501 MSG-502 the center\'s message wording is one object for both kinds, the center\'s (any admin changes or removes it), written only through the door; a message may be about no day', () => {
        const o = objects.find((x) => x.api === 'Kvell_Message_Template__c');
        expect(o.fields.map((f) => f.file.replace('.field-meta.xml', '')).sort()).toEqual(['Body__c', 'Center__c', 'Fields__c', 'Kind__c', 'Subject__c']);
        const kind = o.fields.find((f) => f.file === 'Kind__c.field-meta.xml').doc;
        expect([...kind.getElementsByTagName('value')].map((v) => text(v, 'fullName'))).toEqual(['Change', 'Update', 'Back', 'Room', 'Own', 'Approved', 'Not approved']);
        expect(text(kind, 'restricted')).toBe('true');
        expect([text(o.doc, 'sharingModel'), text(o.doc, 'externalSharingModel')]).toEqual(['ControlledByParent', 'ControlledByParent']);
        expect(text(o.fields.find((f) => f.file === 'Body__c.field-meta.xml').doc, 'type')).toBe('LongTextArea');
        const door = fs.readFileSync(path.join(root, 'classes/KvellDoor.cls'), 'utf8');
        expect(/OBJECTS = new Set<String>\{([^}]+)\}/.exec(door)[1]).toContain('Kvell_Message_Template__c');
        // MSG-49: a message the admin wrote may be about no day, and is told apart from Kvell's drafts.
        const message = objects.find((x) => x.api === 'Kvell_Message__c');
        expect(text(message.fields.find((f) => f.file === 'Date__c.field-meta.xml').doc, 'required')).toBe('false');
        const kinds = [...message.fields.find((f) => f.file === 'Kind__c.field-meta.xml').doc.getElementsByTagName('value')].map((v) => text(v, 'fullName'));
        // MSG-501: a room message is its own kind, apart from the teacher's own day's.
        expect(kinds).toEqual(['New', 'Update', 'Written', 'Room', 'Time off']);
    });

    test('SETUP-150 a special day keeps the mark of the school-calendar event it came from: a text field the admin may write, read with the records and kept in a Kvell file', () => {
        const o = objects.find((x) => x.api === 'Kvell_Special_Day__c');
        const field = o.fields.find((f) => f.file === 'From_Calendar__c.field-meta.xml').doc;
        expect([text(field, 'type'), text(field, 'length'), text(field, 'required')]).toEqual(['Text', '255', 'false']);
        const perm = [...permissionSet.getElementsByTagName('fieldPermissions')].find((p) => text(p, 'field') === 'Kvell_Special_Day__c.From_Calendar__c');
        expect([text(perm, 'readable'), text(perm, 'editable')]).toEqual(['true', 'true']);
        const controller = fs.readFileSync(path.join(root, 'classes/KvellController.cls'), 'utf8');
        expect(controller).toMatch(/Skipped_Dates__c, From_Calendar__c FROM Kvell_Special_Day__c/);
        const file = fs.readFileSync(path.join(root, 'classes/KvellFile.cls'), 'utf8');
        expect(file).toMatch(/'specialDays' => new List<String>\{ 'Kvell_Special_Day__c', '[^']*From_Calendar__c'/);
        // Read as the screens' `fromCalendar`; a day added by hand reads as none.
        const days = (d) => toCenterData({ centers: [{ Id: 'c1' }], specialDays: [{ Id: 's1', Date__c: '2026-12-21', Name: 'Winter break', ...d }] }).center.specialDays[0].fromCalendar;
        expect([days({ From_Calendar__c: '1 a b uid:x' }), days({})]).toEqual(['1 a b uid:x', null]);
    });

    test('SETUP-155 an event a calendar file added days for is its own record of its location, one per school year, read with the records, saved through the door and kept in a Kvell file', () => {
        const o = objects.find((x) => x.api === 'Kvell_Calendar_Event__c');
        const center = o.fields.find((f) => f.file === 'Center__c.field-meta.xml').doc;
        expect([text(center, 'type'), text(center, 'referenceTo')]).toEqual(['MasterDetail', 'Kvell_Center__c']);
        const fields = ['Dates_Print__c', 'Event_Key__c', 'Event_Print__c', 'First_Day__c', 'Last_Day__c'];
        expect(o.fields.map((f) => f.file.replace('.field-meta.xml', '')).sort()).toEqual(['Center__c', ...fields]);
        for (const f of fields) {
            const perm = [...permissionSet.getElementsByTagName('fieldPermissions')].find((p) => text(p, 'field') === `Kvell_Calendar_Event__c.${f}`);
            expect([f, text(perm, 'readable'), text(perm, 'editable')]).toEqual([f, 'true', 'true']);
        }
        const p = [...permissionSet.getElementsByTagName('objectPermissions')].find((x) => text(x, 'object') === 'Kvell_Calendar_Event__c');
        expect(['allowRead', 'allowCreate', 'allowEdit', 'allowDelete', 'modifyAllRecords', 'viewAllRecords'].map((g) => text(p, g))).toEqual(['true', 'true', 'true', 'true', 'false', 'false']);
        expect(objects.find((x) => x.api === 'Kvell_Center__c').fields.some((f) => f.file === 'Calendar_Events__c.field-meta.xml')).toBe(false);
        const door = fs.readFileSync(path.join(root, 'classes/KvellDoor.cls'), 'utf8');
        expect(/OBJECTS = new Set<String>\{([^}]+)\}/.exec(door)[1]).toContain('Kvell_Calendar_Event__c');
        expect(fs.readFileSync(path.join(root, 'classes/KvellLocations.cls'), 'utf8')).toMatch(/'Kvell_Calendar_Event__c' => 'Center__c'/);
        expect(fs.readFileSync(path.join(root, 'classes/KvellFile.cls'), 'utf8')).toMatch(/'calendarEvents' => new List<String>\{ 'Kvell_Calendar_Event__c', 'Name, Event_Key__c, First_Day__c, Last_Day__c, Event_Print__c, Dates_Print__c' \}/);
        const read = toCenterData({ calendarEvents: [{ Id: 'e1', Name: 'Winter break', Event_Key__c: 'uid:a', First_Day__c: '2026-12-21', Last_Day__c: '2026-12-25', Event_Print__c: 'p', Dates_Print__c: 'd' }] }).calendarEvents;
        expect(read).toEqual([{ id: 'e1', name: 'Winter break', key: 'uid:a', first: '2026-12-21', last: '2026-12-25', eventPrint: 'p', datesPrint: 'd' }]);
        expect(toRecordFields('calendarEvent', { id: 'e1', ...read[0] }).fields).toEqual({ Id: 'e1', Name: 'Winter break', Event_Key__c: 'uid:a', First_Day__c: '2026-12-21', Last_Day__c: '2026-12-25', Event_Print__c: 'p', Dates_Print__c: 'd' });
    });

    test('DATA-33 a special program and the days it is placed on hold what the rules read, refusing what the rules refuse', () => {
        const fieldsOf = (api) => objects.find((o) => o.api === api).fields.map((f) => f.file.replace('.field-meta.xml', '')).sort();
        const rulesOf = (api) => objects.find((o) => o.api === api).rules.map((r) => r.file.replace('.validationRule-meta.xml', '')).sort();
        const field = (api, name) => objects.find((o) => o.api === api).fields.find((f) => f.file === `${name}.field-meta.xml`).doc;
        expect(fieldsOf('Kvell_Program__c')).toEqual(['Active__c', 'Age_Group__c', 'Center__c', 'Child_Count__c', 'End_Time__c', 'Place__c', 'Room__c', 'Staff_Needed__c', 'Start_Time__c']);
        expect(fieldsOf('Kvell_Program_Day__c')).toEqual(['Center__c', 'Date__c', 'End_Time__c', 'Program__c', 'Repeat_Until__c', 'Skipped_Dates__c', 'Start_Time__c']);
        expect(rulesOf('Kvell_Program__c')).toEqual(['End_After_Start', 'Need_One_Way', 'On_Five_Minutes', 'Room_Or_Place']);
        expect(rulesOf('Kvell_Program_Day__c')).toEqual(['End_After_Start', 'On_Five_Minutes', 'Repeat_After_Date']);
        expect(text(field('Kvell_Program__c', 'Active__c'), 'defaultValue')).toBe('true');
        expect([text(field('Kvell_Program__c', 'Place__c'), 'type'), text(field('Kvell_Program__c', 'Place__c'), 'length')]).toEqual(['Text', '80']);
        // A program a day or a cover names can't be deleted from under them; the door removes its days first (ACT-68).
        for (const [api, name, target] of [['Kvell_Program_Day__c', 'Program__c', 'Kvell_Program__c'], ['Kvell_Cover__c', 'Program__c', 'Kvell_Program__c'], ['Kvell_Program__c', 'Room__c', 'Kvell_Room__c'], ['Kvell_Program__c', 'Age_Group__c', 'Kvell_Age_Group__c']]) {
            const f = field(api, name);
            expect([api, name, text(f, 'type'), text(f, 'referenceTo'), text(f, 'deleteConstraint')]).toEqual([api, name, 'Lookup', target, 'Restrict']);
        }
        expect(text(field('Kvell_Program_Day__c', 'Program__c'), 'required')).toBe('true');
        const need = objects.find((o) => o.api === 'Kvell_Program__c').rules.find((r) => r.file.startsWith('Need_One_Way'));
        // Both is refused; neither is kept, so an age group removed (ROOMS-47) can leave a program with no need, shown "?" (R28).
        expect(text(need.doc, 'errorConditionFormula')).toMatch(/^\(NOT\(ISBLANK\(Staff_Needed__c\)\) && NOT\(ISBLANK\(Age_Group__c\)\)\)/);
    });

    test('DATA-37 a special program needs a room or a place (one of the two), and an age group needs a child count of 1 or more', () => {
        const rule = (name) => objects.find((o) => o.api === 'Kvell_Program__c').rules.find((r) => r.file === `${name}.validationRule-meta.xml`).doc;
        expect(text(rule('Room_Or_Place'), 'errorConditionFormula')).toBe('ISBLANK(Room__c) = ISBLANK(Place__c)');
        expect(text(rule('Room_Or_Place'), 'errorMessage')).toBe('Choose either a room or a place.');
        expect(text(rule('Need_One_Way'), 'errorConditionFormula')).toBe('(NOT(ISBLANK(Staff_Needed__c)) && NOT(ISBLANK(Age_Group__c))) || (NOT(ISBLANK(Age_Group__c)) && (ISBLANK(Child_Count__c) || Child_Count__c < 1))');
        expect(text(rule('Need_One_Way'), 'errorMessage')).toBe('Enter a number of staff, or an age group and its number of children, not both.');
        expect(text(rule('Need_One_Way'), 'active')).toBe('true');
    });

    test('DATA-42 R36 DATA-46 a usual block says how it repeats: every week by default, or chosen dates (no weekday, dates needed); every few weeks is kept only for old blocks, and there is no first date', () => {
        const usual = objects.find((o) => o.api === 'Kvell_Usual_Block__c');
        const f = (name) => usual.fields.find((x) => x.file === `${name}.field-meta.xml`).doc;
        const values = (doc) => [...doc.getElementsByTagName('value')].map((v) => [text(v, 'fullName'), text(v, 'default')]);
        expect(values(f('Repeats__c'))).toEqual([['Every Week', 'true'], ['Every 2 Weeks', 'false'], ['Every 3 Weeks', 'false'], ['Every 4 Weeks', 'false'], ['On Chosen Dates', 'false']]);
        // D163: the old values stay so an old block is kept as it was, marked as no longer used.
        const labels = [...f('Repeats__c').getElementsByTagName('value')].map((v) => text(v, 'label'));
        expect(labels.filter((l) => l.includes('no longer used'))).toEqual(['Every 2 Weeks (no longer used)', 'Every 3 Weeks (no longer used)', 'Every 4 Weeks (no longer used)']);
        expect(usual.fields.some((x) => x.file === 'First_Date__c.field-meta.xml')).toBe(false);
        expect([text(f('Dates__c'), 'type'), text(f('Weekday__c'), 'required')]).toEqual(['LongTextArea', 'false']);
        expect(values(f('Kind__c')).map((v) => v[0])).toContain('Available');
        const rule = (name) => usual.rules.find((r) => r.file === `${name}.validationRule-meta.xml`).doc;
        expect(text(rule('Weekday_Needed'), 'errorConditionFormula')).toBe('NOT(ISPICKVAL(Repeats__c, "On Chosen Dates")) && ISPICKVAL(Weekday__c, "")');
        expect(usual.rules.some((r) => r.file === 'First_Date_Needed.validationRule-meta.xml')).toBe(false);
        expect(text(rule('Dates_Needed'), 'errorConditionFormula')).toBe('ISPICKVAL(Repeats__c, "On Chosen Dates") && ISBLANK(Dates__c)');
        // The door's cover check reads the repeat as the rules do, and never counts availability.
        const apex = fs.readFileSync(path.join(root, 'classes/KvellDoor.cls'), 'utf8');
        expect(apex).toContain("if (b.Kind__c == 'Available' ||");
        expect(apex).toContain('repeatsOnto(');
    });

    test('DATA-45 R38 TEACH-61 a cover may name the absent teacher it stands in for, a lookup cleared if that teacher goes; admin is a role', () => {
        const cover = objects.find((o) => o.api === 'Kvell_Cover__c');
        const f = cover.fields.find((x) => x.file === 'Stands_In_For__c.field-meta.xml').doc;
        expect(['type', 'referenceTo', 'required', 'deleteConstraint'].map((k) => text(f, k))).toEqual(['Lookup', 'Kvell_Teacher__c', 'false', 'SetNull']);
        const perm = [...permissionSet.getElementsByTagName('fieldPermissions')].find((p) => text(p, 'field') === 'Kvell_Cover__c.Stands_In_For__c');
        expect([text(perm, 'readable'), text(perm, 'editable')]).toEqual(['true', 'true']);
        const role = objects.find((o) => o.api === 'Kvell_Teacher__c').fields.find((x) => x.file === 'Role__c.field-meta.xml').doc;
        expect([...role.getElementsByTagName('value')].map((v) => text(v, 'fullName'))).toEqual(['Lead', 'Assistant', 'Float', 'Substitute', 'Admin']);
        // The door sets it only on a cover it makes, and checks the teacher named.
        const apex = fs.readFileSync(path.join(root, 'classes/KvellDoor.cls'), 'utf8');
        expect(apex).toContain('c.Stands_In_For__c = standsInFor;');
    });

    test('DATA-48 R43 a day change hangs off its teacher, with its kind, its usual times and its times that day, each pair both or neither', () => {
        const change = objects.find((o) => o.api === 'Kvell_Day_Change__c');
        const field = (name) => change.fields.find((x) => x.file === `${name}.field-meta.xml`).doc;
        expect(['type', 'referenceTo'].map((k) => text(field('Teacher__c'), k))).toEqual(['MasterDetail', 'Kvell_Teacher__c']);
        expect([text(field('Date__c'), 'type'), text(field('Date__c'), 'required')]).toEqual(['Date', 'true']);
        expect([...field('Kind__c').getElementsByTagName('value')].map((v) => text(v, 'fullName'))).toEqual(['Break', 'Planning', 'Hours']);
        for (const name of ['Usual_Start_Time__c', 'Usual_End_Time__c', 'Start_Time__c', 'End_Time__c']) expect([name, text(field(name), 'type'), text(field(name), 'required')]).toEqual([name, 'Time', 'false']);
        expect(change.rules.map((r) => r.file).sort()).toEqual(['End_After_Start', 'On_Five_Minutes', 'Times_Both_Or_Neither', 'Usual_Or_Times'].map((n) => `${n}.validationRule-meta.xml`));
        const perms = [...permissionSet.getElementsByTagName('objectPermissions')].find((p) => text(p, 'object') === 'Kvell_Day_Change__c');
        expect(['allowCreate', 'allowRead', 'allowEdit', 'allowDelete'].map((k) => text(perms, k))).toEqual(['true', 'true', 'true', 'true']);
        // The door may write it, and the location's records come with it, dated.
        const apex = (name) => fs.readFileSync(path.join(root, `classes/${name}.cls`), 'utf8');
        expect(apex('KvellDoor')).toContain("'Kvell_Day_Change__c'");
        expect(apex('KvellController')).toMatch(/FROM Kvell_Day_Change__c\s+WHERE Teacher__r\.Center__c = :here AND Date__c >= :fromDate AND Date__c <= :toDate/);
    });

    test('DATA-53 R47 the center holds the teacher form\'s rules, and a special day whether it takes new time off, read and written', () => {
        const field = (api, file) => objects.find((o) => o.api === api).fields.find((x) => x.file === `${file}.field-meta.xml`).doc;
        expect(['type', 'precision', 'scale', 'required'].map((k) => text(field('Kvell_Center__c', 'Notice_Needed__c'), k))).toEqual(['Number', '4', '0', 'false']);
        expect(['type', 'length'].map((k) => text(field('Kvell_Center__c', 'Form_Words__c'), k))).toEqual(['Text', '255']);
        expect(['type', 'defaultValue'].map((k) => text(field('Kvell_Center__c', 'Note_Room_Out__c'), k))).toEqual(['Checkbox', 'false']);
        expect(['type', 'defaultValue'].map((k) => text(field('Kvell_Special_Day__c', 'No_New_Time_Off__c'), k))).toEqual(['Checkbox', 'false']);
        for (const f of ['Kvell_Center__c.Notice_Needed__c', 'Kvell_Center__c.Form_Words__c', 'Kvell_Center__c.Note_Room_Out__c', 'Kvell_Special_Day__c.No_New_Time_Off__c']) {
            const perms = [...permissionSet.getElementsByTagName('fieldPermissions')].find((p) => text(p, 'field') === f);
            expect([f, ...['readable', 'editable'].map((k) => text(perms, k))]).toEqual([f, 'true', 'true']);
        }
        const apex = (name) => fs.readFileSync(path.join(root, `classes/${name}.cls`), 'utf8');
        expect(apex('KvellController')).toMatch(/Notice_Needed__c, Form_Words__c, Note_Room_Out__c[^;]*FROM Kvell_Center__c/);
        expect(apex('KvellController')).toMatch(/No_New_Time_Off__c[^;]*FROM Kvell_Special_Day__c/);
        expect(apex('KvellFile')).toMatch(/'Kvell_Center__c', '[^']*Notice_Needed__c, Form_Words__c, Note_Room_Out__c/);
        expect(apex('KvellFile')).toMatch(/'Kvell_Special_Day__c', '[^']*No_New_Time_Off__c/);
    });

    test('DATA-54 D199 the center holds telling the teacher and its contact; a request may be Not approved, a message about time off, a wording either', () => {
        const field = (api, file) => objects.find((o) => o.api === api).fields.find((x) => x.file === `${file}.field-meta.xml`).doc;
        expect(['type', 'length', 'required'].map((k) => text(field('Kvell_Center__c', 'Center_Contact__c'), k))).toEqual(['Text', '255', 'false']);
        expect(['type', 'defaultValue'].map((k) => text(field('Kvell_Center__c', 'Tell_Teacher__c'), k))).toEqual(['Checkbox', 'false']);
        const values = (api, file) => [...field(api, file).getElementsByTagName('value')].map((v) => text(v, 'fullName'));
        expect(values('Kvell_Request__c', 'Status__c')).toEqual(['New', 'Accepted', 'Set aside', 'Replaced', 'Not approved']);
        expect(values('Kvell_Message__c', 'Kind__c')).toContain('Time off');
        for (const f of ['Kvell_Center__c.Center_Contact__c', 'Kvell_Center__c.Tell_Teacher__c']) {
            const perms = [...permissionSet.getElementsByTagName('fieldPermissions')].find((p) => text(p, 'field') === f);
            expect([f, ...['readable', 'editable'].map((k) => text(perms, k))]).toEqual([f, 'true', 'true']);
        }
        const apex = (name) => fs.readFileSync(path.join(root, `classes/${name}.cls`), 'utf8');
        expect(apex('KvellController')).toMatch(/Center_Contact__c, Tell_Teacher__c[^;]*FROM Kvell_Center__c/);
        // Done requests are read while they matter, as accepted ones are, so Time off's Done shows them.
        expect(apex('KvellController')).toMatch(/Status__c IN \('Accepted', 'Not approved'\)/);
        expect(apex('KvellFile')).toMatch(/'Kvell_Center__c', '[^']*Center_Contact__c, Tell_Teacher__c/);
    });

    test('DATA-55 DATA-56 D199 the center holds whether teachers may email requests; a request may come by a teacher\'s own email', () => {
        const field = (api, file) => objects.find((o) => o.api === api).fields.find((x) => x.file === `${file}.field-meta.xml`).doc;
        expect(['type', 'defaultValue'].map((k) => text(field('Kvell_Center__c', 'Teachers_Email__c'), k))).toEqual(['Checkbox', 'false']);
        expect([...field('Kvell_Request__c', 'Source__c').getElementsByTagName('value')].map((v) => text(v, 'fullName'))).toEqual(['Email', 'Paste', 'Upload', 'Form', 'Teacher email']);
        const perms = [...permissionSet.getElementsByTagName('fieldPermissions')].find((p) => text(p, 'field') === 'Kvell_Center__c.Teachers_Email__c');
        expect(['readable', 'editable'].map((k) => text(perms, k))).toEqual(['true', 'true']);
        const apex = (name) => fs.readFileSync(path.join(root, `classes/${name}.cls`), 'utf8');
        expect(apex('KvellController')).toMatch(/Teachers_Email__c[^;]*FROM Kvell_Center__c/);
        expect(apex('KvellFile')).toMatch(/'Kvell_Center__c', '[^']*Teachers_Email__c/);
        // DATA-56: the teacher form switched off, read by the form itself (FORM-24).
        expect(['type', 'defaultValue'].map((k) => text(field('Kvell_Center__c', 'Form_Off__c'), k))).toEqual(['Checkbox', 'false']);
        const off = [...permissionSet.getElementsByTagName('fieldPermissions')].find((p) => text(p, 'field') === 'Kvell_Center__c.Form_Off__c');
        expect(['readable', 'editable'].map((k) => text(off, k))).toEqual(['true', 'true']);
        expect(apex('KvellController')).toMatch(/Form_Off__c[^;]*FROM Kvell_Center__c/);
        expect(apex('KvellFile')).toMatch(/'Kvell_Center__c', '[^']*Form_Off__c/);
        expect(apex('KvellTimeOffForm')).toMatch(/found\[0\]\.Form_Off__c == true \? null/);
        // LEAVE-82: the reply every sender who isn't an admin gets, word for word.
        expect(apex('KvellRequestEmail')).toContain("THANKS = 'Thanks. If this is a time-off request from a staff member, the office will see it.'");
    });

    test('DATA-52 R45 a meeting has the weeks of the cycle it is in, as a usual block does, read and written', () => {
        const meeting = objects.find((o) => o.api === 'Kvell_Meeting__c');
        const weeks = meeting.fields.find((x) => x.file === 'Weeks__c.field-meta.xml').doc;
        expect(['type', 'length', 'required'].map((k) => text(weeks, k))).toEqual(['Text', '40', 'false']);
        const perms = [...permissionSet.getElementsByTagName('fieldPermissions')].find((p) => text(p, 'field') === 'Kvell_Meeting__c.Weeks__c');
        expect(['readable', 'editable'].map((k) => text(perms, k))).toEqual(['true', 'true']);
        const apex = (name) => fs.readFileSync(path.join(root, `classes/${name}.cls`), 'utf8');
        expect(apex('KvellController')).toMatch(/Weeks__c[^;]*FROM Kvell_Meeting__c/);
        expect(apex('KvellFile')).toMatch(/'Kvell_Meeting__c', '[^']*Weeks__c/);
    });

    test('DATA-51 R46 a day change of kind Hours joins a shift switch\'s people by a key of up to 40 characters', () => {
        const change = objects.find((o) => o.api === 'Kvell_Day_Change__c');
        const key = change.fields.find((x) => x.file === 'Switch_Key__c.field-meta.xml').doc;
        expect(['type', 'length', 'required'].map((k) => text(key, k))).toEqual(['Text', '40', 'false']);
        const perms = [...permissionSet.getElementsByTagName('fieldPermissions')].find((p) => text(p, 'field') === 'Kvell_Day_Change__c.Switch_Key__c');
        expect(['readable', 'editable'].map((k) => text(perms, k))).toEqual(['true', 'true']);
        const apex = (name) => fs.readFileSync(path.join(root, `classes/${name}.cls`), 'utf8');
        expect(apex('KvellController')).toMatch(/Switch_Key__c[^;]*FROM Kvell_Day_Change__c/);
    });

    test('DATA-49 R44 a meeting is one record a person, hanging off its teacher, with its name, key, repeat and times', () => {
        const meeting = objects.find((o) => o.api === 'Kvell_Meeting__c');
        const field = (name) => meeting.fields.find((x) => x.file === `${name}.field-meta.xml`).doc;
        expect(['type', 'referenceTo'].map((k) => text(field('Teacher__c'), k))).toEqual(['MasterDetail', 'Kvell_Teacher__c']);
        expect(['type', 'length', 'required'].map((k) => text(field('Label__c'), k))).toEqual(['Text', '80', 'true']);
        expect(['type', 'required'].map((k) => text(field('Meeting_Key__c'), k))).toEqual(['Text', 'true']);
        expect([...field('Repeats__c').getElementsByTagName('value')].map((v) => text(v, 'fullName'))).toEqual(['Every Week', 'On Chosen Dates']);
        expect(meeting.rules.map((r) => r.file).sort()).toEqual(['Dates_Needed', 'End_After_Start', 'On_Five_Minutes', 'Until_After_From', 'Weekday_Needed'].map((n) => `${n}.validationRule-meta.xml`));
        const perms = [...permissionSet.getElementsByTagName('objectPermissions')].find((p) => text(p, 'object') === 'Kvell_Meeting__c');
        expect(['allowCreate', 'allowRead', 'allowEdit', 'allowDelete'].map((k) => text(perms, k))).toEqual(['true', 'true', 'true', 'true']);
        const apex = (name) => fs.readFileSync(path.join(root, `classes/${name}.cls`), 'utf8');
        expect(apex('KvellDoor')).toContain("'Kvell_Meeting__c'");
        expect(apex('KvellController')).toMatch(/FROM Kvell_Meeting__c\s+WHERE Teacher__r\.Center__c = :here AND \(Effective_Until__c = null OR Effective_Until__c >= :fromDate\)/);
    });

    test('ACCESS-38 a cover names exactly one room or one special program: Salesforce refuses anything else, and so does the door in words', () => {
        const cover = objects.find((o) => o.api === 'Kvell_Cover__c');
        expect(text(cover.fields.find((f) => f.file === 'Room__c.field-meta.xml').doc, 'required')).toBe('false');
        const rule = cover.rules.find((r) => r.file === 'Room_Or_Program.validationRule-meta.xml');
        expect(text(rule.doc, 'errorConditionFormula')).toBe('ISBLANK(Room__c) = ISBLANK(Program__c)');
        const apex = fs.readFileSync(path.join(root, 'classes/KvellDoor.cls'), 'utf8');
        expect(apex).toContain("if (roomId != null && programId != null) throw new RefusalException('Choose ' + aWord('room', 'room') + ' or ' + aWord('program', 'special program') + ', not both.');");
        expect(apex).toContain("if (roomId == null && programId == null) throw new RefusalException('Choose ' + aWord('room', 'room') + '.');");
    });

    test('ACCESS-20 ACCESS-21 an admin may only read and create the history and the support log, never edit or delete them', () => {
        const perms = [...permissionSet.getElementsByTagName('objectPermissions')];
        for (const api of READ_AND_CREATE_ONLY) {
            const p = perms.find((x) => text(x, 'object') === api);
            const grants = ['allowRead', 'allowCreate', 'allowEdit', 'allowDelete', 'modifyAllRecords', 'viewAllRecords'].map((g) => text(p, g));
            expect([api, grants]).toEqual([api, ['true', 'true', 'false', 'false', 'false', 'false']]);
        }
    });

    test('ACCESS-53 erasing widens no permission set: no set edits or deletes the history or the support log, Erased__c is read-only, and only KvellErase writes it', () => {
        const dir = path.join(root, 'permissionsets');
        for (const file of fs.readdirSync(dir)) {
            const doc = parse(path.join(dir, file));
            for (const p of doc.getElementsByTagName('objectPermissions')) {
                if (!READ_AND_CREATE_ONLY.includes(text(p, 'object'))) continue;
                expect([file, text(p, 'object'), ['allowEdit', 'allowDelete', 'modifyAllRecords'].map((g) => text(p, g))]).toEqual([file, text(p, 'object'), ['false', 'false', 'false']]);
            }
            for (const p of doc.getElementsByTagName('fieldPermissions')) {
                if (text(p, 'field') === 'Kvell_Teacher__c.Erased__c') expect([file, text(p, 'editable')]).toEqual([file, 'false']);
            }
        }
        const admin = [...permissionSet.getElementsByTagName('fieldPermissions')].find((p) => text(p, 'field') === 'Kvell_Teacher__c.Erased__c');
        expect([text(admin, 'readable'), text(admin, 'editable')]).toEqual(['true', 'false']);
        // Comments, text and inline queries left out: what is left sets Erased__c only by assigning it or putting it.
        const code = (src) => src.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\/\/[^\n]*/g, ' ').replace(/\[\s*SELECT\b[^\]]*\]/gi, ' ');
        const classes = path.join(root, 'classes');
        const writers = fs.readdirSync(classes).filter((f) => f.endsWith('.cls') && !f.endsWith('Test.cls') && f !== 'KvellTestLocations.cls')
            .filter((f) => /Erased__c\s*=(?!=)|put\(\s*'Erased__c'/i.test(code(fs.readFileSync(path.join(classes, f), 'utf8'))));
        expect(writers).toEqual(['KvellErase.cls']);
        // Its only writes are in system mode, inside its one class without sharing, after the overseer is checked.
        const erase = fs.readFileSync(path.join(classes, 'KvellErase.cls'), 'utf8');
        expect(erase).toMatch(/public with sharing class KvellErase/);
        expect(erase.match(/without sharing class (\w+)/g)).toEqual(['without sharing class Eraser']);
        const [outside, inside] = erase.split('without sharing class Eraser');
        expect(outside).not.toMatch(/SYSTEM_MODE|\bas system\b|^\s*(insert|update|upsert|delete|merge)\b/m);
        for (const [q] of outside.matchAll(/\[\s*SELECT [\s\S]+?\]/g)) expect([q, /WITH USER_MODE/.test(q)]).toEqual([q, true]);
        for (const [q] of inside.matchAll(/\[\s*SELECT [\s\S]+?\]/g)) expect([q, /WITH SYSTEM_MODE/.test(q)]).toEqual([q, true]);
        expect(inside).not.toMatch(/\b(insert|delete|upsert|merge)\b/);
        for (const m of inside.matchAll(/^\s*(?:if \([^)]*\)\s*)?update\b(.*)/gm)) expect(m[1]).toMatch(/^ as system\b/);
        // The erasing's way in checks who asks first, and in a center moved over that they open the location; the only other (a file's erased people) marks only teachers just made, and empties them.
        const body = outside.slice(outside.indexOf('public static Map<String, Object> erase('));
        expect(body.split('\n')[1].trim()).toBe('mustBeAllowed();');
        const firstOf = (name) => outside.slice(outside.search(new RegExp(`public static [\\w<>, ]+ ${name}\\(`))).split('\n    }')[0].split('\n')[1].trim();
        expect(firstOf('mustBeAllowed')).toMatch(/^if \(!KvellAccess\.canErase\(\)\) throw new KvellDoor\.RefusalException\(/);
        expect(firstOf('carryOut')).toBe('mustBeAllowed();');
        expect(body.indexOf('if (KvellLocations.isRefused(location))')).toBeGreaterThan(0);
        expect(body.indexOf('if (KvellLocations.isRefused(location))')).toBeLessThan(body.indexOf('KvellLocations.idOf('));
        expect(body.indexOf('KvellLocations.idOf(')).toBeLessThan(body.indexOf('\n    }'));
        expect(outside.slice(outside.indexOf('public static void keepErased(')).split('\n    }')[0]).toMatch(/CreatedById == me/);
        // In a department they may not open: asked first too, before anything is read; what is planned is looked for the same, and a whole refusal says none of it.
        const elsewhere = bare(fs.readFileSync(path.join(classes, 'KvellEraseElsewhere.cls'), 'utf8'));
        const first = (name) => elsewhere.slice(elsewhere.indexOf(` ${name}(`)).split('\n')[1].trim();
        expect(first('find')).toBe('if (!KvellAccessStore.movedOver() || !KvellAccess.canErase()) throw new KvellDoor.RefusalException(ONLY);');
        expect(first('erase')).toBe('KvellErase.mustBeAllowed();');
        for (const [q] of elsewhere.matchAll(/\[\s*SELECT [\s\S]+?\]/g)) expect([q, /WITH SYSTEM_MODE/.test(q)]).toEqual([q, true]);
        const plans = (src) => src.match(/\(SELECT \w+ FROM \w+__r WHERE [^)]+\)/g);
        expect(plans(elsewhere)).toHaveLength(6);
        expect(plans(elsewhere)).toEqual(plans(erase));
        expect(elsewhere).not.toMatch(/@AuraEnabled|@RestResource|@InvocableMethod|\b(global|webservice)\b/i);
        expect([...elsewhere.replace(/\bFOR UPDATE\b/g, '').matchAll(/\b(insert|update|upsert|delete|undelete|merge)\b[^;'"]*;/gi)].map(([m]) => m)).toEqual(['insert as system lines;']);
        // DATA-82: what it reads and writes for someone's other jobs asks who may first, too.
        for (const name of ['held', 'plansOf', 'log']) expect([name, elsewhere.slice(elsewhere.search(new RegExp(`public static [\\w<>, ]+ ${name}\\(`))).split('\n')[1].trim()]).toEqual([name, 'KvellErase.mustBeAllowed();']);
        const using = (name) => shippedApex().filter(([f, src]) => f !== 'KvellErase.cls' && f !== 'KvellEraseElsewhere.cls' && new RegExp(`\\b${name}\\b`).test(bare(src))).map(([f]) => f).sort();
        expect(using('KvellEraseElsewhere')).toEqual(['KvellDoor.cls', 'KvellPeople.cls']);
        expect(using('KvellErase\\.carryOut')).toEqual([]);
        // The support lines whose detail holds what came from outside are the ones KvellRequestEmail writes.
        const where = (src) => /SUSPICIOUS_WHERE = '([^']+)'/.exec(src)[1];
        expect(where(erase)).toBe(where(fs.readFileSync(path.join(classes, 'KvellRequestEmail.cls'), 'utf8')));
    });

    test('ACCESS-5 HIST-1 Kvell\'s door reads and saves only as the signed-in person, with sharing, and writes only Kvell\'s objects', () => {
        const apex = fs.readFileSync(path.join(root, 'classes/KvellDoor.cls'), 'utf8');
        expect(apex).toMatch(/public with sharing class KvellDoor/);
        const queries = [...apex.matchAll(/\[\s*SELECT ([\s\S]+?)\s+FROM (\w+)([\s\S]*?)\]/g)];
        expect(queries.length).toBeGreaterThan(5);
        for (const [, , objectApi, rest] of queries) {
            expect([objectApi, /WITH USER_MODE/.test(rest), objects.some((o) => o.api === objectApi)]).toEqual([objectApi, true, true]);
        }
        // Built queries run with the person's access; every save is "as user", or in user mode.
        for (const m of apex.matchAll(/Database\.(\w+)\(([^;]*);/g)) {
            if (['setSavepoint', 'rollback', 'SaveResult', 'Error'].includes(m[1])) continue;
            expect([m[1], /AccessLevel\.USER_MODE/.test(m[2])]).toEqual([m[1], true]);
        }
        for (const m of apex.matchAll(/^\s*(?:if \([^)]*\)\s*)?(insert|update|upsert|delete|merge)\b(.*);/gm)) expect([m[0].trim(), /^\s+as user\b/.test(m[2])]).toEqual([m[0].trim(), true]);
        expect(apex).not.toMatch(/without sharing|Database\.query\(/);
        // History and the support log are written only by the door itself, never as a step a screen sends.
        const allowed = /OBJECTS = new Set<String>\{([^}]+)\}/.exec(apex)[1];
        for (const api of READ_AND_CREATE_ONLY) expect(allowed).not.toContain(api);
        // The answers the door shares (support codes, the center's words) read and save the same way.
        const answers = fs.readFileSync(path.join(root, 'classes/KvellAnswers.cls'), 'utf8');
        expect(answers).toMatch(/public with sharing class KvellAnswers/);
        const answerQueries = [...answers.matchAll(/\[\s*SELECT ([\s\S]+?)\s+FROM (\w+)([\s\S]*?)\]/g)];
        expect(answerQueries.map(([, , objectApi, rest]) => [objectApi, /WITH USER_MODE/.test(rest)])).toEqual([['Kvell_Support_Log__c', true], ['Kvell_Support_Log__c', true], ['Kvell_Center__c', true], ['Kvell_Center__c', true]]);
        const answerSaves = [...answers.matchAll(/^\s*(?:if \([^)]*\)\s*)?(insert|update|upsert|delete|merge)\b(.*)$/gm)];
        expect(answerSaves.map((m) => m[0].trim())).toEqual(['insert as user new Kvell_Support_Log__c(Code__c = code, Where__c = place, Detail__c = KvellText.shorten(detail, 32768));', 'insert as user new Kvell_Support_Log__c(']);
        expect(answers).not.toMatch(/without sharing|Database\./);
    });

    test('HIST-21 where a record belongs, and whether there is any location, is told even of one the admin can\'t see: one class without sharing, in system mode, answering ids or yes or no, and removing a location (ACCESS-48)', () => {
        const apex = fs.readFileSync(path.join(root, 'classes/KvellLocations.cls'), 'utf8');
        expect(apex).toMatch(/public with sharing class KvellLocations/);
        expect(apex.match(/without sharing class (\w+)/g)).toEqual(['without sharing class Everywhere']);
        const [inside, beyond] = apex.split('without sharing class Everywhere');
        expect(inside).not.toMatch(/SYSTEM_MODE/);
        expect([beyond.match(/SYSTEM_MODE/g).length, /USER_MODE/.test(beyond)]).toEqual([13, false]);
        expect(beyond.match(/^ {8}\S.*\{$/gm).map((l) => l.trim())).toEqual(['Map<Id, Id> of(Set<Id> ids) {', 'Boolean any() {', 'Set<Id> openTo(Set<Id> people) {', 'Set<Id> limited(List<Kvell_Center__c> locations) {', 'void remove(Id location) {', 'Boolean empty(Id location, Integer most) {', 'Boolean changedSince(Id location, Datetime since, String o) {', 'Set<Id> requestsAt(Id location) {', 'Set<Id> inUse(List<Kvell_Center__c> locations) {']);
    });

    test('FILE-1 FILE-3 a Kvell file holds every field the loader reads, in user mode, and its class only reads', () => {
        const file = fs.readFileSync(path.join(root, 'classes/KvellFile.cls'), 'utf8');
        expect(file).toMatch(/public with sharing class KvellFile/);
        expect(file).toContain('AccessLevel.USER_MODE');
        expect(file).not.toMatch(/SYSTEM_MODE|without sharing|\b(insert|update|upsert|delete|merge)\b/);
        const fieldsOf = (list) => list.split(',').map((f) => f.trim()).filter((f) => f !== 'Id' && f !== 'Kvell_Email__c' && !f.endsWith('CreatedById') && f !== 'Edited_By__c');
        const held = new Map([...file.matchAll(/new List<String>\{ '(\w+)', '([^']+)' \}/g)].map((m) => [m[1], fieldsOf(m[2])]));
        const apex = fs.readFileSync(path.join(root, 'classes/KvellController.cls'), 'utf8');
        const loads = [...apex.slice(apex.indexOf('records(Date fromDate'), apex.indexOf('applyChange(')).matchAll(/SELECT ([\s\S]+?)\s+FROM (Kvell_\w+)/g)];
        expect(loads.length).toBe(20);
        for (const [, fields, api] of loads) expect([api, fieldsOf(fields).filter((f) => !held.get(api).includes(f))]).toEqual([api, []]);
    });

    test('DATA-5 the loader only reads', () => {
        const apex = fs.readFileSync(path.join(root, 'classes/KvellController.cls'), 'utf8');
        const loader = apex.slice(apex.indexOf('loadCenter('), apex.indexOf('applyChange('));
        expect(loader.length).toBeGreaterThan(500);
        expect(loader).not.toMatch(/\b(insert|update|upsert|delete|merge)\b|Database\./i);
    });

    test('HIST-1 HIST-19 a cover has one way in: the door, never an Apex method of its own', () => {
        const apex = fs.readFileSync(path.join(root, 'classes/KvellController.cls'), 'utf8');
        expect(apex).not.toMatch(/addCover|coverFor|new Kvell_Cover__c\b/);
        const door = fs.readFileSync(path.join(root, 'classes/KvellDoor.cls'), 'utf8');
        expect(door).not.toMatch(/KvellController\./);
    });

    test('ACCESS-4 the Kvell tab opens the Salesforce app, and the admin permission set shows it', () => {
        const tab = parse(path.join(root, 'tabs/Kvell.tab-meta.xml'));
        const component = text(tab, 'lwcComponent');
        expect(['js', 'ts'].some((ext) => fs.existsSync(path.join(screensDir, component, `${component}.${ext}`)))).toBe(true);
        const tabs = [...permissionSet.getElementsByTagName('tabSettings')].map((t) => [text(t, 'tab'), text(t, 'visibility')]);
        expect(tabs).toEqual([['Kvell', 'Visible']]);
    });

    test('DATA-8 both kinds of link carry a unique, case-sensitive key of 40 characters that Kvell fills, never required', () => {
        for (const api of ['Kvell_Room_Age_Group__c', 'Kvell_Special_Day_Room__c']) {
            const key = objects.find((o) => o.api === api).fields.find((f) => f.file === 'Unique_Key__c.field-meta.xml');
            const facts = ['type', 'unique', 'caseSensitive', 'length', 'required', 'externalId'].map((t) => text(key.doc, t));
            expect([api, facts]).toEqual([api, ['Text', 'true', 'true', '40', 'false', 'false']]);
        }
        // The only unique fields on links, so a duplicate refusal of a link can only mean the link exists.
        for (const api of ['Kvell_Room_Age_Group__c', 'Kvell_Special_Day_Room__c']) {
            const unique = objects.find((o) => o.api === api).fields.filter((f) => text(f.doc, 'unique') === 'true').map((f) => f.file);
            expect([api, unique]).toEqual([api, ['Unique_Key__c.field-meta.xml']]);
        }
        const backfill = fs.readFileSync(path.join(repo, 'salesforce/skills/deploy-to-org/backfill-link-keys.apex'), 'utf8');
        for (const api of ['Kvell_Room_Age_Group__c', 'Kvell_Special_Day_Room__c']) expect(backfill).toContain(api);
        expect(backfill).toMatch(/Room__c \+ ':' \+ link\.Age_Group__c/);
        expect(backfill).toMatch(/Special_Day__c \+ ':' \+ link\.Room__c/);
    });

    test('ACCESS-10 admins reach Kvell through its own app: standard navigation, Kvell blue, the Kvell tab its only tab', () => {
        expect(fs.readdirSync(path.join(root, 'applications'))).toEqual(['Kvell.app-meta.xml']);
        const app = parse(path.join(root, 'applications/Kvell.app-meta.xml'));
        expect([text(app, 'label'), text(app, 'navType'), text(app, 'uiType')]).toEqual(['Kvell', 'Standard', 'Lightning']);
        expect([...app.getElementsByTagName('tabs')].map((t) => t.textContent)).toEqual(['Kvell']);
        const blue = /--kv-blue:\s*(#[0-9a-f]{6})/i.exec(fs.readFileSync(path.join(screensDir, 'kvellStyles/kvellStyles.css'), 'utf8'))[1];
        expect(text(app, 'headerColor').toLowerCase()).toBe(blue.toLowerCase());
        expect(fs.existsSync(path.join(root, 'tabs/Kvell.tab-meta.xml'))).toBe(true);
    });

    test('ACCESS-11 only Kvell Admin shows the Kvell app, and it is nobody\'s default app', () => {
        const visible = [...permissionSet.getElementsByTagName('applicationVisibilities')].map((a) => [text(a, 'application'), text(a, 'visible')]);
        expect(visible).toEqual([['Kvell', 'true']]);
        for (const a of permissionSet.getElementsByTagName('applicationVisibilities')) expect(a.getElementsByTagName('default')).toHaveLength(0);
    });

    test('ACCESS-1 one permission set gives every grant to people, the overseer\'s and the form\'s guest set are the only others, and no profile is shipped', () => {
        const everything = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
            e.isDirectory() ? everything(path.join(dir, e.name)) : [e.name]);
        const grants = everything(path.join(repo, 'salesforce/force-app'))
            .filter((f) => /\.(profile|permissionset|permissionsetgroup|mutingpermissionset|sharingRules|role)-meta\.xml$/.test(f));
        expect(grants.sort()).toEqual(['Kvell_Admin.permissionset-meta.xml', 'Kvell_Overseer.permissionset-meta.xml', 'Kvell_Time_Off_Form.permissionset-meta.xml']);
    });

    test('ACCESS-42 ACCESS-44 a location not kept to the people chosen is shared by Kvell\'s own trigger, with everyone inside the org and nobody outside, and a share that fails is never passed over', () => {
        expect(fs.existsSync(path.join(root, 'sharingRules'))).toBe(false); // an unmanaged package may not carry one
        const trigger = fs.readFileSync(path.join(root, 'triggers/KvellCenter.trigger'), 'utf8');
        expect(trigger).toMatch(/on Kvell_Center__c \(before insert, before update, after insert, after update, before delete, after undelete\)/);
        // KIND-8: the sheet first, before a save. Then a center moved over is asked about; in any other, today's lines run as they were.
        expect(trigger.slice(trigger.indexOf(') {') + 3).replace(/\s+/g, ' ').trim()).toBe('if (Trigger.isBefore && !Trigger.isDelete) KvellSheets.check(Trigger.new, Trigger.oldMap); '
            + 'if (KvellAccessStore.movedOver()) KvellAccessDepartments.saving(Trigger.operationType, Trigger.isDelete ? Trigger.old : Trigger.new, Trigger.oldMap); '
            + 'else if (Trigger.isDelete) KvellLocations.keep(Trigger.old); else if (Trigger.isAfter) KvellAccess.share(Trigger.new); else if (Trigger.isInsert) KvellLocations.begin(Trigger.new); }');
        const apex = fs.readFileSync(path.join(root, 'classes/KvellAccess.cls'), 'utf8');
        const share = apex.slice(apex.indexOf('static void share('), apex.indexOf('/** Text as a person'));
        expect(share).toContain("[SELECT Id FROM Group WHERE Type = 'Organization' WITH SYSTEM_MODE]");
        expect(share).not.toMatch(/\bcatch\b|,\s*false\s*[,)]/);
        // The script for locations there before the trigger shares them just the same, and stops when refused.
        const script = fs.readFileSync(path.join(__dirname, './skills/private-locations/share-locations.apex'), 'utf8');
        for (const part of ["Type = 'Organization'", 'RowCause.Every_Kvell_Admin__c', "AccessLevel = 'Edit'"]) expect(script).toContain(part);
        expect(script).not.toMatch(/\bcatch\b|Database\./);
        // A location there before the box was, its box unticked, stays everyone's.
        const center = objects.find((o) => o.api === 'Kvell_Center__c');
        expect(text(center.fields.find((f) => f.file === 'Only_People_Chosen__c.field-meta.xml').doc, 'defaultValue')).toBe('false');
        expect([text(center.doc, 'sharingModel'), text(center.doc, 'externalSharingModel')]).toEqual(['Private', 'Private']);
    });

    test('ACCESS-45 ACCESS-40 Kvell Overseer opens every location and nothing else; no other set sees past a location', () => {
        const set = parse(path.join(root, 'permissionsets/Kvell_Overseer.permissionset-meta.xml'));
        expect([...set.getElementsByTagName('objectPermissions')].map((p) => [text(p, 'object'), text(p, 'viewAllRecords'), text(p, 'modifyAllRecords')])).toEqual([['Kvell_Center__c', 'true', 'true']]);
        expect([...set.getElementsByTagName('customPermissions')].map((p) => [text(p, 'name'), text(p, 'enabled')])).toEqual([['Kvell_Overseer', 'true']]);
        // It reads the box saying which are limited, so its holder can run the script that shares the rest.
        expect([...set.getElementsByTagName('fieldPermissions')].map((p) => [text(p, 'field'), text(p, 'editable')])).toEqual([['Kvell_Center__c.Only_People_Chosen__c', 'false']]);
        for (const tag of ['classAccesses', 'userPermissions', 'pageAccesses']) expect(set.getElementsByTagName(tag)).toHaveLength(0);
        for (const other of ['Kvell_Admin', 'Kvell_Time_Off_Form']) {
            const doc = parse(path.join(root, `permissionsets/${other}.permissionset-meta.xml`));
            for (const p of doc.getElementsByTagName('objectPermissions')) expect([other, text(p, 'object'), text(p, 'viewAllRecords'), text(p, 'modifyAllRecords')]).toEqual([other, text(p, 'object'), 'false', 'false']);
            expect([other, doc.getElementsByTagName('customPermissions').length, text(doc.documentElement, 'name') === 'Kvell_Overseer']).toEqual([other, 0, false]);
        }
    });

    test('ACCESS-43 ACCESS-46 who can open a location: every query and save is in system mode, changes only through the door, and only after the checks', () => {
        const apex = fs.readFileSync(path.join(root, 'classes/KvellAccess.cls'), 'utf8');
        expect(apex).toMatch(/public without sharing class KvellAccess/);
        for (const [q] of apex.matchAll(/\[\s*SELECT [\s\S]+?\]/g)) expect([q, /WITH SYSTEM_MODE/.test(q)]).toEqual([q, true]);
        expect(apex.match(/@AuraEnabled\s+public static \S+ \S+ \w+/g).join()).toMatch(/whoCanOpen$/);
        const calls = fs.readdirSync(path.join(root, 'classes')).filter((f) => f.endsWith('.cls') && !f.endsWith('Test.cls') && /KvellAccess\.change\(/.test(fs.readFileSync(path.join(root, 'classes', f), 'utf8')));
        expect(calls).toEqual(['KvellDoor.cls']);
        expect(apex.match(/\bcatch\b/g)).toHaveLength(1); // text that isn't an Id
        const change = apex.slice(apex.indexOf('> change(Id location')).split('\n').slice(1, 3);
        expect(change[0].trim()).toBe("if (KvellAccessStore.movedOver()) throw new KvellDoor.RefusalException(IN_PEOPLE + ' Nothing was saved.');");
        expect(change[1]).toContain('if (!isOverseer())');
    });

    // The teacher's time-off form (D65, docs/protocol/form.md, docs/SECURITY.md).
    const formSet = parse(path.join(root, 'permissionsets/Kvell_Time_Off_Form.permissionset-meta.xml'));
    const formApex = fs.readFileSync(path.join(root, 'classes/KvellTimeOffForm.cls'), 'utf8');
    const FORM_FIELDS = ['End_Date__c', 'End_Time__c', 'From__c', 'Kind__c', 'Start_Date__c', 'Start_Time__c', 'Text__c'];

    test('ACCESS-28 the form\'s guest set grants only creating a request: its fields, its page and its Apex, nothing else', () => {
        const objectPerms = [...formSet.getElementsByTagName('objectPermissions')];
        // Reading locations is what Salesforce requires of whoever makes what belongs to one; none is
        // shared with a guest (ACCESS-30), and the set grants no field of one.
        expect(objectPerms.map((p) => text(p, 'object'))).toEqual(['Kvell_Center__c', 'Kvell_Request__c']);
        const grants = objectPerms.map((o) => ['allowRead', 'allowCreate', 'allowEdit', 'allowDelete', 'viewAllRecords', 'modifyAllRecords'].map((g) => text(o, g)));
        expect(grants).toEqual([['true', 'false', 'false', 'false', 'false', 'false'], ['true', 'true', 'false', 'false', 'false', 'false']]);
        const fields = [...formSet.getElementsByTagName('fieldPermissions')].map((p) => text(p, 'field'));
        expect(fields.sort()).toEqual(FORM_FIELDS.map((f) => `Kvell_Request__c.${f}`));
        expect([...formSet.getElementsByTagName('classAccesses')].map((c) => text(c, 'apexClass'))).toEqual(['KvellTimeOffForm']);
        expect([...formSet.getElementsByTagName('pageAccesses')].map((c) => text(c, 'apexPage'))).toEqual(['KvellRobots', 'KvellTimeOff']);
        const allowed = new Set(['classAccesses', 'description', 'fieldPermissions', 'hasActivationRequired', 'label', 'objectPermissions', 'pageAccesses']);
        expect([...formSet.documentElement.children].map((e) => e.tagName).filter((t) => !allowed.has(t))).toEqual([]);
        // The Apex test builds its guest from the same list, so it tests what ships.
        const testList = /FORM_FIELDS = new List<String>\{([^}]*)\}/.exec(fs.readFileSync(path.join(root, 'classes/KvellTimeOffFormTest.cls'), 'utf8'))[1];
        expect(testList.match(/'(\w+)'/g).map((s) => s.slice(1, -1)).sort()).toEqual(FORM_FIELDS);
        expect(fs.existsSync(path.join(root, 'pages/KvellTimeOff.page'))).toBe(true);
    });

    test('ACCESS-29 FORM-23 the form\'s Apex runs as the guest; only its Guarded class steps outside, and the page gets back an outcome only, and a refusal\'s words', () => {
        expect(formApex).toMatch(/public with sharing class KvellTimeOffForm/);
        expect(formApex.match(/without sharing class (\w+)/g)).toEqual(['without sharing class Guarded']);
        const guarded = formApex.slice(formApex.indexOf('without sharing class Guarded'));
        const outside = formApex.slice(0, formApex.indexOf('without sharing class Guarded'));
        expect(outside).not.toMatch(/\[\s*SELECT|\b(insert|update|upsert|delete|merge)\s+\w+;|Database\.(insert|update|upsert|delete|query)/i);
        expect(outside).toMatch(/Security\.stripInaccessible\(AccessType\.CREATABLE/);
        expect([...guarded.matchAll(/\[\s*SELECT ([\s\S]+?)\]/g)].map((m) => /WITH SYSTEM_MODE/.test(m[1]))).toEqual([true, true, true, true, true, true, true]);
        expect(guarded.match(/Database\.\w+/g)).toEqual(['Database.insert', 'Database.insert']); // the request; the support log's line on a shared key (FORM-25)
        expect(formApex.match(/@AuraEnabled\(cacheable=false\)\s+public static (\w+) (\w+)/).slice(1)).toEqual(['Answer', 'send']);
        expect(formApex.match(/@AuraEnabled public [^;]+;/g)).toEqual(['@AuraEnabled public String outcome;', '@AuraEnabled public Map<String, String> errors = new Map<String, String>();', '@AuraEnabled public String message;']);
    });

    test('ACCESS-30 every Kvell object is private to people outside the org (a detail through its private parent), so a guest sees no record', () => {
        for (const o of objects) {
            const isDetail = o.fields.some((f) => text(f.doc, 'type') === 'MasterDetail');
            expect([o.api, text(o.doc, 'externalSharingModel')]).toEqual([o.api, isDetail ? 'ControlledByParent' : 'Private']);
        }
    });

    test('FORM-11 Kvell ships no site, community or guest assignment: turning the form on is a center\'s own step', () => {
        const dirs = fs.readdirSync(root);
        for (const d of ['sites', 'experiences', 'networks', 'digitalExperiences', 'siteDotComSites', 'profiles']) expect([d, dirs.includes(d)]).toEqual([d, false]);
        const site = fs.readFileSync(path.join(repo, 'salesforce/skills/deploy-to-org/time-off-site/sites/Kvell_Time_Off.site-meta.xml'), 'utf8');
        expect(site).toMatch(/<active>false<\/active>/);
        expect(site).toMatch(/<indexPage>KvellTimeOff<\/indexPage>/);
        expect(site).toMatch(/<clickjackProtectionLevel>SameOriginOnly<\/clickjackProtectionLevel>/);
    });

    test('FORM-25 the form opens only by a location\'s private link, kept where no one is granted it, and asks search engines to list nothing', () => {
        // The keys live in a list custom setting no permission set grants, so the guest can't read them.
        const setting = parse(path.join(objectsDir, 'Kvell_Form_Link__c/Kvell_Form_Link__c.object-meta.xml'));
        expect([text(setting, 'customSettingsType'), text(setting, 'visibility')]).toEqual(['List', 'Protected']);
        expect(fs.readdirSync(path.join(objectsDir, 'Kvell_Form_Link__c/fields')).sort()).toEqual(['Key__c.field-meta.xml', 'Location__c.field-meta.xml']);
        for (const file of fs.readdirSync(path.join(root, 'permissionsets'))) {
            const xml = fs.readFileSync(path.join(root, 'permissionsets', file), 'utf8');
            expect([file, /Kvell_Form_Link__c|customSettingAccesses/.test(xml)]).toEqual([file, false]);
        }
        // The page checks the key first, then the call checks it again, by digest, every character compared.
        const page = fs.readFileSync(path.join(root, 'pages/KvellTimeOff.page'), 'utf8');
        expect(page).toMatch(/<apex:page controller="KvellTimeOffForm" action="\{!open\}"/);
        expect(page).toContain("{ location: '{!JSENCODE($CurrentPage.parameters.key)}' }");
        expect(page).not.toContain('parameters.location');
        expect(page).toContain('<meta name="robots" content="noindex, nofollow" />');
        expect(page).toContain('<meta name="referrer" content="no-referrer" />');
        expect(formApex).toContain("getHeaders().put('X-Robots-Tag', 'noindex, nofollow')");
        expect(formApex).toContain("getHeaders().put('Referrer-Policy', 'no-referrer')");
        // A link without the key is answered in place, with nothing on it: no redirect, no path of the site's own.
        expect(formApex).not.toMatch(/setRedirect|FileNotFound/);
        expect(page).toMatch(/<apex:outputPanel layout="none" rendered="\{!known\}">\s*<html/);
        expect(formApex).toMatch(/Id here = guarded\.location\(location\);/);
        expect(formApex).toMatch(/Id wanted = byKey\(key\);/);
        expect(formApex).toMatch(/differ = differ \| \(a\.charAt\(i\) \^ b\.charAt\(i\)\)/);
        expect(formApex).toMatch(/Crypto\.generateDigest\('SHA-256'/);
        // robots.txt, named on the site.
        const robots = fs.readFileSync(path.join(root, 'pages/KvellRobots.page'), 'utf8');
        expect(robots).toMatch(/contentType="text\/plain; charset=utf-8"[^>]*>User-agent: \*\nDisallow: \/\n<\/apex:page>/);
        const site = fs.readFileSync(path.join(repo, 'salesforce/skills/deploy-to-org/time-off-site/sites/Kvell_Time_Off.site-meta.xml'), 'utf8');
        expect(site).toMatch(/<robotsTxtPage>KvellRobots<\/robotsTxtPage>/);
    });

    test('FORM-26 FORM-27 only Kvell Admin reaches Setup\'s form link calls, never the guest; a new key comes from Crypto and its site is the form\'s', () => {
        const link = fs.readFileSync(path.join(root, 'classes/KvellFormLink.cls'), 'utf8');
        expect(link).toMatch(/public with sharing class KvellFormLink/);
        expect([...link.matchAll(/@AuraEnabled\s+public static (.+?) (\w+)\(([^)]*)\)/g)].map((m) => [m[1], m[2], m[3]])).toEqual([
            ['Map<String, Object>', 'readLink', 'String locationId'], ['Map<String, Object>', 'replaceLink', 'String locationId']
        ]);
        expect(link).toMatch(/Crypto\.generateAesKey\(256\)/);
        expect(link).toMatch(/KvellAccess\.holders\(KvellAccess\.ADMIN_SET\)\.contains\(UserInfo\.getUserId\(\)\)/);
        const site = fs.readFileSync(path.join(repo, 'salesforce/skills/deploy-to-org/time-off-site/sites/Kvell_Time_Off.site-meta.xml'), 'utf8');
        expect(link).toContain(`SITE_NAME = '${/<masterLabel>([^<]+)</.exec(site)[1].replace(/ /g, '_')}'`);
        // Not the guest's: the form's set grants only the form's own class (ACCESS-28).
        expect(fs.readFileSync(path.join(root, 'permissionsets/Kvell_Time_Off_Form.permissionset-meta.xml'), 'utf8')).not.toContain('KvellFormLink');
    });

    test('ACCESS-25 who sent a forwarded email is looked up without sharing, so an admin is known even where Users are private, and no screen can ask', () => {
        expect(fs.readFileSync(path.join(root, 'classes/KvellRequestEmail.cls'), 'utf8')).not.toMatch(/\bFROM (User|PermissionSetAssignment)\b/i);
        const apex = fs.readFileSync(path.join(root, 'classes/KvellAccess.cls'), 'utf8');
        expect(apex).toMatch(/public without sharing class KvellAccess/);
        expect([...apex.matchAll(/@AuraEnabled[^\n]*\s+public static \S+(?: \S+)? (\w+)\(/g)].map((m) => m[1])).toEqual(['whoCanOpen']);
        expect(apex).not.toMatch(/@(RestResource|Http|InvocableMethod|RemoteAction)|\b(global|webservice)\b/i);
    });

    test('ACCESS-26 ACCESS-49 Kvell\'s email service runs its handler, takes no attachments, and drops mail whose sender can\'t be proved', () => {
        expect(fs.readdirSync(path.join(root, 'emailservices'))).toEqual(['Kvell_Requests.xml-meta.xml']);
        const service = parse(path.join(root, 'emailservices/Kvell_Requests.xml-meta.xml'));
        expect([text(service, 'functionName'), text(service, 'apexClass'), text(service, 'isActive')]).toEqual(['Kvell_Requests', 'KvellRequestEmail', 'true']);
        expect(text(service, 'attachmentOption')).toBe('None');
        expect([text(service, 'isAuthenticationRequired'), text(service, 'authenticationFailureAction')]).toEqual(['true', 'Discard']);
        expect(fs.existsSync(path.join(root, 'classes/KvellRequestEmail.cls'))).toBe(true);
        // Its address is an org setting made in Setup (salesforce/skills/deploy-to-org), never shipped.
        expect(service.getElementsByTagName('emailServicesAddresses')).toHaveLength(0);
    });

    test('DATA-63 DATA-64 DATA-66 D235 D280 the ID number is the old employee number field under its new label, the center keeps its last number in one record of its own, and one class without sharing makes and checks them', () => {
        const field = (api, file) => objects.find((o) => o.api === api).fields.find((x) => x.file === `${file}.field-meta.xml`).doc;
        expect(['type', 'length', 'label', 'required'].map((k) => text(field('Kvell_Teacher__c', 'Employee_Number__c'), k))).toEqual(['Text', '40', 'ID Number', 'false']);
        // The last is not on a location: no field of Kvell_Center__c holds it, and no permission set or Apex names one.
        expect(objects.find((o) => o.api === 'Kvell_Center__c').fields.map((f) => f.file)).not.toContain('Last_Id_Number__c.field-meta.xml');
        expect(['type', 'precision', 'scale', 'required'].map((k) => text(field('Kvell_Id_Series__c', 'Last__c'), k))).toEqual(['Number', '15', '0', 'false']);
        // The key makes it one record for the whole org: unique, required, case-insensitive, so two first adds can't make two.
        expect(['type', 'length', 'required', 'unique', 'caseSensitive'].map((k) => text(field('Kvell_Id_Series__c', 'Key__c'), k))).toEqual(['Text', '20', 'true', 'true', 'false']);
        // A field marked required can't be in a permission set; the other may be read, not changed.
        const perms = [...permissionSet.getElementsByTagName('fieldPermissions')];
        const grant = (f) => perms.find((p) => text(p, 'field') === f);
        expect(['readable', 'editable'].map((k) => text(grant('Kvell_Teacher__c.Employee_Number__c'), k))).toEqual(['true', 'true']);
        expect(['readable', 'editable'].map((k) => text(grant('Kvell_Id_Series__c.Last__c'), k))).toEqual(['true', 'false']);
        expect(grant('Kvell_Id_Series__c.Key__c')).toBeUndefined();
        expect(grant('Kvell_Center__c.Last_Id_Number__c')).toBeUndefined();
        const apex = (name) => fs.readFileSync(path.join(root, `classes/${name}.cls`), 'utf8');
        for (const name of fs.readdirSync(path.join(root, 'classes')).filter((f) => f.endsWith('.cls'))) expect([name, apex(name.replace('.cls', ''))]).not.toEqual([name, expect.stringContaining('Last_Id_Number__c')]);
        expect(apex('KvellFile')).toMatch(/kind == 'idLast'/);
        const numbers = apex('KvellIdNumbers');
        expect(numbers).toMatch(/public with sharing class KvellIdNumbers/);
        expect(numbers.match(/without sharing class (\w+)/g)).toEqual(['without sharing class Everywhere']);
        // Only the one series record is locked, before numbers are read, so two changes at once can't make one twice; no location is.
        expect(numbers).toMatch(/SELECT Id, Last__c FROM Kvell_Id_Series__c WHERE Key__c = :KEY WITH SYSTEM_MODE FOR UPDATE/);
        expect(numbers).not.toMatch(/FROM Kvell_Center__c/);
        const [outside, inside] = numbers.split('without sharing class Everywhere');
        expect(outside).not.toMatch(/\bSELECT\b[^\n]*\bFROM\b|\b(insert|update|upsert|delete|merge)\b\s+as/);
        expect(inside.match(/\bupdate as system\b/g)).toHaveLength(2);
        // The door asks it to number whatever a teacher's step, a Kvell file or an Undo needs, locking first, and saves the last once at the end.
        const door = apex('KvellDoor');
        expect(door.match(/\bnumberLegacy\(\);/g)).toHaveLength(3); // its own helper, the change and the Undo
        expect(door.match(/KvellIdNumbers\.flush\(\)/g)).toHaveLength(2);
        expect(door.indexOf('if (touchesNumbers(steps)) numbersLocked();')).toBeGreaterThan(0);
        expect(door.indexOf('if (touchesNumbers(steps)) numbersLocked();')).toBeLessThan(door.indexOf('for (Object raw : steps) {\n            Map<String, Object> step = (Map<String, Object>) raw;\n            String op'));
        // The deploy step numbers existing centers.
        expect(fs.readFileSync(path.join(__dirname, 'skills', 'deploy-to-org', 'SKILL.md'), 'utf8')).toContain('KvellIdNumbers.numberWaiting()');
    });

    // ---------- what is kept of who may do what, once a center is moved over (docs/engineering/access-salesforce.md) ----------

    const shippedApex = () => ['classes', 'triggers'].flatMap((dir) => fs.readdirSync(path.join(root, dir)).filter((f) => /\.(cls|trigger)$/.test(f)).map((f) => [f, fs.readFileSync(path.join(root, dir, f), 'utf8')]))
        .filter(([, src]) => !/^@IsTest\b/im.test(src.slice(0, src.search(/\bclass\b.*\{|\btrigger \w+ on\b/))));
    // Apex with its comments taken out. (No block comment here: protocol.test.js would pair it with the '/**' in quotes above, and miss the tests between.)
    const bare = (src) => src.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\/\/.*$/gm, ' ');

    test('DATA-70 no permission set names the access records, their entries, the move, who is joined or any field of them, and nothing shows, searches or tracks them', () => {
        expect(NOBODYS.filter((api) => !objects.some((o) => o.api === api))).toEqual([]);
        for (const file of fs.readdirSync(path.join(root, 'permissionsets'))) {
            expect([file, /Kvell_(Access(_Entry)?|Move|Person_Job)__c/.test(fs.readFileSync(path.join(root, 'permissionsets', file), 'utf8'))]).toEqual([file, false]);
        }
        for (const o of objects.filter((x) => NOBODYS.includes(x.api))) {
            expect([o.api, ...['sharingModel', 'externalSharingModel', 'enableReports', 'enableSearch', 'enableHistory', 'enableFeeds', 'enableActivities'].map((t) => text(o.doc, t))])
                .toEqual([o.api, 'Private', 'Private', 'false', 'false', 'false', 'false', 'false']);
            for (const f of o.fields) expect([f.file, text(f.doc, 'trackHistory')]).toEqual([f.file, 'false']);
        }
        expect(fs.readdirSync(path.join(root, 'tabs'))).toEqual(['Kvell.tab-meta.xml']);
    });

    test('the access records are one record, whose key is always center, and an entry\'s place is held once', () => {
        const access = objects.find((o) => o.api === 'Kvell_Access__c');
        const entry = objects.find((o) => o.api === 'Kvell_Access_Entry__c');
        const facts = (o, name, tags) => tags.map((t) => text(o.fields.find((f) => f.file === `${name}.field-meta.xml`).doc, t));
        expect(access.fields.map((f) => f.file.replace('.field-meta.xml', '')).sort()).toEqual(['Body_1__c', 'Body_2__c', 'Body_3__c', 'Body_4__c', 'Key__c', 'Seen_Past__c', 'Shares_At__c']);
        expect(entry.fields.map((f) => f.file.replace('.field-meta.xml', '')).sort()).toEqual(['Alone__c', 'Body__c', 'Seq__c', 'User__c', 'What__c']);
        expect(facts(access, 'Key__c', ['type', 'length', 'required', 'unique', 'caseSensitive'])).toEqual(['Text', '20', 'true', 'true', 'false']);
        expect(access.rules.map((r) => [r.file, text(r.doc, 'active'), text(r.doc, 'errorConditionFormula')])).toEqual([['Only_Center.validationRule-meta.xml', 'true', 'Key__c <> "center"']]);
        expect(facts(entry, 'Seq__c', ['type', 'precision', 'scale', 'required', 'unique'])).toEqual(['Number', '9', '0', 'true', 'true']);
        expect([facts(entry, 'What__c', ['type', 'length', 'externalId']), facts(entry, 'User__c', ['type', 'length', 'externalId'])]).toEqual([['Text', '40', 'true'], ['Text', '18', 'true']]);
        // The store cuts by the fields' own length, and holds the copies to theirs.
        const store = fs.readFileSync(path.join(root, 'classes/KvellAccessStore.cls'), 'utf8');
        expect(store).toContain('Integer most = 131072;');
        for (const [o, name] of [...[1, 2, 3, 4].map((n) => [access, `Body_${n}__c`]), [entry, 'Body__c']]) expect([name, ...facts(o, name, ['type', 'length'])]).toEqual([name, 'LongTextArea', '131072']);
        expect(store).toContain("What__c = copyOf(entry.get('What'), 40), User__c = copyOf(entry.get('User'), 18)");
    });

    test('a trigger on each of the two asks the store about every way of changing them', () => {
        for (const [name, api, ours] of [['KvellAccessRecords', 'Kvell_Access__c', 'Trigger.isUpdate || (Trigger.isInsert && KvellAccessStore.isBeginning())'], ['KvellAccessEntry', 'Kvell_Access_Entry__c', 'Trigger.isInsert || (Trigger.isUpdate && KvellAccessStore.isTakingOut())']]) {
            const trigger = bare(fs.readFileSync(path.join(root, `triggers/${name}.trigger`), 'utf8')).replace(/\s+/g, ' ').trim();
            expect(trigger).toBe(`trigger ${name} on ${api} (before insert, before update, before delete, after undelete) { KvellAccessStore.guard(Trigger.isDelete ? Trigger.old : Trigger.new, ${ours}); }`);
            expect(text(parse(path.join(root, `triggers/${name}.trigger-meta.xml`)), 'status')).toBe('Active');
        }
    });

    test('only KvellAccessStore touches the two, in system mode, and one way in it alone makes the record that moves a center over, which nothing removes', () => {
        const shipped = shippedApex();
        expect(shipped.length).toBeGreaterThan(10);
        expect(shipped.filter(([, src]) => /Kvell_Access(_Entry)?__/i.test(src)).map(([f]) => f).sort()).toEqual(['KvellAccessEntry.trigger', 'KvellAccessRecords.trigger', 'KvellAccessStore.cls']);
        const store = bare(fs.readFileSync(path.join(root, 'classes/KvellAccessStore.cls'), 'utf8'));
        expect(store).toMatch(/public without sharing class KvellAccessStore/);
        const queries = [...store.matchAll(/\[\s*SELECT [\s\S]+?\]/g)].map(([q]) => q);
        expect(queries).toHaveLength(23);
        for (const q of queries) expect([q, /WITH SYSTEM_MODE/.test(q)]).toEqual([q, true]);
        // No Apex test can see a lock held, one test being one transaction: one method alone locks the record, then finds the next entry's place, and save() looks for none.
        const queriesIn = (name) => queries.filter((q) => store.split(/(?=\b(?:public|private) static )/).find((m) => m.slice(0, m.indexOf(')')).includes(` ${name}(`)).includes(q));
        expect(queries.filter((q) => /FOR UPDATE/i.test(q))).toHaveLength(2); // the record's, and the copy's below
        expect(queriesIn('lock')).toEqual([]);
        for (const name of ['lock', 'lockToPutBack']) expect([name, store.slice(store.indexOf(` ${name}(`)).split('\n')[1].trim()]).toEqual([name, 'List<Kvell_Access__c> rows = lockedRows();']);
        expect(queriesIn('lockedRows')).toEqual([expect.stringMatching(/ FROM Kvell_Access__c WHERE Key__c = :KEY WITH SYSTEM_MODE FOR UPDATE\]$/), expect.stringMatching(/^\[SELECT Seq__c FROM Kvell_Access_Entry__c .*ORDER BY Seq__c DESC LIMIT 1\]$/)]);
        expect(queriesIn('read')).toEqual([expect.stringMatching(/ FROM Kvell_Access__c WHERE Key__c = :KEY WITH SYSTEM_MODE\]$/)]);
        expect(queriesIn('save')).toEqual([]);
        // What is found of the shares is kept without the lock, so its row is read with nothing of the records in it, and none of them can be written back.
        expect(queriesIn('keepFound')).toEqual(['[SELECT Id FROM Kvell_Access__c WHERE Key__c = :KEY WITH SYSTEM_MODE]']);
        expect(store.slice(store.indexOf('void keepFound('), store.indexOf('static String seenPast(')).match(/\w+__c(?= =)/g)).toEqual(['Key__c', 'Shares_At__c', 'Seen_Past__c']);
        // Its whole writing: the record it has locked, a new entry, the copy, what is put back, and what is found of the shares.
        const code = store.replace(/\[\s*SELECT [\s\S]+?\]/g, '[]');
        expect([...code.matchAll(/\b(insert|update|upsert|delete|undelete|merge)\b[^;]*;/gi)].map(([m]) => m)).toEqual([
            'update as system row;', 'insert as system entry;', // save
            'insert as system copy;', 'update as system copy;', // copy
            'insert as system row;', 'update as system row;', 'insert as system entries;', // putBack
            'insert as system row;', 'insert as system entries;', // moveOver
            'update as system row;', 'update as system changed;', // takeNamesOut
            'update as system row;' // keepFound
        ]);
        // The record is made in one method, under its own flag, only where there is none, and read back; and KvellMove alone calls it, once.
        const begins = store.slice(store.indexOf('void moveOver(')).split('\n    }')[0];
        expect(begins).toMatch(/if \(movedOver\(\) \|\| center == null \|\| firstEntries\.isEmpty\(\)\) throw new UnreadableException\(\);/);
        expect(begins).toMatch(/beginning = true;\s+saving = true;\s+try \{\s+insert as system row;\s+insert as system entries;\s+copy\(row, entries\.size\(\) - 1\);\s+\} finally \{\s+saving = false;\s+beginning = false;/);
        expect(begins.trim()).toMatch(/if \(!same\) throw new UnreadableException\(\);$/);
        expect(store.match(/beginning = (true|record == null);/g)).toEqual(['beginning = record == null;', 'beginning = true;']); // putBack's, only where there is none, and moveOver's
        const begun = shipped.filter(([, src]) => /\bKvellAccessStore\s*\.\s*moveOver\b/i.test(bare(src)));
        expect(begun.map(([f, src]) => [f, bare(src).match(/KvellAccessStore\s*\.\s*moveOver\(/gi).length])).toEqual([['KvellMove.cls', 1]]);
        // The copy goes with every save of the records, and besides only by itself as a person is erased: the very pieces saved, at the newest entry's place, under a flag of its own, once the record is held.
        const body = (name) => store.slice(store.search(new RegExp(`static [\\w<>, ]+ ${name}\\(`))).split('\n    }')[0];
        expect(Object.fromEntries(['save', 'moveOver', 'takeNamesOut', 'takeNamesOutOfCopy', 'putBack', 'keepFound'].map((name) => [name, body(name).match(/\bcopy\([^;]*;/g)]))).toEqual({
            save: ['copy(row, entry.Seq__c);'], moveOver: ['copy(row, entries.size() - 1);'], takeNamesOut: ['copy(row, nextPlace - 1);'], takeNamesOutOfCopy: ['copy(row, kept[0].Copy_Place__c);'], putBack: ['copy(row, entries[entries.size() - 1].Seq__c);'], keepFound: null
        });
        expect(store.match(/\bcopy\(/g)).toHaveLength(6);
        expect(saying(/\bKvellAccessStore\s*\.\s*takeNamesOutOfCopy\b/i)).toEqual(['KvellMove.cls']);
        expect(saying(/\bKvellAccessStore\s*\.\s*takeOutWhatWasErased\b/i)).toEqual(['KvellWayBack.cls']);
        expect(store.match(/putBodies\(row, kept\);/g)).toHaveLength(4);
        expect(queriesIn('lockedCopy')).toEqual(['[SELECT Id FROM Kvell_Move__c WHERE Key__c = :KEY WITH SYSTEM_MODE FOR UPDATE]']);
        expect(body('copy')).toContain('for (Kvell_Move__c held : lockedCopy()) copy.Id = held.Id;');
        expect(body('copy')).toContain('copy.put(COPIES[i], row.get(BODIES[i]));');
        expect(store.match(/copying = true;/g)).toHaveLength(1);
        expect(body('copy')).toMatch(/copying = true;\s+try \{[\s\S]+\} finally \{\s+copying = false;\s+\}$/);
        // Of the move's record it names nothing but its key and the copy.
        expect([...new Set(store.match(/\bKvell_Move__c\.\w+/g))].sort()).toEqual([1, 2, 3, 4].map((n) => `Kvell_Move__c.Copy_${n}__c`));
        expect(queries.filter((q) => /Kvell_Move__c/.test(q)).flatMap((q) => q.match(/\b\w+__c\b/g)).filter((f) => !/^(Copy_([1-4]|Place)__c|Key__c|Kvell_Move__c)$/.test(f))).toEqual([]);
        // An entry is written over only as a person is erased, by names given to it, and then only its text.
        const takes = store.slice(store.indexOf(' takeNamesOut(')).split('\n    }')[0];
        expect(takes).toContain('update as system changed;');
        expect(takes.match(/Kvell_Access_Entry__c\([^)]*\)/g)).toEqual(['Kvell_Access_Entry__c(Id = entry.Id, Body__c = body)']);
        expect(store.match(/takingOut = true;/g)).toHaveLength(1);
        expect(takes).toMatch(/takingOut = true;\s+try \{\s+update as system changed;\s+\} finally \{\s+takingOut = false;\s+\}/);
        expect(code.match(/Database\.\w+/g)).toEqual(['Database.setSavepoint', 'Database.rollback', 'Database.setSavepoint', 'Database.rollback']); // save's and putBack's
        expect(code.match(/new Kvell_\w+\([^)]+/g).map((m) => m.replace(/\s+/g, ' '))).toEqual(['new Kvell_Access__c(Id = record', 'new Kvell_Move__c(Copy_Place__c = newest', 'new Kvell_Access__c(Id = record', 'new Kvell_Access__c(Key__c = KEY', 'new Kvell_Access_Entry__c(Id = entry.Id, Body__c = body', expect.stringMatching(/^new Kvell_Access_Entry__c\( Body__c = body/)]);
        // The way past the triggers is private, counts only in a test, and is set by nothing here.
        expect(code).toMatch(/@TestVisible\s+private static Boolean openInTest = false;/);
        expect(code.split('\n').filter((l) => l.includes('openInTest')).map((l) => l.trim())).toEqual(['private static Boolean openInTest = false;', 'if (Test.isRunningTest() && openInTest) return;']);
        for (const flag of ['busyInTest', 'takenInTest']) expect([flag, code.split('\n').filter((l) => l.includes(flag)).map((l) => /Test\.isRunningTest\(\)/.test(l))]).toEqual([flag, [false, true]]);
        expect(code).not.toMatch(/@AuraEnabled|@RestResource|@InvocableMethod|\b(global|webservice)\b/i);
    });

    test('every Apex file shipped is where the check above looks, and no flow or workflow is shipped, which could change the two while the store saves', () => {
        const { packageDirectories } = JSON.parse(fs.readFileSync(path.join(repo, 'sfdx-project.json'), 'utf8'));
        const shipped = packageDirectories.map((d) => path.join(repo, d.path)).filter((dir) => fs.existsSync(dir)).flatMap(walk);
        expect(shipped.length).toBeGreaterThan(100);
        const looked = ['classes', 'triggers'].map((dir) => path.join(root, dir));
        expect(shipped.filter((f) => /\.(cls|trigger)$/i.test(f) && !looked.includes(path.dirname(f)))).toEqual([]);
        expect(shipped.filter((f) => /\.(flow|flowDefinition|workflow)(-meta\.xml)?$/i.test(f))).toEqual([]);
    });

    // Shipped Apex, but these files, that says this outside its comments.
    const saying = (pattern, ...but) => shippedApex().filter(([f, src]) => !but.includes(f) && pattern.test(bare(src))).map(([f]) => f).sort();

    test('only the triggers, what matches the shares and the calls that must ask use KvellAccessStore, and only a location added or removed, People and access, or the way back in, saves a change to access', () => {
        expect(saying(/\bKvellAccessStore\b/i, 'KvellAccessStore.cls')).toEqual([
            'KvellAccess.cls', 'KvellAccessDepartments.cls', 'KvellAccessEntry.trigger', 'KvellAccessJob.cls', 'KvellAccessNow.cls', 'KvellAccessParts.cls', 'KvellAccessRecords.trigger', 'KvellAccessSets.cls', 'KvellAccessShares.cls',
            'KvellAnswers.cls', 'KvellCenter.trigger', 'KvellController.cls', 'KvellDoor.cls', 'KvellErase.cls', 'KvellEraseElsewhere.cls', 'KvellLocations.cls', 'KvellMove.cls', 'KvellMoveSince.cls', 'KvellMoveStep.cls', 'KvellMoveTidy.cls', 'KvellOnePerson.cls', 'KvellPeople.cls', 'KvellPersonJobs.cls', 'KvellRequestEmail.cls', 'KvellWayBack.cls'
        ]);
        expect(saying(/\bKvellAccessStore\s*\.\s*takeNamesOut\b/i)).toEqual(['KvellErase.cls']);
        expect(saying(/\bKvellAccessStore\s*\.\s*save\b/i)).toEqual(['KvellAccessParts.cls', 'KvellPeople.cls', 'KvellWayBack.cls']);
        expect(saying(/\bKvellAccessStore\s*\.\s*lock\b/i)).toEqual(['KvellAccessParts.cls', 'KvellAccessSets.cls', 'KvellAccessShares.cls', 'KvellOnePerson.cls', 'KvellPeople.cls', 'KvellWayBack.cls']);
        // It is the door's alone, and the door lets go of what it read as every change ends, one rolled back too.
        expect(saying(/\bKvellAccessParts\b/i, 'KvellAccessParts.cls')).toEqual(['KvellDoor.cls']);
        expect(saying(/\bKvellAccessStore\s*\.\s*letGo\b/i)).toEqual(['KvellDoor.cls', 'KvellMoveTidy.cls', 'KvellOnePerson.cls', 'KvellPeople.cls']); // the tidying's after a department put back, whose lock went with it
        const door = bare(fs.readFileSync(path.join(root, 'classes/KvellDoor.cls'), 'utf8'));
        expect(door).toMatch(/return problem;\s+\} finally \{\s+KvellAccessStore\.letGo\(\);\s+\}/);
        // The access lock comes before the location is found, a teacher is locked, or the ID numbers are.
        const run = door.slice(door.indexOf('Object> run('));
        const order = ["KvellAccessParts.hold('Nothing was saved.');", 'arrive((String)', 'mayBegin((String)', 'forNobodyErased(steps);', 'numbersLocked();'].map((call) => run.indexOf(call));
        expect(order[0]).toBeGreaterThan(0);
        expect(order).toEqual([...order].sort((a, b) => a - b));
        const erases = door.slice(door.indexOf('Object> erase('));
        expect(erases.indexOf('KvellAccessParts.hold(KvellErase.NOTHING);')).toBeGreaterThan(0);
        expect(erases.indexOf('KvellAccessParts.hold(KvellErase.NOTHING);')).toBeLessThan(erases.indexOf('arrive((String)'));
        // GitHub doesn't compile Apex: each call, the tests' too, says what a refusal leaves undone.
        const holds = fs.readdirSync(path.join(root, 'classes')).filter((f) => f.endsWith('.cls')).flatMap((f) => [...fs.readFileSync(path.join(root, 'classes', f), 'utf8').matchAll(/KvellAccessParts\.hold\(([^)]*)\)/g)].map((m) => [f, m[1]]));
        expect(holds.length).toBeGreaterThan(2);
        expect(holds.filter(([, said]) => !said)).toEqual([]);
        // Each of its three does nothing at all in a center not moved over.
        const parts = bare(fs.readFileSync(path.join(root, 'classes/KvellAccessParts.cls'), 'utf8'));
        expect(parts.match(/public static void \w+\([^)]*\) \{\s+if \(!KvellAccessStore\.movedOver\(\)\) return;/g)).toHaveLength(3);
        expect(parts.match(/public static/g)).toHaveLength(3);
        expect(saying(/\bKvellAccessStore\s*\.\s*keepFound\b/i)).toEqual(['KvellAccessJob.cls']);
    });

    test('whoever is signed in is asked about as removed when they are turned off, and a send asks again once it holds everything it waits for', () => {
        const store = bare(fs.readFileSync(path.join(root, 'classes/KvellAccessStore.cls'), 'utf8'));
        // Each of the three asks KvellMay of what knownNow gives, and nothing else reads what is remembered.
        for (const name of ['String may', 'Set<String> opens', 'Boolean counts']) {
            expect([name, store.slice(store.indexOf(`public static ${name}(`)).split('\n')[1].trim()]).toEqual([name, 'Map<String, Object> center = knownNow();']);
        }
        // And the place People and access has in the menu, which asks may first.
        expect(store).toMatch(/public static String peopleAndAccess\(\) \{\s+if \(may\([^;]+return isOneAdmin\(known\) \? 'one' : 'all';\s+Map<String, Object> center = knownNow\(\);/);
        // What a removal left in Salesforce, and what was done from the account, are said only there, so each keeps that place.
        const isOneAdmin = store.slice(store.indexOf('Boolean isOneAdmin(')).split('\n    }')[0];
        expect(isOneAdmin).toContain('KvellAccessInSalesforce.left(KvellAccessNow.accounts(removed))');
        expect(isOneAdmin).toContain('!waitingToBeSeen().isEmpty()) return false;');
        // However many were done, each is waited for: the other keepers count them all.
        const waiting = store.slice(store.indexOf('waitingToBeSeen() {')).split('\n    }')[0];
        expect(waiting).toMatch(/ORDER BY Seq__c DESC\s+\]/);
        expect(store.match(/\bknownNow\(\)/g)).toHaveLength(5);
        const knownNow = store.slice(store.indexOf('Object> knownNow() {')).split('\n    }')[0];
        expect(knownNow).toMatch(/KvellAccessNow\.isOff\(/);
        expect(knownNow).toMatch(/return turnedOff\.get\(me\) \? KvellAccessNow\.handedOver\(known, new Set<String>\{ me \}\) : known;$/);
        expect(store.slice(store.indexOf('void forget() {')).split('\n    }')[0]).toContain('turnedOff.clear();');
        const controller = bare(fs.readFileSync(path.join(root, 'classes/KvellController.cls'), 'utf8'));
        const send = controller.slice(controller.indexOf('> sendMessages(')).split('\n    }')[0];
        const again = send.indexOf('KvellAccessStore.mayNow(');
        expect(send.match(/FOR UPDATE/g)).toHaveLength(2);
        expect(again).toBeGreaterThan(send.lastIndexOf('FOR UPDATE'));
        expect(again).toBeLessThan(send.indexOf('new Messaging.SingleEmailMessage('));
    });

    test('a center is moved over in one test class alone, which no shipped Apex can use, and the door marks only the location it is adding or removing, while it does', () => {
        const classes = path.join(root, 'classes');
        const named = (word) => fs.readdirSync(classes).filter((f) => f.endsWith('.cls') && new RegExp(`\\b${word}\\b`, 'i').test(bare(fs.readFileSync(path.join(classes, f), 'utf8')))).sort();
        expect(named('openInTest')).toEqual(['KvellAccessStore.cls', 'KvellElsewhereTest.cls', 'KvellOnePersonTest.cls', 'KvellPersonJobs.cls', 'KvellTestAccess.cls']); // the second and third set KvellPersonJobs' alone
        const helper = bare(fs.readFileSync(path.join(classes, 'KvellTestAccess.cls'), 'utf8'));
        expect(helper).toMatch(/^\s*@IsTest\s+public without sharing class KvellTestAccess \{/);
        // Opened for one save, and always closed again.
        expect(helper.match(/openInTest = \w+/g)).toEqual(['openInTest = true', 'openInTest = true', 'openInTest = false', 'openInTest = false']);
        expect(helper).toMatch(/openInTest = true;\s+try \{\s+plainly\(operation, rows\);\s+\} finally \{\s+KvellAccessStore\.openInTest = false;\s+KvellPersonJobs\.openInTest = false;\s+\}/);
        expect(saying(/\bKvellTestAccess\b/i)).toEqual([]);
        // How the trigger tells the door's save from anyone else's: private to the door, and only read there.
        const door = bare(fs.readFileSync(path.join(classes, 'KvellDoor.cls'), 'utf8'));
        expect(door).toMatch(/@TestVisible\s+private static Boolean adding = false;\s+@TestVisible\s+private static Id removing;/);
        expect(door.match(/\b(adding|removing)\s*=(?!=)/g)).toEqual(['removing =', 'removing =', 'adding =', 'adding =', 'adding =']);
        // The delete is the last thing done: nothing after it can refuse, so no location is ever deleted and then put back.
        expect(door).toMatch(/KvellAccessParts\.removed\([^;]*\);\s+if \(!ready\) return false;\s+removing = id;\s+try \{\s+KvellLocations\.remove\(id\);\s+\} finally \{\s+removing = null;\s+\}\s+return true;\s+\}/);
        expect(door).toMatch(/Boolean gone = removeLocation\([^;]*\);\s+return new Map<String, Object>\{ 'ids' => new Map<String, Object>\(\), 'more' => !gone \};/);
        expect(door).toMatch(/adding = o == 'Kvell_Center__c';\s+try \{\s+insert as user record;\s+\} finally \{\s+adding = false;\s+\}/);
        expect(saying(/\bKvellDoor\s*\.\s*(adding|removing)\b/i)).toEqual([]);
        expect(saying(/\bKvellDoor\s*\.\s*is(Adding|Removing)\b/i)).toEqual(['KvellAccessDepartments.cls']);
        // What a test plays in place of Salesforce counts only while a test runs.
        for (const [file, flag, reads] of [['KvellAccessNow.cls', 'atInTest', 1], ['KvellAccessShares.cls', 'refusedInTest', 1], ['KvellAccessJob.cls', 'askedInTest', 1]]) {
            const lines = bare(fs.readFileSync(path.join(classes, file), 'utf8')).split('\n').filter((l) => l.includes(flag));
            expect([file, lines.filter((l) => /Test\.isRunningTest\(\)/.test(l)).length]).toEqual([file, reads]);
            expect(lines[0].trim()).toMatch(new RegExp(`^private static [\\w<>]+ ${flag};$`));
        }
        // An org's own people cost a test's look a query each, so one in a big center would run out: it asks about those the test made.
        expect(helper).toMatch(/if \(looks && KvellAccessJob\.askedInTest == null\) KvellAccessJob\.askedInTest = new Map<Id, User>\(people\(\)\.values\(\)\)\.keySet\(\);\s+KvellAccessJob job = /);
    });

    test('every share matched is Kvell\'s own, for a person, deletes before adds and row by row, and only the move schedules the hourly job', () => {
        const apex = (name) => bare(fs.readFileSync(path.join(root, `classes/${name}.cls`), 'utf8'));
        const shares = apex('KvellAccessShares');
        expect(shares).toMatch(/public without sharing class KvellAccessShares/);
        expect(shares.match(/Database\.(insert|update|upsert|delete|undelete)\([^)]*\)/g)).toEqual(['Database.delete(going, false, AccessLevel.SYSTEM_MODE)', 'Database.insert(coming, false, AccessLevel.SYSTEM_MODE)']);
        expect(shares.match(/new Kvell_Center__Share\([^;]*;/g)).toEqual(["new Kvell_Center__Share(ParentId = department, UserOrGroupId = (Id) person, AccessLevel = 'Edit', RowCause = REASON));"]);
        expect(shares).toContain('REASON = Schema.Kvell_Center__Share.RowCause.Chosen__c;');
        // Nothing is read of a share before the lock is held.
        expect(shares.indexOf('KvellAccessStore.lock()')).toBeGreaterThan(0);
        expect(shares.indexOf('KvellAccessStore.lock()')).toBeLessThan(shares.indexOf('FROM Kvell_Center__Share'));
        for (const name of ['KvellAccessShares', 'KvellAccessJob', 'KvellAccessNow', 'KvellAccessDepartments']) {
            for (const [q] of apex(name).matchAll(/\[\s*SELECT [\s\S]+?\]/g)) expect([name, q, /WITH SYSTEM_MODE/.test(q)]).toEqual([name, q, true]);
        }
        // The class a schedule holds names its worker as text only, so the worker can be deployed while a job waits.
        expect(apex('KvellAccessHourly')).toContain("Type.forName('KvellAccessJob')");
        expect(apex('KvellAccessHourly').replace(/'[^']*'/g, "''")).not.toMatch(/KvellAccess(?!Hourly)|KvellMay/);
        expect(saying(/\bSystem\s*\.\s*schedule|\bKvellAccessHourly\b/i, 'KvellAccessHourly.cls')).toEqual(['KvellMoveStep.cls']);
        expect(saying(/\bDatabase\s*\.\s*executeBatch\b/i)).toEqual(['KvellAccessJob.cls', 'KvellMove.cls']);
        expect(saying(/\bKvellAccessShares\b/i, 'KvellAccessShares.cls')).toEqual(['KvellAccessInSalesforce.cls', 'KvellAccessJob.cls', 'KvellAccessParts.cls', 'KvellAccessSets.cls', 'KvellMoveFacts.cls', 'KvellMoveStep.cls', 'KvellMoveTidy.cls', 'KvellPeople.cls', 'KvellWayBack.cls']);
        for (const name of ['KvellAccessShares', 'KvellAccessJob', 'KvellAccessNow', 'KvellAccessDepartments', 'KvellAccessHourly']) expect([name, /@AuraEnabled|@RestResource|@InvocableMethod|\b(global|webservice)\b/i.test(apex(name))]).toEqual([name, false]);
    });

    test('People and access asks before it answers anything, saves a change whole or not at all, and takes only Kvell\'s own two permission sets, last', () => {
        const apex = (name) => bare(fs.readFileSync(path.join(root, `classes/${name}.cls`), 'utf8'));
        const people = apex('KvellPeople');
        const method = (name) => people.slice(people.search(new RegExp(`static [\\w<>, ]+ ${name}\\(`))).split('\n    }')[0];
        const inOrder = (code, ...said) => {
            const at = said.map((text) => code.indexOf(text));
            expect([said, at.includes(-1), at]).toEqual([said, false, [...at].sort((a, b) => a - b)]);
        };
        expect(people).toMatch(/^\s*public with sharing class KvellPeople \{/);
        // It reads and saves nothing itself, and its five calls are all a screen has.
        expect(people).not.toMatch(/\[\s*SELECT|\bDatabase\.(?!setSavepoint|rollback)|\b(insert|update|upsert|delete|undelete|merge)\b[^;'"]*;/i);
        expect([...people.matchAll(/@AuraEnabled\s+public static Map<String, Object> (\w+)\(/g)].map((m) => m[1])).toEqual(['page', 'older', 'findToErase', 'change', 'finish']);
        // The other four public ones only work out what they are given, for the move's page, which has asked who asks.
        expect([...people.matchAll(/^ {4}(?!@AuraEnabled)\S.*\n {4}public static [\w<>, ]+ (\w+)\(|^\s*\n {4}public static [\w<>, ]+ (\w+)\(/gm)].map((m) => m[1] ?? m[2]).sort()).toEqual(['holdsHalfText', 'nameless', 'openers', 'seenPast']);
        expect(people.match(/@AuraEnabled|public static/g)).toHaveLength(14);
        // Not moved over: refused before anything is read. Then who asks, before any of it is said.
        inOrder(people.slice(people.indexOf('public Asked()')), 'if (!KvellAccessStore.movedOver()) throw', 'KvellAccessStore.read()', 'NONE_TO_OPEN');
        expect(method('page').split('\n')[1].trim()).toBe('Asked asked = new Asked();');
        expect(method('page')).toContain('return asked.isInCharge() ? everything(asked) : whatTheyMayAskFor(asked);');
        expect(method('older').split('\n')[1].trim()).toBe('new Asked().mustBeInCharge();');
        expect(method('findToErase').split('\n')[1].trim()).toBe('new Asked();');
        expect(method('finish').split('\n').slice(1, 3).map((l) => l.trim())).toEqual(['Asked asked = new Asked();', 'asked.mustBeInCharge();']);
        expect(method('change').split('\n')[1].trim()).toBe('if (!KvellAccessStore.movedOver()) return KvellAnswers.refused(NOT_SET_UP);');
        expect(method('change')).toMatch(/if \(answer\.get\('ok'\) != true\) Database\.rollback\(asItWas\);/);
        expect(method('change')).toMatch(/\} finally \{\s+KvellAccessStore\.letGo\(\);/);
        // The lock, who asks, what can't be read, what was shown and warned, the save, then the shares, and the job last of all.
        inOrder(method('changed'), 'KvellAccessStore.lock()', 'KvellAccessNow.known()', "'notAUser'", "'unreadable'", 'KvellMayChange.changeGiven(', "notSaved('changed', 'shown')", "notSaved('warn'", 'KvellAccessNow.putBack(',
            'KvellAccessStore.save(', 'KvellAccessDepartments.takeFrom(', 'KvellAccessShares.match(', 'KvellAccessSets.take(', "'ok' => true");
        // What takes longer with a longer change is done before the lock, so nobody can hold it long: anyone with Kvell Admin gets that far.
        expect(method('change')).toContain('changed(changeIn(change))');
        expect(method('changed')).not.toMatch(/holdsHalfText|isHalf|deserialize/);
        inOrder(method('changeIn'), 'text.length() > LONGEST_CHANGE) return null;', 'JSON.deserializeUntyped(text)', 'holdsHalfText(held)) return null;');
        const sets = apex('KvellAccessSets');
        expect(saying(/\bSystem\s*\.\s*enqueueJob\b/i)).toEqual(['KvellAccessSets.cls', 'KvellMove.cls']);
        expect(saying(/\bKvellAccessSets\b/i, 'KvellAccessSets.cls')).toEqual(['KvellMove.cls', 'KvellMoveStep.cls', 'KvellPeople.cls']);
        expect(sets).toContain('kvells = new Set<String>{ KvellAccess.ADMIN_SET, KvellAccess.OVERSEER_SET };');
        expect(sets).toMatch(/FROM PermissionSetAssignment\s+WHERE AssigneeId IN :still AND PermissionSet\.Name IN :kvells AND PermissionSetGroupId = null WITH SYSTEM_MODE/);
        // For someone removed; and the old permission from everyone, once the center is moved over, which one step of the move asks for.
        expect(sets.match(/Database\.\w+\([^)]*\)/g)).toEqual(['Database.delete(given, false, AccessLevel.SYSTEM_MODE)', 'Database.delete(given, false, AccessLevel.SYSTEM_MODE)']);
        inOrder(sets.slice(sets.indexOf('void takeOldPermission(')), 'if (!KvellAccessStore.movedOver()) return;', 'String old = KvellAccess.OVERSEER_SET;', 'PermissionSet.Name = :old AND PermissionSetGroupId = null WITH SYSTEM_MODE',
            // Never from someone it alone shows a department they open: the tidying may have left that one as it was.
            'Set<Id> waiting = KvellAccessShares.notShown(', 'if (!waiting.contains(a.AssigneeId)) given.add(a);', 'Database.delete(given');
        expect(saying(/\btakeOldPermission\b/i, 'KvellAccessSets.cls')).toEqual(['KvellMoveStep.cls']);
        inOrder(sets.slice(sets.indexOf('void execute(')), 'if (!KvellAccessStore.movedOver()) return;', 'KvellAccessStore.lock()', 'removed.contains(', 'FROM PermissionSetAssignment');
        expect(shippedApex().filter(([, src]) => /\b(insert|delete|Database\.\w+)\b[^;]*PermissionSetAssignment\(/i.test(bare(src))).map(([f]) => f)).toEqual([]);
        // Any location's owner is changed only by giving it to the queue, which the trigger does.
        expect(apex('KvellAccessDepartments').match(/Database\.\w+\([^)]*\)/g)).toEqual(['Database.update(locations, false, AccessLevel.SYSTEM_MODE)']);
        expect(saying(/\bKvellAccessDepartments\s*\.\s*giveToQueue\b/i)).toEqual(['KvellMoveTidy.cls']);
        expect(saying(/\bKvellAccessDepartments\s*\.\s*takeFrom\b/i)).toEqual(['KvellPeople.cls']);
        expect(saying(/\bKvellAccessInSalesforce\b/i, 'KvellAccessInSalesforce.cls')).toEqual(['KvellAccessJob.cls', 'KvellAccessStore.cls', 'KvellMove.cls', 'KvellMoveFacts.cls', 'KvellPeople.cls']);
        expect(saying(/\bKvellPeople\b/i, 'KvellPeople.cls')).toEqual(['KvellMove.cls', 'KvellOnePerson.cls']); // the second only whose names were taken out
        for (const name of ['KvellAccessSets', 'KvellAccessInSalesforce', 'KvellAccessShows']) {
            for (const [q] of apex(name).matchAll(/\[\s*SELECT [\s\S]+?\]/g)) expect([name, q, /WITH SYSTEM_MODE/.test(q)]).toEqual([name, q, true]);
            expect([name, /@AuraEnabled|@RestResource|@InvocableMethod|\b(global|webservice)\b/i.test(apex(name))]).toEqual([name, false]);
        }
    });

    // A kept test stays in an org beside an older version, and may refuse it only where something is at risk: what it says of the texts
    // there hangs on that alone (`atRisk`), and its check of itself is of made-up texts. That this version's own ask is held here.
    const keepsOutOnlyWhereItMatters = (kept, names, atRisk) => {
        const test = fs.readFileSync(path.join(root, `classes/${kept}.cls`), 'utf8');
        expect([...(/MUST_ASK = new Set<String>\{([^}]*)\}/.exec(test)[1]).matchAll(/'(\w+)'/g)].map((m) => m[1])).toEqual(names);
        const [, asks] = /ASKS = '([^']+)'/.exec(test);
        // As its own withoutComments does, so a quoted comment sign in one of them would be found here. (The signs in two halves: protocol.test.js would pair them.)
        const [begins, ends] = ['/' + '*', '*' + '/'];
        const withoutComments = (src) => src.split(begins).map((piece, i) => (i ? piece.slice(piece.indexOf(ends) + 2) : piece)).join(' ').split('\n').map((l) => l.split('//')[0]).join('\n');
        const shipped = (name) => [`classes/${name}.cls`, `triggers/${name}.trigger`].map((f) => path.join(root, f)).find((f) => fs.existsSync(f));
        for (const name of names) expect([name, withoutComments(fs.readFileSync(shipped(name), 'utf8')).includes(asks)]).toEqual([name, true]);
        expect(test.match(/dontAsk\(textsHere\(\)\)/g)).toHaveLength(1);
        expect(test).toMatch(new RegExp(`without = dontAsk\\(textsHere\\(\\)\\);\\s+Assert\\.isTrue\\(!${atRisk} \\|\\| without\\.isEmpty\\(\\),`));
        expect(test).not.toMatch(/ = textsHere\(\);/);
    };

    test('a center\'s move is kept by KvellMove alone, opened by nothing a screen or the connector can call and by nobody who doesn\'t run the account, and each call asks who asks first', () => {
        const apex = (name) => bare(fs.readFileSync(path.join(root, `classes/${name}.cls`), 'utf8'));
        const move = apex('KvellMove');
        const method = (name) => move.slice(move.search(new RegExp(`static [\\w<>, ]+ ${name}\\(`))).split('\n    }')[0];
        const trigger = bare(fs.readFileSync(path.join(root, 'triggers/KvellMoveRecord.trigger'), 'utf8')).replace(/\s+/g, ' ').trim();
        expect(trigger).toBe('trigger KvellMoveRecord on Kvell_Move__c (before insert, before update, before delete, after undelete) { KvellMove.guard(Trigger.isDelete ? Trigger.old : Trigger.new, Trigger.isInsert || Trigger.isUpdate); }');
        expect(text(parse(path.join(root, 'triggers/KvellMoveRecord.trigger-meta.xml')), 'status')).toBe('Active');
        expect(shippedApex().filter(([, src]) => /Kvell_Move__/i.test(bare(src))).map(([f]) => f).sort()).toEqual(['KvellAccessStore.cls', 'KvellMove.cls', 'KvellMoveRecord.trigger']);
        expect(move).not.toMatch(/\bCopy_\w+__c\b/); // the copy is the store's
        // One record, whose key is always center, its long texts as long as the store cuts them.
        const kept = objects.find((o) => o.api === 'Kvell_Move__c');
        const facts = (name, tags) => tags.map((t) => text(kept.fields.find((f) => f.file === `${name}.field-meta.xml`).doc, t));
        expect(facts('Key__c', ['type', 'length', 'required', 'unique', 'caseSensitive'])).toEqual(['Text', '20', 'true', 'true', 'false']);
        expect(kept.rules.map((r) => [r.file, text(r.doc, 'active'), text(r.doc, 'errorConditionFormula')])).toEqual([['Only_Center.validationRule-meta.xml', 'true', 'Key__c <> "center"']]);
        for (const name of ['Answers__c', 'Body_1__c', 'Body_2__c', 'Body_3__c', 'Body_4__c', 'Copy_1__c', 'Copy_2__c', 'Copy_3__c', 'Copy_4__c']) expect([name, ...facts(name, ['type', 'length'])]).toEqual([name, 'LongTextArea', '131072']);
        // Two calls and no more, neither of them open or takeOver.
        expect([...move.matchAll(/@AuraEnabled\s+public static Map<String, Object> (\w+)\(/g)].map((m) => m[1])).toEqual(['page', 'change']);
        expect(move.match(/@AuraEnabled/g)).toHaveLength(2);
        expect(move).not.toMatch(/@RestResource|@InvocableMethod|\b(global|webservice)\b/i);
        expect(saying(/\bKvellMove\s*\.\s*(open|takeOver|page|change)\b/i, 'KvellMove.cls')).toEqual([]); // which says takeOver() in its own words
        expect(saying(/\bKvellMove\b/i, 'KvellMove.cls')).toEqual(['KvellAccessJob.cls', 'KvellAccessStore.cls', 'KvellController.cls', 'KvellDoor.cls', 'KvellErase.cls', 'KvellMoveLook.cls', 'KvellMoveRecord.trigger', 'KvellMoveStep.cls', 'KvellMoveTidy.cls', 'KvellPeople.cls', 'KvellWayBack.cls']);
        expect(move).toContain('if ((saving || KvellAccessStore.isCopying()) && isOurs) return;');
        expect(facts('Copy_Place__c', ['type', 'precision', 'scale'])).toEqual(['Number', '9', '0']);
        // Who runs the account is asked before anything else, and takes both rights; the page is for whoever opened it, while they still hold them.
        expect(method('openFor').split('\n').slice(1, 3).map((l) => l.trim())).toEqual(['String me = UserInfo.getUserId();', 'if (!runsTheAccount(me)) throw new RefusedException(NOT_THE_RUNNER);']);
        for (const name of ['open', 'takeOver']) expect(method(name).split('\n').slice(1).map((l) => l.trim())).toEqual([`openFor(${name === 'takeOver'});`]);
        expect(method('runsTheAccount')).toContain('return giveBoth(sets) && [SELECT Id FROM UserLogin WHERE UserId = :person AND IsFrozen = true WITH SYSTEM_MODE LIMIT 1].isEmpty();');
        expect(method('runsTheAccount')).toContain('WHERE AssigneeId = :person AND Assignee.IsActive = true WITH SYSTEM_MODE');
        // Each right from its own field, wherever a set comes from: only giveBoth reads them.
        const both = method('giveBoth');
        for (const [right, field] of [['changesAll', 'PermissionsModifyAllData'], ['managesUsers', 'PermissionsManageUsers']]) {
            expect(both).toContain(`${right} = ${right} || one.${field};`);
            expect(move.match(new RegExp(`\\.${field}\\b`, 'g'))).toHaveLength(2); // there, and in the query of what each person holds
        }
        expect(both).toContain('return changesAll && managesUsers;');
        expect(method('isTheirs')).toContain('return row != null && KvellAccessNow.moment() < row.Ends_At__c && UserInfo.getUserId().equals(row.Opened_By__c) && runsTheAccount(row.Opened_By__c);');
        expect(method('page').split('\n').slice(1, 3).map((l) => l.trim())).toEqual(['Kvell_Move__c row = kept();', "if (!isTheirs(row)) throw KvellAnswers.refusal(WHY.get('notYours'));"]);
        const changed = method('changed');
        const order = ['locked();', "'notYours'", "'unreadable'", "'moved'", "'notMoved'", 'settle(row);', "'holding'", "'notHere'"].map((said) => changed.indexOf(said));
        expect(order.includes(-1)).toBe(false);
        expect(order).toEqual([...order].sort((a, b) => a - b));
        // What a test plays in place of Salesforce counts only while a test runs.
        for (const [flag, reads] of [['pastInTest', 1], ['askedInTest', 1], ['runningInTest', 1], ['endedInTest', 1], ['busyInTest', 2], ['failInTest', 1]]) {
            const lines = move.split('\n').filter((l) => new RegExp(`\\b${flag}\\b`).test(l));
            expect([flag, lines.length, lines.slice(1).every((l) => /Test\.isRunningTest\(\)/.test(l))]).toEqual([flag, reads + 1, true]);
        }
        for (const [q] of move.matchAll(/\[\s*SELECT [\s\S]+?\]/g)) expect([q, /WITH SYSTEM_MODE/.test(q)]).toEqual([q, true]);
        // The door waits for a move before it takes any other lock.
        const door = apex('KvellDoor');
        const run = door.slice(door.indexOf('Object> run('));
        expect(run.indexOf('if (changesWhoOpens(steps)) KvellMove.refuseWhileMoving();')).toBeGreaterThan(0);
        expect(run.indexOf('KvellMove.refuseWhileMoving()')).toBeLessThan(run.indexOf('KvellAccessParts.hold('));
        // What it costs a center with no move: one query on a load, one on a change of who opens a location, one added or removed, one on an erasure, and nowhere else.
        for (const [call, where] of [['isShown', 'KvellController'], ['refuseWhileMoving', 'KvellDoor'], ['holdForErasing', 'KvellDoor'], ['takeNamesOut', 'KvellErase'], ['isSwitching', 'KvellAccessStore']]) {
            const asks = new RegExp(`\\bKvellMove\\s*\\.\\s*${call}\\b`, 'gi');
            expect([call, saying(new RegExp(asks.source, 'i')), apex(where).match(asks)?.length]).toEqual([call, [`${where}.cls`], 1]);
        }
        // An erasure waits for the move before it takes any other lock, and looks in the draft for the names it takes out.
        const erases = door.slice(door.indexOf('Object> erase(')).split('\n    }')[0];
        expect(erases.indexOf('KvellMove.holdForErasing();')).toBeGreaterThan(0);
        expect(erases.indexOf('KvellMove.holdForErasing();')).toBeLessThan(erases.indexOf('KvellAccessParts.hold('));
        expect(apex('KvellErase')).toContain('KvellMove.takeNamesOut(eraser.namesLookedFor());');
        // The record that moves a center over is made only inside the switch.
        expect(move).toContain('return switching;');
        expect(move).toMatch(/switching = true;\s+try \{\s+KvellAccessStore\.moveOver\([^;]*;\s+\} finally \{\s+switching = false;/);
        expect(move.match(/\bswitching = true;/g)).toHaveLength(1);
        const makes = apex('KvellAccessStore');
        expect(makes.slice(makes.indexOf('void moveOver(')).split('\n')[1].trim()).toBe('if (!KvellMove.isSwitching()) throw new UnreadableException();');
        // Answers too long for their field are found before anything is answered, and a job that never ran says nothing of the center's size.
        expect(apex('KvellMoveFacts').split('Boolean isSmallEnough(')[1].split('\n    }')[0]).toContain('canKeep(');
        expect(method('settle')).toContain("if (row.Fits__c == 'trying') row.Fits__c = wasEnded(row.Since__c) ? 'no' : null;");
        // A queue, a schedule and a permission set are each saved apart from Kvell's own records: the class that does them saves none.
        expect(apex('KvellMoveStep').match(/\b(insert|update|upsert|delete)\b as \w+ [^;]*;/g)).toEqual(['insert as system queue;', "insert as system new QueueSobject(QueueId = queue.Id, SobjectType = 'Kvell_Center__c');"]);
        for (const name of ['KvellMoveFacts', 'KvellMoveLook', 'KvellMoveSince', 'KvellMoveTidy']) {
            expect([name, /\b(insert|update|upsert|delete|undelete|merge) as\b|Database\.(insert|update|upsert|delete)|@AuraEnabled|\b(global|webservice)\b/i.test(apex(name))]).toEqual([name, false]);
            for (const [q] of apex(name).matchAll(/\[\s*SELECT [\s\S]+?\]/g)) expect([name, q, /WITH SYSTEM_MODE/.test(q)]).toEqual([name, q, true]);
        }
        // The kept test names none of Kvell's classes, so it goes on compiling beside an older version.
        const stays = apex('KvellStaysMovedTest').replace(/'(?:\\.|[^'\\\n])*'/g, "''");
        expect(stays.match(/\bKvell\w+/g).filter((w) => !/^Kvell_Access(_Entry)?__c$/.test(w))).toEqual(['KvellStaysMovedTest']);
        keepsOutOnlyWhereItMatters('KvellStaysMovedTest', ['KvellCenter', 'KvellLocations', 'KvellAccess'], 'isMoved');
    });

    // ---------- which jobs are one person's (docs/engineering/access-one-person.md) ----------

    test('DATA-69 DATA-70 who is joined is text no teacher\'s page shows, a job once at most, that only KvellPersonJobs reads or saves, behind a trigger on every way of changing it', () => {
        const kept = objects.find((o) => o.api === 'Kvell_Person_Job__c');
        const facts = (name) => ['type', 'length', 'required', 'unique', 'externalId'].map((t) => text(kept.fields.find((f) => f.file === `${name}.field-meta.xml`).doc, t));
        expect(kept.fields.map((f) => f.file.replace('.field-meta.xml', '')).sort()).toEqual(['At__c', 'Before__c', 'By__c', 'Job__c', 'Length__c', 'Marks__c', 'Number__c', 'Person__c', 'Redo__c', 'Stretches__c', 'Taken__c', 'Told__c', 'Version__c']);
        expect(facts('Job__c')).toEqual(['Text', '18', 'true', 'true', 'false']);
        for (const [name, length] of [['Person__c', '40'], ['By__c', '18'], ['At__c', '24'], ['Number__c', '40'], ['Redo__c', '10'], ['Told__c', '24']]) expect([name, facts(name)]).toEqual([name, ['Text', length, 'false', 'false', 'false']]);
        const trigger = bare(fs.readFileSync(path.join(root, 'triggers/KvellPersonJobRecords.trigger'), 'utf8')).replace(/\s+/g, ' ').trim();
        expect(trigger).toBe('trigger KvellPersonJobRecords on Kvell_Person_Job__c (before insert, before update, before delete, after undelete) { KvellPersonJobs.guard(Trigger.isDelete ? Trigger.old : Trigger.new, !Trigger.isUndelete); }');
        expect(text(parse(path.join(root, 'triggers/KvellPersonJobRecords.trigger-meta.xml')), 'status')).toBe('Active');

        expect(shippedApex().filter(([, src]) => /FROM Kvell_Person_Job__c|new Kvell_Person_Job__c/i.test(bare(src))).map(([f]) => f)).toEqual(['KvellPersonJobs.cls']);
        expect(saying(/\bKvell_Person_Job__/i)).toEqual(['KvellElsewhere.cls', 'KvellOnePerson.cls', 'KvellPersonJobRecords.trigger', 'KvellPersonJobs.cls']);
        const jobs = bare(fs.readFileSync(path.join(root, 'classes/KvellPersonJobs.cls'), 'utf8'));
        expect(jobs).toMatch(/public without sharing class KvellPersonJobs \{/);
        // Room for the longest kept form (DATA-76).
        expect(facts('Taken__c').slice(0, 2)).toEqual(['LongTextArea', '131072']);
        // One small query of them, and none in a center not moved over; the teachers are asked only where someone is joined. When each job
        // takes them is long, so it is read for those asked about alone, and held first where it is changed.
        const queries = [...jobs.matchAll(/\[\s*SELECT [\s\S]+?\]/g)].map(([q]) => q);
        expect(queries).toEqual([
            expect.stringMatching(/ FROM Kvell_Person_Job__c WITH SYSTEM_MODE ORDER BY At__c, Id\]$/),
            expect.stringMatching(/^\[SELECT Id, Name, Center__c, .* FROM Kvell_Teacher__c .* WITH SYSTEM_MODE\]$/),
            expect.stringMatching(/ WHERE Person__c IN :people OR Job__c IN :jobs WITH SYSTEM_MODE FOR UPDATE\]$/),
            // Only of those KvellElsewhere says there is room for, by how long each says it is: a call that holds too much can't be caught.
            '[SELECT Id, Taken__c FROM Kvell_Person_Job__c WHERE Id IN :chosen WITH SYSTEM_MODE]'
        ]);
        expect(queries.map((q) => /\bTaken__c\b/.test(q))).toEqual([false, false, false, true]);
        // Whose a job was before, kept for each one moved to another person and for no new one, and read by this class alone (DATA-81).
        expect(facts('Before__c')).toEqual(['LongTextArea', '32768', undefined, undefined, 'false']);
        expect(jobs.slice(jobs.indexOf(' putTogether('))).toMatch(/if \(was != null\) \{[^}]*\}\);\s+row\.Before__c = JSON\.serialize\(before\);[\s\S]*moved\.add\(row\);\s+continue;/);
        expect(saying(/\bBefore__c/).filter((f) => saying(/\bKvell_Person_Job__c\b/).includes(f))).toEqual(['KvellPersonJobs.cls']); // a message has a field of the same name
        const elsewhere = bare(fs.readFileSync(path.join(root, 'classes/KvellElsewhere.cls'), 'utf8'));
        expect(elsewhere).toMatch(/\+ sizes\.get\(person\) > mostRead \|\| .* \+ places\.get\(place\) > mostTold\) isRoom = false;/);
        // Whoever saves or clears the times says beside them how much they are, and of which version of the rules.
        expect(jobs).toMatch(/row\.Taken__c = null;\s+row\.Length__c = null;\s+row\.Stretches__c = null;\s+row\.Version__c = null;/);
        expect(elsewhere).toMatch(/change\.Taken__c = one\.kept\.toText\(\);\s+change\.Length__c = change\.Taken__c\.length\(\);\s+change\.Stretches__c = one\.kept\.mostInALoad\(\);\s+change\.Version__c = KvellTaken\.RULES_VERSION;/);
        for (const name of ['Marks__c', 'Length__c', 'Stretches__c', 'Version__c']) expect([name, facts(name)[0], facts(name)[2]]).toEqual([name, 'Number', 'false']);
        expect(jobs).toMatch(/if \(KvellAccessStore\.movedOver\(\)\) held = \[SELECT /);
        expect(jobs).toMatch(/isAnyoneJoinedAt\(Id location\) \{\s+return !all\(\)\.isEmpty\(\) && /);
        expect(jobs).toMatch(/areReadable\(\) \{\s+if \(all\(\)\.isEmpty\(\)\) return true;/);
        const code = jobs.replace(/'(?:\\.|[^'\\\n])*'/g, "''").replace(/\[\s*SELECT [\s\S]+?\]/g, '[]');
        expect([...code.matchAll(/\b(insert|update|upsert|delete|undelete|merge)\b[^;]*;/gi)].map(([m]) => m)).toEqual(['update as system changed;', 'update as system moved;', 'insert as system added;', 'delete as system rows;']);
        expect(code.match(/saving = true;\s+try \{[^{}]*\} finally \{\s+saving = false;\s+forget\(\);\s+\}/g)).toHaveLength(3);
        expect(code.match(/\bsaving = \w+/g)).toEqual(['saving = false', ...Array(3).fill(['saving = true', 'saving = false']).flat()]);
        expect(code.split('\n').filter((l) => l.includes('openInTest')).map((l) => l.trim())).toEqual(['private static Boolean openInTest = false;', 'if (Test.isRunningTest() && openInTest) return;']);
    });

    test('DATA-70 DATA-72 DATA-73 who is joined is asked where one of their jobs could be changed, erased or removed alone, once what a join waits for is held', () => {
        const apex = (name) => bare(fs.readFileSync(path.join(root, `classes/${name}.cls`), 'utf8'));
        const method = (src, name) => src.slice(src.search(new RegExp(` static [\\w<>, ]+ ${name}\\(`))).split('\n    }')[0];
        const inOrder = (src, ...said) => {
            const at = said.map((s) => [s, src.indexOf(s)]);
            expect(at.filter(([, i]) => i < 0)).toEqual([]);
            expect(at).toEqual([...at].sort((a, b) => a[1] - b[1]));
        };
        expect(saying(/\bKvellPersonJobs\b/i, 'KvellPersonJobs.cls')).toEqual(['KvellDoor.cls', 'KvellElsewhere.cls', 'KvellErase.cls', 'KvellEraseElsewhere.cls', 'KvellOnePerson.cls', 'KvellPersonJobRecords.trigger', 'KvellRequestEmail.cls']);
        expect(saying(/\bKvellPersonJobs\s*\.\s*putTogether\b/i)).toEqual(['KvellOnePerson.cls']);
        expect(saying(/\bKvellPersonJobs\s*\.\s*takeOut\b/i)).toEqual(['KvellErase.cls', 'KvellOnePerson.cls']);
        expect(saying(/\bKvellPersonJobs\s*\.\s*(hold|keep|timesOf|everyJob|sayingNothing|lengthOf|stretchesOf|marksOf)\b/i)).toEqual(['KvellElsewhere.cls']);
        expect(saying(/\bKvellPersonJobs\s*\.\s*teachersOfJobs\b/i)).toEqual(['KvellDoor.cls', 'KvellElsewhere.cls']);
        const door = apex('KvellDoor');
        inOrder(door, 'KvellIdNumbers.reset();', 'KvellElsewhere.forget();', 'Savepoint sp');
        expect(method(apex('KvellElsewhere'), 'forget')).toContain('KvellPersonJobs.forget();');
        inOrder(method(door, 'renumbered'), 'numbersLocked();', 'numberStays(', "throw new RefusalException('Every ' + word('teacher', 'teacher') + ' needs an ID number.');");
        // An Undo too holds the teachers before the ID numbers' record, or it and a join could each wait for the other.
        inOrder(method(door, 'undo'), 'undoneForNobodyErased(records);', 'numbersLocked();', 'numberLegacy();', 'undoTogether(');
        inOrder(method(door, 'undoTogether'), 'lockedAll(', 'numberStays(', 'savedSince(', 'renumbered(');
        expect(method(door, 'untouchedFromFile')).toMatch(/&& !KvellPersonJobs\.isAnyoneJoinedAt\(location\);$/);
        inOrder(method(apex('KvellErase'), 'erase'), 'FOR UPDATE', 'sameName(', 'carryOut(');
        inOrder(method(apex('KvellEraseElsewhere'), 'erase'), 'FOR UPDATE', 'nothingPlanned(', 'KvellErase.carryOut(');
        // DATA-82: every job of theirs is held and asked of before anything is read or written, asked again before the first write, and apart before the history's lines.
        const carryOut = method(apex('KvellErase'), 'carryOut');
        inOrder(carryOut, 'KvellPersonJobs.isJoined(t.Id)', 'KvellPersonJobs.isEachOpen(t.Id)', 'if (sawAnother && !(isOpen && KvellPersonJobs.areJobsOf(t.Id, saw))) throw', 'othersOf(', 'mayGoToo(', 'if (isOpen && !sawAnother) throw', 'eraser.plan();', 'if (isJoined) mayGoToo(', 'nothingPlanned(', 'eraser.write();', 'KvellPersonJobs.takeOut(', 'KvellDoor.log(');
        inOrder(method(apex('KvellErase'), 'othersOf'), 'KvellPersonJobs.areReadable()', 'KvellEraseElsewhere.held(', 'KvellPersonJobs.isJoinedSince(', 'KvellDoor.savedSince(');

        // Joining and taking apart: access, then the teachers, then the ID numbers, as every other change; all or nothing; and only as the person signed in.
        const one = apex('KvellOnePerson');
        expect(one).toMatch(/public with sharing class KvellOnePerson \{/);
        inOrder(method(one, 'change'), 'if (!KvellAccessStore.movedOver()', 'KvellPersonJobs.forget();', 'Database.setSavepoint()', 'KvellAccessStore.lock()', 'KvellPersonJobs.areReadable()', 'takeApart(', 'KvellIdNumbers.flush();', 'Database.rollback(', 'KvellAccessStore.letGo();');
        inOrder(method(one, 'makeOne'), '= held(jobs', 'KvellIdNumbers.load();', 'KvellPersonJobs.putTogether(', 'giveNumber(');
        inOrder(method(one, 'takeApart'), '= held(jobs', 'KvellIdNumbers.load();', 'KvellPersonJobs.takeOut(', 'giveNumber(');
        // The history alone is read without a lock: only ever added to.
        for (const [q] of one.matchAll(/\[\s*SELECT [\s\S]+?\]/g)) expect([q, (/FROM Kvell_Change__c/.test(q) ? /WITH USER_MODE ORDER BY/ : /WITH USER_MODE FOR UPDATE/).test(q)]).toEqual([q, true]);
        expect(one.match(/\b(insert|update|upsert|delete|undelete|merge) as [^;]*;/gi)).toEqual(['update as user changed;']);
        // DATA-81: which details are the same on both cards is asked before they are apart, while who was joined, and when, is still known.
        inOrder(method(one, 'takeApart'), '= stillAlike(', 'KvellPersonJobs.takeOut(');

        // A person's details go to every job in the same change: after its own line, as the person signed in, and only from someone who opens them all.
        inOrder(method(door, 'run'), ' = log(', 'detailsToEveryJob(touched, seen);');
        const details = method(door, 'detailsToEveryJob');
        inOrder(details, 'KvellPersonJobs.changedDetails(e)', 'KvellPersonJobs.isJoined(', 'KvellPersonJobs.isOpenEverywhere(', 'lockedAll(', 'savedSince(', 'update as user changed;', 'insert as user lines;');
        expect(method(door, 'numberStays')).toMatch(/isJoined\(teacherId\) \|\| \(!isUndo && KvellPersonJobs\.isOpenEverywhere\(teacherId\)\)\) return;/);
        // An Undo puts back one job's alone, and says so before its own line marks anything.
        inOrder(method(door, 'undo'), 'undoTogether(', 'staysAtOthers(', ' = log(');
        expect(door.match(/\bdetailsToEveryJob\(/g)).toHaveLength(2);
        // However many the other jobs, they are locked by one query and saved by two statements: none of the three is inside a loop.
        const loops = [...details.matchAll(/\bfor \(/g)].map((m) => {
            let at = details.indexOf('(', m.index);
            const past = (open, close) => {
                for (let depth = 0; ; at++) {
                    if (details[at] === open) depth++;
                    if (details[at] === close && --depth === 0) return ++at;
                }
            };
            past('(', ')');
            while (/\s/.test(details[at])) at++;
            return details.slice(at, details[at] === '{' ? past('{', '}') : details.indexOf(';', at) + 1);
        });
        expect(loops.length).toBeGreaterThan(0);
        for (const loop of loops) expect(loop).not.toMatch(/\[\s*SELECT\b|\b(lockedAll|log)\(|\b(insert|update|upsert) (as \w+ )?\w+;|\bDatabase\.\w+\(/);
        for (const once of [/\blockedAll\(/g, /\bupdate as user\b/g, /\binsert as user\b/g]) expect(details.match(once)).toHaveLength(1);
        // LEAVE-82: the day's limit is the person's, so who is joined is asked however many teachers have the address.
        const mail = apex('KvellRequestEmail');
        const taken = mail.slice(mail.indexOf('class AsTeacher'));
        inOrder(taken, 'KvellPersonJobs.sameAs(teacher.Id)', 'PER_TEACHER_PER_DAY');
        expect(taken).not.toMatch(/found\.size\(\) > 1/);
        // The teacher's card asks for the two (SHOW-851 to SHOW-853), and nothing else may: not the connector, nor any other Apex.
        expect([...one.matchAll(/@AuraEnabled\S*\s+public static Map<String, Object> (\w+)\(/g)].map((m) => m[1])).toEqual(['save', 'jobsOf']);
        expect(one.match(/@AuraEnabled/gi)).toHaveLength(2);
        for (const [name, may] of [['KvellOnePerson', /@RestResource|@InvocableMethod|\b(global|webservice)\b/i], ['KvellPersonJobs', /@AuraEnabled|@RestResource|@InvocableMethod|\b(global|webservice)\b/i]]) expect([name, may.test(apex(name))]).toEqual([name, false]);
        expect(saying(/\bKvellOnePerson\b/i, 'KvellOnePerson.cls')).toEqual([]);
        const admin = fs.readFileSync(path.join(root, 'permissionsets/Kvell_Admin.permissionset-meta.xml'), 'utf8');
        expect(admin).not.toMatch(/KvellPersonJobs/);
    });

    test('DATA-75 DATA-76 DATA-79 what other jobs say of someone is asked where a change is kept, a location is read and a job is taken out, and nowhere else', () => {
        const apex = (name) => bare(fs.readFileSync(path.join(root, `classes/${name}.cls`), 'utf8'));
        const method = (src, name, head = '') => src.slice(src.search(new RegExp(` static ${head}[\\w<>, ]* ?${name}\\(`))).split('\n    }')[0];
        const said = (name) => [...apex(name).matchAll(/\bKvellElsewhere\.(\w+)\(/g)].map((m) => m[1]);
        expect(saying(/\bKvellElsewhere\b/i, 'KvellElsewhere.cls')).toEqual(['KvellController.cls', 'KvellDoor.cls', 'KvellOnePerson.cls']);
        expect(said('KvellController')).toEqual(['forget', 'beforeRecords', 'toldIn', 'toldSince']);
        // How often each job is marked is read before the records a browser works its times out from, never after: a change between is refused.
        const load = method(apex('KvellController'), 'loadCenter');
        expect(load.indexOf('KvellElsewhere.beforeRecords();')).toBeLessThan(load.indexOf("'records' => records("));
        expect(method(apex('KvellElsewhere'), 'toldIn')).toMatch(/for \(Kvell_Person_Job__c row : KvellPersonJobs\.everyJob\(\)\) if \(people\.contains\(row\.Person__c\)\) rows\.add\(row\);[\s\S]*'mark' => KvellPersonJobs\.marksOf\(own\.row\)/);
        expect(said('KvellDoor')).toEqual(['forget', 'toldOf', 'keep', 'mark']);
        expect(said('KvellOnePerson')).toEqual(['leaving']);
        const door = apex('KvellDoor');
        // Every change and every Undo writes the history here, and marks in the same save.
        const log = door.slice(door.indexOf('private static Id log(')).split('\n    }')[0];
        expect(log.indexOf('insert as user entry;')).toBeLessThan(log.indexOf('KvellElsewhere.mark(location, touched);'));
        expect(log).toContain('KvellElsewhere.mark(location, touched);');
        // Whoever plans on what they saw is asked before the history is written; times are held before what changed since is asked.
        const run = method(door, 'run');
        expect(run.indexOf('KvellElsewhere.toldOf(touched, seen)')).toBeGreaterThan(run.lastIndexOf("stay(touched, 'Nothing was saved.');"));
        expect(run.indexOf('KvellElsewhere.toldOf(touched, seen)')).toBeLessThan(run.indexOf(' = log('));
        const keep = method(door, 'keepTaken');
        const order = ['parseSeen(', 'arrive(', 'KvellElsewhere.keep(', 'FROM Kvell_Change__c'].map((s) => keep.indexOf(s));
        expect(order).toEqual([...order].filter((i) => i >= 0).sort((a, b) => a - b));
        // No screen, connector or host asks either class anything, and neither saves by itself. The one that reads a kept form asks nothing.
        for (const name of ['KvellElsewhere', 'KvellTaken']) {
            expect([name, /@AuraEnabled|@RestResource|@InvocableMethod|\b(global|webservice)\b|\b(insert|update|upsert|delete|undelete|merge) (as\b|\w+;)|\bDatabase\.(insert|update|upsert|delete)/i.test(apex(name))]).toEqual([name, false]);
        }
        expect(apex('KvellTaken')).not.toMatch(/\[\s*SELECT|\bDatabase\.|\bKvell(?!Taken\b)\w+/i);
        // What is this location's own is read as whoever is signed in; all else is asked past them, and says only when.
        for (const [q] of apex('KvellElsewhere').matchAll(/\[\s*SELECT [\s\S]+?\]/g)) {
            expect([q, /WITH (USER|SYSTEM)_MODE/.exec(q)?.[1]]).toEqual([q, /FROM Kvell_Absence__c/.test(q) ? 'SYSTEM' : 'USER']);
        }
        // The version of the rules' answers, as the rules and the other door have it.
        const version = /RULES_VERSION = (\d+);/.exec(apex('KvellTaken'))[1];
        expect(fs.readFileSync(path.join(repo, 'core/door/takenTimes.ts'), 'utf8')).toContain(`export const TAKEN_VERSION = ${version};`);
        const longest = /LONGEST = (\d+);/.exec(apex('KvellTaken'))[1];
        expect(fs.readFileSync(path.join(repo, 'core/door/takenTimes.ts'), 'utf8')).toContain(`export const LONGEST = ${longest};`);
        // What a load gives with times to work out again, it gives as the load itself reads it, field for field.
        const fieldsOf = (src, o) => [...src.matchAll(/SELECT ([^[\]]+?)\s+FROM (Kvell_\w+)/g)].filter((m) => m[2] === o).map((m) => m[1].replace(/\s+/g, ' '));
        for (const o of ['Kvell_Cover__c', 'Kvell_Day_Change__c', 'Kvell_Usual_Block__c', 'Kvell_Meeting__c']) {
            const [given] = fieldsOf(apex('KvellElsewhere'), o);
            expect([o, fieldsOf(apex('KvellController'), o)]).toEqual([o, expect.arrayContaining([given])]);
        }
    });

    test('DATA-74 a version that doesn\'t know one person may have several jobs is kept out by a test of its own, which looks for what this one says', () => {
        const test = fs.readFileSync(path.join(root, 'classes/KvellStaysJoinedTest.cls'), 'utf8');
        const blank = bare(test.replace(/'(?:\\.|[^'\\\n])*'/g, "''"));
        expect([...new Set(blank.match(/\bKvell\w+/g))].sort()).toEqual(['KvellStaysJoinedTest', 'Kvell_Person_Job__c']);
        keepsOutOnlyWhereItMatters('KvellStaysJoinedTest', ['KvellDoor', 'KvellErase', 'KvellEraseElsewhere'], 'isAnyoneJoined');
    });

    test('DATA-74 while nobody is joined the version before can be put back: what it leaves here asks nothing it lacks, and tests nothing of its door', () => {
        // These stay in an org beside that version, which has a KvellDoor, a KvellIdNumbers and a KvellTestAccess of its own.
        const left = ['KvellOnePerson', 'KvellPersonJobs', 'KvellOnePersonTest', 'KvellElsewhere', 'KvellTaken', 'KvellElsewhereTest', 'KvellTakenTest'].map((name) => [name, bare(fs.readFileSync(path.join(root, `classes/${name}.cls`), 'utf8'))]);
        for (const [name, src] of left) expect([name, src.match(/\bKvellDoor\.parseSeen\b|\bKvellIdNumbers\.isFree\b/g)]).toEqual([name, null]);
        for (const [name, src] of [left[5], left[6]]) expect([name, /\bKvell(Door|Controller|OnePerson)\b/.test(src)]).toEqual([name, false]);
        expect(left[2][1]).not.toMatch(/\bKvellDoor\b/);
        // Its KvellTestAccess gets past no trigger of ours, so the test's own does.
        for (const [, test] of [left[2], left[5]]) {
            expect(test.match(/KvellTestAccess\.past\(/g)).toHaveLength(1);
            expect(test).toMatch(/KvellPersonJobs\.openInTest = true;\s+try \{\s+KvellTestAccess\.past\(operation, rows\);\s+\} finally \{\s+KvellPersonJobs\.openInTest = false;\s+KvellPersonJobs\.forget\(\);/);
        }
    });

    // Each of these has failed a first run in Salesforce. (Reserved words are scripts/apexNames.test.js's.)
    test('the tests of who is one person say why in words, hand no query straight to a helper that takes one record or many, and give each one its own count of queries', () => {
        const classes = path.join(root, 'classes');
        for (const file of fs.readdirSync(classes).filter((f) => f.endsWith('Test.cls'))) {
            // Such a call is ambiguous: a query may be one record or a list.
            expect([file, /\b(past|plainly)\(\s*'\w+',\s*\[/.test(bare(fs.readFileSync(path.join(classes, file), 'utf8')))]).toEqual([file, false]);
        }
        const src = bare(fs.readFileSync(path.join(classes, 'KvellOnePersonTest.cls'), 'utf8'));
        // A message that is null fails the assertion itself: each holds words of its own, or is what a helper was given to say.
        const code = src.replace(/'(?:\\.|[^'\\\n])*'/g, "''");
        const asserts = [...code.matchAll(/\bAssert\.\w+\([^;]*\);/g)].map(([a]) => a);
        expect(asserts.length).toBeGreaterThan(40);
        expect(asserts.filter((a) => !/(''[^,']*|, what|, e\.getMessage\(\))\);$/.test(a))).toEqual([]);
        // What changes or asks more than once, moving a center over first, starts its own count of 100 before the first, and makes few calls.
        const tests = src.split(/@IsTest\s+static void /).slice(1).map((t) => t.split('\n    }')[0]);
        expect(tests.length).toBeGreaterThan(11);
        const call = /\b(changedBy|jobsSeenBy)\(/g;
        for (const t of tests) {
            const calls = [...t.matchAll(call)].map((m) => m.index);
            const name = t.split('(')[0];
            expect([name, calls.length <= 4]).toEqual([name, true]);
            expect([name, (t.match(/Test\.startTest\(\)/g) ?? []).length]).toEqual([name, calls.length || /tornRecords/.test(name) ? 1 : 0]);
            if (calls.length) expect([name, t.indexOf('Test.startTest()') < calls[0]]).toEqual([name, true]);
        }
    });

    test('DATA-81 every way a teacher\'s name, email, mobile or ID number changes is in the history as a change of Teachers, the only lines taking two jobs apart reads', () => {
        const apex = (name) => bare(fs.readFileSync(path.join(root, `classes/${name}.cls`), 'utf8'));
        const one = apex('KvellOnePerson');
        expect(one).toMatch(/DETAILS_AREA = 'Teachers';/);
        expect(one).toMatch(/DETAILS_ACTIONS = new List<String>\{ 'Changed', 'Undone' \};/);
        expect(one.match(/FROM Kvell_Change__c\s+WHERE Center__c IN :places AND Area__c = :DETAILS_AREA AND Action__c IN :DETAILS_ACTIONS/g)).toHaveLength(1);

        // In Salesforce. A class new to one of these lists: if it changes any of the four, its line has to be of that area and one of those actions.
        const matching = (pattern) => shippedApex().filter(([, src]) => pattern.test(bare(src))).map(([f]) => f).sort();
        expect(matching(/\bnew Kvell_Teacher__c\s*\(/i)).toEqual([
            'KvellDoor.cls', // the change itself, and their other jobs
            'KvellErase.cls', // its line says "erase", and is no change of a detail; a line it writes over keeps its area
            'KvellIdNumbers.cls', // numbers those who have none, with no line; a number isn't said when two are taken apart
            'KvellOnePerson.cls' // the number that changes when two are joined or taken apart
        ]);
        expect(matching(/\bnew Kvell_Change__c\s*\((?!\s*Id\s*=)/i)).toEqual(['KvellDoor.cls', 'KvellEraseElsewhere.cls', 'KvellFormLink.cls', 'KvellMove.cls']);
        expect(matching(/\bKvellDoor\s*\.\s*log\s*\(/i)).toEqual(['KvellController.cls', 'KvellErase.cls', 'KvellOnePerson.cls']);
        expect(one).toMatch(/KvellDoor\.log\(was\.Center__c, NUMBER_CHANGED, 'Teachers', 'Changed',/);
        const door = apex('KvellDoor');
        const written = [...door.matchAll(/(?<!static Id |Kvell_Change__c )\b(?:log|lineOf)\((?!location, label, area)[^;]*;/g)].map(([call]) => call.replace(/\s+/g, ' '));
        expect(written).toHaveLength(3);
        expect(written[0]).toContain("(String) change.get('area'), (String) change.get('action')"); // what the screens and the connector send, below
        expect(written[1]).toContain("'Teachers', 'Changed', null,"); // their other jobs
        expect(written[2]).toContain("done.Area__c, 'Undone',"); // an Undo

        // On the screens, which the connector's changes go through too: every file that makes a change of a teacher, and what each is kept as.
        const lwc = path.join(repo, 'core/screens/lwc');
        const screens = [...walk(lwc), ...walk(path.join(repo, 'salesforce/connect'))].filter((f) => /\.ts$/.test(f) && !/__tests__/.test(f));
        const makes = screens.filter((f) => /type: 'saveRecord',\s*kind: 'teacher'|Kvell_Teacher__c/.test(bare(fs.readFileSync(f, 'utf8')))).map((f) => path.basename(f, '.ts')).sort();
        expect(makes).toEqual(['importPlan', 'kvellFirstSetup', 'kvellRecords', 'kvellTeacherCard', 'kvellUsualSchedule']); // the first setup only adds; kvellRecords names the object
        const { describeChange } = require('../core/screens/lwc/kvellChangeWords/kvellChangeWords');
        const card = { type: 'saveRecord', kind: 'teacher', record: { id: 't1', name: 'Ana Example', email: 'ana@example.invalid' } };
        const added = { type: 'saveRecord', kind: 'teacher', record: { name: 'Bo Example' } };
        const block = { type: 'saveRecord', kind: 'usualBlock', record: { id: 'b1', effectiveUntil: '2026-12-31' } };
        const ways = {
            card,
            'card, not returning': { type: 'saveRecords', changes: [block, card], how: 'notReturning', startDate: '2027-01-04', teacherIds: ['t1'] },
            import: { type: 'saveRecords', changes: [{ ...card, row: 2, from: { file: 'Staff.csv', row: 2 } }] },
            'import that adds too': { type: 'saveRecords', changes: [{ ...added, row: 2, from: { file: 'Staff.csv', row: 2 } }, { ...card, row: 3, from: { file: 'Staff.csv', row: 3 } }] }
        };
        for (const [way, change] of Object.entries(ways)) {
            const { area, action } = describeChange(change, { teachers: [{ id: 't1', name: 'Ana Example' }] });
            expect([way, area, action]).toEqual([way, 'Teachers', 'Changed']);
        }
    });

    test('ACCESS-68 the connector names nothing that changes who has access: not People and access, not the move, not the way back in', () => {
        const connector = walk(path.join(repo, 'salesforce/connect')).filter((f) => /\.(m?js|ts)$/.test(f) && !/__tests__|node_modules/.test(f));
        expect(connector.length).toBeGreaterThan(2);
        expect(connector.filter((f) => /KvellPeople|KvellMove|KvellWayBack|Kvell_Access|KvellOnePerson|KvellPersonJobs|Kvell_Person_Job/i.test(fs.readFileSync(f, 'utf8'))).map((f) => path.basename(f))).toEqual([]);
    });

    test('the way back in is for the Developer Console alone: nothing shipped calls it, no permission set names it, and each of its two asks who runs the account before anything is read', () => {
        const apex = (name) => bare(fs.readFileSync(path.join(root, `classes/${name}.cls`), 'utf8'));
        const back = apex('KvellWayBack');
        const method = (name) => back.slice(back.search(new RegExp(`static [\\w<>, ]+ ${name}\\(`))).split('\n    }')[0];
        expect(back).toMatch(/^\s*public without sharing class KvellWayBack \{/);
        expect(back).not.toMatch(/@\w*Aura|@RestResource|@InvocableMethod|@Http|\b(global|webservice|implements|virtual|abstract)\b/i);
        expect([...back.matchAll(/^ {4}public static \w+ (\w+)\(/gm)].map((m) => m[1])).toEqual(['nameSuperAdmin', 'putBack', 'isPuttingBack']);
        // The store asks it one thing, whether it is what puts back; no screen, permission set or other class names it at all.
        expect(saying(/\bKvellWayBack\b/i, 'KvellWayBack.cls')).toEqual(['KvellAccessStore.cls']);
        expect(apex('KvellAccessStore').match(/\bKvellWayBack\b[^;)]+/g)).toEqual(['KvellWayBack.isPuttingBack(']);
        const others = [root, path.join(repo, 'core/screens')].flatMap(walk).filter((f) => !/\.(cls|trigger)$|KvellWayBack(Test)?\.cls-meta\.xml$/.test(f) && /\.(js|html|xml|ts)$/.test(f));
        expect(others.length).toBeGreaterThan(100);
        expect(others.filter((f) => /KvellWayBack(?!\.putBack ever reads it)/.test(fs.readFileSync(f, 'utf8'))).map((f) => path.basename(f))).toEqual([]);
        for (const name of ['nameSuperAdmin', 'putBack']) expect([name, method(name).split('\n')[1].trim()]).toEqual([name, 'mustBeTheRunner();']);
        expect(method('mustBeTheRunner').split('\n').slice(1, 2).map((l) => l.trim())).toEqual(['if (!KvellMove.runsTheAccount(UserInfo.getUserId())) throw new RefusedException(NOT_THE_RUNNER);']);
        // Who can sign in is asked under the lock, before whoever is named is looked at.
        const names = method('nameSuperAdmin');
        const order = ['KvellAccessStore.lock()', 'canBeRead(center)', 'KvellAccessNow.known()', 'whoCanSignIn(center, known)', 'if (!still.isEmpty())', 'accountOf(username, known)', 'name(center, person)', 'KvellAccessStore.save(center)'].map((said) => names.indexOf(said));
        expect(order.includes(-1)).toBe(false);
        expect(order).toEqual([...order].sort((a, b) => a - b));
        // What is put back is put back by one call, inside its own flag.
        expect(saying(/\bKvellAccessStore\s*\.\s*(putBack|lockToPutBack|hasCopy)\b/i)).toEqual(['KvellWayBack.cls']);
        expect(back).toMatch(/puttingBack = true;\s+try \{\s+KvellAccessStore\.putBack\([^;]*;[\s\S]*?\} finally \{\s+puttingBack = false;/);
        expect(back.match(/\bputtingBack = true;/g)).toHaveLength(1);
        expect(back).toContain('return puttingBack;');
        // An erasure adds no entry, so every copy put back is held to the entries' titles and names; whose name was taken out, by person, only one that is behind.
        expect(method('putBack')).toMatch(/if \(isBehind\) \{[^{}]*openNothing\(center\);\s+\}\s+KvellAccessStore\.takeOutWhatWasErased\(center, isBehind\);/);
        expect(back.match(/takeOutWhatWasErased/g)).toHaveLength(1);
        const takesOut = apex('KvellAccessStore').split('static void takeOutWhatWasErased(')[1].split('\n    }')[0];
        expect(takesOut).toContain("if ('erasedName'.equals(what)) erased.add(KvellMay.idOf(fields.get('Person')));");
        expect(takesOut).toMatch(/if \(!isBehind\) return;\s+for \([^;]*'users'\)\)\) if \(erased\.contains\(KvellMay\.idOf\(user\.get\('Person'\)\)\)\) user\.put\('Erased', true\);\s*$/);
        expect(apex('KvellAccessStore')).toContain('if (!KvellWayBack.isPuttingBack() || !isHeld || center == null || made.isEmpty()) throw new UnreadableException();');
        expect(saying(/\bKvellMayChange\s*\.\s*nameSuper\b/i)).toEqual(['KvellWayBack.cls']);
        expect(saying(/\bKvellMove\s*\.\s*runsTheAccount\b/i, 'KvellMove.cls')).toEqual(['KvellWayBack.cls']);
        for (const [q] of back.matchAll(/\[\s*SELECT [\s\S]+?\]/g)) expect([q, /WITH SYSTEM_MODE/.test(q)]).toEqual([q, true]);
        expect(back).not.toMatch(/\b(insert|update|upsert|delete|undelete|merge) as\b|\bDatabase\./i);
    });

    // ---------- who reads past what the person signed in may see (the page's "Reads past the person") ----------

    // Kvell_Center__c and every object whose records hang off one, however far down; and their shares.
    const underALocation = new Set(['Kvell_Center__c']);
    for (let before = 0; before !== underALocation.size; ) {
        before = underALocation.size;
        for (const o of objects) if (o.fields.some((f) => underALocation.has(text(f.doc, 'referenceTo')))) underALocation.add(o.api);
    }
    const isUnder = (name) => [...underALocation].some((api) => [api, api.replace(/__c$/, '__Share')].some((n) => n.toLowerCase() === name.toLowerCase()));

    // The place after the bracket that closes the one at `from`, in text whose strings are blanked.
    function closing(blank, from, open, close) {
        let depth = 0;
        for (let i = from; i < blank.length; i++) {
            if (blank[i] === open) depth++;
            else if (blank[i] === close && --depth === 0) return i + 1;
        }
        return blank.length;
    }

    // The classes in this Apex, an inner one as Outer.Inner, with a query of a location or anything under it that isn't both in
    // user mode and in a class with sharing. A query that doesn't say its mode is Salesforce's own system mode; one that doesn't
    // name its object as plain text counts as any; a trigger has no sharing, nor has an inner class that doesn't say.
    function readsPast(src) {
        const strings = src.replace(/'(?:\\.|[^'\\\n])*'|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (m) => (m[0] === "'" ? m : m.replace(/[^\n]/g, ' ')));
        const blank = strings.replace(/'(?:\\.|[^'\\\n])*'/g, (m) => `'${' '.repeat(m.length - 2)}'`);
        const places = [...blank.matchAll(/(?:\b(with|without|inherited)\s+sharing\s+)?\b(?:class|trigger)\s+(\w+)/gi)]
            .map((m) => ({ name: m[2], sharing: m[1]?.toLowerCase() === 'with', from: m.index, to: closing(blank, blank.indexOf('{', m.index), '{', '}') }));
        const found = new Set();
        const look = (at, query, userMode) => {
            const named = [...query.matchAll(/\bFROM\s+(\w+)/gi)].map((m) => m[1]);
            if (named.length && !named.some(isUnder)) return;
            const around = places.filter((p) => p.from <= at && at < p.to);
            if (!around.at(-1)?.sharing || !userMode.test(query)) found.add(around.map((p) => p.name).join('.'));
        };
        for (const m of blank.matchAll(/\[\s*(?:SELECT|FIND)\b/gi)) look(m.index, strings.slice(m.index, closing(blank, m.index, '[', ']')), /\bWITH\s+USER_MODE\b/i);
        for (const m of blank.matchAll(/\b(?:Database\s*\.\s*(?:query|countQuery|getQueryLocator|getCursor)|Search\s*\.\s*(?:query|find))\w*\s*\(/gi)) {
            const inside = m.index + m[0].length;
            // Inline SOQL handed over is looked at above.
            if (!/^\s*\[/.test(blank.slice(inside))) look(m.index, strings.slice(inside, closing(blank, inside - 1, '(', ')')), /\bAccessLevel\s*\.\s*USER_MODE\b/i);
        }
        return [...found];
    }

    test('every class that queries a location, or anything under it, in system mode or without sharing is listed with why', () => {
        // What the look finds, and what it passes over.
        const apex = (sharing, body) => `public ${sharing} class Outer { void a() { ${body} } }`;
        for (const [src, past] of [
            [apex('with sharing', '[SELECT Id FROM Kvell_Room__c WITH USER_MODE];'), []],
            [apex('with sharing', '[SELECT Id FROM Kvell_Room__c WITH SYSTEM_MODE];'), ['Outer']],
            [apex('with sharing', '[SELECT Id FROM Kvell_Room__c];'), ['Outer']],
            [apex('with sharing', '[select Id from kvell_center__share];'), ['Outer']],
            [apex('with sharing', '[SELECT Id FROM User WITH SYSTEM_MODE];'), []],
            [apex('with sharing', `/${'* [SELECT Id FROM Kvell_Room__c]; *'}/ // [SELECT Id FROM Kvell_Room__c];`), []],
            [apex('without sharing', '[SELECT Id FROM Kvell_Change__c WITH USER_MODE];'), ['Outer']],
            [apex('', '[SELECT Id FROM Kvell_Change__c WITH USER_MODE];'), ['Outer']],
            [apex('with sharing', "Database.queryWithBinds('SELECT Id FROM ' + o, binds, AccessLevel.USER_MODE);"), []],
            [apex('with sharing', "Database.queryWithBinds('SELECT Id FROM ' + o, binds, AccessLevel.SYSTEM_MODE);"), ['Outer']],
            [apex('with sharing', 'Database.query(text);'), ['Outer']],
            [apex('with sharing', "Database.countQuery('SELECT COUNT() FROM User WHERE Name = \\'(\\'');"), []],
            ['public with sharing class Outer { private class Inner { void a() { [SELECT Id FROM Kvell_Room__c WITH USER_MODE]; } } }', ['Outer.Inner']],
            ['public without sharing class Outer { private with sharing class Inner { void a() { [SELECT Id FROM Kvell_Room__c WITH USER_MODE]; } } }', []],
            ['trigger Outer on Kvell_Room__c (before insert) { [SELECT Id FROM Kvell_Room__c WITH USER_MODE]; }', ['Outer']]
        ]) expect([src, readsPast(src)]).toEqual([src, past]);
        expect([...underALocation].sort()).toEqual(objects.map((o) => o.api).filter((api) => !['Kvell_Support_Log__c', 'Kvell_Id_Series__c', ...NOBODYS].includes(api)).sort());

        // A class missing here reads what the access question may refuse: say on the page why it may, or have it ask.
        const page = fs.readFileSync(path.join(repo, 'docs/engineering/access-salesforce.md'), 'utf8');
        const section = page.split('\n## ').find((s) => s.startsWith('Reads past the person\n'));
        const listed = [...section.matchAll(/^\| `([\w.]+)` \| (.+) \|$/gm)].map((m) => ({ name: m[1], why: m[2].trim() }));
        expect(listed.map((l) => l.name).sort()).toEqual(shippedApex().flatMap(([, src]) => readsPast(src)).sort());
        for (const { name, why } of listed) expect([name, why.length > 20]).toEqual([name, true]);
    });

    test('the queue that will own departments is for locations alone and has nobody in it', () => {
        expect(fs.readdirSync(path.join(root, 'queues'))).toEqual(['Kvell_Departments.queue-meta.xml']);
        const queue = parse(path.join(root, 'queues/Kvell_Departments.queue-meta.xml'));
        expect([...queue.getElementsByTagName('sobjectType')].map((t) => t.textContent)).toEqual(['Kvell_Center__c']);
        expect([...queue.documentElement.children].map((e) => e.tagName)).toEqual(['doesSendEmailToMembers', 'name', 'queueSobject']);
        expect(text(queue, 'doesSendEmailToMembers')).toBe('false');
    });

    test('no long text field is marked required, which Salesforce refuses to deploy', () => {
        for (const o of objects) {
            for (const f of o.fields.filter((x) => text(x.doc, 'type') === 'LongTextArea')) expect([o.api, f.file, text(f.doc, 'required') === 'true']).toEqual([o.api, f.file, false]);
        }
    });

    test('DATA-63 what Salesforce refuses to deploy: an object with only some of sharing, bulk and streaming on, and a whole number too long for an Integer without its L', () => {
        const objects = fs.readdirSync(path.join(root, 'objects')).map((o) => [o, path.join(root, 'objects', o, `${o}.object-meta.xml`)]).filter(([, file]) => fs.existsSync(file));
        expect(objects.length).toBeGreaterThan(10);
        for (const [o, file] of objects) {
            const flags = fs.readFileSync(file, 'utf8').match(/<enable(?:Sharing|BulkApi|StreamingApi)>\w+/g) ?? [];
            expect([o, [0, 3].includes(flags.length) && new Set(flags.map((f) => f.split('>')[1])).size <= 1]).toEqual([o, true]);
        }
        for (const file of fs.readdirSync(path.join(root, 'classes')).filter((f) => f.endsWith('.cls'))) {
            const code = fs.readFileSync(path.join(root, 'classes', file), 'utf8').replace(/'(?:\\.|[^'\\\n])*'/g, "''");
            expect([file, code.match(/(?<![\w.])\d{10,}(?![\dLl.])/g)]).toEqual([file, null]);
        }
    });

    test('every location, person, age group, absence and cover Apex makes in one go names each field Salesforce requires', () => {
        for (const api of ['Kvell_Center__c', 'Kvell_Teacher__c', 'Kvell_Age_Group__c', 'Kvell_Absence__c', 'Kvell_Cover__c']) {
            const required = objects.find((o) => o.api === api).fields.filter((f) => (text(f.doc, 'required') === 'true' && !text(f.doc, 'defaultValue')) || text(f.doc, 'type') === 'MasterDetail').map((f) => text(f.doc, 'fullName'));
            let made = 0;
            for (const file of fs.readdirSync(path.join(root, 'classes')).filter((f) => f.endsWith('.cls'))) {
                const code = fs.readFileSync(path.join(root, 'classes', file), 'utf8').replace(/'(?:\\.|[^'\\\n])*'/g, "''");
                for (const start of code.matchAll(new RegExp(`new ${api}\\((?!\\s*(?:\\)|Id\\s*=))`, 'g'))) {
                    let to = start.index + start[0].length;
                    for (let depth = 1; depth > 0 && to < code.length; to++) depth += code[to] === '(' ? 1 : code[to] === ')' ? -1 : 0;
                    const values = code.slice(start.index, to);
                    expect([file, values, required.filter((name) => !new RegExp(`\\b${name}\\s*=`).test(values))]).toEqual([file, values, []]);
                    made++;
                }
            }
            expect([api, made > 0]).toEqual([api, true]);
        }
    });

    // Both compile or read as fine here and cost a whole run there: a null message fails an assertion that holds, and a query written
    // inside a call fits a record and a list alike, so Salesforce can't tell which method is meant.
    const nullMessages = (code) => [...code.matchAll(/for \(String (\w+) : new List<String>\{([^}]*)\}\)\s*(\{?)/g)].filter(([, , items]) => /(?:^|,)\s*null\s*(?:,|$)/.test(items)).flatMap((loop) => {
        const from = loop.index + loop[0].length;
        let to = from;
        if (loop[3]) for (let depth = 1; depth > 0 && to < code.length; to++) depth += code[to] === '{' ? 1 : code[to] === '}' ? -1 : 0;
        else to = code.indexOf(';', from) + 1;
        return code.slice(from, to).match(new RegExp(`\\b(?:Assert|System)\\.\\w+\\([^;]*,\\s*${loop[1]}\\s*\\);`, 'g')) ?? [];
    });
    const eitherWay = (code, names) => code.match(new RegExp(`\\b(?:${names.join('|')})\\([^;]*?,\\s*(?:new List<SObject>\\(\\s*)?\\[\\s*SELECT\\b[^\\]]*\\]\\s*\\)`, 'g')) ?? [];

    test('what Salesforce refuses in Apex tests: a message that can be null, and a query written inside a call that takes a record or a list', () => {
        const classes = fs.readdirSync(path.join(root, 'classes')).filter((f) => f.endsWith('.cls')).map((f) => [f, fs.readFileSync(path.join(root, 'classes', f), 'utf8').replace(/'(?:\\.|[^'\\\n])*'/g, "''")]);
        const takes = (type) => classes.flatMap(([, code]) => [...code.matchAll(new RegExp(`static \\w+ (\\w+)\\([^)]*\\b${type} \\w+\\)`, 'g'))].map((m) => m[1]));
        const lists = takes('List<SObject>');
        const both = [...new Set(takes('(?<!<)SObject').filter((name) => lists.includes(name)))].sort();
        expect(both).toEqual(['past', 'plainly']);
        for (const [file, code] of classes) expect([file, nullMessages(code), eitherWay(code, both)]).toEqual([file, [], []]);
        // The two as they were first written, so a check that stopped looking would show.
        expect(nullMessages("for (String name : new List<String>{ '', null }) Assert.areEqual('', find(name).get(''), name);")).toHaveLength(1);
        expect(nullMessages("for (String name : new List<String>{ null, '' }) { if (a) { b(); } Assert.isTrue(ok(name), name); }")).toHaveLength(1);
        expect(nullMessages("for (String name : new List<String>{ null, '' }) { Assert.isTrue(ok(name), '' + name); }")).toEqual([]);
        expect(eitherWay("past('', [SELECT Id FROM Kvell_Access__c]);", both)).toHaveLength(1);
        expect(eitherWay("past('', rows);", both)).toEqual([]);
    });

    // Salesforce allows a test 100 queries, and KvellAccessStoreTest spends four on each center it saves and reads back.
    test('every center of the shared access tables is saved by one turn of KvellAccessStoreTest, 22 at most in each', () => {
        const calls = [...fs.readFileSync(path.join(root, 'classes/KvellAccessStoreTest.cls'), 'utf8').matchAll(/ playTurn\('(\w+)', '(\w+)', (\d+), (\d+)\)/g)];
        expect(new Set(calls.map((c) => c[1])).size).toBe(3);
        for (const table of new Set(calls.map((c) => c[1]))) {
            const turns = calls.filter((c) => c[1] === table);
            const centers = Object.keys(JSON.parse(fs.readFileSync(path.join(repo, `core/door/cases/staticresources/${table}.json`), 'utf8'))[turns[0][2]]).length;
            expect([table, turns.map((c) => Number(c[4]))]).toEqual([table, turns.map(() => turns.length)]);
            expect([table, turns.map((c) => Number(c[3])).sort((a, b) => a - b)]).toEqual([table, turns.map((_, i) => i)]);
            expect([table, Math.ceil(centers / turns.length) <= 22]).toEqual([table, true]);
        }
    });
});
