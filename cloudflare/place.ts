/**
 * The place (CLOUD-2, CLOUD-3): the one keeper of a center on Cloudflare. Every call from every admin
 * is answered here, one at a time, by the one door (the record keeper in Rust, core/door/rustDoor.ts over
 * core/door/kvellDoor.wasm, CLOUD-7, through core/door/host.ts), so
 * two admins' changes never overwrite each other, and every change is written to the place's own SQLite
 * storage (core/door/kept.ts) before it answers. cloudflare/worker.ts runs it as a Durable Object; it takes
 * Cloudflare's `ctx.storage` (sql, transactionSync), so the tests can give it SQLite on this computer, and
 * the keeper's compiled WebAssembly (`wasm`: Cloudflare imports the file; Node compiles its bytes).
 */
import type { DurableObjectState, Env, Person } from 'kvell/cloudflare';
import type { MessageRow, Problem, Refusal } from 'kvell/door';
import { rustDoor } from '../core/door/rustDoor.ts';
import type { RustDoor } from '../core/door/rustDoor.ts';
import { kvellHost, problemIn } from '../core/door/host.ts';
import { keptIn } from '../core/door/kept.ts';
import { moveDesk, NAMED_EMAIL } from '../core/door/moveDesk.ts';
import type { MoveDesk } from '../core/door/moveDesk.ts';
import { personOf } from './person.ts';
import { wayBack } from './wayBack.ts';
import type { WayBack } from './wayBack.ts';

const NOT_SAVED = "That wasn't saved: Kvell couldn't write it down. Nothing was changed.";

/** CLOUD-551 (D241, D269): the shortest a location's form key may be, and the shape it must have. */
export const FORM_KEY_MIN = 32;
const FORM_KEY = /^[A-Za-z0-9_-]+$/;
export const keyShaped = (key: unknown): key is string => typeof key === 'string' && key.length >= FORM_KEY_MIN && FORM_KEY.test(key);

/** CLOUD-552 (D269): said in Setup under the link, since only whoever runs this Kvell can do it. */
export const PAST_ACCESS = 'Teachers can open the link only once whoever runs your Kvell on Cloudflare lets the form\'s address past Cloudflare Access (the put-kvell-on-cloudflare skill, "The teacher form", step B).';

/** CLOUD-552: a new key, 32 random bytes from the Worker's crypto, written URL-safe (43 characters), as KvellFormLink makes one. */
export function newFormKey() {
    const bytes = crypto.getRandomValues(new Uint8Array(32));
    return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function digestOf(text: string): Promise<Uint8Array> {
    return new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
}

/** CLOUD-551 (FORM-25): said in Cloudflare's log when two locations share a key, naming no key and no location. */
export const SHARED_KEY = 'Kvell: two locations share a teacher form key, so neither takes requests. Make a new link for each in Setup.';

/**
 * CLOUD-551 (FORM-25): the location whose form key `given` is, among `keys` ({ location id: key }), or null.
 * Each key is compared whole by its digest, in constant time (both hashed first, every byte compared, so
 * neither length nor where it first differs shows in the time taken), and every location's is compared.
 * A key two locations share opens neither, and the log says so in words that hold neither.
 */
export async function locationOfKey(given: unknown, keys: Record<string, unknown> | null | undefined, log: (words: string) => void = console.error): Promise<string | null> {
    if (!keyShaped(given)) return null;
    const mine = await digestOf(given);
    const found: string[] = [];
    for (const [location, key] of Object.entries(keys ?? {})) {
        if (!keyShaped(key)) continue;
        const theirs = await digestOf(key);
        let differ = 0;
        for (let i = 0; i < mine.length; i++) differ |= mine[i] ^ theirs[i];
        if (differ === 0) found.push(location);
    }
    if (found.length > 1) {
        log(SHARED_KEY);
        return null;
    }
    return found[0] ?? null;
}

/** CLOUD-5: no email from here yet. An email is marked failed, saying how to send it; one copied is sent. */
export const NO_EMAIL = "This Kvell can't send email yet. Open the message, choose Copy, send it your own way, then mark it as sent.";
export function deliverCloud(message: MessageRow): { status: string; result: string } {
    if (message.Channel__c === 'Copy') return { status: 'Sent', result: 'Copied and sent by the admin.' };
    return { status: 'Failed', result: NO_EMAIL };
}

/**
 * CLOUD-4 (D243): the overseers the center named in KVELL_OVERSEERS, by email alone, compared without case
 * once trimmed. A setting that isn't only named emails ("everyone", "*", a domain such as "@example.org",
 * a pattern) makes nobody an overseer, and says so in Cloudflare's log, so a slip never lets everyone in
 * everywhere; when it names nobody, or the setting was lost, nobody oversees too.
 */
export function overseersOf(setting: unknown, log: (words: string) => void = console.error): Set<string> {
    const named = String(setting ?? '').split(',').map((e) => e.trim().toLowerCase()).filter(Boolean);
    const wrong = named.filter((e) => !NAMED_EMAIL.test(e));
    if (wrong.length) {
        log(`Kvell: KVELL_OVERSEERS must list admins' emails, separated by commas; it holds ${wrong.length} that isn't one, so nobody oversees until it is fixed.`);
        return new Set();
    }
    return new Set(named);
}

function overseerTest(env: Env): (email: unknown) => boolean {
    const named = overseersOf(env.KVELL_OVERSEERS);
    return (email: unknown) => named.has(String(email ?? '').trim().toLowerCase());
}

/** What a call's parameters are: whatever the screens sent; only `change` is read here. */
interface Params {
    change?: unknown;
    [field: string]: unknown;
}

/** One step of a change, as the door's contract says (docs/engineering/door-contract.md); only what is read here. */
interface Step {
    op?: unknown;
    o?: unknown;
    id?: unknown;
    fields?: { Form_Off__c?: unknown };
}

/** A change: its steps. */
interface Change {
    steps?: Step[];
}

/** What the door answers that this reads: whether a change was done, and the locations a read gives. */
type Answered = { ok?: boolean; records?: { centers?: { Form_Off__c?: unknown }[] } } | null | undefined;

/**
 * CLOUD-550: a location made by a change (a new one, or one opened from a Kvell file, which carries
 * Salesforce's "on") starts with its form off here; only Setup's switch, changing it, turns it on.
 */
function formStartsOff(name: string, params: Params): Params {
    if (name !== 'KvellController.applyChange') return params;
    const text = typeof params?.change === 'string';
    // A change is text or an object, as the screens send it: parsed below when it is text (a cast: `text` says which).
    let change = params?.change as Change | undefined;
    if (text) {
        try {
            change = JSON.parse(change as unknown as string) as unknown as Change; // a cast: a change as the screens send it
        } catch {
            return params; // the door answers it as it answers any change it can't read
        }
    }
    let dropped = false;
    for (const step of Array.isArray(change?.steps) ? change.steps : []) {
        if (step?.op === 'create' && step.o === 'Kvell_Center__c' && step.fields && typeof step.fields === 'object' && Object.hasOwn(step.fields, 'Form_Off__c')) {
            if (!dropped && !text) change = structuredClone(change); // never the caller's own object
            dropped = true;
        }
    }
    if (!dropped) return params;
    for (const step of (change as Change).steps as Step[]) { // there are steps: one was found above
        if (step?.op === 'create' && step.o === 'Kvell_Center__c' && step.fields && typeof step.fields === 'object') delete step.fields.Form_Off__c;
    }
    return { ...params, change: text ? JSON.stringify(change) : change };
}

/** The change a call to save one brings, or null. */
function changeOf(name: string, params: Params): Change | null {
    if (name !== 'KvellController.applyChange') return null;
    let change = params?.change as Change | undefined; // text or an object: parsed below when text (a cast: the check below is for text)
    if (typeof change === 'string') {
        try {
            change = JSON.parse(change) as unknown as Change; // a cast: a change as the screens send it
        } catch {
            return null;
        }
    }
    return change ?? null;
}

/** The location a change removes (ACCESS-48), or null. */
function removedLocation(name: string, params: Params): string | null {
    const change = changeOf(name, params);
    const step = Array.isArray(change?.steps) ? change.steps[0] : null;
    return step?.op === 'removeLocation' && typeof step.id === 'string' ? step.id : null;
}

/**
 * HIST-10 (D233): a problem kept for support in the Worker's log, which Cloudflare keeps for whoever runs this
 * Kvell, as one line of fixed words: its code, the call, its kind and where in Kvell's code; never who, nor
 * what was sent.
 */
export function keepInLog(problem: Problem, log: (words: string) => void = console.error): void {
    log(`Kvell support ${problem.code}: ${problem.doing}, ${problem.detail}.`);
}

const answered = (body: unknown) => new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } });

// A lost reply can cause the exact same staff creation to arrive twice. Scope the
// receipt to the signed-in person and entire change (including location and seen).
// Matching on name alone would conflate two different people.
async function staffReceipt(name: string, params: Params, person: Person): Promise<string | null> {
    const change = changeOf(name, params);
    if (!Array.isArray(change?.steps) || !change.steps.some((step) => step?.op === 'create' && step.o === 'Kvell_Teacher__c')) return null;
    const bytes = new TextEncoder().encode(JSON.stringify([person.id, change]));
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    return [...digest].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export class Place {
    // A second admin call must not write the first call's changes without its receipt.
    private settled: Promise<void> = Promise.resolve();

    // Declared only, so nothing is made of them before the constructor and `open` set them (`declare` is erased).
    declare wasm: WebAssembly.Module | undefined;
    declare kept: ReturnType<typeof keptIn>;
    declare overseer: (email: unknown) => boolean;
    declare clock: () => number;
    // The door is none until `open` makes it; every use below follows an `open()`, which is why it is read with `!`.
    declare door: RustDoor | null;
    declare keys: Record<string, string> | null;
    private staffReceipts: string[] = [];
    private staffSince = 0;
    declare people: Record<string, { email: string; name: string }>;
    declare users: Record<string, string>;
    declare emails: Record<string, string>;
    declare overseers: string[];
    declare desk: MoveDesk;
    declare wayBack: WayBack;

    constructor(ctx: DurableObjectState, env: Env, { clock = Date.now, wasm }: { clock?: () => number; wasm?: WebAssembly.Module } = {}) {
        this.wasm = wasm;
        const sql = ctx.storage.sql;
        this.kept = keptIn({
            all: (query: string, ...values: unknown[]) => sql.exec(query, ...values).toArray(),
            run: (query: string, ...values: unknown[]) => {
                sql.exec(query, ...values);
            },
            transaction: (fn: () => void) => ctx.storage.transactionSync(fn)
        });
        // CLOUD-583: what is deleted or written over is zeroed where it was, where Cloudflare's database allows it.
        try {
            sql.exec('PRAGMA secure_delete = ON');
        } catch {
            // not allowed there: Kvell says in its warning that it can't reach what the storage keeps
        }
        this.overseer = overseerTest(env);
        this.clock = clock;
        this.door = null;
        this.keys = null; // each location's form key, read from what is kept (CLOUD-552)
        this.desk = this.deskFor(env);
        this.wayBack = this.wayBackFor(env);
    }

    /** The way back in (docs/engineering/access-move.md), and what it needs of this place. */
    wayBackFor(env: Env): WayBack {
        return wayBack({
            setting: env.KVELL_NEW_SUPER_ADMIN,
            clock: this.clock,
            door: () => this.door!, // it is asked only after `open`
            personOf,
            recall: () => this.kept.recall('wayBack'),
            remember: (kept) => this.kept.remember('wayBack', kept),
            save: (kept) => {
                try {
                    this.kept.write(this.door!, { wayBack: kept });
                } catch (e) {
                    this.reopen();
                    throw e;
                }
            },
            log: console.error
        });
    }

    /** The page of the center's move (docs/engineering/access-move.md), and what it needs of this place. */
    deskFor(env: Env): MoveDesk {
        let isRead = true;
        const emails = [...overseersOf(env.KVELL_OVERSEERS, () => (isRead = false))];
        return moveDesk({
            setting: env.KVELL_MOVE,
            old: { emails, isRead },
            settings: (['KVELL_MOVE', 'KVELL_OVERSEERS'] as const).filter((name) => String(env[name] ?? '').trim() !== ''),
            clock: this.clock,
            door: () => {
                this.open();
                return this.door!;
            },
            people: () => this.people,
            know: (person) => this.know(person),
            personOf,
            recall: () => this.kept.recall('move'),
            remember: (move) => this.kept.remember('move', move),
            save: (move, known) => {
                const people = { ...this.people, ...Object.fromEntries(known.map(({ id, email, name }) => [id, { email, name }])) };
                try {
                    this.kept.write(this.door!, { move, people });
                } catch (e) {
                    this.reopen();
                    throw e;
                }
                this.people = people;
                for (const { id, email, name } of known) {
                    this.users[id] = name;
                    this.emails[id] = email;
                }
            },
            log: console.error,
            keep: (problem) => keepInLog(problem)
        });
    }

    /** CLOUD-552 (D269): each location's form key, kept beside the records, never in them: { location id: key }. */
    formKeys(): Record<string, string> {
        this.keys ??= (this.kept.recall('formKeys') as Record<string, string> | null) ?? {}; // as `remember('formKeys', …)` kept it
        return this.keys;
    }

    /**
     * CLOUD-552: the form's link for Setup (FORM-26, FORM-27), at this Kvell's own address (`origin`): read,
     * or a new key made and kept before it is answered, so the old link stops at once. A key that can't be
     * kept changes nothing.
     */
    formLinks(origin: string) {
        const linkOf = (key: unknown) => (keyShaped(key) ? `${origin}/form/${key}` : null);
        return {
            note: PAST_ACCESS,
            read: (location: string) => linkOf(this.formKeys()[location]),
            replace: (location: string) => {
                const next = { ...this.formKeys(), [location]: newFormKey() };
                this.kept.remember('formKeys', next);
                this.keys = next;
                return linkOf(next[location]);
            }
        };
    }

    /** The door, from what is kept, when this place has none in memory (first call, or after a failed write). */
    open(): void {
        if (this.door) return;
        const kept = this.kept.read();
        const receipts = this.kept.recall('staffReceipts') ?? [];
        if (!Array.isArray(receipts) || !receipts.every((r) => typeof r === 'string')) throw new Error('Unreadable staff receipts');
        const since = this.kept.recall('staffSince') ?? 0;
        if (typeof since !== 'number' || !Number.isFinite(since)) throw new Error('Unreadable staff cutoff');
        this.staffSince = since;
        this.staffReceipts = receipts;
        this.people = (this.kept.recall('people') as typeof this.people | null) ?? {}; // id -> { email, name }, as `remember('people', …)` kept it
        this.users = Object.fromEntries(Object.entries(this.people).map(([id, p]) => [id, p.name]));
        this.emails = Object.fromEntries(Object.entries(this.people).map(([id, p]) => [id, p.email]));
        this.overseers = Object.entries(this.people).filter(([, p]) => this.overseer(p.email)).map(([id]) => id);
        const saved = kept.state ? { ...kept.state, history: kept.history } : { history: kept.history };
        this.door = rustDoor(kept.records, { wasm: this.wasm, start: Math.floor(this.clock() / 1000) * 1000, clock: this.clock, me: null, users: this.users, emails: this.emails, overseers: this.overseers, saved });
    }

    /** CLOUD-2: after a write that failed, the door goes back to what is kept. */
    reopen(): void {
        this.door = null;
        try {
            this.open();
        } catch {
            // Read again on the next call.
        }
    }

    /**
     * CLOUD-3: someone new, or with a new name, is known from now on, so history keeps their name. Only a super admin taking their name
     * out, in a center moved over, forgets it (`forgotten`): then they are known again by a new sign-in, let in or not.
     * In a center moved over (docs/engineering/access-door.md) that makes nobody a user: only its access records do.
     */
    know(person: Person): void {
        const known = this.people[person.id];
        if (known && known.name === person.name && known.email === person.email) return;
        const people = { ...this.people, [person.id]: { email: person.email, name: person.name } };
        this.kept.remember('people', people); // first: someone who couldn't be kept isn't known
        this.people = people;
        this.users[person.id] = person.name;
        this.emails[person.id] = person.email;
        if (this.overseer(person.email) && !this.overseers.includes(person.id)) this.overseers.push(person.id);
    }

    /** What is left to remember of people, when the door has just forgotten someone's name; null when it hasn't. */
    forgotten(): typeof this.people | null {
        const left = Object.entries(this.people).filter(([id]) => Object.hasOwn(this.users, id));
        return left.length === Object.keys(this.people).length ? null : Object.fromEntries(left);
    }

    async answer(name: string, params_: Params, person: Person, origin = ''): Promise<unknown> {
        const params = formStartsOff(name, params_);
        const [receipt] = await Promise.all([staffReceipt(name, params, person), this.desk.ready(), this.wayBack.ready()]);
        const result = this.settled.then(() => this.answerOne(name, params, person, origin, receipt));
        this.settled = result.then(() => undefined, () => undefined);
        return result;
    }

    private async answerOne(name: string, params: Params, person: Person, origin: string, receipt: string | null): Promise<unknown> {
        const unread = () => Object.assign(new Error('unread'), { body: { message: "Kvell couldn't read what it keeps. Please try again in a minute." } });
        try {
            this.open(); // tried again on every call until it reads
        } catch {
            throw unread();
        }
        this.know(person);
        this.wayBack.arrive(person);
        if (!this.door) throw unread(); // a write of its own failed, and what is kept couldn't be read after it
        this.desk.arrive(person);
        if (receipt) {
            const seen = (changeOf(name, params) as { seen?: unknown } | null)?.seen;
            const stale = this.staffSince > 0 && !(typeof seen === 'string' && Date.parse(seen) >= this.staffSince);
            if (stale || this.staffReceipts.includes(receipt)) {
                return { ok: false, kind: 'changed', message: 'Reload and check the staff list before adding anyone else.' };
            }
        }
        const door = this.door!;
        const host = kvellHost(door, { me: person.id, deliver: deliverCloud, formLinks: this.formLinks(origin), move: this.desk.callsFor(person), keep: (p) => keepInLog(p) });
        let value: Answered;
        try {
            value = (await host.call(name, params)) as Answered; // as the door answers it: only what is read below
            // A problem the keeper itself failed in is answered with its code (HIST-10); the door is opened
            // again from what is kept before the next call, and nothing of it is written (CLOUD-7).
            if (this.door?.broken) {
                this.door = null;
                return value;
            }
        } catch (e) {
            // A refusal, or something the place answered throwing, leaves the door as it was: it goes on.
            // Only when the keeper itself failed is it opened again from what is kept before the next call,
            // so a door left in doubt never answers again (CLOUD-7).
            if (this.door?.broken) this.door = null;
            throw e;
        }
        if (host.changes(name)) {
            try {
                if (this.door !== door) throw new Error(NOT_SAVED);
                const people = this.forgotten();
                const erased = value?.ok === true && Boolean((changeOf(name, params) as { erase?: unknown } | null)?.erase);
                const move = erased ? this.desk.withoutTyped() : null;
                // Erasure and a full window discard the old digests. Require a fresh read from
                // the keeper's own clock so clearing the receipts cannot revive an older request.
                const added = receipt && value?.ok ? receipt : null;
                const reset = erased || (added && this.staffReceipts.length >= 128);
                const recent = reset ? [] : added ? [...this.staffReceipts, added] : null;
                const since = reset ? Date.parse(door.now()) : null;
                this.kept.write(door, {
                    ...(recent ? { staffReceipts: recent } : {}),
                    ...(since !== null ? { staffSince: since } : {}),
                    ...(people ? { people } : {}),
                    ...(move ? { move } : {})
                });
                if (recent) this.staffReceipts = recent;
                if (since !== null) this.staffSince = since;
                if (people) this.people = people;
                if (move) this.desk.readAgain();
            } catch {
                if (this.door === door) this.reopen(); // CLOUD-2: never said saved when it isn't
                if (name === 'KvellController.applyChange' || name === 'KvellPeople.change' || name === 'KvellOnePerson.save') return { ok: false, kind: 'refused', message: NOT_SAVED };
                throw Object.assign(new Error(NOT_SAVED), { body: { message: NOT_SAVED } });
            }
        }
        const removed = removedLocation(name, params);
        if (removed && value?.ok) this.dropKeyOf(removed);
        // CLOUD-550 (FORM-24): the teacher form is off until a location turns it on, so Setup shows it unticked
        // until then (on Salesforce, putting the page online is the center's own step, and the switch starts on).
        if (name === 'KvellController.loadCenter' && Array.isArray(value?.records?.centers)) {
            const centers = value.records.centers.map((c) => (c.Form_Off__c === false ? c : { ...c, Form_Off__c: true }));
            return { ...value, records: { ...value.records, centers } };
        }
        return value;
    }

    /**
     * CLOUD-551: the location whose form key this is, or null. Read only here, by the form's own calls,
     * which never answer it: the front is told only whether the key opens a form.
     */
    async keyOpens(key: string): Promise<string | null> {
        const location = await locationOfKey(key, this.formKeys());
        if (!location) return null;
        try {
            this.open();
        } catch {
            return null; // nothing read, nothing opened
        }
        // A key left for a location that is gone opens nothing (CLOUD-552).
        return this.door!.records.centers.some((c) => c.Id === location) ? location : null;
    }

    /** CLOUD-552: a removed location's key goes with it, kept only once the removal is. */
    dropKeyOf(location: string): void {
        const keys = this.formKeys();
        if (!Object.hasOwn(keys, location)) return;
        const next = Object.fromEntries(Object.entries(keys).filter(([id]) => id !== location));
        try {
            this.kept.remember('formKeys', next);
            this.keys = next;
        } catch {
            // Not kept: keyOpens still opens nothing for a location that is gone.
        }
    }

    /**
     * CLOUD-550: one request from the teacher's time-off form, from no admin, answered by the one door
     * (FORM-1 to FORM-24) at the location its key names (CLOUD-551), and kept before it is said sent
     * (CLOUD-2): { outcome, errors, message }. A key that opens no location now (made new since the page
     * opened) answers as a form not turned on (FORM-24).
     */
    async formAt(key: string, fields: Record<string, unknown>) {
        const location = await this.keyOpens(key);
        if (!location) return { outcome: 'closed', errors: {}, message: null };
        return this.form({ ...fields, location });
    }

    form(params: unknown) {
        try {
            this.open();
        } catch {
            throw new Error('unread');
        }
        let value;
        try {
            value = this.door!.form(params);
        } catch (e) {
            if (this.door?.broken) this.door = null;
            throw e;
        }
        if (value.saved) {
            try {
                this.kept.write(this.door!);
            } catch {
                this.reopen();
                throw new Error(NOT_SAVED);
            }
        }
        return value.answer;
    }

    async fetch(request: Request): Promise<Response> {
        // CLOUD-550, CLOUD-551: the form's calls, which name nobody and reach nothing else: whether a key opens a
        // form (the page), and one request at the location its key names. Neither answers the location or a key.
        const path = new URL(request.url).pathname;
        if (path === '/formKey' || path === '/form') {
            try {
                const { key, fields } = JSON.parse(await request.text()) as unknown as { key: string; fields: Record<string, unknown> }; // a cast: the front sends these two; the keyOpens answer says what a wrong one opens (nothing)
                if (path === '/formKey') return answered({ ok: true, value: Boolean(await this.keyOpens(key)) });
                return answered({ ok: true, value: await this.formAt(key, fields) });
            } catch {
                return answered({ ok: false });
            }
        }
        const person = JSON.parse(decodeURIComponent(request.headers.get('X-Kvell-Person') as string)) as Person; // always sent by the front (cloudflare/front.ts)
        const origin = request.headers.get('X-Kvell-Origin') ?? '';
        const name = new URL(request.url).pathname.slice(1);
        let params: Params;
        try {
            params = JSON.parse((await request.text()) || '{}') as Params; // anything: each call reads and checks its own
        } catch {
            return answered({ ok: false, error: { message: "That didn't go through. Please reload the page and try again." } });
        }
        try {
            const value = await this.answer(name, params, person, origin);
            return answered({ ok: true, value: value ?? null });
        } catch (e) {
            return answered({ ok: false, error: { message: (e as Partial<Refusal>).body?.message ?? problemIn(name, e, { keep: (p) => keepInLog(p) }).message } });
        }
    }
}
