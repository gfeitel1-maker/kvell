/**
 * One person with several jobs, in a center moved over (docs/engineering/access-one-person.md): what the shared table
 * (core/door/cases/staticresources/KvellAccessDoorCases.json, played in scripts/accessDoor.test.js) doesn't show: what a history line
 * holds, what may never join anyone or hold who is joined, a location opened from a file, and how it is kept. The keeper in Rust
 * answers the same table; core/door/rustDoor.test.mjs has what is its own. Every name is invented.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');
const { memoryDoor } = require('../core/door/memoryDoor');
const { kvellHost } = require('../core/door/host.ts');
const { openStore } = require('../windows/store.ts');
const { keptIn } = require('../core/door/kept.ts');
const table = require('../core/door/cases/staticresources/KvellAccessDoorCases.json');

const clone = (x) => JSON.parse(JSON.stringify(x));
const NO = { ok: false, kind: 'refused', message: "These two can't be joined here. Nothing was saved." };
const NOT_APART = { ok: false, kind: 'refused', message: "This can't be taken apart here. Nothing was saved." };
const HANA = { by: 'hana' };

/** Three departments, all open to Hana: Ana Example (t1) at Kids Place and (t2) at Summer Camp, Ana Sample (t3) at the Art Barn. */
function holly({ base = 'Holly', left, joined, records = {} } = {}) {
    const b = clone(table.bases[base]);
    if (joined !== undefined) b.state.joined = joined;
    return memoryDoor({ ...b.records, ...records }, { me: null, users: b.users, overseers: b.overseers, left: left ?? b.left, saved: b.state });
}
/** Every job of whoever has these, as someone who opens all of them reads it. */
const jobsIn = (door, ...ids) => ids.flatMap((id) => door.jobsOf(id, HANA).jobs.map((j) => j.id)).concat(ids).filter((id, i, all) => all.indexOf(id) === i);
const join = (door, one, other, keep = one, as = HANA) => door.changePerson({ do: 'join', one, other, keep, jobs: jobsIn(door, one, other), seen: door.now() }, as);
const apart = (door, job, as = HANA) => door.changePerson({ do: 'apart', job, jobs: jobsIn(door, job), seen: door.now() }, as);
const numbers = (door) => Object.fromEntries(door.records.teachers.map((t) => [t.Id, t.Employee_Number__c]));
const update = (door, id, location, fields, more = {}) => door.apply({ label: 'Changed a teacher', seen: door.now(), location, steps: [{ op: 'update', o: 'Kvell_Teacher__c', id, name: 'x', fields }], ...more }, HANA);
/** Every text and key anywhere in something. */
const texts = (x) => (Array.isArray(x) ? x.flatMap(texts) : x && typeof x === 'object' ? Object.entries(x).flatMap(([k, v]) => [k, ...texts(v)]) : typeof x === 'string' ? [x] : []);

describe('joining two teachers', () => {
    test('DATA-71 a history line is an ordinary change of that one teacher\'s number, and nothing in it or in who last changed them says more', () => {
        const door = holly();
        expect(join(door, 't1', 't2')).toEqual({ ok: true });
        const plain = holly();
        expect(update(plain, 't2', 'camp', { Employee_Number__c: '77' }).ok).toBe(true);
        const [line] = door.history;
        expect(door.history).toHaveLength(1);
        expect(Object.keys(line)).toEqual(Object.keys(plain.history[0]));
        expect(clone(line)).toMatchObject({ location: 'camp', label: 'ID number changed', area: 'Teachers', action: 'Changed', group: null, byId: 'hana', undoes: null, from: null });
        expect(clone(line.records)).toEqual([{ o: 'Kvell_Teacher__c', id: 't2', op: 'update', name: 'Ana Example', before: { Employee_Number__c: '2' }, after: { Employee_Number__c: '1' } }]);
        expect(door.state().touched.map(([id]) => id)).toEqual(['t2']);
    });

    test('DATA-69 changes nothing about either teacher but the ID number of one', () => {
        const door = holly();
        const before = clone(door.records);
        join(door, 't1', 't2');
        before.teachers[1].Employee_Number__c = '1';
        expect(clone(door.records)).toEqual(before);
        expect(clone(door.state().access)).toEqual(table.bases.Holly.state.access);
    });

    test('DATA-70 every refusal of the table is one and the same answer, for joining and for taking apart', () => {
        const refusals = (act) => table.cases.filter((c) => c.call.do === 'changePerson' && !c.answer.ok && (c.call.with?.do === 'apart') === act).map((c) => c.answer);
        expect(refusals(false).length).toBeGreaterThan(20);
        for (const answer of refusals(false)) expect(answer).toEqual(NO);
        expect(refusals(true).length).toBeGreaterThan(8);
        for (const answer of refusals(true)) expect(answer).toEqual(NOT_APART);
    });

    test('DATA-70 someone turned off neither joins nor is told, though what is kept says they may', () => {
        const door = holly({ left: ['hana'] });
        expect(join(door, 't1', 't2')).toEqual(NO);
        const joined = holly({ base: 'Holly, Ana joined', left: ['hana'] });
        expect(joined.jobsOf('t1', HANA).jobs).toEqual([]);
        expect(joined.jobsOf('t1', { by: 'pat' }).jobs).toHaveLength(2);
    });

    test('DATA-70 a call that says nobody is a mistake in its caller', () => {
        expect(() => holly().changePerson({ do: 'join' })).toThrow('without saying which admin');
        expect(() => holly().jobsOf('t1')).toThrow('without saying which admin');
    });

    test('DATA-69 DATA-71 two people of two jobs each are made one of four only where none is in one department twice', () => {
        const door = holly();
        door.records.centers.push({ Id: 'swim', Name: 'Swim Dock', Time_Zone__c: 'America/New_York' });
        door.records.teachers.push({ Id: 't7', Name: 'Ana Example', Center__c: 'swim', Active__c: true, Employee_Number__c: '7' });
        door.state().access.parts.push({ Id: 'swim', Under: 'holly' });
        expect([join(door, 't1', 't2'), join(door, 't3', 't7', 't7')]).toEqual([{ ok: true }, { ok: true }]);
        expect(join(door, 't2', 't3', 't3')).toEqual({ ok: true });
        const { joined } = door.state();
        expect(joined.map((r) => [r.Job, r.Number])).toEqual([['t1', '1'], ['t2', '2'], ['t3', '3'], ['t7', '7']]);
        expect(new Set(joined.map((r) => r.Person)).size).toBe(1);
        expect(numbers(door)).toMatchObject({ t1: '7', t2: '7', t3: '7', t7: '7' });
    });

    test('a key passes over the ids the access records use, and theirs pass over it', () => {
        const door = holly();
        door.state().access.users[2].Person = 'new-1';
        join(door, 't1', 't2');
        expect(door.state().joined[0].Person).toBe('new-2');
        const asked = holly({ joined: [{ Person: 'new-1' }] });
        expect(asked.changeAccess({ do: 'ask', want: 'letIn', part: 'art', user: 'noor', from: '2026-12-24' }, HANA)).toMatchObject({ ok: true });
        expect(asked.state().access.requests.map((q) => q.Id)).toEqual(['new-2']);
    });

    test('DATA-72 every way to change the number of someone joined is refused in the same words, for whoever opens all of it too', () => {
        const door = holly();
        update(door, 't1', 'kids', { Employee_Number__c: '70' });
        const own = door.history[0].id;
        expect(join(door, 't1', 't2')).toEqual({ ok: true });
        const its = door.history.at(-1).id;
        const before = numbers(door);
        const said = (answer) => [answer.ok, answer.message];
        expect(said(update(door, 't1', 'kids', { Employee_Number__c: '71' }))).toEqual([false, "This ID number can't be changed here. Nothing was saved."]);
        expect(said(update(door, 't2', 'camp', { Employee_Number__c: '2', Name: 'Ana B. Example' }))).toEqual([false, "This ID number can't be changed here. Nothing was saved."]);
        expect(said(door.apply({ undo: own, location: 'kids' }, HANA))).toEqual([false, "This ID number can't be changed here. Nothing was undone."]);
        expect(said(door.apply({ undo: its, location: 'camp' }, HANA))).toEqual([false, "This ID number can't be changed here. Nothing was undone."]);
        expect(numbers(door)).toEqual(before);
        expect(update(door, 't2', 'camp', { Employee_Number__c: ' 70 ', Name: 'Ana B. Example' }).ok).toBe(true);
        expect(numbers(door)).toEqual(before);
    });

    test('DATA-71 no number left to give refuses taking apart, and all of it stays', () => {
        const door = holly({ base: 'Holly, Ana joined' });
        door.records.teachers.push({ Id: 't8', Name: 'Di Example', Center__c: 'art', Employee_Number__c: '2' });
        const full = memoryDoor(clone(door.records), { me: null, users: table.bases.Holly.users, overseers: [], saved: { ...clone(door.state()), idLast: 999999999999999 } });
        const before = clone([full.records, full.history, full.state().joined, full.state().idLast]);
        expect(apart(full, 't2')).toEqual(NOT_APART);
        expect(clone([full.records, full.history, full.state().joined, full.state().idLast])).toEqual(before);
    });
});

describe('DATA-69 nothing else joins or takes apart, whatever it says', () => {
    test('not a change, an import, an Undo or what a Kvell file brings', () => {
        const door = holly({ base: 'Holly, Ana joined' });
        const before = clone(door.state().joined);
        const row = { Person: 'new-90', Job: 't4', By: 'hana', At: door.now(), Number: '4' };
        expect(door.apply({ do: 'join', one: 't1', other: 't3', keep: 't1', seen: door.now(), location: 'kids' }, HANA).ok).toBe(false);
        update(door, 't4', 'kids', { Person: 'new-90', joined: [row], Phone: '1' }, { joined: [row], from: 'an import' });
        const done = update(door, 't4', 'kids', { Name: 'Bo Sample' }, { joined: [row] });
        expect(door.apply({ undo: done.entryId, location: 'kids', joined: [] }, HANA).ok).toBe(true);
        const file = door.apply({ label: 'Opened a Kvell file', group: 'file:a', seen: door.now(), location: 'kids', joined: [row], steps: [{ op: 'create', o: 'Kvell_Center__c', ref: 'c', fields: { Name: 'Birch' } }] }, HANA);
        const filled = (more) => door.apply({ label: 'Opened a Kvell file', group: 'file:a', seen: door.now(), location: file.ids.c, joined: [row], steps: [{ op: 'fill', o: 'Kvell_Teacher__c', records: [{ ref: 'k', ...more, fields: { Name: 'Ana Example', Employee_Number__c: '1' } }] }] }, HANA);
        expect(filled({ joined: [row] }).ok).toBe(false); // it names a teacher elsewhere
        const { ids } = filled({});
        expect(numbers(door)[ids.k]).toBe('10'); // Ana's own name and number, and it isn't them, so it gets the next
        expect(door.apply({ label: 'x', seen: door.now(), location: 'kids', steps: [{ op: 'create', o: 'joined', fields: row }] }, HANA).ok).toBe(false);
        expect(clone(door.state().joined)).toEqual(before);
        expect(door.records.joined).toBeUndefined();
    });

    test('and no call of a screen or the connector reaches either', async () => {
        const host = kvellHost(holly(), { me: 'hana' });
        expect(host.names.filter((n) => /join|apart|changePerson|jobsOf/i.test(n))).toEqual([]);
    });

    test('two teachers alike in name are said to be nothing, by a load or a refusal', () => {
        const door = holly();
        for (const location of ['kids', 'camp']) {
            const loaded = door.load(null, null, location, null, HANA);
            expect(loaded.records.teachers.filter((t) => t.Name === 'Ana Example')).toHaveLength(1);
        }
        expect(door.jobsOf('t1', HANA).jobs).toEqual([]);
    });
});

describe('DATA-74 no load, file or history holds who is joined', () => {
    test('a load and every part of a Kvell file are what they would be of anyone with that number', async () => {
        const door = holly({ base: 'Holly, Ana joined' });
        const plain = holly({ base: 'Holly, Ana joined', joined: [] });
        for (const by of ['hana', 'pat', 'lee', 'robin', 'dana']) for (const location of ['kids', 'camp', null]) expect(door.load(null, null, location, null, { by })).toEqual(plain.load(null, null, location, null, { by }));
        for (const list of [...Object.keys(door.records), 'idLast', 'changes']) expect(await door.file.part('kids', list, null, HANA)).toEqual(await plain.file.part('kids', list, null, HANA));
        await expect(door.file.part('kids', 'joined', null, HANA)).rejects.toThrow();
    });

    test('someone who opens one department finds nothing anywhere of the other, before or after a join', async () => {
        const door = holly();
        join(door, 't1', 't2', 't2');
        apart(door, 't1');
        join(door, 't1', 't2');
        const lee = { by: 'lee' };
        const seen = [door.load(null, null, null, null, lee), door.jobsOf('t1', lee), door.accessPage(lee), await door.file.part('kids', 'changes', null, lee), await door.file.look('kids', '2026-01-01T00:00:00.000Z', lee), door.changePerson({ do: 'apart', job: 't1', jobs: ['t1', 't2'], seen: door.now() }, lee), update(door, 't1', 'kids', { Employee_Number__c: '9' })];
        const said = new Set(texts(seen));
        for (const word of ['t2', 'camp', 'Summer Camp', 'Person', 'Job', 'joined']) expect([word, said.has(word)]).toEqual([word, false]);
    });
});

describe('DATA-73 what waits while someone is joined', () => {
    /** Hana opens a Kvell file as a new location, with one teacher in it. */
    function opened() {
        const door = holly();
        const c = door.apply({ label: 'Opened a Kvell file', group: 'file:a', seen: door.now(), location: 'kids', steps: [{ op: 'create', o: 'Kvell_Center__c', ref: 'c', fields: { Name: 'Birch', Time_Zone__c: 'America/New_York' } }] }, HANA).ids.c;
        const { k } = door.apply({ label: 'Opened a Kvell file', group: 'file:a', seen: door.now(), location: c, steps: [{ op: 'fill', o: 'Kvell_Teacher__c', records: [{ ref: 'k', fields: { Name: 'Lee Sample', Employee_Number__c: '50' } }] }] }, HANA).ids;
        const removable = () => door.load(null, null, c, null, HANA).locations.find((l) => l.id === c).removable;
        const remove = () => door.apply({ label: 'Removed', seen: door.now(), location: c, steps: [{ op: 'removeLocation', id: c, name: 'Birch' }] }, HANA);
        return { door, c, k, removable, remove };
    }

    test('FILE-10 a location opened from a file stays while someone in it is joined, though its history shows no change', () => {
        const { door, c, k, removable, remove } = opened();
        expect(removable()).toBe(true);
        const lines = door.history.filter((e) => e.location === c).length;
        expect(join(door, k, 't1')).toEqual({ ok: true });
        expect(door.history.filter((e) => e.location === c)).toHaveLength(lines);
        expect(removable()).toBe(false);
        expect(remove()).toMatchObject({ ok: false, message: "This location still has teachers, rooms or time-off requests, so it can't be removed." });
        expect(door.records.centers.some((x) => x.Id === c)).toBe(true);
    });

    test('DATA-74 and stays while who is joined can\'t be read, when a row names someone in it', () => {
        const { door, c, k } = opened();
        join(door, k, 't1');
        const torn = memoryDoor(clone(door.records), { me: null, users: table.bases.Holly.users, overseers: [], saved: { ...clone(door.state()), history: clone(door.history), joined: [...clone(door.state().joined), { Person: 'q' }, { Person: 'q', Job: 'nobody' }] } });
        expect(torn.jobsOf(k, HANA).jobs).toEqual([]);
        expect(torn.load(null, null, c, null, HANA).locations.find((l) => l.id === c).removable).toBe(false);
        expect(torn.apply({ label: 'Removed', seen: torn.now(), location: c, steps: [{ op: 'removeLocation', id: c, name: 'Birch' }] }, HANA)).toMatchObject({ ok: false });
        expect(torn.findToErase('Lee Sample', null, { by: 'dana' }).found).toBe('one');
    });

    test('FILE-10 one with nobody joined in it goes as ever, whoever is joined elsewhere', () => {
        const { door, c, remove } = opened();
        join(door, 't1', 't2');
        expect(remove().ok).toBe(true);
        expect(door.records.centers.some((x) => x.Id === c)).toBe(false);
        expect(door.jobsOf('t1', HANA).jobs).toHaveLength(2);
    });

    test('taken apart, they are erased as anyone is', () => {
        const door = holly({ base: 'Holly, Ana joined' });
        const erase = () => door.apply({ erase: 't1', name: 'Ana Example', seen: door.now(), location: 'kids' }, { by: 'robin' });
        expect(erase().message).toBe("This person's details can't be erased yet. Nothing was erased.");
        apart(door, 't1');
        expect(erase().ok).toBe(true);
    });

    test('someone still active is told that first, as of anyone, and says no more', () => {
        const door = holly({ base: 'Holly, Ana joined' });
        door.records.teachers[0].Active__c = true;
        expect(door.apply({ erase: 't1', name: 'Ana Example', seen: door.now(), location: 'kids' }, { by: 'robin' }).message).toBe('Ana Example is still active. Make them inactive first. Nothing was erased.');
    });
});

describe('DATA-74 keeping who is joined', () => {
    let folder;
    const stores = [];
    const open = () => {
        const store = openStore(path.join(folder, 'kvell.db'));
        stores.push(store);
        return store;
    };
    const look = (query) => {
        const db = new DatabaseSync(path.join(folder, 'kvell.db'));
        const rows = db.prepare(query).all();
        db.close();
        return rows;
    };
    const names = () => look("SELECT key FROM kept WHERE key LIKE 'state%' ORDER BY key").map((r) => r.key);
    const NEWER = 'Moved over to People and access. This needs a newer Kvell.';
    beforeEach(() => (folder = fs.mkdtempSync(path.join(os.tmpdir(), 'kvell-joined-'))));
    afterEach(() => {
        stores.splice(0).forEach((s) => s.close());
        fs.rmSync(folder, { recursive: true, force: true });
    });

    test('a center with nobody joined keeps what it did where it did; the first join moves it where an older version reads nothing', () => {
        const door = holly();
        const store = open();
        store.read();
        store.write(door);
        expect(names()).toEqual(['state', 'state over']);
        expect('joined' in door.state()).toBe(false);
        join(door, 't1', 't2');
        store.write(door);
        expect(names()).toEqual(['state', 'state joined', 'state over']);
        for (const older of ['state', 'state over']) expect(look(`SELECT value FROM kept WHERE key = '${older}'`)[0].value).toBe(NEWER);
        expect(() => JSON.parse(NEWER)).toThrow();
        expect(open().read().state).toEqual(clone(door.state()));
        // And goes on there, taken apart too.
        const again = open();
        const kept = again.read();
        const next = memoryDoor(kept.records, { me: null, users: table.bases.Holly.users, overseers: [], saved: { ...kept.state, history: kept.history } });
        expect(apart(next, 't1')).toEqual({ ok: true });
        again.write(next);
        expect(open().read().state.joined).toEqual([]);
        expect(names()).toEqual(['state', 'state joined', 'state over']);
    });

    test('a state that lost who is joined is never written over one that has it', () => {
        for (const read of [true, false]) {
            const store = open();
            store.read();
            store.write(holly({ base: 'Holly, Ana joined' }));
            const later = open();
            if (read) later.read();
            const lost = holly();
            lost.records.centers[0].Name = 'Renamed';
            expect(() => later.write(lost)).toThrow('lost who has several jobs');
            const kept = open().read();
            expect(kept.state.joined).toEqual(table.bases['Holly, Ana joined'].state.joined);
            expect(kept.records.centers[0].Name).toBe('Kids Place');
        }
    });

    test('whatever it is, it is kept as it is', () => {
        for (const joined of [null, 'odd', {}, [null, 4], [{ Person: 'p' }]]) {
            const store = open();
            store.read();
            const door = holly({ joined });
            expect(join(door, 't1', 't2')).toEqual(NO);
            store.write(door);
            expect(open().read().state.joined).toEqual(joined);
        }
    });

    test('a join that could not be kept leaves what was kept, and the next save keeps it whole', () => {
        const door = holly();
        const store = open();
        store.read();
        store.write(door);
        join(door, 't1', 't2');
        const { state } = door;
        door.state = () => ({ ...state(), odd: 1n }); // can't be written, after the records were
        expect(() => store.write(door)).toThrow();
        const kept = open().read();
        expect([kept.state.joined, kept.records.teachers[1].Employee_Number__c, kept.history]).toEqual([undefined, '2', []]);
        door.state = state;
        store.write(door);
        expect(open().read().state).toEqual(clone(door.state()));
    });

    test('a first join not kept as it was made is said, so the save it is in is taken back', () => {
        const kept = new Map();
        const sql = {
            all: (query, key) => (query.includes('FROM kept') && kept.has(key) ? [{ value: kept.get(key) }] : []),
            run: (query, ...values) => {
                if (query.startsWith('INSERT INTO kept')) kept.set(values[0], values[0] === 'state joined' ? values[1].replace('"Job":"t2"', '"Job":"t3"') : values[1]);
            },
            transaction: (fn) => fn()
        };
        const door = holly();
        const keeper = keptIn(sql);
        keeper.read();
        keeper.write(door);
        join(door, 't1', 't2');
        expect(() => keeper.write(door)).toThrow('Who has several jobs was not kept as it was made.');
    });
});
