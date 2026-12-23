/**
 * Does moving a file from JavaScript to TypeScript change only types? Two modes, one verdict each.
 *
 *   node skills/change/type-connecting-code/same-code.mjs [base]
 *       Every `.ts` file the branch adds beside a `.js` or `.mjs` file of the same name on `base` (default
 *       origin/main, at the merge-base) has its types erased, as the build step erases them
 *       (core/build/eraseTypes.cjs), and is compared with the old file, as code with comments and layout
 *       dropped (the comparison skills/change/type-a-screen/same-code.mjs makes).
 *
 *   node skills/change/type-connecting-code/same-code.mjs --built <before folder> <after folder>
 *       Two builds of the same thing (windows/dist, cloudflare/public, Wrangler's --outdir): every
 *       JavaScript file in both is compared as code, every other file byte for byte.
 *
 * Prints one line for each file; for a file that differs, the statements only one side has. Exits 0 only
 * when every file is the same code, and ends with the verdict: "Same code." or "N file(s) differ.".
 * A file that won't parse counts as differing.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, realpathSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, posix } from 'node:path';
import process from 'node:process';
import { log } from 'node:console';
import { parseSync, transformFromAstSync } from '@babel/core';
import types from '../../../core/build/eraseTypes.cjs';

const DROPPED = new Set(['start', 'end', 'loc', 'range', 'extra', 'leadingComments', 'trailingComments', 'innerComments', 'comments']);

/** Brackets around the left side of `=` change a function's name (`x = function () {}` names it x), so they are kept as a mark. */
function markAssignedInBrackets(node) {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
        node.forEach(markAssignedInBrackets);
        return;
    }
    if ((node.type === 'AssignmentExpression' || node.type === 'AssignmentPattern') && node.left?.extra?.parenthesized) node.leftInBrackets = true;
    for (const [key, value] of Object.entries(node)) if (!DROPPED.has(key)) markAssignedInBrackets(value);
}

/**
 * A file renamed to `.ts` is imported by its new name (`from './place.ts'`, which Node needs to read it straight
 * from its folder): the file extension of an import's or re-export's own file is the one thing read as the same.
 */
const withoutPositions = (node) =>
    JSON.stringify(node, (key, value) => {
        if (DROPPED.has(key)) return undefined;
        if (key === 'source' && value?.type === 'StringLiteral' && value.value.startsWith('.')) return { ...value, value: value.value.replace(/\.(m?js|ts)$/, ''), extra: undefined };
        return typeof value === 'bigint' ? `${value}n` : value;
    });

/** The top-level statements of some JavaScript, each as a tree with no comments, positions or (most) brackets. */
export function statementsOf(text) {
    const ast = parseSync(text, { configFile: false, babelrc: false, sourceType: 'module', parserOpts: { plugins: ['decorators'] } });
    markAssignedInBrackets(ast.program);
    return ast.program.body.map((statement) => ({ key: withoutPositions(statement), statement }));
}

/** The code of one statement, to show. */
function shown(statement) {
    const file = { type: 'File', program: { type: 'Program', sourceType: 'module', body: [statement], directives: [] } };
    const { code } = transformFromAstSync(file, '', { configFile: false, babelrc: false, comments: false });
    return code.length > 400 ? `${code.slice(0, 400)} …` : code;
}

/** The statements only `before` has and only `after` has, by their code (empty when the code is the same). */
export function differences(before, after) {
    const a = statementsOf(before);
    const b = statementsOf(after);
    const left = [...a];
    const right = [];
    for (const item of b) {
        const at = left.findIndex((x) => x.key === item.key);
        if (at >= 0) left.splice(at, 1);
        else right.push(item);
    }
    if (!left.length && !right.length && a.map((x) => x.key).join() !== b.map((x) => x.key).join()) return { only: { before: ['(the same statements in another order)'], after: [] } };
    return left.length || right.length ? { only: { before: left.map((x) => shown(x.statement)), after: right.map((x) => shown(x.statement)) } } : null;
}

/** True when two JavaScript texts are the same code. */
export const sameCode = (before, after) => differences(before, after) === null;

function git(...args) {
    return execFileSync('git', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] });
}

function atBase(ref, file) {
    try {
        return git('show', `${ref}:${file}`);
    } catch {
        return null;
    }
}

/** What a comparison says of one file: 'same code', or why not, with the statements that differ. */
function verdictOf(before, after) {
    try {
        const d = differences(before, after);
        if (!d) return { verdict: 'same code' };
        const lines = [...d.only.before.map((c) => `      main only:   ${c.replace(/\n/g, '\n                   ')}`), ...d.only.after.map((c) => `      branch only: ${c.replace(/\n/g, '\n                   ')}`)];
        return { verdict: 'code differs', lines };
    } catch (e) {
        return { verdict: `can't compare (${String(e.message).split('\n')[0]})` };
    }
}

/** Every `.ts` file the branch has beside a `.js` or `.mjs` file of main's, compared with it once its types are erased. */
export function sources(base = 'origin/main') {
    const from = git('merge-base', base, 'HEAD').trim();
    // The files as they are in the working folder (on the pull request's latest commit, the same as its HEAD).
    const now = git('ls-files', '--cached', '--others', '--exclude-standard', '-z').split('\0').filter((f) => f.endsWith('.ts') && !f.endsWith('.d.ts'));
    const out = [];
    for (const f of now) {
        const stem = f.slice(0, -3);
        const old = [`${stem}.js`, `${stem}.mjs`].find((o) => atBase(from, o) !== null);
        if (!old) continue;
        const after = types.erase(readFileSync(f, 'utf8'));
        out.push({ file: f, was: old, ...verdictOf(atBase(from, old), after) });
    }
    // A JavaScript file of main's the branch removed without a TypeScript file beside it is a file lost, not moved.
    const gone = git('diff', '--name-status', '--no-renames', '-z', from).split('\0').filter(Boolean);
    for (let i = 0; i + 1 < gone.length; i += 2) {
        const [status, file] = [gone[i], gone[i + 1]];
        if (status === 'D' && /\.m?js$/.test(file) && !out.some((o) => o.was === file)) out.push({ file, was: file, verdict: 'removed with no TypeScript file in its place' });
    }
    return out;
}

const files = (dir, prefix = '') =>
    readdirSync(dir).flatMap((name) => {
        const p = join(dir, name);
        return statSync(p).isDirectory() ? files(p, posix.join(prefix, name)) : [posix.join(prefix, name)];
    });

/** Two builds of the same thing, compared file by file. */
export function built(before, after) {
    const names = [...new Set([...files(before), ...files(after)])].sort();
    return names.map((name) => {
        const a = (() => {
            try {
                return readFileSync(join(before, name));
            } catch {
                return null;
            }
        })();
        const b = (() => {
            try {
                return readFileSync(join(after, name));
            } catch {
                return null;
            }
        })();
        if (!a || !b) return { file: name, verdict: a ? 'only in the first build' : 'only in the second build' };
        if (/\.(c|m)?js$/.test(name)) return { file: name, ...verdictOf(a.toString('utf8'), b.toString('utf8')) };
        return { file: name, verdict: a.equals(b) ? 'same bytes' : 'bytes differ' };
    });
}

function report(found) {
    for (const { file, was, verdict, lines } of found) {
        log(`${verdict}: ${file}${was && was !== file ? ` (was ${was})` : ''}`);
        for (const line of lines ?? []) log(line);
    }
    const differ = found.filter((v) => v.verdict !== 'same code' && v.verdict !== 'same bytes').length;
    if (!found.length) log('No file to compare.');
    log(differ || !found.length ? `${differ || 'No'} file(s) differ.` : 'Same code.');
    return differ || !found.length ? 1 : 0;
}

function main() {
    const args = process.argv.slice(2);
    if (args[0] === '--built') {
        if (args.length !== 3) throw new Error('Give the two builds: --built <before folder> <after folder>');
        process.exitCode = report(built(args[1], args[2]));
    } else process.exitCode = report(sources(args[0] || 'origin/main'));
}

const self = realpathSync(fileURLToPath(import.meta.url));
if (process.argv[1] && realpathSync(process.argv[1]) === self) main();
