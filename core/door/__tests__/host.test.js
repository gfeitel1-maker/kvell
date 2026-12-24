// Kvell on one computer answers the screens' calls as Salesforce's Apex answers them (docs/protocol/desktop.md).
import { kvellHost, deliverHere, midnightIn, NO_EMAIL, NOT_REPLACED, CODE_CHARACTERS, newCode, problemDetail, problemIn } from '../host.ts';
import { memoryDoor } from 'kvell-door/memoryDoor';
import { recordsOf } from 'kvell-test/asRecords';
import { smallCenter } from 'kvell-test/testCenters';
import { toCenterData } from 'c/kvellRecords';
import { windowAround } from 'c/coverageHeld';
import { planNotReturning } from 'c/kvellUsualSchedule';

const MESSAGES = [
    { id: 'm-mail', teacherId: 't-ana', date: '2026-12-07', subject: 'Monday', body: 'Text', status: 'draft', channel: 'email', kind: 'new' },
    { id: 'm-copy', teacherId: 't-ben', date: '2026-12-07', subject: 'Monday', body: 'Text', status: 'draft', channel: 'copy', kind: 'new' }
];

function setUp(data = smallCenter({ messages: MESSAGES })) {
    const door = memoryDoor(recordsOf(data), { me: 'u1', users: { u1: 'Dana' } });
    door.records.centers[0].Time_Zone__c = 'America/New_York';
    return { door, host: kvellHost(door, { me: 'u1' }), here: door.records.centers[0].Id };
}

const rename = (door, host, Name) => host.call('KvellController.applyChange', { change: { label: `Renamed to ${Name}`, area: 'Teachers', action: 'Changed', seen: door.now(), steps: [{ op: 'update', o: 'Kvell_Teacher__c', id: 't-ana', fields: { Name } }] } });

describe('Kvell here answers the screens as Salesforce does', () => {
    test('DESK-6 every call the Salesforce frame makes is answered here, and nothing else', () => {
        const { host } = setUp();
        expect(host.names.sort()).toEqual([
            'KvellAccess.whoCanOpen', 'KvellController.applyChange', 'KvellController.changesSince', 'KvellController.loadCenter',
            'KvellController.loadHistory', 'KvellController.sendMessages', 'KvellFile.readPart', 'KvellFile.soFar',
            'KvellFormLink.readLink', 'KvellFormLink.replaceLink', 'KvellMove.change', 'KvellMove.page',
            'KvellPeople.change', 'KvellPeople.findToErase', 'KvellPeople.finish', 'KvellPeople.older', 'KvellPeople.page'
        ]);
        const frame = require('../../../scripts/lib/sourceFiles').readSource(require('path').join(__dirname, '../../screens/lwc/kvellSalesforceApp/kvellSalesforceApp.ts'));
        const imported = [...frame.matchAll(/from '@salesforce\/apex\/(\w+\.\w+)'/g)].map((m) => m[1]).sort();
        // The page of a center's move comes to the screens with the last pull request of docs/engineering/access-move.md.
        expect(imported).toEqual(host.names.filter((n) => !n.startsWith('KvellMove.')).sort());
        expect(host.changes('KvellController.applyChange') && host.changes('KvellController.sendMessages') && !host.changes('KvellController.loadCenter')).toBe(true);
        return expect(host.call('Nothing.here')).rejects.toMatchObject({ body: { message: "That isn't something Kvell does." } });
    });

    test('FORM-28 where the form link isn\'t Kvell\'s to keep, reading it says where it is, and replacing it is refused in the same words', async () => {
        const { door, host, here } = setUp();
        expect(await host.call('KvellFormLink.readLink', { locationId: here })).toEqual({ location: here, state: 'elsewhere', link: null, message: 'There is no teacher form here.' });
        await expect(host.call('KvellFormLink.replaceLink', { locationId: here })).rejects.toMatchObject({ body: { message: 'There is no teacher form here.' } });
        await expect(host.call('KvellFormLink.readLink', { locationId: 'not-a-location' })).rejects.toMatchObject({ body: { message: expect.stringContaining("isn't available") } });
        const other = kvellHost(door, { me: 'u1', formLink: 'Said elsewhere.' });
        expect((await other.call('KvellFormLink.readLink', { locationId: here })).message).toBe('Said elsewhere.');
    });

    test('FORM-26 FORM-27 where Kvell keeps the key itself, reading and replacing answer the link, only for a location the admin can open', async () => {
        const { door, here } = setUp();
        const keys = {};
        let n = 0;
        let failing = false;
        const formLinks = {
            note: 'Let the address past Access.',
            read: (id) => (keys[id] ? `https://kvell.example/form/${keys[id]}` : null),
            replace: (id) => {
                if (failing) throw new Error('storage is full');
                keys[id] = `key-${++n}`;
                return `https://kvell.example/form/${keys[id]}`;
            }
        };
        const host = kvellHost(door, { me: 'u1', formLinks });
        expect(await host.call('KvellFormLink.readLink', { locationId: here })).toEqual({ location: here, state: 'none', link: null, message: null, note: 'Let the address past Access.' });
        expect(await host.call('KvellFormLink.replaceLink', { locationId: here })).toEqual({ location: here, state: 'set', link: 'https://kvell.example/form/key-1', message: null, note: 'Let the address past Access.' });
        expect((await host.call('KvellFormLink.readLink', { locationId: here })).link).toBe('https://kvell.example/form/key-1');
        // A replacing that fails changes nothing and is answered, not thrown, with the link as it still is.
        failing = true;
        expect(await host.call('KvellFormLink.replaceLink', { locationId: here })).toMatchObject({ state: 'set', link: 'https://kvell.example/form/key-1', message: NOT_REPLACED });
        // A location that isn't there, or one this admin can't open, is refused in the same words, and nothing is made.
        await expect(host.call('KvellFormLink.replaceLink', { locationId: 'not-a-location' })).rejects.toMatchObject({ body: { message: expect.stringContaining("isn't available") } });
        door.records.centers[0].Only_People_Chosen__c = true;
        const outsider = kvellHost(door, { me: 'u2', formLinks });
        failing = false;
        await expect(outsider.call('KvellFormLink.replaceLink', { locationId: here })).rejects.toMatchObject({ body: { message: expect.stringContaining("isn't available") } });
        await expect(outsider.call('KvellFormLink.readLink', { locationId: here })).rejects.toBeTruthy();
        // Naming no location, someone shut out of every one (or a Kvell with none) is refused too, never given
        // a link filed under no location.
        for (const name of ['KvellFormLink.replaceLink', 'KvellFormLink.readLink']) {
            await expect(outsider.call(name, {})).rejects.toMatchObject({ body: { message: expect.stringContaining("isn't available") } });
            await expect(outsider.call(name, { locationId: null })).rejects.toMatchObject({ body: { message: expect.stringContaining("isn't available") } });
        }
        expect(n).toBe(1);
        expect(Object.keys(keys)).toEqual([here]);
    });

    test('DESK-6 a change and the records come back in the door\'s shapes', async () => {
        const { door, host, here } = setUp();
        const loaded = await host.call('KvellController.loadCenter', { fromDate: '2026-12-07', toDate: '2026-12-07', locationId: here });
        expect(loaded).toMatchObject({ now: expect.any(String), location: here, records: expect.objectContaining({ teachers: expect.any(Array) }) });
        expect(await rename(door, host, 'Ana Renamed')).toMatchObject({ ok: true, entryId: expect.any(String) });
        expect(await host.call('KvellController.applyChange', { change: { label: 'x', seen: 'not a time', steps: [] } })).toMatchObject({ ok: false, kind: 'refused' });
        // Dates as Salesforce takes them: both, in order, at most two months apart.
        for (const [fromDate, toDate] of [[null, null], ['2026-12-08', '2026-12-07'], ['2026-12-01', '2027-02-02'], ['12/07', '12/08'], ['2026-02-28', '2026-02-30']]) {
            await expect(host.call('KvellController.loadCenter', { fromDate, toDate, locationId: here })).rejects.toMatchObject({ body: { message: 'Choose a date range of up to two months.' } });
        }
        expect((await host.call('KvellController.loadCenter', { fromDate: '2026-12-01', toDate: '2027-02-01', locationId: here })).location).toBe(here);
    });

    test('DESK-6 changes since a time: none without one, newest first, at most 50, from the whole second', async () => {
        const { door, host, here } = setUp();
        expect(await host.call('KvellController.changesSince', { since: null, locationId: here })).toEqual({ now: door.now(), me: 'u1', entries: [] });
        // On a computer with a clock: the time now, not the time of the last change.
        let clock = Date.UTC(2026, 11, 11, 15);
        const timed = memoryDoor(recordsOf(smallCenter()), { me: 'u1', clock: () => clock, start: clock });
        clock += 3600000;
        expect((await kvellHost(timed, { me: 'u1' }).call('KvellController.changesSince', { since: null, locationId: null })).now).toBe('2026-12-11T16:00:00.000Z');
        const since = door.now();
        for (let i = 0; i < 52; i++) await rename(door, host, `Ana ${i}`);
        const { entries, me } = await host.call('KvellController.changesSince', { since: new Date(Date.parse(since) + 400).toISOString(), locationId: here });
        expect(me).toBe('u1');
        expect(entries).toHaveLength(50);
        expect(entries[0]).toEqual({ id: expect.any(String), label: 'Renamed to Ana 51', area: 'Teachers', action: 'Changed', at: expect.any(String), byId: 'u1', by: 'Dana', byName: 'Dana' });
        await expect(host.call('KvellController.changesSince', { since: 'soon', locationId: here })).rejects.toMatchObject({ body: { message: "Kvell couldn't read that time." } });
        await expect(host.call('KvellController.changesSince', { since, locationId: 'gone' })).rejects.toMatchObject({ body: { message: "That location isn't available. Please reload the page." } });
    });

    test('DESK-6 a day\'s history is that day in the center\'s own time zone, with what was undone', async () => {
        const { door, host, here } = setUp();
        const day = door.now().slice(0, 10);
        const first = await rename(door, host, 'Ana One');
        await rename(door, host, 'Ana Two');
        await host.call('KvellController.applyChange', { change: { undo: (await rename(door, host, 'Ana Three')).entryId } });
        const { entries, more, me } = await host.call('KvellController.loadHistory', { day, area: 'Teachers', locationId: here });
        expect([more, me]).toEqual([false, 'u1']);
        expect(entries.map((e) => [e.label, e.undone, e.isUndo])).toEqual([
            ['Undid: renamed to Ana Three', false, true], ['Renamed to Ana Three', true, false], ['Renamed to Ana Two', false, false], ['Renamed to Ana One', false, false]
        ]);
        expect(entries.at(-1).id).toBe(first.entryId);
        expect((await host.call('KvellController.loadHistory', { day, area: 'Rooms', locationId: here })).entries).toEqual([]);
        const next = new Date(Date.parse(`${day}T00:00:00Z`) + 86400000).toISOString().slice(0, 10);
        expect((await host.call('KvellController.loadHistory', { day: next, area: '', locationId: here })).entries).toEqual([]);
        await expect(host.call('KvellController.loadHistory', { day: '12/07', area: '', locationId: here })).rejects.toMatchObject({ body: { message: 'Choose a day.' } });
        await expect(host.call('KvellController.loadHistory', { day, area: 'Payroll', locationId: here })).rejects.toMatchObject({ body: { message: 'Choose what to show.' } });
    });

    test('DESK-6 a center with no time zone set has its days in this computer\'s own', async () => {
        const { door, host, here } = setUp();
        door.records.centers[0].Time_Zone__c = null;
        await rename(door, host, 'Ana Here');
        const at = new Date(door.history.at(-1).at);
        const day = new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit' }).format(at);
        expect((await host.call('KvellController.loadHistory', { day, area: '', locationId: here })).entries.map((e) => e.label)).toEqual(['Renamed to Ana Here']);
    });

    test('DESK-6 midnight is the center\'s own, summer or winter', () => {
        expect(new Date(midnightIn('America/New_York', '2026-12-07')).toISOString()).toBe('2026-12-07T05:00:00.000Z');
        expect(new Date(midnightIn('America/New_York', '2026-07-07')).toISOString()).toBe('2026-07-07T04:00:00.000Z');
        expect(new Date(midnightIn('Asia/Jerusalem', '2026-12-07')).toISOString()).toBe('2026-12-06T22:00:00.000Z');
    });

    test('DESK-6 who can open a location, a file\'s parts and how far an opening got, as Salesforce answers them', async () => {
        const { door, host, here } = setUp();
        expect(await host.call('KvellAccess.whoCanOpen', { locationId: here })).toEqual(door.whoCanOpen(here));
        await expect(host.call('KvellAccess.whoCanOpen', { locationId: 'gone' })).rejects.toMatchObject({ body: { message: "That location isn't available. Please reload the page." } });
        const part = await host.call('KvellFile.readPart', { locationId: here, kind: 'teachers', afterId: null });
        expect(part.records.map((t) => t.Name)).toEqual(expect.arrayContaining(['Ana Example', 'Ben Sample']));
        expect(await host.call('KvellFile.readPart', { locationId: here, kind: 'teachers', afterId: part.records.at(-1).Id })).toEqual({ records: [], more: false });
        expect(await host.call('KvellFile.soFar', { fileGroup: 'file:none', afterId: null })).toBeNull();
    });

    test('DESK-5 no email is sent from here: an email fails saying how to send it; a copied one is sent', async () => {
        expect(deliverHere({ Channel__c: 'Email' })).toEqual({ status: 'Failed', result: NO_EMAIL });
        expect(NO_EMAIL).toMatch(/choose Copy/);
        const { door, host } = setUp();
        const [mail, copy] = ['Ana Example', 'Ben Sample'].map((name) => door.records.messages.find((m) => door.records.teachers.find((t) => t.Id === m.Teacher__c)?.Name === name).Id);
        const sent = await host.call('KvellController.sendMessages', { messageIds: [mail, copy], label: 'Sent 2 messages' });
        expect(sent.map((m) => [m.Id, m.Status__c])).toEqual([[mail, 'Failed'], [copy, 'Sent']]);
        expect(sent[0].Result__c).toBe(NO_EMAIL);
        // Asked again: only the failed one is tried, and only it comes back, as Salesforce answers.
        expect((await host.call('KvellController.sendMessages', { messageIds: [mail, copy], label: 'Sent 1 message' })).map((m) => m.Id)).toEqual([mail]);
        await expect(host.call('KvellController.sendMessages', { messageIds: [], label: 'x' })).rejects.toMatchObject({ body: { message: 'Choose a message to send.' } });
        await expect(host.call('KvellController.sendMessages', { messageIds: ['gone'], label: 'x' })).rejects.toMatchObject({ body: { message: expect.stringMatching(/^Nothing was sent/) } });
    });
});

describe('DATA-43 a new school year prepared months ahead is held after any reload', () => {
    // Today is Thursday 10 June 2027; the new school year starts Wednesday 1 September 2027.
    const TODAY = '2027-06-10';
    const FIRST = '2027-09-01';

    test('DATA-43 a load around today brings usual blocks starting on the first day, and with the first day the covers in its first month only, not far absences; SETUP-110 can then end them', async () => {
        const data = smallCenter();
        data.usualBlocks = [
            { ...data.usualBlocks[0], effectiveUntil: '2027-08-31' },
            { id: 'b1-new', teacherId: 't-ana', kind: 'room', roomId: 'r-pre', weekday: 1, start: '08:00', end: '16:00', effectiveFrom: FIRST },
            ...data.usualBlocks.slice(1)
        ];
        data.covers = [
            { id: 'c-may', teacherId: 't-ana', roomId: 'r-tod', date: '2027-05-03', start: '08:00', end: '09:00' },
            { id: 'c-sep', teacherId: 't-ana', roomId: 'r-tod', date: '2027-09-03', start: '08:00', end: '09:00' },
            { id: 'c-oct', teacherId: 't-ana', roomId: 'r-pre', date: '2027-10-04', start: '08:00', end: '09:00' }
        ];
        data.absences = [{ id: 'a-sep', teacherId: 't-ben', date: '2027-09-03', start: '07:00', end: '18:00' }];
        const { host, here } = setUp(data);
        const { from, to } = windowAround(TODAY);
        // With no new school year held, only the window's covers (none here).
        const plain = toCenterData((await host.call('KvellController.loadCenter', { fromDate: from, toDate: to, locationId: here })).records);
        expect(plain.covers).toEqual([]);
        const loaded = await host.call('KvellController.loadCenter', { fromDate: from, toDate: to, locationId: here, firstDay: FIRST });
        const held = toCenterData(loaded.records);
        expect(held.usualBlocks.map((b) => b.id).sort()).toEqual(['b1', 'b1-new', 'b2', 'b3', 'b4']);
        // Sep 1 to Oct 2: bounded both ways (October 4 is past it, May 3 before the window).
        expect(held.covers.map((c) => c.id)).toEqual(['c-sep']);
        expect(held.absences).toEqual([]);
        // So who isn't returning, chosen in June for September, ends their far block and names their covers.
        const plan = planNotReturning(held, TODAY, FIRST, ['t-ana']);
        expect(plan.change.changes.map((c) => c.type === 'removeRecord' ? ['remove', c.id] : [c.record.id, c.record.effectiveUntil ?? c.record.inactiveFrom])).toEqual([
            ['remove', 'b1-new'],
            ['t-ana', FIRST]
        ]);
        expect([plan.covers, plan.coversTo]).toEqual([[{ teacherId: 't-ana', count: 1 }], '2027-10-02']);
    });
});

describe('HIST-10 D233 a problem Kvell can\'t explain is said as Salesforce says it, with a support code', () => {
    const CODE = new RegExp(`^[${CODE_CHARACTERS}]{3}-[${CODE_CHARACTERS}]{3}$`);

    test('HIST-10 a code is six characters none can be mistaken for another, from the random given', () => {
        expect(CODE_CHARACTERS).toBe('34679ACDEFGHJKMNPQRTUVWXY');
        expect(newCode(() => [0, 1, 2, 22, 23, 24])).toBe('346-WXY');
        for (let i = 0; i < 50; i++) expect(newCode()).toMatch(CODE);
    });

    test('HIST-10 a change that meets one is a problem ending in its code, taken back whole; any other call throws it; what is kept is fixed words', async () => {
        const { door, here } = setUp();
        const kept = [];
        const host = kvellHost(door, { me: 'u1', keep: (p) => kept.push(p) });
        const before = JSON.stringify([door.records, door.history]);
        const apply = door.apply;
        door.apply = () => {
            throw new TypeError('Ana Example\'s secret note');
        };
        const answer = await host.call('KvellController.applyChange', { change: { label: 'Renamed', seen: door.now(), steps: [] } });
        door.apply = apply;
        expect(answer).toEqual({ ok: false, kind: 'problem', message: expect.stringMatching(/^Something went wrong, and nothing was saved\. Please try again\. For support: ...-...\.$/) });
        expect(JSON.stringify([door.records, door.history])).toBe(before);
        const code = /For support: (.{7})\.$/.exec(answer.message)[1];
        expect(code).toMatch(CODE);
        expect(kept).toEqual([{ code, at: expect.any(String), by: 'u1', doing: 'KvellController.applyChange', detail: expect.stringMatching(/^TypeError at host\.test\.js:\d+:\d+$/) }]);
        expect(JSON.stringify(kept)).not.toMatch(/Ana|secret/);

        const load = door.load;
        door.load = () => {
            throw new Error('boom');
        };
        await expect(host.call('KvellController.loadCenter', { fromDate: '2026-12-07', toDate: '2026-12-11', locationId: here })).rejects.toMatchObject({ body: { message: expect.stringMatching(/^Something went wrong, and nothing was changed\. Please try again\. For support: ...-...\.$/) } });
        door.load = load;
        // A refusal is said as it is, never with a code.
        await expect(host.call('KvellController.loadHistory', { day: 'soon' })).rejects.toMatchObject({ body: { message: 'Choose a day.' } });
        expect(kept).toHaveLength(2);
    });

    test('HIST-10 the code is said even when it couldn\'t be kept, and only the kind and a file and line of Kvell\'s are kept', async () => {
        const { door } = setUp();
        const host = kvellHost(door, { me: 'u1', keep: () => { throw new Error('full'); } });
        door.apply = () => {
            throw new Error('x');
        };
        expect((await host.call('KvellController.applyChange', { change: {} })).message).toMatch(/For support: ...-...\.$/);
        const odd = Object.assign(new Error('see a.js:1:2'), { name: 'Not a <name>', stack: 'Error: typed a.js:1:2\n    at go (/x/y/memoryDoor.js:12:5)' });
        expect(problemDetail(odd)).toBe('Error at memoryDoor.js:12:5');
        // Run straight from its TypeScript, as Node does, Kvell's own frames are in .ts files.
        expect(problemDetail(Object.assign(new Error('x'), { stack: 'Error: x\n    at go (file:///x/y/host.ts:12:5)' }))).toBe('Error at host.ts:12:5');
        expect(problemDetail('nothing')).toBe('Error');
    });

    test('HIST-10 a message holding what looks like a stack frame adds nothing to what is kept', () => {
        const sly = new Error('typed\n    at evil.js:1:1');
        expect(problemDetail(sly)).toMatch(/^Error at host\.test\.js:\d+:\d+$/);
        const lonely = Object.assign(new Error('x'), { stack: 'Error: x\n    at evil.js:1:1' });
        lonely.message = 'changed\n    at evil.js:1:1'; // a message the stack never held, with a line break
        expect(problemDetail(lonely)).toBe('Error');
        expect(problemDetail(Object.assign(new Error('only this'), { stack: 'Error: only this' }))).toBe('Error');
    });

    test('HIST-10 what the problem was doing is kept only as Class.method, else "unknown"', () => {
        const doing = (name) => {
            const kept = [];
            problemIn(name, new Error('x'), { keep: (p) => kept.push(p) });
            return kept[0].doing;
        };
        expect(doing('KvellController.applyChange')).toBe('KvellController.applyChange');
        for (const odd of ['Ana Example\'s note', 'KvellController.applyChange\n at x', 'a.b.c', 'x', '', 12, null, undefined, 'A.b '.repeat(2)]) expect(doing(odd)).toBe('unknown');
    });
});
