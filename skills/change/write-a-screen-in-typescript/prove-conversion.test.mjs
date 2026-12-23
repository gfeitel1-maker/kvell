// The conversion tool and its proof, on small made-up screens. Run: node --no-warnings --test skills/change/write-a-screen-in-typescript/prove-conversion.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { convert } from './jsdoc-to-ts.mjs';
import { prove } from './prove-conversion.mjs';

const OLD = `// @ts-check
/** @import { Id } from 'kvell/types' */
import { LightningElement, api } from 'lwc';

/**
 * A made-up list of rooms. It only shows what it is handed.
 *
 * Types: written as comments the TypeScript checker reads (\`npm run types\`), from core/types/kvell.d.ts.
 * @typedef {{ id: Id, name: string, open?: boolean }} Room
 */
export default class Rooms extends LightningElement {
    /** @type {Room[] | undefined} */
    @api rooms;
    /** @type {number} */
    count = 0;

    /**
     * Names of the open rooms, in order.
     * @param {string} [prefix] what each name starts with
     * @param {...number} skip positions left out
     * @returns {string[]} the names
     */
    names(prefix = '', ...skip) {
        const list = /** @type {Room[]} */ (this.rooms ?? []);
        return list.filter((r, i) => r.open && !skip.includes(i)).map((r) => prefix + r.name);
    }
}
`;

test('a screen with each kind of type comment converts, and the proof passes it', () => {
    const { text, stops } = convert(OLD, 'rooms.js');
    assert.deepEqual(stops, []);
    assert.match(text, /import type \{ Id \} from 'kvell\/types';/);
    assert.match(text, /export type Room = \{ id: Id, name: string, open\?: boolean \};/);
    assert.match(text, /@api rooms: Room\[\] \| undefined;/);
    assert.match(text, /names\(prefix: string = '', \.\.\.skip: number\[\]\): string\[\]/);
    assert.match(text, /\(this\.rooms \?\? \[\]\) as Room\[\]/);
    assert.match(text, /@param prefix what each name starts with/);
    assert.doesNotMatch(text, /ts-check/);
    assert.deepEqual(prove(OLD, text), []);
});

test('the proof fails when a word of a comment is dropped, reworded or added', () => {
    const { text } = convert(OLD, 'rooms.js');
    for (const [from, to] of [['what each name starts with', 'what each starts with'], ['in order', 'in sorted order'], ['It only shows what it is handed.', 'It only shows what it is handed']]) {
        const changed = text.replace(from, to);
        assert.notEqual(changed, text);
        const fails = prove(OLD, changed);
        assert.ok(from === 'It only shows what it is handed.' ? fails.length === 0 : fails.some((f) => f.startsWith('comment words')), `${from}: ${fails}`);
    }
    assert.ok(prove(OLD, text.replace(' * Names of the open rooms, in order.\n', '')).some((f) => f.startsWith('comment words')));
});

test('the proof fails when the code, a type, or the checker\'s strictness changes', () => {
    const { text } = convert(OLD, 'rooms.js');
    assert.ok(prove(OLD, text.replace('prefix + r.name', 'r.name + prefix')).some((f) => /code differs/.test(f)));
    assert.ok(prove(OLD, text.replace('string[] {', 'string[] | null {')).some((f) => f.startsWith('types')));
    assert.ok(prove(OLD, text.replace('count = 0', 'count: any = 0')).some((f) => /new `any`|types/.test(f)));
    assert.ok(prove(OLD, `// @ts-ignore\n${text}`).some((f) => /silencing/.test(f)));
});

test('what it cannot be sure of it leaves for a person, naming the line', () => {
    for (const [source, why] of [
        ['/** @param {Object} a the thing */\nexport function f(a) { return a; }\n', /Object/],
        ['/** @type {?string} */\nlet a = null;\nexport { a };\n', /\?T/],
        ['/**\n * @overload\n * @param {string} a\n * @returns {string}\n */\nexport function f(a) { return a; }\n', /overload/]
    ]) {
        const { stops } = convert(source, 'x.js');
        assert.ok(stops.length > 0 && stops.some((s) => why.test(s.why)), `${source}: ${JSON.stringify(stops)}`);
        assert.equal(typeof stops[0].line, 'number');
    }
});
