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
 */
import { execFileSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { posix } from 'node:path';
import process from 'node:process';
import { log } from 'node:console';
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

function main() {
    const found = verdicts(process.argv[2] || 'origin/main');
    for (const { file, verdict } of found) log(`${verdict}: ${file}`);
    const changed = found.filter((v) => v.verdict !== 'same code').length;
    if (!found.length) log('No file Salesforce deploys changed.');
    log(changed ? `${changed} file(s) change more than comments.` : 'Comments only.');
    process.exitCode = changed ? 1 : 0;
}

const self = realpathSync(fileURLToPath(import.meta.url));
if (process.argv[1] && realpathSync(process.argv[1]) === self) main();
