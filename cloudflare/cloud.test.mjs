// Kvell on Cloudflare (docs/protocol/cloud.md): the front, sign-in and the place, run on this computer
// with Cloudflare's storage stood in by SQLite (node:sqlite), so these run with
// `node --test cloudflare/cloud.test.mjs`. `npm run cloudflare:dev` runs the real thing on this Mac.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { front, personOf, ALWAYS, APEX } from './front.ts';
import { Place, deliverCloud, NO_EMAIL, overseersOf, locationOfKey, newFormKey, keyShaped, SHARED_KEY, PAST_ACCESS } from './place.ts';
import { NOT_REPLACED } from '../core/door/host.ts';
import { PIECE, keptIn } from '../core/door/kept.ts';
import fs from 'node:fs';
import { whoIs, forgetKeys } from './signin.ts';
import { memoryDoor } from '../core/door/memoryDoor.js';
import { kvellHost } from '../core/door/host.ts';

// The record keeper in Rust, as Cloudflare hands it to the place (CLOUD-7).
const KEEPER = new WebAssembly.Module(fs.readFileSync(new URL('../core/door/kvellDoor.wasm', import.meta.url)));
const PAGE = '<html><head><!--KVELL--></head><body></body></html>';
const FORM_PAGE = '<html><head></head><body><div id="form"></div><!--FORM--></body></html>';
const FORM_JS = 'form("</script>", "<!--");\r\n// a line end as Windows writes it\r';
const DANA = 'dana.example@example.org';
const SAM = 'sam.sample@example.org';
const BOTH = `${DANA},${SAM}`; // both oversee, named (CLOUD-4)
// A key shaped as a form key that no location has (CLOUD-551), made up for these tests.
const NO_ONES_KEY = 'madeUpFormKeyForTests_0123456789abcdef';

/** Cloudflare's Durable Object storage, as the place uses it, over SQLite in memory. `failing()` makes writes fail. */
function storage(db = new DatabaseSync(':memory:')) {
    let fail = false; // false, 'writes' or 'all'
    return {
        db,
        failing: (how = 'writes') => (fail = how),
        sql: {
            exec(query, ...values) {
                if ((fail === 'writes' && /^(INSERT|DELETE|UPDATE)/.test(query)) || fail === 'all') throw new Error('storage is full');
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
}

/** A Kvell: the front, one place behind it, and who is signed in for each request. */
function kvell({ store = storage(), env = { KVELL_OVERSEERS: BOTH }, clock } = {}) {
    let place = new Place({ storage: store }, env, { clock, wasm: KEEPER });
    const whole = {
        ...env,
        ASSETS: { fetch: async (r) => new Response({ '/index.html': PAGE, '/form.html': FORM_PAGE, '/form.js': FORM_JS, '/kvellRules.wasm': 'rules', '/kvell-mark.svg': 'mark', '/kvell.ico': 'icon' }[new URL(r.url).pathname] ?? 'app();') },
        KVELL: { idFromName: (n) => n, get: () => ({ fetch: (url, init) => place.fetch(new Request(url, init)) }) }
    };
    return {
        store,
        place: () => place,
        restart: () => (place = new Place({ storage: store }, env, { clock, wasm: KEEPER })),
        request: (path, { as, method = 'GET', body, headers = {}, signIn = async () => (as ? { email: as } : null) } = {}) =>
            front.fetch(new Request(`https://kvell.example.workers.dev${path}`, { method, body, headers }), whole, {}, { signIn }),
        async call(as, name, params, headers = { 'X-Kvell': '1', Origin: 'https://kvell.example.workers.dev' }) {
            const res = await this.request(`/apex/${name}`, { as, method: 'POST', body: JSON.stringify(params), headers });
            return { status: res.status, body: res.headers.get('content-type')?.includes('json') ? await res.json() : await res.text() };
        }
    };
}

const change2 = (seen, location) => ({ change: { label: 'Added Cara Float', area: 'Teachers', action: 'Added', seen, location, steps: [{ op: 'create', o: 'Kvell_Teacher__c', fields: { Name: 'Cara Float', Role__c: 'Float' } }] } });
const change = (seen, label, area, steps) => ({ change: { label, area, action: 'Added', seen, steps } });
async function seen(k, as) {
    return (await k.call(as, 'KvellController.changesSince', { since: null })).body.value.now;
}
async function addCenter(k, as) {
    return k.call(as, 'KvellController.applyChange', change(await seen(k, as), 'Added Birch Example', 'Setup', [{ op: 'create', o: 'Kvell_Center__c', fields: { Name: 'Birch Example', Time_Zone__c: 'America/New_York' } }]));
}
async function addTeacher(k, as, Name) {
    return k.call(as, 'KvellController.applyChange', change(await seen(k, as), `Added ${Name}`, 'Teachers', [{ op: 'create', o: 'Kvell_Teacher__c', fields: { Name, Role__c: 'Lead' } }]));
}

// A Cloudflare Access team's key and its signed notes, made here.
const TEAM = 'https://birch-example.cloudflareaccess.com';
const AUD = 'aud-for-this-kvell';
const keys = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
const jwk = { ...(await crypto.subtle.exportKey('jwk', keys.publicKey)), kid: 'k1' };
const b64 = (bytes) => Buffer.from(bytes).toString('base64url');
async function note(body, { kid = 'k1', key = keys.privateKey } = {}) {
    const head = b64(JSON.stringify({ alg: 'RS256', kid }));
    const payload = b64(JSON.stringify(body));
    const signature = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(`${head}.${payload}`));
    return `${head}.${payload}.${b64(new Uint8Array(signature))}`;
}
const certs = async (url) => (url === `${TEAM}/cdn-cgi/access/certs` ? new Response(JSON.stringify({ keys: [jwk] })) : new Response('', { status: 404 }));

test('CLOUD-1 only someone the center\'s Cloudflare Access signed in is answered, and only from Kvell\'s own page', async () => {
    const k = kvell();
    // Nobody signed in: nothing, not even the page.
    assert.equal((await k.request('/')).status, 403);
    assert.equal((await k.call(null, 'KvellController.changesSince', { since: null })).status, 403);
    // Signed in: the page, naming who they are to the screens.
    const page = await (await k.request('/', { as: DANA })).text();
    assert.ok(page.includes(`window.KVELL_ME = "${(await personOf(DANA)).id}"`));
    assert.equal(await (await k.request('/app.js', { as: DANA })).text(), 'app();');
    // The rules (as WebAssembly) the page fetches, as WebAssembly; never to someone not signed in.
    const rules = await k.request('/kvellRules.wasm', { as: DANA });
    assert.deepEqual([rules.headers.get('content-type'), await rules.text()], ['application/wasm', 'rules']);
    assert.equal((await k.request('/kvellRules.wasm')).status, 403);
    // Kvell's mark for the browser's tab (D173), as the files core/brand holds; never to someone not signed in.
    const mark = await k.request('/kvell-mark.svg', { as: DANA });
    assert.deepEqual([mark.headers.get('content-type'), await mark.text()], ['image/svg+xml', 'mark']);
    const icon = await k.request('/favicon.ico', { as: DANA });
    assert.deepEqual([icon.headers.get('content-type'), await icon.text()], ['image/x-icon', 'icon']);
    assert.equal((await k.request('/favicon.ico')).status, 403);
    // A call without Kvell's page's mark, or from another site, is refused.
    assert.equal((await k.call(DANA, 'KvellController.changesSince', { since: null }, {})).status, 403);
    assert.equal((await k.call(DANA, 'KvellController.changesSince', { since: null }, { 'X-Kvell': '1', Origin: 'https://elsewhere.example' })).status, 403);
    assert.equal((await k.call(DANA, 'KvellController.changesSince', { since: null })).body.ok, true);
    assert.equal((await k.request('/apex/KvellController.loadCenter', { as: DANA })).status, 404); // not a GET

    // The signed note: from the center's team, for this Kvell, unexpired, signed by the team's key.
    forgetKeys();
    const env = { ACCESS_TEAM_DOMAIN: TEAM, ACCESS_AUD: AUD };
    const now = Date.UTC(2026, 11, 11, 15);
    const good = { iss: TEAM, aud: [AUD], email: 'Dana.Example@example.org', exp: now / 1000 + 600, nbf: now / 1000 - 5 };
    const ask = async (token, more = {}, url = 'https://kvell.example.workers.dev/') =>
        whoIs(new Request(url, { headers: token ? { 'Cf-Access-Jwt-Assertion': token } : {} }), { ...env, ...more }, { fetch: certs, now });
    assert.deepEqual(await ask(await note(good)), { email: 'dana.example@example.org' });
    assert.equal(await ask(null), null);
    assert.equal(await ask(await note({ ...good, aud: ['another-app'] })), null);
    assert.equal(await ask(await note({ ...good, iss: 'https://elsewhere.cloudflareaccess.com' })), null);
    assert.equal(await ask(await note({ ...good, exp: now / 1000 - 1 })), null);
    assert.equal(await ask(await note({ ...good, email: undefined })), null);
    const other = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign']);
    assert.equal(await ask(await note(good, { key: other.privateKey })), null); // not the team's key
    assert.equal(await ask(await note(good, { kid: 'unknown' })), null);
    assert.equal(await ask(await note({ ...good, nbf: now / 1000 + 600 })), null); // not yet
    const none = `${b64(JSON.stringify({ alg: 'none', kid: 'k1' }))}.${b64(JSON.stringify(good))}.`;
    assert.equal(await ask(none), null);
    const [h, p] = (await note(good)).split('.');
    assert.equal(await ask(`${h}.${p}.`), null);
    // Access's keys unreachable: nobody in, and asked again only after 5 minutes.
    forgetKeys();
    let asked = 0;
    const down = async () => (asked++, new Response('', { status: 503 }));
    const viaDown = async (at) => whoIs(new Request('https://kvell.example.workers.dev/', { headers: { 'Cf-Access-Jwt-Assertion': await note(good) } }), env, { fetch: down, now: at });
    assert.equal(await viaDown(now), null);
    assert.equal(await viaDown(now + 1000), null);
    assert.equal(asked, 1);
    await viaDown(now + 301000);
    assert.equal(asked, 2);
    forgetKeys();
    // Not set up: nobody is let in.
    assert.equal(await ask(await note(good), { ACCESS_AUD: '' }), null);
    assert.equal(await ask(await note(good), { ACCESS_TEAM_DOMAIN: 'https://evil.example' }), null);
    // The Mac's own person: only under `wrangler dev`'s setting, and only for this computer's address.
    assert.deepEqual(await ask(null, { KVELL_LOCAL_PERSON: DANA }, 'http://127.0.0.1:8787/'), { email: DANA });
    assert.deepEqual(await ask(null, { KVELL_LOCAL_PERSON: DANA }, 'http://localhost:8787/'), { email: DANA });
    assert.equal(await ask(null, { KVELL_LOCAL_PERSON: DANA }), null);
    // Every request goes through the front first, even for the screens' files, and there is no other address.
    const config = JSON.parse(fs.readFileSync(new URL('./wrangler.jsonc', import.meta.url), 'utf8').replace(/^\s*\/\/.*$/gm, ''));
    assert.equal(config.assets.run_worker_first, true);
    assert.equal(config.preview_urls, false);
    assert.equal(config.keep_vars, true); // the center's settings survive a new upload
    assert.equal(config.vars, undefined);
});

test('CLOUD-2 a change is kept before Kvell says it is saved; one not kept is said so and undone', async () => {
    const k = kvell();
    const added = await addCenter(k, DANA);
    assert.equal(added.body.value.ok, true);
    // Kept: a place started again (as Cloudflare does) holds it.
    k.restart();
    const read = await k.call(DANA, 'KvellController.loadCenter', { fromDate: '2026-12-07', toDate: '2026-12-11', locationId: null });
    assert.deepEqual(read.body.value.records.centers.map((c) => c.Name), ['Birch Example']);
    // Not kept: said so in plain words, and the place holds only what is kept.
    k.store.failing();
    const lost = await addTeacher(k, DANA, 'Ana Example');
    assert.deepEqual(lost.body.value, { ok: false, kind: 'refused', message: "That wasn't saved: Kvell couldn't write it down. Nothing was changed." });
    k.store.failing(false);
    assert.equal(k.place().door.records.teachers.length, 0);
    // Nothing can be read for a while: said so, and read again on the next call once it can.
    k.store.failing('all');
    assert.equal((await addTeacher(k, DANA, 'Ana Example')).body.value?.ok ?? false, false);
    assert.equal((await k.call(DANA, 'KvellController.changesSince', { since: null })).body.error.message, "Kvell couldn't read what it keeps. Please try again in a minute.");
    k.store.failing(false);
    assert.equal((await addTeacher(k, DANA, 'Ana Example')).body.value.ok, true);
    // Too much at once is refused before anything is read.
    const big = await k.request('/apex/KvellController.applyChange', { as: DANA, method: 'POST', body: 'x'.repeat(50 * 1024 * 1024 + 1), headers: { 'X-Kvell': '1' } });
    assert.equal(big.status, 413);
    // A change too large for one of Cloudflare's values (2 MB) is kept in pieces, and read back whole,
    // letters made of two halves included: message templates each as long as their field holds (DATA-47).
    const long = `x${'🌳'.repeat(16383)}`; // two halves each, one letter out of step, so a piece's end falls inside one
    const templates = Array.from({ length: 13 }, (_, i) => ({ op: 'create', o: 'Kvell_Message_Template__c', fields: { Name: `Long ${i + 1}`, Body__c: long } }));
    const at = await seen(k, DANA);
    const huge = await k.call(DANA, 'KvellController.applyChange', change(at, 'Added long templates', 'Messages', templates));
    assert.equal(huge.body.value.ok, true);
    assert.ok(JSON.stringify(k.place().door.history.at(-1)).length > PIECE);
    assert.ok(k.store.db.prepare('SELECT COUNT(*) AS n FROM pieces').get().n >= 2);
    assert.ok(k.store.db.prepare('SELECT MAX(LENGTH(CAST(data AS BLOB))) AS n FROM pieces').get().n < 2 * 1024 * 1024);
    k.restart();
    await k.call(DANA, 'KvellController.changesSince', { since: null }); // opens it again from what is kept
    assert.deepEqual(k.place().door.records.messageTemplates.filter((t) => t.Name.startsWith('Long ')).map((t) => t.Body__c), templates.map(() => long));
    assert.equal(k.place().door.history.at(-1).records.length > 0, true);
    // Wherever a piece ends, no letter is split.
    const db = new DatabaseSync(':memory:');
    const notes = keptIn({ all: (q, ...v) => db.prepare(q).all(...v), run: (q, ...v) => db.prepare(q).run(...v), transaction: (fn) => fn() });
    for (const start of ['', 'x']) {
        notes.remember('note', `${start}${'🌳'.repeat(PIECE)}`);
        assert.equal(notes.recall('note'), `${start}${'🌳'.repeat(PIECE)}`);
    }
});

test('CLOUD-3 several admins share one Kvell: each change is theirs, and no change overwrites another', async () => {
    let t = Date.UTC(2026, 11, 11, 14);
    const k = kvell({ clock: () => t });
    await addCenter(k, DANA);
    t += 1000;
    const samSeen = await seen(k, SAM);
    t += 1000;
    const ana = await addTeacher(k, DANA, 'Ana Example');
    t += 1000;
    const ben = await addTeacher(k, SAM, 'Ben Sample');
    assert.equal(ben.body.value.ok, true);
    // Each change is kept as the admin's who made it, by their first name.
    const history = await k.call(SAM, 'KvellController.loadHistory', { day: '2026-12-11', area: null, locationId: null });
    assert.deepEqual(history.body.value.entries.map((e) => [e.label, e.by]), [['Added Ben Sample', 'Sam'], ['Added Ana Example', 'Dana'], ['Added Birch Example', 'Dana']]);
    assert.equal(history.body.value.me, (await personOf(SAM)).id);
    // Only the admin who made a change undoes it.
    const notHers = await k.call(SAM, 'KvellController.applyChange', { change: { undo: ana.body.value.entryId } });
    assert.equal(notHers.body.value.ok, false);
    // A record someone else saved since Sam read it is never written over.
    const anaId = Object.values(ana.body.value.ids)[0] ?? k.place().door.records.teachers.find((r) => r.Name === 'Ana Example').Id;
    const stale = await k.call(SAM, 'KvellController.applyChange', { change: { label: 'Renamed Ana', area: 'Teachers', action: 'Changed', seen: samSeen, steps: [{ op: 'update', o: 'Kvell_Teacher__c', id: anaId, fields: { Name: 'Ana Renamed' } }] } });
    assert.equal(stale.body.value.ok, false);
    assert.equal(stale.body.value.kind, 'changed');
    // Two admins at the same moment: each answered as themselves, both kept.
    const [kim, lee] = await Promise.all([addTeacher(k, 'kim@example.org', 'Kai Example'), addTeacher(k, 'lee@example.org', 'Lou Sample')]);
    assert.equal(kim.body.value.ok && lee.body.value.ok, true);
    const both = await k.call(DANA, 'KvellController.loadHistory', { day: '2026-12-11', area: null, locationId: null });
    assert.deepEqual(both.body.value.entries.slice(0, 2).map((e) => [e.label, e.by]).sort(), [['Added Kai Example', 'Kim'], ['Added Lou Sample', 'Lee']]);
    // A name in any alphabet.
    assert.equal((await addTeacher(k, 'zoë.example@example.org', 'Zia Example')).body.value.ok, true);
    // Started again, the place still knows who everyone is.
    k.restart();
    const again = await k.call(DANA, 'KvellController.loadHistory', { day: '2026-12-11', area: null, locationId: null });
    assert.deepEqual(again.body.value.entries.slice(-3).map((e) => e.by), ['Sam', 'Dana', 'Dana']);
    assert.equal(again.body.value.entries[0].by, 'Zoë');
    assert.deepEqual((await personOf('kim@example.org')).name, 'Kim');
    assert.notEqual((await personOf(DANA)).id, (await personOf(SAM)).id);
});

test('CLOUD-3 each call is answered as the admin who made it, whoever called just before', async () => {
    let t = Date.UTC(2026, 11, 11, 14);
    const k = kvell({ env: { KVELL_OVERSEERS: DANA }, clock: () => t });
    const load = async (as, locationId = null) => (await k.call(as, 'KvellController.loadCenter', { fromDate: '2026-12-07', toDate: '2026-12-11', locationId })).body;
    await addCenter(k, DANA);
    t += 1000;
    // A second location is kept to the people chosen: Dana's, made by her; Sam isn't chosen.
    const birch = k.place().door.records.centers[0].Id;
    const cedarChange = change(await seen(k, DANA), 'Added Cedar Example', 'Setup', [{ op: 'create', o: 'Kvell_Center__c', fields: { Name: 'Cedar Example', Time_Zone__c: 'America/New_York' } }]);
    assert.equal((await k.call(DANA, 'KvellController.applyChange', { change: { ...cedarChange.change, location: birch } })).body.value.ok, true);
    const cedar = k.place().door.records.centers.find((c) => c.Name === 'Cedar Example').Id;
    for (let round = 0; round < 2; round++) {
        assert.deepEqual((await load(DANA)).value.locations.map((l) => l.name), ['Birch Example', 'Cedar Example']);
        assert.deepEqual((await load(SAM)).value.locations.map((l) => l.name), ['Birch Example']);
        assert.equal((await load(SAM, cedar)).value.location, birch);
        assert.equal((await load(DANA, cedar)).value.location, cedar);
        assert.equal((await k.call(SAM, 'KvellAccess.whoCanOpen', { locationId: cedar })).body.ok, false);
        assert.equal((await k.call(DANA, 'KvellAccess.whoCanOpen', { locationId: cedar })).body.value.canChange, true);
        assert.equal((await k.call(SAM, 'KvellFile.readPart', { locationId: cedar, kind: 'teachers', afterId: null })).body.ok, false);
        assert.equal((await k.call(DANA, 'KvellFile.readPart', { locationId: cedar, kind: 'teachers', afterId: null })).body.ok, true);
    }
    // A message is sent as the admin who sent it.
    t += 1000;
    await addTeacher(k, SAM, 'Ben Sample');
    const ben = k.place().door.records.teachers.find((r) => r.Name === 'Ben Sample').Id;
    t += 1000;
    await k.call(SAM, 'KvellController.applyChange', change(await seen(k, SAM), 'Drafted a message', 'Messages', [{ op: 'create', o: 'Kvell_Message__c', fields: { Teacher__c: ben, Date__c: '2026-12-11', Status__c: 'Draft', Channel__c: 'Copy', Subject__c: 'Tomorrow' } }]));
    const message = k.place().door.records.messages[0].Id;
    t += 1000;
    const sent = await k.call(SAM, 'KvellController.sendMessages', { messageIds: [message], label: 'Sent a message' });
    assert.deepEqual(sent.body.value.map((m) => [m.Status__c, m.Sent_By__r.Name]), [['Sent', 'Sam']]);
    const history = await k.call(DANA, 'KvellController.loadHistory', { day: '2026-12-11', area: 'Messages', locationId: null });
    assert.deepEqual(history.body.value.entries.map((e) => [e.label, e.by]), [['Sent a message', 'Sam'], ['Drafted a message', 'Sam']]);
});

test('CLOUD-2 CLOUD-3 ACCESS-67 in a center moved over, being signed in, remembered by name or an all-locations admin makes nobody a user, and a change to access is kept before it is said', async () => {
    const k = kvell({ clock: () => NOW });
    const RILEY = 'riley.example@example.org';
    await addCenter(k, DANA);
    await seen(k, SAM); // an all-locations admin, known by name
    const c1 = k.place().door.records.centers[0].Id;
    const [dana, sam, riley] = (await Promise.all([DANA, SAM, RILEY].map((email) => personOf(email)))).map((p) => p.id);
    // Moved over by hand, as no call can: Dana is its only user, a super admin let in to its one location.
    const access = { parts: [{ Id: c1, Under: null }], users: [{ Id: dana, Person: 'p1', Super: true, Removed: false }], positions: [], letIns: [{ Id: 'l1', User: dana, Part: c1, From: '2026-12-01', To: null }], requests: [], record: [], zone: 'America/New_York' };
    k.place().kept.remember('state', { ...k.place().door.state(), access });
    k.restart();
    const page = (as) => k.call(as, 'KvellPeople.page', {});
    const change = async (as, what) => (await k.call(as, 'KvellPeople.change', { change: JSON.stringify(what) })).body.value;
    const load = async (as) => (await k.call(as, 'KvellController.loadCenter', { fromDate: '2026-12-07', toDate: '2026-12-11', locationId: null })).body.value;
    const NO_ACCESS = "You don't have access to Kvell. Please ask whoever manages it at your center.";
    for (const again of [false, true]) {
        for (const as of [SAM, RILEY]) {
            const got = await load(as);
            assert.deepEqual([got.locations, got.noneToOpen, got.canErase, Object.values(got.records).flat()], [[], true, false, []]);
            assert.equal((await page(as)).body.error.message, NO_ACCESS);
            // SHOW-853: nor joins two cards, nor is told whose jobs are whose.
            assert.deepEqual((await k.call(as, 'KvellOnePerson.save', { change: 'not JSON' })).body.value, { ok: false, kind: 'refused', message: "These two can't be joined here. Nothing was saved." });
            assert.deepEqual((await k.call(as, 'KvellOnePerson.jobsOf', { job: 't1' })).body.value.jobs, []);
            assert.deepEqual(await change(as, { do: 'stepDown' }), { ok: false, kind: 'refused', why: 'notAUser', message: `${NO_ACCESS} Nothing was saved.` });
            assert.equal((await addTeacher(k, as, 'Ana Example')).body.value.message, `${NO_ACCESS} Nothing was saved.`);
        }
        const { people, users } = (await page(DANA)).body.value;
        assert.deepEqual(people.map((p) => [p.id, p.standing]).sort(), [[dana, 'user'], [sam, 'new'], [riley, 'new']].sort());
        assert.deepEqual(users, access.users);
        assert.equal((await load(DANA)).location, c1);
        assert.deepEqual([(await load(DANA)).peopleAndAccess, (await load(SAM)).peopleAndAccess], ['all', 'none']);
        assert.ok(people.every((p) => !('email' in p)));
        if (!again) k.restart(); // remembered from what is kept
    }
    // A name here is only a first name: two people of one name are told apart by their emails, from the moment the second signs in.
    const OTHER_SAM = 'sam.other@example.org';
    await seen(k, OTHER_SAM);
    for (const again of [false, true]) {
        const sams = (await page(DANA)).body.value.people.filter((p) => p.name === 'Sam');
        assert.deepEqual(sams.map((p) => p.email).sort(), [OTHER_SAM, SAM].sort());
        if (!again) k.restart();
    }
    // A change that can't be kept is said so, as any change is, and nothing of it stays.
    const letIn = { do: 'ask', want: 'letIn', part: c1, user: riley, from: '2026-12-07' };
    k.store.failing();
    assert.deepEqual(await change(DANA, letIn), { ok: false, kind: 'refused', message: "That wasn't saved: Kvell couldn't write it down. Nothing was changed." });
    k.store.failing(false);
    assert.deepEqual((await page(DANA)).body.value.requests, []);
    // Kept, and there when the place starts again: Riley is let in by a decision, and by nothing else.
    const { id } = await change(DANA, letIn);
    k.restart();
    const [request] = (await page(DANA)).body.value.requests;
    assert.deepEqual([request.Id, request.may, request.shows.who], [id, 'alone', 'new']);
    assert.equal((await load(RILEY)).location, null);
    assert.equal((await change(DANA, { do: 'decide', request: id, yes: true, sameAs: null, shows: request.shows })).ok, true);
    k.restart();
    assert.equal((await load(RILEY)).location, c1);
    assert.equal((await load(SAM)).location, null);
    assert.deepEqual((await page(DANA)).body.value.record.map((e) => e.What), ['asked', 'approved']);
    assert.equal(k.store.db.prepare('SELECT COUNT(*) AS n FROM access').get().n, 2);
});

test('CLOUD-3 in a center moved over, taking out the name of someone removed forgets their name and email in what is kept, with that change or not at all, until they sign in again', async () => {
    const k = kvell({ clock: () => NOW });
    const RILEY = 'riley.example@example.org';
    await addCenter(k, DANA);
    await seen(k, SAM);
    await seen(k, RILEY);
    const c1 = k.place().door.records.centers[0].Id;
    const [dana, sam, riley] = (await Promise.all([DANA, SAM, RILEY].map((email) => personOf(email)))).map((p) => p.id);
    // Moved over by hand, as no call can. Sam was let in once, and is removed.
    const access = { parts: [{ Id: c1, Under: null }], users: [{ Id: dana, Person: 'p1', Super: true, Removed: false }, { Id: sam, Person: 'p2', Super: false, Removed: true }], positions: [], letIns: [], requests: [], record: [], zone: 'America/New_York' };
    k.place().kept.remember('state', { ...k.place().door.state(), access });
    k.restart();
    const change = async (what) => (await k.call(DANA, 'KvellPeople.change', { change: JSON.stringify(what) })).body.value;
    const people = async () => Object.fromEntries((await k.call(DANA, 'KvellPeople.page', {})).body.value.people.map((p) => [p.id, [p.name, p.standing, p.erased]]));
    /** Everything the place keeps, as text: every row of every table. */
    const everything = () => k.store.db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map(({ name }) => JSON.stringify(k.store.db.prepare(`SELECT * FROM "${name}"`).all())).join('\n');
    const kept = () => [SAM, 'Sam'].map((text) => everything().includes(text));
    assert.deepEqual(kept(), [true, true]);

    // One that can't be kept forgets nothing, now or after a restart.
    k.store.failing();
    assert.equal((await change({ do: 'eraseName', user: sam })).ok, false);
    k.store.failing(false);
    assert.deepEqual((await people())[sam], ['Sam', 'removed', undefined]);
    assert.deepEqual(kept(), [true, true]);

    assert.deepEqual(await change({ do: 'eraseName', user: sam }), { ok: true, alone: false, id: null });
    for (const again of [false, true]) {
        assert.deepEqual(kept(), [false, false]);
        assert.deepEqual(await people(), { [dana]: ['Dana', 'user', undefined], [riley]: ['Riley', 'new', undefined], [sam]: [null, 'removed', true] });
        if (!again) k.restart();
    }
    // Only their signing in brings their name back here; it lets them in to nothing, and it can be taken out again.
    await seen(k, SAM);
    assert.deepEqual((await people())[sam], ['Sam', 'removed', true]);
    assert.equal((await k.call(SAM, 'KvellPeople.page', {})).body.value, undefined);
    assert.equal((await change({ do: 'eraseName', user: sam })).ok, true);
    assert.deepEqual(kept(), [false, false]);
});

test('CLOUD-7 a Kvell kept before, by the door in memory, opens under the keeper in Rust as it was, and goes on', async () => {
    const store = storage();
    // As the place kept a center before CLOUD-7: memoryDoor, through host.ts, written by kept.ts.
    const sql = { all: (q, ...v) => store.sql.exec(q, ...v).toArray(), run: (q, ...v) => void store.sql.exec(q, ...v), transaction: (fn) => store.transactionSync(fn) };
    const dana = await personOf(DANA);
    const sam = await personOf(SAM);
    const before = keptIn(sql);
    before.remember('people', { [dana.id]: { email: DANA, name: dana.name }, [sam.id]: { email: SAM, name: sam.name } });
    const old = memoryDoor({}, { start: Date.UTC(2026, 11, 7, 14), me: null, users: { [dana.id]: dana.name, [sam.id]: sam.name }, overseers: [dana.id, sam.id] });
    const as = (person) => kvellHost(old, { me: person.id, deliver: deliverCloud });
    const apply = async (person, label, steps) => {
        const answer = await as(person).call('KvellController.applyChange', { change: { label, area: 'Setup', action: 'Added', seen: old.now(), steps } });
        assert.equal(answer.ok, true, JSON.stringify(answer));
        before.write(old);
        return answer;
    };
    const center = await apply(dana, 'Added Birch Example', [{ op: 'create', o: 'Kvell_Center__c', fields: { Name: 'Birch Example', Time_Zone__c: 'America/New_York' } }]);
    const location = center.ids.center ?? Object.values(center.ids)[0] ?? old.records.centers[0].Id;
    const at = { location };
    const go = async (person, label, steps) => {
        const answer = await as(person).call('KvellController.applyChange', { change: { label, area: 'Teachers', action: 'Added', seen: old.now(), ...at, steps } });
        assert.equal(answer.ok, true, JSON.stringify(answer));
        before.write(old);
        return answer;
    };
    const ana = await go(dana, 'Added Ana Example', [{ op: 'create', o: 'Kvell_Teacher__c', ref: 't', fields: { Name: 'Ana Example', Role__c: 'Lead' } }]);
    await go(sam, 'Added Ben Sample', [{ op: 'create', o: 'Kvell_Teacher__c', fields: { Name: 'Ben Sample', Role__c: 'Float', Email__c: 'ben.sample@example.org' } }]);
    const renamed = await go(dana, 'Renamed Ana', [{ op: 'update', o: 'Kvell_Teacher__c', id: ana.ids.t, fields: { Name: 'Ana Sample' } }]);
    await go(dana, 'Ana is out', [{ op: 'create', o: 'Kvell_Absence__c', fields: { Teacher__c: ana.ids.t, Date__c: '2026-12-08' } }]);
    const undone = await as(dana).call('KvellController.applyChange', { change: { undo: renamed.entryId, ...at } });
    assert.equal(undone.ok, true, JSON.stringify(undone));
    before.write(old);
    // Lists in Kvell's order, so two doors' records compare whatever order a door was given them in.
    const whole = (door) => JSON.stringify({ records: Object.fromEntries(Object.entries(door.records).sort(([a], [b]) => a.localeCompare(b))), history: door.history, state: door.state() });
    const was = whole(old);

    // The same storage, now under the keeper in Rust: what it opens is what was kept, field for field,
    // and it answers a read as the door in memory answers it, opened the same way.
    const clock = () => Date.UTC(2026, 11, 8, 15);
    const k = kvell({ store, clock });
    const read = await k.call(DANA, 'KvellController.changesSince', { since: null, locationId: location });
    assert.equal(read.body.ok, true, JSON.stringify(read.body));
    const kept = keptIn(sql).read();
    const same = memoryDoor(kept.records, { start: clock(), clock, me: null, users: { [dana.id]: dana.name, [sam.id]: sam.name }, overseers: [dana.id, sam.id], saved: { ...kept.state, history: kept.history } });
    const expected = await kvellHost(same, { me: dana.id, deliver: deliverCloud }).call('KvellController.changesSince', { since: null, locationId: location });
    assert.equal(JSON.stringify(read.body.value), JSON.stringify(expected));
    assert.equal(whole(k.place().door), whole(same));
    assert.equal(JSON.parse(whole(k.place().door)).history.length, JSON.parse(was).history.length);
    assert.deepEqual(JSON.parse(whole(k.place().door)).records, JSON.parse(was).records);

    // It goes on from there: a new change is the next in the same history, and kept as before.
    const added = await k.call(SAM, 'KvellController.applyChange', change2(await seen(k, SAM), location));
    assert.equal(added.body.value.ok, true, JSON.stringify(added.body));
    assert.equal(k.place().door.history.length, old.history.length + 1);
    assert.equal(k.place().door.history.at(-1).by, sam.name);

    // And what the keeper in Rust kept, the door in memory opens unchanged too (either keeper opens the other's).
    const after = keptIn(sql).read();
    const back = memoryDoor(after.records, { me: null, users: {}, saved: { ...after.state, history: after.history } });
    assert.equal(whole(back), whole(k.place().door));
});

/** What a call wrote to the Worker's log while it ran: { value, lines }. */
async function logged(run) {
    const lines = [];
    const real = console.error;
    console.error = (line) => lines.push(String(line));
    try {
        return { value: await run(), lines };
    } finally {
        console.error = real;
    }
}

/**
 * HIST-10 (D233): a change that met a problem is answered as Salesforce answers it, ending with its support
 * code, and the Worker's log holds that code in fixed words: the call, the kind of problem and where in Kvell's
 * code, never who asked or what was sent.
 */
function saidWithCode({ value: failed, lines }) {
    assert.equal(failed.body.ok, true);
    const { ok, kind, message } = failed.body.value;
    assert.deepEqual([ok, kind], [false, 'problem']);
    const code = /^Something went wrong, and nothing was saved\. Please try again\. For support: ([34679ACDEFGHJKMNPQRTUVWXY]{3}-[34679ACDEFGHJKMNPQRTUVWXY]{3})\.$/.exec(message)?.[1];
    assert.ok(code, message);
    assert.equal(lines.length, 1, lines.join('\n'));
    assert.match(lines[0], new RegExp(`^Kvell support ${code}: KvellController\\.applyChange, [A-Za-z]+( at [A-Za-z0-9_.-]+\\.m?[jt]s:\\d+:\\d+)?\\.$`));
    assert.doesNotMatch(lines[0], /Ana|Dana|dana|@/);
}

test('CLOUD-7 HIST-10 a refusal, or the place throwing, leaves the door open: the next call reads nothing from storage, and the problem is said with a support code', async () => {
    let broken = false;
    let now = Date.UTC(2026, 11, 7, 14);
    const clock = () => {
        if (broken) throw new Error('the clock stopped');
        return (now += 1000);
    };
    const store = storage();
    let rows = 0; // rows read from storage
    const exec = store.sql.exec;
    store.sql.exec = (query, ...values) => {
        const got = exec(query, ...values);
        if (/^\s*SELECT/i.test(query)) rows += got.toArray().length;
        return got;
    };
    const k = kvell({ store, clock });
    assert.equal((await addCenter(k, DANA)).body.value.ok, true);
    const door = k.place().door;
    const refused = [
        ['KvellController.loadCenter', { fromDate: '2026-12-01', toDate: '2027-03-01', locationId: null }, /two months/],
        ['KvellController.loadHistory', { day: 'soon', area: null, locationId: null }, /Choose a day/],
        ['KvellController.sendMessages', { messageIds: [], label: 'Sent' }, /Choose a message/],
        ['KvellController.noSuchThing', {}, /isn't something Kvell does/],
        ['KvellController.changesSince', { since: '2026-12-07T14:00:00.000Z', locationId: 'c9' }, /isn't available/]
    ];
    rows = 0;
    for (const [name, params, words] of refused) {
        const got = await k.call(DANA, name, params);
        assert.match(JSON.stringify(got.body), words, name);
        assert.equal(k.place().door, door, `${name}: the door goes on`);
    }
    const when = await seen(k, DANA);
    broken = true;
    const failed = await logged(() => k.call(DANA, 'KvellController.applyChange', change(when, 'Added Ana Example', 'Teachers', [{ op: 'create', o: 'Kvell_Teacher__c', fields: { Name: 'Ana Example', Role__c: 'Lead' } }])));
    broken = false;
    saidWithCode(failed);
    assert.equal(k.place().door, door); // the door is as it was before that call
    assert.equal(rows, 0);
    assert.equal((await addTeacher(k, DANA, 'Ana Example')).body.value.ok, true);
    assert.deepEqual(k.place().door.records.teachers.map((t) => t.Name), ['Ana Example']);
});

test('CLOUD-7 HIST-10 when the keeper itself fails, the place opens it again from what is kept before the next call, and the problem is said with a support code', async () => {
    let trap = false;
    const Real = WebAssembly.Instance;
    WebAssembly.Instance = function (module, imports) {
        const exports = { ...new Real(module, imports).exports };
        const call = exports.door_call;
        exports.door_call = (...a) => {
            if (trap) throw new WebAssembly.RuntimeError('unreachable');
            return call(...a);
        };
        return { exports };
    };
    let k;
    let first;
    try {
        k = kvell();
        assert.equal((await addCenter(k, DANA)).body.value.ok, true);
        first = k.place().door;
    } finally {
        WebAssembly.Instance = Real;
    }
    const when = await seen(k, DANA);
    trap = true;
    const failed = await logged(() => k.call(DANA, 'KvellController.applyChange', change(when, 'Added Ana Example', 'Teachers', [{ op: 'create', o: 'Kvell_Teacher__c', fields: { Name: 'Ana Example', Role__c: 'Lead' } }])));
    trap = false;
    saidWithCode(failed);
    assert.equal(k.place().door, null); // dropped, never to answer again
    assert.equal((await addTeacher(k, DANA, 'Ana Example')).body.value.ok, true);
    assert.notEqual(k.place().door, first);
    assert.deepEqual(k.place().door.records.teachers.map((t) => t.Name), ['Ana Example']);
});

test('CLOUD-4 the overseers are the admins the center names by email; when it names nobody, nobody', async () => {
    const named = kvell({ env: { KVELL_OVERSEERS: ` ${DANA.toUpperCase()} , ` } });
    await addCenter(named, DANA);
    const location = (await named.call(DANA, 'KvellController.loadCenter', { fromDate: '2026-12-07', toDate: '2026-12-11', locationId: null })).body.value.location;
    assert.equal((await named.call(DANA, 'KvellAccess.whoCanOpen', { locationId: location })).body.value.canChange, true);
    assert.equal((await named.call(SAM, 'KvellAccess.whoCanOpen', { locationId: location })).body.value.canChange, false);
    const nobody = kvell({ env: {} });
    await addCenter(nobody, DANA);
    const there = (await nobody.call(DANA, 'KvellController.loadCenter', { fromDate: '2026-12-07', toDate: '2026-12-11', locationId: null })).body.value.location;
    assert.equal((await nobody.call(DANA, 'KvellAccess.whoCanOpen', { locationId: there })).body.value.canChange, false);
    const both = kvell();
    await addCenter(both, DANA);
    const at = (await both.call(SAM, 'KvellController.loadCenter', { fromDate: '2026-12-07', toDate: '2026-12-11', locationId: null })).body.value.location;
    assert.equal((await both.call(SAM, 'KvellAccess.whoCanOpen', { locationId: at })).body.value.canChange, true);
});

test('CLOUD-8 "everyone", a pattern or a domain makes nobody an overseer, and says so in the log', async () => {
    for (const setting of ['everyone', 'Everyone', '*', `${DANA},everyone`, '@example.org', 'example.org', '*@example.org', `${DANA}, *`, 'dana.example@*']) {
        const said = [];
        assert.deepEqual([setting, [...overseersOf(setting, (line) => said.push(line))]], [setting, []]);
        assert.equal(said.length, 1, setting);
        assert.match(said[0], /KVELL_OVERSEERS must list admins' emails[\s\S]*nobody oversees/);
        assert.ok(!said[0].includes(DANA), 'the log names no one');
    }
    const quiet = [];
    assert.deepEqual([...overseersOf(` ${SAM.toUpperCase()} ,${DANA}, `, (line) => quiet.push(line))], [SAM, DANA]);
    assert.deepEqual([...overseersOf('', (line) => quiet.push(line))], []);
    assert.deepEqual(quiet, []); // a list of emails, or none, is no problem
    const logged = console.error;
    console.error = () => {};
    try {
        const k = kvell({ env: { KVELL_OVERSEERS: 'everyone' } });
        await addCenter(k, DANA);
        const at = (await k.call(DANA, 'KvellController.loadCenter', { fromDate: '2026-12-07', toDate: '2026-12-11', locationId: null })).body.value.location;
        assert.equal((await k.call(DANA, 'KvellAccess.whoCanOpen', { locationId: at })).body.value.canChange, false);
    } finally {
        console.error = logged;
    }
    // Who someone is comes from Access's signed note alone: a header naming someone else is not read.
    const k = kvell({ env: { KVELL_OVERSEERS: DANA } });
    await addCenter(k, DANA);
    const at = (await k.call(DANA, 'KvellController.loadCenter', { fromDate: '2026-12-07', toDate: '2026-12-11', locationId: null })).body.value.location;
    const forged = { 'X-Kvell': '1', Origin: 'https://kvell.example.workers.dev', 'X-Kvell-Person': encodeURIComponent(JSON.stringify(await personOf(DANA))), 'Cf-Access-Authenticated-User-Email': DANA };
    assert.equal((await k.call(SAM, 'KvellAccess.whoCanOpen', { locationId: at }, forged)).body.value.canChange, false);
});

test('CLOUD-5 no email is sent yet: an email fails saying how to send it; a copied one is sent', () => {
    assert.deepEqual(deliverCloud({ Channel__c: 'Email' }), { status: 'Failed', result: NO_EMAIL });
    assert.match(NO_EMAIL, /choose Copy/);
    assert.equal(deliverCloud({ Channel__c: 'Copy' }).status, 'Sent');
});

test('CLOUD-6 a written skill puts Kvell on a center\'s account behind Access, on the free plan, with nothing secret in a file', () => {
    const here = new URL('.', import.meta.url);
    const skill = fs.readFileSync(new URL('../cloudflare/skills/put-kvell-on-cloudflare/SKILL.md', here), 'utf8');
    // Every setting Kvell reads on Cloudflare is set by the skill, kept in Cloudflare, never in a file.
    const read = new Set();
    for (const file of fs.readdirSync(here).filter((f) => f.endsWith('.ts'))) {
        for (const m of fs.readFileSync(new URL(file, here), 'utf8').matchAll(/env\.([A-Z_]+)/g)) read.add(m[1]);
    }
    read.delete('KVELL_LOCAL_PERSON'); // only on the builder's own computer (CLOUD-1)
    const config = JSON.parse(fs.readFileSync(new URL('wrangler.jsonc', here), 'utf8').replace(/^\s*\/\/.*$/gm, ''));
    read.delete(config.assets.binding); // the screens and the place, named in wrangler.jsonc itself
    for (const b of config.durable_objects.bindings) read.delete(b.name);
    // Those that move a center over, or name a super admin again, are set by a skill of their own.
    const over = fs.readFileSync(new URL('../cloudflare/skills/move-over-cloudflare/SKILL.md', here), 'utf8');
    const setBy = (text) => [...new Set([...text.matchAll(/wrangler secret put ([A-Z_]+)/g)].map((m) => m[1]))].sort();
    assert.deepEqual(setBy(over), ['KVELL_MOVE', 'KVELL_NEW_SUPER_ADMIN']);
    const set = new Set([...setBy(skill), ...setBy(over)]);
    assert.deepEqual([...set].sort(), [...read].sort());
    assert.match(skill, /free plan/);
    // Access goes in front, and is checked: nobody before it (403), its login after (302), then a real sign-in.
    assert.match(skill, /Turn Access on/);
    assert.match(skill, /`403`[\s\S]*`302`[\s\S]*The center signs in/);
    assert.match(skill, /wrangler logout/); // the builder's computer keeps no way into the center's account
    for (const text of [skill, over]) {
        for (const m of text.matchAll(/npx wrangler (deploy|secret|tail)(?! --dry-run)/g)) {
            assert.match(text.slice(Math.max(0, m.index - 40), m.index), /CLOUDFLARE_ACCOUNT_ID=/); // the center's account, named
        }
    }
    assert.equal(config.vars, undefined); // no setting written in the file
    assert.equal(config.keep_vars, true); // putting Kvell there again keeps the center's settings
    assert.equal(config.preview_urls, false); // only the address Access stands in front of
    assert.deepEqual(config.migrations.flatMap((m) => m.new_classes ?? []), []); // the free plan keeps records in SQLite
    assert.deepEqual(config.migrations.flatMap((m) => m.new_sqlite_classes), ['KvellPlace']);
});

// The teacher's time-off form on Cloudflare (CLOUD-550; FORM-1 to FORM-24 as Salesforce's KvellTimeOffForm).
const NOW = Date.parse('2026-12-07T15:00:00Z'); // Monday, 10:00 AM at a New York location
const JSON_TYPE = { 'Content-Type': 'application/json' };
const ORIGIN = 'https://kvell.example.workers.dev';
const asked = (over = {}) => ({ email: 'cara.float@example.org', kind: 'vacation', firstDay: '2026-12-15', lastDay: '', wholeDay: true, startTime: null, endTime: null, note: 'Family visit', extra: '', elapsedMs: 5000, ...over });
async function sendForm(k, body, headers = JSON_TYPE, form = k.form) {
    const res = await k.request(`${form}/send`, { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body), headers, signIn: async () => assert.fail('the form never reads a sign-in') });
    return { status: res.status, text: await res.text() };
}
const outcome = async (k, body, form = k.form) => JSON.parse((await sendForm(k, body, JSON_TYPE, form)).text);
async function update(k, as, o, id, fields) {
    const location = o === 'Kvell_Center__c' ? id : undefined; // with several locations, a change names its own
    return k.call(as, 'KvellController.applyChange', { change: { label: 'Changed', area: 'Setup', action: 'Changed', seen: await seen(k, as), location, steps: [{ op: 'update', o, id, fields }] } });
}
async function add(k, as, o, fields, location) {
    const made = change(await seen(k, as), 'Added', 'Setup', [{ op: 'create', o, ref: 'r', fields }]);
    return (await k.call(as, 'KvellController.applyChange', { change: { ...made.change, location } })).body.value.ids.r;
}
/** Another location, begun from `from` (HIST-22). */
async function addLocation(k, from, fields) {
    const made = await k.call(DANA, 'KvellController.applyChange', { change: { label: `Added ${fields.Name}`, area: 'Setup', action: 'Added', seen: await seen(k, DANA), location: from, steps: [{ op: 'create', o: 'Kvell_Center__c', ref: 'center', fields }] } });
    assert.ok(made.body.value?.ok, JSON.stringify(made.body));
    return made.body.value.ids.center;
}
/** CLOUD-552: a new link for the location, made in Setup; its address's path (`/form/<key>`). */
async function newLink(k, id, as = DANA) {
    const made = await k.call(as, 'KvellFormLink.replaceLink', { locationId: id });
    return new URL(made.body.value.link).pathname;
}
/** A New York location with a link made, its form turned on (unless `on` is false), and two teachers. */
async function formCenter({ on = true } = {}) {
    const k = kvell({ clock: () => NOW });
    await addCenter(k, DANA);
    const id = k.place().door.records.centers[0].Id;
    k.form = await newLink(k, id);
    if (on) await update(k, DANA, 'Kvell_Center__c', id, { Form_Off__c: false });
    const cara = await add(k, DANA, 'Kvell_Teacher__c', { Name: 'Cara Float', Role__c: 'Float', Email__c: 'Cara.Float@example.org', Active__c: true });
    await add(k, DANA, 'Kvell_Teacher__c', { Name: 'Ari Lead', Role__c: 'Lead', Email__c: 'ari.lead@example.org', Active__c: true });
    return { k, id, cara };
}
const requests = (k) => k.place().door.records.requests ?? [];

test('CLOUD-550 the form\'s two addresses answer anyone, read no sign-in, and are the only ones that do', async () => {
    const { k } = await formCenter({ on: false });
    const FORM = k.form;
    let asked_ = 0;
    const counted = async () => (asked_++, null);
    // The page: only the form, its script allowed by its hash alone, never through sign-in.
    const page = await k.request(FORM, { signIn: counted });
    const html = await page.text();
    assert.equal(page.status, 200);
    // As the browser reads it: "</script" can't end the tag early, and line ends are LF, so the hash matches.
    const inline = 'form("<\\/script>", "\\x3C!--");\n// a line end as Windows writes it\n';
    assert.ok(html.includes(`<script type="module">${inline}</script>`));
    const hash = Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(inline))).toString('base64');
    assert.match(page.headers.get('content-security-policy'), new RegExp(`script-src 'sha256-${hash.replace(/[+/]/g, '\\$&')}';`));
    assert.match(page.headers.get('content-security-policy'), /default-src 'none'.*connect-src 'self'.*frame-ancestors 'none'/);
    assert.ok(!html.includes('KVELL_ME') && !html.includes('app.js'));
    assert.equal(asked_, 0);
    // The call: only POST, only JSON, only a few KB, and nothing but an outcome back, whatever cookie comes.
    assert.equal((await k.request(FORM, { method: 'POST', signIn: counted })).status, 405);
    assert.equal((await k.request(`${FORM}/send`, { signIn: counted })).status, 405);
    assert.equal((await sendForm(k, asked(), { 'Content-Type': 'text/plain' })).status, 415);
    assert.equal((await sendForm(k, asked(), { 'Content-Type': 'application/x-www-form-urlencoded' })).status, 415);
    assert.equal((await sendForm(k, asked(), {})).status, 415);
    assert.equal((await sendForm(k, asked({ note: 'x'.repeat(17000) }))).status, 413);
    assert.equal((await sendForm(k, '{"email":')).status, 400);
    assert.equal((await sendForm(k, '["a"]')).status, 400);
    const sent = await sendForm(k, asked(), { ...JSON_TYPE, Cookie: 'CF_Authorization=anything', 'Cf-Access-Jwt-Assertion': 'a.b.c' });
    assert.deepEqual([sent.status, JSON.parse(sent.text)], [200, { outcome: 'closed', errors: {}, message: null }]);
    // Everything else still needs Access: nobody signed in gets nothing, near the form's addresses too.
    for (const path of ['/', '/app.js', '/form', '/form/send', '/form/', `${FORM}/`, `${FORM}/send/`, '/form.js', '/form.html', '/forms', '/form/x']) {
        assert.equal((await k.request(path, { signIn: counted })).status, 403, path);
    }
    assert.equal(asked_, 11);
    assert.equal((await k.call(null, 'KvellTimeOffForm.send', asked())).status, 403);
    // An admin can't reach the form's call as one of Kvell's own: that isn't something Kvell does.
    assert.equal((await k.call(DANA, 'KvellTimeOffForm.send', asked())).body.ok, false);
    assert.equal(requests(k).length, 0);
    // The center lets `/form/` past Access by its own step, once for every location's link; no other pattern.
    const skill = fs.readFileSync(new URL('../cloudflare/skills/put-kvell-on-cloudflare/SKILL.md', import.meta.url), 'utf8');
    const part = skill.slice(skill.indexOf('## The teacher form'));
    assert.match(part, /Public path overrides[\s\S]*- `\/form\/\*`\n\s*- `\/form\/\*\/send`\n\s*- `\/robots.txt`\n/);
    assert.match(part, /Never another pattern with `\*` in it, never `\/` or `\/\*`/);
    assert.match(part, /the project's owner's too/);
    assert.doesNotMatch(part, /wrangler secret put KVELL_FORM_KEY/);
});

test('CLOUD-551 FORM-25 the form is reached only by a location\'s own link; any other is answered as an address that isn\'t there', async () => {
    const { k, id } = await formCenter();
    const FORM = k.form;
    const key = FORM.slice('/form/'.length);
    const nobody = async () => null;
    const admin = async () => ({ email: DANA });
    // An address that isn't Kvell's, and the form's with a wrong key: the same answer, signed in or not.
    for (const signIn of [nobody, admin]) {
        const unknown = await k.request('/no-such-address', { signIn });
        for (const path of ['/form', '/form/send', `/form/${key.slice(0, -1)}`, `/form/${key}x`, `/form/${key.toUpperCase()}`, `/form/${key.slice(0, -1)}/send`, `/form/${key}%20`, `/form/${NO_ONES_KEY}`, `/form/${id}`]) {
            const res = await k.request(path, { signIn });
            assert.deepEqual([path, res.status, await res.text()], [path, unknown.status, await (await k.request('/no-such-address', { signIn })).text()]);
            const sent = await k.request(path, { signIn, method: 'POST', body: JSON.stringify(asked()), headers: JSON_TYPE });
            assert.notEqual(sent.status, 200, path);
        }
    }
    assert.equal(requests(k).length, 0);
    // A location never given a link has none: a key-shaped path opens nothing.
    const fresh = kvell({ clock: () => NOW });
    await addCenter(fresh, DANA);
    assert.equal((await fresh.request(`/form/${NO_ONES_KEY}`, { signIn: nobody })).status, 403);
    // The key is compared whole, by its digest, in constant time, and must be long and plain enough to be secret.
    const keys = { a: NO_ONES_KEY, b: 'anotherMadeUpKeyForTheseTests_0123456789' };
    assert.equal(await locationOfKey(NO_ONES_KEY, keys), 'a');
    for (const given of [NO_ONES_KEY.slice(0, 32), `${NO_ONES_KEY}x`, undefined, '', 'short', 'x'.repeat(31), 'has spaces in it and is long enough too', 'with/slash'.repeat(4)]) {
        assert.equal(await locationOfKey(given, keys), null, String(given));
    }
    for (const stored of ['', 'short', 'x'.repeat(31), 'has spaces in it and is long enough too']) assert.equal(await locationOfKey(stored, { a: stored }), null, stored);
    assert.match(fs.readFileSync(new URL('place.ts', import.meta.url), 'utf8'), /differ \|= mine\[i\] \^ theirs\[i\]/);
    // A key two locations share opens neither, and the log says so with neither the key nor a location.
    const said = [];
    assert.equal(await locationOfKey(NO_ONES_KEY, { a: NO_ONES_KEY, b: NO_ONES_KEY }, (m) => said.push(m)), null);
    assert.deepEqual(said, [SHARED_KEY]);
    assert.ok(!SHARED_KEY.includes(NO_ONES_KEY));
    // Made new, the old link stops at once and the new one works.
    const next = await newLink(k, id);
    assert.notEqual(next, FORM);
    assert.equal((await k.request(FORM, { signIn: nobody })).status, 403);
    assert.equal((await k.request(next, { signIn: nobody })).status, 200);
    assert.equal((await outcome(k, asked(), FORM).catch(() => 'not answered')), 'not answered');
    assert.equal((await outcome(k, asked(), next)).outcome, 'sent');
    // The call goes back to the address the page came from, so the key is never written into the script.
    const send = fs.readFileSync(new URL('formSend.ts', import.meta.url), 'utf8');
    assert.match(send, /fetch\(`\$\{window\.location\.pathname\.replace\(\/\\\/\+\$\/, ''\)\}\/send`/);
    // No form setting is read any more (D269): the keys are Kvell's own.
    for (const file of ['front.ts', 'place.ts', 'worker.ts', 'wrangler.jsonc']) assert.doesNotMatch(fs.readFileSync(new URL(file, import.meta.url), 'utf8'), /KVELL_FORM_KEY/, file);
});

test('CLOUD-551 CLOUD-552 a removed location\'s link opens nothing, and its key goes with it', async () => {
    const { k, id } = await formCenter();
    const nobody = async () => null;
    const elm = await addLocation(k, id, { Name: 'Elm Example', Time_Zone__c: 'America/New_York' });
    await update(k, DANA, 'Kvell_Center__c', elm, { Form_Off__c: false });
    const elmForm = await newLink(k, elm);
    assert.equal((await k.request(elmForm, { signIn: nobody })).status, 200);
    // A key left for a location that is gone (kept before keys went with their location) opens nothing.
    const kept = k.place().formKeys();
    k.place().kept.remember('formKeys', { ...kept, 'a-location-long-gone': NO_ONES_KEY });
    k.restart();
    assert.equal((await k.request(`/form/${NO_ONES_KEY}`, { signIn: nobody })).status, 403);
    const removed = await k.call(DANA, 'KvellController.applyChange', { change: { label: 'Removed Elm Example', area: 'Setup', action: 'Removed', seen: await seen(k, DANA), location: elm, steps: [{ op: 'removeLocation', o: 'Kvell_Center__c', id: elm, name: 'Elm Example' }] } });
    assert.ok(removed.body.value?.ok, JSON.stringify(removed.body));
    assert.equal((await k.request(elmForm, { signIn: nobody })).status, 403);
    assert.equal((await outcome(k, asked(), elmForm).catch(() => 'not answered')), 'not answered');
    assert.ok(!Object.hasOwn(k.place().formKeys(), elm));
    k.restart();
    assert.ok(!Object.hasOwn(k.place().formKeys(), elm)); // kept so, not only in memory
    assert.equal((await outcome(k, asked())).outcome, 'sent'); // the other location's link still works
});

test('ACCESS-48 CLOUD-7 a removed location\'s history goes from what Cloudflare keeps, pieces included, and another location\'s stays', async () => {
    const k = kvell({ clock: () => NOW });
    await addCenter(k, DANA);
    const birch = k.place().door.records.centers[0].Id;
    const elm = await addLocation(k, birch, { Name: 'Elm Example', Time_Zone__c: 'America/New_York' });
    // One entry at Elm too large for one value (kept in pieces), one small, and one at Birch.
    const long = `x${'🌳'.repeat(16383)}`;
    const templates = Array.from({ length: 13 }, (_, i) => ({ op: 'create', o: 'Kvell_Message_Template__c', fields: { Name: `Long ${i + 1}`, Body__c: long } }));
    const huge = await k.call(DANA, 'KvellController.applyChange', { change: { label: 'Added long templates', area: 'Messages', action: 'Added', seen: await seen(k, DANA), location: elm, steps: templates } });
    assert.equal(huge.body.value?.ok, true, JSON.stringify(huge.body).slice(0, 300));
    assert.equal((await update(k, DANA, 'Kvell_Center__c', elm, { Name: 'Elm Example 2' })).body.value.ok, true);
    const addAt = async (Name) => k.call(DANA, 'KvellController.applyChange', { change: { label: `Added ${Name}`, area: 'Teachers', action: 'Added', seen: await seen(k, DANA), location: birch, steps: [{ op: 'create', o: 'Kvell_Teacher__c', fields: { Name, Role__c: 'Lead' } }] } });
    assert.equal((await addAt('Ana Example')).body.value.ok, true);
    const rows = () => k.store.db.prepare('SELECT seq, data FROM changes ORDER BY seq').all();
    assert.ok(rows().some((r) => r.data === '@pieces'), 'an entry is kept in pieces');
    const piecesBefore = k.store.db.prepare('SELECT COUNT(*) AS n FROM pieces').get().n;
    assert.ok(piecesBefore >= 2);
    const removed = await k.call(DANA, 'KvellController.applyChange', { change: { label: 'Removed Elm Example 2', area: 'Setup', action: 'Removed', seen: await seen(k, DANA), location: elm, steps: [{ op: 'removeLocation', o: 'Kvell_Center__c', id: elm, name: 'Elm Example 2' }] } });
    assert.ok(removed.body.value?.ok, JSON.stringify(removed.body));
    const labels = () => k.place().door.history.map((e) => e.label);
    assert.deepEqual(labels(), ['Added Birch Example', 'Added Ana Example']);
    // What is kept matches: no row at Elm, none of its pieces left, and the Birch entries still there.
    assert.deepEqual(rows().map((r) => JSON.parse(r.data).label), ['Added Birch Example', 'Added Ana Example']);
    assert.equal(k.store.db.prepare('SELECT COUNT(*) AS n FROM pieces').get().n, 0);
    // Opened again from what is kept, the same, and a later change goes on after them.
    k.restart();
    await k.call(DANA, 'KvellController.changesSince', { since: null });
    assert.deepEqual(labels(), ['Added Birch Example', 'Added Ana Example']);
    assert.equal((await addAt('Cara Float')).body.value.ok, true);
    k.restart();
    await k.call(DANA, 'KvellController.changesSince', { since: null });
    assert.deepEqual(labels(), ['Added Birch Example', 'Added Ana Example', 'Added Cara Float']);
});

test('CLOUD-551 FORM-25 search engines are asked to list nothing: a header on every answer, the page\'s own tag and robots.txt', async () => {
    const { k } = await formCenter();
    const FORM = k.form;
    const nobody = async () => null;
    for (const res of [await k.request(FORM, { signIn: nobody }), await k.request(`${FORM}/send`, { method: 'POST', body: JSON.stringify(asked()), headers: JSON_TYPE, signIn: nobody }), await k.request('/', { signIn: nobody }), await k.request('/', { as: DANA })]) {
        assert.equal(res.headers.get('x-robots-tag'), 'noindex, nofollow');
    }
    const robots = await k.request('/robots.txt', { signIn: async () => assert.fail('robots.txt reads no sign-in') });
    assert.equal(robots.status, 200);
    assert.equal(await robots.text(), 'User-agent: *\nDisallow: /\n');
    assert.equal(robots.headers.get('x-robots-tag'), 'noindex, nofollow');
    const page = fs.readFileSync(new URL('form.html', import.meta.url), 'utf8');
    assert.match(page, /<meta name="robots" content="noindex, nofollow">/);
});

test('CLOUD-552 FORM-26 FORM-27 Kvell makes and keeps each location\'s key itself, and Setup reads and replaces the link for admins who can open it', async () => {
    const said = [];
    const log = console.log;
    const error = console.error;
    console.log = (...m) => said.push(m.join(' '));
    console.error = (...m) => said.push(m.join(' '));
    try {
        const k = kvell({ clock: () => NOW });
        await addCenter(k, DANA);
        const here = k.place().door.records.centers[0].Id;
        // None yet: no link, and what only the one running Kvell can do, said in plain words.
        const none = await k.call(DANA, 'KvellFormLink.readLink', { locationId: here });
        assert.deepEqual(none.body, { ok: true, value: { location: here, state: 'none', link: null, message: null, note: PAST_ACCESS } });
        assert.match(PAST_ACCESS, /past Cloudflare Access/);
        // Made with the Worker's crypto: 32 random bytes written URL-safe, 43 characters, at this Kvell's own address.
        const made = (await k.call(DANA, 'KvellFormLink.replaceLink', { locationId: here })).body.value;
        assert.equal(made.state, 'set');
        const key = made.link.slice(`${ORIGIN}/form/`.length);
        assert.ok(made.link.startsWith(`${ORIGIN}/form/`));
        assert.match(key, /^[A-Za-z0-9_-]{43}$/);
        assert.ok(keyShaped(key));
        assert.notEqual(newFormKey(), newFormKey());
        assert.match(fs.readFileSync(new URL('place.ts', import.meta.url), 'utf8'), /crypto\.getRandomValues\(new Uint8Array\(32\)\)/);
        // Read again, by any admin who can open the location, it is the same link; kept, it survives a restart.
        assert.equal((await k.call(SAM, 'KvellFormLink.readLink', { locationId: here })).body.value.link, made.link);
        k.restart();
        assert.equal((await k.call(DANA, 'KvellFormLink.readLink', { locationId: here })).body.value.link, made.link);
        // Kept beside the records, never in them: no answer of the screens' own, the history or a Kvell file holds it.
        const loaded = await k.call(DANA, 'KvellController.loadCenter', { fromDate: '2026-12-07', toDate: '2026-12-07' });
        assert.ok(!JSON.stringify(loaded.body).includes(key));
        const part = await k.call(DANA, 'KvellFile.readPart', { locationId: here, kind: 'centers', afterId: null });
        assert.ok(!JSON.stringify(part.body).includes(key));
        assert.ok(!JSON.stringify(k.place().door.history).includes(key));
        const kept = k.store.db.prepare('SELECT * FROM kept').all().map((r) => JSON.stringify(r));
        assert.equal(kept.filter((r) => r.includes(key)).length, 1); // only its own line
        // A location this admin can't open is refused in the words for one that isn't there, and nothing is made.
        const id2 = await addLocation(k, here, { Name: 'Elm Example' });
        const limited = await k.call(DANA, 'KvellController.applyChange', { change: { label: 'Only the people chosen', area: 'Setup', action: 'Changed', seen: await seen(k, DANA), location: id2, steps: [{ op: 'whoOpens', id: id2, name: 'Elm Example', everyone: false }] } });
        assert.equal(limited.body.value.ok, true);
        const outsider = 'kim.outsider@example.org';
        for (const name of ['KvellFormLink.readLink', 'KvellFormLink.replaceLink']) {
            const refused = await k.call(outsider, name, { locationId: id2 });
            assert.deepEqual([refused.body.ok, refused.body.error.message], [false, "That location isn't available. Please reload the page."]);
        }
        assert.equal(k.place().formKeys()[id2], undefined);
        assert.equal((await k.call(null, 'KvellFormLink.readLink', { locationId: here })).status, 403, 'only someone signed in');
        // A key that can't be kept changes nothing, and is answered, not thrown.
        k.store.failing('writes');
        const failed = (await k.call(DANA, 'KvellFormLink.replaceLink', { locationId: here })).body;
        k.store.failing(false);
        assert.deepEqual([failed.ok, failed.value.link, failed.value.message], [true, made.link, NOT_REPLACED]);
        k.restart();
        assert.equal((await k.call(DANA, 'KvellFormLink.readLink', { locationId: here })).body.value.link, made.link);
        // Never logged.
        assert.ok(!said.some((m) => m.includes(key)), 'the key is never logged');
    } finally {
        console.log = log;
        console.error = error;
    }
});

test('CLOUD-550 FORM-24 on Cloudflare the form is off until a location turns it on, and turned off it keeps its link', async () => {
    const k = kvell({ clock: () => NOW });
    await addCenter(k, DANA);
    const id = k.place().door.records.centers[0].Id;
    k.form = await newLink(k, id);
    assert.equal((await outcome(k, asked())).outcome, 'closed'); // never turned on
    const load = async () => (await k.call(DANA, 'KvellController.loadCenter', { fromDate: '2026-12-07', toDate: '2026-12-07' })).body.value.records.centers[0].Form_Off__c;
    assert.equal(await load(), true); // so Setup's "Teachers can send requests on the form page" is unticked
    await update(k, DANA, 'Kvell_Center__c', id, { Form_Off__c: false });
    assert.equal(await load(), false);
    assert.deepEqual(await outcome(k, asked()), { outcome: 'sent', errors: {}, message: null });
    await update(k, DANA, 'Kvell_Center__c', id, { Form_Off__c: true });
    assert.deepEqual(await outcome(k, asked()), { outcome: 'closed', errors: {}, message: null });
    assert.equal(requests(k).length, 1);
    // Turned off, the key is kept: turned on again, the same link takes requests.
    assert.equal(new URL((await k.call(DANA, 'KvellFormLink.readLink', { locationId: id })).body.value.link).pathname, k.form);
    await update(k, DANA, 'Kvell_Center__c', id, { Form_Off__c: false });
    assert.equal((await outcome(k, asked({ email: 'ari.lead@example.org' }))).outcome, 'sent');
    // A location made with the form on (as a Kvell file from Salesforce carries it) still starts off here.
    const made = await k.call(DANA, 'KvellController.applyChange', { change: JSON.stringify({ label: 'Added Elm Example from a Kvell file', area: 'Setup', action: 'Added', seen: await seen(k, DANA), location: id, steps: [{ op: 'create', o: 'Kvell_Center__c', ref: 'center', fields: { Name: 'Elm Example', Form_Off__c: false } }] }) });
    const elm = made.body.value.ids.center;
    assert.equal(k.place().door.records.centers.find((c) => c.Id === elm).Form_Off__c, undefined);
    assert.equal((await outcome(k, asked(), await newLink(k, elm))).outcome, 'closed');
    // Sent as an object too, and with the field's name written in escapes.
    const again = await k.call(DANA, 'KvellController.applyChange', { change: { label: 'Added Oak Example', area: 'Setup', action: 'Added', seen: await seen(k, DANA), location: id, steps: [{ op: 'create', o: 'Kvell_Center__c', ref: 'center', fields: { Name: 'Oak Example', Form_Off__c: false } }] } });
    const escaped = await k.call(DANA, 'KvellController.applyChange', { change: JSON.stringify({ label: 'Added Ash Example', area: 'Setup', action: 'Added', seen: await seen(k, DANA), location: id, steps: [{ op: 'create', o: 'Kvell_Center__c', ref: 'center', fields: { Name: 'Ash Example', Form_Off__c: false } }] }).replace('Form_Off__c', '\\u0046orm_Off__c') });
    for (const made_ of [again, escaped]) assert.equal(k.place().door.records.centers.find((c) => c.Id === made_.body.value.ids.center).Form_Off__c, undefined);
});

test('CLOUD-550 FORM-3 FORM-5 FORM-6 a request is saved as the teacher form\'s, linked only to its one teacher, and answered the same either way', async () => {
    const { k, cara } = await formCenter();
    const matched = await sendForm(k, asked({ email: '  CARA.float@example.org ', note: 'Family\u0007 visit ' }));
    const unmatched = await sendForm(k, asked({ email: 'nobody.here@example.org' }));
    assert.deepEqual([matched.status, matched.text], [unmatched.status, unmatched.text]); // the same, byte for byte
    assert.deepEqual(JSON.parse(matched.text), { outcome: 'sent', errors: {}, message: null });
    const [a, b] = requests(k);
    assert.deepEqual(
        [a.Source__c, a.Status__c, a.From__c, a.Kind__c, a.Start_Date__c, a.Text__c, a.Teacher__c],
        ['Form', 'New', 'cara.float@example.org', 'Vacation', '2026-12-15', 'Family visit', cara]
    );
    assert.deepEqual([b.From__c, b.Teacher__c], ['nobody.here@example.org', undefined]);
    // Its history entry says the teacher form made it, and no admin can undo it.
    const entry = k.place().door.history.at(-1);
    assert.deepEqual([entry.by, entry.area, entry.action, entry.label], ['the teacher form', 'Requests', 'Added', 'Added a request from the teacher form']);
    const changes = (await k.call(SAM, 'KvellController.changesSince', { since: new Date(NOW - 60000).toISOString() })).body.value.entries;
    assert.equal(changes[0].by, 'the teacher form'); // newest first, as another admin is told
    const undo = await k.call(DANA, 'KvellController.applyChange', { change: { undo: entry.id } });
    assert.deepEqual([undo.body.value.ok, undo.body.value.message], [false, 'Only the admin who made a change can undo it.']);
    // Kept before it was said sent (CLOUD-2): a Kvell started again holds both.
    k.restart().open();
    assert.equal(requests(k).length, 2);
    // Two active teachers with one address, or one inactive: unmatched, and still the same answer.
    await add(k, DANA, 'Kvell_Teacher__c', { Name: 'Cara Two', Role__c: 'Float', Email__c: 'cara.float@example.org', Active__c: true });
    await add(k, DANA, 'Kvell_Teacher__c', { Name: 'Old Teacher', Role__c: 'Lead', Email__c: 'old.teacher@example.org', Active__c: false });
    assert.equal((await sendForm(k, asked())).text, matched.text);
    assert.equal((await sendForm(k, asked({ email: 'old.teacher@example.org' }))).text, matched.text);
    assert.deepEqual(requests(k).slice(2).map((r) => r.Teacher__c), [undefined, undefined]);
});

test('CLOUD-550 FORM-4 FORM-7 FORM-8 on Cloudflare every field is checked by the keeper, and a bot is thanked and saved nowhere', async () => {
    const { k } = await formCenter();
    assert.deepEqual(await outcome(k, asked({ email: 'not an address', kind: 'holiday', firstDay: '2026-02-30', lastDay: 'soon', wholeDay: false, startTime: '09:03', note: 'x'.repeat(1001) })), {
        outcome: 'check',
        errors: {
            email: 'Enter an email address like name@example.org.',
            kind: 'Choose sick, vacation or other.',
            firstDay: 'Enter the first day off.',
            lastDay: 'Enter the last day as a date, or leave it empty.',
            times: 'Enter both times, on a 5-minute mark, or choose whole day.',
            note: 'Use 1000 characters or fewer.'
        },
        message: null
    });
    assert.deepEqual((await outcome(k, asked({ firstDay: '2027-12-09' }))).errors, { firstDay: 'Enter a first day from a week ago to a year from now.' });
    assert.deepEqual((await outcome(k, asked({ lastDay: '2026-12-14' }))).errors, { lastDay: "The last day can't be before the first day." });
    assert.deepEqual((await outcome(k, asked({ lastDay: '2027-02-14' }))).errors, { lastDay: 'Ask for up to 60 days at a time.' });
    assert.deepEqual((await outcome(k, asked({ wholeDay: false, startTime: '13:00', endTime: '09:00' }))).errors, { times: 'The end time must be after the start time.' });
    assert.deepEqual((await outcome(k, asked({ email: '' }))).errors, { email: 'Enter your email address.' });
    assert.deepEqual((await outcome(k, asked({ email: 42, kind: ['sick'] }))).errors, { email: 'Enter your email address.', kind: 'Choose sick, vacation or other.' });
    assert.equal(requests(k).length, 0);
    // FORM-7, FORM-8: the hidden field filled, or sent under 3 seconds (or with no time): thanked, saved nowhere.
    for (const bot of [asked({ extra: 'x' }), asked({ elapsedMs: 2999 }), asked({ elapsedMs: null }), asked({ elapsedMs: '5000' })]) {
        assert.deepEqual(await outcome(k, bot), { outcome: 'sent', errors: {}, message: null });
    }
    assert.equal(requests(k).length, 0);
    // Part of a day, on 5-minute marks.
    assert.equal((await outcome(k, asked({ wholeDay: false, startTime: '09:00', endTime: '11:30:00' }))).outcome, 'sent');
    assert.deepEqual([requests(k)[0].Start_Time__c, requests(k)[0].End_Time__c], ['09:00', '11:30']);
});

test('CLOUD-550 FORM-22 FORM-23 on Cloudflare a link\'s key names its location, and the dates are refused only on facts about them', async () => {
    const { k, id } = await formCenter();
    // A second location with its own link: each link's request lands at its own location, whatever the page sends as one.
    const elm = await addLocation(k, id, { Name: 'Elm Example', Time_Zone__c: 'America/New_York' });
    await update(k, DANA, 'Kvell_Center__c', elm, { Form_Off__c: false });
    const elmForm = await newLink(k, elm);
    assert.notEqual(elmForm, k.form);
    assert.equal((await outcome(k, asked({ location: id }), elmForm)).outcome, 'sent');
    assert.equal((await outcome(k, asked({ location: elm }))).outcome, 'sent');
    assert.deepEqual(requests(k).map((r) => r.Center__c), [elm, id]);
    // Closed every day asked for (Saturday and Sunday, Monday to Friday open).
    assert.deepEqual(await outcome(k, asked({ firstDay: '2026-12-12', lastDay: '2026-12-13' })), { outcome: 'refused', errors: {}, message: "We're closed that day." });
    // A no-new-time-off day, except sick time; less notice than the center needs, except sick time.
    await add(k, DANA, 'Kvell_Special_Day__c', { Name: 'Inspection', Date__c: '2026-12-16', No_New_Time_Off__c: true }, id);
    assert.deepEqual(await outcome(k, asked({ firstDay: '2026-12-16' })), { outcome: 'refused', errors: {}, message: "We're not taking new time-off requests for that day. Please contact the office." });
    assert.equal((await outcome(k, asked({ firstDay: '2026-12-16' }), elmForm)).outcome, 'sent'); // the day is the other location's own
    assert.equal((await outcome(k, asked({ firstDay: '2026-12-16', kind: 'sick' }))).outcome, 'sent');
    await update(k, DANA, 'Kvell_Center__c', id, { Notice_Needed__c: 48, Form_Words__c: 'Please call Dana.' });
    assert.deepEqual(await outcome(k, asked({ firstDay: '2026-12-08' })), { outcome: 'refused', errors: {}, message: "That's less notice than we need. Please call Dana." });
    assert.equal((await outcome(k, asked({ firstDay: '2026-12-08', kind: 'sick' }))).outcome, 'sent');
    assert.equal(requests(k).length, 5); // a refused request is saved nowhere
});

test('CLOUD-550 FORM-9 FORM-10 on Cloudflare at most 3 a day from one address and 50 a day at a location, in the same words for any address', async () => {
    const { k } = await formCenter();
    for (let i = 0; i < 3; i++) assert.equal((await outcome(k, asked())).outcome, 'sent');
    assert.deepEqual(await outcome(k, asked({ email: 'CARA.FLOAT@example.org' })), { outcome: 'tooMany', errors: {}, message: null });
    for (let i = 0; i < 47; i++) assert.equal((await outcome(k, asked({ email: `someone.${i}@example.org` }))).outcome, 'sent');
    assert.deepEqual(await outcome(k, asked({ email: 'one.more@example.org' })), { outcome: 'full', errors: {}, message: null });
    assert.equal(requests(k).length, 50);
});

test('CLOUD-9 each refusal writes one line with its reason and path only: no email, address, token or query', async () => {
    const k = kvell();
    const lines = [];
    const warn = console.warn;
    console.warn = (...args) => lines.push(args.join(' '));
    try {
        await k.request('/?token=madeUpToken123');
        await k.call(DANA, 'KvellController.changesSince', { since: null }, { 'X-Forwarded-For': '203.0.113.9' });
        await k.request('/form/aGuessedKeyThatIsNotTheCentersOwn_0000');
        await k.request('/', { as: DANA }); // let in: nothing written
        // near-misses of the form's address: the key is never logged
        await k.request('/Form/nearMissKeyOne_0000000000000000000000');
        await k.request('//form/nearMissKeyTwo_0000000000000000000000');
        await k.request('/forms/nearMissKeyThree_00000000000000000000');
        await k.request('/form/sendPathKeyFour_000000000000000000000/send', { method: 'POST', body: '{}' });
    } finally {
        console.warn = warn;
    }
    assert.deepEqual(lines, [
        'Kvell refused (403): not signed in at /',
        "Kvell refused (403): not from Kvell's own page at /apex/KvellController.changesSince",
        'Kvell refused (403): not signed in at /form/…',
        'Kvell refused (403): not signed in at /form/…',
        'Kvell refused (403): not signed in at /form/…',
        'Kvell refused (403): not signed in at /form/…',
        'Kvell refused (403): not signed in at /form/…'
    ]);
    for (const line of lines) for (const secret of [DANA, 'madeUpToken', '203.0.113.9', 'aGuessedKey', 'nearMissKey', 'sendPathKey', '?']) assert.ok(!line.includes(secret), line);
});

test('CLOUD-10 every answer carries HSTS and nosniff: refusals, pages, the form, robots.txt and the place\'s own', async () => {
    const { k } = await formCenter();
    const FORM = k.form;
    const answers = [
        await k.request('/'),
        await k.request('/', { as: DANA }),
        await k.request('/nowhere', { as: DANA }),
        await k.request('/robots.txt'),
        await k.request(FORM),
        await k.request(`${FORM}/send`, { method: 'POST', body: '{}', headers: { 'Content-Type': 'application/json' } }),
        await k.request('/apex/KvellController.changesSince', { as: DANA, method: 'POST', body: JSON.stringify({ since: null }), headers: { 'X-Kvell': '1' } })
    ];
    assert.deepEqual(ALWAYS, { 'Strict-Transport-Security': 'max-age=31536000; includeSubDomains', 'X-Content-Type-Options': 'nosniff' });
    for (const a of answers) {
        assert.equal(a.headers.get('strict-transport-security'), 'max-age=31536000; includeSubDomains');
        assert.equal(a.headers.get('x-content-type-options'), 'nosniff');
    }
});

test('CLOUD-11 every /apex answer carries no-store, nosniff, no-referrer and a policy of nothing, its body and status unchanged', async () => {
    const k = kvell();
    const headers = { 'X-Kvell': '1' };
    const plain = await k.place().fetch(new Request('https://kvell/KvellController.changesSince', { method: 'POST', headers: { 'X-Kvell-Person': encodeURIComponent(JSON.stringify(await personOf(DANA))) }, body: JSON.stringify({ since: null }) }));
    const placeBody = await plain.json();
    const answers = [
        await k.request('/apex/KvellController.changesSince', { as: DANA, method: 'POST', body: JSON.stringify({ since: null }), headers }),
        await k.request('/apex/KvellController.noSuchCall', { as: DANA, method: 'POST', body: '{}', headers }),
        await k.request('/apex/KvellController.applyChange', { as: DANA, method: 'POST', body: 'x'.repeat(10 * 1024 * 1024 + 1), headers })
    ];
    assert.deepEqual(APEX, { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'" });
    for (const a of answers) {
        for (const [name, value] of Object.entries(APEX)) assert.equal(a.headers.get(name), value, name);
        assert.equal(a.headers.get('strict-transport-security'), 'max-age=31536000; includeSubDomains');
    }
    assert.equal(answers[0].status, plain.status);
    const got = await answers[0].json();
    assert.equal(got.ok, placeBody.ok);
    assert.deepEqual(Object.keys(got.value).sort(), Object.keys(placeBody.value).sort());
    assert.equal(answers[2].status, 413);
});

test('CLOUD-12 the Worker\'s own answers keep their window apart and report what their policy blocks, logged without personal data', async () => {
    const { k } = await formCenter();
    const FORM = k.form;
    for (const a of [await k.request('/'), await k.request('/', { as: DANA }), await k.request(FORM), await k.request('/nowhere', { as: DANA })]) {
        assert.equal(a.headers.get('cross-origin-opener-policy'), 'same-origin');
        assert.match(a.headers.get('content-security-policy'), /report-uri \/csp-report; report-to csp/);
        assert.equal(a.headers.get('reporting-endpoints'), 'csp="/csp-report"');
    }
    const lines = [];
    const warn = console.warn;
    console.warn = (...args) => lines.push(args.join(' '));
    const answers = [];
    try {
        answers.push(await k.request('/csp-report', { method: 'POST', headers: { 'Content-Type': 'application/csp-report' }, body: JSON.stringify({ 'csp-report': { 'document-uri': `https://kvell.example.workers.dev${FORM}`, 'blocked-uri': 'https://evil.example/x.js', 'violated-directive': 'script-src-elem', 'script-sample': DANA } }) }));
        answers.push(await k.request('/csp-report', { method: 'POST', headers: { 'Content-Type': 'application/reports+json' }, body: JSON.stringify([{ type: 'csp-violation', url: 'https://kvell.example.workers.dev/', body: { effectiveDirective: 'img-src', blockedURL: 'https://evil.example/p.png', sample: SAM } }]) }));
        answers.push(await k.request('/csp-report', { method: 'POST', body: '{"csp-report":{"violated-directive":"<b>dana.example@example.org</b>"}}' }));
        answers.push(await k.request('/csp-report', { method: 'POST', body: 'x'.repeat(9 * 1024) }));
    } finally {
        console.warn = warn;
    }
    for (const a of answers) {
        assert.equal(a.status, 204);
        assert.equal(await a.text(), '');
        assert.equal(a.headers.get('strict-transport-security'), 'max-age=31536000; includeSubDomains');
    }
    assert.deepEqual(lines, ['Kvell page policy blocked: script-src-elem', 'Kvell page policy blocked: img-src', 'Kvell page policy blocked: unknown', 'Kvell page policy blocked: unknown']);
    for (const line of lines) for (const secret of [DANA, SAM, 'evil', FORM.split('/').pop(), 'example']) assert.ok(!line.includes(secret), line);
});

// CLOUD-583 HIST-27 HIST-31: an erasure is kept as any change is, and leaves nothing of the person in what is kept.
test("CLOUD-583 HIST-27 HIST-31 an erasure is kept, and nothing the place keeps has the person's name, email, mobile, number or reason", async () => {
    const store = storage();
    const k = kvell({ store });
    const NAME = 'Ellis Gorsemoor';
    const SECRETS = [NAME, 'ellis.gorsemoor@example.org', '555-0147-2288', '7340159', 'Migraine clinic visit', 'Gorsemoor'];
    const holds = () => {
        const out = [];
        for (const { name } of store.db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all()) {
            const rows = JSON.stringify(store.db.prepare(`SELECT * FROM ${name}`).all().map((r) => ({ ...r }))).toLowerCase();
            for (const s of SECRETS) if (rows.includes(s.toLowerCase())) out.push(`${name} holds ${s}`);
        }
        return out;
    };
    const location = (await addCenter(k, DANA)).body.value.ids?.center ?? k.place().door.records.centers[0].Id;
    const go = async (label, area, steps, action = 'Added') => {
        const answer = await k.call(DANA, 'KvellController.applyChange', { change: { label, area, action, seen: await seen(k, DANA), location, steps } });
        assert.equal(answer.body.value.ok, true, JSON.stringify(answer.body));
        return answer.body.value;
    };
    await go(`Added ${NAME}`, 'Teachers', [{ op: 'create', o: 'Kvell_Teacher__c', ref: 't', fields: { Name: NAME, Role__c: 'Lead', Email__c: SECRETS[1], Mobile__c: SECRETS[2], Employee_Number__c: SECRETS[3], Active__c: true } }]);
    const ellis = k.place().door.records.teachers[0];
    await go(`Added an absence for ${NAME}`, 'Time off', [{ op: 'create', o: 'Kvell_Absence__c', fields: { Teacher__c: ellis.Id, Date__c: '2020-01-06', Reason__c: SECRETS[4] } }]);
    await go(`Made ${NAME} inactive`, 'Teachers', [{ op: 'update', o: 'Kvell_Teacher__c', id: ellis.Id, name: NAME, fields: { Active__c: false } }], 'Changed');
    assert.ok(holds().length > 0, 'what is kept holds them before the erasure, so the search below means something');
    const before = k.place().door.history.length;
    assert.equal(k.place().kept.recall('staffReceipts').length, 1);
    const erased = await k.call(DANA, 'KvellController.applyChange', { change: { erase: ellis.Id, name: NAME, location, seen: await seen(k, DANA) } });
    assert.equal(erased.body.value.ok, true, JSON.stringify(erased.body));
    assert.deepEqual(k.place().kept.recall('staffReceipts'), []);
    assert.deepEqual(holds(), []);
    assert.equal(k.place().door.history.length, before + 1);
    // Kept: another place opened from the same storage has the person erased, and the entries as they were rewritten.
    const again = kvell({ store });
    const read = await again.call(SAM, 'KvellController.changesSince', { since: null, locationId: location });
    assert.equal(read.body.ok, true, JSON.stringify(read.body));
    assert.equal(again.place().door.records.teachers[0].Name, 'Former teacher');
    assert.equal(again.place().door.records.teachers[0].Erased__c, true);
    assert.deepEqual(again.place().door.history.map((e) => e.label), ['Added Birch Example', 'Added Former teacher', 'Added an absence for Former teacher', 'Made Former teacher inactive', "Erased a person's details"]);
    assert.deepEqual(holds(), []);
});

// CLOUD-583: a write that fails leaves the erasure undone, as any change (CLOUD-2).
test('CLOUD-583 CLOUD-2 an erasure that could not be kept is said so, and nothing is erased', async () => {
    const store = storage();
    const k = kvell({ store });
    const location = (await addCenter(k, DANA)).body.value.ids?.center ?? k.place().door.records.centers[0].Id;
    const added = await k.call(DANA, 'KvellController.applyChange', { change: { label: 'Added Ellis Gorsemoor', area: 'Teachers', action: 'Added', seen: await seen(k, DANA), location, steps: [{ op: 'create', o: 'Kvell_Teacher__c', fields: { Name: 'Ellis Gorsemoor', Role__c: 'Lead', Active__c: false } }] } });
    assert.equal(added.body.value.ok, true, JSON.stringify(added.body));
    const ellis = k.place().door.records.teachers[0];
    store.failing('writes');
    const erased = await k.call(DANA, 'KvellController.applyChange', { change: { erase: ellis.Id, name: 'Ellis Gorsemoor', location, seen: await seen(k, DANA) } });
    assert.equal(erased.body.value.ok, false);
    store.failing(false);
    assert.equal(k.place().door.records.teachers[0].Name, 'Ellis Gorsemoor');
    assert.equal(JSON.stringify(store.db.prepare('SELECT data FROM changes').all().map((r) => ({ ...r }))).includes('Erased a person'), false);
});

// Use a new Place and a normal read so an in-memory result cannot stand in for a commit.
async function reopen(k) {
    k.restart();
    const read = await k.call(DANA, 'KvellController.loadCenter', { fromDate: '2026-12-07', toDate: '2026-12-11', locationId: null });
    return read.body.value.records.teachers;
}

async function saveStaff(k, as, data) {
    return (await k.call(as, 'KvellController.applyChange', data)).body.value;
}

test('CLOUD-1 an expired sign-in cannot save, and renewal allows one save', async () => {
    forgetKeys();
    const k = kvell({ env: { KVELL_OVERSEERS: BOTH, ACCESS_TEAM_DOMAIN: TEAM, ACCESS_AUD: AUD } });
    await addCenter(k, DANA);
    const body = JSON.stringify(change2(await seen(k, DANA)));
    const now = Date.UTC(2026, 11, 11, 15);
    const submit = async (exp) => k.request('/apex/KvellController.applyChange', {
        method: 'POST',
        body,
        headers: {
            'X-Kvell': '1',
            Origin: 'https://kvell.example.workers.dev',
            'Cf-Access-Jwt-Assertion': await note({ iss: TEAM, aud: [AUD], email: DANA, exp })
        },
        signIn: (request, env) => whoIs(request, env, { fetch: certs, now })
    });
    try {
        assert.equal((await submit(now / 1000 - 60)).status, 403);
        assert.equal((await reopen(k)).length, 0);
        assert.equal((await (await submit(now / 1000 + 600)).json()).value.ok, true);
        assert.equal((await reopen(k)).length, 1);
        assert.equal((await submit(now / 1000 - 60)).status, 403);
        assert.equal((await reopen(k)).length, 1);
    } finally {
        forgetKeys();
    }
});

test('CLOUD-3 two edits of one record have one winner, and a fresh read allows the other edit', async () => {
    for (let i = 0; i < 12; i++) {
        const k = kvell();
        await addCenter(k, DANA);
        await addTeacher(k, DANA, 'Initial Example');
        const id = (await reopen(k))[0].Id;
        const version = await seen(k, DANA);
        const rename = (as, Name, stamp) => saveStaff(k, as, {
            change: { label: 'Renamed', area: 'Teachers', action: 'Changed', seen: stamp,
                steps: [{ op: 'update', o: 'Kvell_Teacher__c', id, fields: { Name } }] }
        });
        const names = ['First Example', 'Second Example'];
        const users = i % 2 ? [DANA, SAM] : [SAM, DANA];
        const answers = await Promise.all(users.map((as, j) => rename(as, names[j], version)));
        assert.equal(answers.filter((a) => a.ok).length, 1);
        const loser = answers.findIndex((a) => !a.ok);
        assert.equal(answers[loser].kind, 'changed');
        assert.deepEqual((await reopen(k)).map((t) => t.Name), [names[1 - loser]]);
        assert.equal((await rename(users[loser], names[loser], await seen(k, users[loser]))).ok, true);
        assert.deepEqual((await reopen(k)).map((t) => t.Name), [names[loser]]);
    }
});

test('CLOUD-2 an interrupted staff batch rolls back at each write and retries cleanly', async () => {
    for (let failAt = 1; failAt <= 100; failAt++) {
        const k = kvell();
        await addCenter(k, DANA);
        await addTeacher(k, DANA, 'Existing Example');
        const stamp = await seen(k, DANA);
        const batch = change(stamp, 'Added list', 'Teachers', ['A Example', 'B Example'].map((Name) => ({
            op: 'create', o: 'Kvell_Teacher__c', fields: { Name, Role__c: 'Lead' }
        })));
        const sql = k.store.sql;
        const exec = sql.exec;
        let writes = 0;
        sql.exec = (q, ...args) => {
            if (/^\s*(INSERT|UPDATE|DELETE|REPLACE)/i.test(q) && ++writes === failAt) throw new Error('synthetic interruption');
            return exec(q, ...args);
        };
        const result = await saveStaff(k, DANA, batch);
        sql.exec = exec;
        if (writes < failAt) {
            assert.ok(writes > 0);
            assert.equal(result.ok, true);
            return;
        }
        assert.equal(result.ok, false);
        assert.deepEqual((await reopen(k)).map((t) => t.Name), ['Existing Example']);
        assert.equal((await saveStaff(k, DANA, batch)).ok, true);
        assert.deepEqual((await reopen(k)).map((t) => t.Name).sort(), ['A Example', 'B Example', 'Existing Example']);
    }
    assert.fail('No uninterrupted control run');
});

test('CLOUD-2 lost staff save reply, restart and replay leave one person', async () => {
    const k = kvell();
    await addCenter(k, DANA);
    const data = change2(await seen(k, DANA));
    await saveStaff(k, DANA, data);
    assert.equal((await reopen(k)).length, 1);
    assert.equal((await saveStaff(k, DANA, data)).kind, 'changed');
    assert.equal((await reopen(k)).length, 1);
});

test('CLOUD-3 concurrent copies of one staff batch add it once, and a new change can add a namesake', async () => {
    let clock = Date.UTC(2026, 11, 11, 14);
    const k = kvell({ clock: () => clock });
    await addCenter(k, DANA);
    const data = change2(await seen(k, DANA));
    data.change.steps.push({ ...data.change.steps[0], fields: { Name: 'Dana Example', Role__c: 'Lead' } });
    const wire = { change: JSON.stringify(data.change) };
    const results = await Promise.all(Array.from({ length: 8 }, () => saveStaff(k, DANA, wire)));
    assert.equal(results.filter((r) => r.ok).length, 1);
    assert.equal(results.filter((r) => r.kind === 'changed').length, 7);
    assert.deepEqual((await reopen(k)).map((r) => r.Name).sort(), ['Cara Float', 'Dana Example']);
    assert.equal((await saveStaff(k, DANA, data)).kind, 'changed');
    assert.equal((await reopen(k)).length, 2);
    clock += 60000;
    const next = { change: { ...data.change, seen: await seen(k, DANA) } };
    assert.notEqual(next.change.seen, data.change.seen);
    assert.equal((await saveStaff(k, DANA, next)).ok, true);
    assert.equal((await reopen(k)).filter((t) => t.Name === 'Cara Float').length, 2);
});

test('CLOUD-2 erasure rejects an old create, but a fresh read permits a namesake', async () => {
    const k = kvell();
    await addCenter(k, DANA);
    const location = k.place().door.records.centers[0].Id;
    const data = change2(await seen(k, DANA), location);
    const save = async (params) => (await k.call(DANA, 'KvellController.applyChange', params)).body.value;
    assert.equal((await save(data)).ok, true);
    const id = (await reopen(k))[0].Id;
    const inactive = { label: 'Made inactive', area: 'Teachers', action: 'Changed', location,
        seen: await seen(k, DANA), steps: [{ op: 'update', o: 'Kvell_Teacher__c', id, fields: { Active__c: false } }] };
    assert.equal((await save({ change: inactive })).ok, true);
    assert.equal((await save({ change: { erase: id, name: 'Cara Float', location, seen: await seen(k, DANA) } })).ok, true);
    const count = async () => (await reopen(k)).filter((r) => r.Name === 'Cara Float').length;
    assert.equal(await count(), 0);
    await save(data);
    assert.equal(await count(), 0);
    assert.equal((await save(change2(await seen(k, DANA), location))).ok, true);
    assert.equal(await count(), 1);
});

test('CLOUD-2 a delayed retry stays stale when the receipt window rolls over', async () => {
    const k = kvell();
    await addCenter(k, DANA);
    const data = change2(await seen(k, DANA));
    const save = () => k.call(DANA, 'KvellController.applyChange', data);
    assert.equal((await save()).body.value.ok, true);
    for (let i = 0; i < 129; i++) {
        assert.equal((await addTeacher(k, DANA, 'Example ' + i)).body.value.ok, true);
    }
    assert.equal((await reopen(k)).length, 130);
    await save();
    assert.equal((await reopen(k)).length, 130);
    assert.equal((await addTeacher(k, DANA, 'New Example')).body.value.ok, true);
    assert.equal((await reopen(k)).length, 131);
});
