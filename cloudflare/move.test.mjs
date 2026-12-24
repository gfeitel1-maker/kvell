// Moving a center over to People and access (docs/engineering/access-move.md, "Rehearsing it"): the page of the move, the
// switch and the check, over made-up centers, on Cloudflare (place.ts, with SQLite stood in for its storage) and over the door in
// memory as the preview has it. Run with `node --no-warnings --test cloudflare/move.test.mjs`. Every name is invented.
//
// One test runs Cloudflare's code as it was on `main` before a center could be moved, taken from git by its commit; a
// shallow copy of the repository needs `git fetch --depth=1 origin <OLDER>` first.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Place, deliverCloud } from './place.ts';
import { personOf } from './person.ts';
import { kvellHost } from '../core/door/host.ts';
import { PIECE, keptIn } from '../core/door/kept.ts';
import { memoryDoor } from '../core/door/memoryDoor.js';
import { ALREADY_MOVED, moveDesk, moveSetting, NOT_A_MOVE, NOT_THEIRS, NOT_YET, SPENT, TOO_LATE } from '../core/door/moveDesk.ts';
import { rustDoor } from '../core/door/rustDoor.ts';
import { randomFrom } from '../core/engine/compare/centers.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const OLDER = 'b3ed7fd286e894b4fe4fdc74ce7eae5aeb0099e8';
const KEEPER = new WebAssembly.Module(fs.readFileSync(path.join(ROOT, 'core/door/kvellDoor.wasm')));
const DAY = 86400000;
const START = Date.UTC(2027, 2, 2, 15); // March 2, 2027
const ZONE = 'America/New_York';
const at = (name) => `${name}@example.com`;
const idOf = async (name) => (await personOf(at(name))).id;
const clone = (x) => JSON.parse(JSON.stringify(x));
const OPENED = `2027-03-02 ${at('pat')}`; // Pat runs the account
const NO_MOVE = "There's no move here for you to look at.";
const CHANGED = 'Something changed since you read this. Please look at it again.';

// ---------- a center, and Kvell over it ----------

/** What a center keeps before it is moved: `locations`, each { id, owner, only (kept to people chosen), chosen, zone, name }, `known`, who has signed in. */
async function centerOf({ locations, known }) {
    const records = { centers: [], rooms: [], teachers: [], messages: [] };
    const chosen = [];
    for (const { id, owner, ownerId, only = false, chosen: names = [], zone = ZONE, name = `Example ${id}` } of locations) {
        records.centers.push({ Id: id, Name: name, Time_Zone__c: zone, OwnerId: ownerId ?? (owner ? await idOf(owner) : undefined), Only_People_Chosen__c: only });
        records.rooms.push({ Id: `room-${id}`, Name: `Room ${id}`, Active__c: true, Child_Count__c: 6, Center__c: id });
        records.teachers.push({ Id: `teacher-${id}`, Name: `Ana Example ${id}`, Role__c: 'Lead', Active__c: true, Center__c: id, Employee_Number__c: `9${records.teachers.length}` });
        records.messages.push({ Id: `message-${id}`, Teacher__c: `teacher-${id}`, Status__c: 'Draft', Channel__c: 'Copy', Date__c: '2027-03-02', Subject__c: 'Tomorrow' });
        for (const one of names) chosen.push(`${id} ${await idOf(one)}`);
    }
    const people = Object.fromEntries((await Promise.all(known.map((name) => personOf(at(name))))).map(({ id, email, name }) => [id, { email, name }]));
    const history = locations.map(({ id }, i) => ({ id: `e${i}`, location: id, label: 'Added a room', area: 'Rooms', action: 'Added', group: null, records: [], byId: Object.keys(people)[0] ?? 'gone', by: 'Someone', at: '2027-03-01T15:00:00.000Z', undoes: null, from: null }));
    return { records, state: { time: START - DAY, n: 1000, touched: locations.map(({ id }) => [`room-${id}`, { at: START - DAY, by: 'gone' }]), chosen, removed: [['gone-room', locations[0]?.id ?? null]], idLast: 7 }, history, people };
}

/** Cloudflare's storage, over SQLite in memory. `failAt`: the write that fails, counted from 1, of those to come. */
function storage() {
    const db = new DatabaseSync(':memory:');
    const store = {
        db, writes: 0, failAt: null,
        sql: {
            exec(query, ...values) {
                if (/^(INSERT|DELETE|UPDATE)/.test(query) && ++store.writes === store.failAt) throw new Error('storage is full');
                const statement = db.prepare(query);
                const rows = statement.columns().length ? statement.all(...values) : (statement.run(...values), []);
                return { toArray: () => rows };
            }
        },
        transactionSync(fn) {
            db.exec('BEGIN');
            try {
                fn();
                db.exec('COMMIT');
            } catch (e) {
                db.exec('ROLLBACK');
                throw e;
            }
        }
    };
    return store;
}
const sqlOf = (store) => ({ all: (q, ...v) => store.sql.exec(q, ...v).toArray(), run: (q, ...v) => void store.sql.exec(q, ...v), transaction: (fn) => store.transactionSync(fn) });
/** Every row of every table, as text. */
const everything = ({ db }) => db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all().map(({ name }) => `${name} ${JSON.stringify(db.prepare(`SELECT * FROM "${name}"`).all())}`).join('\n');
function keep(store, center) {
    const kept = keptIn(sqlOf(store));
    kept.write({ records: clone(center.records), history: clone(center.history), state: () => clone(center.state) }, { people: center.people });
}

/** Said in the place's log while `work` runs. */
async function logged(work) {
    const said = [];
    const was = console.error;
    console.error = (words) => said.push(words);
    try {
        await work();
    } finally {
        console.error = was;
    }
    return said;
}

/** What both Kvells answer with: a call's value, or { refused: its words }. */
const calling = (answer) => async (as, name, params = {}) => {
    try {
        return clone((await answer(name, params, await personOf(at(as)))) ?? null);
    } catch (e) {
        if (!e.body) throw e;
        return { refused: e.body.message };
    }
};

/** Kvell on Cloudflare. */
async function onCloudflare(center, { move = OPENED, old = [] } = {}) {
    const store = storage();
    keep(store, center);
    const clock = { now: START };
    const env = { KVELL_MOVE: move, KVELL_OVERSEERS: Array.isArray(old) ? old.map(at).join(',') : old };
    const k = { store, clock, env, door: () => (k.place.open(), k.place.door) };
    k.restart = (change = {}) => {
        Object.assign(env, change);
        k.place = new Place({ storage: store }, { ...env }, { clock: () => clock.now, wasm: KEEPER });
    };
    k.restart();
    k.call = calling((name, params, person) => k.place.answer(name, params, person, 'https://kvell.example'));
    return k;
}

/** The door in memory behind the same desk, as the preview has it. */
async function inMemory(center, { move = OPENED, old = [] } = {}) {
    const { records, state, history, people } = clone(center);
    const clock = { now: START };
    const [users, emails] = ['name', 'email'].map((field) => Object.fromEntries(Object.entries(people).map(([id, p]) => [id, p[field]])));
    const holders = await Promise.all(old.map((name) => personOf(at(name))));
    const overseers = holders.map((p) => p.id).filter((id) => Object.hasOwn(users, id));
    const door = memoryDoor(records, { me: null, start: START, clock: () => clock.now, users, emails, overseers, saved: { ...state, history } });
    let kept = null;
    const know = ({ id, name, email }) => {
        [users[id], emails[id]] = [name, email];
        if (holders.some((p) => p.id === id) && !overseers.includes(id)) overseers.push(id);
    };
    const desk = moveDesk({
        setting: move, old: { emails: old.map(at), isRead: true }, settings: ['KVELL_MOVE'], clock: () => clock.now,
        door: () => door, people: () => users, know, personOf, recall: () => kept, remember: (x) => (kept = x),
        save: (x, known) => {
            kept = x;
            known.forEach(know);
        },
        log: () => {}
    });
    const answer = async (name, params, person) => {
        await desk.ready();
        know(person);
        desk.arrive(person);
        return kvellHost(door, { me: person.id, deliver: deliverCloud, move: desk.callsFor(person) }).call(name, params);
    };
    return { clock, call: calling(answer), door: () => door };
}
const KVELLS = { 'on Cloudflare': onCloudflare, 'in memory': inMemory };

const page = (k, as = 'pat') => k.call(as, 'KvellMove.page');
const change = (k, what, as = 'pat') => k.call(as, 'KvellMove.change', { change: JSON.stringify(what) });
const load = (k, as, locationId = null) => k.call(as, 'KvellController.loadCenter', { fromDate: '2027-03-01', toDate: '2027-03-12', locationId });
const apply = (k, as, location, steps, more = {}) => k.call(as, 'KvellController.applyChange', { change: { label: 'A change', area: 'Rooms', action: 'Changed', seen: k.door().now(), location, steps, ...more } });
const rename = (k, as, location, Name, more) => apply(k, as, location, [{ op: 'update', o: 'Kvell_Room__c', id: `room-${location}`, fields: { Name } }], more);
const people = (k, as, what) => k.call(as, 'KvellPeople.change', { change: JSON.stringify(what) });

/**
 * Everything `move` asks answered, as the account runner would: `keep`, who is kept (everyone, when it isn't given); `supers`, who is
 * confirmed or named a super admin; `one`, the pairs who are one person. A super admin opens Kvell when one still has to.
 */
async function answered(k, { keep: kept, supers = [], one = [], more = {} } = {}) {
    const names = new Map(await Promise.all(EVERYONE.map(async (name) => [await idOf(name), name])));
    for (let i = 0; i < 12; i++) {
        const now = await page(k);
        assert.equal(now.ok, true, JSON.stringify(now));
        if (now.ask.length === 0) return now;
        const a = { Keep: [], Supers: [], Same: [], Gains: [], ...now.answers, ...more };
        const isIn = (list, id) => list.includes(names.get(id));
        for (const { What, User, Location, Users } of now.ask) {
            if (What === 'keep') a.Keep.push({ User, Yes: !kept || isIn(kept, User) });
            if (What === 'super') a.Supers.push({ User, Yes: isIn(supers, User) });
            if (What === 'nameSuper') for (const name of supers) a.Supers.push({ User: await idOf(name), Yes: true });
            if (What === 'one') a.One = true;
            if (What === 'same') a.Same.push({ Users, Yes: one.some((pair) => Users.every((id) => isIn(pair, id))) });
            if (What === 'gain') a.Gains.push({ User, Location });
            if (What === 'zone') a.Zone = ZONE;
            if (What === 'name') a.Name = 'Example center';
            if (What === 'comeIn') await load(k, supers[0]);
            assert.ok(!['title', 'location', 'place'].includes(What), JSON.stringify(now.ask));
        }
        assert.deepEqual(await change(k, { do: 'answer', answers: a, draft: now.draft }), { ok: true });
    }
    throw new Error('still asking');
}
async function moved(k, how) {
    const { mark } = await answered(k, how);
    assert.deepEqual(await change(k, { do: 'yes', mark }), { ok: true });
}

// ---------- the copies ----------

const EVERYONE = ['pat', 'dana', 'sam', 'kai', 'lee', 'riley', 'robin', 'erin', 'dana.two', 'dana.other', 'visitor1', 'visitor2', 'gone1', 'gone2', 'never1', 'never2', ...Array.from({ length: 12 }, (_, i) => `admin${i + 1}`)];
const twelve = Array.from({ length: 12 }, (_, i) => `admin${i + 1}`);
/** `after`: who opens each location once it is moved, by the page's rules alone. */
const COPIES = {
    '1: one location, one admin and two past visitors': {
        locations: [{ id: 'a', owner: 'pat' }], known: ['pat', 'visitor1', 'visitor2'], how: { keep: ['pat'], supers: ['pat'] }, supers: ['pat'], after: { a: ['pat'] }
    },
    '2: one location, four admins, nobody with the old permission': {
        locations: [{ id: 'a', owner: 'dana' }], known: ['dana', 'sam', 'kai', 'lee'], how: { supers: ['dana'], keep: ['dana', 'sam', 'kai', 'lee'] }, supers: ['dana'], after: { a: ['dana', 'sam', 'kai', 'lee'] }
    },
    '3: five locations, some open and some kept to people chosen, two with the old permission': {
        locations: [{ id: 'a', owner: 'dana' }, { id: 'b', owner: 'sam', only: true, chosen: ['kai'] }, { id: 'c', owner: 'lee', only: true }, { id: 'd', owner: 'dana', only: true, chosen: ['kai', 'lee', 'riley'] }, { id: 'e', owner: 'erin' }],
        known: ['dana', 'sam', 'kai', 'lee', 'riley', 'erin'], old: ['dana', 'sam'], how: { supers: ['dana', 'sam'], keep: ['dana', 'sam', 'kai', 'lee', 'riley', 'erin'] }, supers: ['dana', 'sam'],
        after: { a: ['dana', 'sam', 'kai', 'lee', 'riley', 'erin'], b: ['dana', 'sam', 'kai'], c: ['dana', 'sam', 'lee'], d: ['dana', 'sam', 'kai', 'lee', 'riley'], e: ['dana', 'sam', 'kai', 'lee', 'riley', 'erin'] }
    },
    '4: an owner and someone chosen who left, a location nobody opens, an owner with no name': {
        locations: [{ id: 'a', owner: 'gone1', only: true, chosen: ['dana', 'gone2'] }, { id: 'b', only: true }, { id: 'c', ownerId: 'cf-old-record', only: true, chosen: ['sam'] }],
        known: ['dana', 'sam', 'gone1', 'gone2'], how: { keep: ['dana', 'sam'], supers: ['dana'] }, supers: ['dana'], after: { a: ['dana'], b: [], c: ['sam'] },
        says: ({ notOver, nobody, opens }) => {
            assert.deepEqual(notOver, [{ User: 'cf-old-record', Why: 'noName', Locations: ['c'] }]);
            assert.deepEqual(nobody, ['b']);
            assert.equal(opens.find((o) => o.User === 'cf-old-record').Why, 'noName');
        }
    },
    '5: one person with two sign-ins, both with the old permission': {
        locations: [{ id: 'a', owner: 'dana', only: true }], known: ['dana', 'dana.two'], old: ['dana', 'dana.two'], how: { supers: ['dana', 'dana.two'], one: [['dana', 'dana.two']] }, supers: ['dana', 'dana.two'], after: { a: ['dana', 'dana.two'] },
        says: ({ center, answers }) => {
            assert.equal(new Set(center.users.map((u) => u.Person)).size, 1); // one super admin
            assert.equal(answers.One, true); // and the tick
        }
    },
    '6: two people with one name': {
        locations: [{ id: 'a', owner: 'dana' }], known: ['dana', 'dana.other'], old: ['dana'], how: { supers: ['dana'], keep: ['dana', 'dana.other'] }, supers: ['dana'], after: { a: ['dana', 'dana.other'] },
        says: ({ center, answers }) => {
            assert.equal(new Set(center.users.map((u) => u.Person)).size, 2);
            assert.equal(answers.Same.length, 1); // asked
        }
    },
    '9: twelve remembered, four of them shut out since, and two who never came': {
        locations: [{ id: 'a', owner: 'admin1' }, { id: 'b', owner: 'admin2', only: true, chosen: ['never2'] }], known: twelve, old: ['admin1', 'never1'],
        how: { keep: twelve.slice(0, 8), supers: ['admin1'] }, supers: ['admin1'], after: { a: twelve.slice(0, 8), b: ['admin1', 'admin2'] }
    }
};
const openAt = async (copy) => Object.fromEntries(await Promise.all(Object.entries(copy.after).map(async ([location, names]) => [location, (await Promise.all(names.map(idOf))).sort()])));

/** What a load says that a move may change, or that is the time, taken out. */
function restOf(loaded) {
    const rest = without(loaded, 'canErase', 'peopleAndAccess', 'move', 'now');
    return { ...rest, locations: rest.locations?.map((l) => without(l, 'limited')) };
}
const without = (record, ...fields) => Object.fromEntries(Object.entries(record).filter(([field]) => !fields.includes(field)));
const isRefused = (answer) => 'refused' in (answer ?? {}) || answer?.kind === 'refused';
/** Whether someone is refused at a location: by a load, a save (its records read long ago, so none is kept), the history and a Kvell file. */
async function refusals(k, as, location) {
    const seen = await load(k, as, location);
    return {
        load: seen.location !== location,
        save: isRefused(await rename(k, as, location, 'Never', { seen: '2020-01-01T00:00:00.000Z' })),
        history: isRefused(await k.call(as, 'KvellController.loadHistory', { day: '2027-03-01', area: null, locationId: location })),
        file: isRefused(await k.call(as, 'KvellFile.readPart', { locationId: location, kind: 'rooms', afterId: null }))
    };
}
const NONE = { load: true, save: true, history: true, file: true };
const ALL = { load: false, save: false, history: false, file: false };

for (const [where, open] of Object.entries(KVELLS)) {
    for (const [name, copy] of Object.entries(COPIES)) {
        test(`moving a center over ${where}, copy ${name}`, async () => {
            const k = await open(await centerOf({ ...copy, known: copy.known }), { old: copy.old });
            // A stamp is written when a record is saved, so one is saved before anything is looked at, by the center's own admin.
            const locations = copy.locations.map((l) => l.id);
            const watched = copy.known;
            const before = {};
            for (const as of watched) for (const at_ of locations) before[`${as} ${at_}`] = { rest: restOf(await load(k, as, at_)), refused: await refusals(k, as, at_) };
            const shown = await answered(k, copy.how);
            copy.says?.(shown);

            // Two looks with nothing changed have one mark.
            assert.equal((await page(k)).mark, shown.mark);
            assert.deepEqual(await change(k, { do: 'yes', mark: shown.mark }), { ok: true });
            // Yes twice.
            assert.equal((await change(k, { do: 'yes', mark: shown.mark })).why, 'moved');

            const access = clone(k.door().state().access);
            const wanted = await openAt(copy);
            const opened = async (id) => (await Promise.all(EVERYONE.map(async (as) => ((await refusals(k, as, id)).load ? null : idOf(as))))).filter(Boolean).sort();
            for (const id of locations) assert.deepEqual(await opened(id), wanted[id], `who opens ${id}`);
            assert.deepEqual(access.users.filter((u) => u.Super).map((u) => u.Id).sort(), (await Promise.all(copy.supers.map(idOf))).sort());

            for (const as of watched) {
                for (const id of locations) {
                    const was = before[`${as} ${id}`];
                    const now = await refusals(k, as, id);
                    if (was.refused.load && !wanted[id].includes(await idOf(as))) {
                        assert.deepEqual([was.refused, now], [NONE, NONE], `${as} at ${id}`);
                        assert.ok(isRefused(await k.call(as, 'KvellController.sendMessages', { messageIds: [`message-${id}`], label: 'Sent' })), `${as} sends at ${id}`);
                    } else if (wanted[id].includes(await idOf(as))) {
                        assert.deepEqual(now, ALL, `${as} at ${id}`);
                        // The same records, and the same of everything else a load says, when what they open is the same.
                        const loaded = restOf(await load(k, as, id));
                        assert.deepEqual(loaded.records, was.rest.records, `${as} loads ${id}`);
                        assert.equal(loaded.location, id);
                    } else assert.deepEqual(now, NONE, `${as} at ${id}`);
                }
            }

            // The check says so too, and someone new opens nothing.
            const done = await page(k);
            assert.equal(done.stage, 'done');
            assert.deepEqual(Object.fromEntries(locations.map((id) => [id, done.check.opens.filter((o) => o.Location === id && o.After && o.Now).map((o) => o.User).sort()])), wanted);
            assert.ok(done.check.opens.every((o) => o.After === o.Now && !('Entry' in o)));
            for (const id of locations) assert.deepEqual(await refusals(k, 'robin', id), NONE);
        });
    }
}

test('ACCESS-74 nobody is brought over without a yes: what isn\'t answered stops the move, whoever is left', async () => {
    const copy = COPIES['9: twelve remembered, four of them shut out since, and two who never came'];
    const k = await onCloudflare(await centerOf(copy), { old: copy.old });
    const { ask, mark, center } = await page(k);
    const asked = ask.filter((a) => a.What === 'keep').map((a) => a.User).sort();
    assert.deepEqual(asked, (await Promise.all([...twelve, 'never1', 'pat'].map(idOf))).sort());
    assert.deepEqual(center.users, []);
    assert.deepEqual(await change(k, { do: 'yes', mark }), { ok: false, kind: 'refused', why: 'unanswered', message: 'Something still needs your answer. Nothing was moved.' });
    assert.equal(k.door().state().access, undefined);
    // Chosen, but never signed in: an id with no name, never brought over, and named.
    const { notOver } = await page(k);
    assert.deepEqual(notOver, [{ User: await idOf('never2'), Why: 'noName', Locations: ['a', 'b'] }]); // a is open to everyone
});

test('someone with the old permission who never signed in is brought over once confirmed, and is known by name from then on', async () => {
    const k = await onCloudflare(await centerOf({ locations: [{ id: 'a', owner: 'dana' }], known: ['dana'] }), { old: ['dana', 'never1'] });
    await moved(k, { keep: ['dana', 'never1'], supers: ['dana', 'never1'] });
    k.restart();
    const { people: all } = await k.call('dana', 'KvellPeople.page');
    assert.deepEqual(all.filter((p) => p.standing === 'user').map((p) => p.name).sort(), ['Dana', 'Never1']);
    assert.equal((await refusals(k, 'never1', 'a')).load, false);
});

// ---------- the mark ----------

const THREE = { locations: [{ id: 'a', owner: 'dana', only: true, chosen: ['kai'] }, { id: 'b', owner: 'sam' }], known: ['dana', 'sam', 'kai', 'lee'], old: ['dana', 'lee'] };
const HOW = { keep: THREE.known, supers: ['dana', 'lee'] };
const whoOpens = (more) => [{ op: 'whoOpens', id: 'a', ...more }];

for (const [where, open] of Object.entries(KVELLS)) {
    const facts = {
        'someone chosen': async (k) => apply(k, 'dana', 'a', whoOpens({ add: await idOf('sam') })),
        'someone no longer chosen': async (k) => apply(k, 'dana', 'a', whoOpens({ remove: await idOf('kai') })),
        'a location opened to everyone': (k) => apply(k, 'dana', 'a', whoOpens({ everyone: true })),
        'a location kept to people chosen': (k) => apply(k, 'dana', 'b', [{ op: 'whoOpens', id: 'b', everyone: false }]),
        'an owner put out': async (k) => apply(k, 'lee', 'a', whoOpens({ remove: await idOf('dana') })),
        'a location renamed': (k) => apply(k, 'dana', 'a', [{ op: 'update', o: 'Kvell_Center__c', id: 'a', fields: { Name: 'Renamed Example' } }]),
        'a location\'s time zone': (k) => apply(k, 'dana', 'a', [{ op: 'update', o: 'Kvell_Center__c', id: 'a', fields: { Time_Zone__c: 'America/Chicago' } }]),
        'a location added': (k) => apply(k, 'dana', 'a', [{ op: 'create', o: 'Kvell_Center__c', fields: { Name: 'Third Example', Time_Zone__c: ZONE } }]),
        'someone new who opens a location': async (k) => ({ ok: (await load(k, 'riley', 'b')).location === 'b' }),
        'someone added by hand': (k) => change(k, { do: 'add', email: at('robin') }),
        'an answer': async (k) => {
            const { answers, draft } = await page(k);
            return change(k, { do: 'answer', answers: { ...answers, Titles: [{ Location: 'a', Title: 'Room lead' }] }, draft });
        }
    };
    for (const [what, make] of Object.entries(facts)) {
        test(`ACCESS-74 the yes stops when a fact changed since the look, ${where}: ${what}`, async () => {
            const k = await open(await centerOf(THREE), { old: THREE.old });
            const { mark } = await answered(k, HOW);
            const done = await make(k);
            assert.equal(done.ok, true, JSON.stringify(done));
            const history = k.door().history.length;
            assert.deepEqual(await change(k, { do: 'yes', mark }), { ok: false, kind: 'changed', why: 'shown', message: `${CHANGED} Nothing was moved.` });
            assert.deepEqual([k.door().state().access, k.door().history.length], [undefined, history]);
            // Shown afresh, it can be said yes to.
            await moved(k, HOW);
        });
    }
    test(`a schedule changed, or someone listed opening Kvell for the first time since, doesn't stop the yes, ${where}`, async () => {
        const k = await open(await centerOf(THREE), { old: THREE.old });
        const { mark } = await answered(k, HOW);
        assert.equal((await rename(k, 'dana', 'a', 'Room renamed')).ok, true);
        assert.equal((await load(k, 'kai', 'a')).location, 'a');
        k.clock.now += 5 * 60000;
        assert.equal((await page(k)).mark, mark);
        assert.deepEqual(await change(k, { do: 'yes', mark }), { ok: true });
    });
}

test('losing or gaining the old permission between the look and the yes stops it', async () => {
    const k = await onCloudflare(await centerOf(THREE), { old: THREE.old });
    for (const names of [['dana'], ['dana', 'lee', 'sam'], ['dana', 'lee', 'never1']]) {
        k.restart({ KVELL_OVERSEERS: THREE.old.map(at).join(',') });
        const { mark } = await answered(k, HOW);
        k.restart({ KVELL_OVERSEERS: names.map(at).join(',') });
        assert.equal((await change(k, { do: 'yes', mark })).why, 'shown', names.join());
    }
});

test('two yeses at once: one moves the center, and the other finds it moved', async () => {
    const k = await onCloudflare(await centerOf(THREE), { old: THREE.old });
    const { mark } = await answered(k, HOW);
    const said = await Promise.all([1, 2, 3].map(() => change(k, { do: 'yes', mark })));
    assert.deepEqual(said.map((a) => a.why ?? 'ok').sort(), ['moved', 'moved', 'ok']);
    assert.equal(k.door().history.filter((e) => e.label.startsWith('Who can open this')).length, 2);
});

test('a change to who opens a location that comes while the yes is being checked stops it', async () => {
    const k = await onCloudflare(await centerOf(THREE), { old: THREE.old });
    const { mark } = await answered(k, HOW);
    const sam = await idOf('sam');
    const [yes, made] = await Promise.all([change(k, { do: 'yes', mark }), apply(k, 'dana', 'a', whoOpens({ add: sam }))]);
    // Whichever was first, the records say what was confirmed: Sam isn't opened a location nobody said yes to.
    assert.notEqual(yes.ok, made.ok);
    if (yes.ok) assert.equal((await load(k, 'sam', 'a')).location === 'a', false);
});

// ---------- the switch ----------

test('ACCESS-75 a write made to fail at every point of the switch leaves everything as it was, and the next yes moves it', async () => {
    const k = await onCloudflare(await centerOf(THREE), { old: THREE.old });
    const { mark } = await answered(k, HOW);
    const before = everything(k.store);
    const state = clone(k.door().state());
    let points = 0;
    for (let n = 1; ; n++) {
        Object.assign(k.store, { writes: 0, failAt: n });
        const said = await change(k, { do: 'yes', mark });
        k.store.failAt = null;
        if (said.ok) break;
        points++;
        assert.deepEqual(said, { ok: false, kind: 'refused', why: 'notKept', message: "Kvell couldn't keep who has access, so nothing was moved." });
        assert.equal(everything(k.store), before, `write ${n}`);
        assert.deepEqual({ ...k.door().state(), time: 0 }, { ...state, time: 0 });
        assert.equal((await page(k)).mark, mark);
    }
    assert.ok(points >= 8, `only ${points} writes`); // both lines, the entries, the state under both names, the move, the people
    k.restart();
    assert.equal((await page(k)).stage, 'done');
});

test('ACCESS-75 records that don\'t read back as they were made move nothing', async () => {
    const k = await onCloudflare(await centerOf(THREE), { old: THREE.old });
    const { mark } = await answered(k, HOW);
    const before = everything(k.store);
    const { exec } = k.store.sql;
    k.store.sql.exec = (query, ...values) => exec(query, ...values.map((v) => (query.startsWith('INSERT INTO access') && typeof v === 'string' ? v.replace('"moved"', '"other"') : v)));
    assert.equal((await change(k, { do: 'yes', mark })).why, 'notKept');
    k.store.sql.exec = exec;
    assert.equal(everything(k.store), before);
    assert.equal(k.door().state().access, undefined);
});

test('the switch keeps the access records, one line for each location, and nothing else of the center changes', async () => {
    const k = await onCloudflare(await centerOf(THREE), { old: THREE.old });
    await rename(k, 'dana', 'a', 'Room renamed');
    const { mark, center } = await answered(k, HOW);
    const was = { records: clone(k.door().records), history: clone(k.door().history), state: clone(k.door().state()) };
    k.clock.now += 2000;
    const { now: since } = await load(k, 'dana', 'a');
    k.clock.now += 2000;
    assert.deepEqual(await change(k, { do: 'yes', mark }), { ok: true });
    k.restart();
    const door = k.door();
    const { access } = door.state();
    const [state, rest] = [without(door.state(), 'time', 'n', 'access'), without(was.state, 'time', 'n')];
    assert.deepEqual(door.records, was.records);
    assert.deepEqual(state, rest);
    assert.deepEqual(door.history.slice(0, was.history.length), was.history);
    const pat = await idOf('pat');
    const added = door.history.slice(was.history.length);
    assert.deepEqual(added.map(({ location, label, area, action, byId, by, records, undoes }) => ({ location, label, area, action, byId, by, records, undoes })), ['a', 'b'].map((location) => ({ location, label: 'Who can open this is in People and access now', area: 'Setup', action: 'Changed', byId: pat, by: 'Pat', records: [], undoes: null })));
    assert.deepEqual(access.record.map((e) => [e.What, e.By]), [['moved', pat], ['named', pat], ['named', pat]]);
    assert.deepEqual(access.record[0].Users, access.users);
    assert.equal(access.users.length, center.users.length);
    // An open screen hears of it, and the line can't be undone, by whoever made it either.
    const heard = await k.call('dana', 'KvellController.changesSince', { since, locationId: 'a' });
    assert.deepEqual(heard.entries.map((e) => e.label), ['Who can open this is in People and access now']);
    const undone = await k.call('dana', 'KvellController.applyChange', { change: { undo: added[0].id, location: 'a' } });
    assert.match(undone.message, /Only the admin who made a change can undo it/);
});

for (const [where, open] of Object.entries(KVELLS)) {
    test(`ACCESS-68 the move's line can't be undone, and a change from before it still can, ${where}`, async () => {
        const k = await open(await centerOf({ locations: [{ id: 'a', owner: 'pat' }], known: ['pat'] }), {});
        const made = await rename(k, 'pat', 'a', 'Room renamed');
        await moved(k, { supers: ['pat'] });
        const line = k.door().history.at(-1);
        assert.deepEqual(await k.call('pat', 'KvellController.applyChange', { change: { undo: line.id, location: 'a' } }), { ok: false, kind: 'refused', message: "Moving to People and access can't be undone. Nothing was undone." });
        assert.equal((await k.call('pat', 'KvellController.applyChange', { change: { undo: made.entryId, location: 'a' } })).ok, true);
        assert.equal(k.door().records.rooms[0].Name, 'Room a');
    });

    test(`erasing a teacher takes their name out of the title and the center's name the move kept, in its entry too, ${where}`, async () => {
        const center = await centerOf({ locations: [{ id: 'a', owner: 'pat' }], known: ['pat'] });
        Object.assign(center.records.teachers[0], { Name: 'Ana Example', Active__c: false });
        center.records.messages = [];
        const k = await open(center, {});
        await moved(k, { supers: ['pat'], more: { Titles: [{ Location: 'a', Title: 'After Ana Example' }], Name: 'The Ana Example center' } });
        const text = () => (k.store ? everything(k.store).split('\n').filter((t) => /^(access|kept) /.test(t)).join() : JSON.stringify(k.door().state().access));
        assert.equal(text().split('Ana Example').length - 1, 4);
        const found = await k.call('pat', 'KvellPeople.findToErase', { name: 'Ana Example', idNumber: null });
        const done = await k.call('pat', 'KvellController.applyChange', { change: { erase: found.id, name: 'Ana Example', seen: found.now, elsewhere: true } });
        assert.equal(done.ok, true, JSON.stringify(done));
        assert.ok(!text().includes('Ana Example'));
        const [entry] = k.door().state().access.record;
        assert.deepEqual([entry.Parts[0].Name, entry.Positions.find((p) => p.Part === 'a').Title], ['The Former teacher center', 'After Former teacher']);
    });
}

test('an erasure while the move is a draft takes what was typed into it away too, in the same save, and leaves the other answers', async () => {
    const center = await centerOf(THREE);
    Object.assign(center.records.teachers[0], { Name: 'Ana Example', Active__c: false });
    center.records.teachers[1].Name = 'Ben Sample';
    center.records.messages = [];
    const k = await onCloudflare(center, { old: THREE.old });
    await change(k, { do: 'answer', draft: 0, answers: { One: true, Name: 'The Ana Example center', Titles: [{ Location: 'a', Title: 'After Ana Example' }] } });
    const { mark } = await page(k);
    await load(k, 'dana', 'a');
    const erase = () => k.call('dana', 'KvellController.applyChange', { change: { erase: 'teacher-a', name: 'Ana Example', location: 'a', seen: k.door().now() } });
    const before = everything(k.store);
    Object.assign(k.store, { writes: 0, failAt: 3 });
    assert.equal((await erase()).ok, false);
    k.store.failAt = null;
    assert.equal(everything(k.store), before);
    const done = await erase();
    assert.equal(done.ok, true, JSON.stringify(done));
    assert.ok(!everything(k.store).includes('Ana Example'));
    const now = await page(k);
    assert.deepEqual([now.answers, now.draft, now.cloudflare.typedGone], [{ One: true }, 2, true], 'and the page is told');
    assert.equal((await change(k, { do: 'yes', mark })).why, 'shown');
    assert.deepEqual(await change(k, { do: 'answer', draft: 2, answers: { One: false } }), { ok: true });
    assert.equal((await page(k)).cloudflare.typedGone, true, 'whatever else is answered');
    assert.deepEqual(await change(k, { do: 'answer', draft: 3, answers: { One: false, Titles: [{ Location: 'a', Title: 'Lead' }] } }), { ok: true });
    assert.equal((await page(k)).cloudflare.typedGone, false, 'until a name or a title is typed');
});

test('a draft so long that it is kept in pieces is kept whole or not at all, whichever write fails', async () => {
    const k = await onCloudflare(await centerOf(THREE), { old: THREE.old });
    assert.deepEqual(await change(k, { do: 'answer', draft: 0, answers: { Titles: [{ Location: 'a', Title: 'x'.repeat(2 * PIECE) }] } }), { ok: true });
    const shown = await page(k);
    const before = everything(k.store);
    let points = 0;
    await logged(async () => {
        for (let n = 1; ; n++) {
            Object.assign(k.store, { writes: 0, failAt: n });
            const said = await change(k, { do: 'answer', draft: 1, answers: { Titles: [{ Location: 'a', Title: 'y'.repeat(2 * PIECE) }] } });
            k.store.failAt = null;
            if (said.ok) break;
            points++;
            assert.match(said.message, /^Something went wrong, and nothing was saved\./);
            assert.equal(everything(k.store) === before, true, `write ${n}`);
            k.restart();
            assert.equal((await page(k)).mark, shown.mark);
        }
    });
    assert.ok(points >= 4, `only ${points} writes`);
    assert.equal((await page(k)).draft, 2);
});

test('someone added whose name couldn\'t be kept isn\'t in the list, and adding them again keeps them', async () => {
    const k = await onCloudflare(await centerOf(THREE), { old: THREE.old });
    const isListed = async () => (await page(k)).people.some((p) => p.Email === at('riley'));
    await page(k);
    Object.assign(k.store, { writes: 0, failAt: 1 });
    await logged(async () => assert.equal((await change(k, { do: 'add', email: at('riley') })).kind, 'problem'));
    k.store.failAt = null;
    assert.equal(await isListed(), false);
    assert.deepEqual(await change(k, { do: 'add', email: at('riley') }), { ok: true });
    assert.equal(await isListed(), true);
    k.restart();
    assert.equal(await isListed(), true);
});

for (const [move, failAt] of [['', 1], [OPENED, 1], [OPENED, 2], [OPENED, 3], [OPENED, 4]]) { // with a move open, that each of them came is written too
    test(`two changes at once as the place starts, and write ${failAt} fails: neither is said saved unless it is, with ${move ? 'a move open' : 'no move'} (CLOUD-2)`, async () => {
        const k = await onCloudflare(await centerOf(THREE), { old: THREE.old, move });
        const seen = k.door().now();
        k.restart();
        Object.assign(k.store, { writes: 0, failAt });
        const calls = await Promise.all([['dana', 'a', 'By Dana'], ['sam', 'b', 'By Sam']].map(async ([as, l, Name]) => [await personOf(at(as)), { label: 'A change', seen, location: l, steps: [{ op: 'update', o: 'Kvell_Room__c', id: `room-${l}`, fields: { Name } }] }]));
        const said = await Promise.all(calls.map(([person, change]) => k.place.answer('KvellController.applyChange', { change }, person, '')));
        k.store.failAt = null;
        k.restart();
        const names = k.door().records.rooms.map((r) => r.Name);
        assert.deepEqual(said.map((s) => s.ok), ['By Dana', 'By Sam'].map((name) => names.includes(name)));
        if (!move) assert.deepEqual(said[0], { ok: false, kind: 'refused', message: "That wasn't saved: Kvell couldn't write it down. Nothing was changed." });
    });
}

for (const [where, open] of Object.entries(KVELLS)) {
    test(`a location only ever opened from a Kvell file can still be removed whole after the move, and one changed since still can't, ${where}`, async () => {
        const k = await open(await centerOf(THREE), { old: THREE.old });
        const fromFile = async (name) => {
            const group = `file:${name}`;
            const made = await apply(k, 'dana', 'a', [{ op: 'create', o: 'Kvell_Center__c', fields: { Name: name, Time_Zone__c: ZONE } }], { group });
            assert.equal(made.ok, true, JSON.stringify(made));
            const { Id: id } = k.door().records.centers.find((c) => c.Name === name);
            const fill = (room) => apply(k, 'dana', id, [{ op: 'fill', o: 'Kvell_Room__c', records: [{ ref: room, fields: { Name: room, Active__c: true } }] }], { group });
            assert.equal((await fill('First room')).ok, true);
            return { id, fill };
        };
        const looked = await fromFile('Only looked at');
        const changed = await fromFile('Changed since');
        const room = k.door().records.rooms.find((r) => r.Center__c === changed.id);
        // In the very words of the move's own line, which only a change that touches nothing could pass for.
        assert.equal((await apply(k, 'dana', changed.id, [{ op: 'update', o: 'Kvell_Room__c', id: room.Id, fields: { Name: 'Renamed' } }], { label: 'Who can open this is in People and access now', area: 'Setup', group: 'peopleAndAccess' })).ok, true);
        const removable = async (id) => (await load(k, 'dana', id)).locations.find((l) => l.id === id).removable;
        assert.deepEqual([await removable(looked.id), await removable(changed.id)], [true, false]);
        await moved(k, HOW);
        assert.deepEqual([await removable(looked.id), await removable(changed.id)], [true, false]);
        // The rest of a file still being opened when the yes was said goes in too.
        const more = await looked.fill('Second room');
        assert.equal(more.ok, true, JSON.stringify(more));
        const remove = (id, name) => apply(k, 'dana', id, [{ op: 'removeLocation', id, name }]);
        assert.match((await remove(changed.id, 'Changed since')).message, /still has teachers, rooms or time-off requests/);
        const gone = await remove(looked.id, 'Only looked at');
        assert.equal(gone.ok, true, JSON.stringify(gone));
        assert.ok(!k.door().records.centers.some((c) => c.Id === looked.id));
    });
}

test('what the move keeps of the answers is all but the two that are typed, and a time zone only when it was used', async () => {
    const said = async (locations, answers) => {
        const k = await onCloudflare(await centerOf({ ...THREE, locations }), { old: THREE.old });
        await moved(k, { ...HOW, more: { Name: 'Example center', Titles: [{ Location: 'a', Title: 'Room lead' }], ...answers } });
        return k.place.kept.recall('move').done.said;
    };
    const apart = await said([THREE.locations[0], { ...THREE.locations[1], zone: 'America/Chicago' }], {});
    assert.deepEqual([apart.Zone, 'Name' in apart, 'Titles' in apart], [ZONE, false, false]);
    assert.equal('Zone' in (await said(THREE.locations, { Zone: 'After Ana Example' })), false);
});

test('a center so large that its records are kept in pieces is moved, and reads back whole', async () => {
    const names = Array.from({ length: 100 }, (_, i) => `many${i}`);
    const center = await centerOf({ locations: Array.from({ length: 80 }, (_, i) => ({ id: `place-${String(i).padStart(2, '0')}`, owner: 'dana' })), known: ['dana', ...names] });
    const k = await onCloudflare(center, { old: ['dana'] });
    const { ask, draft } = await page(k);
    const Keep = ask.filter((a) => a.What === 'keep').map((a) => ({ User: a.User, Yes: true }));
    assert.deepEqual(await change(k, { do: 'answer', draft, answers: { Keep, Supers: [{ User: await idOf('dana'), Yes: true }], One: true, Name: 'Example center' } }), { ok: true });
    await load(k, 'dana');
    const now = await page(k);
    assert.deepEqual(now.ask, []);
    assert.deepEqual(await change(k, { do: 'yes', mark: now.mark }), { ok: true });
    const access = clone(k.door().state().access);
    assert.ok(JSON.stringify({ ...access, record: [] }).length > PIECE);
    k.restart();
    assert.deepEqual(k.door().state().access, access);
    assert.equal((await page(k)).check.opens.length, 80 * 102);
});

// ---------- the setting, and who sees the page ----------

test('ACCESS-73 KVELL_MOVE is a day and one full email address, and anything else opens nothing and is said in the log', async () => {
    assert.deepEqual(moveSetting('2027-03-02 pat@example.com'), { day: '2027-03-02', email: 'pat@example.com' });
    assert.deepEqual(moveSetting('  2027-03-02   Pat@Example.com '), { day: '2027-03-02', email: 'pat@example.com' });
    const wrong = ['everyone', 'pat@example.com', '2027-03-02', '2027-03-02 everyone', '2027-03-02 *@example.com', '2027-03-02 @example.com', '2027-03-02 example.com', '2027-02-30 pat@example.com', '3/2/2027 pat@example.com', '2027-03-02 pat@example.com sam@example.com', '2027-03-02 pat@example.com,sam@example.com', 'pat@example.com 2027-03-02'];
    const center = await centerOf(THREE);
    for (const move of wrong) {
        assert.equal(moveSetting(move), null, move);
        const said = await logged(async () => {
            const k = await onCloudflare(center, { move, old: THREE.old });
            assert.deepEqual(await page(k), { refused: NO_MOVE }, move);
            assert.ok(!('move' in (await load(k, 'pat'))));
        });
        assert.deepEqual(said, [NOT_A_MOVE], move);
    }
    for (const move of [null, '', ' ']) {
        const k = await onCloudflare(center, { move });
        assert.deepEqual(await logged(async () => assert.deepEqual(await page(k), { refused: NO_MOVE })), []);
        assert.equal(k.place.kept.recall('move'), null);
    }
});

test('whenever nobody is shown a move its setting asks for, the log says why, naming nobody, and says it again a minute later', async () => {
    const center = await centerOf(THREE);
    const k = await onCloudflare(center, { old: THREE.old, move: `2027-03-02 ${at('pta')}` }); // a slip for pat
    const seen = async (move, as) => { // what the log is written with is taken hold of as the place is made
        const said = await logged(async () => {
            k.restart({ KVELL_MOVE: move });
            for (let i = 0; i < 3; i++) await load(k, as);
        });
        const again = await logged(async () => {
            k.restart();
            await load(k, as);
            k.clock.now += 61000; // whoever only now follows the log
            await load(k, as);
        });
        assert.deepEqual(again, [...said, ...said], move);
        assert.ok(!said.join().includes('@') || said[0] === NOT_A_MOVE, move);
        return said;
    };
    assert.deepEqual(await seen(`2027-03-02 ${at('pta')}`, 'pat'), [NOT_THEIRS]);
    assert.deepEqual(await seen(`2027-02-10 ${at('pat')}`, 'pat'), [TOO_LATE]);
    assert.deepEqual(await seen(`2027-03-02 ${at('pat')}`, 'pat'), []);
    assert.deepEqual(await seen(`2027-03-02 ${at('riley')}`, 'riley'), []);
    assert.deepEqual(await seen(`2027-03-02 ${at('pat')}`, 'pat'), [SPENT]); // the same day and email again, once replaced
    assert.deepEqual(await seen(`2027-03-01 ${at('pat')}`, 'pat'), []); // the day before opens it, the same day
    assert.equal((await page(k)).stage, 'draft');
    await moved(k, HOW);
    assert.deepEqual(await seen(`2027-03-01 ${at('pat')}`, 'pat'), []);
    assert.deepEqual(await seen(`2027-03-02 ${at('sam')}`, 'sam'), [ALREADY_MOVED]);
    assert.deepEqual(await seen('', 'sam'), []);
});

test('a move opens once its day has come somewhere, lasts 14 days from it, and then the page and the draft are gone', async () => {
    const k = await onCloudflare(await centerOf(THREE), { old: THREE.old });
    k.clock.now = Date.UTC(2027, 2, 1, 9); // still March 1 everywhere
    assert.deepEqual(await logged(async () => (k.restart(), assert.deepEqual(await page(k), { refused: NO_MOVE }))), [NOT_YET]);
    k.clock.now = Date.UTC(2027, 2, 1, 10); // March 2 where it is latest
    assert.equal((await page(k)).until, '2027-03-16');
    const { draft } = await page(k);
    await change(k, { do: 'answer', answers: { Name: 'Example center' }, draft });
    k.clock.now = Date.UTC(2027, 2, 17, 11, 59); // still March 16 where it is earliest
    assert.equal((await page(k)).answers.Name, 'Example center');
    k.clock.now = Date.UTC(2027, 2, 17, 12);
    assert.deepEqual(await page(k), { refused: NO_MOVE });
    assert.ok(!everything(k.store).includes('Example center'));
    // The same setting opens nothing again, whatever the clock says; a new one does, afresh.
    k.clock.now = START;
    assert.deepEqual(await page(k), { refused: NO_MOVE });
    k.clock.now = Date.UTC(2027, 2, 20, 15);
    k.restart({ KVELL_MOVE: `2027-03-20 ${at('pat')}` });
    const again = await page(k);
    assert.deepEqual([again.answers, again.draft, again.until, again.cloudflare.thrownAway], [{}, 0, '2027-04-03', false]);
});

test('a new day in the setting keeps the answers, but a super admin has to open Kvell again before the yes', async () => {
    const k = await onCloudflare(await centerOf(THREE), { old: THREE.old });
    const { answers } = await answered(k, HOW); // Dana opened Kvell
    k.clock.now += 13 * DAY;
    k.restart({ KVELL_MOVE: `2027-03-15 ${at('pat')}` });
    const now = await page(k);
    assert.deepEqual([now.answers, now.until, now.ask.map((a) => a.What)], [answers, '2027-03-29', ['comeIn']]);
    assert.equal((await change(k, { do: 'yes', mark: now.mark })).why, 'unanswered');
    await load(k, 'dana');
    k.restart();
    assert.deepEqual((await page(k)).ask, []);
    assert.deepEqual(await change(k, { do: 'yes', mark: now.mark }), { ok: true });
});

test('ACCESS-73 only whoever the setting names sees the page or is told of it, and a new name throws the draft away and says so', async () => {
    const k = await onCloudflare(await centerOf(THREE), { old: THREE.old });
    for (const as of ['dana', 'sam', 'robin']) {
        assert.deepEqual(await page(k, as), { refused: NO_MOVE });
        for (const what of [{ do: 'look' }, { do: 'fly' }, null]) assert.deepEqual(await change(k, what, as), { ok: false, kind: 'refused', why: 'notYours', message: `${NO_MOVE} Nothing was saved.` });
        assert.equal((await change(k, { do: 'yes', mark: 'x' }, as)).message, `${NO_MOVE} Nothing was moved.`);
        assert.ok(!('move' in (await load(k, as))));
    }
    // Pat opens no location here kept to people chosen, and one open to everyone; the load says so either way.
    assert.equal((await load(k, 'pat')).move, true);
    await change(k, { do: 'answer', answers: { Name: 'Example center' }, draft: 0 });
    // The same person on a later day keeps the draft.
    k.restart({ KVELL_MOVE: `2027-03-01 ${at('pat')}` });
    assert.deepEqual([(await page(k)).answers, (await page(k)).cloudflare.thrownAway], [{ Name: 'Example center' }, false]);
    k.restart({ KVELL_MOVE: OPENED });
    assert.deepEqual(await page(k), { refused: NO_MOVE }); // replaced, so spent
    k.restart({ KVELL_MOVE: `2027-03-01 ${at('pat')}` });
    k.restart({ KVELL_MOVE: `2027-03-02 ${at('sam')}` });
    const sams = await page(k, 'sam');
    assert.deepEqual([sams.answers, sams.draft, sams.cloudflare], [{}, 0, { thrownAway: true, typedGone: false, oldSetting: true }]);
    assert.deepEqual(await page(k), { refused: NO_MOVE });
});

test('ACCESS-73 a used KVELL_MOVE put back opens nothing, the check opens for 14 days more without it, and deleting KVELL_OVERSEERS changes nothing', async () => {
    const k = await onCloudflare(await centerOf(THREE), { old: THREE.old });
    await moved(k, HOW);
    const { setting, spent } = k.place.kept.recall('move');
    assert.deepEqual(spent, [setting]); // a digest, never the setting itself
    assert.match(setting, /^[0-9a-f]{64}$/);
    const after = await page(k);
    assert.deepEqual([after.stage, after.until, after.zone, after.cloudflare], ['done', '2027-03-16', ZONE, { settings: ['KVELL_MOVE', 'KVELL_OVERSEERS'] }]);
    const who = async () => clone(await Promise.all(['dana', 'sam', 'kai', 'lee', 'pat', 'robin'].flatMap((as) => ['a', 'b'].map((l) => refusals(k, as, l)))));
    const opens = await who();
    k.restart({ KVELL_MOVE: '', KVELL_OVERSEERS: '' });
    assert.deepEqual(await who(), opens);
    assert.deepEqual((await page(k)).cloudflare, { settings: [] });
    assert.equal((await load(k, 'pat')).move, true); // Pat opens no location now
    assert.deepEqual((await load(k, 'pat')).locations, []);
    k.restart({ KVELL_MOVE: OPENED, KVELL_OVERSEERS: at('robin') });
    assert.equal((await page(k)).stage, 'done');
    assert.equal((await refusals(k, 'robin', 'a')).load, true);
    // A setting naming someone else opens nothing in a center moved over.
    k.restart({ KVELL_MOVE: `2027-03-02 ${at('sam')}` });
    assert.deepEqual(await page(k, 'sam'), { refused: NO_MOVE });
    k.clock.now = Date.UTC(2027, 2, 17, 12);
    k.restart({ KVELL_MOVE: OPENED });
    assert.deepEqual(await page(k), { refused: NO_MOVE });
    assert.ok(!('move' in (await load(k, 'pat'))));
});

test('a setting of overseers that isn\'t only emails is said on the page, and gives nobody the old permission', async () => {
    let k;
    await logged(async () => (k = await onCloudflare(await centerOf(THREE), { old: 'everyone' })));
    const now = await page(k);
    assert.equal(now.cloudflare.oldSetting, false);
    assert.ok(now.people.every((p) => p.Old === false));
});

test('ACCESS-73 with no KVELL_MOVE there is no move for anyone, whoever has the old permission, and nothing but Cloudflare and the preview offers one', async () => {
    const k = await onCloudflare(await centerOf(THREE), { old: THREE.old, move: '' });
    for (const as of ['pat', ...THREE.old, 'kai', 'robin']) {
        assert.deepEqual(await page(k, as), { refused: NO_MOVE });
        for (const what of ['look', 'answer', 'add', 'yes', 'goOn', 'sayLooked']) assert.equal((await change(k, { do: what }, as)).why, 'notYours', `${as} ${what}`);
        assert.ok(!('move' in (await load(k, as))));
    }
    assert.equal(k.place.kept.recall('move'), null);
    assert.equal(k.door().state().access, undefined);
    // Kvell on one computer gives the host no move at all.
    const host = kvellHost(memoryDoor({}, { me: 'u1' }), { me: 'u1' });
    assert.equal((await host.call('KvellMove.change', { change: '{"do":"yes","mark":"x"}' })).why, 'notYours');
    await assert.rejects(host.call('KvellMove.page'), (e) => e.body.message === NO_MOVE);
    const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', 'core', 'cloudflare', 'windows', 'salesforce'], { cwd: ROOT, encoding: 'utf8' }).split('\n')
        .filter((f) => /\.(ts|js|mjs|cjs)$/.test(f) && !/\.d\.ts$|\.test\.m?js$|__tests__|\/dist\/|\/public\//.test(f));
    assert.ok(files.length > 40);
    // The door's desk, not the screen's own (c/kvellMoveDesk), which only asks the two calls.
    const opensOne = /import \{[^}]*\bmoveDesk\b[^}]*\} from '[^']*door\/moveDesk|export function moveDesk\(place|\bmove: \{/;
    const naming = files.filter((f) => opensOne.test(fs.readFileSync(path.join(ROOT, f), 'utf8')));
    assert.deepEqual(naming.sort(), ['cloudflare/place.ts', 'core/door/moveDesk.ts', 'core/preview/centers/move.js', 'core/preview/previewCenter.js']);
});

/** A shared case's center, kept as Cloudflare keeps one, and what its change and the earlier ones refer to. */
function sharedCase(table, c) {
    const records = c.empty ? {} : clone(table.records);
    if (c.also) {
        for (const list of ['ageGroups', 'rooms', 'teachers', 'programs', 'programDays', 'specialDays']) for (const r of records[list]) r.Center__c = 'c1';
        for (const [list, more] of Object.entries(clone(table.also))) records[list] = [...(records[list] ?? []), ...more];
    }
    for (const [list, byId] of Object.entries(c.set ?? {})) {
        for (const [id, fields] of Object.entries(byId)) {
            const r = records[list].find((x) => x.Id === id);
            Object.assign(r, fields);
            for (const [field, value] of Object.entries(fields)) if (value === null) delete r[field];
        }
    }
    const removed = [];
    for (const id of c.gone ?? []) {
        for (const list of Object.keys(records)) {
            const r = records[list].find((x) => x.Id === id);
            if (r) removed.push([id, r.Center__c ?? null]);
            records[list] = records[list].filter((x) => x !== r);
        }
    }
    return { records, removed, idLast: c.startLast ?? (c.empty ? 0 : c.also ? table.alsoLast : table.last) };
}
/** Whether `have` holds what `want` says, whatever else it holds. */
function holds(have, want) {
    if (Array.isArray(want)) return Array.isArray(have) && have.length === want.length && want.every((w, i) => holds(have[i], w));
    if (want && typeof want === 'object') return Boolean(have) && typeof have === 'object' && Object.entries(want).every(([field, w]) => holds(have[field], w));
    return Object.is(have, want);
}
const NOON = Date.UTC(2026, 11, 7, 14); // when the shared cases are played

test('ACCESS-73 a center not moved over answers and keeps every shared case as before, with a move open for someone else as with none', async () => {
    const table = JSON.parse(fs.readFileSync(path.join(ROOT, 'core/door/cases/staticresources/KvellDoorCases.json'), 'utf8'));
    const email = (id) => `${id}@example.com`;
    const today = '2026-12-07';
    let [answeredAsSaid, ofAll] = [0, 0];
    async function played(c, settings) {
        const { records, removed, idLast } = sharedCase(table, c);
        const store = storage();
        const { u1, ...others } = table.users;
        const people = Object.fromEntries(Object.entries({ u1, ...others }).map(([id, name]) => [id, { email: email(id), name }]));
        const begun = rustDoor(records, { wasm: KEEPER, start: NOON, me: null, users: table.users, overseers: [], saved: { idLast, removed } });
        keptIn(sqlOf(store)).write(begun, { people });
        const place = new Place({ storage: store }, { KVELL_OVERSEERS: (c.overseers ?? []).map(email).join(','), ...settings }, { clock: () => NOON, wasm: KEEPER });
        const call = async (id, name, params) => {
            try {
                return clone((await place.answer(name, params, { id, email: email(id), name: table.users[id] ?? 'Someone' }, 'https://kvell.example')) ?? null);
            } catch (e) {
                if (!e.body) throw e;
                return { refused: e.body.message.replace(/\w{3}-\w{3}\.$/, '') }; // a support code is made by chance
            }
        };
        const refs = {};
        const made = [];
        const entry = (n) => (n === '$last' ? made.at(-1) : n === '$first' ? made[0] : made[Number(n.slice(1)) - 1]);
        const resolve = (x) => JSON.parse(JSON.stringify(x), (_, v) => (typeof v === 'string' && v.startsWith('$made.') ? refs[v.slice(6)] : v));
        place.open();
        const first = place.door.now();
        const said = [];
        for (const e of [...(c.earlier ?? []), { change: c.change, isLast: true }]) {
            const asked = resolve(e.change);
            const as = e.by ?? 'u1';
            const seen = !e.isLast ? place.door.now() : c.seen === 'start' ? first : c.seen === 'same' ? place.door.history.at(-1).at : place.door.now();
            const answer = asked.send
                ? await call(as, 'KvellController.sendMessages', { messageIds: asked.send, label: asked.label })
                : await call(as, 'KvellController.applyChange', { change: asked.undo ? { ...asked, undo: entry(asked.undo) } : { seen, ...asked } });
            if (answer?.message) answer.message = answer.message.replace(/\w{3}-\w{3}\.$/, '');
            Object.assign(refs, answer?.ids ?? {});
            made.push(answer?.entryId ?? place.door.history.at(-1)?.id);
            said.push(answer);
        }
        for (const id of Object.keys(table.users)) {
            said.push(await call(id, 'KvellController.loadCenter', { fromDate: today, toDate: '2026-12-18', locationId: null }));
            for (const [name, params] of [['KvellController.loadHistory', { day: today }], ['KvellPeople.page', {}], ['KvellMove.page', {}], ['KvellMove.change', { change: '{"do":"look"}' }]]) said.push(await call(id, name, params));
            for (const { Id } of place.door.records.centers ?? []) said.push(await call(id, 'KvellAccess.whoCanOpen', { locationId: Id }));
        }
        const { records: after, history } = place.door;
        const ended = clone([after, history, place.door.state()]);
        const isOpen = await place.answer('KvellMove.page', {}, await personOf(at('pat')), '').then((now) => now.ok, () => false);
        return { said, after: ended, last: said[c.earlier?.length ?? 0], isOpen };
    }
    for (const c of [...table.cases, ...table.fieldCases]) {
        const plain = await played(c, {});
        let open;
        const log = await logged(async () => (open = await played(c, { KVELL_MOVE: `${today} ${at('pat')}`, KVELL_NEW_SUPER_ADMIN: `${today} ${at('riley')} lost ${at('dana')}` })));
        assert.ok(log.some((words) => String(words).includes("this center isn't moved over")), 'the way back in is asked too, and names nobody');
        assert.deepEqual([plain.isOpen, open.isOpen], [false, true], c.name); // Pat's page is there all the while
        assert.deepEqual({ ...open, isOpen: false }, plain, c.name);
        assert.ok(!plain.said.some((s) => s && 'move' in s), c.name);
        assert.equal(plain.after[2].access, undefined, c.name);
        if (c.change.send) continue; // a send is answered through the host with the messages, not the door's own answer
        ofAll++;
        const wanted = { ...c, ...(c.keepers?.rust ?? {}) }.answer;
        if (holds(plain.last, wanted)) answeredAsSaid++;
        else assert.fail(`${c.name}: ${JSON.stringify(plain.last)}`);
    }
    assert.equal(answeredAsSaid, ofAll);
    assert.ok(ofAll > 200);
});

// ---------- what each change answers ----------

for (const [where, open] of Object.entries(KVELLS)) {
    test(`every refusal of a change, in its words and its order, ${where}`, async () => {
        const k = await open(await centerOf(THREE), { old: THREE.old });
        const no = (why, message, kind = 'refused') => ({ ok: false, kind, why, message });
        const unreadable = no('unreadable', "That didn't go through. Please reload the page and try again. Nothing was saved.");
        const odd = [null, 5, 'odd', [], {}, { do: 'fly' }, { do: 'answer' }, { do: 'answer', answers: [], draft: 0 }, { do: 'answer', answers: {}, draft: '0' }, { do: 'answer', answers: { Keep: [{ User: 'x', Yes: 'yes' }] }, draft: 0 }, { do: 'answer', answers: { Zone: 5 }, draft: 0 }, { do: 'answer', answers: { Name: 'Half \ud800' }, draft: 0 }, { do: 'add' }, { do: 'add', email: 5 }];
        for (const what of odd) assert.deepEqual(await change(k, what), unreadable, JSON.stringify(what));
        assert.deepEqual(await k.call('pat', 'KvellMove.change', { change: '{not json' }), unreadable);
        assert.equal((await change(k, { do: 'yes' })).message, "That didn't go through. Please reload the page and try again. Nothing was moved.");
        for (const what of ['goOn', 'sayLooked']) assert.deepEqual(await change(k, { do: what }), no('notMoved', "This center isn't moved over yet. Nothing was saved."));
        for (const email of ['riley', '@example.com', 'riley@example.com, kai@example.com', 'riley@example']) assert.deepEqual(await change(k, { do: 'add', email }), no('badEmail', "That isn't a full email address. Nothing was saved."));
        for (const name of ['kai', 'lee', 'pat']) assert.deepEqual(await change(k, { do: 'add', email: at(name).toUpperCase() }), no('already', 'They are in the list already. Nothing was saved.'));
        assert.deepEqual(await change(k, { do: 'add', email: at('riley') }), { ok: true });
        assert.equal((await change(k, { do: 'add', email: at('riley') })).why, 'already');
        assert.deepEqual((await page(k)).people.filter((p) => p.Name === 'Riley').map((p) => [p.Email, p.CameIn, p.Changed]), [[at('riley'), false, null]]);
        assert.deepEqual(await change(k, { do: 'look' }), { ok: true });
        assert.deepEqual(await change(k, { do: 'answer', answers: {}, draft: 0 }), { ok: true });
        assert.deepEqual(await change(k, { do: 'answer', answers: { One: true }, draft: 0 }), no('shown', `${CHANGED} Nothing was saved.`, 'changed')); // another tab kept some
        assert.deepEqual((await page(k)).answers, {});
        assert.deepEqual(await change(k, { do: 'yes', mark: 'x' }), no('shown', `${CHANGED} Nothing was moved.`, 'changed')); // before what is unanswered
        await moved(k, HOW);
        const over = (nothing) => no('moved', `This center is moved over already. ${nothing}`);
        for (const what of [{ do: 'answer', answers: {}, draft: 0 }, { do: 'look' }, { do: 'add', email: 'odd' }]) assert.deepEqual(await change(k, what), over('Nothing was saved.'));
        assert.deepEqual(await change(k, { do: 'yes', mark: 'x' }), over('Nothing was moved.'));
        assert.deepEqual(await change(k, { do: 'answer', answers: 5, draft: 0 }), unreadable); // before moved
        const access = clone(k.door().state().access);
        for (const what of ['goOn', 'sayLooked']) assert.deepEqual(await change(k, { do: what }), { ok: true });
        assert.deepEqual(k.door().state().access, access);
    });
}

test('ACCESS-74 a difference Kvell can\'t explain moves nothing and gives a support code, which is kept in the log', async () => {
    const k = await onCloudflare(await centerOf(THREE), { old: THREE.old });
    const { mark } = await answered(k, HOW);
    k.door().moveOver = () => ({ ok: false, why: 'unexplained' }); // no center made here has one
    let said;
    const log = await logged(async () => (said = await change(k, { do: 'yes', mark })));
    assert.deepEqual([said.ok, said.kind, said.why], [false, 'problem', 'unexplained']);
    const [, code] = /^Kvell can't explain a difference, so nothing was moved\. For support: (\w{3}-\w{3})\.$/.exec(said.message);
    assert.ok(log.some((line) => line.includes(code) && line.includes('KvellMove.change')));
});

test('a page whose facts can\'t be read fails with a support code, and so does a change', async () => {
    const center = await centerOf(THREE);
    center.people['new-1001'] = { email: at('odd'), name: 'Odd' }; // the very id the move would make its own from
    const k = await onCloudflare(center, { old: THREE.old });
    await logged(async () => {
        assert.match((await page(k)).refused, /^Something went wrong, and nothing was changed\. Please try again\. For support: \w{3}-\w{3}\.$/);
        const said = await change(k, { do: 'answer', answers: {}, draft: 0 });
        assert.deepEqual([said.ok, said.kind, said.why], [false, 'problem', undefined]);
    });
});

// ---------- the check, and putting something right ----------

for (const [where, open] of Object.entries(KVELLS)) {
    test(`a wrong answer of each kind is put right by a super admin, and the check says who opens what now and what changed it, ${where}`, async () => {
        const locations = [{ id: 'a', owner: 'dana', only: true, chosen: ['kai', 'sam', 'erin'] }, { id: 'b', owner: 'gone1', only: true }];
        const k = await open(await centerOf({ locations, known: ['dana', 'lee', 'kai', 'sam', 'erin', 'dana.two', 'gone1'] }), { old: ['dana', 'lee', 'dana.two'] });
        // Wrong: Sam is left out; Kai is let in; Lee is a super admin; Dana's two sign-ins are kept as two; nobody is in charge of b.
        await moved(k, { keep: ['dana', 'lee', 'kai', 'erin', 'dana.two'], supers: ['dana', 'lee', 'dana.two'] });
        const ids = Object.fromEntries(await Promise.all(['dana', 'lee', 'kai', 'sam', 'erin', 'dana.two', 'gone1', 'riley', 'pat'].map(async (name) => [name, await idOf(name)])));
        const check = async () => (await page(k)).check;
        const rows = async (id) => (await check()).opens.filter((o) => o.User === ids[id] && (o.After !== o.Now || !o.After)).map((o) => [o.Location, o.After, o.Now, o.Entry?.What ?? null, o.Entry?.By ?? null]);
        assert.deepEqual((await check()).leftOut.sort(), [ids.sam, ids.gone1, ids.pat].sort());
        assert.ok((await check()).opens.every((o) => o.After === o.Now));

        const access = () => k.door().state().access;
        const position = (part) => access().positions.find((p) => p.Part === part).Id;
        async function give(name, what, by = 'lee', decides = 'dana') {
            const asked = await people(k, by, { do: 'ask', user: ids[name], from: '2027-03-02', ...what });
            assert.equal(asked.ok, true, JSON.stringify(asked));
            const { requests } = await k.call(decides, 'KvellPeople.page');
            const request = requests.find((r) => r.Id === asked.id);
            const said = await people(k, decides, { do: 'decide', request: asked.id, yes: true, sameAs: request.SameAs ?? null, shows: request.shows, sure: true });
            assert.equal(said.ok, true, JSON.stringify(said));
        }
        // Someone left out: asked for, and a yes.
        await give('sam', { want: 'letIn', part: 'a' });
        assert.deepEqual(await rows('sam'), [['a', null, 'letIn', 'approved', ids.dana]]);
        assert.ok(!(await check()).leftOut.includes(ids.sam));
        // In charge instead of let in: the right one given, then the wrong one ended.
        await give('kai', { want: 'hold', position: position('a') });
        assert.equal((await people(k, 'dana', { do: 'end', letIn: access().letIns.find((l) => l.User === ids.kai).Id })).ok, true);
        assert.deepEqual((await check()).opens.filter((o) => o.User === ids.kai).map((o) => [o.After, o.Now, 'Entry' in o]), [['letIn', 'inCharge', false]]);
        // Someone opens what they shouldn't: ended.
        assert.equal((await people(k, 'dana', { do: 'end', letIn: access().letIns.find((l) => l.User === ids.erin).Id })).ok, true);
        assert.deepEqual(await rows('erin'), [['a', 'letIn', null, 'ended', ids.dana]]);
        // Nobody was in charge of b.
        await give('kai', { want: 'hold', position: position('b') });
        assert.deepEqual((await rows('kai')).at(-1), ['b', null, 'inCharge', 'approved', ids.dana]);
        // One person kept as two: one sign-in removed. Two people kept as one is the next test.
        assert.equal((await people(k, 'dana', { do: 'remove', user: ids['dana.two'], sure: true })).ok, true);
        assert.deepEqual(await rows('dana.two'), [['a', 'above', null, 'removed', ids.dana], ['b', 'above', null, 'removed', ids.dana]]);
        // Someone who shouldn't be a super admin steps down, and keeps everything else.
        assert.equal((await people(k, 'lee', { do: 'stepDown', sure: true })).ok, true);
        assert.deepEqual((await check()).supers, { said: [ids.dana, ids.lee, ids['dana.two']].sort(), now: [ids.dana] });
        assert.deepEqual(await rows('lee'), []);

        // A location added and one removed since: neither is a difference nobody explains.
        const made = await apply(k, 'dana', 'a', [{ op: 'create', o: 'Kvell_Center__c', ref: 'c', fields: { Name: 'New Example', Time_Zone__c: ZONE } }]);
        assert.equal(made.ok, true, JSON.stringify(made));
        assert.deepEqual((await rows('dana')).map((r) => r.slice(1)), [[null, 'letIn', 'addedPart', ids.dana]]);
        // Someone whose name is taken out is in the check with none.
        assert.equal((await people(k, 'dana', { do: 'eraseName', user: ids['dana.two'] })).ok, true);
        assert.deepEqual((await page(k)).people.find((p) => p.Id === ids['dana.two']), { Id: ids['dana.two'], Name: null, Email: null, Erased: true });
        // Changed past Kvell, no entry says why. (Only the door in memory can be reached into.)
        if (!k.store) {
            for (const p of access().positions) p.Holders = p.Holders.filter((h) => h.User !== ids.lee);
            assert.deepEqual(await rows('lee'), [['a', 'above', null, null, null], ['b', 'above', null, null, null]]);
        }
    });

    test(`two people kept as one are put right by removing both and letting each back in, ${where}`, async () => {
        const k = await open(await centerOf({ locations: [{ id: 'a', owner: 'lee' }], known: ['lee', 'dana', 'dana.other'] }), { old: ['lee'] });
        await moved(k, { supers: ['lee'], keep: ['lee', 'dana', 'dana.other'], one: [['dana', 'dana.other']] });
        const [dana, other, riley] = await Promise.all(['dana', 'dana.other', 'riley'].map(idOf));
        assert.equal((await people(k, 'lee', { do: 'remove', user: dana, sure: true })).ok, true);
        const rows = async () => Object.fromEntries((await page(k)).check.opens.map((o) => [o.User, [o.After, o.Now, o.Entry?.What]]));
        assert.deepEqual([(await rows())[dana], (await rows())[other]], [['inCharge', null, 'removed'], ['inCharge', null, 'removed']]); // both, though one was named
        assert.equal((await refusals(k, 'dana.other', 'a')).load, true);
        await load(k, 'riley'); // the other's new sign-in
        for (const user of [dana, riley]) {
            const { id } = await people(k, 'lee', { do: 'ask', want: 'letIn', part: 'a', user, from: '2027-03-02' });
            const { requests } = await k.call('lee', 'KvellPeople.page');
            assert.equal((await people(k, 'lee', { do: 'decide', request: id, yes: true, sameAs: null, shows: requests.find((r) => r.Id === id).shows })).ok, true);
        }
        assert.deepEqual([(await rows())[dana], (await rows())[riley]], [['inCharge', 'letIn', undefined], [null, 'letIn', 'approved']]);
        const { users } = k.door().state().access;
        assert.notEqual(users.find((u) => u.Id === dana).Person, users.find((u) => u.Id === riley).Person);
    });
}

// ---------- an older version of Kvell, and an older center ----------

/** The Cloudflare part as it was on `main` before a center could be moved over, whole, in a folder of its own. */
async function olderKvell() {
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'kvell-older-'));
    let files;
    try {
        files = execFileSync('git', ['archive', OLDER, 'cloudflare', 'core/door'], { cwd: ROOT, maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'ignore'] });
    } catch {
        throw new Error(`The commit ${OLDER} isn't in this copy of the repository. Run: git fetch --depth=1 origin ${OLDER}`);
    }
    execFileSync('tar', ['-x', '-C', folder], { input: files });
    const { Place: OlderPlace } = await import(pathToFileURL(path.join(folder, 'cloudflare/place.ts')));
    const wasm = new WebAssembly.Module(fs.readFileSync(path.join(folder, 'core/door/kvellDoor.wasm')));
    return { folder, open: (k) => ({ call: calling(((place) => (name, params, person) => place.answer(name, params, person, ''))(new OlderPlace({ storage: k.store }, { ...k.env }, { clock: () => k.clock.now, wasm }))) }) };
}

test('ACCESS-76 an older version of Kvell put over a center moved over reads nothing, says so and writes nothing, and the newer one put back goes on', async () => {
    const older = await olderKvell();
    try {
        const k = await onCloudflare(await centerOf(THREE), { old: THREE.old });
        // Before the move it answers, so the refusal below is the move's doing.
        assert.equal((await load(older.open(k), 'dana', 'a')).location, 'a');
        k.restart();
        await moved(k, HOW);
        const before = everything(k.store);
        const old = older.open(k);
        const UNREAD = { refused: "Kvell couldn't read what it keeps. Please try again in a minute." };
        for (const as of ['dana', 'sam', 'robin']) {
            for (const [name, params] of [['KvellController.loadCenter', { fromDate: '2027-03-01', toDate: '2027-03-12' }], ['KvellController.applyChange', { change: { label: 'x', steps: [] } }], ['KvellPeople.page', {}], ['KvellPeople.change', { change: '{"do":"stepDown"}' }]]) {
                assert.deepEqual(await old.call(as, name, params), UNREAD, `${as} ${name}`);
            }
        }
        assert.equal(everything(k.store), before);
        assert.equal(k.store.db.prepare("SELECT value FROM kept WHERE key = 'state'").get().value, 'Moved over to People and access. This needs a newer Kvell.');
        k.restart();
        assert.equal((await load(k, 'dana', 'a')).location, 'a');
        assert.equal((await refusals(k, 'robin', 'a')).load, true);
    } finally {
        fs.rmSync(older.folder, { recursive: true, force: true });
    }
});

test('DATA-74 once two teachers are one person, no older version reads what is kept or writes a word, and this one goes on', async () => {
    const older = await olderKvell();
    try {
        const k = await onCloudflare(await centerOf(THREE), { old: THREE.old });
        await moved(k, HOW);
        k.restart();
        const kept = (key) => k.store.db.prepare('SELECT value FROM kept WHERE key = ?').get(key)?.value;
        assert.ok(JSON.parse(kept('state over')).access); // what a Kvell that knows access and not this reads
        const door = k.door();
        const by = await idOf('dana');
        const [one, other] = ['a', 'b'].map((id) => door.records.teachers.find((t) => t.Center__c === id).Id);
        assert.deepEqual(door.changePerson({ do: 'join', one, other, keep: one, jobs: [one, other], seen: door.now() }, { by }), { ok: true });
        k.place.kept.write(door);
        for (const name of ['state', 'state over']) assert.equal(kept(name), 'Moved over to People and access. This needs a newer Kvell.');
        const before = everything(k.store);
        const UNREAD = { refused: "Kvell couldn't read what it keeps. Please try again in a minute." };
        assert.deepEqual(await older.open(k).call('dana', 'KvellController.loadCenter', { fromDate: '2027-03-01', toDate: '2027-03-12' }), UNREAD);
        assert.equal(everything(k.store), before);
        k.restart();
        assert.equal((await load(k, 'dana', 'a')).location, 'a');
        assert.deepEqual(k.door().jobsOf(one, { by }).jobs.map((j) => j.location), ['a', 'b']);
        assert.equal((await rename(k, 'dana', 'a', 'Room renamed')).ok, true);
        k.restart();
        assert.equal(k.door().jobsOf(one, { by }).jobs.length, 2);
    } finally {
        fs.rmSync(older.folder, { recursive: true, force: true });
    }
});

test('a center kept by an older version opens here as it was, stays not moved over, and keeps its state where it was', async () => {
    const older = await olderKvell();
    try {
        const k = await onCloudflare(await centerOf(THREE), { old: THREE.old, move: '' });
        const old = older.open(k);
        const seen = (await load(old, 'dana', 'a')).now;
        const renameThere = (kvell, Name) => kvell.call('dana', 'KvellController.applyChange', { change: { label: 'Renamed', area: 'Rooms', action: 'Changed', seen, location: 'a', steps: [{ op: 'update', o: 'Kvell_Room__c', id: 'room-a', fields: { Name } }] } });
        assert.equal((await renameThere(old, 'Older')).ok, true);
        k.restart();
        k.clock.now += 5000;
        assert.equal((await rename(k, 'dana', 'a', 'Newer')).ok, true);
        assert.equal(k.door().state().access, undefined);
        assert.deepEqual(k.store.db.prepare('SELECT key FROM kept ORDER BY key').all().map((r) => r.key), ['people', 'state']);
        assert.ok(!('peopleAndAccess' in (await load(k, 'dana', 'a')) && (await load(k, 'dana', 'a')).peopleAndAccess === 'all'));
        // And the older one goes on from there.
        assert.equal((await load(older.open(k), 'dana', 'a')).records.rooms[0].Name, 'Newer');
    } finally {
        fs.rmSync(older.folder, { recursive: true, force: true });
    }
});

// ---------- made-up centers ----------

test('ACCESS-75 random centers: after the move each person kept opens what today\'s rules, worked out the slow way, opened to them, and nobody else opens anything', async () => {
    const names = ['pat', 'dana', 'sam', 'kai', 'lee', 'riley', 'robin', 'erin'];
    let opened = 0;
    for (let seed = 1; seed <= 40; seed++) {
        const r = randomFrom(seed);
        const some = (chance) => names.filter(() => r.chance(chance));
        const locations = Array.from({ length: r.int(1, 4) }, (_, i) => ({ id: `l${i}`, ...(r.chance(0.8) ? { owner: r.pick(names) } : {}), only: r.chance(0.7), chosen: some(0.3), zone: r.pick([ZONE, ZONE, 'America/Chicago', 'Mars/Base']) }));
        const known = names.filter(() => r.chance(0.8));
        const old = some(0.3);
        const opensNow = (name, l) => !l.only && known.includes(name) || old.includes(name) || l.owner === name || l.chosen.includes(name);
        const has = (name) => known.includes(name) || old.includes(name) || name === 'pat'; // a name: signed in, or in the setting; Pat signs in to do it
        const isOpen = (name, l) => opensNow(name, l) || (name === 'pat' && !l.only);
        const all = names.filter(has).filter((name) => locations.some((l) => isOpen(name, l)));
        if (all.length === 0) continue;
        const kept = all.filter(() => r.chance(0.8));
        const supers = (old.some((n) => kept.includes(n)) ? old : kept).filter((n) => kept.includes(n) && r.chance(0.7));
        if (supers.length === 0) continue;
        for (const [where, open] of Object.entries(KVELLS)) {
            const k = await open(await centerOf({ locations, known }), { old });
            await moved(k, { keep: kept, supers });
            const said = clone(k.door().state().access);
            // Someone confirmed who had the old permission opens every location; anyone else what they opened.
            for (const l of locations) {
                for (const name of names) {
                    const wasOld = old.includes(name);
                    const isKept = kept.includes(name) && has(name);
                    const other = l.owner === name || l.chosen.includes(name) || (!l.only && (known.includes(name) || name === 'pat' || wasOld));
                    const wanted = isKept && (wasOld && supers.includes(name) ? true : other);
                    assert.equal(!(await refusals(k, name, l.id)).load, wanted, `seed ${seed}, ${where}: ${name} at ${l.id} ${JSON.stringify({ locations, known, old, kept, supers })}`);
                    opened += Number(wanted);
                }
            }
            assert.ok(said.users.every((u) => u.Removed === false));
        }
    }
    assert.ok(opened > 200, `only ${opened}`);
});

test('the two keepers make the same move of the same center, byte for byte', async () => {
    for (const copy of Object.values(COPIES)) {
        const { records, state, history, people: known } = await centerOf(copy);
        const old = await Promise.all((copy.old ?? []).filter((n) => !copy.known.includes(n)).map((n) => personOf(at(n))));
        const [users, emails] = ['name', 'email'].map((field) => Object.fromEntries(Object.entries(known).map(([id, p]) => [id, p[field]])));
        const overseers = await Promise.all((copy.old ?? []).filter((n) => copy.known.includes(n)).map(idOf));
        const options = () => clone({ me: null, start: START, users, emails, overseers, saved: { ...state, history } });
        const doors = [memoryDoor(clone(records), options()), rustDoor(clone(records), { ...options(), wasm: KEEPER })];
        const by = await idOf(copy.known[0]);
        const answers = { Keep: Object.keys(known).map((User) => ({ User, Yes: true })), Supers: [{ User: by, Yes: true }], One: true, Name: 'Example center', Same: [] };
        const [js, rust] = doors.map((d) => d.moveLook(answers, { by, old, came: [by] }));
        assert.deepEqual(rust, clone(js));
        // The door looks for itself, whatever the page's mark said.
        assert.deepEqual(doors.map((d) => clone(d.moveOver(answers, { by, old, came: [by], text: `${js.text} ` }))), [{ ok: false, why: 'shown' }, { ok: false, why: 'shown' }]);
        const over = doors.map((d) => d.moveOver(answers, { by, old, came: [by], text: js.text }));
        assert.deepEqual(over[1], clone(over[0]));
        assert.deepEqual(doors[1].state(), clone(doors[0].state()));
        assert.deepEqual(doors[1].history, clone(doors[0].history));
        if (over[0].ok) assert.deepEqual(doors[1].moveCheck(over[0], { by }), clone(doors[0].moveCheck(over[0], { by })));
    }
});
