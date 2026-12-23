/**
 * Writes Kvell's nine Center__c fields as lookups instead of master-detail, into a folder outside
 * the repository: Salesforce won't add a master-detail field to an object that already has records,
 * but it will turn a lookup that every record has filled into one. Steps: SKILL.md, beside this.
 *
 *   node salesforce/skills/add-locations/lookup-variant.mjs <new folder>          the nine fields, not required, and a permission set to fill them in
 *   node salesforce/skills/add-locations/lookup-variant.mjs <new folder> --whole  all of Kvell, for a check-only deploy
 *                                                              to an org whose records have no location yet
 *
 * It never writes inside the repository and talks to no org.
 */
/* global process, console */
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { NOT_HERE, copyFolder, wrongNode } from '../deploy-to-org/deploy-copy.mjs';

const repo = path.resolve(import.meta.dirname, '../../..');
const flags = process.argv.slice(2);
const anyNode = flags.includes('--this-node-anyway');
const [given, flag] = flags.filter((f) => f !== '--this-node-anyway');
const out = given && path.resolve(given);
if (!out || existsSync(out) || out.startsWith(`${repo}${path.sep}`) || (flag && flag !== '--whole')) {
    console.error('Name a folder that isn\'t there yet, outside the repository. Nothing was written.');
    process.exit(1);
}
const whole = flag === '--whole';
// The whole variant erases screens' types into a copy, with the Node that runs this: it must be .nvmrc's (deploy-copy.mjs says how to run it).
if (whole && !anyNode && wrongNode()) {
    console.error(wrongNode().replace(/salesforce\/skills\/deploy-to-org\/deploy-copy\.mjs <the same words>/, 'salesforce/skills/add-locations/lookup-variant.mjs <the same words>').replace('Nothing was sent.', 'Nothing was written.'));
    process.exit(1);
}
const source = path.join(repo, 'salesforce/force-app/main/default');
const target = path.join(out, 'salesforce/force-app/main/default');
mkdirSync(target, { recursive: true });
// The other package folders (the screens in core/screens, the door cases in core/door/cases): the whole
// variant takes every one sfdx-project.json lists, the other none (salesforce/lookupVariant.test.js).
const project = JSON.parse(readFileSync(path.join(repo, 'sfdx-project.json'), 'utf8'));
// Without NOT_HERE, the folder the repository's own file ends with so that a deploy from the repository stops (deploy-to-org/deploy-copy.mjs).
project.packageDirectories = project.packageDirectories.filter((d) => d.path !== NOT_HERE);
const others = project.packageDirectories.map((d) => d.path).filter((p) => p !== 'salesforce/force-app');
if (!whole) project.packageDirectories = project.packageDirectories.filter((d) => d.path === 'salesforce/force-app');
writeFileSync(path.join(out, 'sfdx-project.json'), JSON.stringify(project, null, 2));
cpSync(path.join(repo, '.forceignore'), path.join(out, '.forceignore'));
if (whole) {
    // Each folder as Salesforce is sent it: a screen written in TypeScript as its erased JavaScript (deploy-to-org/deploy-copy.mjs).
    for (const p of ['salesforce/force-app', ...others]) copyFolder(repo, p, out);
}

const shared = [];
for (const object of readdirSync(path.join(source, 'objects'))) {
    const file = path.join('objects', object, 'fields/Center__c.field-meta.xml');
    if (!existsSync(path.join(source, file))) continue;
    shared.push(object);
    const lookup = readFileSync(path.join(source, file), 'utf8')
        .replace(/\n\s*<(relationshipOrder|reparentableMasterDetail|writeRequiresMasterRead)>.*/g, '')
        .replace('<type>MasterDetail</type>', '<type>Lookup</type>')
        .replace('</description>', `</description>\n    <deleteConstraint>${whole ? 'Restrict' : 'SetNull'}</deleteConstraint>`)
        .replace('</relationshipName>', `</relationshipName>\n    <required>${whole}</required>`);
    mkdirSync(path.dirname(path.join(target, file)), { recursive: true });
    writeFileSync(path.join(target, file), lookup);
    if (!whole) continue;
    // With a lookup, who may open a record isn't its location's to say, so the old sharing and access stand in.
    const meta = path.join(target, 'objects', object, `${object}.object-meta.xml`);
    writeFileSync(meta, readFileSync(meta, 'utf8')
        .replace('<externalSharingModel>ControlledByParent<', '<externalSharingModel>Private<')
        .replace('<sharingModel>ControlledByParent<', '<sharingModel>ReadWrite<'));
}
if (!whole) {
    // Whoever fills the fields in must be allowed to see them, which a new field grants nobody.
    const sets = path.join(target, 'permissionsets');
    mkdirSync(sets);
    const grants = shared.map((o) => `    <fieldPermissions>\n        <editable>true</editable>\n        <field>${o}.Center__c</field>\n        <readable>true</readable>\n    </fieldPermissions>\n`
        + `    <objectPermissions>\n        <allowCreate>false</allowCreate>\n        <allowDelete>false</allowDelete>\n        <allowEdit>true</allowEdit>\n        <allowRead>true</allowRead>\n        <modifyAllRecords>false</modifyAllRecords>\n        <object>${o}</object>\n        <viewAllRecords>false</viewAllRecords>\n    </objectPermissions>\n`);
    const ofKind = (tag) => grants.map((g) => g.match(new RegExp(`    <${tag}>[\\s\\S]*?</${tag}>\\n`))[0]).join('');
    writeFileSync(path.join(sets, 'Kvell_Add_Locations.permissionset-meta.xml'), '<?xml version="1.0" encoding="UTF-8"?>\n<PermissionSet xmlns="http://soap.sforce.com/2006/04/metadata">\n'
        + '    <description>Only while locations are being added to this org: fills in each record\'s location. Removed after.</description>\n'
        + `${ofKind('fieldPermissions')}    <label>Kvell Add Locations</label>\n${ofKind('objectPermissions')}</PermissionSet>\n`);
}
if (whole) {
    const file = path.join(target, 'permissionsets/Kvell_Admin.permissionset-meta.xml');
    writeFileSync(file, readFileSync(file, 'utf8').replace(/<objectPermissions>[\s\S]*?<\/objectPermissions>/g, (block) =>
        shared.some((o) => block.includes(`<object>${o}<`)) && block.includes('<allowDelete>true<')
            ? block.replace('<modifyAllRecords>false', '<modifyAllRecords>true').replace('<viewAllRecords>false', '<viewAllRecords>true')
            : block));
}
console.log(`Wrote ${shared.length} lookup fields${whole ? ' and the rest of Kvell' : ''} to ${out}.`);
