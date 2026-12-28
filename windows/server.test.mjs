// Kvell on one computer (docs/protocol/desktop.md): the file it keeps and the server only this computer
// reaches. node:sqlite needs Node itself, not Jest's browser stand-in, so these run with `node --test windows/server.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { startKvell, dataFolder, asset } from './server.ts';
import { openStore } from './store.ts';
import { memoryDoor } from '../core/door/memoryDoor.js';

const ME = { id: 'here-dana', name: 'Dana' };
const folder = () => fs.mkdtempSync(path.join(os.tmpdir(), 'kvell-test-'));
const start = (where) => startKvell({ folder: where, port: 0, me: ME });

async function call(kvell, name, params, key = kvell.key) {
    const res = await fetch(`http://127.0.0.1:${kvell.port}/apex/${name}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Kvell-Key': key },
        body: JSON.stringify(params)
    });
    return { status: res.status, body: res.headers.get('content-type')?.includes('json') ? await res.json() : await res.text() };
}

/** A request naming another site as the address it was sent to, as a page elsewhere could (fetch can't). */
const asElsewhere = (kvell) => new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port: kvell.port, path: '/apex/KvellController.loadCenter', method: 'POST', headers: { Host: `evil.example:${kvell.port}`, 'X-Kvell-Key': kvell.key } }, (res) => {
        res.resume();
        resolve(res.statusCode);
    });
    req.on('error', reject);
    req.end('{}');
});

const addCenter = (kvell, seen = kvell.door().now()) => call(kvell, 'KvellController.applyChange', { change: { label: 'Added Birch Example', area: 'Setup', action: 'Added', seen, steps: [{ op: 'create', o: 'Kvell_Center__c', fields: { Name: 'Birch Example', Time_Zone__c: 'America/New_York' } }] } });
const addTeacher = (kvell, seen, Name) => call(kvell, 'KvellController.applyChange', { change: { label: `Added ${Name}`, area: 'Teachers', action: 'Added', seen, steps: [{ op: 'create', o: 'Kvell_Teacher__c', fields: { Name, Role__c: 'Lead' } }] } });

test("the browser's tab and window show Kvell's mark (D173), the files core/brand holds", async () => {
    const kvell = await start(folder());
    try {
        const page = await (await fetch(`http://127.0.0.1:${kvell.port}/`)).text();
        assert.match(page, /<link rel="icon" href="\/kvell-mark\.svg" type="image\/svg\+xml">/);
        const mark = await fetch(`http://127.0.0.1:${kvell.port}/kvell-mark.svg`);
        assert.equal(mark.headers.get('content-type'), 'image/svg+xml');
        assert.equal(await mark.text(), fs.readFileSync(new URL('../core/brand/kvell-mark.svg', import.meta.url), 'utf8'));
        const icon = await fetch(`http://127.0.0.1:${kvell.port}/favicon.ico`);
        assert.equal(icon.headers.get('content-type'), 'image/x-icon');
        assert.ok(Buffer.from(await icon.arrayBuffer()).equals(fs.readFileSync(new URL('../core/brand/kvell.ico', import.meta.url))));
    } finally {
        await kvell.stop();
    }
});

test('DESK-1 Kvell answers only on this computer, only to the page it opened with its key', async () => {
    const kvell = await start(folder());
    try {
        assert.match(kvell.url, /^http:\/\/127\.0\.0\.1:\d+\/#key=[0-9a-f]{48}$/);
        const load = { fromDate: '2026-12-07', toDate: '2026-12-11', locationId: null };
        assert.equal((await call(kvell, 'KvellController.loadCenter', load)).body.ok, true);
        assert.equal((await call(kvell, 'KvellController.loadCenter', load, '')).status, 403);
        assert.equal((await call(kvell, 'KvellController.loadCenter', load, 'f'.repeat(48))).status, 403);
        // A web page elsewhere that names its own address as this computer's gets nothing.
        assert.equal(await asElsewhere(kvell), 403);
        const page = await fetch(`http://127.0.0.1:${kvell.port}/`);
        assert.equal(page.headers.get('cache-control'), 'no-store');
        // The rules as WebAssembly, which the page fetches, as WebAssembly, byte for byte.
        const rules = await fetch(`http://127.0.0.1:${kvell.port}/kvellRules.wasm`);
        assert.equal(rules.headers.get('content-type'), 'application/wasm');
        assert.ok(Buffer.from(await rules.arrayBuffer()).equals(fs.readFileSync(new URL('../core/screens/staticresources/kvellRules.resource', import.meta.url))));
        assert.doesNotMatch(await page.text(), new RegExp(kvell.key));
        // Kvell itself listens on this computer's own address only.
        const res = await fetch(`http://127.0.0.1:${kvell.port}/apex/Nothing.here`, { method: 'POST', headers: { 'X-Kvell-Key': kvell.key } });
        assert.equal((await res.json()).error.message, "That isn't something Kvell does.");
        // The key is kept beside the page's link only in running.json, readable by its owner alone.
        const running = path.join(kvell.folder, 'running.json');
        assert.equal(JSON.parse(fs.readFileSync(running, 'utf8')).url, kvell.url);
        if (process.platform !== 'win32') assert.equal(fs.statSync(running).mode & 0o777, 0o600);
    } finally {
        await kvell.stop();
    }
});

test('DESK-2 a change is in the file before Kvell says it is saved; one not written is said so and undone', async () => {
    const where = folder();
    const kvell = await start(where);
    try {
        const { body } = await addCenter(kvell);
        assert.equal(body.value.ok, true);
        // Read the file from outside, while Kvell runs: the center is there already.
        const other = openStore(path.join(where, 'kvell.db'));
        assert.deepEqual(other.read().records.centers.map((c) => c.Name), ['Birch Example']);
        other.close();
    } finally {
        await kvell.stop();
    }
    // The file can't be written (a full disk, a folder taken away): the change is refused in plain words,
    // and Kvell holds what the file holds, nothing more.
    let failing = false;
    const flaky = (file) => {
        const store = openStore(file);
        return { ...store, write: (door) => (failing ? (() => { throw new Error('disk full'); })() : store.write(door)) };
    };
    const again = await startKvell({ folder: where, port: 0, me: ME, open: flaky });
    try {
        failing = true;
        const failed = await addTeacher(again, again.door().now(), 'Ellis Gorsemoor');
        assert.deepEqual(failed.body.value, { ok: false, kind: 'refused', message: "That wasn't saved: Kvell couldn't write to this computer. Nothing was changed." });
        assert.deepEqual(again.door().records.teachers, []);
        assert.deepEqual(again.door().records.centers.map((c) => c.Name), ['Birch Example']);
        failing = false;
        assert.equal((await addTeacher(again, again.door().now(), 'Frankie Hazelwick')).body.value.ok, true);
    } finally {
        await again.stop();
    }
});

test('DESK-2 in a center moved over, a change to access that could not be written is answered as any change is', async () => {
    const where = folder();
    const first = await start(where);
    await addCenter(first);
    const { records, history } = first.door();
    // Moved over by hand, as no call can.
    const access = { parts: [{ Id: records.centers[0].Id, Under: null }], users: [{ Id: ME.id, Person: 'p1', Super: true, Removed: false }], positions: [], letIns: [], requests: [], record: [], zone: 'America/New_York' };
    const moved = memoryDoor(records, { me: ME.id, users: { [ME.id]: ME.name }, saved: { ...first.door().state(), history, access } });
    await first.stop();
    const store = openStore(path.join(where, 'kvell.db'));
    store.read();
    store.write(moved);
    store.close();
    let failing = true;
    const kvell = await startKvell({ folder: where, port: 0, me: ME, open: (file) => {
        const whole = openStore(file);
        return { ...whole, write: (door) => (failing ? (() => { throw new Error('disk full'); })() : whole.write(door)) };
    } });
    try {
        const add = () => call(kvell, 'KvellPeople.change', { change: { do: 'addPosition', part: access.parts[0].Id, title: 'Director' } });
        assert.deepEqual((await add()).body.value, { ok: false, kind: 'refused', message: "That wasn't saved: Kvell couldn't write to this computer. Nothing was changed." });
        assert.deepEqual(kvell.door().state().access, access);
        // SHOW-853: joining two cards is answered as a change too, never thrown; whose jobs are whose is only read.
        assert.deepEqual((await call(kvell, 'KvellOnePerson.save', { change: JSON.stringify({ do: 'join', one: 't1', other: 't2', keep: 't1', jobs: ['t1', 't2'], seen: null }) })).body.value,
            { ok: false, kind: 'refused', message: "That wasn't saved: Kvell couldn't write to this computer. Nothing was changed." });
        assert.deepEqual((await call(kvell, 'KvellOnePerson.jobsOf', { job: 't1' })).body.value.jobs, []);
        failing = false;
        assert.equal((await add()).body.value.ok, true);
    } finally {
        await kvell.stop();
    }
});

test('DESK-3 closed and opened again, Kvell holds everything as it was, history and Undo included', async () => {
    const where = folder();
    let kvell = await start(where);
    let added;
    let before;
    try {
        await addCenter(kvell);
        added = (await addTeacher(kvell, kvell.door().now(), 'Ellis Gorsemoor')).body.value;
        await addTeacher(kvell, kvell.door().now(), 'Frankie Hazelwick');
        // Undo can't take back an add of a teacher (HIST-8, D288), so it is a rename that is undone below.
        const frankie = kvell.door().records.teachers.find((t) => t.Name === 'Frankie Hazelwick');
        added = (await call(kvell, 'KvellController.applyChange', { change: { label: 'Renamed Frankie', area: 'Teachers', action: 'Changed', seen: kvell.door().now(), steps: [{ op: 'update', o: 'Kvell_Teacher__c', id: frankie.Id, name: 'Frankie Hazelwick', fields: { Name: 'Frankie Hazelwick II' } }] } })).body.value;
        before = structuredClone({ records: kvell.door().records, history: kvell.door().history });
    } finally {
        await kvell.stop();
    }

    kvell = await start(where);
    try {
        assert.deepEqual(kvell.door().records, before.records);
        assert.deepEqual(kvell.door().history, before.history);
        // New ids carry on from where they were, never reusing one.
        const third = (await addTeacher(kvell, kvell.door().now(), 'Gale Inkwillow')).body.value;
        const ids = kvell.door().records.teachers.map((t) => t.Id);
        assert.equal(new Set(ids).size, 3);
        assert.equal(added.ok, true);
        assert.notEqual(third.entryId, added.entryId);
        // A change made from what was read before an edit is still refused after the restart (HIST-3).
        const ellis = kvell.door().records.teachers.find((t) => t.Name === 'Ellis Gorsemoor');
        const stale = await call(kvell, 'KvellController.applyChange', { change: { label: 'Renamed', area: 'Teachers', action: 'Changed', seen: before.history[0].at, steps: [{ op: 'update', o: 'Kvell_Teacher__c', id: ellis.Id, fields: { Name: 'Stale' } }] } });
        assert.equal(stale.body.value.kind, 'changed');
        // Undo of a change made before closing still works, and is kept.
        const undo = await call(kvell, 'KvellController.applyChange', { change: { undo: added.entryId } });
        assert.equal(undo.body.value.ok, true, JSON.stringify(undo.body));
    } finally {
        await kvell.stop();
    }
    kvell = await start(where);
    try {
        assert.deepEqual(kvell.door().records.teachers.map((t) => t.Name).sort(), ['Ellis Gorsemoor', 'Frankie Hazelwick', 'Gale Inkwillow']);
    } finally {
        await kvell.stop();
    }
});

test('DESK-3 time goes on from the clock, never back before what was saved', async () => {
    const where = folder();
    let kvell = await startKvell({ folder: where, port: 0, me: ME, clock: () => Date.UTC(2026, 11, 11, 15) });
    let saved;
    try {
        await addCenter(kvell);
        saved = kvell.door().history.at(-1).at;
    } finally {
        await kvell.stop();
    }
    // The computer's clock set back: Kvell's time still goes forward from the last change.
    kvell = await startKvell({ folder: where, port: 0, me: ME, clock: () => Date.UTC(2026, 11, 10, 9) });
    try {
        await addTeacher(kvell, kvell.door().now(), 'Ellis Gorsemoor');
        assert.ok(Date.parse(kvell.door().history.at(-1).at) > Date.parse(saved));
    } finally {
        await kvell.stop();
    }
});

test('DESK-2 a call too large to take is answered in plain words, and nothing is saved', async () => {
    const kvell = await start(folder());
    try {
        await addCenter(kvell);
        const huge = { change: { label: 'x', seen: kvell.door().now(), steps: [], padding: 'x'.repeat(51 * 1024 * 1024) } };
        const res = await call(kvell, 'KvellController.applyChange', huge);
        assert.deepEqual([res.status, res.body.error.message], [413, 'That is more than Kvell can take in one go. Nothing was saved.']);
        assert.equal(kvell.door().history.length, 1);
    } finally {
        await kvell.stop();
    }
});

test('DESK-2 a large change keeps every letter, whatever language', async () => {
    const kvell = await start(folder());
    try {
        await addCenter(kvell);
        const names = Array.from({ length: 900 }, (_, i) => `José Ñúñez ${i} שׂרה`);
        const steps = names.map((Name) => ({ op: 'create', o: 'Kvell_Teacher__c', fields: { Name, Role__c: 'Lead', Notes__c: 'é'.repeat(100) } }));
        const { body } = await call(kvell, 'KvellController.applyChange', { change: { label: 'Added teachers', area: 'Teachers', action: 'Added', seen: kvell.door().now(), steps } });
        assert.equal(body.value.ok, true);
        assert.deepEqual(kvell.door().records.teachers.map((t) => t.Name), names);
    } finally {
        await kvell.stop();
    }
});

test("DESK-4 the file is kept in the person's own folder for programs' data", () => {
    assert.equal(dataFolder({ LOCALAPPDATA: 'C:\\Users\\dana\\AppData\\Local' }, 'win32', 'C:\\Users\\dana'), path.join('C:\\Users\\dana\\AppData\\Local', 'Kvell'));
    assert.equal(dataFolder({}, 'darwin', '/Users/dana'), '/Users/dana/Library/Application Support/Kvell');
    assert.equal(dataFolder({ KVELL_DATA: '/somewhere' }, 'win32', 'x'), '/somewhere');
});

test('HIST-10 D233 a problem on this computer is said with its support code, and kept in the file under it, in fixed words', async () => {
    const where = folder();
    const kvell = await start(where);
    let said;
    try {
        await addCenter(kvell);
        const door = kvell.door();
        const apply = door.apply;
        door.apply = () => {
            throw new TypeError("Ellis Gorsemoor's note");
        };
        said = (await call(kvell, 'KvellController.applyChange', { change: { label: 'Renamed', seen: door.now(), steps: [] } })).body;
        door.apply = apply;
    } finally {
        await kvell.stop();
    }
    assert.equal(said.ok, true);
    assert.deepEqual([said.value.ok, said.value.kind], [false, 'problem']);
    const code = /^Something went wrong, and nothing was saved\. Please try again\. For support: ([34679ACDEFGHJKMNPQRTUVWXY]{3}-[34679ACDEFGHJKMNPQRTUVWXY]{3})\.$/.exec(said.value.message)?.[1];
    assert.ok(code, said.value.message);
    const { DatabaseSync } = await import('node:sqlite');
    const db = new DatabaseSync(path.join(where, 'kvell.db'));
    try {
        const rows = db.prepare('SELECT code, by, doing, detail FROM support').all().map((r) => ({ ...r }));
        assert.equal(rows.length, 1);
        assert.deepEqual([rows[0].code, rows[0].by, rows[0].doing], [code, ME.id, 'KvellController.applyChange']);
        assert.match(rows[0].detail, /^TypeError at server\.test\.mjs:\d+:\d+$/);
    } finally {
        db.close();
    }
});

test('HIST-10 a problem kept for support more than 30 days ago goes when another is kept', async () => {
    const where = folder();
    const store = openStore(path.join(where, 'kvell.db'));
    try {
        store.note({ code: 'OLD-111', at: '2026-10-01T10:00:00.000Z', by: 'u1', doing: 'KvellController.applyChange', detail: 'Error' });
        store.note({ code: 'MID-222', at: '2026-11-15T10:00:00.000Z', by: 'u1', doing: 'KvellController.applyChange', detail: 'Error' });
        store.note({ code: 'NEW-333', at: '2026-12-10T10:00:00.000Z', by: 'u1', doing: 'KvellController.applyChange', detail: 'Error' });
    } finally {
        store.close();
    }
    const { DatabaseSync } = await import('node:sqlite');
    const db = new DatabaseSync(path.join(where, 'kvell.db'));
    try {
        assert.deepEqual(db.prepare('SELECT code FROM support ORDER BY at').all().map((r) => r.code), ['MID-222', 'NEW-333']);
    } finally {
        db.close();
    }
});

test('ACCESS-48 DESK-3 a removed location\'s history goes from the file with it, and the history goes on after it', async () => {
    const where = folder();
    let kvell = await start(where);
    let before;
    try {
        await addCenter(kvell);
        const birch = kvell.door().records.centers[0].Id;
        const added = await call(kvell, 'KvellController.applyChange', { change: { label: 'Added Cedar Example', area: 'Setup', action: 'Added', location: birch, seen: kvell.door().now(), steps: [{ op: 'create', o: 'Kvell_Center__c', ref: 'cedar', fields: { Name: 'Cedar Example', Time_Zone__c: 'America/New_York' } }] } });
        const cedar = added.body.value.ids.cedar;
        const changed = await call(kvell, 'KvellController.applyChange', { change: { label: 'Changed Cedar Example', area: 'Setup', action: 'Changed', location: cedar, seen: kvell.door().now(), steps: [{ op: 'update', o: 'Kvell_Center__c', id: cedar, fields: { Name: 'Cedar Example 2' } }] } });
        assert.equal(changed.body.value.ok, true);
        assert.equal(kvell.door().history.filter((e) => e.location === cedar).length, 2);
        const removed = await call(kvell, 'KvellController.applyChange', { change: { label: 'Removed Cedar Example 2', area: 'Setup', action: 'Removed', location: cedar, seen: kvell.door().now(), steps: [{ op: 'removeLocation', id: cedar, name: 'Cedar Example 2' }] } });
        assert.equal(removed.body.value.ok, true, JSON.stringify(removed.body));
        assert.deepEqual(kvell.door().history.map((e) => e.location), [birch]);
        assert.equal((await addTeacher(kvell, kvell.door().now(), 'Ellis Gorsemoor')).body.value.ok, true);
        before = structuredClone(kvell.door().history);
    } finally {
        await kvell.stop();
    }
    kvell = await start(where);
    try {
        assert.deepEqual(kvell.door().history, before);
        assert.equal(before.length, 2);
        assert.equal((await addTeacher(kvell, kvell.door().now(), 'Frankie Hazelwick')).body.value.ok, true);
    } finally {
        await kvell.stop();
    }
    kvell = await start(where);
    try {
        assert.deepEqual(kvell.door().history.map((e) => e.label), ['Added Birch Example', 'Added Ellis Gorsemoor', 'Added Frankie Hazelwick']);
    } finally {
        await kvell.stop();
    }
});

// DESK-8 HIST-27 HIST-31: erasing a person's details leaves no trace of them in the file, its journal or what it holds.
test("DESK-8 HIST-30 in a center moved over, a person found by name and erased is taken out of the access record's rows in the file too, each in its place", async () => {
    const where = folder();
    const NAME = 'Ellis Gorsemoor';
    const first = await start(where);
    await addCenter(first);
    const { records, history } = first.door();
    // Moved over by hand, as no call can.
    const part = records.centers[0].Id;
    const added = (Position, Title) => ({ At: '2026-01-05T15:00:00.000Z', By: ME.id, What: 'addedPosition', Position, Part: part, Title });
    const access = { parts: [{ Id: part, Under: null }], users: [{ Id: ME.id, Person: 'p1', Super: true, Removed: false }], positions: [{ Id: 'q1', Part: part, Title: `Lead (${NAME})`, Holders: [] }],
        letIns: [{ Id: 'l1', User: ME.id, Part: part, From: '2026-01-01', To: null }], requests: [], record: [added('q0', 'Director'), added('q1', `Lead (${NAME})`), added('q2', 'Nurse')], zone: 'America/New_York' };
    records.teachers.push({ Id: 'ellis', Name: NAME, Center__c: part, Role__c: 'Lead', Active__c: false, Employee_Number__c: '7340159' });
    const moved = memoryDoor(records, { me: ME.id, users: { [ME.id]: ME.name }, saved: { ...first.door().state(), history, access } });
    await first.stop();
    const store = openStore(path.join(where, 'kvell.db'));
    store.read();
    store.write(moved);
    store.close();
    const holds = () => ['kvell.db', 'kvell.db-wal', 'kvell.db-shm'].map((f) => path.join(where, f)).filter((f) => fs.existsSync(f) && fs.readFileSync(f).toString('latin1').includes(NAME));
    assert.ok(holds().length > 0, 'the file holds the name before the erasure');
    const after = [added('q0', 'Director'), added('q1', 'Lead (Former teacher)'), added('q2', 'Nurse')];
    let kvell = await start(where);
    try {
        const { now, ...found } = (await call(kvell, 'KvellPeople.findToErase', { name: NAME, idNumber: null })).body.value;
        assert.deepEqual(found, { ok: true, found: 'one', id: 'ellis', name: NAME });
        const erased = (await call(kvell, 'KvellController.applyChange', { change: { erase: found.id, name: NAME, seen: now, elsewhere: true } })).body.value;
        assert.equal(erased.ok, true, JSON.stringify(erased));
        assert.deepEqual(kvell.door().state().access.record, after);
    } finally {
        await kvell.stop();
    }
    assert.deepEqual(holds(), []);
    kvell = await start(where);
    try {
        assert.deepEqual(kvell.door().state().access.record, after);
        assert.equal(kvell.door().state().access.positions[0].Title, 'Lead (Former teacher)');
    } finally {
        await kvell.stop();
    }
});

test("DESK-8 HIST-27 HIST-31 after an erasure nothing the file holds, not even its free space or its journal, has the person's name, email, mobile, number or reason", async () => {
    const where = folder();
    const NAME = 'Ellis Gorsemoor';
    const SECRETS = [NAME, 'ellis.gorsemoor@example.org', '555-0147-2288', '7340159', 'Migraine clinic visit', 'Gorsemoor'];
    const holds = () => {
        const out = [];
        for (const f of ['kvell.db', 'kvell.db-wal', 'kvell.db-shm']) {
            const file = path.join(where, f);
            if (!fs.existsSync(file)) continue;
            const text = fs.readFileSync(file).toString('latin1').toLowerCase();
            for (const s of SECRETS) if (text.includes(s.toLowerCase())) out.push(`${f} holds ${s}`);
        }
        return out;
    };
    let kvell = await start(where);
    try {
        await addCenter(kvell);
        const center = kvell.door().records.centers[0].Id;
        const make = (label, area, steps) => call(kvell, 'KvellController.applyChange', { change: { label, area, action: 'Added', location: center, seen: kvell.door().now(), steps } });
        assert.equal((await make(`Added ${NAME}`, 'Teachers', [{ op: 'create', o: 'Kvell_Teacher__c', fields: { Name: NAME, Role__c: 'Lead', Email__c: SECRETS[1], Mobile__c: SECRETS[2], Employee_Number__c: SECRETS[3], Active__c: true } }])).body.value.ok, true);
        const ellis = kvell.door().records.teachers[0];
        assert.equal((await make(`Added an absence for ${NAME}`, 'Time off', [{ op: 'create', o: 'Kvell_Absence__c', fields: { Teacher__c: ellis.Id, Date__c: '2020-01-06', Reason__c: SECRETS[4] } }])).body.value.ok, true);
        assert.equal((await call(kvell, 'KvellController.applyChange', { change: { label: `Made ${NAME} inactive`, area: 'Teachers', action: 'Changed', location: center, seen: kvell.door().now(), steps: [{ op: 'update', o: 'Kvell_Teacher__c', id: ellis.Id, name: NAME, fields: { Active__c: false } }] } })).body.value.ok, true);
        assert.ok(holds().length > 0, 'the file holds them before the erasure, so the search below means something');
        const erased = (await call(kvell, 'KvellController.applyChange', { change: { erase: ellis.Id, name: NAME, location: center, seen: kvell.door().now() } })).body.value;
        assert.equal(erased.ok, true, JSON.stringify(erased));
        assert.deepEqual(holds(), []);
        // The same in what the file holds as rows, and the entries keep their dates and makers.
        const { DatabaseSync } = await import('node:sqlite');
        const db = new DatabaseSync(path.join(where, 'kvell.db'));
        try {
            for (const { name: table } of db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all()) {
                const rows = JSON.stringify(db.prepare(`SELECT * FROM ${table}`).all().map((r) => ({ ...r }))).toLowerCase();
                for (const s of SECRETS) assert.ok(!rows.includes(s.toLowerCase()), `${table} holds ${s}`);
            }
            assert.equal(db.prepare('SELECT COUNT(*) AS n FROM changes').get().n, 5);
        } finally {
            db.close();
        }
    } finally {
        await kvell.stop();
    }
    assert.deepEqual(holds(), []);
    kvell = await start(where);
    try {
        assert.equal(kvell.door().records.teachers[0].Name, 'Former teacher');
        assert.equal(kvell.door().records.teachers[0].Erased__c, true);
        assert.deepEqual(kvell.door().history.map((e) => e.label), ['Added Birch Example', 'Added Former teacher', 'Added an absence for Former teacher', 'Made Former teacher inactive', "Erased a person's details"]);
    } finally {
        await kvell.stop();
    }
});

// DESK-8: when another program holds the file open, the erasure is saved and Kvell says the clean-up isn't finished, then finishes it.
test('DESK-8 an erasure the file could not finish clearing is said so, and cleared at the next save', async () => {
    const where = folder();
    const NAME = 'Ellis Gorsemoor';
    const { DatabaseSync } = await import('node:sqlite');
    const { STILL_CLEARING } = await import('./server.ts');
    const kvell = await start(where);
    let blocker;
    try {
        await addCenter(kvell);
        const center = kvell.door().records.centers[0].Id;
        const make = (label, steps, area = 'Teachers') => call(kvell, 'KvellController.applyChange', { change: { label, area, action: 'Changed', location: center, seen: kvell.door().now(), steps } });
        await make(`Added ${NAME}`, [{ op: 'create', o: 'Kvell_Teacher__c', fields: { Name: NAME, Role__c: 'Lead', Email__c: 'ellis.gorsemoor@example.org', Active__c: false } }]);
        const ellis = kvell.door().records.teachers[0];
        blocker = new DatabaseSync(path.join(where, 'kvell.db'), { readOnly: true });
        blocker.exec('BEGIN');
        blocker.prepare('SELECT count(*) FROM changes').get();
        const erased = (await call(kvell, 'KvellController.applyChange', { change: { erase: ellis.Id, name: NAME, location: center, seen: kvell.door().now() } })).body.value;
        assert.equal(erased.ok, true, JSON.stringify(erased));
        assert.ok(erased.said.includes(STILL_CLEARING), erased.said);
        // DESK-8: the "still to clean" mark was saved with the erasure itself, so a sudden stop is cleaned at the next open.
        const peek = new DatabaseSync(path.join(where, 'kvell.db'), { readOnly: true });
        const mark = peek.prepare("SELECT value FROM kept WHERE key = 'compactPending'").get();
        peek.close();
        assert.ok(mark && String(mark.value).includes('true'), JSON.stringify(mark));
        blocker.exec('COMMIT');
        blocker.close();
        blocker = null;
        const next = (await make('Added Fay Larkin', [{ op: 'create', o: 'Kvell_Teacher__c', fields: { Name: 'Fay Larkin', Role__c: 'Lead' } }])).body.value;
        assert.equal(next.ok, true);
        assert.ok(!(next.said ?? '').includes(STILL_CLEARING));
        for (const f of ['kvell.db', 'kvell.db-wal']) {
            const file = path.join(where, f);
            if (fs.existsSync(file)) assert.ok(!fs.readFileSync(file).toString('latin1').toLowerCase().includes('gorsemoor'), f);
        }
    } finally {
        blocker?.close();
        await kvell.stop();
    }
});

// DESK-8: a stop between the erasure's save and its clean-up (the computer loses power, the program is closed) is cleaned at the next open.
test('DESK-8 a sudden stop between an erasure being saved and the file being cleaned is cleaned at the next open', async () => {
    const { DatabaseSync } = await import('node:sqlite');
    const { keptIn } = await import('../core/door/kept.ts');
    const where = folder();
    const file = path.join(where, 'stop.db');
    let db = new DatabaseSync(file);
    let stopped = false;
    let compacts = 0;
    const over = (db0, { cutAtCompact }) => ({
        all: (q, ...v) => (stopped ? (() => { throw new Error('stopped'); })() : db0.prepare(q).all(...v)),
        run: (q, ...v) => (stopped ? (() => { throw new Error('stopped'); })() : db0.prepare(q).run(...v)),
        transaction(fn) {
            db0.exec('BEGIN IMMEDIATE');
            try {
                fn();
                db0.exec('COMMIT');
            } catch (e) {
                if (db0.isTransaction) db0.exec('ROLLBACK');
                throw e;
            }
        },
        compact() {
            compacts += 1;
            if (cutAtCompact) {
                stopped = true; // nothing more is written after this point, as after a power cut
                throw new Error('stopped');
            }
        }
    });
    const first = keptIn(over(db, { cutAtCompact: true }));
    first.read();
    const door = { records: {}, history: [{ id: 'e1', group: 'erase', label: 'Erased a person\'s details' }], state: () => ({}), rewrittenEntries: () => [], keptRewritten() {} };
    first.write(door);
    assert.equal(compacts, 1);
    db.close();
    stopped = false;
    db = new DatabaseSync(file);
    const second = keptIn(over(db, { cutAtCompact: false }));
    second.read();
    assert.equal(compacts, 2, 'the clean-up was done again at the next open');
    assert.equal(second.unfinished(), false);
    db.close();
});

test('before Kvell is built, the page it can\'t run is never handed over: it says, in words, to build first', () => {
    const empty = folder();
    // Even with the screens' own source beside it (TypeScript, which a browser can't run), app.js is missing.
    fs.writeFileSync(path.join(empty, 'app.ts'), 'export {};');
    assert.throws(() => asset('app.js', empty), /app\.js is missing: run npm run windows:build first\./);
});
