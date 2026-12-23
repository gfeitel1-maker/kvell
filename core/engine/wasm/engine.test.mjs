/**
 * The page's side of the rules built as WebAssembly (core/screens/lwc/kvellEngine/kvellEngine.js): its tokens, its refusals, and what it
 * does when the WebAssembly fails. Needs the release build:
 *
 *   (cd core/engine && cargo build -p kvell-engine-wasm --release --target wasm32-unknown-unknown)
 *   node --test core/engine/wasm/engine.test.mjs
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { startEngine } from '../../screens/lwc/kvellEngine/kvellEngine.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const BUILD = fs.readFileSync(path.join(here, '../target/wasm32-unknown-unknown/release/kvell_engine_wasm.wasm'));
const CENTER = { center: { openTime: '07:00', closeTime: '18:00' }, rooms: [{ id: 'r1', name: 'Room 1' }], teachers: [{ id: 't1', name: 'Ana Example' }] };

/**
 * A stand-in for the build with the same exports, each doing one fixed thing (written out byte by byte, so
 * no tool is needed): `alloc` gives `room`, and `ask` stops with a trap, as a fault in the rules would.
 */
function standIn(room) {
    const leb = (n) => {
        const out = [];
        do {
            let b = n & 0x7f;
            n >>= 7;
            if ((n !== 0 || b & 0x40) && n !== -1) b |= 0x80;
            out.push(b);
        } while (out[out.length - 1] & 0x80);
        return out;
    };
    const vec = (items) => [...leb(items.length), ...items.flat()];
    const section = (id, body) => [id, ...leb(body.length), ...body];
    const name = (s) => vec([...Buffer.from(s)].map((b) => [b]));
    const I32 = 0x7f;
    const types = [[[I32], [I32]], [[I32, I32], []], [[I32, I32], [I32]], [[I32], []], [[I32, I32, I32, I32], [I32]], [[], [I32]]];
    const constant = (n) => [0x41, ...leb(n)];
    const fns = [
        ['kvell_alloc', 0, constant(room)],
        ['kvell_free', 1, []],
        ['kvell_hold', 2, constant(1)],
        ['kvell_release', 3, []],
        ['kvell_ask', 4, [0x00]], // unreachable
        ['kvell_result_ptr', 5, constant(0)],
        ['kvell_result_len', 5, constant(0)],
        ['kvell_held_count', 5, constant(0)]
    ];
    return new Uint8Array([
        0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00,
        ...section(1, vec(types.map(([p, r]) => [0x60, ...vec(p.map((t) => [t])), ...vec(r.map((t) => [t]))]))),
        ...section(3, vec(fns.map(([, t]) => [t]))),
        ...section(5, vec([[0x00, 0x01]])),
        ...section(7, vec([[...name('memory'), 0x02, 0x00], ...fns.map(([n], i) => [...name(n), 0x00, ...leb(i)])])),
        ...section(10, vec(fns.map(([, , code]) => {
            const body = [0x00, ...code, 0x0b]; // no locals, the code, end
            return [...leb(body.length), ...body];
        })))
    ]);
}

test('a token works with the engine that gave it, until it is released', async () => {
    const one = await startEngine(BUILD);
    const two = await startEngine(BUILD);
    const held = one.hold(CENTER);
    assert.equal(one.ask('planDay', held, '2026-12-07').closed, false);
    assert.throws(() => two.ask('planDay', held, '2026-12-07'), /not held by these rules/);
    assert.throws(() => one.ask('planDay', { $held: 1 }, '2026-12-07'), /not held by these rules/);
    one.release(held);
    assert.equal(one.heldCount(), 0);
    assert.throws(() => one.ask('planDay', held, '2026-12-07'), /not held by these rules/);
    assert.throws(() => one.release(held), /not held by these rules/);
});

test('an Error a person reads keeps its words, as the rules in JavaScript give them', async () => {
    const engine = await startEngine(BUILD);
    assert.throws(() => engine.ask('planDay', CENTER, undefined), { name: 'Error', message: 'Not a date: undefined' });
    assert.throws(() => engine.ask('coverOptions', CENTER, '2026-12-07', 'r9', '09:00', '10:00'), { name: 'CoverRefused', kind: 'noSuchRoom', message: 'Refused: noSuchRoom' });
    assert.throws(() => engine.ask('planDay', null, '2026-12-07'), { name: 'TypeError' });
});

test('records nested too deep are refused cleanly, and the engine goes on', async () => {
    const engine = await startEngine(BUILD);
    let deep = [];
    for (let i = 0; i < 100; i++) deep = [deep];
    assert.throws(() => engine.hold({ ...CENTER, rooms: deep }), /could not read the records/);
    assert.throws(() => engine.ask('planDay', { ...CENTER, rooms: deep }, '2026-12-07'), /nested too deep/);
    assert.equal(engine.ask('planDay', CENTER, '2026-12-07').closed, false);
});

test('records the page cannot write are refused for that call alone, and the engine goes on', async () => {
    const engine = await startEngine(BUILD);
    const loop = { ...CENTER };
    loop.self = loop;
    assert.throws(() => engine.hold(loop), TypeError);
    assert.throws(() => engine.ask('planDay', { ...CENTER, big: 1n }, '2026-12-07'), TypeError);
    assert.throws(() => engine.ask('planDay', loop, '2026-12-07'), TypeError);
    assert.equal(engine.ask('planDay', CENTER, '2026-12-07').closed, false);
    const held = engine.hold(CENTER);
    assert.equal(engine.heldCount(), 1);
    engine.release(held);
});

test('a Date crosses as its ISO text, and a hole in a list as null (deliberate differences)', async () => {
    // core/engine/rules/cases/README.md: JavaScript names the Date in local words ("Not a date: Mon Dec 07
    // 2026 …"), and skips a hole where Rust, which is given null for it, refuses.
    const engine = await startEngine(BUILD);
    assert.throws(() => engine.ask('whyClosed', {}, new Date('2026-12-07T00:00:00Z')), { name: 'Error', message: 'Not a date: 2026-12-07T00:00:00.000Z' });
    // eslint-disable-next-line no-sparse-arrays
    assert.throws(() => engine.ask('specialDaysOn', [, { date: '2026-12-07' }], '2026-12-07'), TypeError);
});

test('after the WebAssembly fails, every later call is refused', async () => {
    const engine = await startEngine(standIn(16));
    assert.throws(() => engine.ask('planDay', CENTER, '2026-12-07'), /stopped working/);
    assert.throws(() => engine.ask('planDay', CENTER, '2026-12-07'), /stopped working/);
    assert.throws(() => engine.heldCount(), /stopped working/);
});

test('no room for the text is refused', async () => {
    const engine = await startEngine(standIn(0));
    assert.throws(() => engine.hold(CENTER), /no room/);
});
