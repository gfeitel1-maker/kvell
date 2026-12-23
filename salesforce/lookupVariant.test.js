/**
 * The add-locations skill's variant (salesforce/skills/add-locations/lookup-variant.mjs) writes a
 * project to deploy from: every package folder its sfdx-project.json lists must be there, whatever
 * folders the repository's own sfdx-project.json comes to list.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const repo = path.join(__dirname, '..');
const script = path.join(repo, 'salesforce/skills/add-locations/lookup-variant.mjs');

describe.each([[[]], [['--whole']]])('the lookup variant %j', (flags) => {
    let out;
    beforeAll(() => {
        out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'kvell-variant-')), 'variant');
        execFileSync(process.execPath, [script, out, ...flags, '--this-node-anyway'], { stdio: 'pipe' });
    });
    afterAll(() => fs.rmSync(path.dirname(out), { recursive: true, force: true }));

    test('has every package folder its sfdx-project.json lists', () => {
        const project = JSON.parse(fs.readFileSync(path.join(out, 'sfdx-project.json'), 'utf8'));
        const missing = project.packageDirectories.map((d) => d.path).filter((p) => !fs.existsSync(path.join(out, p)));
        expect(missing).toEqual([]);
    });

    test(flags.length ? 'takes every package folder the repository lists' : 'lists only the Salesforce folder', () => {
        const project = JSON.parse(fs.readFileSync(path.join(out, 'sfdx-project.json'), 'utf8'));
        const ours = JSON.parse(fs.readFileSync(path.join(repo, 'sfdx-project.json'), 'utf8'));
        // The repository's own file ends with a folder that is never there, so that a deploy from it stops; no variant has it.
        const want = flags.length ? ours.packageDirectories.map((d) => d.path).filter((p) => fs.existsSync(path.join(repo, p))) : ['salesforce/force-app'];
        expect(project.packageDirectories.map((d) => d.path)).toEqual(want);
    });
});
