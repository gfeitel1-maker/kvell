import type { Engine, HeldToken, Records } from 'kvell/types';
/** what the rules' build exports (core/engine/wasm/src/lib.rs) */
export interface RulesExports {
    memory: WebAssembly.Memory;
    kvell_alloc: (len: number) => number;
    kvell_free: (ptr: number, len: number) => void;
    kvell_hold: (ptr: number, len: number) => number;
    kvell_release: (id: number) => void;
    kvell_held_count: () => number;
    kvell_ask: (q: number, qLen: number, a: number, aLen: number) => number;
    kvell_result_ptr: () => number;
    kvell_result_len: () => number;
}

/** text read out of the rules' memory */
export type Read = (ptr: number, len: number) => string;

/**
 * The page's side of Kvell's rules built as WebAssembly (core/engine/wasm/src/lib.rs): starts the rules
 * from the build's bytes, and asks them questions by their names (scripts/coverCases/questions.js), with
 * the same values back as the case files hold. The screens never use it directly: they ask the rules'
 * doorway (kvellRules), which starts the rules with this.
 *
 *   const engine = await startEngine(bytes);      // or startEngineNow(module), from a compiled module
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
 * A question the rules throw on throws here too: a CoverRefused (below) with its `kind`, Error for a day
 * the rules can't plan (with the same words a person reads), TypeError for records not shaped as
 * docs/data.md says.
 *
 * A token works only with the engine that gave it, until it is released; any other is refused. If the
 * WebAssembly itself fails during a call (a trap, or the stack running out inside it), its memory can't be
 * trusted any more: the engine refuses every later call (each such error is marked `stopped`), and the
 * page starts a new one. Anything else that
 * goes wrong (records the page can't write as JSON, such as a loop or a BigInt; a throw from the page's own
 * name order) is refused for that call alone, and the engine goes on. A throw from the name order leaves
 * that one question's memory in the WebAssembly unfreed (the rules never got to give it back): harmless
 * now and then, but nothing should count on it as a normal way out.
 *
 * Names are put in order by the page's own language support (R35), as they always were: the rules ask
 * the page (`compareNames` below, and text's own `localeCompare`) whenever they compare two names.
 * Both name English ('en'), never the browser's or the computer's own language, so every page puts
 * names in the same order; the order still comes from the page's language data (ICU), which is why
 * the checks run on one pinned Node version (.github/workflows/ci.yml).
 *
 * Types: written in TypeScript (`npm run types`), from core/types/kvell.d.ts.
 */
const NAMES = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

/**
 * R35: two names in the order a person reads them ("Room 2" before "Room 10"), a missing name read as
 * blank. The order the rules are given for names (the WebAssembly asks it), so a screen sorting a list
 * by name sorts it exactly as the rules do, without a call into the WebAssembly for every pair.
 */
export function compareNames(a: string | null | undefined, b: string | null | undefined): number {
    return NAMES.compare(a ?? '', b ?? '');
}

/** R14: what a cover question the rules refuse throws; `kind` is the refusal (coverRefusal's answer). */
export class CoverRefused extends Error {
    declare kind: string | null;
    declare kind: string | null;
    constructor(kind: string | null, message: string = `Refused: ${kind}`) {
        super(message);
        this.name = 'CoverRefused';
        this.kind = kind;
    }
}

/** A value written the case files' way: nothing is lost. */
export function encode(value: unknown): string {
    return JSON.stringify(value === undefined ? '$undefined' : value, (k, v) => (v === undefined ? '$undefined' : typeof v === 'number' && !Number.isFinite(v) ? { $number: String(v) } : v));
}

/** A value read back the case files' way. */
export function decode(x: unknown): unknown {
    if (x === '$undefined') return undefined;
    if (x === null || typeof x !== 'object') return x;
    // x is an object here, so its $number can be read.
    if (typeof ((x as { $number?: unknown }).$number) === 'string') return Number((x as { $number: string }).$number);
    return Array.isArray(x) ? x.map(decode) : Object.fromEntries(Object.entries(x).map(([k, v]) => [k, decode(v)]));
}

/** Marks a token; only the engine that gave it knows which records it stands for. */
const TOKEN = Symbol('kvell held records');

/** Starts the rules from the WebAssembly build: its bytes, or a module already compiled from them. */
export async function startEngine(source: BufferSource | WebAssembly.Module): Promise<Engine> {
    const page = pageSide();
    // instantiate answers an Instance for a module, { instance } for bytes; the line below tells them apart.
    // The BufferSource cast only picks one of instantiate's overloads: it is false when a Module is passed.
    const started = (await WebAssembly.instantiate((source as BufferSource), page.imports) as WebAssembly.Instance | WebAssembly.WebAssemblyInstantiatedSource);
    return page.engine(started instanceof WebAssembly.Instance ? started : started.instance);
}

/**
 * Starts the rules at once from a module already compiled (WebAssembly.compile, or `new
 * WebAssembly.Module` where that may run at once, as in Node).
 */
export function startEngineNow(module: WebAssembly.Module): Engine {
    const page = pageSide();
    return page.engine(new WebAssembly.Instance(module, page.imports));
}

/** What one engine's page side keeps: what the WebAssembly may call, and the engine over an instance. */
function pageSide(): { imports: WebAssembly.Imports, engine(instance: WebAssembly.Instance): Engine } {
    let memory: WebAssembly.Memory | null = null;
    const decoder = new TextDecoder();
    // Only the rules call read, once started, so memory is there.
    const read: Read = (ptr, len) => decoder.decode(new Uint8Array((memory as WebAssembly.Memory).buffer, ptr, len));
    return {
        imports: {
            env: {
                kvell_compare_names: (a: number, aLen: number, b: number, bLen: number) => compareNames(read(a, aLen), read(b, bLen)),
                kvell_compare_text: (a: number, aLen: number, b: number, bLen: number) => read(a, aLen).localeCompare(read(b, bLen), 'en')
            }
        },
        engine(instance) {
            // The rules' build exports these (core/engine/wasm/src/lib.rs).
            memory = ((instance.exports as unknown) as RulesExports).memory;
            return engineOver(((instance.exports as unknown) as RulesExports), read);
        }
    };
}

/** The engine over a started instance's exports. */
function engineOver(x: RulesExports, read: Read): Engine {
    const encoder = new TextEncoder();
    const memory = x.memory;
    let broken: string | null = null;
    const tokens: WeakMap<HeldToken, number> = new WeakMap(); // token -> the number the WebAssembly keeps the records by
    const stopped: (cause?: unknown) => Error & { stopped: boolean } = (cause) => Object.assign(new Error(`The rules stopped working (${broken}); start them again.`, cause ? { cause } : undefined), { stopped: true });
    // Every call into the WebAssembly. A trap, or the stack running out inside it, leaves its memory
    // unknown, so the engine stops for good; anything else is that call's own and is passed on.
    const call: <T>(run: () => T) => T = (run) => {
        if (broken) throw stopped();
        try {
            return run();
        } catch (e) {
            if (!(e instanceof WebAssembly.RuntimeError || e instanceof RangeError)) throw e;
            broken = (e as Error).message; // a RuntimeError or RangeError, just checked
            throw stopped(e);
        }
    };
    // Writes text into the rules' memory for one call, then gives the room back.
    const withText: <T>(text: string, use: (ptr: number, len: number) => T) => T = (text, use) => {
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
    const heldBy: (token: unknown) => number = (token) => {
        const id = token && typeof token === 'object' ? tokens.get(token) : undefined;
        if (id === undefined) throw new Error('These records are not held by these rules (released, or held by other rules).');
        return id;
    };
    return Object.freeze({
        /** Copies a center's records across once; answers the token standing for them. */
        hold(data: Records) {
            const text = encode(data); // outside call(): records the page can't write are the page's to fix
            const id = call(() => withText(text, (p, n) => x.kvell_hold(p, n)));
            if (!id) throw new Error('The rules could not read the records.');
            const token = Object.freeze({ [TOKEN]: true });
            tokens.set(token, id);
            return token;
        },
        /** Lets go of records `hold` copied across; the token is refused from then on. */
        release(token: HeldToken) {
            const id = heldBy(token);
            tokens.delete(token);
            call(() => x.kvell_release(id));
        },
        /** How many data sets are held. */
        heldCount() {
            return call(() => x.kvell_held_count());
        },
        /** Asks the rules one question, as the rules in JavaScript are asked. */
        ask(question: string, ...args: unknown[]) {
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
                if (name === 'CoverRefused') throw new CoverRefused(kind, message);
                // The rules' refusal kind rides on the error.
                const error = ((name === 'TypeError' ? new TypeError(`${question}: ${message}`) : new Error(message)) as Error & { kind?: unknown });
                error.name = name;
                if (kind !== null) error.kind = kind;
                throw error;
            }
            throw new Error(`The rules could not read the question: ${text}`);
        }
    });
}
