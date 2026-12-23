/**
 * The proof that a screen's move from JSDoc types to TypeScript (jsdoc-to-ts.mjs, or by hand) changed nothing but how the
 * types are written. For each `.ts` the branch adds where the base had a `.js` of the same name, four checks, each anchored to
 * a place in the code, so a change that keeps the totals but moves a thing is caught:
 *
 *   1. CODE. The `.ts` with its types erased (the build step, core/build/eraseTypes.cjs) is the same code as the old `.js`:
 *      the same syntax tree (the comparison of skills/change/type-a-screen/same-code.mjs) and the same tokens, as written, in
 *      the same order (round brackets and comments aside).
 *   2. COMMENTS. Comments come from a real parse (Babel's `comments`, on the old `.js` and on the new `.ts`). Each piece of
 *      prose (a description, one tag's words, one `//` line) is compared with the same piece in the other file: the same
 *      words, standing before the same code token, in the same place on its line (after code or not). The types written in
 *      a tag, `@import` lines, `@template` names and a typedef's or property's name moved into code, so they are not prose.
 *      The one sentence that said the types were comments is replaced as jsdoc-to-ts.mjs replaces it, exactly. A type tag
 *      left in the new file's comments (`@param {`, `@returns {`, `@type {`, `@import`, `@template`, `@typedef`) fails.
 *   3. TYPES. Each type the old file wrote in a comment is written once in the new file, on the same parameter, field,
 *      variable, return, cast (covering the same expression), typedef, import or type parameter, with the same optional mark; and
 *      nothing else is: no new type on anything the old had none on, no new `?`, `!`, `satisfies`, `<T>x`, type arguments on a
 *      call or class, type-parameter default, member modifier, overload signature or `any`. A type a plain literal says anyway
 *      (`let n = 0`, a class field `x = 'a'`) may be left out. A `declare` field (a property the JavaScript only set with
 *      `this.x =` in a method) is new to the types and none to the code: it is printed with its type for a person to compare
 *      with what the old checker inferred, and fails when it has a value or `any`. A person's own added annotation, marked
 *      `// by hand: <why>` on its line, is printed the same way.
 *   4. NO LOOKING AWAY. No `@ts-ignore`, `@ts-expect-error` or `@ts-nocheck` that the old file did not have.
 *
 *   node skills/change/write-a-screen-in-typescript/prove-conversion.mjs [base]       (base defaults to origin/main)
 *
 * It reads the new text from the commit (HEAD), not from disk, and refuses a tree with uncommitted changes. A `.ts` that has
 * no `.js` of the same name on the base, a `.js` of a screen that is gone with no `.ts`, and no files at all, all fail. That
 * `npm run types` passes is separate and not repeated here. Prints a line a file and exits 0 only when every file passes.
 */
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import process from 'node:process';
import { log } from 'node:console';
import { codeOf } from '../type-a-screen/same-code.mjs';

const require = createRequire(import.meta.url);
const ts = require('@typescript/typescript6');
const babel = require('@babel/parser');
const { erase } = require('../../../core/build/eraseTypes.cjs');

/** The sentence every typed screen carried, now untrue; replaced, exactly this part, as jsdoc-to-ts.mjs replaces it. */
const OLD_SENTENCE = 'Types: written as comments the TypeScript checker reads (';
const NEW_SENTENCE = 'Types: written in TypeScript (';

const TYPE_TAG = /@(?:type|param|returns?|template|typedef|import|property|prop|overload|callback|satisfies)\b/;
const LEFT_IN_COMMENT = /@(?:type|param|returns?|property|prop|satisfies)\s*\{|(?:^|\n)[ \t*]*@(?:import|template|typedef|overload|callback)\b/;

// ---- reading both files the same way ------------------------------------------------------------------

const PARSE = { sourceType: 'module', tokens: true, createParenthesizedExpressions: false };
const parseJs = (text) => babel.parse(text, { ...PARSE, plugins: ['decorators'] });
const parseTs = (text) => babel.parse(text, { ...PARSE, plugins: ['decorators', 'typescript'] });

/** The code tokens, as written, without round brackets (a cast's brackets come and go) or a comma just before a closing one. */
function tokensOf(ast, text) {
    const all = ast.tokens.filter((t) => !/^Comment/.test(t.type) && t.type.label !== 'eof');
    return all
        .filter((t, i) => !['(', ')'].includes(t.type.label) && !(t.type.label === ',' && all[i + 1]?.type.label === ')'))
        .map((t) => ({ start: t.start, end: t.end, raw: text.slice(t.start, t.end) }));
}

/** How many tokens begin before `pos`: the place a comment or a type stands, as a number that both files share. */
function before(toks, pos) {
    let lo = 0;
    let hi = toks.length;
    while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (toks[mid].start < pos) lo = mid + 1;
        else hi = mid;
    }
    return lo;
}

// ---- 2. the prose of comments --------------------------------------------------------------------------

const squash = (s) => s.replace(/\s+/g, ' ').trim();

/** The text inside the first balanced `{...}` of `s` (quotes respected) and what follows it, or null. */
function braces(s) {
    if (s[0] !== '{') return null;
    let depth = 0;
    let quote = null;
    for (let i = 0; i < s.length; i++) {
        const c = s[i];
        if (quote) {
            if (c === quote) quote = null;
        } else if (depth && (c === '"' || c === "'" || c === '`')) quote = c;
        else if (c === '{') depth++;
        else if (c === '}' && --depth === 0) return [s.slice(1, i), s.slice(i + 1)];
    }
    return null;
}

/** The comment's text with its margin (`*`) taken off each line. */
const bodyOf = (c) => c.value.replace(/^\*/, '').split('\n').map((l) => l.replace(/^[ \t]*\*(?!\/)[ \t]?/, '')).join('\n');

/**
 * The pieces of prose in one comment: a description, one tag's words, a `//` line. `old`: the comment is JSDoc with types; the
 * type syntax is cut out (it is compared as a type, not as words) and what moved into code (names, imports) is not prose.
 */
function piecesOf(c, old) {
    if (c.type === 'CommentLine') {
        const t = squash(c.value);
        return !t || (old && t === '@ts-check') || /^by hand:/.test(t) ? [] : [t];
    }
    let body = bodyOf(c);
    if (old) body = body.replace(OLD_SENTENCE, NEW_SENTENCE);
    // A tag starts a piece: at the start of a line, or in the middle of one when a {type} follows it.
    const cuts = [0];
    for (const m of body.matchAll(/(^|\n)[ \t]*(?=@[a-z])|[ \t]+(?=@(?:type|param|returns?|template)\s*\{)/g)) cuts.push(m.index + m[0].length);
    cuts.sort((a, b) => a - b);
    const out = [];
    cuts.forEach((from, i) => {
        const piece = body.slice(from, cuts[i + 1] ?? body.length).trim();
        if (!piece) return;
        const tag = /^@([\w-]+)\s*/.exec(piece);
        if (!tag || !old) {
            out.push(squash(tag && tag[1] === 'return' ? piece.replace(/^@return\b/, '@returns') : piece));
            return;
        }
        const name = tag[1] === 'return' ? 'returns' : tag[1];
        let rest = piece.slice(tag[0].length).trim();
        if (['ts-check', 'import', 'overload'].includes(name)) return;
        if (!['type', 'param', 'returns', 'template', 'typedef', 'property', 'prop', 'callback', 'satisfies'].includes(name)) {
            out.push(squash(piece));
            return;
        }
        const typed = braces(rest);
        if (typed) rest = typed[1].trim();
        if (name === 'type' || name === 'satisfies') out.push(squash(rest));
        else if (name === 'returns') out.push(squash(rest && `@returns ${rest}`));
        else if (name === 'template') {
            // `@template {C} A, B`: the names moved into the code; words after them would be prose.
            const m = /^[\w$]+(?:\s*,\s*[\w$]+)*\s*(?:-\s*)?([\s\S]*)$/.exec(rest);
            out.push(squash(m ? m[1] : rest));
        } else {
            const m = /^(\[[^\]]*\]|[\w$.]+)\s*(?:-\s+)?([\s\S]*)$/.exec(rest);
            if (!m) out.push(`?? ${squash(piece)}`);
            else if (name === 'param') out.push(squash(m[2].trim() ? `@param ${m[1].replace(/^\[|[=\]].*$/g, '')} ${m[2]}` : ''));
            else out.push(squash(m[2]));
        }
    });
    return out.filter(Boolean);
}

/** Every piece of prose of a file, in order, each with the code token it stands before and whether code stood before it on its line. */
function commentList(ast, toks, text, old) {
    return ast.comments.flatMap((c) => {
        const at = before(toks, c.start);
        const trailing = at > 0 && !text.slice(toks[at - 1].end, c.start).includes('\n');
        return piecesOf(c, old).map((t) => ({ t, at, trailing, line: c.loc.start.line, next: toks[at]?.raw ?? 'the end' }));
    });
}

// ---- 3. the types --------------------------------------------------------------------------------------

/** A type as one comparable string: no spaces, no comment margins, `;` as `,`, no comma before a closing bracket. */
const typeText = (s) => s.replace(/\n[ \t]*\*[ \t]?/g, '\n').replace(/\s+/g, '').replace(/;/g, ',').replace(/,(?=[}\])>])/g, '');

/** What a plain literal says its own type is, so a type written for it may be left out. */
function literalType(init) {
    if (!init) return null;
    if (ts.isStringLiteralLike(init)) return 'string';
    const num = ts.isPrefixUnaryExpression(init) && init.operator === ts.SyntaxKind.MinusToken ? init.operand : init;
    if (ts.isNumericLiteral(num)) return 'number';
    return init.kind === ts.SyntaxKind.TrueKeyword || init.kind === ts.SyntaxKind.FalseKeyword ? 'boolean' : null;
}

/** The statement or class member a function or declaration belongs to: where JSDoc `@template` sits in the old file. */
function hostOf(n) {
    let at = n;
    while (at.parent && !ts.isSourceFile(at.parent) && !ts.isBlock(at.parent) && !ts.isClassLike(at.parent) && !ts.isModuleBlock(at.parent)) at = at.parent;
    return at;
}

/** A JSDoc type expression as { type, optional }: `T=` is optional, `...T` a rest of `T[]`. */
function docType(te) {
    let s = typeText(te.type.getText());
    let rest = false;
    let optional = false;
    if (s.startsWith('...')) {
        rest = true;
        s = s.slice(3);
    }
    if (s.endsWith('=')) {
        optional = true;
        s = s.slice(0, -1);
    }
    return { type: rest ? `${/[|&]/.test(s) ? `(${s})` : s}[]` : s, optional };
}

const MEMBER_MODIFIERS = [ts.SyntaxKind.PrivateKeyword, ts.SyntaxKind.ProtectedKeyword, ts.SyntaxKind.PublicKeyword, ts.SyntaxKind.ReadonlyKeyword, ts.SyntaxKind.AbstractKeyword, ts.SyntaxKind.OverrideKeyword, ts.SyntaxKind.AccessorKeyword];

/** The types the old file wrote in comments: [{ key, type, extra, pos }]. */
function oldTypes(text, toks) {
    const sf = ts.createSourceFile('old.js', text, ts.ScriptTarget.ES2022, true, ts.ScriptKind.JS);
    const at = (p) => before(toks, p);
    const out = [];
    const seen = new Set();
    const put = (key, type, extra, node) => out.push({ key, type, extra: extra ?? '', pos: node.getStart() });
    const visit = (n) => {
        for (const doc of n.jsDoc ?? []) {
            if (seen.has(doc)) continue;
            seen.add(doc);
            for (const tag of doc.tags ?? []) {
                if (ts.isJSDocTypedefTag(tag)) {
                    const te = tag.typeExpression;
                    if (!te) continue;
                    const type = ts.isJSDocTypeLiteral(te)
                        ? `{${(te.jsDocPropertyTags ?? []).map((p) => `${p.name.getText()}${p.isBracketed ? '?' : ''}:${p.typeExpression ? docType(p.typeExpression).type : ''}`).join(',')}}`
                        : docType(te).type;
                    put(`typedef@${tag.name?.getText()}`, type, '', n);
                } else if (tag.kind === ts.SyntaxKind.JSDocImportTag) {
                    put(`import@${typeText(tag.moduleSpecifier.getText())}`, typeText(tag.importClause?.getText() ?? ''), '', n);
                } else if (ts.isJSDocTemplateTag(tag)) {
                    for (const p of tag.typeParameters) put(`template@${at(n.getStart())}:${p.name.text}`, tag.constraint ? docType(tag.constraint).type : '', '', n);
                } else if (['overload', 'callback', 'this', 'satisfies', 'enum'].includes(tag.tagName.text)) {
                    put(`by-a-person@${tag.tagName.text}@${at(n.getStart())}`, typeText(tag.getText()), '', n);
                }
            }
        }
        if (ts.isParameter(n) || ts.isVariableDeclaration(n) || ts.isPropertyDeclaration(n)) {
            const where = `${ts.SyntaxKind[n.kind]}@${at(n.name.getStart())}`;
            let expression = null;
            let optional = false;
            if (ts.isParameter(n)) {
                const tag = ts.getJSDocParameterTags(n)[0];
                expression = tag?.typeExpression ?? ts.getJSDocTypeTag(n)?.typeExpression ?? null;
                optional = Boolean(tag?.isBracketed);
            } else expression = ts.getJSDocTypeTag(n)?.typeExpression ?? null;
            if (expression) {
                const d = docType(expression);
                const lit = !ts.isParameter(n) && !(ts.isVariableDeclaration(n) && ts.getCombinedNodeFlags(n) & ts.NodeFlags.Const) ? literalType(n.initializer) : null;
                if (d.type !== lit) put(where, d.type, (optional || d.optional) && !n.initializer && !n.dotDotDotToken ? 'optional' : '', n);
            } else if (optional && !n.initializer) put(where, '(none)', 'optional', n);
        }
        if (ts.isFunctionLike(n) && !ts.isTypeNode(n) && !ts.isCallSignatureDeclaration(n)) {
            let expression = ts.getJSDocReturnTag(n)?.typeExpression;
            if (!expression && ts.isGetAccessorDeclaration(n)) expression = ts.getJSDocTypeTag(n)?.typeExpression;
            if (expression) put(`return@${at(n.getStart())}`, docType(expression).type, '', n);
        }
        if (ts.isParenthesizedExpression(n)) {
            const tag = (n.jsDoc ?? []).flatMap((d) => d.tags ?? []).find((t) => ts.isJSDocTypeTag(t));
            if (tag?.typeExpression) put(`cast@${at(n.expression.getStart())}-${at(n.expression.getEnd())}`, docType(tag.typeExpression).type, '', n);
        }
        ts.forEachChild(n, visit);
    };
    visit(sf);
    return out;
}

/** The types the new file writes: [{ key, type, extra, pos }], and its `declare` fields: [{ name, type, hasValue, pos }]. */
function newTypes(text, toks) {
    const sf = ts.createSourceFile('new.ts', text, ts.ScriptTarget.ES2022, true, ts.ScriptKind.TS);
    const at = (p) => before(toks, p);
    const out = [];
    const declared = [];
    const put = (key, type, extra, node) => out.push({ key, type, extra: extra ?? '', pos: node.getStart() });
    const visit = (n) => {
        if (ts.isPropertyDeclaration(n) && n.modifiers?.some((m) => m.kind === ts.SyntaxKind.DeclareKeyword)) {
            declared.push({ name: n.name.getText(), type: n.type ? typeText(n.type.getText()) : '(none)', hasValue: Boolean(n.initializer), pos: n.getStart() });
            return;
        }
        if (ts.isParameter(n) || ts.isVariableDeclaration(n) || ts.isPropertyDeclaration(n)) {
            if (n.type || n.questionToken || n.exclamationToken) put(`${ts.SyntaxKind[n.kind]}@${at(n.name.getStart())}`, n.type ? typeText(n.type.getText()) : '(none)', n.questionToken ? 'optional' : n.exclamationToken ? '!' : '', n);
            if (ts.isParameter(n) || ts.isPropertyDeclaration(n)) for (const m of n.modifiers ?? []) if (MEMBER_MODIFIERS.includes(m.kind)) put(`new modifier@${at(n.getStart())}`, m.getText(), '', n);
        }
        if (ts.isMethodDeclaration(n) || ts.isGetAccessorDeclaration(n) || ts.isSetAccessorDeclaration(n)) for (const m of n.modifiers ?? []) if (MEMBER_MODIFIERS.includes(m.kind)) put(`new modifier@${at(n.getStart())}`, m.getText(), '', n);
        if (ts.isFunctionLike(n) && !ts.isTypeNode(n) && !ts.isCallSignatureDeclaration(n)) {
            if (n.type) put(`return@${at(n.getStart())}`, typeText(n.type.getText()), '', n);
            if ((ts.isFunctionDeclaration(n) || ts.isMethodDeclaration(n)) && !n.body) put(`by-a-person@overload@${at(n.getStart())}`, typeText(n.getText()), '', n);
            const host = hostOf(n);
            for (const p of n.typeParameters ?? []) put(`template@${at(host.getStart())}:${p.name.text}`, p.constraint ? typeText(p.constraint.getText()) : '', p.default ? `default ${typeText(p.default.getText())}` : '', n);
        }
        if (ts.isAsExpression(n)) put(`cast@${at(n.expression.getStart())}-${at(n.expression.getEnd())}`, typeText(n.type.getText()), '', n);
        if (ts.isTypeAliasDeclaration(n)) put(`typedef@${n.name.text}`, `${typeText(n.type.getText())}${n.typeParameters ? '<generic>' : ''}`, '', n);
        if (ts.isInterfaceDeclaration(n)) put(`typedef@${n.name.text}`, `{${n.members.map((m) => `${m.name?.getText()}${m.questionToken ? '?' : ''}:${typeText(m.type?.getText() ?? '')}`).join(',')}}`, '', n);
        if (ts.isImportDeclaration(n) && n.importClause?.isTypeOnly) put(`import@${typeText(n.moduleSpecifier.getText())}`, typeText(n.importClause.getText().replace(/^type\s*/, '')), '', n);
        if (ts.isNonNullExpression(n)) put(`new non-null mark@${at(n.getStart())}`, n.getText().slice(0, 50), '', n);
        if (n.kind === ts.SyntaxKind.SatisfiesExpression || ts.isTypeAssertionExpression(n)) put(`new cast form@${at(n.getStart())}`, n.getText().slice(0, 50), '', n);
        if ((ts.isCallExpression(n) || ts.isNewExpression(n) || ts.isExpressionWithTypeArguments(n) || ts.isTaggedTemplateExpression(n)) && n.typeArguments) put(`new type arguments@${at(n.getStart())}`, n.typeArguments.map((x) => typeText(x.getText())).join(','), '', n);
        if (ts.isEnumDeclaration(n) || ts.isModuleDeclaration(n)) put(`new declaration@${at(n.getStart())}`, n.name.getText(), '', n);
        if (ts.isTypeNode(n) && !ts.isExpressionWithTypeArguments(n)) return;
        ts.forEachChild(n, visit);
    };
    visit(sf);
    return { types: out, declared };
}

// ---- the proof ------------------------------------------------------------------------------------------

const shownType = (x) => `${x.key.replace(/@\d+(?::[^@]*)?(?:-\d+)?$/, '')} ${x.extra} ${x.type}`.replace(/\s+/g, ' ').trim().slice(0, 150);

/** Compares one file's old and new text: { fails, notes } (fails empty means proved). */
export function check(oldText, newText) {
    const fails = [];
    const notes = [];
    let oldAst;
    let erased;
    let newAst;
    let newTsAst;
    try {
        oldAst = parseJs(oldText);
        erased = erase(newText);
        newAst = parseJs(erased);
        newTsAst = parseTs(newText);
    } catch (e) {
        return { fails: [`CODE can't be erased or parsed: ${String(e.message).split('\n')[0]}`], notes };
    }
    const oldToks = tokensOf(oldAst, oldText);
    const newToks = tokensOf(newAst, erased);
    // 1. the same code
    if (erased.length !== newText.length) fails.push('CODE erasing the types moved positions, so the places below are off');
    try {
        if (codeOf(oldText) !== codeOf(erased)) fails.push('CODE the syntax tree differs once the types are erased');
    } catch (e) {
        fails.push(`CODE can't compare the trees (${String(e.message).split('\n')[0]})`);
    }
    const k = oldToks.findIndex((t, i) => t.raw !== newToks[i]?.raw);
    if (k >= 0 || oldToks.length !== newToks.length) fails.push(`CODE the tokens differ at token ${Math.max(k, 0)}: ${oldToks[Math.max(k, 0)]?.raw ?? 'none'} / ${newToks[Math.max(k, 0)]?.raw ?? 'none'}`);
    // 2. the prose
    const oldPieces = commentList(oldAst, oldToks, oldText, true);
    const newPieces = commentList(newTsAst, newToks, newText, false);
    const left = [...newPieces];
    const missing = [];
    for (const c of oldPieces) {
        const i = left.findIndex((x) => x.t === c.t && x.at === c.at && x.trailing === c.trailing);
        if (i >= 0) left.splice(i, 1);
        else missing.push(c);
    }
    for (const c of missing) {
        const i = left.findIndex((x) => x.t === c.t);
        if (i >= 0) {
            const [x] = left.splice(i, 1);
            fails.push(`COMMENT moved: old line ${c.line} (before ${c.next}) is now at line ${x.line} (before ${x.next}): ${c.t.slice(0, 80)}`);
        } else fails.push(`COMMENT missing or reworded, old line ${c.line} (before ${c.next}): ${c.t.slice(0, 120)}`);
    }
    for (const c of left) fails.push(`COMMENT new, line ${c.line} (before ${c.next}): ${c.t.slice(0, 120)}`);
    for (const c of newTsAst.comments) if (LEFT_IN_COMMENT.test(c.type === 'CommentBlock' ? `\n${bodyOf(c)}` : c.value) && !/^\s*@[a-z]+\s*\{@link/.test(c.value)) fails.push(`COMMENT a type tag is left in a comment, line ${c.loc.start.line}: ${squash(c.value).slice(0, 80)}`);
    // 3. the types
    const A = oldTypes(oldText, oldToks);
    const nt = newTypes(newText, newToks);
    const byKey = (list) => list.reduce((m, x) => m.set(x.key, [...(m.get(x.key) ?? []), x]), new Map());
    const oldBy = byKey(A);
    const newBy = byKey(nt.types);
    const lineOf = (pos) => newText.slice(newText.lastIndexOf('\n', pos - 1) + 1, newText.indexOf('\n', pos) < 0 ? undefined : newText.indexOf('\n', pos));
    for (const key of new Set([...oldBy.keys(), ...newBy.keys()])) {
        const a = oldBy.get(key) ?? [];
        const b = newBy.get(key) ?? [];
        const sig = (x) => `${x.extra}|${x.type}`;
        const rest = [...b];
        const byHand = (y) => /\/\/ by hand: \S/.test(lineOf(y.pos));
        for (const x of a) {
            const i = rest.findIndex((y) => sig(y) === sig(x));
            if (i >= 0) rest.splice(i, 1);
            else if (b.length === 1 && a.length === 1 && byHand(b[0])) {
                notes.push(`by hand: ${shownType(x)} is written ${shownType(b[0])} (line ${newText.slice(0, b[0].pos).split('\n').length}: read it)`);
                rest.length = 0;
            } else fails.push(`TYPE old: ${shownType(x)}${b.length ? `  now: ${b.map(shownType).join(' / ')}` : '  now: nothing at this place'}`);
        }
        for (const y of rest) {
            if (a.length && fails.some((f) => f.startsWith('TYPE old') && f.includes(shownType(y)))) continue;
            if (/\/\/ by hand: \S/.test(lineOf(y.pos)) && !/^(new |by-a-person)/.test(y.key)) notes.push(`by hand: ${shownType(y)} (line ${newText.slice(0, y.pos).split('\n').length}: read it)`);
            else if (/^by-a-person@/.test(y.key)) notes.push(`for a person to read: ${shownType(y)}`);
            else fails.push(`TYPE new: ${shownType(y)}${a.length ? '' : ' (nothing was typed here)'}`);
        }
    }
    const overloadsOld = A.filter((x) => x.key.startsWith('by-a-person@overload')).length;
    const overloadsNew = nt.types.filter((x) => x.key.startsWith('by-a-person@overload')).length;
    if (overloadsOld !== overloadsNew) fails.push(`TYPE ${overloadsOld} @overload in the old file, ${overloadsNew} overload signatures in the new`);
    for (const d of nt.declared) {
        if (d.hasValue) fails.push(`TYPE declare ${d.name} has a value`);
        else if (/(^|[^\w])any([^\w]|$)/.test(d.type)) fails.push(`TYPE declare ${d.name}: ${d.type} is any`);
        else notes.push(`declared field, compare with what the old checker inferred: ${d.name}: ${d.type}`);
    }
    // 4. no looking away
    const silencing = /@ts-(ignore|expect-error|nocheck)/g;
    if ((newText.match(silencing) ?? []).length > (oldText.match(silencing) ?? []).length) fails.push('NO LOOKING AWAY a @ts-ignore, @ts-expect-error or @ts-nocheck is new');
    return { fails, notes };
}

/** The failures of `check`, for a caller that wants only those. */
export const prove = (oldText, newText) => check(oldText, newText).fails;

function git(...args) {
    return execFileSync('git', args, { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
}

const isScreenCode = (f) => /^core\/screens\/lwc\/[^/]+\/[^/]+\.(?:js|ts)$/.test(f) && !f.endsWith('.d.ts');

function main(base = 'origin/main') {
    if (git('status', '--porcelain', '--untracked-files=no').trim()) {
        log('Not run: the tree has uncommitted changes, and the proof reads the commit. Commit, then run it again.');
        process.exitCode = 1;
        return;
    }
    const from = git('merge-base', base, 'HEAD').trim();
    const changes = git('diff', '--name-status', '--no-renames', '-z', from, 'HEAD', '--', 'core/screens/lwc').split('\0').filter(Boolean);
    const added = [];
    const removed = [];
    for (let i = 0; i < changes.length; i += 2) {
        if (!isScreenCode(changes[i + 1])) continue;
        if (changes[i] === 'A' && changes[i + 1].endsWith('.ts')) added.push(changes[i + 1]);
        if (changes[i] === 'D' && changes[i + 1].endsWith('.js')) removed.push(changes[i + 1]);
    }
    let bad = 0;
    const say = (head, lines = []) => {
        log(head);
        for (const l of lines) log(`  ${l}`);
    };
    for (const f of removed) if (!added.includes(f.replace(/\.js$/, '.ts'))) {
        bad++;
        say(`FAIL ${f}`, ['the .js is gone and no .ts of the same name takes its place']);
    }
    for (const f of added) {
        let old = null;
        try {
            old = git('show', `${from}:${f.replace(/\.ts$/, '.js')}`);
        } catch {
            old = null;
        }
        if (old === null) {
            bad++;
            say(`FAIL ${f}`, ['a new .ts, with no .js of the same name on the base: there is nothing to compare it with']);
            continue;
        }
        const { fails, notes } = check(old, git('show', `HEAD:${f}`));
        if (fails.length) {
            bad++;
            say(`FAIL ${f}`, fails);
        } else say(`proved ${f}`);
        for (const n of notes) log(`  note: ${n}`);
    }
    if (!added.length && !removed.length) {
        bad++;
        log('Nothing to prove: no screen file was moved from .js to .ts between the base and HEAD.');
    }
    log(bad ? `${bad} problem(s): not proved.` : `${added.length} file(s) proved: the same code, the same prose in the same places, the same types on the same things.`);
    process.exitCode = bad ? 1 : 0;
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) main(process.argv[2]);
