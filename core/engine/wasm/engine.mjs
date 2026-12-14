/**
 * The page's side of Kvell's rules built as WebAssembly (core/engine/wasm/src/lib.rs): starts the rules
 * from the build's bytes, and asks them questions as the rules in JavaScript are asked, by their names
 * (scripts/coverCases/questions.js), with the same values back.
 *
 *   const engine = await startEngine(bytes);
 *   const records = engine.hold(data);          // copied across once
 *   engine.ask('planDay', records, '2026-12-08'); // the day planned
 *   engine.release(records);                    // when the records are replaced
 *
 * Values cross as text in the case files' encoding (core/engine/rules/cases/README.md), so a missing
 * field, NaN or Infinity crosses unchanged. A center's records are copied across once with `hold`, which
 * answers a token standing for them; a question given the token copies only its own other arguments.
 * The records stay until `release`: whoever holds a token lets it go when the records it stands for
 * are replaced (a data set is never changed in place).
 *
 * A question the rules throw on throws here too, as the rules in JavaScript throw: an Error named
 * CoverRefused with its `kind`, Error for a day the rules can't plan (with the same words a person
 * reads), TypeError for records not shaped as docs/data.md says.
 *
 * A token works only with the engine that gave it, until it is released; any other is refused. If the
 * WebAssembly itself fails during a call (a trap, or the stack running out inside it), its memory can't be
 * trusted any more: the engine refuses every later call, and the page starts a new one. Anything else that
 * goes wrong (records the page can't write as JSON, such as a loop or a BigInt; a throw from the page's own
 * name order) is refused for that call alone, and the engine goes on. A throw from the name order leaves
 * that one question's memory in the WebAssembly unfreed (the rules never got to give it back): harmless
 * now and then, but nothing should count on it as a normal way out.
 *
 * Names are put in order by the page's own language support (R35), as they always were: the same
 * collator the rules in JavaScript use, and text's own `localeCompare`.
 */
const NAMES = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

/** A value written the case files' way: nothing is lost. */
export function encode(value) {
    return JSON.stringify(value === undefined ? '$undefined' : value, (k, v) => (v === undefined ? '$undefined' : typeof v === 'number' && !Number.isFinite(v) ? { $number: String(v) } : v));
}

/** A value read back the case files' way. */
export function decode(x) {
    if (x === '$undefined') return undefined;
    if (x === null || typeof x !== 'object') return x;
    if (typeof x.$number === 'string') return Number(x.$number);
    return Array.isArray(x) ? x.map(decode) : Object.fromEntries(Object.entries(x).map(([k, v]) => [k, decode(v)]));
}

/** Marks a token; only the engine that gave it knows which records it stands for. */
const TOKEN = Symbol('kvell held records');

/** Starts the rules from the WebAssembly build's bytes. */
export async function startEngine(bytes) {
    const decoder = new TextDecoder();
    const encoder = new TextEncoder();
    let memory = null;
    let broken = null;
    const tokens = new WeakMap(); // token -> the number the WebAssembly keeps the records by
    const read = (ptr, len) => decoder.decode(new Uint8Array(memory.buffer, ptr, len));
    const { instance } = await WebAssembly.instantiate(bytes, {
        env: {
            kvell_compare_names: (a, aLen, b, bLen) => NAMES.compare(read(a, aLen), read(b, bLen)),
            kvell_compare_text: (a, aLen, b, bLen) => read(a, aLen).localeCompare(read(b, bLen))
        }
    });
    const x = instance.exports;
    memory = x.memory;
    // Every call into the WebAssembly. A trap, or the stack running out inside it, leaves its memory
    // unknown, so the engine stops for good; anything else is that call's own and is passed on.
    const call = (run) => {
        if (broken) throw new Error(`The rules stopped working (${broken}); start them again.`);
        try {
            return run();
        } catch (e) {
            if (!(e instanceof WebAssembly.RuntimeError || e instanceof RangeError)) throw e;
            broken = e.message;
            throw new Error(`The rules stopped working (${broken}); start them again.`, { cause: e });
        }
    };
    // Writes text into the rules' memory for one call, then gives the room back.
    const withText = (text, use) => {
        const bytes = encoder.encode(text);
        const ptr = x.kvell_alloc(bytes.length);
        if (!ptr) throw new Error('The rules had no room for the text.');
        new Uint8Array(memory.buffer, ptr, bytes.length).set(bytes);
        try {
            return use(ptr, bytes.length);
        } finally {
            x.kvell_free(ptr, bytes.length);
        }
    };
    const result = () => read(x.kvell_result_ptr(), x.kvell_result_len());
    const heldBy = (token) => {
        const id = token && typeof token === 'object' ? tokens.get(token) : undefined;
        if (id === undefined) throw new Error('These records are not held by these rules (released, or held by other rules).');
        return id;
    };
    return Object.freeze({
        /** Copies a center's records across once; answers the token standing for them. */
        hold(data) {
            const text = encode(data); // outside call(): records the page can't write are the page's to fix
            const id = call(() => withText(text, (p, n) => x.kvell_hold(p, n)));
            if (!id) throw new Error('The rules could not read the records.');
            const token = Object.freeze({ [TOKEN]: true });
            tokens.set(token, id);
            return token;
        },
        /** Lets go of records `hold` copied across; the token is refused from then on. */
        release(token) {
            const id = heldBy(token);
            tokens.delete(token);
            call(() => x.kvell_release(id));
        },
        /** How many data sets are held. */
        heldCount() {
            return call(() => x.kvell_held_count());
        },
        /** Asks the rules one question, as the rules in JavaScript are asked. */
        ask(question, ...args) {
            const sent = args.map((a) => {
                if (a && typeof a === 'object' && (TOKEN in a || Object.hasOwn(a, '$held'))) return { $held: heldBy(a) };
                return a;
            });
            const written = encode(sent); // outside call(), as in hold
            const [status, text] = call(() => {
                const status = withText(String(question), (q, qn) => withText(written, (a, an) => x.kvell_ask(q, qn, a, an)));
                return [status, result()];
            });
            if (status === 0) return decode(JSON.parse(text));
            if (status === 1) {
                const { name, kind, message } = JSON.parse(text);
                const error = name === 'TypeError' ? new TypeError(`${question}: ${message}`) : new Error(message);
                error.name = name;
                if (kind !== null) error.kind = kind;
                throw error;
            }
            throw new Error(`The rules could not read the question: ${text}`);
        }
    });
}
