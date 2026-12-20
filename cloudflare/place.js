/**
 * The place (CLOUD-2, CLOUD-3): the one keeper of a center on Cloudflare. Every call from every admin
 * is answered here, one at a time, by the one door (the record keeper in Rust, core/door/rustDoor.js over
 * core/door/kvellDoor.wasm, CLOUD-7, through core/door/host.js), so
 * two admins' changes never overwrite each other, and every change is written to the place's own SQLite
 * storage (core/door/kept.js) before it answers. cloudflare/worker.js runs it as a Durable Object; it takes
 * Cloudflare's `ctx.storage` (sql, transactionSync), so the tests can give it SQLite on this computer, and
 * the keeper's compiled WebAssembly (`wasm`: Cloudflare imports the file; Node compiles its bytes).
 */
import { rustDoor } from '../core/door/rustDoor.js';
import { kvellHost } from '../core/door/host.js';
import { keptIn } from '../core/door/kept.js';

const NOT_SAVED = "That wasn't saved: Kvell couldn't write it down. Nothing was changed.";

/** CLOUD-552 (D245): the form's key is a Worker secret, which no screen can read or change. */
export const FORM_LINK_HERE = "The teacher form's link is replaced in Cloudflare settings (the KVELL_FORM_KEY secret), not in Kvell. Whoever looks after your Kvell can replace it.";

/** CLOUD-5: no email from here yet. An email is marked failed, saying how to send it; one copied is sent. */
export const NO_EMAIL = "This Kvell can't send email yet. Open the message, choose Copy, send it your own way, then mark it as sent.";
export function deliverCloud(message) {
    if (message.Channel__c === 'Copy') return { status: 'Sent', result: 'Copied and sent by the admin.' };
    return { status: 'Failed', result: NO_EMAIL };
}

/**
 * CLOUD-4 (D243): the overseers the center named in KVELL_OVERSEERS, by email alone, compared without case
 * once trimmed. A setting that isn't only named emails ("everyone", "*", a domain such as "@example.org",
 * a pattern) makes nobody an overseer, and says so in Cloudflare's log, so a slip never lets everyone in
 * everywhere; when it names nobody, or the setting was lost, nobody oversees too.
 */
const NAMED_EMAIL = /^[^\s@,*?]+@[^\s@,*?]+\.[^\s@,*?]+$/;
export function overseersOf(setting, log = console.error) {
    const named = String(setting ?? '').split(',').map((e) => e.trim().toLowerCase()).filter(Boolean);
    const wrong = named.filter((e) => !NAMED_EMAIL.test(e));
    if (wrong.length) {
        log(`Kvell: KVELL_OVERSEERS must list admins' emails, separated by commas; it holds ${wrong.length} that isn't one, so nobody oversees until it is fixed.`);
        return new Set();
    }
    return new Set(named);
}

function overseerTest(env) {
    const named = overseersOf(env.KVELL_OVERSEERS);
    return (email) => named.has(String(email ?? '').trim().toLowerCase());
}

/**
 * CLOUD-550: a location made by a change (a new one, or one opened from a Kvell file, which carries
 * Salesforce's "on") starts with its form off here; only Setup's switch, changing it, turns it on.
 */
function formStartsOff(name, params) {
    if (name !== 'KvellController.applyChange') return params;
    const text = typeof params?.change === 'string';
    let change = params?.change;
    if (text) {
        try {
            change = JSON.parse(change);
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
    for (const step of change.steps) {
        if (step?.op === 'create' && step.o === 'Kvell_Center__c' && step.fields && typeof step.fields === 'object') delete step.fields.Form_Off__c;
    }
    return { ...params, change: text ? JSON.stringify(change) : change };
}

const answered = (body) => new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } });

export class Place {
    constructor(ctx, env, { clock = Date.now, wasm } = {}) {
        this.wasm = wasm;
        const sql = ctx.storage.sql;
        this.kept = keptIn({
            all: (query, ...values) => sql.exec(query, ...values).toArray(),
            run: (query, ...values) => {
                sql.exec(query, ...values);
            },
            transaction: (fn) => ctx.storage.transactionSync(fn)
        });
        this.overseer = overseerTest(env);
        this.clock = clock;
        this.door = null;
    }

    /** The door, from what is kept, when this place has none in memory (first call, or after a failed write). */
    open() {
        if (this.door) return;
        const kept = this.kept.read();
        this.people = this.kept.recall('people') ?? {}; // id -> { email, name }
        this.users = Object.fromEntries(Object.entries(this.people).map(([id, p]) => [id, p.name]));
        this.overseers = Object.entries(this.people).filter(([, p]) => this.overseer(p.email)).map(([id]) => id);
        const saved = kept.state ? { ...kept.state, history: kept.history } : { history: kept.history };
        this.door = rustDoor(kept.records, { wasm: this.wasm, start: Math.floor(this.clock() / 1000) * 1000, clock: this.clock, me: null, users: this.users, overseers: this.overseers, saved });
    }

    /** CLOUD-3: someone new, or with a new name, is known from now on; never forgotten, so history keeps their name. */
    know(person) {
        const known = this.people[person.id];
        if (known && known.name === person.name && known.email === person.email) return;
        this.people[person.id] = { email: person.email, name: person.name };
        this.kept.remember('people', this.people);
        this.users[person.id] = person.name;
        if (this.overseer(person.email) && !this.overseers.includes(person.id)) this.overseers.push(person.id);
    }

    async answer(name, params_, person) {
        const params = formStartsOff(name, params_);
        try {
            this.open(); // tried again on every call until it reads
        } catch {
            throw Object.assign(new Error('unread'), { body: { message: "Kvell couldn't read what it keeps. Please try again in a minute." } });
        }
        this.know(person);
        // One call at a time, each told to the door as this person's: nothing below waits on anything outside
        // this place, so no other call starts between answering and writing what they changed.
        const host = kvellHost(this.door, { me: person.id, deliver: deliverCloud, formLink: FORM_LINK_HERE });
        let value;
        try {
            value = await host.call(name, params);
        } catch (e) {
            // A refusal, or something the place answered throwing, leaves the door as it was: it goes on.
            // Only when the keeper itself failed is it opened again from what is kept before the next call,
            // so a door left in doubt never answers again (CLOUD-7).
            if (this.door?.broken) this.door = null;
            throw e;
        }
        if (host.changes(name)) {
            try {
                this.kept.write(this.door);
            } catch {
                // CLOUD-2: never said saved when it isn't: the door goes back to what is kept.
                this.door = null;
                try {
                    this.open();
                } catch {
                    // Read again on the next call.
                }
                if (name === 'KvellController.applyChange') return { ok: false, kind: 'refused', message: NOT_SAVED };
                throw Object.assign(new Error(NOT_SAVED), { body: { message: NOT_SAVED } });
            }
        }
        // CLOUD-550 (FORM-24): the teacher form is off until a location turns it on, so Setup shows it unticked
        // until then (on Salesforce, putting the page online is the center's own step, and the switch starts on).
        if (name === 'KvellController.loadCenter' && Array.isArray(value?.records?.centers)) {
            const centers = value.records.centers.map((c) => (c.Form_Off__c === false ? c : { ...c, Form_Off__c: true }));
            return { ...value, records: { ...value.records, centers } };
        }
        return value;
    }

    /**
     * CLOUD-550: one request from the teacher's time-off form, from no admin, answered by the one door
     * (FORM-1 to FORM-24) and kept before it is said sent (CLOUD-2): { outcome, errors, message }.
     */
    form(params) {
        try {
            this.open();
        } catch {
            throw new Error('unread');
        }
        let value;
        try {
            value = this.door.form(params);
        } catch (e) {
            if (this.door?.broken) this.door = null;
            throw e;
        }
        if (value.saved) {
            try {
                this.kept.write(this.door);
            } catch {
                this.door = null;
                try {
                    this.open();
                } catch {
                    // Read again on the next call.
                }
                throw new Error(NOT_SAVED);
            }
        }
        return value.answer;
    }

    async fetch(request) {
        // CLOUD-550: the form's one call, which names nobody and reaches nothing else.
        if (new URL(request.url).pathname === '/form') {
            try {
                return answered({ ok: true, value: this.form(JSON.parse(await request.text())) });
            } catch {
                return answered({ ok: false });
            }
        }
        const person = JSON.parse(decodeURIComponent(request.headers.get('X-Kvell-Person')));
        const name = new URL(request.url).pathname.slice(1);
        let params;
        try {
            params = JSON.parse((await request.text()) || '{}');
        } catch {
            return answered({ ok: false, error: { message: "That didn't go through. Please reload the page and try again." } });
        }
        try {
            const value = await this.answer(name, params, person);
            return answered({ ok: true, value: value ?? null });
        } catch (e) {
            return answered({ ok: false, error: { message: e.body?.message ?? 'Something went wrong. Please try again.' } });
        }
    }
}
