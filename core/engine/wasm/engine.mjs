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
 * CoverRefused with its `kind`, Error for a day the rules can't plan, TypeError for records not shaped
 * as docs/data.md says.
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

/** Starts the rules from the WebAssembly build's bytes. */
export async function startEngine(bytes) {
    const decoder = new TextDecoder();
    const encoder = new TextEncoder();
    let memory = null;
    const read = (ptr, len) => decoder.decode(new Uint8Array(memory.buffer, ptr, len));
    const { instance } = await WebAssembly.instantiate(bytes, {
        env: {
            kvell_compare_names: (a, aLen, b, bLen) => NAMES.compare(read(a, aLen), read(b, bLen)),
            kvell_compare_text: (a, aLen, b, bLen) => read(a, aLen).localeCompare(read(b, bLen))
        }
    });
    const x = instance.exports;
    memory = x.memory;
    // Writes text into the rules' memory for one call, then gives the room back.
    const withText = (text, use) => {
        const bytes = encoder.encode(text);
        const ptr = x.kvell_alloc(bytes.length);
        new Uint8Array(memory.buffer, ptr, bytes.length).set(bytes);
        try {
            return use(ptr, bytes.length);
        } finally {
            x.kvell_free(ptr, bytes.length);
        }
    };
    const result = () => read(x.kvell_result_ptr(), x.kvell_result_len());
    return Object.freeze({
        /** Copies a center's records across once; answers the token standing for them. */
        hold(data) {
            const id = withText(encode(data), (p, n) => x.kvell_hold(p, n));
            if (!id) throw new Error('The rules could not read the records.');
            return Object.freeze({ $held: id });
        },
        /** Lets go of records `hold` copied across. */
        release(token) {
            x.kvell_release(token.$held);
        },
        /** How many data sets are held. */
        heldCount() {
            return x.kvell_held_count();
        },
        /** Asks the rules one question, as the rules in JavaScript are asked. */
        ask(question, ...args) {
            const status = withText(question, (q, qn) => withText(encode(args), (a, an) => x.kvell_ask(q, qn, a, an)));
            const text = result();
            if (status === 0) return decode(JSON.parse(text));
            if (status === 1) {
                const { name, kind } = JSON.parse(text);
                const error = name === 'TypeError' ? new TypeError(`${question}: ${name}`) : new Error(kind ? `Refused: ${kind}` : `${question}: ${name}`);
                error.name = name;
                if (kind !== null) error.kind = kind;
                throw error;
            }
            throw new Error(`The rules could not read the question: ${text}`);
        }
    });
}
