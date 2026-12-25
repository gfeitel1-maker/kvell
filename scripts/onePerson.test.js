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
const { TAKEN_VERSION } = require('../core/door/takenTimes.ts');
const { rustDoor } = require('../core/door/rustDoor.ts');
const { toCenterData } = require('c/kvellRecords');
const { sendTaken } = require('c/kvellPersonDesk');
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
const update = (door, id, location, fields, more = {}, as = HANA) => door.apply({ label: 'Changed a teacher', seen: door.now(), location, steps: [{ op: 'update', o: 'Kvell_Teacher__c', id, name: 'x', fields }], ...more }, as);
/** Every text and key anywhere in something. */
const texts = (x) => (Array.isArray(x) ? x.flatMap(texts) : x && typeof x === 'object' ? Object.entries(x).flatMap(([k, v]) => [k, ...texts(v)]) : typeof x === 'string' ? [x] : []);

describe('what a load says of departments', () => {
    test('SHOW-850 SHOW-854 in a center moved over with several, whoever opens only one is told there are several; nobody else is told anything new', () => {
        const lee = clone(table.bases.Holly);
        const door = memoryDoor(lee.records, { me: null, users: lee.users, saved: lee.state });
        expect(door.load(null, null, 'kids', null, { by: 'lee' })).toMatchObject({ locations: [{ id: 'kids' }], severalDepartments: true });
        expect(holly().load(null, null, 'camp', null, HANA)).not.toHaveProperty('severalDepartments'); // Hana opens them all
        const one = clone(table.bases.Holly);
        one.records.centers = one.records.centers.filter((c) => c.Id === 'camp');
        expect(memoryDoor(one.records, { me: null, users: one.users, saved: one.state }).load(null, null, 'camp', null, HANA)).not.toHaveProperty('severalDepartments');
        const unmoved = memoryDoor(clone(table.bases.Holly).records, { me: 'hana' });
        expect(unmoved.load(null, null, 'camp')).not.toHaveProperty('severalDepartments');
    });
});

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

    test('DATA-72 every way to change the number of someone joined is refused in the same words, but to give it to every job, by whoever opens them all', () => {
        const door = holly();
        update(door, 't1', 'kids', { Employee_Number__c: '70' });
        const own = door.history[0].id;
        expect(join(door, 't1', 't2')).toEqual({ ok: true });
        const its = door.history.at(-1).id;
        const before = numbers(door);
        const said = (answer) => [answer.ok, answer.message];
        expect(said(update(door, 't1', 'kids', { Employee_Number__c: '71' }, {}, { by: 'lee' }))).toEqual([false, "This ID number can't be changed here. Nothing was saved."]);
        expect(said(update(door, 't1', 'kids', { Employee_Number__c: '2', Name: 'Ana B. Example' }, {}, { by: 'lee' }))).toEqual([false, "This ID number can't be changed here. Nothing was saved."]);
        expect(said(door.apply({ undo: own, location: 'kids' }, HANA))).toEqual([false, "This ID number can't be changed here. Nothing was undone."]);
        expect(said(door.apply({ undo: its, location: 'camp' }, HANA))).toEqual([false, "This ID number can't be changed here. Nothing was undone."]);
        expect(numbers(door)).toEqual(before);
        expect(update(door, 't2', 'camp', { Employee_Number__c: ' 70 ', Name: 'Ana B. Example' }).ok).toBe(true);
        expect(numbers(door)).toEqual(before);
        expect(update(door, 't2', 'camp', { Employee_Number__c: '71' }).ok).toBe(true);
        expect(numbers(door)).toEqual({ ...before, t1: '71', t2: '71' });
        expect(said(door.apply({ undo: door.history.at(-1).id, location: 'kids' }, HANA))).toEqual([false, "This ID number can't be changed here. Nothing was undone."]);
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

    test('and of the screens\' calls only the teacher\'s card\'s own two reach either', async () => {
        const host = kvellHost(holly(), { me: 'hana' });
        expect(host.names.filter((n) => /join|apart|person|jobsOf/i.test(n))).toEqual(['KvellOnePerson.jobsOf', 'KvellOnePerson.save']);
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
        // KIND-13: the same in the location's own words.
        const inTheirWords = door.apply({ label: 'Removed', seen: door.now(), location: c, words: { location: 'site', teacher: 'educator', room: 'studio' }, steps: [{ op: 'removeLocation', id: c, name: 'Birch' }] }, HANA);
        expect(inTheirWords).toMatchObject({ ok: false, message: "This site still has educators, studios or time-off requests, so it can't be removed." });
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

    test('DATA-82 taken apart, they are erased as anyone is, and nothing of who the other is now', () => {
        const door = holly({ base: 'Holly, Ana joined, still at camp' });
        const erase = () => door.apply({ erase: 't1', name: 'Ana Example', seen: door.now(), location: 'kids' }, { by: 'robin' });
        expect(erase().message).toBe("This person's details can't be erased yet. Nothing was erased.");
        apart(door, 't1');
        expect(erase().ok).toBe(true);
        expect(door.records.teachers[1]).toMatchObject({ Name: 'Ana Example', Employee_Number__c: '2' });
    });

    test('someone still active is told that first, as of anyone, and says no more', () => {
        const door = holly({ base: 'Holly, Ana joined' });
        door.records.teachers[0].Active__c = true;
        expect(door.apply({ erase: 't1', name: 'Ana Example', seen: door.now(), location: 'kids' }, { by: 'robin' }).message).toBe('Ana Example is still active. Make them inactive first. Nothing was erased.');
    });
});

describe('DATA-81 taken apart after their details went to every job', () => {
    const at = (base, change) => {
        const door = holly({ base });
        change(door);
        return door;
    };

    test('each keeps them, their history too, and which are the same is said', () => {
        const door = at("Holly, Ana's details", (d) => update(d, 't1', 'kids', { Name: 'Zoe Quill', Email__c: 'zoe@example.com' }));
        expect(apart(door, 't2').said).toBe('Their name and email were changed while they were joined, and are the same on their cards. Change them where they belong to the other person.');
        expect(door.records.teachers[1]).toMatchObject({ Name: 'Zoe Quill', Email__c: 'zoe@example.com' });
        expect(update(door, 't2', 'camp', { Name: 'Anna Example', Email__c: 'anna@example.com' }).ok).toBe(true); // and put right at one, it stays there
        expect(door.records.teachers[0]).toMatchObject({ Name: 'Zoe Quill', Email__c: 'zoe@example.com' });
    });

    test('an email taken away from both is said too', () => {
        expect(apart(at("Holly, Ana's details", (d) => update(d, 't1', 'kids', { Email__c: null })), 't1').said).toMatch(/^Their email was changed /);
    });

    test('of three, only what the one taken out shares with another', () => {
        const door = at("Holly, Ana's details at three", (d) => {
            update(d, 't1', 'kids', { Email__c: 'zoe@example.com' });
        });
        expect(apart(door, 't3').said).toMatch(/^Their email was changed /);
        expect(apart(door, 't1').said).toMatch(/^Their email was changed /);
    });

    test('nothing is said where nothing was changed meanwhile, however alike they are, nor of their role', () => {
        expect(apart(holly({ base: 'Holly, Ana joined' }), 't1')).toEqual({ ok: true });
        expect(apart(at('Holly, Ana joined', (d) => update(d, 't1', 'kids', { Role__c: 'Float' })), 't1')).toEqual({ ok: true });
        const door = holly();
        update(door, 't1', 'kids', { Email__c: 'a@example.com' });
        update(door, 't2', 'camp', { Email__c: 'a@example.com' });
        join(door, 't1', 't2');
        expect(apart(door, 't1')).toEqual({ ok: true });
    });

    test('of two people made one, what changed while two of them alone were joined, but nothing from before a pair first was', () => {
        const FOUR = 'Holly, with four departments'; // t1 and t2 joined, and t3 and t7
        const EVERY = ['t1', 't2', 't3', 't7'];
        const more = (job, change) => {
            const door = at(FOUR, change);
            expect(join(door, 't1', 't3')).toEqual({ ok: true });
            expect(door.jobsOf('t7', HANA).jobs.every((j) => Object.keys(j).join() === 'id,location,by,at,number')).toBe(true);
            return apart(door, job).said;
        };
        const named = (d) => update(d, 't3', 'art', { Email__c: 'zoe@example.com' });
        for (const job of ['t3', 't7']) expect(more(job, named)).toMatch(/^Their email was changed /);
        for (const job of ['t1', 't2']) expect(more(job, named)).toBeUndefined();
        // Alike by chance, each changed before the two people were made one.
        const alone = (d) => {
            apart(d, 't7');
            apart(d, 't2');
            for (const [id, place] of [['t1', 'kids'], ['t3', 'art']]) update(d, id, place, { Email__c: 'zoe@example.com' });
            join(d, 't1', 't2');
            join(d, 't3', 't7');
        };
        for (const job of EVERY) expect(more(job, alone)).toBeUndefined();
    });

    test('nor where each has again what it had when joined, whichever way; but what one was given still is said', () => {
        const DETAILS = "Holly, Ana's details"; // Ana Example and Anna Example
        const back = at('Holly, Ana joined', (d) => {
            update(d, 't1', 'kids', { Name: 'Zoe Quill', Mobile__c: '555-555-0143' });
            update(d, 't2', 'camp', { Name: 'Ana Example', Mobile__c: null });
        });
        expect(apart(back, 't1')).toEqual({ ok: true });
        const given = at(DETAILS, (d) => {
            update(d, 't1', 'kids', { Name: 'Zoe Quill' });
            update(d, 't1', 'kids', { Name: 'Ana Example' });
        });
        expect(given.records.teachers[1].Name).toBe('Ana Example');
        expect(apart(given, 't1').said).toMatch(/^Their name was changed /); // Anna Example's card says Ana Example
    });
});

describe('DATA-81 a name, email, mobile or ID number changed goes to every job', () => {
    const DETAILS = "Holly, Ana's details";
    const lines = (door, place) => door.history.filter((e) => e.location === place).map((e) => e.label);

    test('in one save: when the other department\'s part is refused, nothing of it is kept', () => {
        const door = holly({ base: DETAILS });
        const read = '2026-12-23T19:04:00.000Z';
        expect(update(door, 't2', 'camp', { Role__c: 'Float' }).ok).toBe(true);
        const kept = clone([door.records, door.history, door.state().joined]);
        expect(update(door, 't1', 'kids', { Name: 'Ana Sample', Role__c: 'Float' }, { seen: read })).toMatchObject({ ok: false, kind: 'changed' });
        expect(clone([door.records, door.history, door.state().joined])).toEqual(kept);
        expect(update(door, 't1', 'kids', { Role__c: 'Float' }, { seen: read }).ok).toBe(true); // nothing for the others in it
    });

    test('the other department\'s line holds what was its own there and nothing of the first: not its label, name, role or group', () => {
        const door = holly({ base: DETAILS });
        expect(update(door, 't1', 'kids', { Name: 'Ana Sample', Mobile__c: '555-555-0143', Role__c: 'Float' }, { label: 'Changed Ana for the Blue Room', group: 'g1', from: 'Teachers.csv' }).ok).toBe(true);
        const line = clone(door.history.at(-1));
        expect(line).toMatchObject({ location: 'camp', label: 'Name and mobile changed', area: 'Teachers', action: 'Changed', group: null, from: null, byId: 'hana' });
        expect(line.records).toEqual([{ o: 'Kvell_Teacher__c', id: 't2', op: 'update', name: 'Anna Example', before: { Name: 'Anna Example', Mobile__c: '555-555-0142' }, after: { Name: 'Ana Sample', Mobile__c: '555-555-0143' } }]);
        for (const word of ['t1', 'kids', 'Blue Room', 'Teachers.csv', 'Float']) expect([word, JSON.stringify(line).includes(word)]).toEqual([word, false]);
    });

    test('someone who opens one department is answered the same of someone joined and of someone not, and the other keeps what it had', () => {
        const said = (base) => {
            const door = holly({ base });
            const first = update(door, 't1', 'kids', { Name: 'Ana Sample', Email__c: 'a@example.com', Mobile__c: '5' }, {}, { by: 'lee' });
            const undone = door.apply({ undo: first.entryId, location: 'kids' }, { by: 'lee' });
            return { first, undone, lines: lines(door, 'kids'), other: door.records.teachers[1].Name, said: door.load(null, null, 'kids', null, { by: 'lee' }).records };
        };
        const [joined, alone] = [said('Holly, Ana joined'), said('Holly')];
        alone.said.teachers[0].Employee_Number__c = joined.said.teachers[0].Employee_Number__c; // each base's own
        expect(joined).toEqual(alone);
    });

    test('nobody joined: a change of a card is one line, there alone', () => {
        const door = holly();
        expect(update(door, 't1', 'kids', { Name: 'Ana Sample', Employee_Number__c: '70' }).ok).toBe(true);
        expect(door.history).toHaveLength(1);
        expect(door.records.teachers[1]).toMatchObject({ Name: 'Ana Example', Employee_Number__c: '2' });
    });

    test('details changed mark no times to be worked out again, at either department', () => {
        const Taken = { version: TAKEN_VERSION, stretches: [], days: [] };
        const door = holly({ base: DETAILS, joined: table.bases[DETAILS].state.joined.map((row) => ({ ...row, Taken })) });
        expect(update(door, 't1', 'kids', { Name: 'Ana Sample', Email__c: 'a@example.com', Mobile__c: '5', Employee_Number__c: '70' }).ok).toBe(true);
        expect(door.state().joined.some((row) => 'Redo' in row)).toBe(false);
        expect(update(door, 't1', 'kids', { Name: 'Ana Float', Role__c: 'Float' }).ok).toBe(true);
        expect(door.state().joined.map((row) => 'Redo' in row)).toEqual([true, false]);
    });
});

describe('DATA-82 erasing someone with several jobs', () => {
    const REMOVED_NOTHING = 'Nothing was erased.';
    const erase = (door, id, name, more = { location: 'kids' }, by = 'robin') => door.apply({ erase: id, name, seen: door.now(), ...more }, { by });
    const ELSEWHERE = { location: null, elsewhere: true };
    /** Every text kept anywhere, records, history and who opens what: what an erased name must be gone from. */
    const kept = (door) => JSON.stringify([door.records, door.history, door.state().access, door.state().joined]);

    test.each([['two jobs', "Holly, Ana's details", ['t1', 't2']], ['three jobs', "Holly, Ana's details at three", ['t1', 't2', 't3']]])('%s: no name, address, mobile or number of theirs is left at any, whichever they are erased from', (_, base, jobs) => {
        for (const from of jobs) {
            const door = holly({ base });
            if (jobs.length === 3) {
                for (const [id, place, n] of [['t1', 'kids', 1], ['t2', 'camp', 2], ['t3', 'art', 3]]) {
                    // Each department's event names them as another department does.
                    const name = ['Ana Sample', 'Ana Example'][n % 2];
                    const made = door.apply({ label: `Wrote of ${name}`, seen: door.now(), location: place, steps: [{ op: 'create', o: 'Kvell_Calendar_Event__c', name, fields: { Name: `Ask ${name} at ana@example.com`, First_Day__c: '2020-01-10', Last_Day__c: '2020-01-10' } }] }, HANA);
                    expect([id, made.ok]).toEqual([id, true]);
                }
            }
            const t = door.records.teachers.find((x) => x.Id === from);
            const had = door.records.teachers.filter((x) => jobs.includes(x.Id)).flatMap((x) => [x.Name, x.Email__c, x.Mobile__c]).filter(Boolean);
            const answer = erase(door, from, t.Name, ELSEWHERE, 'dana');
            expect(answer).toMatchObject({ ok: true });
            for (const id of jobs) expect(door.records.teachers.find((x) => x.Id === id)).toMatchObject({ Name: 'Former teacher', Erased__c: true, Employee_Number__c: null });
            const left = kept(door).replaceAll('Room of Ana Example', ''); // HIST-30: a room named after them is left whole, and said
            for (const text of had) expect([from, text, left.includes(text)]).toEqual([from, text, false]);
            expect(door.state().joined).toEqual([]);
            expect(door.history.filter((e) => e.label === "Erased a person's details").map((e) => e.location).sort()).toEqual(jobs.map((id) => door.records.teachers.find((x) => x.Id === id).Center__c).sort());
            const none = door.findToErase(t.Name, null, { by: 'dana' });
            expect(none.found).toBe('none');
        }
    });

    test('another teacher of the same name protects it in their own department alone', () => {
        const door = holly({ base: "Holly, Ana's details" });
        const wrote = (place) => door.apply({ label: 'Added an event', seen: door.now(), location: place, steps: [{ op: 'create', o: 'Kvell_Calendar_Event__c', name: 'An event', fields: { Name: 'Ask Ana Example', First_Day__c: '2020-01-10', Last_Day__c: '2020-01-10' } }] }, HANA);
        expect([wrote('kids').ok, wrote('camp').ok]).toEqual([true, true]);
        expect(door.apply({ label: 'Added a teacher', seen: door.now(), location: 'camp', steps: [{ op: 'create', o: 'Kvell_Teacher__c', name: 'Ana Example', fields: { Name: 'Ana Example', Role__c: 'Lead', Active__c: true } }] }, HANA).ok).toBe(true);
        expect(erase(door, 't1', 'Ana Example').ok).toBe(true);
        expect(door.records.calendarEvents.map((x) => x.Name)).toEqual(['Ask Former teacher', 'Ask Ana Example']);
        expect(door.records.teachers.at(-1).Name).toBe('Ana Example');
    });

    test('what keeps another job from it: told by its department only to someone who opens them all, and nothing is erased', () => {
        const base = 'Holly, Ana joined, still at camp';
        const said = (by, more) => {
            const door = holly({ base });
            const before = kept(door);
            const answer = erase(door, 't1', 'Ana Example', more, by);
            expect(kept(door)).toBe(before);
            return answer.message;
        };
        expect(said('robin')).toBe(`This person's details can't be erased yet. ${REMOVED_NOTHING}`);
        for (const word of ['camp', 'Summer', 'active', 'job']) expect(said('robin').includes(word)).toBe(false);
        expect(said('dana', ELSEWHERE)).toBe(`This person can't be erased yet. Their department has to make them inactive and clear what is still planned. ${REMOVED_NOTHING}`);
    });

    // What only camp's job tells of Kids Place, said to someone who opens Kids Place alone.
    const GENERAL = " Their name or some of their details may still be in text you can't open. Someone who opens it can look.";
    const event = (Name) => ({ calendarEvents: [{ Id: 'e9', Center__c: 'kids', Name, First_Day__c: '2020-01-10', Last_Day__c: '2020-01-10' }] });
    const request = (Text__c) => ({ requests: [{ Id: 'q9', Center__c: 'kids', Status__c: 'Set aside', From__c: 'jean@example.com', Text__c }] });
    const room = (Name) => ({ rooms: [{ Id: 'r1', Name, Center__c: 'kids', Active__c: true }] });
    const renamed = { id: 'h9', location: 'kids', label: 'Renamed a room', area: 'Setup', action: 'Changed', group: null, records: [{ o: 'Kvell_Room__c', id: 'r1', op: 'update', name: 'A room', before: { Name: 'Maria Jones Hall' }, after: { Name: 'Blue Room' } }], byId: 'hana', by: 'Hana Example', at: '2026-12-10T15:00:00.000Z', undoes: null, from: null };
    test.each([
        ['a room with their name there', { Name: 'Maria Jones' }, {}, room('Maria Jones Room')],
        ['a room once named after them', { Name: 'Maria Jones' }, {}, room('Blue Room'), [renamed]],
        ['another teacher with their name there', { Name: 'Bo Example' }, {}, {}],
        ['another teacher with their email there', { Email__c: 'maria@example.com' }, { Email__c: 'maria@example.com' }, {}],
        ['another teacher with their mobile there', { Mobile__c: '555-555-0177' }, { Mobile__c: '555-555-0177' }, {}],
        ['their mobile there, written another way', { Mobile__c: '555-555-0177' }, {}, event('Call (555) 555 0177')],
        ["a request of nobody's with their name there", { Name: 'Maria Jones' }, {}, request('Ask Maria Jones')]
    ])('HIST-34 %s: found in the department erased from, only that something may be left is said', (_, camp, bo, records, history = []) => {
        const said = (isJoined) => {
            const b = clone(table.bases["Holly, Ana's details"]);
            Object.assign(b.records, { rooms: [] }, records);
            Object.assign(b.records.teachers[1], camp);
            Object.assign(b.records.teachers[3], bo);
            b.state.history = clone(history);
            if (!isJoined) b.state.joined = [];
            return erase(memoryDoor(b.records, { me: null, users: b.users, overseers: b.overseers, left: b.left, saved: b.state }), 't1', 'Ana Example').said;
        };
        expect(said(false)).toBe("Erased a person's details.");
        expect(said(true)).toBe(`Erased a person's details.${GENERAL}`);
    });

    test('HIST-34 what the department erased from held of them itself is still said in full', () => {
        const door = holly({ base: "Holly, Ana's details", records: { ...room('Ana Example Room'), ...request('Ask Ana Example, (555) 555 0142') } });
        expect(erase(door, 't1', 'Ana Example').said).toBe("Erased a person's details. Their name is still in the room Ana Example Room. Rename it in Rooms. Messages and history that mention it keep the old name. Some of their details may still be in other text: requests from senders Kvell can't link to them and their mobile written another way.");
    });

    test('ACCESS-70 someone removed by the name of the job erased is said, whoever asks', () => {
        for (const more of [{ location: 'kids' }, ELSEWHERE]) {
            const b = clone(table.bases['Holly, Ana known at camp by another name']);
            b.users.zed = 'Ana Example';
            Object.assign(b.state.access.users.at(-1), { Person: 'Ana Example' });
            const door = memoryDoor(b.records, { me: null, users: b.users, overseers: b.overseers, left: b.left, saved: b.state });
            expect(erase(door, 't1', 'Ana Example', more, 'robin').said).toMatch(/ Someone with this name was removed from Kvell\. /);
        }
    });

    test('HIST-34 from elsewhere too, of the department erased from only what it held itself is said', () => {
        const said = (records, isJoined = true) => {
            const door = holly({ base: "Holly, Ana's details", records, ...(isJoined ? {} : { joined: [] }) });
            door.records.teachers[1].Name = 'Maria Jones';
            return erase(door, 't1', 'Ana Example', ELSEWHERE).said;
        };
        const own = " Their name is still in the name of a room, program or age group. Someone who opens that department can rename it.";
        expect(said(room('Maria Jones Room'))).toBe(`Erased a person's details.${GENERAL}`);
        expect(said(room('Ana Example Room'))).toBe(`Erased a person's details.${own}`);
        expect(said(room('Ana Example Room'), false)).toBe(`Erased a person's details.${own}`);
    });

    test('of another job still active, no time it changed or was joined can be found by trying one after another, by someone who opens one', () => {
        for (const [more, by] of [[{ location: 'kids' }, 'robin'], [ELSEWHERE, 'robin'], [ELSEWHERE, 'dana']]) {
            const door = holly({ base: 'Holly, Ana joined, still at camp' });
            door.wait(3600000);
            expect(update(door, 't2', 'camp', { Role__c: 'Float' }).ok).toBe(true);
            const seen = ['2026-11-30T15:00:00.000Z', '2026-12-10T15:00:00.000Z', door.now(), '2026-12-30T15:00:00.000Z'];
            const answers = seen.map((at) => JSON.stringify(door.apply({ erase: 't1', name: 'Ana Example', ...more, seen: at }, { by })));
            expect(new Set(answers).size).toBe(1);
        }
    });

    test('of three, someone who saw all and since when one was taken apart is refused, and reads them again', () => {
        const door = holly({ base: "Holly, Ana's details at three" });
        const saw = jobsIn(door, 't1');
        expect(apart(door, 't3', HANA).ok).toBe(true);
        const access = clone(door.state().access);
        access.users.find((u) => u.Id === 'hana').Super = true;
        const again = memoryDoor(clone(door.records), { me: null, users: table.bases.Holly.users, saved: { ...clone(door.state()), history: clone(door.history), access } });
        const by = (jobs) => erase(again, 't1', 'Ana Example', { location: 'kids', jobs }, 'hana');
        expect(by(saw)).toEqual({ ok: false, kind: 'changed', message: `Something about this person changed since you opened it. ${REMOVED_NOTHING}` });
        expect(by(jobsIn(again, 't1')).ok).toBe(true);
        expect(again.records.teachers.find((t) => t.Id === 't3').Erased__c).toBeUndefined();
    });

    test('someone else joined stays joined', () => {
        const door = holly({ base: 'Holly, two people joined' });
        const before = door.state().joined.filter((r) => !['t1', 't2'].includes(r.Job));
        expect(before.length).toBeGreaterThan(1);
        const answer = erase(door, 't1', 'Ana Example');
        expect(answer.ok).toBe(true);
        expect(clone(door.state().joined)).toEqual(clone(before));
    });

    test('their name goes from a position\'s title too, but not where another department has someone else of that name', () => {
        const titled = (records) => {
            const door = holly({ base: 'Holly, Ana joined', records });
            const saved = clone(door.state());
            saved.access.positions[0].Title = 'Ana Example, Director';
            return memoryDoor(clone(door.records), { me: null, users: table.bases.Holly.users, overseers: [], saved });
        };
        const gone = titled();
        expect(erase(gone, 't1', 'Ana Example').ok).toBe(true);
        expect(gone.state().access.positions[0].Title).toBe('Former teacher, Director');
        const teachers = clone(table.bases['Holly, Ana joined'].records.teachers);
        teachers.push({ Id: 't9', Name: 'Ana Example', Center__c: 'camp', Active__c: true, Employee_Number__c: '9' });
        const stays = titled({ teachers });
        expect(erase(stays, 't1', 'Ana Example').ok).toBe(true);
        expect(stays.state().access.positions[0].Title).toBe('Ana Example, Director');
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

/**
 * Step 3's proof (the builders' plan, 3.10): one made-up person through everything, each step on what the step before left, in the
 * door in memory and the record keeper in Rust as built. Each rule is held on its own above and in the shared table; this holds
 * that they follow one another. A center not moved over is compared with step 3's first day in core/door/unmoved.test.mjs, and
 * Salesforce walks it, in links, in KvellAccessSavesTest.
 */
describe('one person in two departments, from joining to erasing', () => {
    const wasm = new WebAssembly.Module(fs.readFileSync(path.join(__dirname, '../core/door/kvellDoor.wasm')));
    const KEEPERS = [['the door in memory', memoryDoor], ['the record keeper in Rust, as built', (records, options) => rustDoor(records, { ...options, wasm })]];
    const PLACES = { kids: 't1', camp: 't2' };
    const MONDAY = '2026-12-28';
    const DETAILS = { Name: 'Zoe Quill', Email__c: 'zoe@example.com', Mobile__c: '555-555-0143', Employee_Number__c: '70' };
    const block = (Id, Teacher__c, Room__c, from, to) => ({ Id, Teacher__c, Kind__c: 'Room', Room__c, Weekday__c: 'Monday', Start_Time__c: `${from}:00.000Z`, End_Time__c: `${to}:00.000Z` });

    /** Holly, nobody joined: Ana Example works Monday mornings at Kids Place and Monday afternoons at Summer Camp. */
    function start(keeper) {
        const b = clone(table.bases.Holly);
        const records = {
            ...b.records,
            teachers: b.records.teachers.map((t) => (Object.values(PLACES).includes(t.Id) ? { ...t, Active__c: true } : t)),
            rooms: [{ Id: 'r1', Name: 'Blue Room', Center__c: 'kids', Active__c: true }, { Id: 'r2', Name: 'Green Tent', Center__c: 'camp', Active__c: true }],
            usualBlocks: [block('b1', 't1', 'r1', '09:00', '12:00'), block('b2', 't2', 'r2', '13:00', '15:00')]
        };
        return keeper(records, { me: null, users: b.users, overseers: b.overseers, left: b.left, saved: b.state });
    }

    const loaded = (door, location, by = 'hana') => door.load(MONDAY, '2027-01-01', location, null, { by });
    /** The times a department is told on that Monday that its own person can't be there. */
    const notHere = (door, location, by) => (loaded(door, location, by).notHere ?? []).filter((d) => d.date === MONDAY).map((d) => [d.teacherId, d.start, d.end]);
    /** Each department's screen reads, works out the times it is asked for, and sends them, as Kvell's screens do (DATA-76). */
    async function screensWorkOut(door) {
        for (const location of Object.keys(PLACES)) {
            const { records, redo, now } = loaded(door, location);
            if (redo) expect(await sendTaken(toCenterData(records), redo, now, (change) => door.apply({ ...change, location }, { by: 'hana' }))).toBe(true);
        }
        for (const location of Object.keys(PLACES)) expect(loaded(door, location)).not.toHaveProperty('redo');
    }
    const cards = (door) => Object.values(PLACES).map((id) => door.records.teachers.find((t) => t.Id === id));

    test.each(KEEPERS)('DATA-69 DATA-75 DATA-76 DATA-80 DATA-81 DATA-82 in %s', async (_, keeper) => {
        const door = start(keeper);
        const before = clone(cards(door));
        for (const location of Object.keys(PLACES)) expect(notHere(door, location)).toEqual([]);

        // Joined, and each side is told when the other has them: the time and nothing of where.
        expect(join(door, 't1', 't2')).toEqual({ ok: true });
        await screensWorkOut(door);
        expect(notHere(door, 'kids')).toEqual([['t1', '13:00', '15:00']]);
        expect(notHere(door, 'camp')).toEqual([['t2', '09:00', '12:00']]);
        const lee = loaded(door, 'kids', 'lee'); // who opens Kids Place alone
        expect(lee.notHere.filter((d) => d.date === MONDAY)).toEqual([{ teacherId: 't1', date: MONDAY, start: '13:00', end: '15:00' }]);
        for (const word of ['t2', 'camp', 'Summer Camp', 'Green Tent', 'r2', 'b2']) expect([word, texts(lee).includes(word)]).toEqual([word, false]);

        // A change of details on one card reaches both.
        expect(update(door, 't1', 'kids', DETAILS)).toMatchObject({ ok: true });
        for (const card of cards(door)) expect(card).toMatchObject(DETAILS);

        // Taken apart: neither is told of the other, each keeps the details, and one has the ID number it had again.
        expect(apart(door, 't2')).toMatchObject({ ok: true });
        for (const location of Object.keys(PLACES)) expect(notHere(door, location)).toEqual([]);
        expect(door.state().joined).toEqual([]);
        expect(cards(door)).toMatchObject([DETAILS, { ...DETAILS, Employee_Number__c: before[1].Employee_Number__c }]);

        // Joined again, what was kept starts afresh, and each side is told again.
        expect(join(door, 't1', 't2')).toEqual({ ok: true });
        await screensWorkOut(door);
        expect(notHere(door, 'kids')).toEqual([['t1', '13:00', '15:00']]);
        expect(notHere(door, 'camp')).toEqual([['t2', '09:00', '12:00']]);

        // Both departments end the job and clear what is planned; a super admin who opens one erases the person from both.
        for (const [location, id] of Object.entries(PLACES)) {
            const own = door.records.usualBlocks.find((x) => x.Teacher__c === id);
            const steps = [{ op: 'delete', o: 'Kvell_Usual_Block__c', id: own.Id, name: 'x' }, { op: 'update', o: 'Kvell_Teacher__c', id, name: 'x', fields: { Active__c: false } }];
            expect(door.apply({ label: 'Made inactive', area: 'Teachers', action: 'Changed', seen: door.now(), location, steps }, HANA)).toMatchObject({ ok: true });
        }
        // Every ID number either card has had is somewhere until then, and nowhere after.
        const numbers = [...before.map((c) => c.Employee_Number__c), DETAILS.Employee_Number__c];
        const anywhere = () => texts(clone([door.records, door.history, door.state()]));
        for (const number of numbers) expect([number, anywhere().includes(number)]).toEqual([number, true]);
        expect(door.apply({ erase: 't1', name: DETAILS.Name, seen: door.now(), location: 'kids' }, { by: 'robin' })).toMatchObject({ ok: true });
        for (const number of numbers) expect([number, anywhere().includes(number)]).toEqual([number, false]);
        for (const card of cards(door)) expect(card).toMatchObject({ Name: 'Former teacher', Erased__c: true, Email__c: null, Mobile__c: null, Employee_Number__c: null });
        expect(door.state().joined).toEqual([]);
        for (const location of Object.keys(PLACES)) expect(notHere(door, location)).toEqual([]);
        const kept = JSON.stringify([door.records, door.history, door.state()]);
        for (const said of [DETAILS.Name, DETAILS.Email__c, DETAILS.Mobile__c, 'Ana Example']) expect([said, kept.includes(said)]).toEqual([said, false]);
    });
});
