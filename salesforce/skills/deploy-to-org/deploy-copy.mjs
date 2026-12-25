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
 *       options must name the org: `--target-org kvell` (or `-o kvell`, `--target-org=kvell`). Any other
 *       org is refused unless the command says so in words with `--other-org` (a center's own org, with its
 *       own alias). This is the one way to deploy or dry-run Kvell.
 *   node salesforce/skills/deploy-to-org/deploy-copy.mjs report|resume|cancel|quick <sf project deploy options>
 *       Runs `sf project deploy report` (and the others) in a small temporary project outside the repository,
 *       with `--target-org` required in the same way. These need no copy of the screens, only a project
 *       that is not the repository's, whose own project file the CLI refuses on purpose (NOT_HERE below).
 *   node salesforce/skills/deploy-to-org/deploy-copy.mjs make <a folder that isn't there yet>
 *       Only makes the copy (to look at it, or for a tool that wants a folder), outside the repository.
 *
 * The temporary folders are removed when the command ends, fails, or is interrupted (Ctrl-C, SIGTERM).
 * This tool's own words go to stderr, so `--json` output on stdout parses. Its erased output depends on
 * the Node that runs it, so it stops when that Node's major version isn't .nvmrc's (`--this-node-anyway` to go on).
 * An option's path is never read from, or written to, a place the person didn't mean: see `readOptions`.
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
 *
 * A version of Kvell that doesn't know People and access is never sent to an org whose center is moved over to it
 * (docs/engineering/access-move.md, "Going back to an older version of Kvell"): `olderFiles` and `isMovedOver` below. The org's own
 * test KvellStaysMovedTest refuses such a deploy too; this says why before anything is sent. The same of a version that doesn't know one
 * person may have several jobs, and an org where someone has (docs/engineering/access-one-person.md): `filesNotKnowingJobs`, `isAnyoneJoined`
 * and KvellStaysJoinedTest.
 */
/* global process, console */
import { spawn, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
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

/** The Node `.nvmrc` pins, as its major number. */
export function pinnedMajor(nvmrc) {
    const m = /^v?(\d+)\./.exec(nvmrc.trim());
    if (!m) throw new Error(`.nvmrc doesn't hold a Node version (${JSON.stringify(nvmrc.trim())}).`);
    return Number(m[1]);
}

/** The sentence to stop with when this Node's major version isn't the one `.nvmrc` pins, or null. Erasing types depends on the Node that does it. */
export function nodeProblem(nvmrc, running = process.versions.node) {
    const want = pinnedMajor(nvmrc);
    if (Number(running.split('.')[0]) === want) return null;
    return `This is Node ${running}, and Kvell's own is ${nvmrc.trim()} (.nvmrc): the types are erased by the Node that runs this, and what Salesforce is sent must not depend on it. Run it again as: npx -y node@${nvmrc.trim().replace(/^v/, '')} salesforce/skills/deploy-to-org/deploy-copy.mjs <the same words>  (or add --this-node-anyway to go on with this one). Nothing was sent.`;
}

/** A path made absolute with `..` and symlinks resolved (the deepest folder that exists is looked up for real, the rest is added), so a link can't hide where it points. */
export function realPath(p) {
    const abs = path.resolve(p);
    let existing = abs;
    const rest = [];
    while (!existsSync(existing) && path.dirname(existing) !== existing) {
        rest.unshift(path.basename(existing));
        existing = path.dirname(existing);
    }
    return path.join(realpathSync(existing), ...rest);
}

const inside = (dir, p) => {
    const d = realPath(dir);
    const q = realPath(p);
    return q === d || q.startsWith(`${d}${path.sep}`);
};

/** Options whose value is a path in the repository's own folders (the copy has the same paths): written as the repository writes them. */
const FROM_REPOSITORY = ['--source-dir', '-d'];
/** Options whose value is a path the person names, read from where they ran the command (never from inside the repository). */
const READ_FROM_HERE = ['--metadata-dir', '--manifest', '-x'];
/** Options whose value is a path the CLI writes to: made absolute from where the person ran the command, so the files land there and not in the copy that is removed. */
const WRITTEN_TO = ['--results-dir', '--output-dir'];
const ORG = ['--target-org', '-o', '-u'];
/** Short options that take a value: written joined to it (`-okvell`) they are refused, so no value hides from the checks above. */
const SHORT_WITH_VALUE = ['-o', '-u', '-d', '-x'];

/**
 * The options of `sf project deploy <something>` as they are passed on, and the org named. Stops, in words, for no org or two, an org
 * other than `kvell` without `--other-org`, and a path that points into the repository where the copy wouldn't be used
 * (an absolute `--source-dir` there, a manifest or metadata folder there, a results folder there).
 * `cwd` is where the person ran the command; `repo` is the repository (the copy has the same layout).
 */
export function readOptions(rest, { cwd = process.cwd(), repo = repoOf } = {}) {
    const out = [];
    const orgs = [];
    let otherOrg = false;
    let anyNode = false;
    for (let i = 0; i < rest.length; i++) {
        const arg = rest[i];
        if (arg === '--other-org') { otherOrg = true; continue; }
        if (arg === '--this-node-anyway') { anyNode = true; continue; }
        if (/^-[a-zA-Z]./.test(arg) && SHORT_WITH_VALUE.includes(arg.slice(0, 2)) && arg[2] !== '=') throw new Error(`${arg} is written joined to its value: write ${arg.slice(0, 2)} ${arg.slice(2)} (a space between), so what it names can be checked. Nothing was sent.`);
        const eq = /^(--?[\w-]+)=(.*)$/s.exec(arg);
        const name = eq ? eq[1] : arg;
        const known = [...ORG, ...FROM_REPOSITORY, ...READ_FROM_HERE, ...WRITTEN_TO].includes(name);
        if (!known) { out.push(arg); continue; }
        let value;
        if (eq) value = eq[2];
        else {
            value = rest[i + 1];
            if (value === undefined || (value.startsWith('-') && value !== '-')) throw new Error(`${name} needs a value. Nothing was sent.`);
            i++;
        }
        if (ORG.includes(name)) {
            orgs.push(value);
            out.push('--target-org', value);
        } else if (FROM_REPOSITORY.includes(name)) {
            const abs = path.isAbsolute(value) ? value : path.resolve(repo, value);
            if (path.isAbsolute(value) && inside(repo, abs)) throw new Error(`${name} ${value} points into the repository itself, which is not what is sent: name it as the repository writes it (${path.relative(realPath(repo), realPath(abs))}), and it is found in the copy. Nothing was sent.`);
            if (!path.isAbsolute(value) && !inside(repo, abs)) throw new Error(`${name} ${value} leads out of the repository (a .. or a link), where the copy has nothing: name the repository's own folders. Nothing was sent.`);
            out.push(name, value);
        } else if (READ_FROM_HERE.includes(name)) {
            const abs = path.resolve(cwd, value);
            if (inside(repo, abs)) throw new Error(`${name} ${value} points into the repository: use a file or folder outside it (--source-dir names the repository's own folders). Nothing was sent.`);
            out.push(name, abs);
        } else {
            const abs = path.resolve(cwd, value);
            if (inside(repo, abs)) throw new Error(`${name} ${value} points into the repository: name a folder outside it. Nothing was sent.`);
            out.push(name, abs);
        }
    }
    if (orgs.length === 0) throw new Error('Name the org: --target-org kvell ... Nothing was sent.');
    if (orgs.length > 1) throw new Error(`The org is named ${orgs.length} times (${orgs.join(', ')}): name it once. Nothing was sent.`);
    if (orgs[0].startsWith('-') || orgs[0] === '') throw new Error('Name the org: --target-org kvell ... Nothing was sent.');
    if (orgs[0] !== 'kvell' && !otherOrg) throw new Error(`The org is ${orgs[0]}, not kvell (Kvell's own). If this is a center's own org and that is meant, say so in words: add --other-org. Nothing was sent.`);
    return { args: out, org: orgs[0], anyNode };
}

/** The Salesforce CLI's own subcommands this tool runs, under `sf project deploy`. */
const DEPLOY_COMMANDS = { deploy: 'start', report: 'report', resume: 'resume', cancel: 'cancel', quick: 'quick' };

/** A small project that is not the repository's, to run the commands that need none of the screens (their folder is empty and real). */
export function makeBareProject(repo, out) {
    const { sourceApiVersion } = JSON.parse(readFileSync(path.join(repo, 'sfdx-project.json'), 'utf8'));
    mkdirSync(path.join(out, 'force-app'), { recursive: true });
    writeFileSync(path.join(out, 'sfdx-project.json'), `${JSON.stringify({ packageDirectories: [{ path: 'force-app', default: true }], sourceApiVersion }, null, 2)}\n`);
}

/** The `sf` now running, and the signal this process was told to stop with, if any. */
let running = null;
let interrupted = null;
/** True once `sf` was really started: before that, nothing can have reached Salesforce. */
let sfStarted = false;
const exitFor = (signal) => 128 + ({ SIGHUP: 1, SIGINT: 2 }[signal] ?? 15);

/** Runs `sf` with `args` in `cwd`, stdio as ours; resolves to its exit status. Says so if `sf` isn't there. */
function runSf(args, cwd) {
    return new Promise((resolve) => {
        const child = spawn('sf', args, { cwd, stdio: 'inherit' });
        running = child;
        child.on('spawn', () => { sfStarted = true; });
        const done = (status) => {
            running = null;
            resolve(status);
        };
        child.on('error', (e) => {
            console.error(e.code === 'ENOENT' ? "The Salesforce CLI (sf) isn't installed, or isn't on this PATH, so nothing was sent. Install it (https://developer.salesforce.com/tools/salesforcecli), then try again." : `Could not start sf: ${e.message}. Nothing was sent.`);
            done(1);
        });
        child.on('close', (code, signal) => done(code ?? (signal ? exitFor(signal) : 1)));
    });
}

/** What decides who opens a location: each asks KvellAccessStore whether the center is moved over, from the version that knows of it on. */
const MUST_ASK = ['KvellCenter.trigger', 'KvellLocations.cls', 'KvellAccess.cls'];

/** What changes or erases a teacher: each asks KvellPersonJobs whether the teacher is one of several jobs of one person, from the version that knows of it on. */
const MUST_KNOW_JOBS = ['KvellDoor.cls', 'KvellErase.cls', 'KvellEraseElsewhere.cls'];

/** Those of these files anywhere under `dir` that don't say this, a comment aside. None when `dir` isn't a folder. */
function filesWithout(dir, files, said) {
    if (!existsSync(dir) || !statSync(dir).isDirectory()) return [];
    return filesUnder(dir).filter((f) => {
        if (!files.includes(path.basename(f))) return false;
        const code = readFileSync(path.join(dir, f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\/\/[^\n]*/g, ' ');
        return !said.test(code);
    }).map((f) => path.basename(f));
}

/** Those of MUST_ASK under `dir` that don't ask: a version of Kvell older than People and access. */
export const olderFiles = (dir) => filesWithout(dir, MUST_ASK, /\bKvellAccessStore\s*\.\s*movedOver\s*\(/i);

/** Those of MUST_KNOW_JOBS under `dir` that don't ask: a version of Kvell older than one person with several jobs. */
export const filesNotKnowingJobs = (dir) => filesWithout(dir, MUST_KNOW_JOBS, /\bKvellPersonJobs\s*\.\s*isJoined\s*\(/i);

/** Whether the org has any record of one of these objects. Stops, in words, when it can't be asked `whether` it has; one that has no such object has none. */
function hasAny(org, cwd, objects, whether) {
    return objects.some((object) => {
        const asked = spawnSync('sf', ['data', 'query', '--target-org', org, '--query', `SELECT COUNT() FROM ${object}`, '--json'], { cwd, encoding: 'utf8' });
        let answer = null;
        try {
            answer = JSON.parse(asked.stdout);
        } catch {
            // Said below: it isn't an answer.
        }
        if (asked.status === 0 && Number.isInteger(answer?.result?.totalSize)) return answer.result.totalSize > 0;
        if (answer?.name === 'INVALID_TYPE' || new RegExp(`sObject type '${object}' is not supported`).test(answer?.message ?? '')) return false;
        throw new Error(`This is an older version of Kvell, and ${org} couldn't be asked whether ${whether}. Nothing was sent.`);
    });
}

/** Whether the org's center is moved over to People and access: it has the access record or any entry. */
export const isMovedOver = (org, cwd) => hasAny(org, cwd, ['Kvell_Access__c', 'Kvell_Access_Entry__c'], 'its center is moved over to People and access');

/** Whether anyone in the org is said to have several jobs. */
export const isAnyoneJoined = (org, cwd) => hasAny(org, cwd, ['Kvell_Person_Job__c'], 'anyone there has several jobs');

function fail(words) {
    console.error(words);
    process.exit(1);
}

/**
 * Runs `use(a path for a copy)` in a new folder that is removed however this ends: `use` finishes, throws, or the
 * process is told to stop (Ctrl-C, SIGTERM, SIGHUP; the signal goes on to a running `sf`, which is waited for, and a second one ends it for certain). Resolves to
 * what `use` gives, or to the signal's exit status.
 */
export async function inTemporaryFolder(use) {
    const base = mkdtempSync(path.join(realpathSync(tmpdir()), 'kvell-deploy-'));
    const stop = (signal) => {
        // A second signal ends `sf` for certain.
        if (interrupted) running?.kill('SIGKILL');
        else running?.kill(signal);
        interrupted ??= signal;
    };
    const handlers = ['SIGINT', 'SIGTERM', 'SIGHUP'].map((s) => [s, () => stop(s)]);
    for (const [s, h] of handlers) process.on(s, h);
    try {
        const status = await use(path.join(base, 'copy'));
        return interrupted ? exitFor(interrupted) : status;
    } finally {
        for (const [s, h] of handlers) process.off(s, h);
        rmSync(base, { recursive: true, force: true });
    }
}

/** `makeCopy` into `out`, and `out` removed again if it can't be finished. */
export function makeCopyOrClean(repo, out) {
    try {
        return makeCopy(repo, out);
    } catch (e) {
        rmSync(out, { recursive: true, force: true });
        throw e;
    }
}

/** The sentence to stop with, if this Node isn't the one `.nvmrc` pins (null otherwise): for everything that erases types into a copy. */
export function wrongNode() {
    return nodeProblem(readFileSync(path.join(repoOf, '.nvmrc'), 'utf8'));
}

async function main(args) {
    const [command, ...given] = args;
    if (command === 'make') {
        const anyNode = given.includes('--this-node-anyway');
        const rest = given.filter((a) => a !== '--this-node-anyway');
        const out = rest[0] && path.resolve(rest[0]);
        if (!out || rest.length !== 1 || existsSync(out) || inside(repoOf, out)) fail("Name a folder that isn't there yet, outside the repository. Nothing was written.");
        const problem = anyNode ? null : wrongNode();
        if (problem) fail(problem.replace('Nothing was sent.', 'Nothing was written.'));
        const made = makeCopyOrClean(repoOf, out);
        console.log(`Copy made at ${out}: ${made.map(([, to]) => to).join(', ') || 'no screen written in TypeScript'}`);
    } else if (command in DEPLOY_COMMANDS) {
        const { args: options, anyNode } = readOptions(given);
        // Only a deploy from the repository's folders erases types into a copy: that is what depends on the Node. A deploy of a metadata folder, and reading or ending a job, send nothing of ours.
        const copies = command === 'deploy' && !options.includes('--metadata-dir');
        const problem = copies && !anyNode ? wrongNode() : null;
        if (problem) fail(problem);
        const status = await inTemporaryFolder(async (out) => {
            if (copies) {
                const made = makeCopyOrClean(repoOf, out);
                // Our own words go to stderr: `--json` output on stdout stays parseable.
                console.error(`Sending a fresh copy of the deploy folders (${made.length} screen(s) from TypeScript: ${made.map(([, to]) => to).join(', ')}) from ${out}`);
            } else {
                makeBareProject(repoOf, out);
                console.error(`Running sf project deploy ${DEPLOY_COMMANDS[command]} in a temporary project at ${out}, outside the repository`);
            }
            if (command === 'deploy') {
                // What is sent: the copy, or the folder named instead of it.
                const sent = copies ? out : options[options.indexOf('--metadata-dir') + 1];
                const older = olderFiles(sent);
                const { org } = readOptions(given);
                if (older.length && isMovedOver(org, out)) {
                    throw new Error(`The center in ${org} is moved over to People and access, and this version of Kvell doesn't know that (${older.join(', ')}). First and last days would stop, and nobody could change who opens a location. Send a newer Kvell instead. Nothing was sent.`);
                }
                const unknowing = filesNotKnowingJobs(sent);
                if (unknowing.length && isAnyoneJoined(org, out)) {
                    throw new Error(`Someone in ${org} has several jobs, and this version of Kvell doesn't know that one person may (${unknowing.join(', ')}). One job's ID number could change alone, and someone who still has another job could be erased. Send a newer Kvell instead. Nothing was sent.`);
                }
            }
            // Told to stop while the copy was being made (a signal is only seen between steps): nothing is sent.
            if (interrupted) return exitFor(interrupted);
            return runSf(['project', 'deploy', DEPLOY_COMMANDS[command], ...options], out);
        });
        // A deploy that ends in an error (a dropped connection, "fetch failed") with no job result may still have reached Salesforce.
        if (command === 'deploy' && status !== 0 && sfStarted) console.error(`The deploy ended with status ${status}. If it printed no result or job id, it may have been sent: look at the org's deploy list (Setup, Deployment Status) before running it again.`);
        // `sf`'s own closing lines tell people to run `sf project deploy resume/report/cancel`, which this repository refuses: say what works.
        if (command === 'deploy' && status === 0 && options.includes('--async')) {
            const at = options.findIndex((o) => o === '--target-org' || o === '-o');
            const org = (at >= 0 && options[at + 1]) || '<org>';
            console.error(`To follow this deploy, run deploy-copy.mjs report --job-id <id> --target-org ${org} (the same for resume, cancel and quick), not \`sf project deploy report\`.`);
        }
        process.exitCode = status;
    } else {
        fail('Usage: deploy-copy.mjs deploy|report|resume|cancel|quick <sf project deploy options, with --target-org kvell>, or deploy-copy.mjs make <new folder>');
    }
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
    main(process.argv.slice(2)).catch((e) => fail(e.message));
}
