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
