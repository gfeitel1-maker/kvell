// Compiles this folder's Apex on this computer, with no org: see SKILL.md beside this file.
// Exit 0: no new error. 1: errors, listed. 2: not checked (never a pass).
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync, cpSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import process from 'node:process';
import console from 'node:console';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..', '..');
const APEX = 'salesforce/force-app';

// Salesforce's own objects as far as Kvell's Apex names them: "Type name" fields besides Id and Name.
// One that is missing shows as "Invalid type" or "Field does not exist": add it here.
const STANDARD = {
    ApexClass: '', ApexTrigger: '', Attachment: '', ContentVersion: '', CronTrigger: '', EmailServicesAddress: '',
    EmailServicesFunction: '', OrgWideEmailAddress: '', Site: '', SiteDetail: '',
    AsyncApexJob: 'String Status, String JobType, ApexClass ApexClass, Id ApexClassId',
    FieldPermissions: 'Id ParentId, String SobjectType, String Field, Boolean PermissionsRead, Boolean PermissionsEdit',
    Group: 'String DeveloperName, String Type, Id RelatedId, Boolean DoesSendEmailToMembers',
    GroupMember: 'Id GroupId, Id UserOrGroupId',
    ObjectPermissions: 'Id ParentId, String SobjectType, Boolean PermissionsRead, Boolean PermissionsCreate, Boolean PermissionsEdit, Boolean PermissionsDelete, Boolean PermissionsViewAllRecords, Boolean PermissionsModifyAllRecords, PermissionSet Parent',
    PermissionSet: 'String Label, Boolean IsOwnedByProfile, Id ProfileId, Profile Profile, Boolean PermissionsViewAllData, Boolean PermissionsModifyAllData, Boolean PermissionsManageUsers',
    PermissionSetAssignment: 'Id AssigneeId, User Assignee, Id PermissionSetId, PermissionSet PermissionSet, Id PermissionSetGroupId, Boolean IsActive',
    PermissionSetGroup: 'String DeveloperName, String Status, String MasterLabel',
    PermissionSetGroupComponent: 'Id PermissionSetId, Id PermissionSetGroupId, PermissionSet PermissionSet, PermissionSetGroup PermissionSetGroup',
    Profile: 'String UserType',
    QueueSobject: 'Id QueueId, String SobjectType, Group Queue',
    StaticResource: 'Blob Body',
    User: 'String FirstName, String LastName, String Alias, String Email, String EmailEncodingKey, String LanguageLocaleKey, String LocaleSidKey, Id ProfileId, Profile Profile, String TimeZoneSidKey, Id UserRoleId, String Username, Boolean IsActive',
    UserLogin: 'Id UserId, Boolean IsFrozen, Boolean IsPasswordLocked',
    UserRecordAccess: 'Id UserId, Id RecordId, Boolean HasReadAccess, Boolean HasEditAccess',
    UserRole: 'String DeveloperName, Id ParentRoleId'
};
const FIELD_TYPES = { Checkbox: 'Boolean', Date: 'Date', DateTime: 'Datetime', Number: 'Decimal', Time: 'Time', Currency: 'Decimal', Percent: 'Decimal' };

function notChecked(why) {
    console.error(`Apex NOT CHECKED (this is not a pass): ${why}`);
    process.exit(2);
}

function extensionJar() {
    const dir = join(homedir(), '.vscode', 'extensions');
    const found = (existsSync(dir) ? readdirSync(dir) : [])
        .filter((n) => /^salesforce\.salesforcedx-vscode-apex-\d/.test(n))
        .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
        .map((n) => join(dir, n, 'dist', 'apex-jorje-lsp.jar'))
        .filter(existsSync);
    return found.at(-1) ?? notChecked("the Salesforce Apex extension for VS Code isn't installed on this computer.");
}

function java() {
    const homes = [process.env.JAVA_HOME, '/opt/homebrew/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home', '/opt/homebrew/opt/openjdk/libexec/openjdk.jdk/Contents/Home'];
    const found = homes.filter(Boolean).map((h) => join(h, 'bin', 'java')).find(existsSync);
    return found ?? (spawnSync('java', ['-version']).status === 0 ? 'java' : notChecked("Java (11 or newer) isn't installed on this computer."));
}

const walk = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]));

// Kvell's own objects, from the objects folder: each field's Apex type, its lookups and its lists of children.
function model(files) {
    const objects = {};
    const children = {};
    for (const f of files) {
        const at = /objects\/(\w+__c)\//.exec(f);
        if (at) objects[at[1]] ??= {};
        if (!at || !/\/fields\/[^/]+\.field-meta\.xml$/.test(f)) continue;
        const text = readFileSync(f, 'utf8');
        const tag = (name) => new RegExp(`<${name}>(.*?)<`).exec(text)?.[1];
        const [field, type, to, list] = ['fullName', 'type', 'referenceTo', 'relationshipName'].map(tag);
        const lookup = type === 'Lookup' || type === 'MasterDetail';
        objects[at[1]][field] = lookup ? { type: 'Id', to } : { type: FIELD_TYPES[type] ?? 'String' };
        if (lookup && list) (children[to] ??= {})[`${list}__r`] = at[1];
    }
    return { objects, children };
}

// What the compiler needs to know of each object, written as the extension writes its own stand-ins.
function standIns(ws, { objects, children }) {
    const write = (kind, name, fields) => {
        const folder = join(ws, '.sfdx', 'tools', 'sobjects', kind);
        mkdirSync(folder, { recursive: true });
        const body = ['Id Id', ...fields].map((f) => `    global ${f};\n`).join('');
        writeFileSync(join(folder, `${name}.cls`), `// This file is generated as an Apex representation of the\nglobal class ${name} {\n${body}}\n`);
    };
    const every = ['String Name', 'Id OwnerId', 'Id CreatedById', 'User CreatedBy', 'Datetime CreatedDate', 'Datetime LastModifiedDate', 'Id LastModifiedById', 'User LastModifiedBy', 'Datetime SystemModstamp', 'Boolean IsDeleted'];
    for (const [name, fields] of Object.entries(objects)) {
        const own = Object.entries(fields).flatMap(([field, { type, to }]) => (to ? [`Id ${field}`, `${to} ${field.replace(/__c$/, '__r')}`] : [`${type} ${field}`]));
        const lists = Object.entries(children[name] ?? {}).map(([list, child]) => `List<${child}> ${list}`);
        write('customObjects', name, [...every, ...own, ...lists]);
        write('customObjects', name.replace(/__c$/, '__Share'), ['Id ParentId', 'Id UserOrGroupId', 'String AccessLevel', 'String RowCause']);
    }
    for (const [name, fields] of Object.entries(STANDARD)) write('standardObjects', name, ['String Name', ...fields.split(', ').filter(Boolean)]);
}

// Apex without its comments, and with every text literal emptied, lines kept.
const bare = (apex) => apex.replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\/|'(?:\\.|[^'\\\n])*'/g, (m) => (m[0] === "'" ? "''" : m.replace(/[^\n]/g, ' ')));

// The custom fields of Kvell's own objects named in static queries and describes, which the compiler here never
// looks at. Only names ending __c or __r are checked: a standard field, or a query built as text, is not.
function fieldErrors(file, apex, { objects, children }) {
    const errors = [];
    const text = bare(apex);
    const say = (at, message) => errors.push({ file, line: String(text.slice(0, at).split('\n').length), message });
    const check = (query, at, outer) => {
        // Queries inside this one first, each blanked so its names aren't read as this one's.
        const inner = [];
        for (let open = query.search(/\(\s*SELECT\b/i); open >= 0; open = query.search(/\(\s*SELECT\b/i)) {
            let end = open + 1;
            for (let depth = 1; end < query.length && depth; end++) depth += query[end] === '(' ? 1 : query[end] === ')' ? -1 : 0;
            inner.push([query.slice(open + 1, end - 1), at + open + 1]);
            query = query.slice(0, open) + query.slice(open, end).replace(/[^\n]/g, ' ') + query.slice(end);
        }
        const from = /\bFROM\s+(\w+)/i.exec(query)?.[1] ?? '';
        const object = from.endsWith('__r') ? children[outer]?.[from] : from;
        for (const [q, where] of inner) check(q, where, object);
        if (from.endsWith('__r') && outer in objects && !object) say(at, `Query: ${outer} has no list called ${from}`);
        if (!(object in objects)) return;
        for (const m of query.replace(/:\s*[\w.]+/g, (b) => ' '.repeat(b.length)).matchAll(/[A-Za-z_][\w.]*/g)) {
            if (m[0] === from || !/__[cr]\b/i.test(m[0])) continue;
            let on = object;
            for (const step of m[0].split('.')) {
                if (!(on in objects)) break;
                if (!/__[cr]$/i.test(step)) {
                    if (step.toLowerCase() === 'createdby' || step.toLowerCase() === 'owner') break;
                    continue;
                }
                const field = Object.keys(objects[on]).find((f) => f.toLowerCase() === step.replace(/__r$/i, '__c').toLowerCase());
                if (!field) {
                    say(at + m.index, `Query: ${on} has no field ${step}`);
                    break;
                }
                on = objects[on][field].to;
            }
        }
    };
    for (let start = text.search(/\[\s*SELECT\b/i), from = 0; start >= 0; start = text.slice(from).search(/\[\s*SELECT\b/i)) {
        start += from;
        let end = start + 1;
        for (let depth = 1; end < text.length && depth; end++) depth += text[end] === '[' ? 1 : text[end] === ']' ? -1 : 0;
        check(text.slice(start + 1, end - 1), start + 1, null);
        from = end;
    }
    for (const m of text.matchAll(/\bSObjectType\.(\w+__c)\.fields\.(\w+__c)\b/gi)) {
        const [, object, field] = m;
        if (object in objects && !Object.keys(objects[object]).some((f) => f.toLowerCase() === field.toLowerCase())) {
            say(m.index, `Describe: ${object} has no field ${field}`);
        }
    }
    return errors;
}

let child;
function run(bin, args, cwd) {
    return new Promise((done) => {
        let out = '';
        let err = '';
        child = spawn(bin, args, { cwd, timeout: 180000, stdio: ['ignore', 'pipe', 'pipe'] });
        child.stdout.setEncoding('utf8').on('data', (d) => (out += d));
        child.stderr.setEncoding('utf8').on('data', (d) => (err += d));
        child.on('error', (e) => done({ status: e.message, out, err }));
        child.on('close', (code, signal) => done({ status: code ?? signal, out, err }));
    });
}

// Compiles the force-app folder in `ws`: the compiler's errors and the queries', paths from `ws`.
async function compile(ws, jar, bin) {
    writeFileSync(join(ws, 'sfdx-project.json'), JSON.stringify({ packageDirectories: [{ path: APEX, default: true }], sourceApiVersion: '62.0' }));
    const files = walk(join(ws, APEX));
    const known = model(files);
    standIns(ws, known);
    const sources = files.filter((f) => /\.(cls|trigger)$/.test(f)).sort();
    const { status, out, err } = await run(bin, ['-Xmx700m', '-Ddebug.internal.errors=true', '-Ddebug.semantic.errors=true', '-Dlwc.typegeneration.disabled=true', '-cp', jar, join(HERE, 'Check.java'), ws, ...sources], ws);
    const lines = out.split('\n');
    if (status !== 0 || !lines.includes(`DONE ${sources.length}`)) {
        const said = err.split('\n').filter((l) => /Exception|Error|not indexed/.test(l)).slice(-8).join('\n');
        notChecked(`the compiler didn't finish (exit ${status}). A newer extension may have changed it.\n${said}`);
    }
    const inApex = (f) => f.slice(f.indexOf(`/${APEX}/`) + 1);
    const compiled = lines.filter((l) => l.includes('\t')).map((l) => {
        const [file, line, message] = l.split('\t');
        return { file: inApex(file), line, message };
    });
    const classes = Object.fromEntries(sources.map((f) => [basename(f).replace(/\.\w+$/, ''), bare(readFileSync(f, 'utf8'))]));
    return { compiled, fields: sources.flatMap((f) => fieldErrors(inApex(f), readFileSync(f, 'utf8'), known)), classes, ...known };
}

// What is left out whether or not `main` draws it (SKILL.md, "What is left out"): only the shapes the extension's
// incomplete library is known to give, each checked against Kvell's own code where there is something to check.
const EXCEPTION = 'System\\.\\w*Exception';
const SHAPES = [
    new RegExp(`^(Throw expression|Catch block variable) must be of type exception: ${EXCEPTION}$`),
    new RegExp(`never an instance of ${EXCEPTION}$`),
    new RegExp(`^Method does not exist or incorrect signature: void (getMessage|setMessage|getTypeName|getStackTraceString|getLineNumber|getCause|getDml\\w+|getNumDml)\\([^)]*\\) from the type ${EXCEPTION}$`),
    /^Variable does not exist: (USER|SYSTEM)_MODE$/,
    /^Cannot lock rows for an SObject type that can not be updated: \w+__c$/
];

// Commas outside <>, so that Map<String, Object> stays one.
const split = (list) => list.split(/,(?![^<>]*>)/).map((x) => x.trim()).filter(Boolean);

// A call into one of Kvell's own classes that the compiler refuses. Its message is the same whether the call is
// broken or only hands a Salesforce exception over, so what `main` draws can't tell them apart: the class can.
// A method no longer static, or private now and called from another class, is broken for its callers: `was` is the
// classes of the commit compared with. Returns 'valid', 'broken', or nothing where the comparison with `main` decides.
const declarations = (text, method) => [...text.matchAll(new RegExp(`([^;{}]*[\\w>\\]])\\s+${method}\\s*\\(([^()]*)\\)\\s*\\{`, 'gi'))]
    .map((m) => ({
        takes: split(m[2]).map((p) => p.replace(/^final\s+/i, '').replace(/\s+\w+$/, '')),
        isStatic: /\bstatic\b/i.test(m[1]), isPrivate: !/\b(public|global|protected)\b/i.test(m[1])
    }));
function ownCall({ file, message }, classes, was) {
    const at = /^Method does not exist or incorrect signature: (?:void )?(\w+)\((.*)\) from the type (\w+)$/.exec(message);
    if (!at || !(at[3] in classes)) return undefined;
    const [, method, given, type] = at;
    const declared = declarations(classes[type], method);
    if (!declared.length) return 'broken';
    const args = split(given);
    const passed = args.map((a) => new RegExp(`^${EXCEPTION}$`).test(a));
    if (!passed.includes(true)) return undefined;
    const earlier = declarations(was[type] ?? '', method);
    const takes = declared.some((one) => {
        if (one.takes.length !== args.length || !passed.every((is, i) => !is || one.takes[i] === 'Exception')) return false;
        if (one.isPrivate && basename(file).replace(/\.\w+$/, '') !== type) return false;
        return one.isStatic || !earlier.some((e) => e.isStatic && String(e.takes) === String(one.takes));
    });
    return takes ? 'valid' : 'broken';
}

// A describe of an object or field that Kvell has is valid; a misspelt one is still reported.
function describes(message, objects) {
    const at = /^Variable does not exist: (?:Schema\.SObjectType\.(\w+__c)(?:\.fields(?:\.(\w+__c))?)?|(\w+__c)\.SObjectType)$/.exec(message);
    if (!at) return false;
    const [, object = at[3], field] = at;
    return object in objects && (!field || field in objects[object]);
}

const ownShape = (e, { classes, objects }, was) => SHAPES.some((s) => s.test(e.message)) || ownCall(e, classes, was) === 'valid' || describes(e.message, objects);

if (process.platform !== 'darwin') notChecked('this check has only been made to work on a Mac.');
const jar = extensionJar();
const bin = java();
const git = (...args) => execFileSync('git', ['-C', ROOT, ...args], { encoding: 'utf8' }).trim();

// Every Apex file and object file of a folder, with its text: what there is to compare.
const contents = (ws) => walk(join(ws, APEX)).filter((f) => /\.(cls|trigger)$|\/objects\/.*\.xml$/.test(f)).sort()
    .map((f) => [f.slice(ws.length), readFileSync(f, 'utf8')]);

const work = mkdtempSync(join(tmpdir(), 'kvell-apex-'));
// Its own folder and nothing else, however the run ends: notChecked, an error or a stop.
process.on('exit', () => rmSync(work, { recursive: true, force: true }));
for (const [signal, number] of [['SIGHUP', 1], ['SIGINT', 2], ['SIGTERM', 15]]) {
    process.on(signal, () => {
        child?.kill('SIGKILL');
        process.exit(128 + number);
    });
}

let found, baseline, base;
try {
    base = git('merge-base', 'HEAD', process.argv[2] ?? 'origin/main');
    for (const side of ['base', 'here']) mkdirSync(join(work, side));
    execFileSync('git', ['-C', ROOT, 'archive', '--output', join(work, 'base.tar'), base, APEX]);
    execFileSync('tar', ['-xf', join(work, 'base.tar'), '-C', join(work, 'base')]);
    cpSync(join(ROOT, APEX), join(work, 'here', APEX), { recursive: true });
    const here = contents(join(work, 'here'));
    if (!here.some(([f]) => /\.(cls|trigger)$/.test(f))) notChecked(`there is no Apex class in ${join(ROOT, APEX)}.`);
    if (JSON.stringify(here) === JSON.stringify(contents(join(work, 'base')))) {
        notChecked(`nothing to compare: the Apex and objects here are those of ${base.slice(0, 8)}. Name the last commit that passed a dry run.`);
    }
    baseline = await compile(join(work, 'base'), jar, bin);
    found = await compile(join(work, 'here'), jar, bin);
} catch (e) {
    notChecked(e.message);
}

// What the compiled commit draws is counted file by file, so one more of the same is reported.
const key = ({ file, message }) => `${basename(file)}\t${message}`;
const counts = (list) => list.reduce((map, e) => map.set(key(e), (map.get(key(e)) ?? 0) + 1), new Map());
const before = counts(baseline.compiled);
// Certain whatever `main` draws: a broken call into Kvell's own classes, and a field its objects don't have.
const broken = found.compiled.filter((e) => ownCall(e, found.classes, baseline.classes) === 'broken');
const sure = [...broken, ...found.fields];
const compared = found.compiled.filter((e) => !broken.includes(e) && !ownShape(e, found, baseline.classes));
const now = counts(compared);
const errors = [...sure, ...compared.filter((e) => now.get(key(e)) > (before.get(key(e)) ?? 0))];
let extra = sure.length;
for (const [k, n] of now) extra += Math.max(0, n - (before.get(k) ?? 0));
for (const e of errors) {
    const had = !sure.includes(e) && before.get(key(e));
    console.log(`${e.file}:${e.line} ${e.message}${had ? ` (${now.get(key(e)) - had} more of these than before in this file; which line is new isn't known)` : ''}`);
}
console.log(`${extra} Apex error(s); ${found.compiled.length + found.fields.length - extra} left out as this tool's own (${ROOT}, compared with ${base.slice(0, 8)}). Not a dry run: see SKILL.md.`);
process.exitCode = extra ? 1 : 0;
