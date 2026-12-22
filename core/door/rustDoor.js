/**
 * Kvell's record keeper in Rust (core/engine/door, built as WebAssembly into core/door/kvellDoor.wasm by
 * `npm run door:build`), with the same calls as the door in memory (core/door/memoryDoor.js), so
 * core/door/host.js and core/door/kept.js take either as they are (step 4 of the Rust plan, D177).
 *
 * rustDoor(records, { wasm, start, me, users, overseers, left, clock, saved }) -> the door: `wasm` is
 * the compiled module (a WebAssembly.Module: Node compiles the file's bytes; Cloudflare, which compiles
 * nothing at run time, imports the file); the rest is as memoryDoor takes it. Each door has its own
 * instance of the module, so doors never share anything.
 *
 * What the keeper can't know by itself, this file answers for it, as memoryDoor answers it itself:
 * - the clock: `clock()` when given, else none, so time moves only with the door's changes;
 * - an instant's words on a center's clock (Intl, in English): "2026-12-08", "9:12 AM", "Tue, Dec 8";
 *   a time zone Intl doesn't know is none, and the keeper uses UTC;
 * - the order names and text are put in (R35): names as kvellEngine puts them, text by `localeCompare`,
 *   as memoryDoor does.
 *
 * Admins added to `users` or `overseers` while the door is open (cloudflare/place.js `know`, CLOUD-3),
 * and names changed in `users`, are passed on to the keeper before the next call. Removals are not:
 * place.js never forgets an admin, so nothing removes anyone from either list.
 *
 * When something the keeper asks of this file throws (the clock, a zone's words, the order of names,
 * the place's way to send while writing its answer), or a call unwinds, the call fails with what was
 * thrown and the door is as it was before it: records, history and state, while what the call set for
 * later calls (the center's words, the location) is kept as memoryDoor keeps it. One known difference:
 * memoryDoor keeps the second its clock moved on before the throw, and this door doesn't (nothing of the
 * failed call is kept). The twin run (core/door/compare/twin.mjs) can't meet it: its keeper in Rust runs
 * natively, where nothing it asks throws. A way to send that throws stops the send there (no going back),
 * as memoryDoor's does.
 *
 * A call the keeper throws on throws here with its words. A call it doesn't take yet throws "Kvell's
 * record keeper in Rust can't do this yet: …", never done half way. Plain JavaScript with no import,
 * as memoryDoor is.
 */

/**
 * The state a door was kept with, as its first copy held, or none when it isn't in that form. Out here, so
 * nothing the door keeps holds on to what it was opened with (its history above all) once it is open.
 */
function stateIn(saved) {
    const maps = ['touched', 'chosen', 'removed'];
    if (!maps.every((m) => Array.isArray(saved?.[m]))) return null;
    return { time: saved.time, n: saved.n, touched: saved.touched.slice(), chosen: saved.chosen.slice(), removed: saved.removed.slice(), idLast: saved.idLast };
}

const PART = 256 * 1024; // characters of history given to the keeper at once when it opens
const NAMES = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });
/** R35, as kvellEngine's compareNames: names a person reads, then letter case and accents to break ties. */
const compareNames = (a, b) => NAMES.compare(a, b) || a.localeCompare(b, 'en');

/** `at` (ms) on the clock of `timeZone`, as memoryDoor's `when` writes it; null for a zone Intl doesn't know. */
function localWords(at, timeZone) {
    // Only an unknown zone is none (the constructor throws); a time that can't be written throws, and
    // goes the way any failure of the place does (the call fails, the door as it was before it).
    let dates;
    try {
        dates = new Intl.DateTimeFormat('en-CA', { timeZone });
    } catch {
        return null;
    }
    const date = dates.format(new Date(at));
    const time = new Intl.DateTimeFormat('en-US', { timeZone, hour: 'numeric', minute: '2-digit' }).format(new Date(at)).replace(/\s/g, ' ');
    const day = new Intl.DateTimeFormat('en-US', { timeZone, weekday: 'short', month: 'short', day: 'numeric' }).format(new Date(at));
    return `${date}\n${time}\n${day}`;
}

/**
 * @param {Record<string, unknown[]>} [records]
 * @param {{ wasm: WebAssembly.Module, clock?: (() => number) | null, [option: string]: unknown }} options
 */
export function rustDoor(records = {}, { wasm, clock = null, whole = false, ...options } = {}) {
    if (!(wasm instanceof WebAssembly.Module)) throw new Error("Kvell's record keeper in Rust was given no WebAssembly module.");
    const encoder = new TextEncoder();
    const decoder = new TextDecoder();
    /** @type {any} */
    let k = null; // the instance's exports
    let deliver = null; // the `deliver` of the send under way (MSG-12), for the keeper to ask
    let delivered = null; // its last answer, as bytes, until the keeper takes it
    let threw = null; // what it threw, to throw once the keeper's call is over
    const bytes = (ptr, len) => new Uint8Array(k.memory.buffer, ptr, len);
    const read = (ptr, len) => decoder.decode(bytes(ptr, len));
    // Nothing the keeper asks throws into it: what an answer throws is kept (the first), the keeper gets
    // `otherwise`, and once its call is over the door is put back as it was before it and that is thrown.
    let failed = null;
    // The keeper itself failed (CLOUD-7): a call unwound through it (a trap) or it couldn't go back. Its
    // door is in doubt and answers nothing again; a place opens another from what is kept.
    let broken = false;
    const guarded = (otherwise, answer) => (...args) => {
        try {
            return answer(...args);
        } catch (e) {
            failed ??= { error: e, place: true };
            return otherwise;
        }
    };
    const instance = new WebAssembly.Instance(wasm, {
        env: {
            kvell_compare_names: guarded(0, (a, aLen, b, bLen) => compareNames(read(a, aLen), read(b, bLen))),
            kvell_compare_text: guarded(0, (a, aLen, b, bLen) => read(a, aLen).localeCompare(read(b, bLen))),
            kvell_clock: guarded(NaN, () => (clock ? Number(clock()) : NaN)),
            kvell_local: guarded(-1, (at, zone, zoneLen, out, room) => {
                const words = localWords(at, read(zone, zoneLen));
                if (words === null) return -1;
                const written = encoder.encode(words);
                if (written.length > room) return -1;
                bytes(out, written.length).set(written);
                return written.length;
            }),
            // MSG-12: how the send under way delivers one message, as memoryDoor's `deliver(message, teacher)`:
            // the length of { status, result } as JSON, which kvell_deliver_take then writes, or -1 for none
            // (Kvell's own way). What it throws is kept here, never thrown into the keeper (-2), and thrown
            // once the keeper's call is over.
            kvell_deliver: guarded(-1, (m, mLen, t, tLen) => {
                delivered = null;
                try {
                    const outcome = deliver?.(JSON.parse(read(m, mLen)), JSON.parse(read(t, tLen)) ?? undefined);
                    if (outcome == null) return -1;
                    delivered = encoder.encode(JSON.stringify({ status: outcome.status, result: outcome.result }));
                    return delivered.length;
                } catch (e) {
                    threw = { error: e };
                    return -2;
                }
            }),
            kvell_deliver_take: guarded(undefined, (out) => {
                bytes(out, delivered.length).set(delivered);
                delivered = null;
            })
        }
    });
    k = instance.exports;

    /** Text written into the instance's memory for one call, given back after it. */
    function withText(texts, use) {
        const held = texts.map((t) => {
            const b = encoder.encode(t);
            const ptr = k.kvell_alloc(b.length);
            bytes(ptr, b.length).set(b);
            return [ptr, b.length];
        });
        try {
            return use(held.flat());
        } finally {
            for (const [ptr, len] of held) k.kvell_free(ptr, len);
        }
    }
    const result = () => read(k.kvell_result_ptr(), k.kvell_result_len());

    // The history it was kept with goes in after, a part at a time, so the keeper never holds all of its
    // text at once (CLOUD-7: its memory, which never shrinks, stays near what it keeps).
    const kept = Array.isArray(options.saved?.history) ? options.saved.history : null;
    const first = kept ? { ...options, saved: { ...options.saved, history: [] } } : options;
    const opened = withText([JSON.stringify(records), JSON.stringify(first)], (args) => k.door_open(...args));
    if (failed) throw failed.error;
    if (opened !== 0) throw new Error(result());

    // `records` is read from the keeper only once after each call that may change it. The history is
    // never held here (CLOUD-7): each read of it asks the keeper.
    let records_ = null;
    // The records and state as last read, which the keeper sends only what changed since (unless
    // `whole`, which reads all of them every time, as the tests compare); dropped after a failed call.
    // The records the door was opened with are the first copy held (the keeper remembers them as given),
    // so the first read after opening carries only what changed, never all of them at once.
    // Unless a teacher has no ID number: the keeper numbers those as it opens (DATA-66), which isn't a change
    // it can tell apart from what it was given, so the first read is of all of them.
    // An erased teacher stays with none (DATA-67), so isn't numbered.
    const unnumbered = Array.isArray(records?.teachers) && records.teachers.some((t) => !t?.Erased__c && String(t?.Employee_Number__c ?? '').trim() === '');
    let recordsHeld = !whole && !unnumbered && records && typeof records === 'object' && !Array.isArray(records) ? { ...records } : null;
    // Likewise the state it was kept with: the keeper writes down its changes from now on when that state
    // was in its own form, and otherwise answers the first read whole, which replaces this.
    let stateHeld = whole ? null : stateIn(options.saved);
    let busy = false; // a call to the keeper is under way
    const BUSY = (name) => `Kvell's door can't be asked (${name.replace(/\.since$/, '')}) while it is answering another call.`;
    const READS = new Set(['records', 'records.since', 'history', 'history.find', 'history.rewritten', 'state', 'state.since', 'now', 'load', 'know', 'oversee']);

    /** One call to the keeper: its answer, or what it threw, thrown. */
    function ask(name, args = {}) {
        // Nothing the keeper asks (the place's way to send) may ask the door back while it answers.
        if (busy) throw new Error(BUSY(name));
        if (broken) throw new Error("Kvell's record keeper in Rust failed and can't answer again.");
        if (!READS.has(name)) records_ = null;
        busy = true;
        failed = null;
        let status;
        try {
            status = withText([name, JSON.stringify(args)], (a) => k.door_call(...a));
        } catch (e) {
            // Anything that still unwound through the keeper: the door as it was before the call.
            failed ??= { error: e };
        } finally {
            busy = false;
        }
        if (failed) {
            const { error, place } = failed;
            failed = null;
            let back = 1;
            try {
                back = k.door_back();
            } catch {
                // counted below as not gone back
            }
            // What the place answered threw: the door is as before it. Anything else unwound through the
            // keeper, or it couldn't go back: nothing it says can be trusted again.
            if (!place || back !== 0) broken = true;
            records_ = null;
            recordsHeld = null;
            stateHeld = null;
            throw error;
        }
        if (status === 3) throw new Error(BUSY(name));
        const text = result();
        if (status === 0) return JSON.parse(text);
        throw new Error(status === 1 ? text : `Kvell's record keeper in Rust couldn't be asked: ${text}.`);
    }

    // CLOUD-3: the admins the keeper was told of, so one added to `users` or `overseers` since (or renamed)
    // is told too. Removals aren't followed: nothing removes an admin (place.js never forgets one).
    const users = options.users && typeof options.users === 'object' ? options.users : null;
    const overseers = Array.isArray(options.overseers) ? options.overseers : null;
    const told = { ...users };
    let toldOverseers = overseers?.length ?? 0;
    function tell() {
        if (users) {
            for (const [id, name] of Object.entries(users)) {
                if (Object.hasOwn(told, id) && Object.is(told[id], name)) continue;
                ask('know', { id, name });
                told[id] = name;
            }
        }
        if (overseers) {
            for (; toldOverseers < overseers.length; toldOverseers += 1) ask('oversee', { id: overseers[toldOverseers] });
        }
    }
    function call(name, args) {
        tell();
        return ask(name, args);
    }

    for (let at = 0, part = [], size = 0; kept && at <= kept.length; at++) {
        if (at === kept.length || size > PART) {
            if (part.length) ask('history.add', { entries: part });
            [part, size] = [[], 0];
        }
        if (at < kept.length) {
            part.push(kept[at]);
            size += JSON.stringify(kept[at]).length;
        }
    }

    /** The records: those held, with what changed since made again on them (Lists::since in Rust). */
    function readRecords() {
        if (whole) return call('records');
        const got = call('records.since', { since: recordsHeld !== null });
        if (got.full) return (recordsHeld = got.full);
        const out = { ...recordsHeld };
        for (const [list, parts] of Object.entries(got.patch)) {
            const was = recordsHeld[list];
            const rows = [];
            for (const part of parts) {
                if (part.length === 1) rows.push(part[0]);
                else for (let i = part[0]; i < part[1]; i++) rows.push(was[i]);
            }
            out[list] = rows;
        }
        return (recordsHeld = out);
    }

    /** `state()`: the one held, with each map's changes since made again on it (Ordered::edits in Rust). */
    function readState() {
        if (whole) return call('state');
        const got = call('state.since', { since: stateHeld !== null });
        if (got.full) stateHeld = got.full;
        else {
            const { time, n, idLast, touched, chosen, removed } = got.patch;
            const replay = (items, edits, keysOnly) => {
                for (const e of edits) {
                    const item = keysOnly ? e[e[0] === 3 ? 2 : 1] : e[0] === 3 ? [e[2], e[3]] : [e[1], e[2]];
                    if (e[0] === 0) {
                        if (!keysOnly) items[e[1]] = [items[e[1]][0], e[2]];
                    } else if (e[0] === 1) items.push(item);
                    else if (e[0] === 2) items.splice(e[1], 1);
                    else items.splice(e[1], 0, item);
                }
            };
            replay(stateHeld.touched, touched, false);
            replay(stateHeld.chosen, chosen, true);
            replay(stateHeld.removed, removed, false);
            Object.assign(stateHeld, { time, n, idLast });
        }
        const { time, n, touched, chosen, removed, idLast } = stateHeld;
        return { time, n, touched: [...touched], chosen: [...chosen], removed: [...removed], idLast };
    }

    return {
        /** True once the keeper itself has failed (a trap, or it couldn't go back): open another door. */
        get broken() {
            return broken;
        },
        /** The records, as memoryDoor's `records`: read again after a change, never written through. */
        get records() {
            records_ ??= readRecords();
            return records_;
        },
        /** The history, oldest first, as memoryDoor's `history`: read whole from the keeper each time. */
        get history() {
            return ask('history');
        },
        /** The entries host.js shows, found by the keeper (see host.js `findHistory`). */
        historyFind: (query) => call('history.find', query),
        /** The entries from `from` on, read from the keeper without holding the rest (kept.js asks this). */
        historySince: (from) => call('history', { from }) ?? [],
        /** HIST-27: the history entries an erasure rewrote and the keeper hasn't kept yet, whole; `keptRewritten()` says they are. */
        rewrittenEntries: () => call('history.rewritten'),
        keptRewritten() {
            call('history.keptRewritten');
        },
        /** Salesforce's time now, as changesSince({ since: null }) gives it. */
        now: () => call('now'),
        /** What the door keeps besides `records` and `history`, for a door kept somewhere: give it back as `saved`. */
        state: () => readState(),
        /** Moves the clock on (ms), as time passes between a read and a change. */
        wait(ms) {
            call('wait', { ms });
        },
        /** HIST-3, as KvellController.loadCenter answers (memoryDoor's `load`). */
        load: (from, to, location, firstDay = null, { by } = {}) => call('load', { from, to, location, firstDay, by }),
        /** One change through the door, as KvellDoor.apply answers it; `by` plays another admin. */
        apply: (change, { by } = {}) => call('apply', { change, by }),
        /** MSG-12, as KvellController.sendMessages (memoryDoor's `send`). */
        send: (ids, label, { by, deliver: each } = {}) => {
            // A send asked for by the place's way to send, while the keeper is sending, changes nothing here.
            if (busy) throw new Error(BUSY('send'));
            deliver = each ?? null;
            threw = null;
            try {
                return call('send', { ids, label, by, deliver: Boolean(each) });
            } catch (e) {
                // The place's way threw: what it threw, as memoryDoor throws it.
                if (threw) throw threw.error;
                throw e;
            } finally {
                deliver = null;
                threw = null;
            }
        },
        /**
         * The teacher's time-off form on Cloudflare (CLOUD-550): one request, with KvellTimeOffForm.send's
         * parameters by name, from no admin: { answer: { outcome, errors, message }, saved }.
         */
        form: (request) => call('form', { request }),
        /** SETUP-100, as KvellAccess.whoCanOpen answers; throws as it does. */
        whoCanOpen: (location, { by } = {}) => call('whoCanOpen', { location, by }),
        /** The Kvell file's side of Salesforce (kvellFile), as KvellFile and changesSince answer. */
        file: {
            part: async (location, list, after, { by } = {}) => call('file.part', { location, list, after, by }),
            look: async (location, since) => call('file.look', { location, since }),
            soFar: async (group, { by } = {}) => call('file.soFar', { group, by })
        }
    };
}
