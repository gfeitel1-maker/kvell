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
 *      `this.x =` in a method) is new to the types and none to the code: it is printed whole, with its line, where it is set and
 *      the old written type, and fails when it has a value or an `any` the old did not have. A person's own added annotation, marked
 *      `// by hand: <why>` on its line, is printed the same way (line, reason, whole type, old type); a by-hand `any` the old did
 *      not have fails, and a marker with nothing on its line is listed. Each `@overload` is compared with its signature in order, a
 *      `@typedef` with `@template` with its generic type, and a `@type` above a function (or a method or object property holding
 *      one) as its parameters and return. EVERY type tag of the old comments must be matched to a place: one that no place was found
 *      for fails with its old text and line, unless the new file writes the same type somewhere new or a `// by hand:` comment says
 *      `old line <n>`. A TypeScript form the proof does not compare (`extends`, `implements`, `abstract`, `declare` ...) fails.
 *      A type's description is anchored to its name, so it may move with the type.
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
        return !t || (old && t === '@ts-check') || /^by hand:/.test(t) ? [] : [{ t }];
    }
    let typedef = null;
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
            out.push({ t: squash(tag && tag[1] === 'return' ? piece.replace(/^@return\b/, '@returns') : piece) });
            return;
        }
        const name = tag[1] === 'return' ? 'returns' : tag[1];
        let rest = piece.slice(tag[0].length).trim();
        if (['ts-check', 'import', 'overload'].includes(name)) return;
        if (!['type', 'param', 'returns', 'template', 'typedef', 'property', 'prop', 'callback', 'satisfies'].includes(name)) {
            out.push({ t: squash(piece) });
            return;
        }
        const typed = braces(rest);
        if (typed) rest = typed[1].trim();
        if (name === 'type' || name === 'satisfies') out.push({ t: squash(rest) });
        else if (name === 'returns') out.push({ t: squash(rest && `@returns ${rest}`) });
        else if (name === 'template') {
            // `@template {C} A, B`: the names moved into the code; words after them would be prose.
            const m = /^[\w$]+(?:\s*,\s*[\w$]+)*\s*(?:-\s*)?([\s\S]*)$/.exec(rest);
            out.push({ t: squash(m ? m[1] : rest) });
        } else {
            const m = /^(\[[^\]]*\]|[\w$.]+)\s*(?:-\s+)?([\s\S]*)$/.exec(rest);
            if (!m) out.push({ t: `?? ${squash(piece)}` });
            else if (name === 'param') out.push({ t: squash(m[2].trim() ? `@param ${m[1].replace(/^\[|[=\]].*$/g, '')} ${m[2]}` : '') });
            else if (name === 'typedef') {
                // A type's description is anchored to the type's name, so it may move with the type.
                typedef = m[1];
                out.push({ t: squash(m[2]), anchor: `type:${m[1]}` });
            } else if (name === 'property' || name === 'prop') out.push({ t: squash(m[2]), anchor: `type:${typedef}.${m[1].replace(/^\[|[=\]].*$/g, '')}` });
            else out.push({ t: squash(m[2]) });
        }
    });
    return out.filter((x) => x.t);
}

/**
 * For the new file: where a type's own description may stand. A `/** *\/` comment directly above a type (or one of an interface's
 * members) belongs to that type's name, and so may move with it (the old file kept it in a `@typedef` line).
 */
function typeAnchors(ast) {
    const at = new Map();
    const walk = (node, parent) => {
        if (!node || typeof node.type !== 'string') return;
        if (node.type === 'TSTypeAliasDeclaration' || node.type === 'TSInterfaceDeclaration') {
            const outer = parent?.type === 'ExportNamedDeclaration' ? parent : node;
            at.set(outer.start, `type:${node.id.name}`);
            if (node.type === 'TSInterfaceDeclaration') for (const m of node.body.body) if (m.key) at.set(m.start, `type:${node.id.name}.${m.key.name ?? m.key.value}`);
            return;
        }
        for (const [key, v] of Object.entries(node)) {
            if (['loc', 'tokens', 'comments', 'leadingComments', 'trailingComments', 'innerComments'].includes(key)) continue;
            for (const c of Array.isArray(v) ? v : [v]) if (c && typeof c === 'object') walk(c, node);
        }
    };
    walk(ast.program, null);
    return [...at].sort((x, y) => x[0] - y[0]);
}

/** Every piece of prose of a file, in order, each with the code token it stands before and whether code stood before it on its line. */
function commentList(ast, toks, text, old) {
    const anchors = old ? [] : typeAnchors(ast);
    return ast.comments.flatMap((c) => {
        const at = before(toks, c.start);
        const trailing = at > 0 && !text.slice(toks[at - 1].end, c.start).includes('\n');
        const own = anchors.find(([pos]) => pos >= c.end && /^\s*$/.test(text.slice(c.end, pos)) && (text.slice(c.end, pos).match(/\n/g) ?? []).length <= 1);
        return piecesOf(c, old).map(({ t, anchor }) => ({ t, anchor, alt: own?.[1], at, trailing, line: c.loc.start.line, next: toks[at]?.raw ?? 'the end' }));
    });
}

// ---- 3. the types --------------------------------------------------------------------------------------

/**
 * A type as one comparable string, in its tokens: spaces only where two words meet (`readonly any[]`, `typeof x`), everything inside a
 * quote kept exactly (`'On leave'` is not `'Onleave'`), no comment margins, `;` as `,`, no comma before a closing bracket.
 */
const typeText = (source) => {
    const s = source.replace(/\n[ \t]*\*[ \t]?/g, '\n');
    let out = '';
    let i = 0;
    while (i < s.length) {
        const c = s[i];
        if (c === "'" || c === '"' || c === '`') {
            let j = i + 1;
            while (j < s.length && s[j] !== c) j += s[j] === '\\' ? 2 : 1;
            out += s.slice(i, j + 1);
            i = j + 1;
        } else if (/\s/.test(c)) {
            let j = i;
            while (j < s.length && /\s/.test(s[j])) j++;
            if (/[\w$]/.test(out[out.length - 1] ?? '') && /[\w$]/.test(s[j] ?? '')) out += ' ';
            i = j;
        } else {
            out += c === ';' ? ',' : c;
            i++;
        }
    }
    return out.replace(/,(?=[}\])>])/g, '');
};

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

/** A JSDoc type expression as { type, optional, rest }: `T=` is optional, `...T` a rest of `T[]`. */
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
    return { type: rest ? `${/[|&]/.test(s) ? `(${s})` : s}[]` : s, optional, rest };
}

/** Type parameters as one string: `<T extends C = D>`, from the old `@template` tags or the new `<...>`. */
const paramsText = (list) => (list.length ? `<${list.join(',')}>` : '');
const oldTemplates = (tags) => tags.flatMap((t) => t.typeParameters.map((p) => `${p.name.text}${t.constraint ? ` extends ${docType(t.constraint).type}` : ''}`));
const newTemplates = (params) => (params ?? []).map((p) => `${p.name.text}${p.constraint ? ` extends ${typeText(p.constraint.getText())}` : ''}${p.default ? `=${typeText(p.default.getText())}` : ''}`);

/** One signature as a string both sides write the same way: type parameters, each parameter (name, rest, optional, type) and the return. */
const signatureText = (templates, params, returns) => `${paramsText(templates)}(${params.map((p) => `${p.rest ? '...' : ''}${p.name}${p.optional ? '?' : ''}:${p.type}`).join(',')})=>${returns}`;

const MEMBER_MODIFIERS = [ts.SyntaxKind.PrivateKeyword, ts.SyntaxKind.ProtectedKeyword, ts.SyntaxKind.PublicKeyword, ts.SyntaxKind.ReadonlyKeyword, ts.SyntaxKind.AbstractKeyword, ts.SyntaxKind.OverrideKeyword, ts.SyntaxKind.AccessorKeyword, ts.SyntaxKind.DeclareKeyword];

/** Every type tag a JSDoc comment of the old file holds: [{ pos, line, text }], the text being the tag as written (to the next tag). */
function typeTagsIn(comments, text) {
    const found = [];
    for (const c of comments) {
        if (c.type !== 'CommentBlock' || !c.value.startsWith('*')) continue;
        const body = c.value;
        for (const m of body.matchAll(/@(type|param|returns?|property|prop|typedef|template|import|overload|callback|satisfies|this|enum|extends|augments|implements)\b/g)) {
            const lineStart = /(^|\n)[ \t]*\*?[ \t]*$/.test(body.slice(0, m.index));
            const braced = /^\s*\{/.test(body.slice(m.index + m[0].length));
            if (!braced && !(lineStart && ['import', 'template', 'overload'].includes(m[1]))) continue;
            const pos = c.start + 2 + m.index;
            const next = body.slice(m.index + 1).search(/\n[ \t]*\*?[ \t]*@[a-z]|[ \t]@(?:type|param|returns?|template)\s*\{/);
            const raw = body.slice(m.index, next < 0 ? undefined : m.index + 1 + next);
            found.push({ pos, line: text.slice(0, pos).split('\n').length, text: squash(raw.replace(/\n[ \t]*\*[ \t]?/g, '\n')), type: braces(raw.slice(m[0].length).trim())?.[0] });
        }
    }
    return found;
}

/** Type imports of one module, in whatever number of lines, as one: the same names, in any order (the tool writes them merged). */
function mergeImports(list) {
    const merged = new Map();
    const out = [];
    for (const x of list) {
        if (!x.key.startsWith('import@') || !x.type.startsWith('{')) {
            out.push(x);
        } else if (merged.has(x.key)) merged.get(x.key).names.push(...x.type.slice(1, -1).split(',').filter(Boolean));
        else {
            const m = { ...x, names: x.type.slice(1, -1).split(',').filter(Boolean) };
            merged.set(x.key, m);
            out.push(m);
        }
    }
    return out.map((x) => (x.names ? { ...x, type: `{${[...new Set(x.names)].sort().join(',')}}` } : x));
}

/** The types the old file wrote in comments: { types: [{ key, type, extra, pos }], unread: the type tags no place was found for }. */
function oldTypes(text, toks, comments) {
    const sf = ts.createSourceFile('old.js', text, ts.ScriptTarget.ES2022, true, ts.ScriptKind.JS);
    const at = (p) => before(toks, p);
    const out = [];
    const seen = new Set();
    const read = new Set();
    const put = (key, type, extra, node, tag) => {
        out.push({ key, type, extra: extra ?? '', pos: node.getStart() });
        if (tag) read.add(tag.getStart());
    };
    /** `@type {(a: A, b?: B) => R}` on a function: each parameter and the return, in the places the new file writes them. */
    const functionType = (fn, tag) => {
        const type = tag.typeExpression?.type;
        if (!type || !ts.isFunctionTypeNode(type)) return false;
        type.parameters.forEach((p, i) => {
            const target = fn.parameters[i];
            if (!target) return;
            const t = typeText(p.type.getText());
            const rest = Boolean(p.dotDotDotToken);
            put(`Parameter@${at(target.name.getStart())}`, rest ? t : t, p.questionToken && !target.initializer ? 'optional' : '', target);
        });
        put(`return@${at(fn.getStart())}`, typeText(type.type.getText()), '', fn);
        read.add(tag.getStart());
        return true;
    };
    const visit = (n) => {
        const overloads = [];
        for (const doc of n.jsDoc ?? []) {
            if (seen.has(doc)) continue;
            seen.add(doc);
            const templates = [];
            for (const tag of doc.tags ?? []) {
                if (ts.isJSDocTemplateTag(tag)) {
                    templates.push(tag);
                    read.add(tag.getStart());
                } else if (ts.isJSDocTypedefTag(tag)) {
                    const te = tag.typeExpression;
                    if (!te) continue;
                    const props = ts.isJSDocTypeLiteral(te) ? te.jsDocPropertyTags ?? [] : [];
                    const type = ts.isJSDocTypeLiteral(te)
                        ? `{${props.map((p) => `${p.name.getText()}${p.isBracketed ? '?' : ''}:${p.typeExpression ? docType(p.typeExpression).type : ''}`).join(',')}}`
                        : docType(te).type;
                    for (const p of props) read.add(p.getStart());
                    put(`typedef@${tag.name?.getText()}`, `${paramsText(oldTemplates(templates.splice(0)))}${type}`, '', n, tag);
                } else if (tag.kind === ts.SyntaxKind.JSDocImportTag) {
                    put(`import@${typeText(tag.moduleSpecifier.getText())}`, typeText(tag.importClause?.getText() ?? ''), '', n, tag);
                } else if (ts.isJSDocOverloadTag(tag)) {
                    const sig = tag.typeExpression;
                    const params = sig.parameters.map((p) => {
                        const d = p.typeExpression ? docType(p.typeExpression) : { type: '(none)', optional: false, rest: false };
                        return { name: p.name.getText(), type: d.type, optional: p.isBracketed || d.optional, rest: d.rest };
                    });
                    for (const p of sig.parameters) read.add(p.getStart());
                    if (sig.type) read.add(sig.type.getStart());
                    const ret = sig.type?.typeExpression ? docType(sig.type.typeExpression).type : '(none)';
                    overloads.push(signatureText(oldTemplates(sig.typeParameters ?? []), params, ret));
                    read.add(tag.getStart());
                } else if (['callback', 'this', 'satisfies', 'enum'].includes(tag.tagName.text)) {
                    put(`by-a-person@${tag.tagName.text}@${at(n.getStart())}`, typeText(tag.getText()), '', n, tag);
                }
            }
            for (const t of templates) {
                for (const p of t.typeParameters) put(`template@${at(n.getStart())}:${p.name.text}`, t.constraint ? docType(t.constraint).type : '', '', n);
            }
        }
        overloads.forEach((sig, i) => put(`overload@${at(n.getStart())}#${i}`, sig, '', n));
        if (ts.isParameter(n) || ts.isVariableDeclaration(n) || ts.isPropertyDeclaration(n)) {
            const where = `${ts.SyntaxKind[n.kind]}@${at(n.name.getStart())}`;
            let expression;
            let optional = false;
            let tag;
            if (ts.isParameter(n)) {
                const ptag = ts.getJSDocParameterTags(n)[0];
                tag = ptag?.typeExpression ? ptag : ts.getJSDocTypeTag(n);
                expression = ptag?.typeExpression ?? ts.getJSDocTypeTag(n)?.typeExpression ?? null;
                optional = Boolean(ptag?.isBracketed);
            } else {
                tag = ts.getJSDocTypeTag(n);
                expression = tag?.typeExpression ?? null;
            }
            if (expression) {
                const d = docType(expression);
                const lit = !ts.isParameter(n) && !(ts.isVariableDeclaration(n) && ts.getCombinedNodeFlags(n) & ts.NodeFlags.Const) ? literalType(n.initializer) : null;
                if (d.type !== lit) put(where, d.type, (optional || d.optional) && !n.initializer && !n.dotDotDotToken ? 'optional' : '', n, tag);
                else read.add(tag.getStart());
            } else if (optional && !n.initializer) put(where, '(none)', 'optional', n);
            if (tag) read.add(tag.getStart());
        }
        if (ts.isFunctionLike(n) && !ts.isTypeNode(n) && !ts.isCallSignatureDeclaration(n)) {
            const returnTag = ts.getJSDocReturnTag(n);
            let expression = returnTag?.typeExpression;
            let tag = returnTag;
            if (!expression && ts.isGetAccessorDeclaration(n)) {
                tag = ts.getJSDocTypeTag(n);
                expression = tag?.typeExpression;
            }
            if (expression) put(`return@${at(n.getStart())}`, docType(expression).type, '', n, tag);
            // `/** @type {(a: A) => R} */` straight above a function or method, or on an object property that holds one.
            if (ts.isFunctionDeclaration(n) || ts.isMethodDeclaration(n)) for (const d of n.jsDoc ?? []) for (const t of d.tags ?? []) if (ts.isJSDocTypeTag(t)) functionType(n, t);
        }
        if (ts.isPropertyAssignment(n) && (ts.isArrowFunction(n.initializer) || ts.isFunctionExpression(n.initializer))) {
            for (const d of n.jsDoc ?? []) for (const t of d.tags ?? []) if (ts.isJSDocTypeTag(t)) functionType(n.initializer, t);
        }
        if (ts.isParenthesizedExpression(n)) {
            const tag = (n.jsDoc ?? []).flatMap((d) => d.tags ?? []).find((t) => ts.isJSDocTypeTag(t));
            if (tag?.typeExpression) put(`cast@${at(n.expression.getStart())}-${at(n.expression.getEnd())}`, docType(tag.typeExpression).type, '', n, tag);
        }
        ts.forEachChild(n, visit);
    };
    visit(sf);
    return { types: mergeImports(out), unread: typeTagsIn(comments, text).filter((t) => !read.has(t.pos)) };
}

/** The types the new file writes: { types: [{ key, type, extra, pos }], declared: its `declare` fields }. */
function newTypes(text, toks) {
    const sf = ts.createSourceFile('new.ts', text, ts.ScriptTarget.ES2022, true, ts.ScriptKind.TS);
    const at = (p) => before(toks, p);
    const lineAt = (p) => sf.getLineAndCharacterOfPosition(p).line + 1;
    const out = [];
    const declared = [];
    const assigned = new Map();
    const overloadCount = new Map();
    const put = (key, type, extra, node) => out.push({ key, type, extra: extra ?? '', pos: node.getStart() });
    const form = (n, what) => put(`new form@${at(n.getStart())}`, what, '', n);
    const visit = (n) => {
        if (ts.isBinaryExpression(n) && n.operatorToken.kind === ts.SyntaxKind.EqualsToken && ts.isPropertyAccessExpression(n.left) && n.left.expression.kind === ts.SyntaxKind.ThisKeyword) {
            assigned.set(n.left.name.text, [...(assigned.get(n.left.name.text) ?? []), lineAt(n.getStart())]);
        }
        if (ts.isPropertyDeclaration(n) && n.modifiers?.some((m) => m.kind === ts.SyntaxKind.DeclareKeyword)) {
            declared.push({ name: n.name.getText(), type: n.type ? typeText(n.type.getText()) : '(none)', hasValue: Boolean(n.initializer), pos: n.getStart() });
            return;
        }
        if ((ts.isParameter(n) || ts.isVariableDeclaration(n) || ts.isPropertyDeclaration(n)) && !(ts.isParameter(n) && ts.isFunctionLike(n.parent) && !n.parent.body && !ts.isTypeNode(n.parent))) {
            if (n.type || n.questionToken || n.exclamationToken) put(`${ts.SyntaxKind[n.kind]}@${at(n.name.getStart())}`, n.type ? typeText(n.type.getText()) : '(none)', n.questionToken ? 'optional' : n.exclamationToken ? '!' : '', n);
        }
        // Every modifier only TypeScript has, wherever it stands (a member, a class, a statement), is new.
        if (ts.canHaveModifiers(n)) for (const m of ts.getModifiers(n) ?? []) if (MEMBER_MODIFIERS.includes(m.kind)) put(`new modifier@${at(n.getStart())}`, m.getText(), '', n);
        if (ts.isFunctionLike(n) && !ts.isTypeNode(n) && !ts.isCallSignatureDeclaration(n)) {
            const host = hostOf(n);
            if ((ts.isFunctionDeclaration(n) || ts.isMethodDeclaration(n)) && !n.body) {
                const k = at(n.getStart());
                const i = overloadCount.get(k) ?? 0;
                overloadCount.set(k, i + 1);
                const params = n.parameters.map((p) => ({ name: p.name.getText(), type: p.type ? typeText(p.type.getText()) : '(none)', optional: Boolean(p.questionToken), rest: Boolean(p.dotDotDotToken) }));
                put(`overload@${k}#${i}`, signatureText(newTemplates(n.typeParameters), params, n.type ? typeText(n.type.getText()) : '(none)'), '', n);
            } else {
                if (n.type) put(`return@${at(n.getStart())}`, typeText(n.type.getText()), '', n);
                for (const p of n.typeParameters ?? []) put(`template@${at(host.getStart())}:${p.name.text}`, p.constraint ? typeText(p.constraint.getText()) : '', p.default ? `default ${typeText(p.default.getText())}` : '', n);
            }
        }
        if (ts.isAsExpression(n)) put(`cast@${at(n.expression.getStart())}-${at(n.expression.getEnd())}`, typeText(n.type.getText()), '', n);
        if (ts.isTypeAliasDeclaration(n)) put(`typedef@${n.name.text}`, `${paramsText(newTemplates(n.typeParameters))}${typeText(n.type.getText())}`, '', n);
        if (ts.isInterfaceDeclaration(n)) put(`typedef@${n.name.text}`, `${paramsText(newTemplates(n.typeParameters))}${(n.heritageClauses ?? []).map((h) => typeText(h.getText())).join(',')}{${n.members.map((m) => `${m.name?.getText()}${m.questionToken ? '?' : ''}:${typeText(m.type?.getText() ?? '')}`).join(',')}}`, '', n);
        if (ts.isImportDeclaration(n) && n.importClause?.isTypeOnly) put(`import@${typeText(n.moduleSpecifier.getText())}`, typeText(n.importClause.getText().replace(/^type\s*/, '')), '', n);
        if (ts.isExportDeclaration(n) && n.isTypeOnly) form(n, n.getText().slice(0, 80));
        if (ts.isNonNullExpression(n)) put(`new non-null mark@${at(n.getStart())}`, n.getText().slice(0, 50), '', n);
        if (n.kind === ts.SyntaxKind.SatisfiesExpression || ts.isTypeAssertionExpression(n)) form(n, n.getText().slice(0, 50));
        if ((ts.isCallExpression(n) || ts.isNewExpression(n) || ts.isExpressionWithTypeArguments(n) || ts.isTaggedTemplateExpression(n)) && n.typeArguments) put(`new type arguments@${at(n.getStart())}`, n.typeArguments.map((x) => typeText(x.getText())).join(','), '', n);
        if (ts.isClassLike(n)) {
            if (n.typeParameters) form(n, `type parameters on a class: ${n.typeParameters.map((p) => p.getText()).join(', ')}`);
            if (n.heritageClauses?.some((h) => h.token === ts.SyntaxKind.ImplementsKeyword)) form(n, 'implements');
        }
        if (ts.isEnumDeclaration(n) || ts.isModuleDeclaration(n)) put(`new declaration@${at(n.getStart())}`, n.name.getText(), '', n);
        if (ts.isParameter(n) && n.name.getText() === 'this') form(n, 'a `this` parameter');
        if (ts.isTypeNode(n) && !ts.isExpressionWithTypeArguments(n)) return;
        ts.forEachChild(n, visit);
    };
    visit(sf);
    return { types: mergeImports(out), declared, assigned, lineAt };
}

// ---- the proof ------------------------------------------------------------------------------------------

/** A recorded type in words, whole: what it is on (`return`, `Parameter`...), its optional mark, and the type. */
const shownType = (x) => `${x.key.replace(/@\d+(?::[^@]*)?(?:-\d+)?(?:#\d+)?$/, '')}${x.extra ? ` (${x.extra})` : ''} ${x.type}`.trim();
const hasAny = (type) => /(^|[^\w$])any([^\w$]|$)/.test(type);

/** Compares one file's old and new text: { fails, notes } (fails empty means proved). A note starts with the line it is about. */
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
        const i = left.findIndex((x) => x.t === c.t && (c.anchor ? x.alt === c.anchor : x.at === c.at && x.trailing === c.trailing));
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
    const A = oldTypes(oldText, oldToks, oldAst.comments);
    const nt = newTypes(newText, newToks);
    const lineNo = (pos) => newText.slice(0, pos).split('\n').length;
    const markers = new Map(); // line -> reason, for every `// by hand: why` in the new file
    for (const c of newTsAst.comments) if (c.type === 'CommentLine' && /^\s*by hand:/.test(c.value)) markers.set(c.loc.start.line, squash(c.value.replace(/^\s*by hand:/, '')));
    const used = new Set();
    const byHand = (pos) => {
        const l = lineNo(pos);
        if (!markers.has(l)) return null;
        used.add(l);
        return markers.get(l);
    };
    const keyed = (list) => list.reduce((m, x) => m.set(x.key, [...(m.get(x.key) ?? []), x]), new Map());
    const oldBy = keyed(A.types);
    const newBy = keyed(nt.types);
    /** New types with nothing in the old file to match (or a by-hand change), kept until the old tags with no place are tried against them. */
    const extra = [];
    for (const key of new Set([...oldBy.keys(), ...newBy.keys()])) {
        const a = oldBy.get(key) ?? [];
        const b = newBy.get(key) ?? [];
        const sig = (x) => `${x.extra}|${x.type}`;
        const rest = [...b];
        const unmatchedOld = [];
        for (const x of a) {
            const i = rest.findIndex((y) => sig(y) === sig(x));
            if (i >= 0) rest.splice(i, 1);
            else unmatchedOld.push(x);
        }
        for (const x of unmatchedOld) {
            const y = rest.length === 1 && unmatchedOld.length === 1 ? rest[0] : null;
            const why = y && !/^(new |by-a-person)/.test(key) ? byHand(y.pos) : null;
            if (why !== null) {
                if (hasAny(y.type) && !hasAny(x.type)) fails.push(`TYPE by hand, line ${lineNo(y.pos)}: ${shownType(y)} is an any, and the old file's ${shownType(x)} was not`);
                else notes.push(`${lineNo(y.pos)}: by hand (${why}): ${shownType(y)}; the old file wrote ${shownType(x)}`);
                rest.length = 0;
            } else fails.push(`TYPE old: ${shownType(x)}${b.length ? `  now: ${b.map(shownType).join(' / ')}` : '  now: nothing at this place'}`);
        }
        for (const y of rest) {
            if (a.length && fails.some((f) => f.startsWith('TYPE old') && f.includes(shownType(y)))) continue;
            extra.push({ y, a, key });
        }
    }
    // Each type tag of the old file that no place was found for: the new file must write that same type somewhere new, or a person says so.
    const declaredLeft = [...nt.declared];
    for (const tag of A.unread) {
        const wanted = typeText(tag.type ?? '');
        const d = wanted && declaredLeft.findIndex((x) => x.type === wanted);
        const e = wanted && extra.findIndex((x) => x.y.type === wanted && !/^(new |by-a-person)/.test(x.key));
        if (wanted && d >= 0) {
            const [x] = declaredLeft.splice(d, 1);
            nt.declared.find((y) => y === x).old = tag;
        } else if (wanted && e >= 0) {
            const [{ y }] = extra.splice(e, 1);
            const why = byHand(y.pos);
            notes.push(`${lineNo(y.pos)}: ${why === null ? '' : `by hand (${why}): `}${shownType(y)}; the old file wrote it at line ${tag.line}: ${tag.text}`);
        } else {
            const ack = [...markers].find(([, why]) => new RegExp(`\\bold line ${tag.line}\\b`).test(why));
            if (ack) {
                used.add(ack[0]);
                notes.push(`${ack[0]}: by hand (${ack[1]}): the old file's ${tag.text} at line ${tag.line} is said to be dead or kept elsewhere; read it`);
            } else fails.push(`TYPE old, line ${tag.line}: no place in the new file writes ${tag.text}${tag.type ? '' : ' (a tag with no type)'}. Write the same type (a declare, an annotation or a cast), or say "old line ${tag.line}" in a // by hand: comment.`);
        }
    }
    for (const { y, a, key } of extra) {
        const why = /^(new |by-a-person)/.test(key) ? null : byHand(y.pos);
        if (why !== null) {
            if (hasAny(y.type) && !a.some((x) => hasAny(x.type))) fails.push(`TYPE by hand, line ${lineNo(y.pos)}: ${shownType(y)} is an any, and the old file had none here`);
            else notes.push(`${lineNo(y.pos)}: by hand (${why}): ${shownType(y)}; the old file wrote ${a.length ? a.map(shownType).join(' / ') : 'nothing here'}`);
        } else if (/^by-a-person@/.test(y.key)) notes.push(`${lineNo(y.pos)}: for a person to read: ${shownType(y)}`);
        else fails.push(`TYPE new: ${shownType(y)}${a.length ? '' : ' (nothing was typed here)'}`);
    }
    for (const d of nt.declared) {
        const why = byHand(d.pos);
        const where = `${nt.lineAt(d.pos)}: declare ${d.name}: ${d.type}${why === null ? '' : ` (by hand: ${why})`}`;
        const sets = nt.assigned.get(d.name);
        const was = d.old ? `the old file wrote ${d.old.text} at line ${d.old.line}` : 'the old file wrote no type for it, the old checker inferred one';
        if (d.hasValue) fails.push(`TYPE declare ${d.name} has a value`);
        else if (hasAny(d.type) && !(d.old && hasAny(typeText(d.old.type ?? '')))) fails.push(`TYPE declare ${d.name}: ${d.type} is an any`);
        else notes.push(`${where}; set at line ${sets ? sets.join(', ') : 'none'}; ${was}`);
    }
    for (const [l, why] of markers) if (!used.has(l)) notes.push(`${l}: a // by hand: marker with no type of its own on the line (${why})`);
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

/**
 * Every other file the branch changed. A file is accepted when every line it changed is an import of a converted screen by its old
 * `.js` name, now its `.ts` name (the lines jsdoc-to-ts.mjs prints), or when `--also <file>` names it. Anything else (core/types, an
 * existing `.ts`, a `.d.ts`, a test) is a change the conversion did not need, and may loosen a type for every file that uses it.
 */
function otherChanges(from, converted, also) {
    const names = converted.map((f) => f.replace(/^core\/screens\/lwc\//, ''));
    const problems = [];
    const notes = [];
    for (const row of git('diff', '--name-status', '--no-renames', '-z', from, 'HEAD').split('\0').reduce((m, v, i, all) => (i % 2 ? m : [...m, [v, all[i + 1]]]), []).filter(([s, f]) => s && f)) {
        const [status, file] = row;
        if (converted.includes(file) || converted.includes(file.replace(/\.js$/, '.ts')) && status === 'A') continue;
        if (also.includes(file)) {
            notes.push(`also changed, named with --also: ${status} ${file}`);
            continue;
        }
        let importerOnly = status === 'M';
        if (importerOnly) {
            const removed = [];
            const added = [];
            for (const line of git('diff', '-U0', '--no-renames', from, 'HEAD', '--', file).split('\n')) {
                if (/^---|^\+\+\+/.test(line)) continue;
                if (line.startsWith('-')) removed.push(line.slice(1));
                else if (line.startsWith('+')) added.push(line.slice(1));
            }
            importerOnly = removed.length > 0 && removed.length === added.length && removed.every((r, i) => /\bimport\b/.test(r) && names.some((n) => r.includes(n) && added[i] === r.split(n).join(n.replace(/\.js$/, '.ts'))));
            if (importerOnly) notes.push(`importer line(s) of a converted screen: ${file}`);
        }
        if (!importerOnly) problems.push(`${status} ${file}`);
    }
    return { problems, notes };
}

function main(args) {
    const also = [];
    const rest = [];
    for (let i = 0; i < args.length; i++) {
        if (args[i] === '--also') also.push(args[++i]);
        else rest.push(args[i]);
    }
    const base = rest[0] ?? 'origin/main';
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
        let old;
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
        for (const n of notes) log(`  note: ${f}:${n}`);
    }
    if (!added.length && !removed.length) {
        bad++;
        log('Nothing to prove: no screen file was moved from .js to .ts between the base and HEAD.');
    }
    const other = otherChanges(from, [...added, ...removed], also);
    if (other.problems.length) {
        bad++;
        say('FAIL other files changed on the branch (name one with --also <file> if it is meant)', other.problems);
    }
    for (const n of other.notes) log(`  note: ${n}`);
    log(bad ? `${bad} problem(s): not proved.` : `${added.length} file(s) proved: the same code, the same prose in the same places, the same types on the same things.`);
    process.exitCode = bad ? 1 : 0;
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) main(process.argv.slice(2));
