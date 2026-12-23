/**
 * Does a typing batch change only comments? It compares every file the branch changes in a folder
 * Salesforce deploys (the package folders in sfdx-project.json at either end) with the same file
 * where the branch left main, as code with comments and layout dropped, and brackets dropped except
 * around the left side of `=` (where they change a function's name). A cast written
 * `/** @type {X} *\/ (value)` reads the same as `value`.
 *
 *   node skills/change/type-a-screen/same-code.mjs [base]     (base defaults to origin/main)
 *
 * Run it on the pull request's latest commit, with the base freshly fetched. It prints one line a
 * file and exits 0 only when every such file is the same code. A file that isn't JavaScript (markup,
 * styles, Apex, metadata), a file added, removed or renamed, and any change to sfdx-project.json or a
 * .forceignore count as changed; so does a file that won't parse.
 *
 *   node skills/change/type-a-screen/same-code.mjs --copy [base]
 *
 * For a branch with a screen written in TypeScript (T30): Salesforce is sent a copy of the deploy folders
 * with each such screen's `.ts` written as its `.js` (salesforce/skills/deploy-to-org/deploy-copy.mjs). This
 * makes that copy from the files on disk and compares it, file by file, with the deploy folders on `base`
 * (default origin/main, at the merge-base): a file is the same bytes, or (JavaScript) the same code, and
 * nothing may be added, missing or different. Exits 0 only then.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { join, posix, relative, sep } from 'node:path';
import process from 'node:process';
import { log } from 'node:console';
import { Buffer } from 'node:buffer';
import { createRequire } from 'node:module';
import { parseSync } from '@babel/core';

const DROPPED = new Set(['start', 'end', 'loc', 'range', 'extra', 'leadingComments', 'trailingComments', 'innerComments', 'comments']);

/** Brackets around the left side of `=` (a default in destructuring too) change a function's name (`x = function () {}` names it x), so they are kept. */
function markAssignedInBrackets(node) {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
        node.forEach(markAssignedInBrackets);
        return;
    }
    if ((node.type === 'AssignmentExpression' || node.type === 'AssignmentPattern') && node.left?.extra?.parenthesized) node.leftInBrackets = true;
    for (const [key, value] of Object.entries(node)) if (!DROPPED.has(key)) markAssignedInBrackets(value);
}

/** The file's code as a tree with no comments, positions or (most) brackets; a file that won't parse throws. */
export function codeOf(text) {
    const ast = parseSync(text, {
        configFile: false,
        babelrc: false,
        sourceType: 'module',
        parserOpts: { plugins: ['decorators'] }
    });
    markAssignedInBrackets(ast.program);
    return JSON.stringify(ast.program, (key, value) => {
        if (DROPPED.has(key)) return undefined;
        return typeof value === 'bigint' ? `${value}n` : value;
    });
}

/** True when two versions of a JavaScript file are the same code. */
export function sameCode(before, after) {
    return codeOf(before) === codeOf(after);
}

function git(...args) {
    return execFileSync('git', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] });
}

function shown(ref, file) {
    try {
        return git('show', `${ref}:${file}`);
    } catch {
        return null;
    }
}

/** The folders Salesforce deploys, from sfdx-project.json at a commit (none if it has no such file). */
function deployedFolders(ref) {
    const project = shown(ref, 'sfdx-project.json');
    if (project === null) return [];
    return JSON.parse(project).packageDirectories.map((d) => {
        const folder = posix.normalize(d.path).replace(/\/+$/, '');
        return folder === '.' ? '' : `${folder}/`;
    });
}

/** Every changed file Salesforce could see, and what it is: 'same code' only for JavaScript with the same code. */
export function verdicts(base = 'origin/main') {
    const from = git('merge-base', base, 'HEAD').trim();
    const folders = [...new Set([...deployedFolders(from), ...deployedFolders('HEAD')])];
    const files = git('diff', '--name-only', '--no-renames', '-z', from, 'HEAD')
        .split('\0')
        .filter(Boolean);
    const out = [];
    for (const f of files) {
        const settings = f === 'sfdx-project.json' || f.split('/').pop() === '.forceignore';
        if (!settings && !folders.some((p) => f.startsWith(p))) continue;
        const before = shown(from, f);
        const after = shown('HEAD', f);
        let verdict;
        if (settings) verdict = 'changed (what Salesforce deploys)';
        else if (before === null || after === null) verdict = before === null ? 'added' : 'removed';
        else if (!/\.m?js$/.test(f)) verdict = 'changed (not JavaScript)';
        else {
            try {
                verdict = sameCode(before, after) ? 'same code' : 'code changed';
            } catch (e) {
                verdict = `can't compare (${e.message.split('\n')[0]})`;
            }
        }
        out.push({ file: f, verdict });
    }
    return out;
}

/** `file` at `ref` as bytes (null if it isn't there). */
function bytesAt(ref, file) {
    try {
        return execFileSync('git', ['show', `${ref}:${file}`], { maxBuffer: 256 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] });
    } catch {
        return null;
    }
}

/** Every file in the folders Salesforce deploys at `ref`, plus the two files that say what is deployed. */
function deployedFiles(ref) {
    const folders = deployedFolders(ref);
    if (!folders.length) return [];
    const listed = git('ls-tree', '-r', '-z', '--name-only', ref, '--', ...folders.map((f) => f.replace(/\/$/, ''))).split('\0').filter(Boolean);
    return [...listed, 'sfdx-project.json', '.forceignore'];
}

/** The copy Salesforce is sent (made now, from the files on disk) against the deploy folders at `base`, one verdict a file. */
export function copyVerdicts(makeCopy, base = 'origin/main', notHere = null, erase = (t) => t) {
    const from = git('merge-base', base, 'HEAD').trim();
    const root = git('rev-parse', '--show-toplevel').trim();
    const dir = mkdtempSync(join(realpathSync(tmpdir()), 'kvell-copy-'));
    try {
        const out = join(dir, 'copy');
        makeCopy(root, out);
        const results = [];
        // A screen already a `.ts` at the base is in the copy as the `.js` it erases to.
        const landed = (f) => (/\/lwc\/\w+\/\w+\.ts$/.test(f) ? f.replace(/\.ts$/, '.js') : f);
        const wanted = new Set(deployedFiles(from).map(landed));
        const ours = new Set(deployedFiles('HEAD').map((f) => (/\/lwc\/\w+\/\w+\.ts$/.test(f) ? f.replace(/\.ts$/, '.js') : f)));
        // What the copy holds that git doesn't list at either commit (a file not committed, or git ignores): the copy is made
        // from the files on disk, so such a file would be sent to Salesforce without being in any commit.
        const inCopy = readdirSync(out, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => relative(out, join(e.parentPath, e.name)).split(sep).join('/'));
        for (const f of inCopy) if (!wanted.has(f) && !ours.has(f)) results.push({ file: f, verdict: 'only in the copy: not committed (untracked, or ignored by git), so on no commit' });
        for (const f of new Set([...wanted, ...ours])) {
            let before = bytesAt(from, f);
            const baseTs = before === null && /\.js$/.test(f) ? bytesAt(from, f.replace(/\.js$/, '.ts')) : null;
            if (baseTs) before = Buffer.from(erase(baseTs.toString('utf8')));
            // The repository's project file ends with the package folder that stops a deploy from the repository; the copy is sent the file without it.
            if (f === 'sfdx-project.json' && before && notHere) before = Buffer.from(before.toString('utf8').replace(new RegExp(`,\\s*\\{\\s*"path":\\s*"${notHere}"\\s*\\}`), ''));
            let after = null;
            try {
                after = readFileSync(join(out, f));
            } catch {
                /* not in the copy */
            }
            if (before === null) results.push({ file: f, verdict: 'added' });
            else if (after === null) results.push({ file: f, verdict: 'missing from the copy' });
            else if (before.equals(after)) results.push({ file: f, verdict: 'same bytes' });
            else if (/(^|\/)__tests__\//.test(f) && /^\*\*\/__tests__\/\*\*$/m.test(readFileSync(join(out, '.forceignore'), 'utf8'))) results.push({ file: f, verdict: 'same code (a test: .forceignore leaves it out of every deploy)' });
            else if (/\.m?js$/.test(f) && bytesAt('HEAD', f.replace(/\.js$/, '.ts'))) {
                let same = false;
                try {
                    same = sameCode(before.toString('utf8'), after.toString('utf8'));
                } catch {
                    /* won't parse: differs */
                }
                results.push({ file: f, verdict: same ? 'same code (erased from its .ts)' : 'code changed' });
            } else results.push({ file: f, verdict: 'changed' });
        }
        return results;
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
}

async function copyMain(base) {
    // Loaded only here: the rest of this script stands alone (its tests run it on its own).
    const { makeCopy, NOT_HERE } = await import('../../../salesforce/skills/deploy-to-org/deploy-copy.mjs');
    const { erase } = createRequire(import.meta.url)('../../../core/build/eraseTypes.cjs');
    const found = copyVerdicts(makeCopy, base, NOT_HERE, erase);
    const count = (v) => found.filter((x) => x.verdict === v).length;
    for (const { file, verdict } of found) if (verdict !== 'same bytes') log(`${verdict}: ${file}`);
    const wrong = found.filter((x) => x.verdict !== 'same bytes' && !x.verdict.startsWith('same code'));
    log(`${count('same bytes')} files the same bytes, ${found.filter((x) => x.verdict.startsWith('same code')).length} the same code (a screen erased from its .ts, or a test .forceignore leaves out).`);
    log(wrong.length ? `${wrong.length} file(s) in the copy differ from ${base}'s.` : 'The copy is the same as the deploy folders on the base.');
    process.exitCode = wrong.length ? 1 : 0;
}

function main() {
    if (process.argv[2] === '--copy') return copyMain(process.argv[3] || 'origin/main');
    const found = verdicts(process.argv[2] || 'origin/main');
    for (const { file, verdict } of found) log(`${verdict}: ${file}`);
    const changed = found.filter((v) => v.verdict !== 'same code').length;
    if (!found.length) log('No file Salesforce deploys changed.');
    log(changed ? `${changed} file(s) change more than comments.` : 'Comments only.');
    process.exitCode = changed ? 1 : 0;
}

const self = realpathSync(fileURLToPath(import.meta.url));
if (process.argv[1] && realpathSync(process.argv[1]) === self) main();
