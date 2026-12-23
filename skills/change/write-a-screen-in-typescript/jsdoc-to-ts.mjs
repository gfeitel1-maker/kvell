/**
 * Turns a screen's JSDoc types (the comments `npm run types` reads) into TypeScript syntax, for T31 (D294:
 * every screen in `.ts`). It reads each file with TypeScript's own parser (`@typescript/typescript6`, the
 * compiler's JavaScript interface), makes text edits and touches nothing else: layout, every description and
 * every other comment stay as written. It never guesses: anything it can't convert with certainty it stops on,
 * names the line, and leaves for a person (the file is then not written).
 *
 *   node skills/change/write-a-screen-in-typescript/jsdoc-to-ts.mjs [--write] <file.js>...
 *       Without --write: says what it would do and which lines it stops at. With --write: `git mv`s each file
 *       that converted without a stop to `.ts`, writes it, and rewrites the few Node scripts that import it by its `.js` name
 *       (listed). Nothing else outside the folder changes: tsconfig.json and the tests name it so that either ending works.
 *
 * What becomes what:
 *   /** @type {T} *\/ above a variable, a class field, a parameter     ->  `name: T`
 *   /** @type {T} *\/ (expression)                                     ->  `(expression as T)`
 *   @param {T} name description / @returns {T} description / @template ->  types in the signature; the tag keeps
 *                                                                          its words (`@param name description`)
 *   @typedef {{...}} Name / {Object} Name with @property                ->  `export type Name = ...` / `export interface Name`
 *   @import { A } from 'x'                                              ->  `import type { A } from 'x';`
 *   // @ts-check                                                        ->  gone (every .ts is checked)
 *
 * The proof that nothing else changed is prove-conversion.mjs, and skills/change/type-connecting-code/same-code.mjs.
 */
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import process from 'node:process';
import { log, error } from 'node:console';

const require = createRequire(import.meta.url);
const ts = require('@typescript/typescript6');
const babel = require('@babel/parser');
const { erase } = require('../../../core/build/eraseTypes.cjs');

/** The sentence every typed screen carried, now untrue: the types are no longer comments. Replaced, word for word as listed in prove-conversion.mjs. */
export const TYPES_SENTENCES = [
    [/Types: written as comments the TypeScript checker reads \(`npm run types`\), from core\/types\/kvell\.d\.ts\./, 'Types: written in TypeScript (`npm run types`), from core/types/kvell.d.ts.'],
    [/Types: written as comments the TypeScript checker reads \(`npm run types`\)\./, 'Types: written in TypeScript (`npm run types`).']
];

// ---- a JSDoc comment, as lines of words -------------------------------------------------------------

/** A comment `/** ... *\/` as { lines: [{ prefix, text }], blocks }: blocks[0] is the description, each later one starts with an @tag. */
function parseComment(raw) {
    const inner = raw.slice(3, -2);
    const parts = inner.split('\n');
    const lines = parts.map((line, i) => {
        if (parts.length === 1) return { prefix: '', text: line.trim() };
        if (i === 0) return { prefix: '', text: line.trim() };
        if (i === parts.length - 1 && line.trim() === '') return { prefix: line, text: '' , last: true };
        const m = /^(\s*\*?[ \t]?)(.*)$/.exec(line);
        return { prefix: m[1], text: m[2].replace(/\s+$/, '') };
    });
    const oneLine = parts.length === 1;
    let body = oneLine ? lines : lines.filter((l) => !l.last);
    // A tag after words on one line (`... is in). @param {X} event`) is a tag of its own: the line is cut where it starts.
    body = body.flatMap((l) => l.text.split(/\s+(?=@(?:type|param|returns?|template)\s*\{)/).map((text, k) => ({ ...l, text, prefix: l.prefix, ...(k ? { prefix: l.prefix } : {}) })));
    const blocks = [];
    let current = { tag: null, lines: [] };
    blocks.push(current);
    body.forEach((l, i) => {
        if (/^@\w/.test(l.text)) {
            current = { tag: /^@(\w+)/.exec(l.text)[1], lines: [] };
            blocks.push(current);
        }
        if (!(i === 0 && !oneLine && l.text === '')) current.lines.push(l);
    });
    return { oneLine, blocks, indent: oneLine ? '' : (lines.find((l) => l.prefix && !l.last)?.prefix ?? ' * ') };
}

/** The text of a block, lines joined by newlines (tag line first). */
const blockText = (b) => b.lines.map((l) => l.text).join('\n');

/** Takes `{...}` (balanced) from the start of `s` (after spaces): { type, rest } or null. */
function takeBraces(s) {
    const m = /^\s*\{/.exec(s);
    if (!m) return null;
    let depth = 0;
    for (let i = m[0].length - 1; i < s.length; i++) {
        if (s[i] === '{') depth++;
        else if (s[i] === '}' && --depth === 0) return { type: s.slice(m[0].length, i), rest: s.slice(i + 1) };
    }
    return null;
}

/** Why a JSDoc type can't be turned into a TypeScript one without a person looking (or null). */
function risky(type, anyExplained = true) {
    const t = type.replace(/'[^']*'|"[^"]*"|`[^`]*`/g, "''");
    if (/(^|[^\w.$])Object(?![\w$])/.test(t)) return '`Object` means any value in JSDoc and the Object type in TypeScript';
    if (/(^|[^\w.$])Function(?![\w$])/.test(t)) return '`Function` means any function in JSDoc';
    if (/\.</.test(t)) return 'the `Array.<T>` form';
    if (/(^|[(<,|&:\s])\?[\w({]|\w\?(?=\s*[|,)>}]|$)/.test(t) && !/\?\s*:/.test(t) && /(^|[(<,|&:\s])\?[\w({]/.test(t)) return 'the `?T` form (nullable) of JSDoc';
    if (/(^|[^\w])\*(?![\w/])/.test(t) && /(^|[(<,|\s])\*($|[)>,|\s])/.test(t)) return 'the `*` (any) of JSDoc';
    if (/(^|[^\w.$])function\s*\(/.test(t)) return 'the `function(...)` form';
    if (/\bany\b/.test(t) && !anyExplained) return '`any` with no `any:` reason beside it';
    return null;
}

/**
 * Is `: T` redundant on this declaration? A class field or a `let` set to a plain string, number or boolean says
 * the same type itself (a `const` keeps the literal, so it needs the words). The tool leaves those words out, as a person would,
 * and prove-conversion.mjs expects exactly this.
 */
export function elides(target, type) {
    const init = target.initializer;
    if (!init) return false;
    if (ts.isPropertyDeclaration(target)) {
        if (target.modifiers?.some((m) => m.kind === ts.SyntaxKind.ReadonlyKeyword || m.kind === ts.SyntaxKind.DeclareKeyword)) return false;
    } else if (ts.isVariableDeclaration(target)) {
        if (!(target.parent.flags & ts.NodeFlags.Let)) return false;
    } else return false;
    const t = type.trim();
    const bare = ts.isPrefixUnaryExpression(init) && init.operator === ts.SyntaxKind.MinusToken ? init.operand : init;
    if (t === 'string') return ts.isStringLiteral(init) || ts.isNoSubstitutionTemplateLiteral(init);
    if (t === 'number') return ts.isNumericLiteral(bare);
    if (t === 'boolean') return init.kind === ts.SyntaxKind.TrueKeyword || init.kind === ts.SyntaxKind.FalseKeyword;
    return false;
}

/** A type's text with each comment-margin removed and lines kept. */
const cleanType = (type) => type.split('\n').map((l, i) => (i === 0 ? l.trim() : l.replace(/^[ \t]*\*[ \t]?/, '').replace(/\s+$/, ''))).join('\n').trim();

// ---- the conversion ---------------------------------------------------------------------------------

/**
 * `text` (a `.js` screen file) as TypeScript. Returns { text, stops: [{ line, why }], count }. When `stops` has anything the text is
 * not to be written.
 */
export function convert(text, file = 'file.js') {
    const sf = ts.createSourceFile(file, text, ts.ScriptTarget.ES2022, true, ts.ScriptKind.JS);
    const edits = [];
    const stops = [];
    const lineOf = (pos) => sf.getLineAndCharacterOfPosition(pos).line + 1;
    const stop = (pos, why) => stops.push({ line: lineOf(pos), why });
    const edit = (start, end, replacement) => edits.push({ start, end, text: replacement });
    const done = new Set();
    /** What already has a type written for it by this run: a second one for the same thing is a person's to settle. */
    const typed = new Set();
    const alreadyTyped = (node, at) => {
        if (typed.has(node)) {
            stop(at, 'two type comments for one parameter, field or variable');
            return true;
        }
        typed.add(node);
        return false;
    };
    const lineIndent = (pos) => /^[ \t]*/.exec(text.slice(text.lastIndexOf('\n', pos - 1) + 1))[0];
    /** A type of more than one line, indented as the line it goes on. */
    const ty = (type, pos) => (type.includes('\n') ? type.split('\n').map((l, i) => (i ? lineIndent(pos) + l : l)).join('\n') : type);
    /** An `any` in a type needs its `any:` reason within a few lines above (the guard in scripts/types.test.js reads the same). */
    const riskyAt = (type, pos) => risky(type, text.slice(Math.max(0, text.lastIndexOf('\n', Math.max(0, pos - 1) - 0) - 400), pos + 400).includes('any:'));
    let count = 0;
    /** Where the top of the file ends: the first statement that is not an import. Declarations in comments above it are placed together, below the imports. */
    const firstCode = sf.statements.find((st) => !ts.isImportDeclaration(st));
    const leadingEnd = firstCode ? firstCode.getStart() : text.length;
    const typeImports = [];
    const topTypes = [];
    const recs = [];
    let insertedBlock = '';
    /** The indentation of the comment being rewritten (a one-line comment that now holds two pieces becomes several lines). */
    let emitIndent = '';

    /** Replaces comment `doc` by the rewritten pieces (declarations to put before it, and what is left of it). */
    function rewrite(doc, build) {
        done.add(doc);
        emitIndent = lineIndent(doc.pos);
        const raw = text.slice(doc.pos, doc.end);
        const parsed = parseComment(raw);
        const out = build(parsed);
        if (out === null) return;
        // The leading whitespace of the comment's line stays; the comment (and a line it alone filled) is replaced.
        const lineStart = text.lastIndexOf('\n', doc.pos - 1) + 1;
        const alone = /^[ \t]*$/.test(text.slice(lineStart, doc.pos));
        const indent = alone ? text.slice(lineStart, doc.pos) : '';
        let end = doc.end;
        const pieces = [...out.before, ...(out.keep ? [out.keep] : [])];
        if (!pieces.length) {
            // Nothing left: remove the comment, and its line when it is alone on it.
            if (alone) {
                const nl = text.indexOf('\n', end);
                const after = nl < 0 ? text.length : nl + 1;
                if (/^[ \t]*$/.test(text.slice(end, nl < 0 ? text.length : nl))) {
                    edit(lineStart, after, '');
                    count++;
                    return;
                }
            }
            const ws = /^[ \t]*/.exec(text.slice(end))[0].length;
            edit(doc.pos, end + ws, '');
            count++;
            return;
        }
        edit(doc.pos, end, pieces.join(`\n${indent}`));
        count++;
    }

    /** The comment's lines as a JSDoc comment again (description lines, and the tag blocks given). */
    function emit(parsed, blocks) {
        const lines = blocks.flatMap((b) => b.lines);
        if (!lines.length || lines.every((l) => l.text === '')) return '';
        if ((parsed.oneLine || lines.length === 1) && blocks.length > 1) return `/**\n${lines.map((l) => `${emitIndent} * ${l.text}`).join('\n')}\n${emitIndent} */`;
        if (parsed.oneLine || (lines.length === 1)) return `/** ${lines.map((l) => l.text).join(' ')} */`;
        const indentPrefix = parsed.indent.replace(/[ \t]*$/, ' ').replace(/^(\s*)\*?.*$/, (m, sp) => `${sp}* `);
        return `/**\n${lines.map((l) => (l.text === '' ? indentPrefix.replace(/\s+$/, '') : `${indentPrefix}${l.text}`)).join('\n')}\n${indentPrefix.replace(/\*\s*$/, '')}*/`;
    }

    // ---- signatures ----------------------------------------------------------------------------

    /** `name: T` for a parameter, from the @param tags of the host's comments. */
    function annotateSignature(fn, tags, host) {
        const params = fn.parameters;
        const paramTags = tags.filter((t) => t.kind === 'param');
        const returns = tags.find((t) => t.kind === 'returns');
        const templates = tags.filter((t) => t.kind === 'template');
        paramTags.forEach((t, i) => {
            let param = params.find((p) => ts.isIdentifier(p.name) && p.name.text === t.name);
            if (!param && params[i] && !ts.isIdentifier(params[i].name)) param = params[i];
            if (!param) {
                stop(host.getStart(), `@param ${t.name} names no parameter`);
                return;
            }
            let type = t.type;
            let rest = false;
            if (type.startsWith('...')) {
                rest = true;
                type = type.slice(3);
            }
            let optional = t.optional;
            if (/=$/.test(type)) {
                optional = true;
                type = type.slice(0, -1);
            }
            const why = riskyAt(type, param.getStart());
            if (why) return stop(param.getStart(), `@param ${t.name}: ${why}`);
            type = ty(type, param.getStart());
            if (param.type || alreadyTyped(param, param.getStart())) return;
            const wrapNeeded = ts.isArrowFunction(fn) && fn.parameters.length === 1 && fn.getText().trimStart()[0] !== '(' && !(fn.modifiers?.length) && !ts.isParenthesizedExpression(fn.parent) && sf.text[fn.parameters.pos - 1] !== '(' && sf.text[param.getStart() - 1] !== '(';
            const typed = `${optional && !param.initializer && !rest ? '?' : ''}: ${rest ? `${/[|&]/.test(type) ? `(${type})` : type}[]` : type}`;
            if (wrapNeeded) {
                edit(param.getStart(), param.getEnd(), `(${param.name.getText()}${typed})`);
            } else {
                edit(param.name.getEnd(), param.name.getEnd(), typed);
            }
        });
        if (returns) {
            const why = riskyAt(returns.type, host.getStart());
            if (why) stop(host.getStart(), `@returns: ${why}`);
            else if (!fn.type) {
                if (ts.isSetAccessorDeclaration(fn) || ts.isConstructorDeclaration(fn)) stop(host.getStart(), '@returns on a setter or constructor');
                else {
                    const closeParen = findCloseParen(fn);
                    if (closeParen < 0) stop(host.getStart(), 'cannot find the parameter list end');
                    else edit(closeParen + 1, closeParen + 1, `: ${ty(returns.type, fn.getStart())}`);
                }
            }
        }
        if (templates.length) {
            const decls = templates.flatMap((t) => t.params);
            const at = fn.name ? fn.name.getEnd() : ts.isArrowFunction(fn) ? fn.getStart() : fn.getStart() + 'function'.length;
            if (ts.isArrowFunction(fn) && fn.getText().trimStart()[0] !== '(') stop(host.getStart(), '@template on an arrow function without brackets');
            else edit(at, at, `<${decls.join(', ')}>`);
        }
        // Any @param the function doesn't take, or a typed parameter with no tag, is left as is (an untyped parameter is the checker's to refuse).
    }

    function findCloseParen(fn) {
        let pos = fn.parameters.end;
        if (fn.parameters.length === 0) pos = fn.parameters.pos;
        const scanner = ts.createScanner(ts.ScriptTarget.ES2022, true, ts.LanguageVariant.Standard, text, undefined, pos);
        for (let t = scanner.scan(); t !== ts.SyntaxKind.EndOfFileToken; t = scanner.scan()) {
            if (t === ts.SyntaxKind.CloseParenToken) return scanner.getTokenStart();
            if (t === ts.SyntaxKind.EqualsGreaterThanToken || t === ts.SyntaxKind.OpenBraceToken) return -1;
        }
        return -1;
    }

    // ---- tags ----------------------------------------------------------------------------------

    /** The typed tags of a comment's blocks, as { kind, type, name, ..., block }. Untyped ones are plain words. */
    function readTags(parsed, host) {
        const tags = [];
        for (const b of parsed.blocks) {
            if (!b.tag) continue;
            const body = blockText(b).replace(/^@\w+\s*/, '');
            if (b.tag === 'type' || b.tag === 'param' || b.tag === 'returns' || b.tag === 'return' || b.tag === 'property' || b.tag === 'prop' || b.tag === 'typedef' || b.tag === 'template' || b.tag === 'import' || b.tag === 'overload' || b.tag === 'callback' || b.tag === 'satisfies' || b.tag === 'this' || b.tag === 'enum' || b.tag === 'extends' || b.tag === 'augments' || b.tag === 'implements') {
                const kind = b.tag === 'return' ? 'returns' : b.tag === 'prop' ? 'property' : b.tag;
                if (['overload', 'callback', 'satisfies', 'this', 'enum', 'extends', 'augments', 'implements'].includes(kind)) {
                    stop(host.getStart(), `@${b.tag} is left to a person`);
                    continue;
                }
                const tag = { kind, block: b, body };
                if (kind === 'template') {
                    const c = takeBraces(body);
                    const m = /^\s*([\w$, ]+?)(?:\s+(?:-\s*)?(\S[\s\S]*))?\s*$/.exec(c ? c.rest : body);
                    if (!m) stop(host.getStart(), `cannot read @template ${body}`);
                    else if (m[2]) stop(host.getStart(), '@template with a description');
                    else {
                        const names = m[1].split(',').map((x) => x.trim()).filter(Boolean);
                        tag.params = names.map((n) => (c ? `${n} extends ${cleanType(c.type)}` : n));
                    }
                } else if (kind === 'import') {
                    tag.text = body.trim();
                } else {
                    const t = takeBraces(body);
                    if (!t) {
                        stop(host.getStart(), `@${b.tag} has no {type}`);
                        continue;
                    }
                    tag.type = cleanType(t.type);
                    tag.rest = t.rest;
                    if (kind === 'param' || kind === 'property' || kind === 'typedef') {
                        const nm = kind === 'typedef' ? /^\s*([\w$]+)(?:\s+(?:-\s*)?([\s\S]*))?$/.exec(t.rest) : /^\s*(\[\s*([\w$.]+)\s*(?:=\s*[^\]]*)?\]|[\w$.]+)(?:\s+(?:-\s*)?([\s\S]*))?$/.exec(t.rest);
                        if (!nm) {
                            stop(host.getStart(), `cannot read the name in @${b.tag}`);
                            continue;
                        }
                        if (kind === 'typedef') {
                            tag.name = nm[1];
                            tag.description = (nm[2] ?? '').trim();
                        } else {
                            tag.optional = nm[1].startsWith('[');
                            tag.defaulted = /=/.test(nm[1]);
                            tag.name = nm[2] ?? nm[1];
                            tag.description = (nm[3] ?? '').trim();
                            if (tag.name.includes('.')) {
                                stop(host.getStart(), `@${b.tag} ${tag.name}: a nested property`);
                                continue;
                            }
                        }
                    } else {
                        tag.description = t.rest.trim();
                    }
                }
                tags.push(tag);
            }
        }
        return tags;
    }

    /** The comment's tags a given function/variable/field/cast host uses, then the comment rewritten without those tags' types. */
    function typeOnly(host, doc, handle) {
        if (done.has(doc)) return;
        rewrite(doc, (parsed) => {
            const tags = readTags(parsed, host);
            if (tags.some((t) => t.kind === 'typedef' || t.kind === 'import' || t.kind === 'property')) {
                // Declarations travel with their own handler (below): this comment holds some, so it is handled there.
                return null;
            }
            const used = handle(tags);
            if (used === false) return null;
            return { before: [], keep: emit(parsed, rebuild(parsed, tags, used)) };
        });
    }

    /** The blocks that remain after the types moved into the code: typed tags keep their words, and drop when no word is left. */
    function rebuild(parsed, tags, used = new Set(tags)) {
        const kept = [];
        for (const b of parsed.blocks) {
            const tag = tags.find((t) => t.block === b);
            if (!tag || !used.has(tag)) {
                kept.push(b);
                continue;
            }
            if (tag.kind === 'type') {
                const rest = (tag.rest ?? '').trim();
                if (rest) kept.push({ tag: null, lines: [{ prefix: b.lines[0].prefix, text: rest }, ...b.lines.slice(1)] });
            } else if (tag.kind === 'param') {
                if (tag.description) kept.push({ tag: 'param', lines: [{ prefix: b.lines[0].prefix, text: `@param ${tag.name} ${tag.description.split('\n')[0]}` }, ...tag.description.split('\n').slice(1).map((t, i) => ({ prefix: (b.lines[i + 1] ?? b.lines[0]).prefix, text: t }))] });
            } else if (tag.kind === 'returns') {
                const rest = (tag.rest ?? '').trim();
                if (rest) kept.push({ tag: 'returns', lines: [{ prefix: b.lines[0].prefix, text: `@returns ${rest.split('\n')[0]}` }, ...rest.split('\n').slice(1).map((t, i) => ({ prefix: (b.lines[i + 1] ?? b.lines[0]).prefix, text: t }))] });
            } else if (tag.kind === 'template') {
                // The names are in the code now; the tag has no words of its own.
            }
        }
        return kept;
    }

    // ---- hosts ---------------------------------------------------------------------------------

    function functionOf(node) {
        if (ts.isFunctionLike(node)) return node;
        // `this.onKey = (event) => {...}`: the function on the right of an assignment statement.
        const assigned = ts.isExpressionStatement(node) && ts.isBinaryExpression(node.expression) && node.expression.operatorToken.kind === ts.SyntaxKind.EqualsToken ? node.expression.right : null;
        if (assigned && (ts.isArrowFunction(assigned) || ts.isFunctionExpression(assigned))) return assigned;
        const init = node.initializer ?? node.declarationList?.declarations?.[0]?.initializer;
        if (init && (ts.isArrowFunction(init) || ts.isFunctionExpression(init))) return init;
        return null;
    }

    function visit(node) {
        const docs = node.jsDoc ?? [];
        for (const doc of docs) {
            if (done.has(doc)) continue;
            handleDoc(node, doc);
        }
        ts.forEachChild(node, visit);
    }

    function handleDoc(node, doc) {
        const raw = text.slice(doc.pos, doc.end);
        if (!/@(type|param|returns?|template|typedef|import|property|prop|overload|callback)\b/.test(raw) && !TYPES_SENTENCES.some(([re]) => re.test(raw))) return;
        const parsed = parseComment(raw);
        const hasDecl = parsed.blocks.some((b) => ['typedef', 'import', 'property', 'prop', 'callback'].includes(b.tag));
        const hasTyped = parsed.blocks.some((b) => ['type', 'param', 'returns', 'return', 'template', 'overload'].includes(b.tag));
        if (hasDecl && hasTyped) return stop(doc.pos, 'one comment holds @typedef or @import and also @param, @returns, @type or @template: split it into two comments by hand');
        if (hasDecl) return handleDeclarations(node, doc);
        if (!hasTyped) return handleWordsOnly(doc);
        // A comment with a type tag belongs to its host.
        if (ts.isParenthesizedExpression(node)) return handleCast(node, doc);
        if (ts.isParameter(node)) return handleParameter(node, doc);
        const fn = functionOf(node);
        if (parsed.blocks.some((b) => ['param', 'returns', 'return', 'template', 'overload'].includes(b.tag))) {
            if (!fn) return stop(doc.pos, 'a @param/@returns/@template comment with no function after it');
            if (ts.isVariableStatement(node) && node.declarationList.declarations.length !== 1) return stop(node.getStart(), 'several declarations after one comment');
            return typeOnly(node, doc, (tags) => {
                if (tags.some((t) => t.kind === 'type')) {
                    stop(node.getStart(), '@type together with @param/@returns');
                    return false;
                }
                annotateSignature(fn, tags, node);
                return new Set(tags);
            });
        }
        // @type
        if (ts.isVariableStatement(node)) {
            if (node.declarationList.declarations.length !== 1) return stop(node.getStart(), '@type before several declarations');
            const d = node.declarationList.declarations[0];
            return typeOnly(node, doc, (tags) => annotateTarget(d, d.name, tags, node));
        }
        if (ts.isPropertyDeclaration(node) || ts.isPropertyAssignment(node)) return typeOnly(node, doc, (tags) => annotateTarget(node, node.name, tags, node));
        if (ts.isGetAccessorDeclaration(node)) {
            return typeOnly(node, doc, (tags) => {
                const t = tags.find((x) => x.kind === 'type');
                const why = t && riskyAt(t.type, node.getStart());
                if (why) {
                    stop(node.getStart(), `@type: ${why}`);
                    return false;
                }
                const p = findCloseParen(node);
                if (t && !node.type && p >= 0) edit(p + 1, p + 1, `: ${ty(t.type, node.getStart())}`);
                return new Set(tags);
            });
        }
        return stop(node.getStart(), `a @type comment above a ${ts.SyntaxKind[node.kind]}, which this tool doesn't know`);
    }

    /** `: T` after a variable's or field's name. */
    function annotateTarget(target, nameNode, tags, host) {
        const t = tags.find((x) => x.kind === 'type');
        if (!t || tags.length !== 1) {
            stop(host.getStart(), 'a @type comment with other tags');
            return false;
        }
        const why = riskyAt(t.type, host.getStart());
        if (why) {
            stop(host.getStart(), `@type: ${why}`);
            return false;
        }
        if (target.type) return new Set(tags);
        if (alreadyTyped(target, host.getStart())) return false;
        if (elides(target, t.type)) return new Set(tags);
        if (ts.isPropertyAssignment(target)) {
            stop(host.getStart(), '@type on an object property (needs a cast or a typed variable, by a person)');
            return false;
        }
        edit(nameNode.getEnd(), nameNode.getEnd(), `: ${ty(t.type, host.getStart())}`);
        return new Set(tags);
    }

    function handleParameter(node, doc) {
        typeOnly(node, doc, (tags) => {
            const t = tags.find((x) => x.kind === 'type');
            if (!t || tags.length !== 1) {
                stop(node.getStart(), 'a @type comment with other tags on a parameter');
                return false;
            }
            const why = riskyAt(t.type, node.getStart());
            if (why) {
                stop(node.getStart(), `@type: ${why}`);
                return false;
            }
            const fn = node.parent;
            const bare = ts.isArrowFunction(fn) && fn.parameters.length === 1 && text[fn.getStart()] !== '(' && !text.slice(fn.getStart(), node.getStart()).includes('(');
            // `/** @type {T} */ e => ...` has no brackets to hold `: T`.
            if (bare) edit(node.getStart(), node.getEnd(), `(${node.name.getText()}: ${ty(t.type, node.getStart())})`);
            else edit(node.name.getEnd(), node.name.getEnd(), `: ${ty(t.type, node.getStart())}`);
            return new Set(tags);
        });
    }

    function handleCast(node, doc) {
        rewrite(doc, (parsed) => {
            const tags = readTags(parsed, node);
            const t = tags.find((x) => x.kind === 'type');
            if (!t || tags.length !== 1 || parsed.blocks.some((b) => !b.tag && b.lines.some((l) => l.text)) || (t.rest ?? '').trim()) {
                stop(node.getStart(), 'a cast comment with words besides the type');
                return null;
            }
            const why = riskyAt(t.type, node.getStart());
            if (why) {
                stop(node.getStart(), `cast: ${why}`);
                return null;
            }
            const inner = node.expression;
            const needsBrackets = !isTight(inner);
            const open = node.getStart();
            const innerStart = inner.getStart();
            const innerEnd = inner.getEnd();
            // `/** @type {T} */ (x)` -> `x as T` where nothing around it needs brackets, else `(x as T)`.
            edit(doc.pos, open, '');
            const par = node.parent;
            const bare = ts.isParenthesizedExpression(par) || ts.isVariableDeclaration(par) && par.initializer === node || (ts.isReturnStatement(par) && !/[\n]|\/[/*]/.test(text.slice(node.getStart(), node.getEnd()))) || ts.isArrayLiteralExpression(par) || ts.isPropertyAssignment(par) && par.initializer === node || ts.isExpressionStatement(par) || (ts.isCallExpression(par) || ts.isNewExpression(par)) && par.expression !== node || ts.isBinaryExpression(par) && par.operatorToken.kind === ts.SyntaxKind.EqualsToken && par.right === node || ts.isJsxExpression?.(par) === true;
            if (bare && !ts.isExpressionStatement(par)) {
                // Brackets that held the expression on lines of its own go with the line breaks, so no `const p = ` or lone `;` is left.
                const gap = /^\s*/.exec(text.slice(open + 1, innerStart))[0].length;
                const tail = /^\s*$/.test(text.slice(innerEnd, node.getEnd() - 1));
                edit(open, open + 1 + gap, '');
                if (tail) edit(innerEnd, node.getEnd(), '');
                else edit(node.getEnd() - 1, node.getEnd(), '');
            }
            if (needsBrackets) {
                edit(innerStart, innerStart, '(');
                edit(innerEnd, innerEnd, `) as ${ty(t.type, node.getStart())}`);
            } else {
                edit(innerEnd, innerEnd, ` as ${ty(t.type, node.getStart())}`);
            }
            return null;
        });
    }

    /** Can `as` follow this expression without brackets (nothing in it binds looser than `as`)? */
    function isTight(e) {
        if (ts.isParenthesizedExpression(e) || ts.isIdentifier(e) || ts.isPropertyAccessExpression(e) || ts.isElementAccessExpression(e) || ts.isCallExpression(e) || ts.isNewExpression(e) || ts.isLiteralExpression(e) || ts.isArrayLiteralExpression(e) || ts.isObjectLiteralExpression(e) || ts.isTemplateExpression(e) || ts.isNonNullExpression(e) || ts.isAsExpression(e) || ts.isRegularExpressionLiteral(e)) return !ts.isAsExpression(e);
        if (e.kind === ts.SyntaxKind.ThisKeyword || e.kind === ts.SyntaxKind.NullKeyword || e.kind === ts.SyntaxKind.TrueKeyword || e.kind === ts.SyntaxKind.FalseKeyword) return true;
        if (ts.isPrefixUnaryExpression(e) || ts.isPostfixUnaryExpression(e) || ts.isTypeOfExpression(e) || ts.isVoidExpression(e) || ts.isAwaitExpression(e) || ts.isDeleteExpression(e)) return true;
        if (ts.isBinaryExpression(e)) {
            const k = e.operatorToken.kind;
            // Binds tighter than `as` (which sits with the relational operators): arithmetic and shifts. `&`, `|` and `^` bind looser, so they get brackets.
            return [ts.SyntaxKind.PlusToken, ts.SyntaxKind.MinusToken, ts.SyntaxKind.AsteriskToken, ts.SyntaxKind.SlashToken, ts.SyntaxKind.PercentToken, ts.SyntaxKind.AsteriskAsteriskToken, ts.SyntaxKind.LessThanLessThanToken, ts.SyntaxKind.GreaterThanGreaterThanToken, ts.SyntaxKind.GreaterThanGreaterThanGreaterThanToken].includes(k);
        }
        return false;
    }

    /** A comment holding words only (nothing typed), apart from the sentence that said the types were comments. */
    function handleWordsOnly(doc) {
        const raw = text.slice(doc.pos, doc.end);
        let out = raw;
        for (const [re, to] of TYPES_SENTENCES) out = out.replace(re, to);
        if (out !== raw) edit(doc.pos, doc.end, out);
        done.add(doc);
    }

    /** A comment holding @typedef, @property, @import: declarations before whatever description remains. */
    function handleDeclarations(node, doc) {
        done.add(doc);
        emitIndent = lineIndent(doc.pos);
        const raw = text.slice(doc.pos, doc.end);
        const parsed = parseComment(raw);
        const lineStart = text.lastIndexOf('\n', doc.pos - 1) + 1;
        const alone = /^[ \t]*$/.test(text.slice(lineStart, doc.pos));
        const indent = alone ? text.slice(lineStart, doc.pos) : '';
        const decls = [];
        const keptBlocks = [];
        // Inside a function a type is local (`type`), at the top of the module it is exported.
        const exported = ts.findAncestor(node.parent, (n) => ts.isFunctionLike(n) || ts.isBlock(n)) ? '' : 'export ';
        let bad = false;
        let i = 0;
        const blocks = parsed.blocks;
        for (; i < blocks.length; i++) {
            const b = blocks[i];
            if (!b.tag) {
                keptBlocks.push(b);
                continue;
            }
            if (b.tag === 'import') {
                const body = blockText(b).replace(/^@import\s*/, '').trim();
                const m = /^(\{[\s\S]*\})\s*from\s*(['"][^'"]+['"])$/.exec(body);
                const d = /^([\w$]+)\s+from\s+(['"][^'"]+['"])$/.exec(body);
                const ns = /^\*\s+as\s+([\w$]+)\s+from\s+(['"][^'"]+['"])$/.exec(body);
                if (m) decls.push({ kind: 'import', from: m[2], names: m[1].replace(/^\{|\}$/g, '').split(',').map((x) => x.trim().replace(/\s+/g, ' ')).filter(Boolean) });
                else if (d) decls.push({ kind: 'import', from: d[2], line: `import type ${d[1]} from ${d[2]};` });
                else if (ns) decls.push({ kind: 'import', from: ns[2], line: `import type * as ${ns[1]} from ${ns[2]};` });
                else {
                    stop(doc.pos, `cannot read @import ${body}`);
                    bad = true;
                }
                continue;
            }
            if (b.tag === 'typedef') {
                const body = blockText(b).replace(/^@typedef\s*/, '');
                const t = takeBraces(body);
                const nm = t && /^\s*([\w$]+)(?:\s+(?:-\s*)?([\s\S]*))?$/.exec(t.rest);
                if (!t || !nm) {
                    stop(doc.pos, 'cannot read a @typedef');
                    bad = true;
                    continue;
                }
                const type = cleanType(t.type);
                const name = nm[1];
                const description = (nm[2] ?? '').trim();
                const props = [];
                while (blocks[i + 1] && (blocks[i + 1].tag === 'property' || blocks[i + 1].tag === 'prop')) {
                    i++;
                    const pb = blocks[i];
                    const pbody = blockText(pb).replace(/^@(?:property|prop)\s*/, '');
                    const pt = takeBraces(pbody);
                    const pn = pt && /^\s*(\[\s*([\w$]+)\s*\]|([\w$]+))(?:\s+(?:-\s*)?([\s\S]*))?$/.exec(pt.rest);
                    if (!pt || !pn) {
                        stop(doc.pos, `cannot read a @property of ${name}`);
                        bad = true;
                        continue;
                    }
                    const ptype = cleanType(pt.type);
                    const pwhy = riskyAt(ptype, doc.pos);
                    if (pwhy) {
                        stop(doc.pos, `@property ${pn[2] ?? pn[3]} of ${name}: ${pwhy}`);
                        bad = true;
                    }
                    props.push({ name: pn[2] ?? pn[3], optional: Boolean(pn[2]), type: ptype, description: (pn[4] ?? '').trim() });
                }
                const why = riskyAt(type, doc.pos);
                if (/^Object$/i.test(type) && props.length) {
                    const body2 = props.map((p) => `${p.description ? `    /** ${p.description.replace(/\s*\n\s*/g, ' ')} */\n` : ''}    ${p.name}${p.optional ? '?' : ''}: ${indentType(p.type)};`).join('\n');
                    decls.push({ kind: 'type', text: `${docOf(description)}${exported}interface ${name} {\n${body2}\n}` });
                } else if (why) {
                    stop(doc.pos, `@typedef ${name}: ${why}`);
                    bad = true;
                } else if (props.length) {
                    stop(doc.pos, `@typedef ${name}: properties on a type that is not {Object}`);
                    bad = true;
                } else {
                    decls.push({ kind: 'type', text: `${docOf(description)}${exported}type ${name} = ${indentType(type)};` });
                }
                continue;
            }
            if (b.tag === 'property' || b.tag === 'prop') {
                stop(doc.pos, '@property with no @typedef before it');
                bad = true;
                continue;
            }
            keptBlocks.push(b);
        }
        if (bad) return;
        // Description words (blocks without a tag, and tags left alone) stay in a comment for what follows.
        let keep = emit(parsed, keptBlocks);
        for (const [re, to] of TYPES_SENTENCES) keep = keep.replace(re, to);
        for (const d of decls) if (d.kind === 'import') typeImports.push(d);
        const types = decls.filter((d) => d.kind === 'type').map((d) => d.text);
        if (doc.pos < leadingEnd) {
            // At the top: the description stays where it was, and the declarations go together below the imports (placed at the end).
            topTypes.push(...types);
            recs.push({ doc, keep, alone, lineStart, indent });
        } else {
            // Further down (a type beside the code it describes): the types stay in place, the imports go to the top.
            const joined = [...types, ...(keep ? [keep] : [])].map((p, k) => (k === 0 ? p : `${indent}${p}`).split('\n').map((l, i) => (i && k === 0 && l ? indent + l : l)).join('\n')).join(types.length && keep ? `\n\n` : '\n');
            if (!joined) removeComment(doc, alone, lineStart);
            else edit(doc.pos, doc.end, joined);
        }
        count++;
    }

    /** Removes a comment: its whole line when it is alone on it (and one of two blank lines around it). */
    function removeComment(doc, alone, lineStart) {
        if (!alone) {
            const ws = /^[ \t]*/.exec(text.slice(doc.end))[0].length;
            edit(doc.pos, doc.end + ws, '');
            return;
        }
        const nl = text.indexOf('\n', doc.end);
        let after = nl < 0 ? text.length : nl + 1;
        const blankBefore = lineStart === 0 || text.slice(Math.max(0, lineStart - 2), lineStart) === '\n\n';
        if (blankBefore && /^[ \t]*\r?\n/.test(text.slice(after))) after += /^[ \t]*\r?\n/.exec(text.slice(after))[0].length;
        edit(lineStart, after, '');
    }

    /** The type imports merged by module (the names of one module on one line), then the types, as one block of lines. */
    function declarationBlock() {
        const byModule = new Map();
        const lines = [];
        for (const d of typeImports) {
            if (d.line) lines.push(d.line);
            else if (byModule.has(d.from)) for (const n of d.names) { if (!byModule.get(d.from).names.includes(n)) byModule.get(d.from).names.push(n); }
            else {
                const entry = { names: [...d.names] };
                byModule.set(d.from, entry);
                lines.push(entry);
            }
        }
        const importLines = lines.map((l) => (typeof l === 'string' ? l : `import type { ${l.names.join(', ')} } from ${[...byModule].find(([, v]) => v === l)[0]};`));
        return { importLines, types: topTypes };
    }

    /** Puts the collected declarations in their place: below the file's own imports, or where the last top declaration comment stood. */
    function placeDeclarations() {
        const { importLines, types } = declarationBlock();
        const block = [importLines.join('\n'), types.join('\n')].filter(Boolean).join('\n\n');
        const realImports = sf.statements.filter((st) => ts.isImportDeclaration(st) && st.getStart() < leadingEnd);
        if (!block) {
            for (const r of recs) if (r.keep) edit(r.doc.pos, r.doc.end, r.keep); else removeComment(r.doc, r.alone, r.lineStart);
            return;
        }
        if (realImports.length) {
            for (const r of recs) if (r.keep) edit(r.doc.pos, r.doc.end, r.keep); else removeComment(r.doc, r.alone, r.lineStart);
            const last = realImports[realImports.length - 1];
            const nl = text.indexOf('\n', last.getEnd());
            if (nl < 0) return stops.push({ line: lineOf(last.getEnd()), why: 'the last import is the end of the file' });
            const at = nl + 1;
            const followedByBlank = /^[ \t]*\r?\n/.test(text.slice(at));
            const lead = importLines.length ? '' : '\n';
            insertedBlock = `${lead}${block}\n`;
            edit(at, at, `${insertedBlock}${followedByBlank ? '' : '\n'}`);
        } else if (recs.length) {
            const anchor = recs[recs.length - 1];
            for (const r of recs.slice(0, -1)) if (r.keep) edit(r.doc.pos, r.doc.end, r.keep); else removeComment(r.doc, r.alone, r.lineStart);
            const indent = anchor.indent;
            // Declarations with no description of their own go below the header comment that follows them (a comment, then a blank line), not above it.
            const header = !anchor.keep && /^\s*(\/\*\*[\s\S]*?\*\/)[ \t]*\r?\n[ \t]*\r?\n/.exec(text.slice(anchor.doc.end));
            if (header) {
                removeComment(anchor.doc, anchor.alone, anchor.lineStart);
                const pos = anchor.doc.end + header[0].indexOf(header[1]) + header[1].length;
                if (pos < leadingEnd) {
                    edit(pos, pos, `\n\n${block}`);
                    return;
                }
            }
            const body = `${anchor.keep ? `${anchor.keep}\n\n${indent}` : ''}${block.split('\n').map((l, k) => (k && l ? indent + l : l)).join('\n')}`;
            edit(anchor.doc.pos, anchor.doc.end, body);
        } else if (typeImports.length) {
            stops.push({ line: 1, why: 'an @import after the code, and no import above it: a person places the type imports' });
        }
    }

    function docOf(description) {
        return description ? `/** ${description.replace(/\s*\n\s*/g, ' ')} */\n` : '';
    }

    const indentType = (t) => t;

    visit(sf);
    placeDeclarations();

    // `// @ts-check` is gone: every .ts is checked.
    const tsCheck = /^\/\/ @ts-check[ \t]*\r?\n/m.exec(text);
    if (tsCheck) edit(tsCheck.index, tsCheck.index + tsCheck[0].length, '');

    // Comments with typed tags the walk never reached.
    const covered = new Set(done);
    for (const m of text.matchAll(/\/\*\*[\s\S]*?\*\//g)) {
        if (/@(type|param|returns?|template|typedef|import|property|prop|overload|callback)\s*\{|@(import|template)\b/.test(m[0]) && ![...covered].some((d) => d.pos === m.index)) {
            // A comment that is only prose which mentions a tag (a `{@link}` or "@param" in words) isn't typed: only a tag at a line start counts.
            if (/(^|\n)\s*(\/\*\*|\*)?\s*@(type|param|returns?|template|typedef|import|property|prop|overload|callback)\b/.test(m[0])) stop(m.index, 'a comment with type tags that no code reaches (a person must place it)');
        }
    }

    // Apply the edits, last first; two edits at one place are applied in the order they were made.
    const ordered = edits.map((e, i) => ({ ...e, i })).sort((a, b) => b.start - a.start || (b.end - b.start > 0) - (a.end - a.start > 0) || b.i - a.i);
    for (let k = 1; k < ordered.length; k++) {
        const a = ordered[k - 1];
        const b = ordered[k];
        if (b.end > a.start && !(b.start === b.end) && !(a.start === a.end)) stops.push({ line: lineOf(a.start), why: 'two edits overlap' });
    }
    let out = text;
    for (const e of ordered) out = out.slice(0, e.start) + e.text + out.slice(e.end);
    // Whatever is done above, a type tag must not be left in the output: it would be a type the checker no longer reads.
    for (const m of out.matchAll(/\/\*\*[\s\S]*?\*\//g)) {
        const left = /@(?:type|param|returns?|property|prop|satisfies)\s*\{|(?:^|\n)[ \t*]*@(?:import|template|typedef|overload|callback)\b/.exec(m[0].replace(/\{@link[^}]*\}/g, ''));
        if (left) stops.push({ line: out.slice(0, m.index + left.index).split('\n').length, why: `a type tag (${left[0].trim().slice(0, 20)}) would be left in the output, at line ${out.slice(0, m.index + left.index).split('\n').length} of the converted text` });
    }
    // The block of declarations stands between one blank line above and one below, whatever the removed comments left around it.
    if (insertedBlock) {
        const i = out.indexOf(insertedBlock);
        if (i >= 0) {
            const after = i + insertedBlock.length;
            const run = /^\n*/.exec(out.slice(after))[0].length;
            if (run > 1) out = out.slice(0, after) + out.slice(after + run - 1);
        }
    }
    // The output must itself be TypeScript the build can erase and read as JavaScript: a form that isn't valid where it stands is a stop.
    if (!stops.length) {
        try {
            babel.parse(erase(out), { sourceType: 'module', plugins: ['decorators'] });
        } catch (e) {
            stops.push({ line: 1, why: `the converted text can't be erased and read as JavaScript (${String(e.message).split('\n')[0]})` });
        }
    }
    return { text: out, stops, count };
}

// ---- the command ------------------------------------------------------------------------------------

function git(...args) {
    return execFileSync('git', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
}

function main(argv) {
    const write = argv.includes('--write');
    const files = argv.filter((a) => !a.startsWith('--'));
    if (!files.length) {
        error('Name the .js files to convert.');
        process.exitCode = 2;
        return;
    }
    let stopped = 0;
    for (const f of files) {
        const text = readFileSync(f, 'utf8');
        const { text: out, stops, count } = convert(text, f);
        if (stops.length) {
            stopped++;
            log(`STOP ${f}: ${stops.length} place(s) left for a person`);
            for (const s of stops) log(`  ${f}:${s.line}: ${s.why}`);
            continue;
        }
        log(`ok   ${f}: ${count} comment(s) turned into types`);
        if (write) {
            const to = f.replace(/\.js$/, '.ts');
            git('mv', f, to);
            writeFileSync(to, out);
            for (const line of rewriteReferences(f, to)) log(`     ${line}`);
        }
    }
    if (stopped) process.exitCode = 1;
}

/**
 * Other files that name the old path. A Node script that IMPORTS the screen file by its `.js` name (core/engine/compare, the
 * rules' test, the morning test, the preview's demo records) is rewritten to `.ts`, the line printed. Tests and docs that
 * only name it keep the name: scripts/lib/sourceFiles.js reads a `.js` path as the `.ts` that replaced it, and docs are
 * listed here for a person to look at.
 */
function rewriteReferences(from, to) {
    const tail = from.replace(/^core\/screens\/lwc\//, '');
    const notes = [];
    let candidates = [];
    try {
        candidates = git('grep', '-lF', tail, '--', '.', ':!docs/engineering/tickets.md', ':!wiki', ':!package-lock.json').split('\n').filter(Boolean);
    } catch {
        // git grep exits 1 when nothing names it.
    }
    for (const file of candidates) {
        if (file === from || file === to || file.startsWith('core/screens/lwc/')) continue;
        if (/\.md$/.test(file)) {
            notes.push(`names ${tail}, left for a person: ${file}`);
            continue;
        }
        const lines = readFileSync(file, 'utf8').split('\n');
        let changed = false;
        const out = lines.map((line, i) => {
            if (!line.includes(tail)) return line;
            if (/^\s*import\b.*\bfrom\s+['"]/.test(line) || /\bimport\(\s*['"]/.test(line)) {
                changed = true;
                notes.push(`${file}:${i + 1}: import now names the .ts`);
                return line.split(tail).join(tail.replace(/\.js$/, '.ts'));
            }
            return line;
        });
        if (changed) writeFileSync(file, out.join('\n'));
    }
    return notes;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2));
