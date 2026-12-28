// The way back in on Cloudflare (docs/engineering/access-move.md, "The way back in"): who it is refused to, what ends it, that it
// is used once, and that a write that fails leaves nobody named and no super admin unseen. Over place.ts, with SQLite stood in for its
// storage. Run with `node --no-warnings --test cloudflare/wayBack.test.mjs`. Every name is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { Place } from './place.ts';
import { personOf } from './person.ts';
import { notAll, NOT_KEPT, SAYS, stillWaits, wayBackSetting } from './wayBack.ts';
import { keptIn } from '../core/door/kept.ts';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const KEEPER = new WebAssembly.Module(fs.readFileSync(path.join(ROOT, 'core/door/kvellDoor.wasm')));
const DAY = 86400000;
const START = Date.UTC(2027, 2, 2, 15); // March 2, 2027
const at = (name) => `${name}@example.com`;
const idOf = async (name) => (await personOf(at(name))).id;
const clone = (x) => JSON.parse(JSON.stringify(x));
const SETTING = '2027-03-02 riley@example.com lost dana@example.com morgan@example.com';
const NAMES_RILEY = { What: 'named', Account: 'cloudflare', WayBack: true };

/** Dana and Morgan are super admins, Sam is in charge of the one location, Lee was removed and left things behind, and Riley is nobody yet. */
async function access(more = {}) {
    const [dana, morgan, sam, lee] = await Promise.all(['dana', 'morgan', 'sam', 'lee'].map(idOf));
    return {
        zone: 'America/New_York', parts: [{ Id: 'a', Under: null }],
        users: [
            { Id: dana, Person: 'p-dana', Super: true, Removed: false }, { Id: morgan, Person: 'p-morgan', Super: true, Removed: false },
            { Id: sam, Person: 'p-sam', Super: false, Removed: false }, { Id: lee, Person: 'p-lee', Super: false, Removed: true, Erased: true }
        ],
        positions: [{ Id: 'h', Part: 'a', Title: 'Director', Holders: [{ User: sam, From: '2027-01-01', To: null }, { User: lee, From: '2027-01-01', To: null }] }],
        letIns: [{ Id: 'l', User: lee, Part: 'a', From: '2027-01-01', To: null }], requests: [], record: [], ...more
    };
}

/** Kvell on Cloudflare over a center moved over (`moved`), its setting as given; `failNext`: the next write of these fails. */
async function kvell({ setting = SETTING, moved = true, records = access() } = {}) {
    const db = new DatabaseSync(':memory:');
    const k = { failNext: false, clock: START, said: [], still: [] };
    const storage = {
        sql: {
            exec(query, ...values) {
                if (k.failNext && /^(INSERT|DELETE|UPDATE)/.test(query)) throw new Error('storage is full');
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
    const sql = { all: (q, ...v) => storage.sql.exec(q, ...v).toArray(), run: (q, ...v) => void storage.sql.exec(q, ...v), transaction: (fn) => storage.transactionSync(fn) };
    const state = { time: START - DAY, n: 1000, touched: [], chosen: [], removed: [], idLast: 1, ...(moved ? { access: await records } : {}) };
    keptIn(sql).write({ records: { centers: [{ Id: 'a', Name: 'Maple', Time_Zone__c: 'America/New_York' }] }, history: [], state: () => state }, {});
    k.set = (value) => {
        const env = value === null ? {} : { KVELL_NEW_SUPER_ADMIN: value };
        const was = console.error; // which the place takes hold of as it is made
        console.error = (words) => (words.startsWith(STILL) ? k.still : k.said).push(words);
        k.place = new Place({ storage }, env, { clock: () => k.clock, wasm: KEEPER });
        console.error = was;
    };
    k.set(setting);
    k.call = async (name, what = 'KvellController.loadCenter', params = { fromDate: '2027-03-01', toDate: '2027-03-12', locationId: null }) => {
        try {
            return clone((await k.place.answer(what, params, await personOf(at(name)))) ?? null);
        } catch (e) {
            if (!e.body) throw e;
            return { refused: e.body.message };
        }
    };
    /** Who is a super admin and what was done from the account, as it is kept, whatever is in memory. */
    k.access = () => keptIn(sql).read().state.access;
    k.supers = () => k.access().users.filter((u) => u.Super).map((u) => u.Id);
    k.entries = () => k.access().record.map(({ At, ...e }) => (assert.equal(typeof At, 'string'), e));
    k.kept = () => keptIn(sql).recall('wayBack');
    k.after = (days) => (k.clock = START + days * DAY);
    return k;
}
const STILL = stillWaits(START).split('2027')[0];
const TRIED = { What: 'triedToName', Account: 'cloudflare' };

test('while it waits the log says so again, with the day it was first seen, so whoever follows it late can tell', async () => {
    const k = await kvell();
    await k.call('sam');
    assert.deepEqual([k.said, k.still], [[SAYS.waits], []]);
    await k.call('sam');
    await k.call('sam');
    assert.deepEqual(k.still, [stillWaits(START)]);
    k.after(3);
    k.set(SETTING);
    await k.call('sam');
    assert.deepEqual([k.said, k.still], [[SAYS.waits], [stillWaits(START), stillWaits(START)]]);
    assert.match(stillWaits(START), /since 2027-03-02/);
    assert.doesNotMatch(stillWaits(START), /@/);
});

test('ACCESS-62 ACCESS-77 whoever is named is a super admin when they sign in after 14 days in which no super admin opened Kvell, and not before', async () => {
    const k = await kvell();
    await k.call('sam');
    assert.deepEqual(k.said, [SAYS.waits]);
    k.after(13.99);
    await k.call('riley');
    assert.deepEqual([k.supers().length, k.entries()], [2, []]);
    k.after(14);
    await k.call('sam'); // anyone but Riley names nobody
    assert.equal(k.supers().length, 2);
    const page = await k.call('riley', 'KvellPeople.page');
    const riley = await idOf('riley');
    assert.equal(k.supers().includes(riley), true);
    assert.deepEqual(k.entries(), [{ ...NAMES_RILEY, User: riley, NewPerson: true }]); // and no By: Kvell can't tell by whom
    assert.deepEqual([page.ok, page.toSee], [true, [0]]);
    assert.deepEqual(k.said, [SAYS.waits, SAYS.used]);
    // It opens no department, and removes nobody.
    assert.deepEqual((await k.call('riley')).locations, []);
    assert.deepEqual(k.access().users.slice(0, 4), (await access()).users);
    // Every super admin is shown it until one of them, and not the one it is about, has seen it.
    const seen = { change: JSON.stringify({ do: 'seen', to: 0 }) };
    assert.equal((await k.call('riley', 'KvellPeople.change', seen)).why, 'aboutYou');
    assert.deepEqual((await k.call('dana', 'KvellPeople.page')).toSee, [0]);
    assert.equal((await k.call('dana', 'KvellPeople.change', seen)).ok, true);
    assert.deepEqual((await k.call('riley', 'KvellPeople.page')).toSee, []);
});

test('whoever was named can say they have seen it themselves once they removed the super admins who were lost', async () => {
    const k = await kvell();
    await k.call('sam');
    k.after(14);
    await k.call('riley');
    const change = async (what) => (await k.call('riley', 'KvellPeople.change', { change: JSON.stringify(what) }));
    assert.equal((await change({ do: 'remove', user: await idOf('dana') })).ok, true);
    assert.equal((await change({ do: 'seen', to: 0 })).why, 'aboutYou'); // Morgan is still one
    assert.equal((await change({ do: 'remove', user: await idOf('morgan'), sure: true })).ok, true);
    assert.equal((await change({ do: 'seen', to: 0 })).ok, true);
});

test('the 14 days run from when Kvell first saw the setting, by its own clock, not from the day in it, and go on over a restart', async () => {
    const k = await kvell();
    k.after(6);
    await k.call('riley');
    k.set(SETTING);
    k.after(19.9);
    await k.call('riley');
    assert.equal(k.supers().length, 2);
    k.after(20);
    await k.call('riley');
    assert.equal(k.supers().length, 3);
});

test('ACCESS-77 a super admin who opens Kvell on the 13th day ends it for good, and every super admin is told', async () => {
    const k = await kvell();
    await k.call('sam');
    k.after(13);
    assert.deepEqual((await k.call('dana', 'KvellPeople.page')).toSee, [0]);
    assert.deepEqual(k.entries(), [TRIED]);
    assert.equal(k.said.at(-1), SAYS.opened);
    assert.deepEqual((await k.call('morgan', 'KvellPeople.page')).toSee, [0]);
    for (const day of [14, 20, 29]) {
        k.after(day);
        k.set(SETTING);
        await k.call('riley');
    }
    assert.deepEqual([k.supers().length, k.entries()], [2, [TRIED]]);
    assert.equal(k.said.at(-1), SAYS.over);
});

test('any call of a super admin counts, a refused one too, and any sign-in of theirs; anyone else\'s opening Kvell ends nothing', async () => {
    const two = await access();
    two.users.push({ Id: await idOf('dana.two'), Person: 'p-dana', Super: false, Removed: false });
    for (const [who, call, ends] of [['dana', 'KvellController.loadCenter', true], ['dana', 'KvellPeople.findToErase', true], ['dana.two', 'KvellController.loadCenter', true], ['sam', 'KvellController.loadCenter', false], ['lee', 'KvellController.loadCenter', false], ['visitor', 'KvellController.loadCenter', false]]) {
        const k = await kvell({ setting: `${SETTING} dana.two@example.com`, records: clone(two) });
        await k.call('sam');
        await k.call(who, call, { name: 'x' });
        k.after(14);
        await k.call('riley');
        assert.deepEqual([who, k.supers().length], [who, ends ? 2 : 3]);
    }
});

test('a super admin whose other sign-in the account names isn\'t taken for one who can sign in by the lost one', async () => {
    const two = await access();
    const other = await idOf('dana.two');
    two.users.push({ Id: other, Person: 'p-dana', Super: false, Removed: false });
    const k = await kvell({ setting: SETTING.replace('riley', 'dana.two'), records: two });
    await k.call('dana.two');
    k.after(14);
    await k.call('dana.two');
    assert.equal(k.supers().includes(other), true);
    assert.deepEqual(k.entries(), [{ ...NAMES_RILEY, User: other }]);
});

test('a text that can\'t be used, naming a super admin\'s other sign-in, doesn\'t hide that they opened Kvell', async () => {
    const two = await access();
    two.users.push({ Id: await idOf('dana.two'), Person: 'p-dana', Super: false, Removed: false });
    for (const other of ['2020-01-01 dana.two@example.com lost x@example.com', '2027-03-20 dana.two@example.com lost x@example.com']) {
        const k = await kvell({ records: clone(two) });
        await k.call('sam');
        k.set(other);
        await k.call('dana.two');
        assert.deepEqual([k.said.includes(SAYS.opened), k.entries(), k.kept().waiting], [true, [TRIED], null], other);
        k.set(SETTING);
        k.after(14);
        await k.call('riley');
        assert.equal(k.supers().length, 2);

        // Nor does a write that fails let them by unseen.
        const failing = await kvell({ records: clone(two) });
        await failing.call('sam');
        failing.set(other);
        await failing.call('sam'); // so nothing else is left to be kept
        failing.place.know(await personOf(at('dana.two')));
        failing.failNext = true;
        assert.deepEqual(await failing.call('dana.two'), { refused: NOT_KEPT });
    }
});

test('whoever the setting that waits names is left out while another text stands in for it, and counts for one that takes its place', async () => {
    const two = await access();
    two.users.push({ Id: await idOf('dana.two'), Person: 'p-dana', Super: false, Removed: false });
    const names = SETTING.replace('riley', 'dana.two');
    for (const other of [null, 'odd', '2020-01-01 riley@example.com lost x@example.com']) {
        const k = await kvell({ setting: names, records: clone(two) });
        await k.call('sam');
        k.set(other);
        await k.call('dana.two');
        k.set(names);
        k.after(14);
        await k.call('dana.two');
        assert.equal(k.supers().includes(await idOf('dana.two')), true, String(other));
    }
    const replaced = await kvell({ setting: names, records: clone(two) });
    await replaced.call('sam');
    replaced.set(SETTING); // names Riley, so Dana's other sign-in is one of a super admin again
    await replaced.call('dana.two');
    assert.deepEqual([replaced.said.slice(1), replaced.entries(), replaced.kept().waiting], [[SAYS.replaced, SAYS.opened], [TRIED, TRIED], null]);
});

test('a super admin who opens Kvell first of all, or after the setting was taken away, ends it too', async () => {
    const first = await kvell();
    await first.call('dana');
    first.after(14);
    await first.call('riley');
    assert.deepEqual([first.supers().length, first.entries()], [2, [TRIED]]);

    const deleted = await kvell();
    await deleted.call('sam');
    deleted.set(null);
    await deleted.call('dana');
    deleted.set(SETTING);
    deleted.after(14);
    await deleted.call('riley');
    assert.deepEqual([deleted.supers().length, deleted.entries()], [2, [TRIED]]);
});

test('with the setting taken away nobody is named', async () => {
    const k = await kvell();
    await k.call('sam');
    k.set(null);
    k.after(14);
    await k.call('riley');
    assert.equal(k.supers().length, 2);
});

test('ACCESS-77 it is refused unless every super admin is listed as lost, when Kvell first sees it, and the log says only how many there are', async () => {
    for (const setting of ['2027-03-02 riley@example.com lost dana@example.com', '2027-03-02 riley@example.com lost', '2027-03-02 riley@example.com lost dana@example.com sam@example.com']) {
        const k = await kvell({ setting });
        await k.call('sam');
        assert.deepEqual([k.said, k.entries()], [[notAll(2)], [TRIED]]);
        assert.equal(/@|riley|dana|morgan/i.test(k.said[0].replace('KVELL_NEW_SUPER_ADMIN', '')), false);
        k.after(14);
        await k.call('riley');
        assert.equal(k.supers().length, 2);
    }
});

test('only the sign-ins marked as a super admin must be listed, and the log counts those emails and not people; any other of theirs still ends the wait', async () => {
    const withTwo = async (isMarked) => {
        const two = await access();
        two.users.push({ Id: await idOf('dana.two'), Person: 'p-dana', Super: isMarked, Removed: false }, { Id: await idOf('dana.old'), Person: 'p-dana', Super: true, Removed: true });
        return two;
    };
    const short = await kvell({ records: withTwo(true) });
    await short.call('sam');
    assert.deepEqual([short.said, short.entries()], [[notAll(3)], [TRIED]]);
    assert.match(short.said[0], /every email that Kvell has marked as a super admin: 3 emails in all/);
    const whole = await kvell({ setting: `${SETTING} dana.two@example.com`, records: withTwo(true) });
    await whole.call('sam');
    assert.deepEqual(whole.said, [SAYS.waits]);

    // One nobody remembers any more doesn't keep a center locked out.
    const forgotten = await kvell({ records: withTwo(false) });
    await forgotten.call('sam');
    assert.deepEqual(forgotten.said, [SAYS.waits]);
    forgotten.after(14);
    await forgotten.call('riley');
    assert.equal(forgotten.supers().includes(await idOf('riley')), true);

    const opened = await kvell({ records: withTwo(false) });
    await opened.call('sam');
    await opened.call('dana.two');
    assert.deepEqual([opened.said, opened.entries()], [[SAYS.waits, SAYS.opened], [TRIED]]);
});

test('and again as it takes effect', async () => {
    const k = await kvell();
    await k.call('sam');
    // Someone else became a super admin meanwhile, past Kvell.
    const kay = await idOf('kay');
    const door = k.place.door;
    assert.equal(door.nameSuperAdmin(kay).ok, true);
    k.place.kept.write(door);
    k.after(14);
    await k.call('riley');
    assert.equal(k.supers().includes(await idOf('riley')), false);
    assert.equal(k.said.at(-1), notAll(3));
    assert.deepEqual(k.entries().at(-1), TRIED);
});

test('ACCESS-77 it is used once: the same setting left behind can\'t bring back someone removed since', async () => {
    const k = await kvell();
    await k.call('riley');
    k.after(14);
    await k.call('riley');
    const riley = await idOf('riley');
    assert.equal(k.supers().includes(riley), true);
    const removed = await k.call('dana', 'KvellPeople.change', { change: JSON.stringify({ do: 'remove', user: riley, sure: true }) });
    assert.equal(removed.ok, true);
    for (const day of [15, 20, 40]) {
        k.after(day);
        k.set(SETTING);
        await k.call('riley');
        assert.equal(k.supers().includes(riley), false);
    }
    assert.equal(k.said.at(-1), SAYS.over);
});

test('it runs out after 30 days, for good, and is said', async () => {
    const last = await kvell();
    await last.call('sam');
    last.after(29.99);
    await last.call('riley');
    assert.equal(last.supers().length, 3);

    const k = await kvell();
    await k.call('sam');
    k.after(30);
    await k.call('riley');
    assert.deepEqual([k.supers().length, k.entries(), k.said.at(-1)], [2, [TRIED], SAYS.ranOut]);
    k.after(50);
    await k.call('riley');
    assert.deepEqual([k.supers().length, k.kept().waiting], [2, null]);
});

test('Kvell must first see it within 7 days of its day, and never before that day', async () => {
    const early = await kvell({ setting: SETTING.replace('2027-03-02', '2027-03-04') });
    await early.call('riley');
    assert.deepEqual([early.said, early.kept()], [[SAYS.notYet], null]);
    early.after(2);
    await early.call('riley');
    assert.equal(early.kept().waiting.at, START + 2 * DAY); // the wait begins only now

    const late = await kvell();
    late.after(9);
    await late.call('riley');
    assert.deepEqual([late.said, late.kept()], [[SAYS.tooLate], null]);
    late.after(40);
    await late.call('riley');
    assert.equal(late.supers().length, 2);
});

test('a setting put in place of one that waits begins its own 14 days, and the one before never does anything', async () => {
    const k = await kvell();
    await k.call('sam');
    const other = SETTING.replace('riley', 'robin');
    k.after(5);
    k.set(other);
    await k.call('sam');
    assert.deepEqual([k.entries(), k.said.slice(1)], [[TRIED], [SAYS.replaced, SAYS.waits]]);
    k.after(14);
    await k.call('robin');
    k.set(SETTING);
    await k.call('riley');
    assert.equal(k.supers().length, 2);
});

test('one that can\'t be used, put in place of one that waits, changes nothing: put back, the first goes on where it was', async () => {
    const used = SETTING.replace('riley', 'robin');
    for (const [wrong, said] of [['2027-03-02 riley@example.com', SAYS.notOne], [SETTING.replace('2027-03-02', '2027-03-20'), SAYS.notYet], [SETTING.replace('2027-03-02', '2027-02-01'), SAYS.tooLate], [used, SAYS.over]]) {
        const k = await kvell({ setting: used });
        await k.call('sam');
        k.set(SETTING); // so the one before is spent
        await k.call('sam');
        k.after(3);
        k.set(wrong);
        for (const name of ['sam', 'riley', 'robin']) await k.call(name);
        assert.deepEqual([k.said.slice(-1), k.entries().length, k.kept().waiting.at], [[said], 1, START]);
        k.set(SETTING);
        k.after(14);
        await k.call('riley');
        assert.equal(k.supers().includes(await idOf('riley')), true, wrong);

        // Meanwhile it names nobody, and a super admin or 30 days still end the one that waits.
        for (const [day, who, ends] of [[15, 'dana', SAYS.opened], [30, 'sam', SAYS.ranOut]]) {
            const other = await kvell();
            await other.call('sam');
            other.set(wrong === used ? 'odd' : wrong);
            other.after(14);
            await other.call('riley');
            assert.equal(other.supers().length, 2);
            other.after(day);
            await other.call(who);
            assert.deepEqual([other.kept().waiting, other.said.includes(ends)], [null, true]);
        }
    }
});

test('a setting is a day, one full email, the word lost and full emails, and anything else does nothing', async () => {
    assert.deepEqual(wayBackSetting(`  ${SETTING.replace('riley', 'Riley')} `), { day: '2027-03-02', email: at('riley'), lost: [at('dana'), at('morgan')] });
    for (const setting of ['riley@example.com', '2027-03-02 riley@example.com', '2027-03-02 lost dana@example.com', '2027-02-30 riley@example.com lost', '2027-03-02 @example.com lost', '2027-03-02 *@example.com lost', '2027-03-02 riley@example.com LOST dana@example.com', '2027-03-02 riley@example.com kay@example.com lost dana@example.com', '2027-03-02 riley@example.com lost everyone', '2027-03-02 riley@example.com lost dana@example.com,morgan@example.com', '2027-03-02 dana@example.com lost dana@example.com morgan@example.com']) {
        assert.equal(wayBackSetting(setting), null, setting);
        const k = await kvell({ setting });
        await k.call('sam');
        k.after(14);
        await k.call('riley');
        assert.deepEqual([setting, k.supers().length, k.said, k.kept()], [setting, 2, [SAYS.notOne, SAYS.notOne], null]);
    }
});

test('ACCESS-77 someone removed before comes back as the same person, with nothing of what they had, and known by name', async () => {
    const k = await kvell({ setting: SETTING.replace('riley', 'lee') });
    await k.call('sam');
    k.after(14);
    await k.call('lee');
    const lee = await idOf('lee');
    const now = k.access();
    assert.deepEqual(now.users.find((u) => u.Id === lee), { Id: lee, Person: 'p-lee', Super: true, Removed: false });
    assert.equal(JSON.stringify([now.positions, now.letIns]).includes(lee), false);
    assert.deepEqual([now.record[0].Back, now.record[0].Holders.length, now.record[0].LetIns.length], [true, 1, 1]);
    assert.deepEqual((await k.call('lee')).locations, []);
});

test('a write that fails names nobody, and lets no super admin by unseen; the next that works does', async () => {
    const naming = await kvell();
    await naming.call('sam');
    await naming.call('riley'); // known from now on
    naming.after(14);
    naming.failNext = true;
    await naming.call('riley');
    naming.failNext = false;
    assert.equal(naming.supers().length, 2);
    assert.deepEqual([naming.entries(), naming.kept().spent], [[], []]);
    const people = (await naming.call('sam', 'KvellPeople.page')).people; // not in memory either
    assert.deepEqual(['Sam', 'Riley'].map((name) => people.find((p) => p.name === name).standing), ['user', 'new']);
    await naming.call('riley');
    assert.deepEqual([naming.supers().length, naming.entries().length], [3, 1]);

    const opening = await kvell();
    await opening.call('dana.other'); // so the setting is seen
    opening.place.know(await personOf(at('dana')));
    opening.failNext = true;
    assert.deepEqual(await opening.call('dana'), { refused: NOT_KEPT });
    opening.failNext = false;
    assert.deepEqual([opening.entries(), opening.kept().spent], [[], []]);
    await opening.call('dana');
    opening.after(14);
    await opening.call('riley');
    assert.deepEqual([opening.supers().length, opening.entries()], [2, [TRIED]]);
});

test('records that can\'t be read name nobody', async () => {
    for (const records of [null, 'odd', [], access({ letIns: 'odd' }), access({ record: {} })]) {
        const k = await kvell({ records });
        await k.call('sam');
        k.after(14);
        await k.call('riley');
        assert.equal(JSON.stringify(k.access()).includes(await idOf('riley')), false);
        assert.equal(k.said.at(-1), SAYS.notNamed);
    }
});

test('a center not moved over names nobody, and keeps nothing of it', async () => {
    const k = await kvell({ moved: false });
    await k.call('sam');
    k.after(14);
    await k.call('riley');
    assert.deepEqual([k.said, k.kept(), k.access()], [[SAYS.notMoved, SAYS.notMoved], null, undefined]);
});

test('what Kvell answers and what is kept never hold the setting', async () => {
    const k = await kvell();
    const answers = [await k.call('sam'), await k.call('sam', 'KvellMove.page')];
    assert.equal(/lost|KVELL_NEW|riley/i.test(JSON.stringify([answers, k.kept()])), false);
});
