/**
 * Sends Salesforce the screens that are written in TypeScript (T30, D294). Salesforce's own TypeScript
 * support does not take Kvell's screens as written (it refused kvellMonth for this.template and
 * this.dispatchEvent, tried 2026-12-14; a `.ts` screen using neither might get through, which is not
 * relied on), and the Salesforce CLI sends files from disk, so a screen's `.ts` has to be a
 * `.js` on disk first. That `.js` is never kept in the repository (one source, no copy to go stale): it is
 * written into a fresh copy of the folders sfdx-project.json lists, made for one deploy and thrown away.
 *
 *   node salesforce/skills/deploy-to-org/deploy-copy.mjs deploy <sf project deploy start options>
 *       Makes a fresh copy, runs `sf project deploy start <options>` inside it, removes the copy. The
 *       options must name the org (`--target-org kvell`). This is the one way to deploy or dry-run Kvell.
 *   node salesforce/skills/deploy-to-org/deploy-copy.mjs make <a folder that isn't there yet>
 *       Only makes the copy (to look at it, or for a tool that wants a folder), outside the repository.
 *
 * What makes a stale or half-sent copy impossible:
 * - `deploy` makes its copy from the files as they are at that moment, in a new folder, each time.
 * - A `.ts` file anywhere in a package folder except one directly in a screen's folder (lwc/<name>/<file>.ts, its
 *   own or a helper beside it) stops the copy, and so does a `.js` beside a `.ts` (two sources for one screen).
 * - After copying, every file of every package folder is looked for in the copy (its `.ts` as its `.js`);
 *   any missing, or any extra, stops it. Nothing is deployed from a copy that didn't pass.
 * - The repository's own sfdx-project.json ends with a package folder that isn't there (NOT_HERE below, its
 *   name is the instruction). The Salesforce CLI refuses a project whose package folder is missing, so a plain
 *   `sf project deploy start` in the repository stops, whatever the screens hold, naming that folder. Jest needs
 *   the file by that name (sfdx-lwc-jest reads its package folders), so it stays; the copy gets the real one,
 *   written without that entry. (The refusal is the CLI's own, so it is tried on the Mac, not here:
 *   salesforce/skills/deploy-to-org/SKILL.md says how. deploy-copy.test.mjs holds that the entry is there
 *   and the folder is not.)
 */
/* global process, console */
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const repoOf = path.resolve(import.meta.dirname, '../../..');
const { erase } = createRequire(import.meta.url)('../../../core/build/eraseTypes.cjs');

/** Every file under `dir`, as paths from `dir` with `/`. */
function filesUnder(dir, from = '') {
    return readdirSync(path.join(dir, from), { withFileTypes: true }).flatMap((e) => {
        const rel = from ? `${from}/${e.name}` : e.name;
        return e.isDirectory() ? filesUnder(dir, rel) : [rel];
    });
}

/** The path a package folder's file lands at in the copy: its `.ts` is a `.js`, and only a file directly in a screen's folder (its own, or a helper beside it) may be a `.ts`. */
function landing(folder, rel) {
    if (!rel.endsWith('.ts')) return rel;
    const m = /(?:^|\/)lwc\/(\w+)\/(\w+)\.ts$/.exec(rel);
    if (!m) {
        throw new Error(`${folder}/${rel} is TypeScript, and only a file directly in a screen's folder (lwc/<name>/<file>.ts) is turned into JavaScript for Salesforce. Nothing was copied.`);
    }
    return rel.replace(/\.ts$/, '.js');
}

/**
 * One package folder of `repo` (as sfdx-project.json names it) written into `out` at the same path, each
 * screen's `.ts` as its erased `.js`. Returns the files made from a `.ts`, as [from, to] paths in the repository and in `out`.
 */
export function copyFolder(repo, folder, out) {
    const source = path.join(repo, folder);
    if (!existsSync(source)) throw new Error(`${folder} (a package folder in sfdx-project.json) isn't there. Nothing was copied.`);
    const made = [];
    const expected = new Set();
    for (const rel of filesUnder(source)) {
        const to = landing(folder, rel);
        if (expected.has(to)) throw new Error(`${folder}/${to} would be made twice (a .js beside the .ts it comes from): a screen has one source. Nothing was copied.`);
        expected.add(to);
        const target = path.join(out, folder, to);
        mkdirSync(path.dirname(target), { recursive: true });
        if (to === rel) copyFileSync(path.join(source, rel), target);
        else {
            writeFileSync(target, erase(readFileSync(path.join(source, rel), 'utf8')));
            made.push([`${folder}/${rel}`, `${folder}/${to}`]);
        }
    }
    // Look again at what is on disk: the copy holds exactly the files the folder does, a `.ts` as its `.js`.
    const found = new Set(filesUnder(path.join(out, folder)));
    const lost = [...expected].filter((f) => !found.has(f));
    const extra = [...found].filter((f) => !expected.has(f));
    if (lost.length || extra.length) throw new Error(`The copy of ${folder} isn't the folder: missing ${lost.join(', ') || 'nothing'}, extra ${extra.join(', ') || 'nothing'}.`);
    return made;
}

/** The package folder sfdx-project.json ends with in the repository, which is never there: the CLI refuses a project with a folder that is missing. */
export const NOT_HERE = 'run-salesforce-deploys-through-salesforce-skills-deploy-to-org-deploy-copy-mjs';

/** The package folders Salesforce is sent, from a repository's sfdx-project.json: every one but NOT_HERE. */
export function deployFolders(project) {
    return project.packageDirectories.filter((d) => d.path !== NOT_HERE);
}

/** A copy of everything sfdx-project.json says Salesforce deploys, in `out` (a folder that isn't there yet). Returns the files made from `.ts`. */
export function makeCopy(repo, out) {
    const project = JSON.parse(readFileSync(path.join(repo, 'sfdx-project.json'), 'utf8'));
    mkdirSync(out, { recursive: true });
    const folders = deployFolders(project);
    const made = folders.flatMap((d) => copyFolder(repo, d.path.replace(/\/+$/, ''), out));
    // The project file the CLI is sent is the real one: the repository's, without the entry that stops a deploy from the repository.
    const text = readFileSync(path.join(repo, 'sfdx-project.json'), 'utf8').replace(new RegExp(`,\\s*\\{\\s*"path":\\s*"${NOT_HERE}"\\s*\\}`), '');
    if (text.includes(NOT_HERE) || JSON.stringify(JSON.parse(text).packageDirectories) !== JSON.stringify(folders)) throw new Error('sfdx-project.json is not written as the copy needs it (its last package folder is NOT_HERE, written as { "path": ... }). Nothing was copied.');
    writeFileSync(path.join(out, 'sfdx-project.json'), text);
    copyFileSync(path.join(repo, '.forceignore'), path.join(out, '.forceignore'));
    return made;
}

function fail(words) {
    console.error(words);
    process.exit(1);
}

function main(args) {
    const [command, ...rest] = args;
    if (command === 'make') {
        const out = rest[0] && path.resolve(rest[0]);
        if (!out || rest.length !== 1 || existsSync(out) || out.startsWith(`${repoOf}${path.sep}`)) fail("Name a folder that isn't there yet, outside the repository. Nothing was written.");
        const made = makeCopy(repoOf, out);
        console.log(`Copy made at ${out}: ${made.map(([, to]) => to).join(', ') || 'no screen written in TypeScript'}`);
    } else if (command === 'deploy') {
        const org = rest.indexOf('--target-org');
        if (org < 0 || !rest[org + 1] || rest[org + 1].startsWith('-')) fail('Name the org: deploy --target-org kvell ... Nothing was sent.');
        const out = path.join(mkdtempSync(path.join(realpathSync(tmpdir()), 'kvell-deploy-')), 'copy');
        let status;
        try {
            const made = makeCopy(repoOf, out);
            console.log(`Sending a fresh copy of the deploy folders (${made.length} screen(s) from TypeScript: ${made.map(([, to]) => to).join(', ')}) from ${out}`);
            status = spawnSync('sf', ['project', 'deploy', 'start', ...rest], { cwd: out, stdio: 'inherit' }).status ?? 1;
        } finally {
            rmSync(path.dirname(out), { recursive: true, force: true });
        }
        process.exitCode = status;
    } else {
        fail('Usage: deploy-copy.mjs deploy <sf project deploy start options, with --target-org kvell>, or deploy-copy.mjs make <new folder>');
    }
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
    try {
        main(process.argv.slice(2));
    } catch (e) {
        fail(e.message);
    }
}
