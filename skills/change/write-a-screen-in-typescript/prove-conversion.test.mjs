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
