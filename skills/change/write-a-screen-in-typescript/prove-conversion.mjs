/**
 * The proof that a screen's move from JSDoc types to TypeScript (jsdoc-to-ts.mjs, or by hand) changed nothing
 * but how the types are written. For each `.ts` the branch adds beside a `.js` of the same name on `base`, three checks
 * that each fail on their own kind of change:
 *
 *   1. The same code. The `.ts` with its types erased (the build step, core/build/eraseTypes.cjs) is the same code as the old
 *      `.js` (comments, layout and brackets aside: the comparison of skills/change/type-a-screen/same-code.mjs).
 *   2. The same words. Every word of every comment is still there, none added: the old file's comments, with the type
 *      syntax taken out (the `{type}` of a tag, `@import` lines, a typedef's or property's name, which moved into code),
 *      and the new file's comments, hold the same words, counted. The one sentence that said the types were comments
 *      is replaced as jsdoc-to-ts.mjs replaces it. A dropped or reworded description fails here.
 *   3. The same types. Every type the old file wrote in a comment is written once in the new file's syntax, and nothing
 *      else is: the types of the two, as text with spaces taken out, are the same list. (An annotation on a class field or
 *      `let` that a plain literal says anyway is left out, as jsdoc-to-ts.mjs leaves it.) No `any` is added, and no
 *      `@ts-ignore`, `@ts-expect-error` or `@ts-nocheck`.
 *
 *   node skills/change/write-a-screen-in-typescript/prove-conversion.mjs [base]       (base defaults to origin/main)
 *
 * That the checker still passes is `npm run types`, which this doesn't repeat. Prints one line a file and exits 0 only when
 * every file passes all three.
 */
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import process from 'node:process';
import { log } from 'node:console';
import { elides, TYPES_SENTENCES } from './jsdoc-to-ts.mjs';
import { codeOf } from '../type-a-screen/same-code.mjs';

const require = createRequire(import.meta.url);
const ts = require('@typescript/typescript6');
const { erase } = require('../../../core/build/eraseTypes.cjs');

// ---- 2. the words ------------------------------------------------------------------------------------

/** Takes a balanced `{...}` from the start of `s`: the rest after it, or null. */
function afterBraces(s) {
    const m = /^\s*\{/.exec(s);
    if (!m) return null;
    let depth = 0;
    for (let i = m[0].length - 1; i < s.length; i++) {
        if (s[i] === '{') depth++;
        else if (s[i] === '}' && --depth === 0) return s.slice(i + 1);
    }
    return null;
}

/** Every comment's text in a file (`//` and block), each with its margin (`*`) taken off. */
function commentsOf(text, kind) {
    const out = [];
    const scanner = ts.createScanner(ts.ScriptTarget.ES2022, false, kind, text);
    for (let t = scanner.scan(); t !== ts.SyntaxKind.EndOfFileToken; t = scanner.scan()) {
        if (t === ts.SyntaxKind.SingleLineCommentTrivia) out.push(scanner.getTokenText().slice(2));
        else if (t === ts.SyntaxKind.MultiLineCommentTrivia) out.push(scanner.getTokenText().slice(2, -2).split('\n').map((l) => l.replace(/^\s*\*?/, '')).join('\n'));
    }
    return out;
}

/** The words of a comment that stay words when the types move into code (the old file's side), in tag order. */
function oldWords(comment) {
    let text = comment;
    for (const [re, to] of TYPES_SENTENCES) text = text.replace(re, to);
    // A tag after words on one line starts a line of its own, as jsdoc-to-ts.mjs reads it.
    const lines = text.split('\n').flatMap((l) => {
        const m = /^(.*\S)\s+(@(?:type|param|returns?|template)\s*\{.*)$/.exec(l);
        return m && !/^\s*@/.test(l) ? [m[1], m[2]] : [l];
    });
    const kept = [];
    for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        const m = /^\s*@([\w-]+)\s*(.*)$/.exec(line);
        if (!m) {
            kept.push(line);
            continue;
        }
        const [, tag] = m;
        // The tag's whole text, over the lines that follow it until the next tag.
        let body = m[2];
        while (i + 1 < lines.length && !/^\s*@\w/.test(lines[i + 1])) body += `\n${lines[++i]}`;
        if (tag === 'ts-check' || tag === 'import' || tag === 'template' || tag === 'overload') continue;
        if (tag === 'type' || tag === 'returns' || tag === 'return') {
            const rest = afterBraces(body);
            if (rest !== null) kept.push(rest);
            else kept.push(body);
            continue;
        }
        if (tag === 'param' || tag === 'typedef' || tag === 'property' || tag === 'prop') {
            const rest = afterBraces(body);
            if (rest === null) {
                kept.push(body);
                continue;
            }
            // `@param {T} [name=x] description`: the name stays for @param when a description keeps the tag; a typedef's and a property's name moved into code.
            const named = /^\s*(\[[^\]]*\]|[\w$.]+)\s*([\s\S]*)$/.exec(rest);
            const description = (named?.[2] ?? '').replace(/^-\s*/, '');
            if (tag === 'param') kept.push(description.trim() ? `${(named[1].replace(/^\[|[=\]].*$/g, ''))} ${description}` : '');
            else kept.push(description);
            continue;
        }
        kept.push(`@${tag} ${body}`);
    }
    return kept.join('\n');
}

/** Words of text, counted: letters, digits and the marks inside a word; `@tags` are not words. */
function wordsOf(text) {
    const counts = new Map();
    for (const w of text.replace(/(^|[^\w`])@\w[\w-]*/g, '$1 ').match(/[\p{L}\p{N}_][\p{L}\p{N}_'’-]*/gu) ?? []) counts.set(w, (counts.get(w) ?? 0) + 1);
    return counts;
}

function wordDiff(a, b) {
    const out = [];
    for (const [w, n] of a) if ((b.get(w) ?? 0) !== n) out.push(`${w}: ${n} before, ${b.get(w) ?? 0} after`);
    for (const [w, n] of b) if (!a.has(w)) out.push(`${w}: 0 before, ${n} after`);
    return out;
}

// ---- 3. the types ------------------------------------------------------------------------------------

const squash = (s) => s.replace(/\s+/g, '');
/** A type node's text with the comment margin (`*`) of each line taken off. */
const typeText = (node) => squash(node.getText().split('\n').map((l, i) => (i === 0 ? l : l.replace(/^\s*\*\s?/, ''))).join(' '));

/** The types the old file wrote in comments, as text, in a list. */
function oldTypes(text, file) {
    const sf = ts.createSourceFile(file, text, ts.ScriptTarget.ES2022, true, ts.ScriptKind.JS);
    const out = [];
    const visit = (node) => {
        for (const doc of node.jsDoc ?? []) {
            for (const tag of doc.tags ?? []) {
                const kind = tag.tagName.text;
                if (['type', 'param', 'returns', 'return', 'property', 'prop', 'satisfies'].includes(kind) && tag.typeExpression) {
                    let t = tag.typeExpression.type.getText().split('\n').map((l, i) => (i === 0 ? l : l.replace(/^\s*\*\s?/, ''))).join(' ');
                    // `...T` of a rest parameter is `T[]`; `T=` (optional) is `T` with the parameter marked optional.
                    const spread = /^\.\.\./.test(t);
                    t = squash(t.replace(/^\.\.\./, '').replace(/=$/, ''));
                    if (spread) t = /[|&]/.test(t) ? `(${t})[]` : `${t}[]`;
                    if (kind === 'type' && (ts.isPropertyDeclaration(node) || ts.isVariableStatement(node)) && fieldLiteral(node, t)) continue;
                    out.push({ t, host: node });
                } else if (kind === 'typedef' && tag.typeExpression) {
                    const te = tag.typeExpression;
                    if (te.kind === ts.SyntaxKind.JSDocTypeLiteral) {
                        for (const p of te.jsDocPropertyTags ?? []) if (p.typeExpression) out.push({ t: typeText(p.typeExpression.type), host: node });
                    } else out.push({ t: typeText(te.type), host: node });
                } else if (kind === 'template') {
                    for (const p of tag.typeParameters ?? []) if (p.constraint) out.push({ t: typeText(p.constraint), host: node });
                } else if (kind === 'import') {
                    // Names imported as types: compared by name below.
                    const spec = tag.importClause ? tag.getText() : '';
                    out.push({ t: `import:${squash(spec.replace(/^@import/, '')).replace(/;$/, '')}`, host: node });
                }
            }
        }
        ts.forEachChild(node, visit);
    };
    visit(sf);
    return out.map((x) => x.t);
}

/** Does the old file's `@type {T}` on this field or `let` say what its plain literal says anyway (so the new file leaves it out)? */
function fieldLiteral(node, type) {
    const target = ts.isVariableStatement(node) ? (node.declarationList.declarations.length === 1 ? node.declarationList.declarations[0] : null) : node;
    return Boolean(target) && elides(target, type);
}

/** The types the new file writes, as text, in a list. */
function newTypes(text, file) {
    const sf = ts.createSourceFile(file, text, ts.ScriptTarget.ES2022, true, ts.ScriptKind.TS);
    const out = [];
    const add = (n) => n && out.push(squash(n.getText()));
    const visit = (node) => {
        // A `declare` field says what the JavaScript only did by assigning `this.x =` in a method: new to the types, none to the code (erased), so it is told, not counted.
        if (ts.isPropertyDeclaration(node) && node.modifiers?.some((m) => m.kind === ts.SyntaxKind.DeclareKeyword)) return;
        if (ts.isParameter(node) || ts.isVariableDeclaration(node) || ts.isPropertyDeclaration(node) || ts.isPropertySignature(node)) add(node.type);
        else if (ts.isFunctionLike(node) && !ts.isConstructorTypeNode(node) && !ts.isFunctionTypeNode(node) && !ts.isCallSignatureDeclaration(node)) add(node.type);
        else if (ts.isAsExpression(node)) add(node.type);
        else if (ts.isTypeAliasDeclaration(node)) add(node.type);
        else if (ts.isTypeParameterDeclaration(node)) add(node.constraint);
        else if (ts.isImportDeclaration(node) && node.importClause?.isTypeOnly) {
            out.push(`import:${squash(node.getText().replace(/^import\s+type/, '').replace(/;$/, ''))}`);
        }
        // Types nested in a written type are inside its text already.
        if (ts.isTypeNode(node) && !ts.isTypeReferenceNode(node)) return;
        ts.forEachChild(node, visit);
    };
    visit(sf);
    return out;
}

/** `{ a: 1 }` vs `{ a: 1 }`: the lists compared as counted sets, with what each side has that the other lacks. */
function listDiff(a, b) {
    const count = (l) => l.reduce((m, x) => m.set(x, (m.get(x) ?? 0) + 1), new Map());
    const A = count(a);
    const B = count(b);
    const out = [];
    for (const [k, n] of A) if ((B.get(k) ?? 0) !== n) out.push(`before ${n}, after ${B.get(k) ?? 0}: ${k.slice(0, 100)}`);
    for (const [k, n] of B) if (!A.has(k)) out.push(`before 0, after ${n}: ${k.slice(0, 100)}`);
    return out;
}

// ---- the proof --------------------------------------------------------------------------------------

/** The failures (strings) of the three checks for one file's old text and new text; none means it is proved. */
export function prove(oldText, newText, file = 'file') {
    const fails = [];
    // 1. the same code
    try {
        if (codeOf(oldText) !== codeOf(erase(newText))) fails.push('the code differs once the types are erased');
    } catch (e) {
        fails.push(`can't compare the code (${String(e.message).split('\n')[0]})`);
    }
    // 2. the same words
    const before = wordsOf(commentsOf(oldText, ts.LanguageVariant.Standard).map(oldWords).join('\n'));
    const after = wordsOf(commentsOf(newText, ts.LanguageVariant.Standard).join('\n'));
    for (const d of wordDiff(before, after)) fails.push(`comment words: ${d}`);
    // 3. the same types
    for (const d of listDiff(oldTypes(oldText, `${file}.js`), newTypes(newText, `${file}.ts`))) fails.push(`types: ${d}`);
    const anyOf = (s) => (s.replace(/\/\/.*|\/\*[\s\S]*?\*\/|'[^'\n]*'|"[^"\n]*"|`[^`]*`/g, '').match(/\bany\b/g) ?? []).length;
    const anyIn = (s) => (s.match(/\{[^{}]*\bany\b[^{}]*\}/g) ?? []).length;
    if (anyOf(newText) > anyIn(oldText) + anyOf(oldText)) fails.push('a new `any`');
    if (/@ts-(ignore|expect-error|nocheck)/.test(newText) && !/@ts-(ignore|expect-error|nocheck)/.test(oldText)) fails.push('a silencing @ts- comment');
    return fails;
}

/** The `declare` fields a file adds, as words for the report. */
const declared = (text) => {
    const names = [...text.matchAll(/^\s*declare (\w+):/gm)].map((m) => m[1]);
    return names.length ? ` (declared fields, for a person to read: ${names.join(', ')})` : '';
};

function git(...args) {
    return execFileSync('git', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] });
}

function main(base = 'origin/main') {
    const from = git('merge-base', base, 'HEAD').trim();
    const added = git('diff', '--name-only', '--diff-filter=AR', '--no-renames', '-z', from, 'HEAD', '--', 'core/screens/lwc').split('\0').filter((f) => /\.ts$/.test(f) && !f.includes('__tests__'));
    let bad = 0;
    for (const f of added) {
        const old = (() => {
            try {
                return git('show', `${from}:${f.replace(/\.ts$/, '.js')}`);
            } catch {
                return null;
            }
        })();
        if (old === null) continue;
        const fails = prove(old, readFileSync(f, 'utf8'), f);
        if (fails.length) {
            bad++;
            log(`FAIL ${f}`);
            for (const x of fails) log(`  ${x}`);
        } else log(`proved ${f}${declared(readFileSync(f, 'utf8'))}`);
    }
    log(bad ? `${bad} file(s) not proved.` : `${added.length} file(s) proved: the same code, the same words, the same types.`);
    process.exitCode = bad ? 1 : 0;
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) main(process.argv[2]);
