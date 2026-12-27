/**
 * The record keeper in Rust, as built (core/door/kvellDoor.wasm), answers through core/door/rustDoor.ts as
 * the door in memory does: every door case (core/door/cases/staticresources/KvellDoorCases.json) played as
 * scripts/memoryDoor.test.js plays it, save those core/engine/door/tests/cases.rs still lists as pending,
 * which may fail only by the keeper saying it can't do that yet. Run with
 * `node --no-warnings --test core/door/rustDoor.test.mjs`. Every name is invented.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { rustDoor } from './rustDoor.ts';
import { memoryDoor } from './memoryDoor.js';
import { kvellHost } from './host.ts';

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const wasm = new WebAssembly.Module(fs.readFileSync(here('./kvellDoor.wasm')));
const table = JSON.parse(fs.readFileSync(here('./cases/staticresources/KvellDoorCases.json'), 'utf8'));
const NOT_BUILT = "Kvell's record keeper in Rust can't do this yet";

/** The cases the keeper in Rust can't answer yet: one list, the one its own case runner keeps. */
const PENDING = new Set(
    [...fs.readFileSync(here('../engine/door/tests/cases.rs'), 'utf8').match(/const PENDING: &\[&str\] = &\[([\s\S]*?)\];/)[1].matchAll(/^\s*"((?:[^"\\]|\\.)*)",?$/gm)]
        .map((m) => JSON.parse(`"${m[1]}"`))
);

const clone = (x) => JSON.parse(JSON.stringify(x));

/** Whether `have` holds what `want` says, as Jest's toMatchObject. */
function matches(have, want) {
    if (Array.isArray(want)) return Array.isArray(have) && have.length === want.length && want.every((w, i) => matches(have[i], w));
    if (want && typeof want === 'object') return Boolean(have) && typeof have === 'object' && Object.entries(want).every(([k, w]) => matches(have[k], w));
    return Object.is(have, want);
}

/** The table's records at their own location, with the other location's beside them. */
function twoLocations() {
    const records = clone(table.records);
    for (const list of ['ageGroups', 'rooms', 'teachers', 'programs', 'programDays', 'specialDays']) for (const r of records[list]) r.Center__c = 'c1';
    for (const [list, more] of Object.entries(clone(table.also))) records[list] = [...(records[list] ?? []), ...more];
    return records;
}

/** The case's `gone` records removed outside Kvell, as Salesforce's recycle bin keeps them. */
function removeGone(records, gone) {
    const removed = [];
    for (const id of gone) {
        const [list, r] = Object.entries(records).flatMap(([l, rs]) => rs.filter((x) => x.Id === id).map((x) => [l, x]))[0] ?? [];
        if (!r) throw new Error(`'gone' names ${id}, which isn't one of the table's records.`);
        records[list] = records[list].filter((x) => x !== r);
        removed.push([id, r.Center__c ?? null]);
    }
    return removed;
}

/** One case played, as scripts/memoryDoor.test.js plays it: what didn't hold. */
function play(c) {
    const records = c.empty ? {} : c.also ? twoLocations() : clone(table.records);
    // `set`: fields of the table's records changed before the case (null takes the field away): list, then id.
    for (const [list, byId] of Object.entries(c.set ?? {})) {
        for (const [id, fields] of Object.entries(byId)) {
            const r = records[list].find((x) => x.Id === id);
            for (const [field, value] of Object.entries(fields)) {
                if (value === null) delete r[field];
                else r[field] = value;
            }
        }
    }
    const removed = removeGone(records, c.gone ?? []);
    // The center's last ID number: the table's, the second location's with `also`, or the case's own (DATA-64).
    const idLast = c.startLast ?? (c.empty ? 0 : c.also ? table.alsoLast : table.last);
    const door = rustDoor(records, { wasm, me: 'u1', users: table.users, overseers: c.overseers ?? [], saved: { idLast, ...(removed.length ? { removed } : {}) } });
    const startSeen = door.now();
    const made = [];
    const refs = {};
    const resolve = (x) => JSON.parse(JSON.stringify(x), (k, v) => {
        if (typeof v !== 'string' || !v.startsWith('$made.')) return v;
        if (!(v.slice(6) in refs)) throw new Error(`no earlier change made ${v}`);
        return refs[v.slice(6)];
    });
    // '$last', '$first', '$<n>': the history entry an earlier change made.
    const entry = (n) => (n === '$last' ? made.at(-1) : n === '$first' ? made[0] : made[Number(n.slice(1)) - 1]);
    // An Undo, a Send (as KvellController.sendMessages) or a change with when its records were read.
    const send = (change, seen, by) => {
        if (change.send) return door.send(change.send, change.label, { by });
        if (change.undo) return door.apply({ ...change, undo: entry(change.undo) }, { by });
        return door.apply({ seen, ...change }, { by });
    };
    for (const e of c.earlier ?? []) {
        const answer = send(resolve(e.change), door.now(), e.by);
        if (answer.ok !== true) return [`an earlier change was answered ${JSON.stringify(answer)}`];
        made.push(answer.entryId);
        Object.assign(refs, answer.ids);
    }
    // 'same': the second the last earlier change was saved in.
    const seen = c.seen === 'start' ? startSeen : c.seen === 'same' ? door.history.at(-1).at : door.now();
    const answer = send(resolve(c.change), seen, 'u1');
    Object.assign(refs, answer.ids ?? {}); // what this change made too, for the fields it is checked by
    // What this keeper must answer: the case's own, or what it names for this keeper on purpose (`keepers`).
    const want = { ...c, ...(c.keepers?.rust ?? {}) };
    const wrong = [];
    if (!matches(answer, want.answer)) wrong.push(`answered ${JSON.stringify(answer)}`);
    const all = door.records;
    // HIST-27: after an erasure, nothing the keeper holds, in any record or history entry, still says what was erased.
    const kept = JSON.stringify([all, door.history]).toLowerCase();
    for (const text of want.absent ?? []) if (kept.includes(text.toLowerCase())) wrong.push(`${text} is still kept`);
    if ('last' in want && door.state().idLast !== want.last) wrong.push(`the center's last is ${door.state().idLast}`);
    for (const [list, count] of Object.entries(want.counts ?? {})) if ((all[list] ?? []).length !== count) wrong.push(`${list}: ${(all[list] ?? []).length} records, not ${count}`);
    for (const [list, byId] of Object.entries(want.fields ?? {})) {
        for (const [named, fields] of Object.entries(byId)) {
            const id = named.startsWith('$made.') ? refs[named.slice(6)] : named; // a record an earlier change or this one made
            const rows = all[list] ?? [];
            const fine = id === '$only' ? rows.length === 1 && matches(rows[0], fields) : matches(rows.find((r) => r.Id === id), fields);
            if (!fine) wrong.push(`${list} ${id} isn't ${JSON.stringify(fields)}`);
        }
    }
    if (want.history && !matches(door.history, want.history.map((e) => ('undoes' in e && e.undoes !== null ? { ...e, undoes: entry(e.undoes) } : e)))) {
        wrong.push(`the history is ${JSON.stringify(door.history)}`);
    }
    if (c.madeAt && (door.history.at(-1)?.location !== c.madeAt || all.ageGroups.at(-1)?.Center__c !== c.madeAt)) wrong.push(`not made at ${c.madeAt}`);
    // A refusal leaves no history entry (HIST-6).
    if (!answer.ok && door.history.filter((e) => !e.undoes).length !== (c.earlier ?? []).filter((e) => !e.change.undo).length) wrong.push('a refusal left a history entry');
    return wrong;
}

test('the keeper in Rust, as built, answers every door case as memoryDoor does, save those pending', () => {
    for (const p of PENDING) assert.ok(table.cases.some((c) => c.name === p), `PENDING names ${p}, which isn't a case`);
    const failed = [];
    for (const c of table.cases) {
        let wrong;
        try {
            wrong = play(c);
        } catch (e) {
            wrong = [String(e.message)];
        }
        // Pending only for what isn't built: anything else wrong with it is a failure like any other.
        if (wrong.length && (!PENDING.has(c.name) || !wrong.some((w) => w.includes(NOT_BUILT)))) failed.push(`${c.name}: ${wrong.join('; ')}`);
    }
    assert.deepEqual(failed, [], `${failed.length} cases not answered as memoryDoor answers them`);
});

test('DATA-47 the keeper in Rust, as built, holds every field to the field contract: every field case, none pending', () => {
    assert.ok(table.fieldCases.length > 0);
    const failed = [];
    for (const c of table.fieldCases) {
        let wrong;
        try {
            wrong = play(c);
        } catch (e) {
            wrong = [String(e.message)];
        }
        if (wrong.length) failed.push(`${c.name}: ${wrong.join('; ')}`);
    }
    assert.deepEqual(failed, [], `${failed.length} field cases not answered as the contract says`);
});

test('what the keeper in Rust keeps reads as memoryDoor keeps it: records, history and state, after the same changes', () => {
    const c = table.cases.find((x) => !PENDING.has(x.name) && (x.earlier ?? []).length && x.answer?.ok === true);
    const both = [memoryDoor(clone(table.records), { me: 'u1', users: table.users }), rustDoor(clone(table.records), { wasm, me: 'u1', users: table.users })];
    const answers = both.map((door) => {
        const refs = {};
        const resolve = (x) => JSON.parse(JSON.stringify(x), (k, v) => (typeof v === 'string' && v.startsWith('$made.') ? refs[v.slice(6)] : v));
        return [...c.earlier, { change: c.change }].map((e) => {
            const answer = door.apply({ seen: door.now(), ...resolve(e.change) }, { by: e.by });
            Object.assign(refs, answer.ids ?? {});
            return answer;
        });
    });
    assert.deepEqual(clone(answers[1]), clone(answers[0]));
    const [mem, rust] = both;
    assert.deepEqual(clone(rust.records), clone(mem.records));
    assert.deepEqual(clone(rust.history), clone(mem.history));
    assert.deepEqual(rust.state(), clone(mem.state()));
    assert.equal(rust.now(), mem.now());
});

test('HIST-27 the entries an erasure rewrote are said whole, as memoryDoor says them, until the place says they are kept; a refused erasure rewrites none', () => {
    const c = table.cases.find((x) => x.name.startsWith('HIST-25 HIST-26 HIST-27'));
    const records = clone(table.records);
    for (const [list, byId] of Object.entries(c.set)) for (const [id, fields] of Object.entries(byId)) Object.assign(records[list].find((x) => x.Id === id), fields);
    const both = [memoryDoor(clone(records), { me: 'u1', users: table.users }), rustDoor(clone(records), { wasm, me: 'u1', users: table.users })];
    const seen = both.map((door) => {
        const refs = {};
        const resolve = (x) => JSON.parse(JSON.stringify(x), (k, v) => (typeof v === 'string' && v.startsWith('$made.') ? refs[v.slice(6)] : v));
        for (const e of c.earlier) Object.assign(refs, door.apply({ seen: door.now(), ...resolve(e.change) }, { by: e.by }).ids ?? {});
        const refusedErase = door.apply({ seen: door.now(), ...c.change, name: 'Someone Else' });
        const none = door.rewrittenEntries();
        const answer = door.apply({ seen: door.now(), ...c.change });
        const rewritten = door.rewrittenEntries();
        door.keptRewritten();
        return { refusedErase, none, answer, rewritten, after: door.rewrittenEntries(), load: door.load(null, null, 'c1').canErase };
    });
    assert.equal(seen[0].rewritten.length, c.earlier.length);
    assert.deepEqual(seen[0].none, []);
    assert.deepEqual(seen[0].after, []);
    assert.deepEqual(clone(seen[1]), clone(seen[0]));
});

test('CLOUD-3 an admin added to `users` and `overseers` while the door is open is known from the next call, as memoryDoor knows them', () => {
    const records = twoLocations();
    for (const c of records.centers) if (c.Id === 'c2') Object.assign(c, { Only_People_Chosen__c: true, OwnerId: 'u1' });
    // As cloudflare/place.ts opens its door, then adds to the same objects as admins sign in (`know`).
    const open = (make, extra) => {
        const users = { u1: 'Dana' };
        const overseers = ['u1'];
        return { users, overseers, door: make(clone(records), { ...extra, me: null, users, overseers }) };
    };
    const both = [open(memoryDoor, {}), open(rustDoor, { wasm })];
    const answers = both.map(({ users, overseers, door }) => {
        const before = door.load(null, null, 'c1', null, { by: 'u1' }).locations;
        users.u2 = 'Jordan';
        overseers.push('u2');
        users.u1 = 'Dana R';
        const change = door.apply({ seen: door.now(), location: 'c1', label: 'Changed Toddlers 1', steps: [{ op: 'update', o: 'Kvell_Room__c', id: 'r1', name: 'Toddlers 1', fields: { Child_Count__c: 7 } }] }, { by: 'u2' });
        return { before, change, by: door.history.at(-1).by, locations: door.load(null, null, 'c2', null, { by: 'u2' }).locations, whoCanOpen: door.whoCanOpen('c2', { by: 'u1' }) };
    });
    assert.equal(answers[1].by, 'Jordan');
    assert.equal(answers[1].locations.length, 2);
    assert.deepEqual(clone(answers[1]), clone(answers[0]));
});

test('an email added or changed while the door is open is known from the next call, as memoryDoor knows it', () => {
    const access = { zone: 'UTC', parts: [], users: [{ Id: 'u1', Person: 'p1', Super: true }], positions: [], letIns: [], requests: [], record: [] };
    const answers = [memoryDoor, rustDoor].map((make) => {
        const users = { u1: 'Sam' };
        const emails = { u1: 'sam@example.invalid' };
        const door = make({}, { wasm, me: 'u1', users, emails, overseers: [], saved: { touched: [], chosen: [], removed: [], access } });
        const seen = () => clone(door.accessPage().people);
        const alone = seen();
        Object.assign(users, { u2: 'Sam' });
        Object.assign(emails, { u2: 'other@example.invalid' });
        const two = seen();
        emails.u1 = 'new@example.invalid';
        return [alone, two, seen()];
    });
    assert.deepEqual(answers[0].map((people) => people.map((p) => p.email)), [[undefined], ['sam@example.invalid', 'other@example.invalid'], ['new@example.invalid', 'other@example.invalid']]);
    assert.deepEqual(answers[1], answers[0]);
});

test('someone whose name is taken out is forgotten, and known again by a new sign-in of the same name, as memoryDoor does', () => {
    const access = {
        zone: 'UTC', parts: [], positions: [], letIns: [], requests: [], record: [],
        users: [{ Id: 'u1', Person: 'p1', Super: true }, { Id: 'u2', Person: 'p2', Super: false, Removed: true }, { Id: 'u3', Person: 'p2', Super: false, Removed: true }]
    };
    const answers = [memoryDoor, rustDoor].map((make) => {
        const users = { u1: 'Dana Example', u2: 'Sam Example', u3: 'Sam Example', u4: 'Kai Example' };
        const emails = { u1: 'dana@example.invalid', u2: 'sam@example.invalid', u3: 'other@example.invalid' };
        const door = make({}, { wasm, me: 'u1', users, emails, overseers: [], saved: { touched: [], chosen: [], removed: [], access } });
        const seen = () => clone(door.accessPage().people);
        const refused = clone(door.changeAccess({ do: 'eraseName', user: 'u4' }));
        const whole = [seen(), clone(users), clone(emails)];
        const done = clone(door.changeAccess({ do: 'eraseName', user: 'u2' }));
        const out = [seen(), clone(users), clone(emails)];
        Object.assign(users, { u2: 'Sam Example', u5: 'Sam Example' });
        Object.assign(emails, { u2: 'sam@example.invalid', u5: 'third@example.invalid' });
        return { refused, whole, done, out, again: seen() };
    });
    const [is] = answers;
    assert.equal(is.refused.why, 'gone');
    assert.deepEqual(is.whole[0].map((p) => p.name), ['Dana Example', 'Sam Example', 'Sam Example', 'Kai Example']);
    assert.equal(is.done.ok, true);
    assert.deepEqual(is.out[0].map((p) => [p.id, p.name]), [['u1', 'Dana Example'], ['u4', 'Kai Example'], ['u2', null], ['u3', null]]);
    assert.deepEqual(is.out.slice(1), [{ u1: 'Dana Example', u4: 'Kai Example' }, { u1: 'dana@example.invalid' }]);
    assert.deepEqual(is.again.filter((p) => p.name === 'Sam Example').map((p) => [p.id, p.erased, p.email]), [['u2', true, 'sam@example.invalid'], ['u5', undefined, 'third@example.invalid']]);
    assert.deepEqual(answers[1], answers[0]);
});

test('the history read through rustDoor stays what the keeper holds, as memoryDoor\'s does, through many changes, refusals and Undo', () => {
    const both = [memoryDoor(clone(table.records), { me: 'u1', users: table.users }), rustDoor(clone(table.records), { wasm, me: 'u1', users: table.users })];
    const [mem, rust] = both;
    const held = rust.history;
    for (let i = 0; i < 60; i += 1) {
        for (const door of both) {
            const seen = i % 7 === 3 ? new Date(Date.parse(door.now()) - 60000).toISOString() : door.now();
            const got = door.apply({ seen, label: `Change ${i}`, steps: [{ op: 'update', o: 'Kvell_Room__c', id: 'r1', name: 'Toddlers 1', fields: { Child_Count__c: i % 12 } }] }, { by: i % 2 ? 'u2' : 'u1' });
            if (i % 10 === 5 && got.ok) door.apply({ undo: got.entryId }, { by: i % 2 ? 'u2' : 'u1' });
            door.wait(1000);
        }
        assert.deepEqual(clone(rust.history), clone(mem.history), `after change ${i}`);
    }
    assert.ok(mem.history.length > 51, 'nine of the sixty refused, as changed since; each Undo adds an entry');
    assert.notEqual(rust.history, rust.history, 'never held here: each read asks the keeper (CLOUD-7)');
    assert.deepEqual(clone(held), clone(mem.history).slice(0, held.length));
    // A door opened again from what it kept reads the same history whole.
    const again = rustDoor(clone(rust.records), { wasm, me: 'u1', users: table.users, saved: { ...rust.state(), history: clone(rust.history) } });
    assert.deepEqual(clone(again.history), clone(mem.history));
});

/** Cloudflare's way to send (cloudflare/place.ts, CLOUD-5), as scripts/doorSaved.test.js gives it. */
const DELIVER = { cloud: (m) => (m.Channel__c === 'Copy' ? { status: 'Sent', result: 'Copied and sent by the admin.' } : { status: 'Failed', result: "This Kvell can't send email yet." }) };
/** One call as scripts/doorSaved.test.js made it. */
const SAVED_CALL = {
    apply: (door, c) => door.apply(c.change, { by: c.by }),
    load: (door, c) => door.load(...c.args, { by: c.by }),
    whoCanOpen: (door, c) => door.whoCanOpen(c.args[0], { by: c.by }),
    send: (door, c) => door.send(c.args[0], c.args[1], { by: c.by, deliver: DELIVER[c.args[2]] }),
    filePart: (door, c) => door.file.part(c.args[0], c.args[1], null, { by: c.by }),
    fileLook: (door, c) => door.file.look(c.args[0], c.args[1]),
    fileSoFar: (door, c) => door.file.soFar(c.args[0], { by: c.by })
};
const kept = (door) => JSON.stringify({ records: door.records, history: door.history, state: door.state() });
async function playSaved(door, calls, part) {
    for (const [i, c] of calls.entries()) {
        let got;
        try {
            got = { answer: await SAVED_CALL[c.call](door, c) };
        } catch (e) {
            got = { error: e.message };
        }
        assert.equal(JSON.stringify(got), JSON.stringify('error' in c ? { error: c.error } : { answer: c.answer }), `${part} call ${i + 1} (${c.call})`);
    }
}

test('through rustDoor, the keeper answers and keeps what memoryDoor wrote down, byte for byte, sends and Kvell files included', async () => {
    const files = ['saved.json', 'saved-more.json', 'saved-covers.json'];
    for (const file of files) {
        const saved = JSON.parse(fs.readFileSync(here(`../engine/door/tests/${file}`), 'utf8'));
        const door = rustDoor(clone(saved.records), { wasm, ...saved.options });
        await playSaved(door, saved.calls, file);
        assert.equal(kept(door), JSON.stringify(saved.after), `${file}: what it keeps`);
        if (!saved.again) continue;
        const again = rustDoor(clone(saved.after.records), { wasm, ...saved.options, saved: { ...saved.after.state, history: clone(saved.after.history) } });
        await playSaved(again, saved.again.calls, `${file}, opened again`);
        assert.equal(kept(again), JSON.stringify(saved.again.after), `${file}: what it keeps, opened again`);
    }
});

/** Three draft messages, written as the Messages screen writes them. */
function drafted(make, extra) {
    const door = make(clone(table.records), { ...extra, me: 'u1', users: table.users });
    const wrote = door.apply({ seen: door.now(), label: 'Wrote 3 messages', area: 'Messages', steps: ['t1', 't2', 't3'].map((t, i) => ({ op: 'create', o: 'Kvell_Message__c', ref: `m${i + 1}`, fields: { Teacher__c: t, Date__c: '2026-12-08', Status__c: 'Draft', Channel__c: 'Copy' } })) });
    return { door, ids: Object.values(wrote.ids) };
}

test('MSG-12 a way to send that throws stops the send there, as memoryDoor stops, and the door goes on', () => {
    const both = [drafted(memoryDoor, {}), drafted(rustDoor, { wasm })].map(({ door, ids }) => {
        let n = 0;
        const deliver = () => {
            n += 1;
            if (n === 2) throw new Error('boom');
            return null;
        };
        assert.throws(() => door.send(ids, 'Sent 3 messages', { by: 'u1', deliver }), /^Error: boom$/);
        const after = clone({ records: door.records, history: door.history, state: door.state() });
        const again = door.send(ids, 'Sent 3 messages', { by: 'u1' });
        return { after, again, records: clone(door.records), history: clone(door.history) };
    });
    assert.equal(both[1].after.records.messages.filter((m) => m.Status__c === 'Sent').length, 1);
    assert.deepEqual(both[1], both[0]);
});

test('MSG-12 a way to send that asks the door back is refused in plain words, and the door goes on', () => {
    const { door, ids } = drafted(rustDoor, { wasm });
    assert.throws(() => door.send(ids, 'Sent 3 messages', { by: 'u1', deliver: () => door.state() }), /can't be asked \(state\) while it is answering another call/);
    assert.equal(door.records.messages.filter((m) => m.Status__c === 'Draft').length, 3);
    assert.equal(door.send(ids, 'Sent 3 messages', { by: 'u1' }).ok, true);
    assert.equal(door.records.messages.filter((m) => m.Status__c === 'Sent').length, 3);
});

test('MSG-12 a way to send whose answer can\'t be written (1n) stops the send there, and the door goes on', () => {
    const { door, ids } = drafted(rustDoor, { wasm });
    assert.throws(() => door.send(ids, 'Sent 3 messages', { by: 'u1', deliver: () => ({ status: 1n, result: 'x' }) }), TypeError);
    const getter = { get status() { throw new Error('no status'); }, result: 'x' };
    assert.throws(() => door.send(ids, 'Sent 3 messages', { by: 'u1', deliver: () => getter }), /no status/);
    assert.equal(door.records.messages.filter((m) => m.Status__c === 'Draft').length, 3);
    assert.equal(door.send(ids, 'Sent 3 messages', { by: 'u1' }).ok, true);
});

test('MSG-12 a send asked for inside the place\'s way to send is refused, and the outer send keeps its way', () => {
    const { door, ids } = drafted(rustDoor, { wasm });
    let refused = null;
    const sent = door.send(ids, 'Sent 3 messages', {
        by: 'u1',
        deliver: () => {
            try {
                door.send(ids, 'Inner', { by: 'u1', deliver: () => ({ status: 'Sent', result: 'inner' }) });
            } catch (e) {
                refused = e.message;
            }
            return { status: 'Sent', result: 'outer' };
        }
    });
    assert.match(refused, /can't be asked \(send\) while it is answering another call/);
    assert.deepEqual(sent.results.map((r) => r.result), ['outer', 'outer', 'outer']);
});

test('a clock that throws fails that call only: the door is as it was before it, and goes on once the clock does', () => {
    let broken = false;
    const clock = () => {
        if (broken) throw new Error('the clock stopped');
        return Date.UTC(2026, 11, 7, 14, 0);
    };
    const door = rustDoor(clone(table.records), { wasm, me: 'u1', users: table.users, clock });
    const change = (n) => ({ seen: door.now(), label: `Change ${n}`, steps: [{ op: 'update', o: 'Kvell_Room__c', id: 'r1', name: 'Toddlers 1', fields: { Child_Count__c: n } }] });
    assert.equal(door.apply(change(5)).ok, true);
    const before = JSON.stringify([door.records, door.history, door.state()]);
    const seen = change(6);
    broken = true;
    assert.throws(() => door.apply(seen), /the clock stopped/);
    assert.throws(() => door.apply(seen), /the clock stopped/);
    broken = false;
    assert.equal(JSON.stringify([door.records, door.history, door.state()]), before);
    assert.equal(door.apply(change(7)).ok, true);
    assert.equal(door.records.rooms.find((r) => r.Id === 'r1').Child_Count__c, 7);
});

test('CLOUD-7 a door opened with more history than goes in at once holds all of it as kept, gives only new entries when asked, and learns what was removed from it', () => {
    const mem = memoryDoor(clone(table.records), { me: 'u1', users: table.users });
    const note = 'x'.repeat(2000);
    for (let n = 0; n < 400; n++) mem.apply({ seen: mem.now(), label: `Change ${n} ${note}`, steps: [{ op: 'update', o: 'Kvell_Room__c', id: 'r1', fields: { Child_Count__c: n % 12 } }] });
    mem.apply({ seen: mem.now(), steps: [{ op: 'delete', o: 'Kvell_Age_Group__c', id: 'g2' }] }); // a room is never removed (ACCESS-3)
    assert.ok(JSON.stringify(mem.history).length > 3 * 256 * 1024); // several parts
    const { removed, ...state } = mem.state();
    for (const saved of [{ ...state, removed, history: mem.history }, { ...state, history: mem.history }]) {
        const door = rustDoor(clone(mem.records), { wasm, me: 'u1', users: table.users, saved: clone(saved) });
        assert.deepEqual(door.history, mem.history);
        assert.deepEqual(door.state(), mem.state());
        assert.deepEqual(door.historySince(mem.history.length), []);
        door.apply({ seen: door.now(), steps: [{ op: 'update', o: 'Kvell_Room__c', id: 'r1', fields: { Child_Count__c: 3 } }] });
        assert.deepEqual(door.historySince(mem.history.length).map((e) => e.records[0].after), [{ Child_Count__c: 3 }]);
    }
});

test('CLOUD-7 records and state read as only what changed since are what reading all of them gives, through refusals, removals, Undo, failed calls and long runs unread', () => {
    let broken = false;
    const clock = () => {
        if (broken) throw new Error('the clock stopped');
        return Date.UTC(2026, 11, 7, 14, 0);
    };
    const open = (whole) => rustDoor(clone(table.records), { wasm, me: 'u1', users: table.users, clock, whole });
    const [door, all] = [open(false), open(true)];
    const both = (f) => [f(door), f(all)];
    const same = (what) => {
        assert.deepEqual(door.records, all.records, `records ${what}`);
        assert.deepEqual(door.state(), all.state(), `state ${what}`);
    };
    same('at first');
    const steps = [
        [{ op: 'update', o: 'Kvell_Room__c', id: 'r1', fields: { Child_Count__c: 5 } }],
        [{ op: 'create', o: 'Kvell_Absence__c', fields: { Teacher__c: 't1', Date__c: '2026-12-08' } }],
        [{ op: 'delete', o: 'Kvell_Age_Group__c', id: 'g2' }], // an age group: a room is never removed (ACCESS-3)
        [{ op: 'update', o: 'Kvell_Age_Group__c', id: 'g2', fields: { Children_Per_Teacher__c: 5 } }], // refused: removed
        [{ op: 'create', o: 'Kvell_Teacher__c', fields: { Name: 'Kim Sample', Role__c: 'Float' } }]
    ];
    for (const [i, s] of steps.entries()) {
        both((d) => d.apply({ seen: d.now(), steps: s }));
        same(`after step ${i + 1}`);
    }
    both((d) => d.apply({ undo: d.history.at(-1).id }));
    same('after Undo');
    broken = true;
    for (const d of [door, all]) assert.throws(() => d.apply({ seen: '2026-12-07T14:00:00.000Z', steps: steps[1] }), /the clock stopped/);
    broken = false;
    same('after a failed call');
    // Many changes with nothing read between: more than the keeper writes down, so read in full.
    for (let n = 0; n < 1500; n++) both((d) => d.apply({ seen: d.now(), steps: [{ op: 'update', o: 'Kvell_Room__c', id: 'r1', fields: { Child_Count__c: n % 12 } }] }));
    same('after a long run unread');
    both((d) => d.apply({ seen: d.now(), steps: [{ op: 'delete', o: 'Kvell_Absence__c', id: d.records.absences[0].Id }] }));
    same('after the last');
});

test('a call that fails in the place keeps what it set for later calls (the center\'s words), as memoryDoor keeps them', async () => {
    const said = await Promise.all([[memoryDoor, {}], [rustDoor, { wasm }]].map(async ([make, extra]) => {
        let broken = false;
        const clock = () => {
            if (broken) throw new Error('the clock stopped');
            return Date.UTC(2026, 11, 7, 14, 0);
        };
        const door = make(clone(table.records), { ...extra, me: 'u1', users: table.users, clock });
        const before = clone([door.records, door.history]);
        broken = true;
        assert.throws(() => door.apply({ seen: door.now(), words: { location: 'site' }, steps: [{ op: 'update', o: 'Kvell_Room__c', id: 'r1', fields: { Child_Count__c: 3 } }] }), /the clock stopped/);
        broken = false;
        assert.deepEqual(clone([door.records, door.history]), before);
        return door.file.part('c9', 'rooms').then(() => 'no error', (e) => e.message);
    }));
    assert.match(said[0], /site/);
    assert.equal(said[1], said[0]);
});

test('the keeper\'s clock: none moves only with changes; a real one is never behind', () => {
    const still = rustDoor({}, { wasm });
    assert.equal(still.now(), '2026-12-07T14:00:00.000Z');
    still.wait(60000);
    assert.equal(still.now(), '2026-12-07T14:01:00.000Z');
    const real = rustDoor({}, { wasm, start: Date.UTC(2026, 11, 7, 14), clock: () => Date.UTC(2027, 0, 4, 9, 30, 0, 500) });
    real.load(null, null, null);
    assert.equal(real.now(), '2027-01-04T09:30:00.000Z');
});

test('D93 TEACH-4 HIST-3 the keeper\'s clock started part way through a second keeps whole seconds, as memoryDoor\'s: the admin\'s own save, read again, never refuses their next', () => {
    const start = Date.UTC(2026, 11, 7, 14, 0, 0, 456);
    const records = { centers: [{ Id: 'c1', Name: 'Example Center' }], teachers: [{ Id: 't1', Name: 'Ana Example', Role__c: 'Lead', Active__c: true }] };
    const rust = rustDoor(JSON.parse(JSON.stringify(records)), { wasm, start, me: 'u1', users: { u1: 'Dana' } });
    const js = memoryDoor(JSON.parse(JSON.stringify(records)), { start, me: 'u1', users: { u1: 'Dana' } });
    for (const door of [rust, js]) {
        assert.equal(door.now(), '2026-12-07T14:00:00.000Z');
        for (const on of [false, true]) {
            const { now } = door.load(null, null, null);
            const answer = door.apply({ seen: now, label: 'Changed Ana Example', steps: [{ op: 'update', o: 'Kvell_Teacher__c', id: 't1', name: 'Ana Example', fields: { Active__c: on } }] });
            assert.equal(answer.ok, true, JSON.stringify(answer));
        }
    }
});

test('HIST-3 "changed since you opened it" in the center\'s time zone, as memoryDoor says it; a zone Intl doesn\'t know reads as UTC', () => {
    for (const zone of ['America/Chicago', 'Not/A_Zone']) {
        const say = (make) => {
            const records = clone(table.records);
            records.centers[0].Time_Zone__c = zone;
            const door = make(records);
            const seen = door.now();
            door.wait(3 * 86400000);
            const room = records.rooms[0];
            assert.equal(door.apply({ seen: door.now(), steps: [{ op: 'update', o: 'Kvell_Room__c', id: room.Id, fields: { Name: 'Renamed' }, name: room.Name }] }, { by: 'u2' }).ok, true);
            return door.apply({ seen, steps: [{ op: 'update', o: 'Kvell_Room__c', id: room.Id, fields: { Name: 'Again' }, name: room.Name }] });
        };
        const mem = say((r) => memoryDoor(r, { me: 'u1', users: table.users }));
        const rust = say((r) => rustDoor(r, { wasm, me: 'u1', users: table.users }));
        assert.equal(mem.kind, 'changed');
        assert.deepEqual(rust, mem);
    }
});

test('each door keeps its own: two doors from one module share nothing', () => {
    const a = rustDoor(clone(table.records), { wasm, me: 'u1', users: table.users });
    const b = rustDoor(clone(table.records), { wasm, me: 'u1', users: table.users });
    const room = table.records.rooms[0];
    assert.equal(a.apply({ seen: a.now(), steps: [{ op: 'update', o: 'Kvell_Room__c', id: room.Id, fields: { Name: 'Only in a' }, name: room.Name }] }).ok, true);
    assert.equal(a.records.rooms.find((r) => r.Id === room.Id).Name, 'Only in a');
    assert.equal(b.records.rooms.find((r) => r.Id === room.Id).Name, room.Name);
    assert.equal(b.history.length, 0);
});

test('what the keeper throws is thrown in its own words, never done half way', () => {
    assert.throws(() => rustDoor({}, {}), /given no WebAssembly module/);
    assert.throws(() => rustDoor({ rooms: 'not a list' }, { wasm }), (e) => e instanceof Error && !/couldn't be asked/.test(e.message));
    const door = rustDoor(clone(table.records), { wasm, me: null, users: table.users });
    assert.throws(() => door.apply({ seen: door.now(), steps: [] }), /without saying which admin is asking/);
    const before = JSON.stringify([door.records, door.history]);
    assert.throws(() => door.send('m1', 'Sent', { by: 'u1' }), /without a list of them/);
    assert.throws(() => door.whoCanOpen('c1'), /without saying which admin is asking/);
    assert.equal(JSON.stringify([door.records, door.history]), before);
});

/** A door whose instance of the keeper is handed to `use` (its exports, which it may change) as it is made. */
function doorWith(use, records, options) {
    const Real = WebAssembly.Instance;
    WebAssembly.Instance = function (module, imports) {
        const exports = { ...new Real(module, imports).exports };
        use(exports);
        return { exports };
    };
    try {
        return rustDoor(records, { wasm, ...options });
    } finally {
        WebAssembly.Instance = Real;
    }
}

test('CLOUD-7 a removal put back in its place, when a later step of its change is refused, reads as reading all of it gives', () => {
    const users = { u1: 'Dana', u2: 'Jordan', u3: 'Sam', u4: 'Lee' };
    const open = (whole) => rustDoor(clone(table.records), { wasm, me: 'u1', users, overseers: ['u1'], whole });
    const doors = [open(false), open(true), memoryDoor(clone(table.records), { me: 'u1', users, overseers: ['u1'] })];
    const who = (steps) => ({ location: 'c1', label: 'Who can open', steps: steps.map((how) => ({ op: 'whoOpens', id: 'c1', ...how })) });
    for (const d of doors) {
        for (const add of ['u2', 'u3', 'u4']) assert.equal(d.apply({ seen: d.now(), ...who([{ add }]) }).ok, true);
        d.state(); // held as it is now
        const refused = d.apply({ seen: d.now(), ...who([{ remove: 'u2' }, { add: 'u9' }]) });
        assert.equal(refused.ok, false);
        assert.match(refused.message, /isn't a Kvell admin/);
    }
    const [door, all, mem] = doors.map((d) => clone(d.state()));
    assert.deepEqual(door, all);
    assert.deepEqual(door, mem);
    assert.deepEqual(door.chosen, ['c1 u2', 'c1 u3', 'c1 u4']);
});

test('CLOUD-7 what host.ts shows of the history is found by the keeper, never read whole, and is what memoryDoor shows', async () => {
    let now = Date.UTC(2026, 11, 7, 14);
    const clock = () => now;
    const doors = [memoryDoor(twoLocations(), { me: 'u1', users: table.users, clock }), rustDoor(twoLocations(), { wasm, me: 'u1', users: table.users, clock })];
    for (const d of doors) {
        now = Date.UTC(2026, 11, 7, 14);
        const room = (n) => ({ seen: d.now(), location: n % 4 ? 'c1' : 'c2', label: `Change ${n}`, area: n % 3 ? 'Rooms' : 'Teachers', steps: [{ op: 'update', o: 'Kvell_Room__c', id: n % 4 ? 'r1' : 'xr', fields: { Child_Count__c: n % 12 } }] });
        for (let n = 0; n < 300; n++) {
            now += 7 * 60000; // across midnights in New York
            const got = d.apply(room(n));
            if (n % 50 === 9 && got.ok) {
                now += 60000;
                const undone = d.apply({ undo: got.entryId, location: 'c1' });
                assert.equal(undone.ok, true, JSON.stringify(undone));
            }
        }
    }
    const rust = doors[1];
    Object.defineProperty(rust, 'history', { get: () => assert.fail('host.ts read the history whole') });
    const hosts = doors.map((d) => kvellHost(d, { me: 'u1' }));
    const asks = [
        ['KvellController.changesSince', { since: '2026-12-07T14:00:00.000Z', locationId: 'c1' }],
        ['KvellController.changesSince', { since: '2026-12-08T09:30:00.000Z', locationId: 'c1' }],
        ['KvellController.changesSince', { since: '2026-12-09T09:30:00.000Z', locationId: null }],
        ...['2026-12-07', '2026-12-08', '2026-12-09'].flatMap((day) => [null, 'Rooms', 'Teachers'].map((area) => ['KvellController.loadHistory', { day, area, locationId: 'c1' }]))
    ];
    let shown = 0;
    for (const [name, params] of asks) {
        const [a, b] = await Promise.all(hosts.map((h) => h.call(name, clone(params))));
        assert.deepEqual(clone(b), clone(a), `${name} ${JSON.stringify(params)}`);
        shown += a.entries.length;
        if (a.entries.some((e) => e.undone)) shown += 1000;
    }
    assert.ok(shown > 1000); // something shown, an undone one among it
});

test('CLOUD-7 when the keeper itself fails (a trap), its door says so and answers nothing again; a refusal or the place throwing leaves it whole', () => {
    let trap = false;
    let fail = false;
    const door = doorWith(
        (x) => {
            const call = x.door_call;
            x.door_call = (...a) => {
                if (trap) throw new WebAssembly.RuntimeError('unreachable');
                return call(...a);
            };
        },
        clone(table.records),
        { me: 'u1', users: table.users, clock: () => {
            if (fail) throw new Error('the clock stopped');
            return Date.UTC(2026, 11, 7, 14);
        } }
    );
    const change = () => ({ seen: door.now(), steps: [{ op: 'update', o: 'Kvell_Room__c', id: 'r1', name: 'Toddlers 1', fields: { Child_Count__c: 4 } }] });
    assert.equal(door.apply({ seen: door.now(), steps: [{ op: 'update', o: 'Kvell_Room__c', id: 'r9', fields: {} }] }).ok, false);
    assert.throws(() => door.apply({ seen: door.now(), steps: [] }, { by: null }), /which admin/);
    fail = true;
    assert.throws(() => door.apply({ seen: '2026-12-07T14:00:00.000Z', steps: [] }), /the clock stopped/);
    fail = false;
    assert.equal(door.broken, false);
    const seen = change();
    trap = true;
    assert.throws(() => door.apply(seen), WebAssembly.RuntimeError);
    trap = false;
    assert.equal(door.broken, true);
    assert.throws(() => door.now(), /failed and can't answer again/);
});

test('CLOUD-7 names a refused request sends, however long or many, leave the keeper\'s memory as it was', () => {
    let memory = null;
    const door = doorWith((x) => (memory = x.memory), clone(table.records), { me: 'u1', users: table.users });
    const hostile = (n, size) => {
        const fields = {};
        for (let i = 0; i < 50; i++) fields[`${n}:${i}:`.padEnd(size, 'x')] = 1;
        return door.apply({ seen: door.now(), steps: [{ op: 'update', o: 'Kvell_Room__c', id: 'r1', name: 'Toddlers 1', fields }] });
    };
    for (const size of [100 * 1024, 30]) {
        // The first few take what room requests that size need; after that, nothing more.
        for (let n = 0; n < 10; n++) assert.equal(hostile(`first ${n} ${size}`, size).ok, false);
        const after = memory.buffer.byteLength;
        for (let n = 0; n < 40; n++) assert.equal(hostile(`${n} ${size}`, size).ok, false);
        assert.equal(memory.buffer.byteLength, after, `names of ${size} bytes`);
    }
});

test('CLOUD-7 after a change, the records and state read carry only what changed since, never all of them', () => {
    const answers = []; // [call, answer] as the keeper wrote them
    const door = doorWith(
        (x) => {
            const call = x.door_call;
            const text = (ptr, len) => new TextDecoder().decode(new Uint8Array(x.memory.buffer, ptr, len));
            x.door_call = (n, nLen, a, aLen) => {
                const name = text(n, nLen);
                const status = call(n, nLen, a, aLen);
                if (name.endsWith('.since')) answers.push([name, JSON.parse(text(x.kvell_result_ptr(), x.kvell_result_len()))]);
                return status;
            };
        },
        clone(table.records),
        { me: 'u1', users: table.users, saved: { touched: [], chosen: [], removed: [] } }
    );
    door.records;
    door.state();
    answers.length = 0;
    assert.equal(door.apply({ seen: door.now(), steps: [{ op: 'update', o: 'Kvell_Room__c', id: 'r1', name: 'Toddlers 1', fields: { Child_Count__c: 3 } }] }).ok, true);
    assert.equal(door.records.rooms.find((r) => r.Id === 'r1').Child_Count__c, 3);
    door.state();
    const [[recordsCall, records], [stateCall, state]] = answers;
    assert.deepEqual([recordsCall, stateCall], ['records.since', 'state.since']);
    assert.deepEqual(Object.keys(records), ['patch']);
    assert.deepEqual(Object.keys(records.patch), ['rooms']); // only the list that changed
    assert.deepEqual(Object.keys(state), ['patch']);
    assert.deepEqual(state.patch.touched.length, 1);
});

test('CLOUD-7 a lone half of a UTF-16 pair is stored as U+FFFD by the keeper in Rust, and kept as it is by memoryDoor', () => {
    const name = 'Ana \ud800 Example';
    const [mem, rust] = [memoryDoor(clone(table.records), { me: 'u1', users: table.users }), rustDoor(clone(table.records), { wasm, me: 'u1', users: table.users })];
    for (const d of [mem, rust]) assert.equal(d.apply({ seen: d.now(), steps: [{ op: 'create', o: 'Kvell_Teacher__c', fields: { Name: name, Role__c: 'Lead' } }] }).ok, true);
    assert.equal(mem.records.teachers.at(-1).Name, name);
    assert.equal(rust.records.teachers.at(-1).Name, 'Ana � Example');
});

// ---------- a center moved over (docs/engineering/access-door.md) ----------

const accessTable = JSON.parse(fs.readFileSync(here('./cases/staticresources/KvellAccessDoorCases.json'), 'utf8'));
const optionsOf = (base) => clone({ me: null, users: base.users, emails: base.emails ?? {}, overseers: base.overseers ?? [], left: base.left ?? [], saved: base.state });
/** One call of the table, as scripts/accessDoor.test.js plays it. */
function playAccess(door, { by, do: name, with: given }) {
    const as = { by };
    try {
        if (name === 'load') return clone(door.load(given?.from ?? null, given?.to ?? null, given?.location ?? null, null, as));
        if (name === 'whoCanOpen') return clone(door.whoCanOpen(given?.location ?? given, as));
        if (name === 'accessPage') return clone(door.accessPage(as));
        if (name === 'findToErase') return clone(door.findToErase(given.name, given.number, as));
        if (name === 'changePerson') return clone(door.changePerson(given, as));
        if (name === 'jobsOf') return clone(door.jobsOf(given.job, as));
        if (name === 'look') return door.file.look(given.location, given.since, as);
        return clone(name === 'changeAccess' ? door.changeAccess(given, as) : door.apply(given, as));
    } catch (e) {
        return { throws: e.message };
    }
}

test('the keeper in Rust, as built, answers every case of access at the door, and keeps what it says, read whole or as only what changed', async () => {
    assert.ok(accessTable.cases.length > 0);
    for (const c of accessTable.cases) {
        for (const whole of [false, true]) {
            const base = accessTable.bases[c.base];
            const door = rustDoor(clone(base.records), { wasm, whole, ...optionsOf(base) });
            for (const call of c.earlier ?? []) playAccess(door, call);
            const kept = () => clone({ records: door.records, history: door.history, access: door.state().access ?? null, joined: door.state().joined ?? null });
            const before = kept();
            assert.deepEqual(clone(await playAccess(door, c.call)), c.answer, c.name);
            if (c.access) assert.deepEqual(kept().access, c.access, c.name);
            if (c.keeps) {
                const { records, history, joined } = kept();
                assert.deepEqual({ joined, numbers: Object.fromEntries(records.teachers.map((t) => [t.Id, t.Employee_Number__c])), history: history.map(({ location, label, byId }) => ({ location, label, byId })), idLast: door.state().idLast }, c.keeps, c.name);
            }
            if (c.unchanged) assert.deepEqual(kept(), before, c.name);
            assert.equal('access' in door.state(), 'access' in base.state, c.name);
        }
    }
});

test('a location named with a number is moved over by either keeper, its name the digits', () => {
    const options = { me: null, users: { u1: 'Dana Example' }, overseers: ['u1'], start: Date.UTC(2026, 11, 23, 12) };
    const records = { centers: [{ Id: 'c1', Name: 'Maple', Time_Zone__c: 'America/New_York' }] };
    for (const d of [memoryDoor(clone(records), clone(options)), rustDoor(clone(records), { wasm, ...clone(options) })]) {
        assert.equal(d.apply({ seen: d.now(), location: 'c1', steps: [{ op: 'update', o: 'Kvell_Center__c', id: 'c1', fields: { Name: 12 } }] }, { by: 'u1' }).ok, true);
        const answers = { Keep: [{ User: 'u1', Yes: true }], Supers: [{ User: 'u1', Yes: true }], One: true, Name: 'Example center' };
        const from = { by: 'u1', old: [], came: ['u1'] };
        const look = d.moveLook(answers, from);
        assert.deepEqual([look.facts.Locations[0].Name, look.answer.Stop, look.answer.Ask], ['12', null, []]);
        const over = d.moveOver(answers, { ...from, text: look.text });
        assert.equal(over.ok, true);
        assert.equal(d.moveCheck(over, { by: 'u1' }).locations[0].Name, '12');
    }
});

test('DATA-47 a message is edited by someone the keeper in Rust knows: not by someone whose name was taken out, though it still says so where it did', () => {
    const access = { parts: [{ Id: 'c1', Under: null }], users: ['u1', 'u2'].map((Id) => ({ Id, Person: `p${Id}`, Super: Id === 'u1', Removed: false })), positions: [], letIns: [{ Id: 'l1', User: 'u1', Part: 'c1', From: '2026-12-01', To: null }], requests: [], record: [], zone: 'America/New_York' };
    const records = { centers: [{ Id: 'c1', Name: 'Maple' }], teachers: [{ Id: 't1', Name: 'Ana Example', Employee_Number__c: '7' }], messages: ['m1', 'm2'].map((Id) => ({ Id, Teacher__c: 't1', Status__c: 'Draft', Channel__c: 'Copy' })) };
    const start = Date.UTC(2026, 11, 23, 12);
    const d = rustDoor(records, { wasm, me: 'u1', users: { u1: 'Dana', u2: 'Riley' }, start, saved: { time: start, n: 0, access } });
    const edited = (id, fields) => d.apply({ seen: d.now(), location: 'c1', steps: [{ op: 'update', o: 'Kvell_Message__c', id, fields }] });
    assert.equal(edited('m1', { Edited_By__c: 'u2' }).ok, true);
    for (const act of ['remove', 'eraseName']) assert.equal(d.changeAccess({ do: act, user: 'u2' }).ok, true);
    assert.equal(edited('m2', { Edited_By__c: 'u2' }).message, '"u2" doesn\'t work for Edited By. Nothing was saved.');
    assert.equal(edited('m1', { Subject__c: 'Tomorrow' }).ok, true);
    assert.deepEqual(d.records.messages.map((m) => m.Edited_By__c), ['u2', undefined]);
});

test('a center moved over goes by the real clock in every call, and its access goes back with a call that fails, as memoryDoor\'s does', async () => {
    let at = Date.UTC(2026, 11, 24, 4, 59, 57, 400); // just before midnight in New York, part way through a second
    let broken = false;
    const clock = () => {
        if (broken) throw new Error('the clock stopped');
        return at;
    };
    const access = {
        parts: [{ Id: 'c1', Under: null }],
        users: ['u1', 'u2', 'u3'].map((Id) => ({ Id, Person: `p${Id}`, Super: Id === 'u1' })),
        letIns: [{ Id: 'l1', User: 'u2', Part: 'c1', From: '2026-12-01', To: '2026-12-23' }, { Id: 'l2', User: 'u3', Part: 'c1', From: '2026-12-24' }],
        zone: 'America/New_York'
    };
    const records = { centers: [{ Id: 'c1', Name: 'Maple' }], teachers: [{ Id: 't1', Name: 'Ana Example', Employee_Number__c: '7' }], messages: ['m1', 'm2', 'm3'].map((Id) => ({ Id, Teacher__c: 't1', Status__c: 'Draft', Channel__c: 'Copy' })) };
    const options = () => ({ me: null, users: { u1: 'Dana', u2: 'Riley', u3: 'Sam' }, start: Date.UTC(2026, 11, 23, 12), clock, saved: { time: Date.UTC(2026, 11, 23, 12), n: 0, touched: [], chosen: [], removed: [], idLast: 7, access: clone(access) } });
    const [rust, js] = [rustDoor(clone(records), { wasm, ...options() }), memoryDoor(clone(records), options())];
    const calls = [
        (d, by) => d.file.part('c1', 'teachers', null, { by }),
        (d, by) => d.send(['m1'], 'Sent', { by }),
        (d, by) => d.send(['m2'], 'Sent', { by }),
        (d, by) => d.file.look('c1', '2026-12-01', { by }),
        (d, by) => d.file.soFar('file:a', { by }),
        (d, by) => d.load(null, null, 'c1', null, { by }),
        (d) => d.changeAccess({ do: 'ask', want: 'super', user: 'u2' }, { by: 'u1' }),
        (d) => d.accessPage({ by: 'u1' }),
        (d, by) => d.findToErase('Ana Example', '7', { by }),
        (d, by) => d.apply({ seen: d.now(), location: 'c1', steps: [{ op: 'create', o: 'Kvell_Room__c', fields: { Name: 'Bees' } }] }, { by }),
        (d, by) => d.whoCanOpen('c1', { by })
    ];
    const said = async (d, call, by) => {
        try {
            return clone((await call(d, by)) ?? null);
        } catch (e) {
            return { throws: e.message };
        }
    };
    const answers = [];
    for (const step of [0, 4000]) {
        at += step;
        for (const call of calls) {
            for (const by of ['u2', 'u3']) {
                answers.push(await said(js, call, by));
                assert.deepEqual(await said(rust, call, by), answers.at(-1));
                assert.deepEqual(clone(rust.state()), clone(js.state()), String(call));
            }
            at += 10; // well within a second
        }
    }
    assert.deepEqual([answers[0].more, answers[1].throws !== undefined, answers[22].throws !== undefined, answers[23].more], [false, true, true, false]); // the let-ins change at midnight
    const before = clone(rust.state());
    broken = true;
    assert.throws(() => rust.changeAccess({ do: 'addPosition', part: 'c1', title: 'Lead' }, { by: 'u1' }), /the clock stopped/);
    broken = false;
    assert.deepEqual(clone(rust.state()), before);
    // Half a character, in a field's name too, is never saved.
    for (const odd of [{ title: 'Lead \ud800' }, { title: 'Lead', '\udc00': 1 }]) {
        for (const d of [rust, js]) assert.equal(d.changeAccess({ do: 'addPosition', part: 'c1', ...odd }, { by: 'u1' }).why, 'unreadable');
    }
});

for (const create of [memoryDoor, rustDoor]) {
    test(create.name + ' blocks after rereading a pending refresh without writing a cover', async () => {
        const b = JSON.parse(fs.readFileSync(here('./cases/staticresources/KvellAccessDoorCases.json'), 'utf8')).bases['Holly, Ana at both'];
        const other = b.state.joined.find((job) => job.Job === 't2');
        const save = async (blocked) => {
            const door = create(clone(b.records), { wasm, me: null, users: b.users, overseers: b.overseers, saved: clone(b.state) });
            const date = '2026-12-29';
            const as = { by: 'lee' };
            const read = door.load(date, date, 'kids', null, as);
            const before = JSON.stringify([door.records, door.history]);
            const result = await door.apply({ label: 'Cover', area: 'Coverage', action: 'Changed', seen: read.now, location: 'kids',
                steps: [{ op: 'cover', ref: 'c', teacherId: 't1', roomId: 'r1', date, start: '09:00', end: '10:00' }] }, as);
            assert.equal(result.ok, !blocked, JSON.stringify(result));
            if (blocked) {
                assert.doesNotMatch(JSON.stringify(result), /summer|camp|t2/i);
                assert.equal(JSON.stringify([door.records, door.history]), before);
            }
        };
        other.Redo = '2026-12-28';
        await save(true);
        delete other.Redo;
        await save(false);
    });
}
