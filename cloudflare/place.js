/**
 * The place (CLOUD-2, CLOUD-3): the one keeper of a center on Cloudflare. Every call from every admin
 * is answered here, one at a time, by the one door (core/door/memoryDoor.js through core/door/host.js), so
 * two admins' changes never overwrite each other, and every change is written to the place's own SQLite
 * storage (core/door/kept.js) before it answers. cloudflare/worker.js runs it as a Durable Object; it takes
 * Cloudflare's `ctx.storage` (sql, transactionSync), so the tests can give it SQLite on this computer.
 */
import { memoryDoor } from '../core/door/memoryDoor.js';
import { kvellHost } from '../core/door/host.js';
import { keptIn } from '../core/door/kept.js';

const NOT_SAVED = "That wasn't saved: Kvell couldn't write it down. Nothing was changed.";

/** CLOUD-5: no email from here yet. An email is marked failed, saying how to send it; one copied is sent. */
export const NO_EMAIL = "This Kvell can't send email yet. Open the message, choose Copy, send it your own way, then mark it as sent.";
export function deliverCloud(message) {
    if (message.Channel__c === 'Copy') return { status: 'Sent', result: 'Copied and sent by the admin.' };
    return { status: 'Failed', result: NO_EMAIL };
}

/**
 * CLOUD-4: the overseers the center named (KVELL_OVERSEERS: emails, or "everyone"); when it named
 * nobody, or the setting was lost, nobody oversees, so a lost setting never lets everyone in everywhere.
 */
function overseerTest(env) {
    const named = String(env.KVELL_OVERSEERS ?? '').split(',').map((e) => e.trim().toLowerCase()).filter(Boolean);
    return (email) => named.includes('everyone') || named.includes(email);
}

const answered = (body) => new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } });

export class Place {
    constructor(ctx, env, { clock = Date.now } = {}) {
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
        this.door = memoryDoor(kept.records, { start: Math.floor(this.clock() / 1000) * 1000, clock: this.clock, me: null, users: this.users, overseers: this.overseers, saved });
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

    async answer(name, params, person) {
        try {
            this.open(); // tried again on every call until it reads
        } catch {
            throw Object.assign(new Error('unread'), { body: { message: "Kvell couldn't read what it keeps. Please try again in a minute." } });
        }
        this.know(person);
        // One call at a time: nothing below waits on anything outside this place, so no other call starts
        // between choosing who is asking and writing what they changed.
        this.door.actAs(person.id);
        const host = kvellHost(this.door, { me: person.id, deliver: deliverCloud });
        const value = await host.call(name, params);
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
        return value;
    }

    async fetch(request) {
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
