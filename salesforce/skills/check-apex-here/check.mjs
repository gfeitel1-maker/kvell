// Compiles this folder's Apex on this computer, with no org: see SKILL.md beside this file.
// Exit 0: no new error. 1: errors, listed. 2: not checked (never a pass).
import { execFileSync, spawnSync } from 'node:child_process';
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

// What the compiler needs to know of each object, written as the extension writes its own stand-ins.
function standIns(ws, files) {
    const objects = {};
    const children = {};
    for (const f of files) {
        const at = /objects\/(\w+__c)\/fields\/[^/]+\.field-meta\.xml$/.exec(f);
        if (!at) continue;
        const text = readFileSync(f, 'utf8');
        const tag = (name) => new RegExp(`<${name}>(.*?)<`).exec(text)?.[1];
        const [field, type, to, list] = ['fullName', 'type', 'referenceTo', 'relationshipName'].map(tag);
        const fields = (objects[at[1]] ??= []);
        if (type === 'Lookup' || type === 'MasterDetail') {
            fields.push(`Id ${field}`, `${to} ${field.replace(/__c$/, '__r')}`);
            if (list) (children[to] ??= []).push(`List<${at[1]}> ${list}__r`);
        } else fields.push(`${FIELD_TYPES[type] ?? 'String'} ${field}`);
    }
    const write = (kind, name, fields) => {
        const folder = join(ws, '.sfdx', 'tools', 'sobjects', kind);
        mkdirSync(folder, { recursive: true });
        const body = ['Id Id', ...fields].map((f) => `    global ${f};\n`).join('');
        writeFileSync(join(folder, `${name}.cls`), `// This file is generated as an Apex representation of the\nglobal class ${name} {\n${body}}\n`);
    };
    const every = ['String Name', 'Id OwnerId', 'Id CreatedById', 'User CreatedBy', 'Datetime CreatedDate', 'Datetime LastModifiedDate', 'Id LastModifiedById', 'User LastModifiedBy', 'Datetime SystemModstamp', 'Boolean IsDeleted'];
    for (const [name, fields] of Object.entries(objects)) {
        write('customObjects', name, [...every, ...fields, ...(children[name] ?? [])]);
        write('customObjects', name.replace(/__c$/, '__Share'), ['Id ParentId', 'Id UserOrGroupId', 'String AccessLevel', 'String RowCause']);
    }
    for (const [name, fields] of Object.entries(STANDARD)) write('standardObjects', name, ['String Name', ...fields.split(', ').filter(Boolean)]);
}

// Compiles the force-app folder in `ws` and returns its errors, paths from `ws`.
function compile(ws, jar, bin) {
    writeFileSync(join(ws, 'sfdx-project.json'), JSON.stringify({ packageDirectories: [{ path: APEX, default: true }], sourceApiVersion: '62.0' }));
    const files = walk(join(ws, APEX));
    standIns(ws, files);
    const sources = files.filter((f) => /\.(cls|trigger)$/.test(f)).sort();
    const run = spawnSync(bin, ['-Xmx700m', '-Ddebug.internal.errors=true', '-Ddebug.semantic.errors=true', '-Dlwc.typegeneration.disabled=true', '-cp', jar, join(HERE, 'Check.java'), ws, ...sources], {
        cwd: ws, encoding: 'utf8', timeout: 180000, maxBuffer: 64 * 1024 * 1024
    });
    const lines = (run.stdout ?? '').split('\n');
    if (run.status !== 0 || !lines.includes(`DONE ${sources.length}`)) {
        const said = (run.stderr ?? '').split('\n').filter((l) => /Exception|Error|not indexed/.test(l)).slice(-8).join('\n');
        notChecked(`the compiler didn't finish (${run.error?.message ?? `exit ${run.status}`}). A newer extension may have changed it.\n${said}`);
    }
    return lines.filter((l) => l.includes('\t')).map((l) => {
        const [file, line, message] = l.split('\t');
        return { file: file.slice(file.indexOf(`/${APEX}/`) + 1), line, message };
    });
}

// The rule for what is left out (SKILL.md, "What is left out"). A lower-case name that "does not exist" is
// only the same complaint in the same file.
const known = ({ file, message }) => (/^Variable does not exist: [a-z]\w*$/.test(message) ? `${basename(file)} ${message}` : message);
const BLIND = [/\bSystem\.\w*Exception\b/, /^Cannot lock rows for an SObject type/];

const jar = extensionJar();
const bin = java();
const git = (...args) => execFileSync('git', ['-C', ROOT, ...args], { encoding: 'utf8' }).trim();
const work = mkdtempSync(join(tmpdir(), 'kvell-apex-'));
let found, baseline, base;
// notChecked ends the process, which skips `finally`.
process.on('exit', () => rmSync(work, { recursive: true, force: true }));
try {
    base = git('merge-base', 'HEAD', process.argv[2] ?? 'origin/main');
    for (const side of ['base', 'here']) mkdirSync(join(work, side));
    execFileSync('git', ['-C', ROOT, 'archive', '--output', join(work, 'base.tar'), base, APEX]);
    execFileSync('tar', ['-xf', join(work, 'base.tar'), '-C', join(work, 'base')]);
    cpSync(join(ROOT, APEX), join(work, 'here', APEX), { recursive: true });
    baseline = compile(join(work, 'base'), jar, bin);
    found = compile(join(work, 'here'), jar, bin);
} catch (e) {
    notChecked(e.message);
}

const drawn = new Set(baseline.map(known));
const errors = found.filter((e) => !drawn.has(known(e)) && !BLIND.some((b) => b.test(e.message)));
for (const e of errors) console.log(`${e.file}:${e.line} ${e.message}`);
console.log(`${errors.length} Apex error(s); ${found.length - errors.length} left out as this tool's own (${ROOT}, compared with ${base.slice(0, 8)}). Not a dry run: see SKILL.md.`);
process.exitCode = errors.length ? 1 : 0;
