/**
 * The in-memory door in a center moved over (docs/engineering/access-door.md): the shared table both doors
 * answer (core/door/cases/staticresources/KvellAccessDoorCases.json), then what the table doesn't show: the
 * clock, every call that opens a location, the host's words, and how the access record is kept. Every name
 * is invented.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { memoryDoor } = require('../core/door/memoryDoor');
const { kvellHost } = require('../core/door/host.ts');
const { keptIn, PIECE } = require('../core/door/kept.ts');
const { openStore } = require('../windows/store.ts');
const table = require('../core/door/cases/staticresources/KvellAccessDoorCases.json');

const clone = (x) => JSON.parse(JSON.stringify(x));
const NO_ACCESS = "You don't have access to Kvell. Please ask whoever manages it at your center.";
const IN_PEOPLE = "That's in People and access now.";

// ---------- the shared table ----------

const openOf = (base) => memoryDoor(clone(base.records), { me: null, users: clone(base.users), emails: clone(base.emails ?? {}), overseers: clone(base.overseers ?? []), left: clone(base.left ?? []), saved: clone(base.state) });
function play(door, { by, do: name, with: given }) {
    const as = { by };
    if (name === 'load') return door.load(given?.from ?? null, given?.to ?? null, given?.location ?? null, null, as);
    if (name === 'whoCanOpen') {
        try {
            return door.whoCanOpen(given?.location ?? given, as);
        } catch (e) {
            return { throws: e.message };
        }
    }
    if (name === 'accessPage') return door.accessPage(as);
    if (name === 'changeAccess') return door.changeAccess(given, as);
    if (name === 'findToErase') return door.findToErase(given.name, given.number, as);
    if (name === 'changePerson') return door.changePerson(given, as);
    if (name === 'jobsOf') return door.jobsOf(given.job, as);
    if (name === 'look') return door.file.look(given.location, given.since, as);
    return door.apply(given, as); // a change, an undo or an erasure
}

/** Everything a case may leave unchanged. */
const allKept = (door) => clone({ records: door.records, history: door.history, access: door.state().access ?? null, joined: door.state().joined ?? null });
/** What a case about someone with several jobs says is kept: who is joined, every ID number, each line of the history, and the last ID number given. */
const jobsKept = (door) => clone({ joined: door.state().joined ?? null, numbers: Object.fromEntries(door.records.teachers.map((t) => [t.Id, t.Employee_Number__c])), history: door.history.map(({ location, label, byId }) => ({ location, label, byId })), idLast: door.state().idLast });

test('the table names every case once, about a base it holds', () => {
    expect(table.cases.length).toBeGreaterThan(0);
    expect(new Set(table.cases.map((c) => c.name)).size).toBe(table.cases.length);
    expect(table.cases.filter((c) => !Object.hasOwn(table.bases, c.base)).map((c) => c.name)).toEqual([]);
});

test.each(table.cases)('$name', async (c) => {
    const door = openOf(table.bases[c.base]);
    for (const call of c.earlier ?? []) play(door, call);
    const before = allKept(door);
    expect(clone(await play(door, c.call))).toEqual(c.answer);
    if (c.access) expect(clone(door.state().access)).toEqual(c.access);
    if (c.keeps) expect(jobsKept(door)).toEqual(c.keeps);
    if (c.unchanged) expect(allKept(door)).toEqual(before);
});

test('ACCESS-57 ACCESS-71 whoever isn\'t a super admin is told of no part, position or let-in but their own, by id, name or title, nor how many there are', () => {
    const texts = (x) => (Array.isArray(x) ? x.flatMap(texts) : x && typeof x === 'object' ? Object.entries(x).flatMap(([k, v]) => [k, ...texts(v)]) : typeof x === 'string' ? [x] : []);
    const pages = table.cases.filter((c) => c.call.do === 'accessPage' && c.answer.openers);
    expect(pages.length).toBeGreaterThanOrEqual(5);
    for (const c of pages) {
        const { access } = table.bases[c.base].state;
        const { centers } = table.bases[c.base].records;
        const page = clone(play(openOf(table.bases[c.base]), c.call));
        const own = new Set(page.parts.map((p) => p.Id));
        const others = [
            ...[...access.parts, ...centers].filter((p) => !own.has(p.Id)).flatMap((p) => [p.Id, p.Name]),
            ...access.positions.filter((p) => !own.has(p.Part) && !page.positions.some((q) => q.Id === p.Id)).flatMap((p) => [p.Id, p.Title]),
            ...access.letIns.map((l) => l.Id)
        ].filter(Boolean);
        const said = new Set(texts(page));
        expect([c.name, others.filter((x) => said.has(x))]).toEqual([c.name, []]);
        expect(page.openers.map((o) => o.part)).toEqual(page.parts.map((p) => p.Id));
        for (const o of page.openers) {
            expect(Object.keys(o)).toEqual(['part', 'people']);
            for (const p of o.people) expect([Object.keys(p), ['inCharge', 'above', 'letIn'].includes(p.how), page.people.some((x) => x.id === p.id)]).toEqual([['id', 'how'], true, true]);
        }
        for (const p of page.parts) expect(!('Under' in p) || own.has(p.Under)).toBe(true);
    }
});

test('the people a page lists are in name order, the one order Salesforce gives them in, where the table says nothing else for it', () => {
    const lists = table.cases.filter((c) => c.answer?.people && !c.keepers?.salesforce).map((c) => [c.name, c.answer.people.map((p) => p.name)]);
    expect(lists.length).toBeGreaterThan(0);
    expect(lists).toEqual(lists.map(([name, names]) => [name, [...names].sort()]));
});

// ---------- by hand ----------

const AT = Date.UTC(2026, 11, 23, 19);
const USERS = { u1: 'Dana Example', u2: 'Jordan Example', u3: 'Sam Example', u4: 'Riley Example', u5: 'Robin Example' };
/** Dana and Jordan are super admins, Sam is in charge of Maple, Riley is let in to Oak until today, Robin opens nothing. */
const ACCESS = {
    parts: [{ Id: 'c1', Under: null }, { Id: 'c2', Under: null }],
    users: ['u1', 'u2', 'u3', 'u4', 'u5'].map((Id, i) => ({ Id, Person: `p${i + 1}`, Super: i < 2, Removed: false })),
    positions: [{ Id: 'h1', Part: 'c1', Title: 'Director', Holders: [{ User: 'u3', From: '2026-12-01', To: null }] }],
    letIns: [{ Id: 'l1', User: 'u4', Part: 'c2', From: '2026-12-01', To: '2026-12-23' }],
    requests: [],
    record: [],
    zone: 'America/New_York'
};
const RECORDS = {
    centers: [{ Id: 'c1', Name: 'Maple' }, { Id: 'c2', Name: 'Oak' }],
    teachers: [{ Id: 't1', Name: 'Ana Example', Center__c: 'c1', Active__c: true, Employee_Number__c: '7', Email__c: 'ana@example.com' }, { Id: 't2', Name: 'Ben Example', Center__c: 'c2', Active__c: true, Employee_Number__c: '8' }, { Id: 't3', Name: 'Lost Example', Active__c: true, Employee_Number__c: '9' }],
    messages: [{ Id: 'm1', Teacher__c: 't1', Status__c: 'Draft', Channel__c: 'Copy' }, { Id: 'm3', Teacher__c: 't3', Status__c: 'Draft', Channel__c: 'Copy' }]
};
function moved(access = ACCESS, { records = RECORDS, ...options } = {}) {
    return memoryDoor(clone(records), { me: null, users: { ...USERS }, overseers: ['u5'], start: AT, saved: { time: AT, n: 0, access: clone(access) }, ...options });
}
const notMoved = () => moved(null, { saved: { time: AT, n: 0 } });
const oneLocation = { centers: [RECORDS.centers[0]], teachers: [RECORDS.teachers[0]], messages: [RECORDS.messages[0]] };
const change = (door, more) => ({ seen: door.now(), label: 'A change', ...more });
const addLocation = (door, more = {}) => change(door, { steps: [{ op: 'create', o: 'Kvell_Center__c', ref: 'c', fields: { Name: 'Birch' } }], ...more });
const letIn = (user, more = {}) => ({ do: 'ask', want: 'letIn', part: 'c1', user, from: '2026-12-23', ...more });

describe('a center not moved over', () => {
    test('keeps and answers no more than it did, and refuses the three calls without moving', () => {
        const door = memoryDoor(clone(RECORDS), { me: 'u1', users: USERS, start: AT });
        const before = JSON.stringify(door.state());
        const no = { ok: false, kind: 'refused', message: "People and access isn't set up here." };
        expect(door.accessPage()).toEqual(no);
        expect(door.changeAccess(letIn('u4'))).toEqual(no);
        expect(door.findToErase('Ana Example')).toEqual(no);
        expect(JSON.stringify(door.state())).toBe(before);
        expect(Object.keys(door.state())).toEqual(['time', 'n', 'touched', 'chosen', 'removed', 'idLast']);
        expect(door.apply(addLocation(door, { location: 'c1' })).ok).toBe(true);
        expect('access' in door.state()).toBe(false);
    });
});

describe('who opens a location, in a center moved over', () => {
    const locations = (door, by) => door.load(null, null, null, null, { by }).locations.map((l) => l.id);

    test('ACCESS-54 ACCESS-64 ACCESS-69 is the access question\'s to say, not an all-locations admin\'s, an owner\'s or the people chosen', () => {
        const door = moved();
        expect(['u1', 'u3', 'u4', 'u5'].map((by) => locations(door, by))).toEqual([[], ['c1'], ['c2'], []]);
    });

    test('someone who opens none is given no record, with one location or several, nor any by a record with no location', () => {
        for (const records of [RECORDS, oneLocation]) {
            const got = moved(ACCESS, { records }).load(null, null, null, null, { by: 'u5' });
            expect(got).toMatchObject({ location: null, locations: [], noneToOpen: true, canErase: false });
            expect(Object.values(got.records).flat()).toEqual([]);
        }
        expect(moved(ACCESS, { records: {} }).load(null, null, null, null, { by: 'nobody' }).noneToOpen).toBe(true);
        expect(moved(ACCESS, { records: {} }).load(null, null, null, null, { by: 'u5' }).noneToOpen).toBe(false);
    });

    test('whatever `access` holds, null too, the center is moved over, and one that can\'t be read opens nothing', () => {
        for (const access of [null, 'x', 7, [], {}, { ...ACCESS, zone: undefined }, { ...ACCESS, zone: '' }, { ...ACCESS, zone: 5 }, { ...ACCESS, zone: 'Nowhere/Here' }]) {
            const door = moved(access);
            expect(['u1', 'u3', 'u4', 'u5'].map((by) => locations(door, by))).toEqual([[], [], [], []]);
            expect('access' in door.state()).toBe(true);
            expect(door.accessPage({ by: 'u1' }).ok).toBe(false);
            expect(door.changeAccess(letIn('u5'), { by: 'u1' })).toMatchObject({ ok: false, why: 'unreadable' });
            expect(door.apply(addLocation(door), { by: 'u1' }).message).toBe(`${NO_ACCESS} Nothing was saved.`);
        }
    });

    test('ACCESS-56 a let-in that ends today is over tomorrow, by every call, by the center\'s own clock', async () => {
        const calls = [
            async (door) => door.load(null, null, 'c2', null, { by: 'u4' }).locations.length > 0,
            async (door) => door.file.part('c2', 'teachers', null, { by: 'u4' }).then(() => true, () => false),
            async (door) => (await door.file.look('c2', '2026-12-01', { by: 'u4' })).entries.length > 0,
            async (door) => (await door.file.soFar('file:a', { by: 'u4' })) !== null,
            async (door) => door.apply(change(door, { location: 'c2', steps: [{ op: 'update', o: 'Kvell_Teacher__c', id: 't2', fields: { Role__c: 'Lead' } }] }), { by: 'u4' }).ok
        ];
        const history = [{ id: 'e1', location: 'c2', group: 'file:a', byId: 'u4', at: '2026-12-20T00:00:00.000Z', records: [{ o: 'Kvell_Teacher__c', id: 't2', from: 'x' }] }];
        for (const call of calls) {
            // Five to midnight, then midnight, in New York.
            const opens = [];
            for (const real of [Date.UTC(2026, 11, 24, 4, 55), Date.UTC(2026, 11, 24, 5)]) {
                opens.push(await call(moved(ACCESS, { clock: () => real, saved: { time: AT, access: clone(ACCESS), history: clone(history) } })));
            }
            expect(opens).toEqual([true, false]);
        }
    });

    test('someone turned off is nobody who counts, by any call', () => {
        const door = moved(ACCESS, { left: ['u1', 'u3'] });
        expect(locations(door, 'u3')).toEqual([]);
        expect(door.accessPage({ by: 'u1' })).toEqual({ ok: false, kind: 'refused', message: NO_ACCESS });
        expect(door.changeAccess('odd \ud800', { by: 'u1' })).toEqual({ ok: false, kind: 'refused', why: 'notAUser', message: `${NO_ACCESS} Nothing was saved.` });
        expect(door.accessPage({ by: 'u2' }).people.map((p) => p.standing)).toEqual(['off', 'user', 'off', 'user', 'user']);
    });
});

describe('what stays true of access, in a center moved over', () => {
    const rename = (door, id, location, by) => door.apply(change(door, { location, steps: [{ op: 'update', o: 'Kvell_Teacher__c', id, fields: { Role__c: 'Lead' } }] }), { by });

    test('ACCESS-55 whoever a location opens to plans in it, in charge or let in, and nobody it is closed to does', () => {
        const door = moved();
        for (const by of Object.keys(USERS)) {
            const opens = new Set(door.load(null, null, null, null, { by }).locations.map((l) => l.id));
            for (const [id, location] of [['t1', 'c1'], ['t2', 'c2']]) expect([by, location, rename(door, id, location, by).ok]).toEqual([by, location, opens.has(location)]);
        }
    });

    test('ACCESS-56 a position with nobody in it, one, or two changes nothing of the department, and each holder opens it for their own days', () => {
        const access = { ...clone(ACCESS), positions: [{ Id: 'h1', Part: 'c1', Title: 'Director', Holders: [] }] };
        const door = moved(access);
        const kept = JSON.stringify([door.records, door.history, access.parts]);
        const opens = () => Object.keys(USERS).filter((by) => door.load(null, null, null, null, { by }).locations.some((l) => l.id === 'c1'));
        expect(opens()).toEqual([]);
        // Where nobody is in charge a super admin asks; then whoever is.
        for (const [by, user, to] of [['u1', 'u3', '2026-12-23'], ['u3', 'u4', null]]) {
            const { id: request } = door.changeAccess({ do: 'ask', want: 'hold', position: 'h1', user, from: '2026-12-23', to }, { by });
            const { shows } = door.accessPage({ by: 'u2' }).requests.find((r) => r.Id === request) ?? {};
            const said = door.changeAccess({ do: 'decide', request, yes: true, shows }, { by: 'u2' });
            expect(said).toEqual({ ok: true, alone: false, id: said.id });
        }
        expect(opens()).toEqual(['u3', 'u4']);
        door.wait(24 * 3600000);
        expect(opens()).toEqual(['u4']);
        expect(JSON.stringify([door.records, door.history, door.state().access.parts])).toBe(kept);
    });

    test('ACCESS-61 removing someone takes away no history, no job and no person: only what they opened', () => {
        const access = clone(ACCESS);
        access.users.push({ Id: 'u6', Person: 'p3', Super: false, Removed: false });
        const door = moved(access, { users: { ...USERS, u6: 'Sam Example' } });
        expect(rename(door, 't1', 'c1', 'u3').ok).toBe(true);
        const kept = JSON.stringify([door.records, door.history, door.state().access.parts]);
        expect(door.changeAccess({ do: 'remove', user: 'u3' }, { by: 'u1' }).ok).toBe(true);
        expect(JSON.stringify([door.records, door.history, door.state().access.parts])).toBe(kept);
        expect(door.state().access.positions).toEqual([{ ...ACCESS.positions[0], Holders: [] }]);
        expect(door.load(null, null, null, null, { by: 'u3' }).noneToOpen).toBe(true);
    });

    test('ACCESS-68 a change, an Undo and what a Kvell file or an import saves leave who has access as it was, whatever they say of it', () => {
        const door = moved();
        const before = clone(door.state().access);
        const made = rename(door, 't1', 'c1', 'u3');
        expect(door.apply(change(door, { location: 'c1', undo: made.entryId ?? door.history.at(-1).id }), { by: 'u3' }).ok).toBe(true);
        // As an import goes in; and a step, a field and a key that speak of access.
        expect(door.apply(change(door, { location: 'c1', steps: [{ op: 'create', o: 'Kvell_Teacher__c', fields: { Name: 'Kai Example' } }] }), { by: 'u3' }).ok).toBe(true);
        for (const more of [
            { steps: [{ op: 'create', o: 'Kvell_Access__c', fields: { Name: 'x' } }] },
            { steps: [{ op: 'whoOpens', o: 'Kvell_Center__c', id: 'c1', everyone: true, chosen: ['u5'] }] },
            { steps: [{ op: 'update', o: 'Kvell_Center__c', id: 'c1', fields: { OwnerId: 'u5' } }] }
        ]) expect([JSON.stringify(more), door.apply(change(door, { location: 'c1', ...more }), { by: 'u3' }).ok]).toEqual([JSON.stringify(more), false]);
        door.apply(change(door, { location: 'c1', access: { users: [{ Id: 'u5', Person: 'p5', Super: true }] }, steps: [{ op: 'update', o: 'Kvell_Teacher__c', id: 't1', fields: { Role__c: 'Float' } }] }), { by: 'u3' });
        expect(door.state().access).toEqual(before);
        // A file is a new location, open to whoever opened it; the rest of it goes in to that one, and lets nobody in.
        const file = door.apply(addLocation(door, { location: 'c1', group: 'file:a' }), { by: 'u3' });
        const opened = clone(door.state().access);
        expect(opened.letIns).toEqual([...before.letIns, { Id: expect.any(String), User: 'u3', Part: file.ids.c, From: '2026-12-23', To: null }]);
        expect([opened.users, opened.positions, opened.requests]).toEqual([before.users, before.positions, before.requests]);
        expect(door.apply(change(door, { location: file.ids.c, group: 'file:a', steps: [{ op: 'fill', o: 'Kvell_Teacher__c', records: [{ ref: 'k', fields: { Name: 'Lee Example' } }] }] }), { by: 'u3' }).ok).toBe(true);
        expect(door.state().access).toEqual(opened);
        expect(door.load(null, null, null, null, { by: 'u5' }).noneToOpen).toBe(true);
    });
});

describe('ACCESS-57 calls that asked nobody, in a center moved over', () => {
    const NOT_SENT = { ok: false, kind: 'refused', message: 'Nothing was sent: some of those messages are no longer available. Please reload the page.' };

    test('messages are sent only when every one is at a location they open, and none is refused too', () => {
        const door = moved();
        for (const [ids, by] of [[[], 'u3'], [['m1'], 'u5'], [['m1'], 'u4'], [['m1', 'nowhere'], 'u3'], [['m1', 'm3'], 'u3']]) expect(door.send(ids, 'Sent', { by })).toEqual(NOT_SENT);
        expect(door.history).toEqual([]);
        expect(door.send(['m1'], 'Sent', { by: 'u3' }).ok).toBe(true);
    });

    test('changes at a location and an opened file so far are only for someone who opens it', async () => {
        const door = moved();
        door.apply(change(door, { location: 'c1', steps: [{ op: 'update', o: 'Kvell_Teacher__c', id: 't1', fields: { Role__c: 'Lead' } }] }), { by: 'u3' });
        expect((await door.file.look('c1', '2026-12-01', { by: 'u3' })).entries).toHaveLength(1);
        expect((await door.file.look('c1', '2026-12-01', { by: 'u4' })).entries).toEqual([]);
        expect((await door.file.look(null, null)).now).toBe(door.now());
        await expect(door.file.look('c1', '2026-12-01')).rejects.toThrow('which admin');
    });

    test('a held ID number names its teacher only to someone who opens their location', () => {
        const door = moved();
        const add = (number) => door.apply(change(door, { location: 'c1', steps: [{ op: 'create', o: 'Kvell_Teacher__c', fields: { Name: 'Kai Example', Employee_Number__c: number } }] }), { by: 'u3' }).message;
        expect(['7', '8'].map(add)).toEqual(['Ana Example already has ID number 7.', 'Another teacher already has ID number 8.']);
    });
});

describe('a location added or removed, in a center moved over', () => {
    test('ACCESS-69 one added opens to whoever added it; one removed takes its part; a refusal puts all of it back', () => {
        const door = moved();
        const refusedLater = addLocation(door, { location: 'c1' });
        refusedLater.steps.push({ op: 'odd' });
        const before = clone(door.state().access);
        expect(door.apply(refusedLater, { by: 'u3' }).ok).toBe(false);
        expect(door.state().access).toEqual(before);
        const { c } = door.apply(addLocation(door, { location: 'c1' }), { by: 'u3' }).ids;
        const { parts, letIns, record } = door.state().access;
        expect(parts.at(-1)).toEqual({ Id: c, Under: null });
        expect(letIns.at(-1)).toEqual({ Id: expect.stringMatching(/^new-\d+$/), User: 'u3', Part: c, From: '2026-12-23', To: null });
        expect(record).toEqual([{ At: door.now(), By: 'u3', What: 'addedPart', Part: c, LetIn: letIns.at(-1).Id }]);
        const gone = door.apply(change(door, { location: c, steps: [{ op: 'removeLocation', o: 'Kvell_Center__c', id: c }] }), { by: 'u3' });
        expect(gone).toEqual({ ok: true, ids: {}, more: false });
        expect(door.state().access).toEqual({ ...before, record: [record[0], { At: door.now(), By: 'u3', What: 'removedPart', Part: c, Name: 'Birch', LetIns: [{ LetIn: letIns.at(-1).Id, User: 'u3', Part: c, From: '2026-12-23', To: null }] }] });
    });

    test('a new id passes over any the access records hold, as an Id or a Person', () => {
        const door = moved({ ...ACCESS, parts: [...ACCESS.parts, { Id: 'new-3' }], users: [...ACCESS.users, { Id: 'u9', Person: 'new-2' }] });
        door.apply(addLocation(door, { location: 'c1' }), { by: 'u3' });
        expect(door.state().access.letIns.at(-1).Id).toBe('new-4');
    });

    test('a list that isn\'t one, a part already there, and a part under it are refused', () => {
        const words = (access) => {
            const door = moved(access);
            const said = door.apply(addLocation(door, { location: 'c1' }), { by: 'u3' }).message;
            expect(door.state().access).toEqual(clone(access));
            return said;
        };
        const unreadable = "That didn't go through. Please reload the page and try again. Nothing was saved.";
        expect(words({ ...ACCESS, requests: 'odd' })).toBe(unreadable);
        expect(words({ ...ACCESS, parts: [...ACCESS.parts, { Id: 'new-1' }] })).toBe(unreadable);
        const door = moved({ ...ACCESS, parts: [...ACCESS.parts, { Id: 'x', Under: 'c2' }], letIns: [...ACCESS.letIns, { Id: 'l2', User: 'u4', Part: 'c1', From: '2026-12-01', To: null }] }, { records: { centers: RECORDS.centers } });
        expect(door.apply(change(door, { location: 'c2', steps: [{ op: 'removeLocation', o: 'Kvell_Center__c', id: 'c2' }] }), { by: 'u4' }).message).toBe('Another department is under this one. Move it first. Nothing was saved.');
        expect(door.records.centers).toHaveLength(2);
    });
});

describe('changes to access at the door', () => {
    const page = (door, by = 'u1') => clone(door.accessPage({ by }));

    test('a yes is saved only with what the request shows now, and gives what was asked', () => {
        const door = moved();
        const asked = door.changeAccess(letIn('u5'), { by: 'u3' });
        expect(asked).toEqual({ ok: true, alone: false, id: 'new-1' });
        const [request] = page(door).requests;
        expect(request).toMatchObject({ may: 'yes', shows: { opens: ['c1'], to: ['u5'], who: 'user', person: null, removedAt: null, users: null } });
        const yes = { do: 'decide', request: 'new-1', yes: true };
        for (const shows of [undefined, null, {}, { ...request.shows, opens: [] }, { ...request.shows, more: 1 }]) {
            expect(door.changeAccess({ ...yes, shows }, { by: 'u1' })).toEqual({ ok: false, kind: 'changed', why: 'shown', message: 'Something changed since you opened this. Please look at it again. Nothing was saved.' });
        }
        expect(page(door).requests).toHaveLength(1);
        const turned = Object.fromEntries(Object.entries(request.shows).reverse());
        const { id, ...saved } = door.changeAccess({ ...yes, shows: turned }, { by: 'u1' });
        expect(saved).toEqual({ ok: true, alone: false });
        expect(door.state().access.letIns.at(-1)).toEqual({ Id: id, User: 'u5', Part: 'c1', From: '2026-12-23', To: null });
    });

    test('ACCESS-60 a change that leaves one super admin waits for a yes to that', () => {
        const door = moved();
        expect(door.changeAccess({ do: 'remove', user: 'u2', sure: 'yes' }, { by: 'u1' })).toEqual({ ok: false, kind: 'warn', why: 'oneSuperAdmin', message: 'This leaves one super admin, who will decide alone. Nothing was saved.' });
        expect(door.state().access.record).toEqual([]);
        expect(door.changeAccess({ do: 'remove', user: 'u2', sure: true }, { by: 'u1' })).toEqual({ ok: true, alone: false, id: null });
    });

    test('someone turned off can be removed, and nobody else turned off is saved as removed', () => {
        const access = clone(ACCESS);
        delete access.users[3].Removed;
        const door = moved(access, { left: ['u3', 'u4'] });
        expect(door.changeAccess({ do: 'remove', user: 'u3' }, { by: 'u1' }).ok).toBe(true);
        const { users, positions } = door.state().access;
        expect(users[2]).toEqual({ ...ACCESS.users[2], Removed: true });
        expect(users[3]).toStrictEqual(access.users[3]);
        expect(positions[0].Holders).toEqual([]);
    });

    test('half a character anywhere in a change is refused, and a whole one isn\'t', () => {
        const add = (title) => ({ do: 'addPosition', part: 'c1', title });
        const door = moved();
        for (const odd of [add('Lead \ud800'), add('Lead \ufffd'), { ...add('Lead'), shows: [{ '\udc00': 1 }] }]) expect(door.changeAccess(odd, { by: 'u1' })).toMatchObject({ ok: false, why: 'unreadable' });
        expect(door.changeAccess(add('Lead \u{1f33b}'), { by: 'u1' })).toEqual({ ok: true, alone: false, id: 'new-4' });
    });

    test('ACCESS-57 ACCESS-58 someone in charge sees only what they may ask for, never the part above it', () => {
        const under = clone(ACCESS);
        under.parts = [{ Id: 'top', Name: 'Whole center', Under: null }, { Id: 'c1', Under: 'top' }, { Id: 'kids', Name: 'Kids', Under: 'c1' }, { Id: 'c2', Under: 'top' }];
        const door = moved(under);
        door.changeAccess(letIn('u5'), { by: 'u3' });
        const seen = page(door, 'u3');
        expect(Object.keys(seen).sort()).toEqual(['day', 'me', 'ok', 'openers', 'parts', 'people', 'positions', 'requests', 'zone']);
        // Whose clock its times are on, for the screen to say them by.
        expect([seen.zone, page(door, 'u1').zone]).toEqual([under.zone, under.zone]);
        expect(seen.parts).toEqual([{ Id: 'c1', Name: 'Maple' }, { Id: 'kids', Name: 'Kids', Under: 'c1' }]);
        expect(seen.requests).toEqual(door.state().access.requests);
        expect(door.accessPage({ by: 'u5' })).toEqual({ ok: false, kind: 'refused', message: "You can't change who has access. Please ask whoever is in charge." });
    });

    test('ACCESS-71 who opens a part is just whom a load opens it to, at the moment it is asked, and is no field of a super admin\'s', () => {
        const access = clone(ACCESS);
        access.positions[0].Holders.push({ User: 'u2', From: '2026-12-01', To: null });
        access.letIns.push({ Id: 'l2', User: 'u4', Part: 'c1', From: '2026-12-01', To: '2026-12-23' }, { Id: 'l3', User: 'u5', Part: 'c1', From: '2026-12-24', To: null }, { Id: 'l4', User: 'u3', Part: 'c1', From: '2026-12-01', To: null });
        const door = moved(access);
        const told = () => page(door, 'u3').openers;
        const loaded = () => Object.keys(USERS).filter((by) => door.load(null, null, null, null, { by }).locations.some((l) => l.id === 'c1'));
        expect(told()).toEqual([{ part: 'c1', people: [{ id: 'u2', how: 'inCharge' }, { id: 'u3', how: 'inCharge' }, { id: 'u4', how: 'letIn' }] }]);
        expect(loaded()).toEqual(['u2', 'u3', 'u4']);
        door.wait(24 * 3600000);
        expect(told()).toEqual([{ part: 'c1', people: [{ id: 'u2', how: 'inCharge' }, { id: 'u3', how: 'inCharge' }, { id: 'u5', how: 'letIn' }] }]);
        expect(loaded()).toEqual(['u2', 'u3', 'u5']);
        expect(door.changeAccess({ do: 'remove', user: 'u5' }, { by: 'u1' }).ok).toBe(true);
        expect(told()[0].people.map((p) => p.id)).toEqual(['u2', 'u3']);
        expect('openers' in page(door, 'u1')).toBe(false);
    });

    test('a load says what someone may see of People and access, only in a center moved over, and changes nothing else', () => {
        const may = (door, by) => door.load(null, null, null, null, { by }).peopleAndAccess;
        expect(['u1', 'u3', 'u4', 'u5'].map((by) => may(moved(), by))).toEqual(['all', 'ask', 'none', 'none']);
        expect('peopleAndAccess' in notMoved().load(null, null, null, null, { by: 'u5' })).toBe(false);
    });

    test('people of one name have the email each signs in with, where one is known, and nobody else has', () => {
        const users = { ...USERS, u4: 'Sam Example', u6: 'Sam Example' };
        const emails = { u1: 'dana@example.invalid', u3: 'sam@example.invalid', u4: 'sammy@example.invalid' };
        const given = page(moved(ACCESS, { users, emails }), 'u1').people.map((p) => [p.id, p.email]);
        expect(given).toEqual([['u1', undefined], ['u2', undefined], ['u3', 'sam@example.invalid'], ['u4', 'sammy@example.invalid'], ['u5', undefined], ['u6', undefined]]);
    });

    test('what is answered is a copy: altering it alters nothing kept', () => {
        const door = moved();
        const before = JSON.stringify(door.state().access);
        const got = door.accessPage({ by: 'u1' });
        got.users[0].Super = false;
        got.positions[0].Holders.length = 0;
        expect(JSON.stringify(door.state().access)).toBe(before);
    });
});

describe('ACCESS-70 erasing a person from People and access, in a center moved over', () => {
    const NOTHING = 'Nothing was erased.';
    const NOT_YET = `This person can't be erased yet. Their department has to make them inactive and clear what is still planned. ${NOTHING}`;
    /** Ana, inactive, in Maple, which Dana doesn't open; `more` of the records or the access records. */
    const withAna = ({ access = {}, ana = {}, ...records } = {}) => moved({ ...ACCESS, ...access }, { records: { ...RECORDS, messages: [], teachers: [{ ...RECORDS.teachers[0], Active__c: false, ...ana }, ...RECORDS.teachers.slice(1)], ...records } });
    const find = (door, name = 'Ana Example', number = undefined) => door.findToErase(name, number, { by: 'u1' });
    const eraseFound = (door, found, more = {}) => door.apply({ erase: found.id, name: 'Ana Example', seen: found.now, elsewhere: true, ...more }, { by: 'u1' });

    test('someone changed since they were found is not erased, and the answer names nobody and no time', () => {
        const door = withAna();
        const found = find(door);
        expect(door.apply({ label: 'Renamed', seen: door.now(), location: 'c1', steps: [{ op: 'update', o: 'Kvell_Teacher__c', id: 't1', fields: { Role__c: 'Float' } }] }, { by: 'u3' }).ok).toBe(true);
        const before = JSON.stringify([door.records, door.history, door.state().access]);
        expect(eraseFound(door, found)).toEqual({ ok: false, kind: 'changed', message: `Something about this person changed since you looked. Please find them again. ${NOTHING}` });
        expect(JSON.stringify([door.records, door.history, door.state().access])).toBe(before);
        expect(eraseFound(door, find(door)).ok).toBe(true);
    });

    test('the line in the department\'s history is as any erasure\'s, by the super admin, and `elsewhere` is only ever true', () => {
        const door = withAna();
        const found = find(door);
        expect(eraseFound(door, found, { elsewhere: 'true' }).message).toContain("You don't have access to Kvell");
        expect(eraseFound(door, found, { location: 'c2' }).ok).toBe(true); // a location sent along says nothing
        expect(door.history.at(-1)).toMatchObject({ label: "Erased a person's details", location: 'c1', byId: 'u1', group: 'erase', records: [{ id: 't1', name: 'Former teacher' }] });
        expect(door.records.teachers[0]).toMatchObject({ Name: 'Former teacher', Employee_Number__c: null, Email__c: null, Erased__c: true });
    });

    test('someone who says no location is found and refused, but at the only one there is', () => {
        expect(eraseFound(withAna({ ana: { Center__c: undefined } }), { id: 't1', now: new Date(AT).toISOString() })).toMatchObject({ kind: 'refused', message: NOT_YET });
        const one = moved(ACCESS, { records: { ...oneLocation, messages: [], teachers: [{ ...RECORDS.teachers[0], Active__c: false, Center__c: undefined }] } });
        expect(eraseFound(one, find(one)).ok).toBe(true);
    });

    test('ACCESS-65 a name an erasure leaves in text, since another there has it, is left in access too; and access that can\'t be read stays as it is', () => {
        const positions = [{ Id: 'h1', Part: 'c1', Title: 'Helps Ana Example', Holders: [] }, 'odd', { Id: 'h2', Title: 7 }];
        const door = withAna({ access: { positions }, teachers: [{ ...RECORDS.teachers[0], Active__c: false }, { Id: 't8', Name: 'ANA example', Center__c: 'c1', Active__c: true, Employee_Number__c: '8' }] });
        expect(find(door)).toEqual({ ok: true, now: expect.any(String), found: 'several' });
        const said = eraseFound(door, find(door, 'Ana Example', '7')).said;
        expect(said).toBe("Erased a person's details. Their name or some of their details may still be in other text there. Someone who opens that department can look.");
        expect(door.state().access.positions).toEqual(positions);
        const odd = withAna({ access: { positions, parts: 'odd', record: [null, { What: 'removedPart', Name: 'Ana Example', Positions: 'odd' }, { What: 'asked', Title: 'Ana Example' }] } });
        odd.state().access.users.forEach((u) => expect(u.Id).toBeTruthy());
        expect(eraseFound(odd, find(odd)).ok).toBe(true);
        expect(odd.state().access).toMatchObject({ parts: 'odd', positions: [{ Title: 'Helps Former teacher' }, 'odd', { Title: 7 }], record: [null, { Name: 'Former teacher', Positions: 'odd' }, { What: 'asked', Title: 'Ana Example' }] });
    });

    test('an erasure that fails leaves access as it was', () => {
        const door = withAna({ access: { positions: [{ Id: 'h1', Part: 'c1', Title: 'Ana Example', Holders: [] }] } });
        const found = find(door);
        const before = JSON.stringify(door.state().access);
        door.history.push = () => { throw new Error('odd'); };
        expect(() => eraseFound(door, found)).toThrow('odd');
        expect(JSON.stringify(door.state().access)).toBe(before);
    });

    test('through the host, finding throws a refusal and is never written after', async () => {
        const door = withAna();
        const host = (me) => kvellHost(door, { me });
        expect(await host('u1').call('KvellPeople.findToErase', { name: 'Ana Example', idNumber: '7' })).toMatchObject({ found: 'one', id: 't1', name: 'Ana Example' });
        await expect(host('u3').call('KvellPeople.findToErase', { name: 'Ana Example' })).rejects.toMatchObject({ body: { message: "Only a super admin can erase a person's details." } });
        expect(host('u1').changes('KvellPeople.findToErase')).toBe(false);
    });
});

describe('the host, over a center moved over', () => {
    const call = (door, me, name, params) => kvellHost(door, { me }).call(name, params);

    test('the page throws a refusal, a change answers one, and only the change is written after', async () => {
        const door = moved();
        expect(await call(door, 'u1', 'KvellPeople.page')).toMatchObject({ ok: true, me: 'u1' });
        await expect(call(door, 'u5', 'KvellPeople.page')).rejects.toMatchObject({ body: { message: expect.stringContaining("can't change who has access") } });
        expect(await call(door, 'u5', 'KvellPeople.change', { change: letIn('u4') })).toMatchObject({ ok: false, kind: 'refused', why: 'notAllowed' });
        const host = kvellHost(door, { me: 'u1' });
        // As the screens send it, in text.
        expect(await call(door, 'u5', 'KvellPeople.change', { change: JSON.stringify(letIn('u4')) })).toMatchObject({ ok: false, kind: 'refused', why: 'notAllowed' });
        expect(['KvellPeople.page', 'KvellPeople.change'].map(host.changes)).toEqual([false, true]);
        door.changeAccess = () => { throw new Error('odd'); };
        expect(await call(door, 'u1', 'KvellPeople.change', {})).toMatchObject({ ok: false, kind: 'problem', message: expect.stringMatching(/^Something went wrong, and nothing was saved\. .*For support: /) });
    });

    test('ACCESS-64 the entries before a place, and finishing, are a super admin\'s alone, and there is never anything to finish', async () => {
        const record = Array.from({ length: 502 }, (_, i) => ({ At: '2026-12-01T12:00:00.000Z', By: 'u1', What: 'addedPosition', Title: `T${i}` }));
        const door = moved({ ...ACCESS, record });
        const newest = await call(door, 'u1', 'KvellPeople.older', { before: null });
        expect([newest.ok, newest.from, newest.record.length, newest.record.at(-1).Title]).toEqual([true, 2, 500, 'T501']);
        expect(await call(door, 'u1', 'KvellPeople.older', { before: 2 })).toEqual({ ok: true, from: 0, record: record.slice(0, 2) });
        expect(await call(door, 'u1', 'KvellPeople.older', { before: 0 })).toEqual({ ok: true, from: null, record: [] });
        const before = JSON.stringify(door.state());
        expect(await call(door, 'u1', 'KvellPeople.finish', { user: 'u2' })).toEqual({ ok: true });
        expect(JSON.stringify(door.state())).toBe(before);
        for (const name of ['KvellPeople.older', 'KvellPeople.finish']) {
            await expect(call(door, 'u3', name)).rejects.toMatchObject({ body: { message: expect.stringContaining("can't change who has access") } });
            await expect(call(notMoved(), 'u1', name)).rejects.toMatchObject({ body: { message: "People and access isn't set up here." } });
        }
    });

    test('who can open a location is said to be elsewhere, whichever is asked for, and the history gives nothing to someone who opens none', async () => {
        const history = [{ id: 'e1', label: 'Old', area: 'Setup', at: '2026-12-23T15:00:00.000Z', location: null, records: [] }];
        const door = moved(ACCESS, { saved: { time: AT, access: clone(ACCESS), history } });
        for (const locationId of ['c1', 'nowhere']) await expect(call(door, 'u1', 'KvellAccess.whoCanOpen', { locationId })).rejects.toMatchObject({ body: { message: IN_PEOPLE } });
        expect((await call(door, 'u5', 'KvellController.loadHistory', { day: '2026-12-23' })).entries).toEqual([]);
        expect((await call(door, 'u5', 'KvellController.changesSince', { since: '2026-12-01T00:00:00Z' })).entries).toEqual([]);
        await expect(call(door, 'u5', 'KvellController.sendMessages', { messageIds: ['m1'] })).rejects.toMatchObject({ body: { message: expect.stringMatching(/^Nothing was sent/) } });
    });
});

describe('keeping it', () => {
    let folder;
    const stores = [];
    const open = () => {
        const store = openStore(path.join(folder, 'kvell.db'));
        stores.push(store);
        return store;
    };
    const { DatabaseSync } = require('node:sqlite');
    const look = (query) => {
        const db = new DatabaseSync(path.join(folder, 'kvell.db'));
        const rows = db.prepare(query).all();
        db.close();
        return rows;
    };
    const tables = () => look("SELECT name FROM sqlite_master WHERE type = 'table'").map((r) => r.name);
    beforeEach(() => (folder = fs.mkdtempSync(path.join(os.tmpdir(), 'kvell-access-'))));
    afterEach(() => {
        stores.splice(0).forEach((s) => s.close());
        fs.rmSync(folder, { recursive: true, force: true });
    });

    test('ACCESS-65 the access record is a row an entry, never written over by a change to access, and comes back whole', () => {
        const long = { At: 'x', What: 'asked', Note: 'n'.repeat(PIECE + 5) };
        const door = moved({ ...ACCESS, record: [long] });
        const store = open();
        store.read();
        store.write(door);
        const first = look('SELECT rowid, * FROM access');
        door.changeAccess(letIn('u5'), { by: 'u3' });
        store.write(door);
        const rows = look('SELECT rowid, * FROM access');
        expect(rows).toHaveLength(2);
        expect(rows[0]).toEqual(first[0]);
        expect(JSON.parse(look("SELECT value FROM kept WHERE key = 'state over'")[0].value).access.record).toEqual([]);
        const again = open();
        expect(again.read().state).toEqual(clone(door.state()));
        door.changeAccess({ do: 'withdraw', request: 'new-1' }, { by: 'u3' });
        again.write(door);
        expect(open().read().state.access.record).toEqual(clone(door.state().access.record));
    });

    test('an erasure takes a name out of the entries kept, each in its row, pieces and all, and leaves every other row', () => {
        const named = { At: 'x', By: 'u1', What: 'addedPosition', Position: 'h1', Part: 'c1', Title: 'Ana Example' };
        const long = { ...named, Title: `Ana Example ${'n'.repeat(PIECE)}` };
        const door = moved({ ...ACCESS, record: [named, { At: 'x', What: 'asked' }, long] }, { records: { ...RECORDS, messages: [], teachers: [{ ...RECORDS.teachers[0], Active__c: false }] } });
        const store = open();
        store.read();
        store.write(door);
        const first = look('SELECT * FROM access');
        const { now, id } = door.findToErase('Ana Example', null, { by: 'u1' });
        expect(door.apply({ erase: id, name: 'Ana Example', seen: now, elsewhere: true }, { by: 'u1' }).ok).toBe(true);
        const { state } = door;
        door.state = () => ({ ...state(), odd: 1n }); // can't be written, after the rows were
        expect(() => store.write(door)).toThrow();
        expect(look('SELECT * FROM access')).toEqual(first);
        door.state = state;
        store.write(door);
        const rows = look('SELECT * FROM access');
        expect(rows.map((r) => r.seq)).toEqual([1, 2, 3]);
        expect(rows[1]).toEqual(first[1]);
        expect(JSON.stringify([rows, look('SELECT * FROM pieces')])).not.toContain('Ana');
        expect(open().read().state.access).toEqual(clone(door.state().access));
        expect(door.state().access.record.map((e) => e.Title?.slice(0, 14))).toEqual(['Former teacher', undefined, 'Former teacher']);
    });

    test('a record that isn\'t a list, and access that isn\'t a record, are kept as they are', () => {
        for (const access of [null, 'odd', { ...ACCESS, record: 'odd' }, { zone: 'UTC' }]) {
            const store = open();
            store.read();
            store.write(moved(access));
            expect(open().read().state.access).toEqual(access);
        }
    });

    test('a state that holds its whole access record is read, and kept a row an entry from then on', () => {
        const record = [{ At: 'x', What: 'asked' }];
        const kept = new Map([['state', JSON.stringify({ time: AT, n: 0, access: { ...ACCESS, record } })]]);
        const rows = [];
        const sql = {
            all: (query, key) => (query.includes('FROM kept') ? (kept.has(key) ? [{ value: kept.get(key) }] : []) : query.includes('FROM access') ? rows : []),
            run: (query, ...values) => {
                if (query.startsWith('INSERT INTO kept')) kept.set(values[0], values[1]);
                if (query.startsWith('INSERT INTO access')) rows.push({ seq: values[0], data: values[1] });
            },
            transaction: (fn) => fn()
        };
        const keeper = keptIn(sql);
        const { state } = keeper.read();
        expect(state.access.record).toEqual(record);
        keeper.write(moved(ACCESS, { saved: state }));
        expect(rows.map((r) => JSON.parse(r.data))).toEqual(record);
        expect(keptIn(sql).read().state.access.record).toEqual(record);
    });

    test('a center not moved over keeps what it did, with no table for access', () => {
        const store = open();
        store.read();
        const door = notMoved();
        store.write(door);
        expect(tables().sort()).toEqual(['changes', 'kept', 'pieces', 'records']);
        expect(look("SELECT value FROM kept WHERE key = 'state'")[0].value).toBe(JSON.stringify(door.state()));
    });

    test('a state that lost who has access is never written over one that has it', () => {
        for (const read of [true, false]) {
            const store = open();
            store.read();
            store.write(moved(null));
            const later = open();
            if (read) later.read();
            const lost = notMoved();
            lost.records.centers[0].Name = 'Renamed';
            expect(() => later.write(lost)).toThrow('lost who has access');
            const kept = open().read();
            expect(kept.state.access).toBe(null);
            expect(kept.records.centers[0].Name).toBe('Maple');
        }
    });

    test('a change that could not be kept is kept whole by the next save', () => {
        const store = open();
        store.read();
        const door = moved();
        store.write(door);
        door.changeAccess(letIn('u5'), { by: 'u3' });
        const { state } = door;
        door.state = () => ({ ...state(), odd: 1n }); // can't be written, after the entry's row was
        expect(() => store.write(door)).toThrow();
        expect(look('SELECT * FROM access')).toEqual([]);
        door.state = state;
        store.write(door);
        expect(open().read().state.access).toEqual(clone(door.state().access));
    });
});
