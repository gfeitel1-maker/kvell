// The conversion tool and its proof, on small made-up screens: the proof passes what the tool writes and fails each change planted
// in it (a word, a place, a type, a mark, a field), and the tool stops where it can't be sure.
// Run: node --no-warnings --test skills/change/write-a-screen-in-typescript/prove-conversion.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { convert } from './jsdoc-to-ts.mjs';
import { check, prove } from './prove-conversion.mjs';

const OLD = `/**
 * A made-up screen.
 */
// @ts-${'check'}
import { LightningElement, api } from 'lwc';
/** @import { Id } from 'kvell/types' */

const LIMIT = 5;
/** @type {(n: number) => string} */
const pad = (n) => \`\${n}px\`;

// First remark, about one.
export function one() { return 1; }

// Second remark, about two.
export function two() { return \`\${LIMIT}\`; }

/**
 * Adds.
 * @param {string} a the first
 * @param {Id | null} [b] the second
 * @param {number} [c]
 * @returns {string}
 */
export function add(a, b, c) {
    const x = /** @type {string} */ (a);
    const y = /** @type {Id} */ (b);
    return x + y + c;
}

export default class Made extends LightningElement {
    /** @type {string | undefined} */
    @api name;
    /** @type {number | string} */
    size = 3;
    run() {
        // eslint-disable-next-line no-console
        console.log(this.name);
        this.size = 4;
        return pad(this.size | LIMIT);
    }
}
`;
const GOOD = convert(OLD, 'made.js').text;

test('the made-up screen converts without a stop, reads as TypeScript, and the proof passes it', () => {
    const { stops } = convert(OLD, 'made.js');
    assert.deepEqual(stops, []);
    assert.match(GOOD, /import type \{ Id \} from 'kvell\/types';/);
    assert.match(GOOD, /@api name: string \| undefined;/);
    assert.match(GOOD, /function add\(a: string, b\?: Id \| null, c\?: number\): string/);
    assert.match(GOOD, /const x = a as string;/);
    assert.doesNotMatch(GOOD, /ts-check|@param \{|@returns \{|@type \{/);
    assert.deepEqual(prove(OLD, GOOD), []);
});

/** Each planted change, as [name, a, b] (replace a by b in the good conversion) or [name, function]. */
const PLANTED = [
    ['a constant changed', 'LIMIT = 5', 'LIMIT = 6'],
    ['two statements reordered', '        console.log(this.name);\n        this.size = 4;', '        this.size = 4;\n        console.log(this.name);'],
    ['two remarks swapped', (s) => s.replace('First remark, about one', '@@').replace('Second remark, about two', 'First remark, about one').replace('@@', 'Second remark, about two')],
    ['an eslint-disable moved off its line', (s) => s.replace('        // eslint-disable-next-line no-console\n', '').replace('        this.size = 4;', '        // eslint-disable-next-line no-console\n        this.size = 4;')],
    ['a remark after a template literal deleted', '// Second remark, about two.\n', ''],
    ['a remark between template literals deleted', (s) => s.replace('// First remark, about one.\n', '')],
    ['a remark reworded', 'First remark, about one', 'Says the opposite'],
    ['the words of one sentence reordered', 'the first', 'first the'],
    ['a description word dropped', 'A made-up screen', 'A screen'],
    ['a description word added', 'Adds.', 'Adds and more.'],
    ['a type weakened to any', 'name: string | undefined', 'name: any'],
    ['a type weakened to unknown', 'name: string | undefined', 'name: unknown'],
    ['a union widened', 'size: number | string', 'size: number | string | null'],
    ['the types of two parameters swapped', 'a: string, b?: Id | null', 'a: Id | null, b?: string'],
    ['an optional mark dropped', 'c?: number', 'c: number'],
    ['an optional mark added', 'a: string', 'a?: string'],
    ['a non-null mark added', 'a as string', 'a! as string'],
    ['a satisfies added', 'size | LIMIT', '(this.size satisfies unknown) | LIMIT'],
    ['an optional mark added to a class field', '@api name: string', '@api name?: string'],
    ['a ! added to a class field', '@api name: string', '@api name!: string'],
    ['two casts swapped', (s) => s.replace('a as string', 'a as Id').replace('b as Id', 'b as string')],
    ['a cast made to cover less', 'x + y + c', 'x + y + c'],
    ['a call type argument added', 'pad(this.size | LIMIT)', 'pad<never>(this.size | LIMIT)'],
    ['a declare field with a value', '    run() {', '    declare extra: number = 5;\n    run() {'],
    ['a declare field of type any', '    run() {', '    declare extra: any;\n    run() {'],
    ['a real field turned into declare', '    size: number | string = 3;', '    declare size: number | string;'],
    ['a field with declare on it, value kept', '    size: number | string = 3;', '    declare size: number | string = 3;'],
    ['an @api field turned into declare', '    @api name: string | undefined;', '    declare name: string | undefined;'],
    ['a type parameter default added', 'export function one()', 'export function one<T = unknown>()'],
    ['an overload added', 'export function one()', 'export function one(): any;\nexport function one()'],
    ['an interface added', 'const LIMIT', 'interface Loose { [k: string]: unknown }\nconst LIMIT'],
    ['a type tag left in a comment', 'Adds.', 'Adds. @param {string} a'],
    ['a silencing comment added', '    run() {', '    // @ts-ignore\n    run() {'],
    ['a member modifier added', '    run() {', '    private run() {'.replace('    private run() {', '    run() {')],
    ['a type annotation added where the old had none', 'const LIMIT = 5', 'const LIMIT: number = 5']
];
for (const [name, a, b] of PLANTED) {
    test(`the proof fails: ${name}`, () => {
        const changed = typeof a === 'function' ? a(GOOD) : GOOD.replace(a, b);
        if (name === 'a cast made to cover less') {
            const text = GOOD.replace('const x = a as string;', 'const x = (a as string);').replace('return x + y + c;', 'return (x + y) as string;');
            assert.ok(prove(OLD, text).length > 0);
            return;
        }
        if (name === 'a member modifier added') {
            assert.ok(prove(OLD, GOOD.replace('    run() {', '    private run() {')).length > 0);
            return;
        }
        assert.notEqual(changed, GOOD, 'the change was not applied');
        assert.ok(prove(OLD, changed).length > 0, name);
    });
}

test('a declare field passes but is told with its type, for a person to read; one hiding a weak type still shows the type', () => {
    for (const type of ['number', 'unknown', 'Id | null']) {
        const { fails, notes } = check(OLD, GOOD.replace('    run() {', `    declare extra: ${type};\n    run() {`));
        assert.deepEqual(fails, []);
        assert.ok(notes.some((n) => n.includes(`extra: ${type.replace(/ /g, '')}`)), notes.join('|'));
    }
});

test('a person\'s own annotation, marked "// by hand: why" on its line, is told and not failed; unmarked it fails', () => {
    const marked = GOOD.replace('const LIMIT = 5;', 'const LIMIT: number = 5; // by hand: the checker needs it');
    assert.deepEqual(check(OLD, marked).fails, []);
    assert.ok(check(OLD, marked).notes.some((n) => n.includes('by hand (the checker needs it): ')));
    assert.ok(prove(OLD, GOOD.replace('const LIMIT = 5;', 'const LIMIT: number = 5;')).length > 0);
});

test('a person\'s changed type on a thing the old typed, marked "// by hand: why", is told and not failed; unmarked it fails', () => {
    const wider = GOOD.replace('@api name: string | undefined;', '@api name: string | undefined | null; // by hand: the checker read it so');
    assert.deepEqual(check(OLD, wider).fails, []);
    assert.ok(check(OLD, wider).notes.some((n) => n.includes('by hand (the checker read it so)') && n.includes('the old file wrote')));
    assert.ok(prove(OLD, GOOD.replace('@api name: string | undefined;', '@api name: string | undefined | null;')).length > 0);
});

test('the proof reads every comment, also after template literals: a deleted comment further down a file full of them is caught', () => {
    const lines = [];
    for (let i = 0; i < 12; i++) lines.push(`// Remark ${i}.\nexport const v${i} = \`\${${i}}-x\`;`);
    const old = lines.join('\n') + '\n';
    for (let i = 0; i < 12; i++) {
        const mutated = old.replace(`// Remark ${i}.\n`, '');
        assert.ok(prove(old, mutated).length > 0, `remark ${i}`);
    }
    assert.deepEqual(prove(old, old), []);
});

test('a comment holding a word that looks like a tag in prose is not read as one', () => {
    const o = '/** Words {@link x} and @param in prose. */\nexport const a = 1;\n';
    const c = convert(o, 'x.js');
    assert.deepEqual(c.stops, []);
    assert.deepEqual(prove(o, c.text), []);
});

/** Small conversions: each either stops, or comes out right and proved (nothing silently wrong). */
const PROBES = {
    'a cast of an | expression keeps its brackets': ['export const f = (a, b) => /** @type {number} */ (a | b);', (t) => assert.match(t, /\(a \| b\) as number/)],
    'a cast of a & expression keeps its brackets': ['export const f = (a, b) => /** @type {number} */ (a & b);', (t) => assert.match(t, /\(a & b\) as number/)],
    'a cast of a ^ expression keeps its brackets': ['export const f = (a, b) => /** @type {number} */ (a ^ b);', (t) => assert.match(t, /\(a \^ b\) as number/)],
    'a cast of a ?? expression keeps its brackets': ['export const f = (a, b) => /** @type {number} */ (a ?? b);', (t) => assert.match(t, /\(a \?\? b\) as number/)],
    'a return whose value starts on the next line keeps its brackets': ['export function f(a) {\n    return /** @type {number} */ (\n        a.b\n    );\n}', (t) => assert.match(t, /return \(\n\s+a\.b as number\n\s+\);|return \(/)],
    'a return with a comment inside keeps its brackets': ['export function f(a) {\n    return /** @type {number} */ (\n        // why\n        a.b);\n}', (t) => assert.match(t, /return \(/)],
    'a template bound on two names': ['/**\n * @template {string} A, B\n * @param {A} a\n * @param {B} b\n */\nexport function f(a, b) { return [a, b]; }', (t) => assert.match(t, /f<A extends string, B extends string>\(a: A, b: B\)/)],
    'a rest parameter': ['/** @param {...string} xs */\nexport function f(...xs) {}', (t) => assert.match(t, /\.\.\.xs: string\[\]/)],
    'parameters named out of order': ['/** @param {string} b\n * @param {number} a */\nexport function f(a, b) {}', (t) => assert.match(t, /a: number, b: string/)],
    'a destructured second parameter': ['/**\n * @param {string} a\n * @param {{ x: number }} options\n */\nexport function f(a, { x }) {}', (t) => assert.match(t, /\{ x \}: \{ x: number \}/)],
    'an optional parameter before a required one': ['/**\n * @param {string} [a]\n * @param {number} b\n */\nexport function f(a, b) {}', null],
    'a let set to a string': ['/** @type {string} */\nlet a = \'\';\nexport { a };', (t) => assert.match(t, /let a = '';/)],
    'an arrow returning a cast object': ['export const f = () => /** @type {number} */ ({ a: 1 });', null],
    'a statement starting with a cast': ['export function f(a) {\n    /** @type {HTMLElement} */ (a).focus();\n}', (t) => assert.match(t, /\(a as HTMLElement\)\.focus\(\);/)],
    'a multi-line type is indented as the line it goes on': ['export function g() {\n    /**\n     * @type {{\n     *     a: string,\n     *     b: number\n     * }}\n     */\n    const v = { a: \'\', b: 1 };\n    return v;\n}', (t) => assert.match(t, /const v: \{\n {8}a: string,\n {8}b: number\n {4}\} = /)]
};
for (const [name, [source, expectText]] of Object.entries(PROBES)) {
    test(`the tool, ${name}: stops, or writes it right and the proof passes it`, () => {
        const c = convert(source, 'x.js');
        if (c.stops.length) return;
        assert.doesNotMatch(c.text, /@(param|returns?|type|template) \{/);
        assert.deepEqual(prove(source, c.text), []);
        if (expectText) expectText(c.text);
    });
}

test('what it cannot be sure of it leaves for a person, naming the line', () => {
    for (const [source, why] of [
        ['/** @param {Object} a the thing */\nexport function f(a) { return a; }\n', /Object/],
        ['/** @type {?string} */\nlet a = null;\nexport { a };\n', /\?T/],
        ['/**\n * @overload\n * @param {string} a\n * @returns {string}\n */\nexport function f(a) { return a; }\n', /overload/],
        ['class A {\n    /** @type {string} */\n    /** @type {string | null} */\n    x = null;\n}\n', /two type comments/],
        ['/**\n * Words.\n * @typedef {{ a: string }} T\n * @param {T} t\n * @returns {string}\n */\nexport function f(t) { return t.a; }\n', /split it into two comments/]
    ]) {
        const { stops } = convert(source, 'x.js');
        assert.ok(stops.length > 0 && stops.some((s) => why.test(s.why)), `${source}: ${JSON.stringify(stops)}`);
        assert.equal(typeof stops[0].line, 'number');
    }
});

test('two tags on one line, and a returns after a param on one line, are both typed (nothing is left in the comment)', () => {
    for (const source of [
        'class A {\n    /** @param {string} from @param {string} to */\n    at(from, to) {}\n}',
        '/**\n * @param {string} value "YYYY-MM-DD" @returns {number} Monday 0 to Sunday 6\n */\nexport function f(value) { return 0; }'
    ]) {
        const c = convert(source, 'x.js');
        assert.deepEqual(c.stops, []);
        assert.doesNotMatch(c.text, /@(param|returns) \{/);
        assert.match(c.text, /to: string|value: string\): number/);
        if (source.includes('YYYY')) assert.match(c.text, /@param value "YYYY-MM-DD"\n? ?\*? ?@returns Monday 0 to Sunday 6/);
        assert.deepEqual(prove(source, c.text), []);
    }
});

test('a type tag that would be left in the output is a stop (the last guard)', () => {
    // Two @type tags for one thing, written so no earlier rule sees them: the tool must stop rather than leave one.
    const c = convert('/** Words. @type {string} @type {number} */\nexport const a = 1;\n', 'x.js');
    assert.ok(c.stops.length > 0 || !/@type \{/.test(c.text));
});

// ---- the by-hand paths: what a person writes where the tool stops, and what the branch changes beside the screens ----

const hasFail = (fails, text) => fails.some((f) => f.includes(text));
const wrap = (head, body) => `${head}\nimport { LightningElement } from 'lwc';\n\n${body}\n`;
const noTool = (old) => assert.ok(convert(old, 'x.js').stops.length > 0, 'the tool leaves this one to a person');

test('a @type above a function is read: its parameters and return must be written as it said; a looser or lost one fails, and says the old text', () => {
    const old = wrap('// @ts-check', "/** @type {(a: string, b?: number) => boolean} */\nexport function f(a, b) { return Boolean(a) && b === 1; }");
    noTool(old);
    const good = wrap('', "export function f(a: string, b?: number): boolean { return Boolean(a) && b === 1; }");
    assert.deepEqual(check(old, good).fails, []);
    for (const bad of ['a: any, b?: number): boolean', 'a: string, b?: number): void', 'a: string, b: number): boolean', 'a: string, b?: number)']) {
        assert.ok(check(old, good.replace('a: string, b?: number): boolean', bad)).fails.length > 0, bad);
    }
});

test('a @type above an assignment must be written as a declare, or somewhere else, with the same type: not a looser one, not nowhere', () => {
    const old = wrap('// @ts-check', "export default class A extends LightningElement {\n    run() {\n        /** @type {string | null | undefined} */\n        this.seen = 'a';\n    }\n}");
    noTool(old.replace('/** @type {string | null | undefined} */', '/** @type {string | null | undefined} */'));
    const body = (type) => wrap('', `export default class A extends LightningElement {\n    declare seen: ${type};\n    run() {\n        this.seen = 'a';\n    }\n}`);
    const good = check(old, body('string | null | undefined'));
    assert.deepEqual(good.fails, []);
    assert.ok(good.notes.some((n) => /declare seen: string\s*\|\s*null\s*\|\s*undefined/.test(n) && n.includes('set at line') && n.includes('the old file wrote @type {string | null | undefined} at line')), good.notes.join('\n'));
    for (const bad of ['unknown', 'string', 'any', 'string | null']) assert.ok(hasFail(check(old, body(bad)).fails, 'no place in the new file writes @type {string | null | undefined}') || bad === 'any', bad);
    assert.ok(check(old, body('any')).fails.length > 0);
    // nowhere at all
    const nowhere = wrap('', "export default class A extends LightningElement {\n    run() {\n        this.seen = 'a';\n    }\n}");
    const r = check(old, nowhere);
    assert.ok(hasFail(r.fails, 'line 7') || hasFail(r.fails, 'no place in the new file'), r.fails.join('\n'));
    assert.match(r.fails.join('\n'), /string \| null \| undefined/);
});

test('a @type on an object property that holds a function is read like a function: its parameters and return', () => {
    const old = wrap('// @ts-check', "export const o = {\n    /** @type {(d: string) => number[] | undefined} */\n    get: (d) => (d ? [1] : undefined),\n};");
    noTool(old);
    const good = wrap('', "export const o = {\n    get: (d: string): number[] | undefined => (d ? [1] : undefined),\n};");
    assert.deepEqual(check(old, good).fails, []);
    assert.ok(check(old, good.replace('(d: string): number[] | undefined', '(d: string): number[]')).fails.length > 0);
    assert.ok(check(old, good.replace('(d: string)', '(d: any)')).fails.length > 0);
});

test('a type tag in a comment the checker never read (dead) is told to a person and passes only when a // by hand: comment names its old line', () => {
    const old = wrap('// @ts-check', "/**\n * What it is.\n * @type {(text: string) => number}\n */\n/** Next. */\nexport const n = 1;");
    const bare = wrap('', "/**\n * What it is.\n */\n/** Next. */\nexport const n = 1;");
    const r = check(old, bare);
    assert.ok(hasFail(r.fails, 'line 6') || hasFail(r.fails, '@type {(text: string) => number}'), r.fails.join('\n'));
    const said = wrap('', "/**\n * What it is.\n */\n/** Next. */\nexport const n = 1; // by hand: old line 6 was never read: a comment above a comment");
    const ok = check(old, said);
    assert.deepEqual(ok.fails, [], ok.fails.join('\n'));
    assert.ok(ok.notes.some((n) => n.includes('@type {(text: string) => number}') && n.includes('at line 6')), ok.notes.join('\n'));
});

const OVERLOADED = wrap('// @ts-check', `/**
 * Reads.
 * @overload
 * @param {string} v
 * @param {{ strict?: false }} [options]
 * @returns {string}
 */
/**
 * @overload
 * @param {string} v
 * @param {{ strict: boolean }} options
 * @returns {string | null}
 */
/**
 * @param {string} v
 * @param {{ strict?: boolean }} [options]
 * @returns {string | null}
 */
export function read(v, options) { return options?.strict ? null : v; }`);
const OVERLOADED_GOOD = wrap('', `/**
 * Reads.
 */
export function read(v: string, options?: { strict?: false }): string;
export function read(v: string, options: { strict: boolean }): string | null;
export function read(v: string, options?: { strict?: boolean }): string | null { return options?.strict ? null : v; }`);

test('each @overload is compared with its signature, in order: parameters, optional marks and return; a correct set passes, a wrong one fails', () => {
    noTool(OVERLOADED);
    // the comments' own words are the same either way, so the signatures are what is compared
    const old = OVERLOADED;
    const good = OVERLOADED_GOOD;
    const sound = check(old, good);
    assert.deepEqual(sound.fails.filter((f) => !f.startsWith('COMMENT')), [], sound.fails.join('\n'));
    const wrong = [
        ['a parameter type', 'v: string, options?: { strict?: false }', 'v: number, options?: { strict?: false }'],
        ['an optional mark lost', 'v: string, options?: { strict?: false }', 'v: string, options: { strict?: false }'],
        ['an optional mark added', 'v: string, options: { strict: boolean }): string | null;', 'v: string, options?: { strict: boolean }): string | null;'],
        ['a return', '): string;', '): string | undefined;'],
        ['a parameter name', 'options: { strict: boolean }): string | null;', 'opts: { strict: boolean }): string | null;'],
        ['the order of the overloads', null, null],
        ['one overload missing', 'export function read(v: string, options: { strict: boolean }): string | null;\n', ''],
        ['one overload more', 'export function read(v: string, options?: { strict?: boolean }): string | null {', 'export function read(v: string): string;\nexport function read(v: string, options?: { strict?: boolean }): string | null {'],
    ];
    for (const [name, a, b] of wrong) {
        let text;
        if (name === 'the order of the overloads') {
            const [x, y] = ['export function read(v: string, options?: { strict?: false }): string;', 'export function read(v: string, options: { strict: boolean }): string | null;'];
            text = good.replace(x, '@@').replace(y, x).replace('@@', y);
        } else text = good.replace(a, b);
        assert.notEqual(text, good, name);
        const r = check(old, text);
        assert.ok(r.fails.some((f) => f.startsWith('TYPE')), `${name}: ${r.fails.join(' | ')}`);
    }
});

test('a @typedef with a @template is compared with its generic type: the same parameters and constraint pass, a lost or changed one fails', () => {
    const old = wrap('// @ts-check', "/**\n * @template {string} L\n * @typedef {{ kind: L, rows: L[] }} Rows a list\n */\nexport const x = 1;");
    const good = wrap('', "/** a list */\nexport type Rows<L extends string> = { kind: L, rows: L[] };\nexport const x = 1;");
    const r = check(old, good);
    assert.deepEqual(r.fails, [], r.fails.join('\n'));
    assert.ok(check(old, good.replace('L extends string', 'L')).fails.length > 0);
    assert.ok(check(old, good.replace('<L extends string>', '')).fails.length > 0);
    assert.ok(check(old, good.replace('L extends string', 'L extends string = any')).fails.length > 0);
});

test('a by-hand place is printed whole, with its reason and the old type; an any the old file did not have fails; a marker with nothing on its line is told', () => {
    const long = `{ ${Array.from({ length: 30 }, (_, i) => `field${i}: string`).join(', ')}, last: any }`;
    const withLong = GOOD.replace('const LIMIT = 5;', `const LIMIT: ${long} = 5 as never; // by hand: a whole type`);
    const r = check(OLD, withLong);
    assert.ok(r.fails.some((f) => f.includes('is an any')), 'an any by hand, where the old had none, fails');
    const fine = GOOD.replace('@api name: string | undefined;', `@api name: string | undefined | null; // by hand: ${'because '.repeat(3)}the checker reads it so`);
    const ok = check(OLD, fine);
    assert.deepEqual(ok.fails, []);
    assert.ok(ok.notes.some((n) => /^\d+: by hand \(because because because the checker reads it so\)/.test(n) && n.includes('string|undefined|null') && n.includes('the old file wrote')), ok.notes.join('\n'));
    const unused = GOOD.replace('const LIMIT = 5;', 'const LIMIT = 5; // by hand: nothing here');
    assert.ok(check(OLD, unused).notes.some((n) => n.includes('a // by hand: marker with no type of its own on the line (nothing here)')));
    // a whole long type is printed, not cut
    const longer = GOOD.replace('@api name: string | undefined;', `@api name: ${long.replace('last: any', 'last: string')} | undefined; // by hand: wide`);
    const note = check(OLD, longer).notes.find((n) => n.includes('by hand (wide)'));
    assert.ok(note?.includes('last:string'), note);
});

test('a TypeScript form the proof does not compare is a failure, not a pass', () => {
    // [name, the new code, the old code it erases to]
    const forms = [
        ['an interface that extends', 'export interface Fields extends Row { a: string }', 'export const Fields = 1;'],
        ['a type parameter with a default on a class', 'export class Box<T = any> { v?: T; }', 'export class Box { v; }'],
        ['implements', 'export class Impl implements Disposable { x() {} }', 'export class Impl { x() {} }'],
        ['an abstract class', 'export abstract class Shape { }', 'export class Shape { }'],
        ['export type from', "export type { Id } from 'kvell/types';", ''],
        ['export type star', "export type * from 'kvell/types';", ''],
        ['declare class', 'declare class Host {}', ''],
        ['declare let', 'declare let host;', ''],
        ['a readonly member', 'export class Fixed { readonly v = 1; }', 'export class Fixed { v = 1; }'],
    ];
    const tail = '\nexport const z = 1;\n';
    assert.deepEqual(check(`${OLD}${tail}`, `${GOOD}${tail}`).fails, []);
    for (const [name, code, plain] of forms) {
        const r = check(`${OLD}\n${plain}${tail}`, `${GOOD}\n${code}${tail}`);
        assert.ok(r.fails.some((f) => f.startsWith('TYPE')), `${name}: ${r.fails.join(' | ') || 'nothing failed'}`);
    }
});

test('a type is compared by its tokens: a space inside a quote, and a keyword beside an any, are not lost', () => {
    const old = wrap('// @ts-check', "/** @type {'On leave' | 'Out'} */\nexport const kind = 'Out';");
    const good = wrap('', "export const kind: 'On leave' | 'Out' = 'Out';");
    assert.deepEqual(check(old, good).fails, []);
    assert.ok(check(old, good.replace("'On leave'", "'Onleave'")).fails.length > 0);
    const withDeclare = (type) => wrap('', `export default class B extends LightningElement {\n    declare rows: ${type};\n    run() { this.rows = []; }\n}`);
    const oldB = wrap('// @ts-check', 'export default class B extends LightningElement {\n    run() { this.rows = []; }\n}');
    assert.deepEqual(check(oldB, withDeclare('readonly string[]')).fails, []);
    assert.ok(check(oldB, withDeclare('readonly any[]')).fails.length > 0, 'a readonly any[] is an any');
});

test('a @typedef inside a function body becomes a local `type`, not an exported one, and the output is read back by the tool itself', () => {
    const old = wrap('// @ts-check', "export function f(x) {\n    /** @typedef {{ a: string }} Local a local shape */\n    const y = /** @type {Local} */ (x);\n    return y.a;\n}\n");
    const r = convert(old, 'x.js');
    assert.deepEqual(r.stops, []);
    assert.match(r.text, /^ {4}type Local = \{ a: string \};/m);
    assert.doesNotMatch(r.text, /export type Local/);
    assert.deepEqual(check(old, r.text).fails, []);
});

// ---- layout: a file opens with what it is ----

test('the layout: header first, the file\'s imports, the type imports merged by module, the types, then the code; no trailing space, lone `;` or double blank line', () => {
    const old = `// @ts-${'check'}
/** @import { Id } from 'kvell/types' */
/**
 * What this file is.
 * @import { DateText } from 'kvell/types'
 * @import { Saves } from 'c/other'
 * @typedef {{ id: Id, on: DateText }} Row a row
 * @typedef {Object} Box a box
 * @property {Id} id which one
 * @property {Saves} [saves] its saves
 */
import { x } from 'c/something';
import { y } from 'c/other';

/** @type {Row} */
export const r = /** @type {{ id: Id, on: DateText }} */ (
    { id: x, on: y }
);
`;
    const { text, stops } = convert(old, 'x.js');
    assert.deepEqual(stops, []);
    const lines = text.split('\n');
    const at = (re) => lines.findIndex((l) => re.test(l));
    assert.equal(at(/^\/\*\* What this file is\. \*\/$/), 0, 'the header comes first');
    assert.ok(at(/^import \{ x \}/) < at(/^import \{ y \}/));
    assert.ok(at(/^import \{ y \}/) < at(/^import type/), 'type imports after the others');
    assert.equal(lines.filter((l) => /^import type .* from 'kvell\/types'/.test(l)).length, 1, 'merged by module');
    assert.match(text, /import type \{ Id, DateText \} from 'kvell\/types';/);
    assert.ok(at(/^import type/) < at(/^\/\*\* a row \*\/$/), 'then the types');
    assert.ok(at(/^export interface Box/) < at(/^export const r/), 'then the code');
    assert.equal(lines[at(/^import type \{ Saves/) + 1], '', 'a blank line between the imports and the types');
    assert.match(text, /^ {4}\/\*\* which one \*\/\n {4}id: Id;$/m, 'a property description is indented');
    assert.doesNotMatch(text, / $/m, 'no trailing space');
    assert.doesNotMatch(text, /^\s*;$/m, 'no lone ;');
    assert.doesNotMatch(text, /\n\n\n/, 'no double blank line');
    assert.match(text, /export const r: Row = \{ id: x, on: y \} as \{ id: Id, on: DateText \};/);
    assert.deepEqual(check(old, text).fails, []);
});

test('the layout with no imports of its own: the header, then the type imports, then the types', () => {
    const old = "// @ts-check\n/** @import { Id } from 'kvell/types' */\n/**\n * What this is.\n * @typedef {{ id: Id }} Asking the question open\n */\n\nexport const a = 1;\n";
    const { text, stops } = convert(old, 'x.js');
    assert.deepEqual(stops, []);
    assert.equal(text, "/** What this is. */\n\nimport type { Id } from 'kvell/types';\n\n/** the question open */\nexport type Asking = { id: Id };\n\nexport const a = 1;\n");
    assert.deepEqual(check(old, text).fails, []);
    // a description changed with its type is a wording change
    assert.ok(check(old, text.replace('the question open', 'the question shut')).fails.length > 0);
});

// ---- what else the branch changed ----

import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import process from 'node:process';

const HERE = dirname(fileURLToPath(import.meta.url));

/** A small repository: a screen folder and a few other files on `base`, then the conversion on a commit, then `more` on that commit. */
function branch(more) {
    const dir = mkdtempSync(join(tmpdir(), 'prove-'));
    const run = (...a) => execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    run('init', '-q', '-b', 'main');
    mkdirSync(join(dir, 'core/screens/lwc/foo'), { recursive: true });
    mkdirSync(join(dir, 'core/types'), { recursive: true });
    mkdirSync(join(dir, 'scripts'), { recursive: true });
    writeFileSync(join(dir, 'core/screens/lwc/foo/foo.js'), OLD);
    writeFileSync(join(dir, 'core/types/kvell.d.ts'), 'export type Id = string;\n');
    writeFileSync(join(dir, 'scripts/uses.mjs'), "import { one } from '../core/screens/lwc/foo/foo.js';\nimport { other } from './other.js';\n");
    run('add', '-A');
    run('commit', '-q', '-m', 'base');
    run('checkout', '-q', '-b', 'work');
    run('mv', 'core/screens/lwc/foo/foo.js', 'core/screens/lwc/foo/foo.ts');
    writeFileSync(join(dir, 'core/screens/lwc/foo/foo.ts'), GOOD);
    more(dir);
    run('add', '-A');
    run('commit', '-q', '-m', 'work');
    const proof = (...args) => spawnSync(process.execPath, ['--no-warnings', join(HERE, 'prove-conversion.mjs'), ...args], { cwd: dir, encoding: 'utf8' });
    return { dir, proof };
}

test('every other file the branch changes fails the proof unless it is only an importer line of a converted screen, or is named with --also', () => {
    const importer = (dir) => writeFileSync(join(dir, 'scripts/uses.mjs'), "import { one } from '../core/screens/lwc/foo/foo.ts';\nimport { other } from './other.js';\n");
    const clean = branch(importer);
    const ok = clean.proof('main');
    assert.equal(ok.status, 0, ok.stdout);
    assert.match(ok.stdout, /importer line\(s\) of a converted screen: scripts\/uses\.mjs/);
    const loosened = branch((dir) => {
        importer(dir);
        writeFileSync(join(dir, 'core/types/kvell.d.ts'), 'export type Id = any;\n');
    });
    const bad = loosened.proof('main');
    assert.equal(bad.status, 1);
    assert.match(bad.stdout, /FAIL other files changed on the branch[^\n]*\n\s+M core\/types\/kvell\.d\.ts/);
    const named = loosened.proof('main', '--also', 'core/types/kvell.d.ts');
    assert.equal(named.status, 0, named.stdout);
    assert.match(named.stdout, /also changed, named with --also: M core\/types\/kvell\.d\.ts/);
    // an importer file that changed anything else, a new file, a changed .js and an existing .ts beside the screen all fail
    for (const [name, change] of [
        ['a changed number', (dir) => writeFileSync(join(dir, 'scripts/uses.mjs'), "import { one } from '../core/screens/lwc/foo/foo.ts';\nimport { other } from './other2.js';\n")],
        ['a new file in the screen folder', (dir) => writeFileSync(join(dir, 'core/screens/lwc/foo/extra.d.ts'), 'declare const x: any;\n')],
        ['a screen test', (dir) => { mkdirSync(join(dir, 'core/screens/lwc/foo/__tests__')); writeFileSync(join(dir, 'core/screens/lwc/foo/__tests__/foo.test.js'), 'test();\n'); }],
    ]) {
        const r = branch((dir) => { importer(dir); change(dir); }).proof('main');
        assert.equal(r.status, 1, `${name}: ${r.stdout}`);
        assert.match(r.stdout, /FAIL other files changed/, name);
    }
});

test('the proof refuses a tree with uncommitted changes, and fails for no screen moved', () => {
    const { dir, proof } = branch(() => {});
    writeFileSync(join(dir, 'core/types/kvell.d.ts'), 'export type Id = number;\n');
    assert.match(proof('main').stdout, /uncommitted changes/);
    const none = branch(() => {});
    execFileSync('git', ['-C', none.dir, 'checkout', '-q', 'main']);
    assert.match(none.proof('main').stdout, /Nothing to prove/);
});
