// A person with a job at another location, through the frame (docs/engineering/access-taken.md): when they can't be here reaches the
// rules, the times a change marks are worked out again after it, or by whoever opens the location next, and a change at the other job
// arrives without a word. Salesforce is the in-memory door behind its host; every name is invented.
import KvellSalesforceApp from 'c/kvellSalesforceApp';
import loadCenter from '@salesforce/apex/KvellController.loadCenter';
import applyChange from '@salesforce/apex/KvellController.applyChange';
import changesSince from '@salesforce/apex/KvellController.changesSince';
import { memoryDoor } from 'kvell-door/memoryDoor';
import { kvellHost } from 'kvell-door/host';
import { recordsOf } from 'kvell-test/asRecords';
import { smallCenter } from 'kvell-test/testCenters';
import { flushTask, resetPage, mount } from 'kvell-test/testSupport';

jest.mock('@salesforce/apex/KvellController.loadCenter', () => ({ default: jest.fn() }), { virtual: true });
jest.mock('@salesforce/apex/KvellController.applyChange', () => ({ default: jest.fn() }), { virtual: true });
jest.mock('@salesforce/apex/KvellController.changesSince', () => ({ default: jest.fn() }), { virtual: true });
jest.mock('@salesforce/apex/KvellAccess.whoCanOpen', () => ({ default: jest.fn() }), { virtual: true });
jest.mock('@salesforce/apex/KvellController.loadHistory', () => ({ default: jest.fn() }), { virtual: true });
jest.mock('@salesforce/apex/KvellController.sendMessages', () => ({ default: jest.fn() }), { virtual: true });

const NOW = Date.UTC(2026, 11, 7, 14, 0);
const MONDAY = '2026-12-07';
const settle = async (turns = 60) => {
    for (let i = 0; i < turns; i++) await flushTask();
};
const app = (el) => el.shadowRoot.querySelector('c-kvell-app');
let door;
let here;

/** Ana Example works here (Lee opens it) and at the Summer Camp (Pat does), joined on December 1; the camp has her from 1 to 3 on weekdays. */
beforeEach(() => {
    jest.spyOn(Date, 'now').mockReturnValue(NOW);
    const data = smallCenter();
    const records = recordsOf({ ...data, center: { ...data.center, name: 'Kids Place', timeZone: 'America/New_York' } });
    here = records.centers[0].Id;
    for (const list of ['teachers', 'rooms', 'ageGroups', 'programs', 'specialDays']) for (const r of records[list] ?? []) r.Center__c = here;
    records.centers.push({ Id: 'camp', Name: 'Summer Camp', Time_Zone__c: 'America/New_York' });
    records.teachers.push({ Id: 'ana-2', Name: 'Ana Example', Center__c: 'camp', Active__c: true, Employee_Number__c: '1' });
    const letIn = (User, Part) => ({ Id: `${User}-in`, User, Part, From: '2026-12-01', To: null });
    const access = { zone: 'America/New_York', parts: [{ Id: 'top', Under: null, Name: 'Kids Center' }, { Id: here, Under: 'top' }, { Id: 'camp', Under: 'top' }], users: ['lee', 'pat'].map((Id) => ({ Id, Person: Id })), positions: [], letIns: [letIn('lee', here), letIn('pat', 'camp')], requests: [], record: [] };
    const job = (Job, Taken) => ({ Person: 'p1', Job, By: 'lee', At: '2026-12-01T15:00:00.000Z', Number: '1', Taken });
    const weekdays = (start, end) => ({ version: 1, stretches: [{ from: '2026-12-01', to: null, weeks: [[...Array(5).fill([{ start, end }]), [], []]] }], days: [] });
    const joined = [job('t-ana', weekdays('07:00', '15:00')), job('ana-2', weekdays('13:00', '15:00'))];
    door = memoryDoor(records, { start: NOW, me: null, users: { lee: 'Lee', pat: 'Pat' }, overseers: [], saved: { time: NOW, n: 0, touched: [], chosen: [], removed: [], idLast: 1, access, joined } });
    const host = kvellHost(door, { me: 'lee' });
    for (const [mock, name] of [[loadCenter, 'loadCenter'], [applyChange, 'applyChange'], [changesSince, 'changesSince']]) {
        mock.mockReset();
        mock.mockImplementation(async (params) => JSON.parse(JSON.stringify(await host.call(`KvellController.${name}`, params))));
    }
});
afterEach(() => {
    resetPage();
    jest.restoreAllMocks();
});
const open = async () => {
    const el = mount('c-kvell-salesforce-app', KvellSalesforceApp, {});
    await settle();
    return el;
};
const sent = () => applyChange.mock.calls.map(([{ change }]) => JSON.parse(change));
const save = async (el, change) => {
    app(el).dispatchEvent(new CustomEvent('save', { detail: { change } }));
    await settle();
};
const atCamp = (steps) => door.apply({ label: 'Marked out', area: 'Coverage', action: 'Added', seen: door.now(), location: 'camp', steps }, { by: 'pat' });
const out = [{ op: 'create', o: 'Kvell_Absence__c', ref: 'a', name: 'x', fields: { Teacher__c: 'ana-2', Date__c: MONDAY, Reason__c: 'Sick' } }];
const redo = (n) => door.state().joined[n].Redo;

test('DATA-75 DATA-76 when they can\'t be here goes to the rules with the records, and with nothing marked nothing is sent', async () => {
    const el = await open();
    expect(app(el).data.notHere).toContainEqual({ teacherId: 't-ana', date: MONDAY, start: '13:00', end: '15:00' });
    expect(applyChange).not.toHaveBeenCalled();
});

test('DATA-76 the browser that saved works out the times it marked, once, from the records read again, before any message is drafted', async () => {
    const el = await open();
    await save(el, { type: 'saveRecord', kind: 'teacher', record: { id: 't-ana', lastDay: null, inactiveFrom: '2026-12-14' } });
    const calls = sent();
    expect(calls.map((c) => ('taken' in c ? 'taken' : c.steps ? 'steps' : '?')).slice(0, 2)).toEqual(['steps', 'taken']);
    expect(calls.filter((c) => c.taken)).toHaveLength(1);
    expect(calls[1]).toEqual({ taken: [{ teacherId: 't-ana', version: 1, stretches: expect.any(Array), days: expect.any(Array) }], seen: expect.any(String), location: here });
    expect(redo(0)).toBeUndefined();
    expect(door.load('2026-12-14', '2026-12-18', 'camp', null, { by: 'pat' }).notHere).toBeUndefined(); // the job here has ended by then
});

test('DATA-76 times still marked, by a browser closed too soon, are worked out by whoever opens the location next', async () => {
    door.state().joined[0].Redo = MONDAY;
    await open();
    expect(sent()).toHaveLength(1);
    expect(sent()[0].taken[0].stretches[0].from).toBe(MONDAY);
    expect(redo(0)).toBeUndefined();
});

test('DATA-76 times that couldn\'t be kept are not said, nor sent again until the records are read again', async () => {
    door.state().joined[0].Redo = MONDAY;
    applyChange.mockRejectedValue(new Error('Failed to fetch'));
    const el = await open();
    expect(applyChange).toHaveBeenCalledTimes(1);
    expect(app(el).notice).toBeNull();
    expect(el.shadowRoot.querySelector('[role="alert"]')).toBeNull();
    expect(redo(0)).toBe(MONDAY);
});

test('DATA-79 DATA-80 a change at the other job arrives by the look every 20 seconds, with nothing said and no message drafted', async () => {
    const every = jest.spyOn(window, 'setInterval');
    const el = await open();
    const look = every.mock.calls.find((c) => c[1] === 20000)[0];
    expect(atCamp(out).ok).toBe(true);
    look();
    await settle();
    expect(app(el).data.notHere).toContainEqual({ teacherId: 't-ana', date: MONDAY, start: '00:00', end: '24:00' });
    expect(app(el).notice).toBeNull();
    expect(applyChange).not.toHaveBeenCalled();
    const loads = loadCenter.mock.calls.length;
    look();
    await settle();
    expect(loadCenter).toHaveBeenCalledTimes(loads);
});

test('DATA-79 a cover worked out before a change at the other job is refused once, and the same cover then saves', async () => {
    const el = await open();
    expect(atCamp(out).ok).toBe(true);
    const cover = { teacherId: 't-ana', roomId: door.records.rooms[0].Id, date: '2026-12-09', start: '16:00', end: '17:00' };
    await save(el, { type: 'addCover', cover, token: 'one' });
    expect(app(el).saved).toMatchObject({ token: 'one', ok: false, error: expect.stringContaining('The times Ana Example can be here changed since you opened it. Nothing was saved.') });
    expect(door.records.messages ?? []).toEqual([]);
    await save(el, { type: 'addCover', cover, token: 'two' });
    expect(app(el).saved).toMatchObject({ token: 'two', ok: true });
});

test('DATA-76 a cover far past the dates on screen is in the times worked out, so the other job is told of it', async () => {
    const day = '2027-03-09'; // three months on, a day she has no usual time here
    door.records.covers = [...(door.records.covers ?? []), { Id: 'far', Teacher__c: 't-ana', Room__c: door.records.rooms[0].Id, Date__c: day, Start_Time__c: '09:00:00.000Z', End_Time__c: '10:00:00.000Z' }];
    door.state().joined[0].Redo = MONDAY;
    const el = await open();
    expect(app(el).data.covers).toEqual([]);
    expect(redo(0)).toBeUndefined();
    expect(door.load(day, day, 'camp', null, { by: 'pat' }).notHere).toContainEqual({ teacherId: 'ana-2', date: day, start: '09:00', end: '10:00' });
});

test('DATA-76 the mark a load gives with someone\'s times goes back with them, so times of before a later change are known for old', async () => {
    door.state().joined[0].Redo = MONDAY;
    const through = loadCenter.getMockImplementation();
    loadCenter.mockImplementation(async (params) => {
        const answer = await through(params);
        for (const job of answer.redo?.jobs ?? []) job.mark = 7; // as Salesforce's door says it, alone
        return answer;
    });
    await open();
    expect(sent().map((c) => c.taken.map((t) => [t.teacherId, t.mark]))).toEqual([[['t-ana', 7]]]);
    expect(redo(0)).toBeUndefined();
});

test('DATA-76 one person whose times the door refuses doesn\'t hold up the others marked there', async () => {
    const { joined } = door.state();
    door.records.teachers.push({ Id: 'ben-2', Name: 'Ben Sample', Center__c: 'camp', Active__c: true, Employee_Number__c: '2' });
    joined.push({ ...joined[0], Person: 'p2', Job: 't-ben', Redo: MONDAY }, { ...joined[1], Person: 'p2', Job: 'ben-2' });
    joined[0].Redo = MONDAY;
    const through = applyChange.getMockImplementation();
    applyChange.mockImplementation((params) => {
        const { taken } = JSON.parse(params.change);
        return taken?.some((t) => t.teacherId === 't-ana') ? Promise.resolve({ ok: false, kind: 'refused', message: 'No.' }) : through(params);
    });
    await open();
    expect(sent().map((c) => c.taken.map((t) => t.teacherId))).toEqual([['t-ana', 't-ben'], ['t-ana'], ['t-ben']]);
    expect([redo(0), redo(2)]).toEqual([MONDAY, undefined]);
});

test('DATA-79 of two quick saves with a change at the other job between them, the second is refused once', async () => {
    const el = await open();
    const through = applyChange.getMockImplementation();
    applyChange.mockImplementationOnce(async (params) => {
        const answer = await through(params);
        expect(atCamp(out).ok).toBe(true);
        return answer;
    });
    const cover = (date, token) => ({ type: 'addCover', cover: { teacherId: 't-ana', roomId: door.records.rooms[0].Id, date, start: '16:00', end: '17:00' }, token });
    for (const change of [cover('2026-12-09', 'one'), cover('2026-12-10', 'two')]) app(el).dispatchEvent(new CustomEvent('save', { detail: { change } }));
    await settle(120);
    expect(app(el).saved).toMatchObject({ token: 'two', ok: false, error: expect.stringContaining('The times Ana Example can be here changed since you opened it.') });
    expect(door.records.covers.map((c) => c.Date__c)).toEqual(['2026-12-09']);
});

test('DATA-75 with all locations shown, each line counts someone who is at their other job as not there', async () => {
    const { records } = door;
    door.state().access.letIns.push({ Id: 'lee-camp', User: 'lee', Part: 'camp', From: '2026-12-01', To: null });
    const [center] = records.centers;
    Object.assign(records.centers[1], { ...center, Id: 'camp', Name: 'Summer Camp' });
    const mine = { 'r-pre': 'camp-room', pre: 'camp-pre', 't-dov': 'ana-2', [here]: 'camp' };
    const copied = (r) => Object.fromEntries(Object.entries({ ...r, Id: mine[r.Id] ?? `camp-${r.Id}` }).map(([k, v]) => [k, mine[v] ?? v]));
    const also = (list, isMine) => records[list].push(...records[list].filter(isMine).map(copied));
    also('rooms', (r) => r.Id === 'r-pre');
    also('ageGroups', (r) => r.Id === 'pre');
    also('roomAgeGroups', (r) => r.Room__c === 'r-pre');
    also('usualBlocks', (r) => r.Teacher__c === 't-dov');
    const cover = async () => {
        const el = await open();
        app(el).dispatchEvent(new CustomEvent('shown', { detail: { screen: 'locations' } }));
        await settle();
        return app(el).overview.find((l) => l.id === 'camp').counts.find((c) => c.key === 'cover');
    };
    expect((await cover()).some).toBe(true);
    resetPage();
    door.state().joined.length = 0; // and joined with nobody, she is there
    expect((await cover()).some).toBe(false);
});

test('SHOW-824 a cover refused because the times moved while it was planned says so, shows the new times and drafts nothing', async () => {
    const el = await open();
    expect(atCamp(out).ok).toBe(true);
    await save(el, { type: 'addCover', cover: { teacherId: 't-ana', roomId: door.records.rooms[0].Id, date: '2026-12-09', start: '16:00', end: '17:00' }, token: 'one' });
    const { ok, error } = app(el).saved;
    expect(ok).toBe(false);
    expect(error).toContain('The times Ana Example can be here changed since you opened it. Nothing was saved.');
    expect(error).not.toMatch(/camp|sick|out/i);
    expect(app(el).data.notHere).toContainEqual({ teacherId: 't-ana', date: MONDAY, start: '00:00', end: '24:00' });
    expect(app(el).data.covers).toEqual([]);
    expect(door.records.messages ?? []).toEqual([]);
});

test('SHOW-823 whose times may have changed reaches the screens only for someone who opens every department they work in', async () => {
    door.state().joined[1].Redo = MONDAY;
    applyChange.mockResolvedValue({ ok: false, kind: 'refused', message: 'No.' });
    expect(app(await open()).data.mayHaveChanged).toBeUndefined();
    resetPage();
    door.state().access.letIns.push({ Id: 'lee-camp', User: 'lee', Part: 'camp', From: '2026-12-01', To: null });
    expect(app(await open()).data.mayHaveChanged).toEqual(['t-ana']);
});
