// "Erase this person" through the frame (D282, D291): `canErase` reaches the screens with the records, and the card's
// erasure goes through the one save sequence to the door. Salesforce is the in-memory door; every name is invented.
import KvellSalesforceApp from 'c/kvellSalesforceApp';
import loadCenter from '@salesforce/apex/KvellController.loadCenter';
import applyChange from '@salesforce/apex/KvellController.applyChange';
import changesSince from '@salesforce/apex/KvellController.changesSince';
import { memoryDoor } from 'kvell-door/memoryDoor';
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
const settle = async (turns = 60) => {
    for (let i = 0; i < turns; i++) await flushTask();
};
// Dov Test left: inactive, his usual block taken off.
const records = () => {
    const data = smallCenter();
    return recordsOf({ ...data, center: { ...data.center, name: 'Birch Example', timeZone: 'America/New_York' }, teachers: data.teachers.map((t) => (t.id === 't-dov' ? { ...t, active: false } : t)), usualBlocks: data.usualBlocks.filter((b) => b.teacherId !== 't-dov') });
};
const wire = (door) => {
    loadCenter.mockImplementation(async ({ fromDate, toDate, locationId }) => door.load(fromDate, toDate, locationId));
    applyChange.mockImplementation(async ({ change }) => door.apply(change));
    changesSince.mockImplementation(async () => ({ now: door.now(), me: 'u1', entries: [] }));
};
beforeEach(() => {
    jest.spyOn(Date, 'now').mockReturnValue(NOW);
});
afterEach(() => {
    resetPage();
    jest.restoreAllMocks();
});
const app = (el) => el.shadowRoot.querySelector('c-kvell-app');

describe('ACCESS-52 TEACH-668 who may erase reaches the screens', () => {
    test('ACCESS-52 TEACH-668 the records carry canErase as the door answers it: yes for an overseer, no for anyone else', async () => {
        wire(memoryDoor(records(), { start: NOW, me: 'u1', users: { u1: 'Dana' } }));
        const el = mount('c-kvell-salesforce-app', KvellSalesforceApp, {});
        await settle();
        expect(app(el).data.canErase).toBe(true);
        resetPage();
        wire(memoryDoor(records(), { start: NOW, me: 'u1', users: { u1: 'Dana' }, overseers: [] }));
        const other = mount('c-kvell-salesforce-app', KvellSalesforceApp, {});
        await settle();
        expect(app(other).data.canErase).toBe(false);
    });
});

describe('TEACH-669 HIST-25 an erasure sent from the screens', () => {
    test('TEACH-669 HIST-25 goes to the door with the location, its answer comes back to its token, and the records read again show "Former teacher"', async () => {
        const door = memoryDoor(records(), { start: NOW, me: 'u1', users: { u1: 'Dana' } });
        wire(door);
        const el = mount('c-kvell-salesforce-app', KvellSalesforceApp, {});
        await settle();
        app(el).dispatchEvent(new CustomEvent('save', { detail: { change: { type: 'erase', teacherId: 't-dov', name: 'dov  test', token: 'erase-1' } } }));
        await settle();
        const sent = JSON.parse(applyChange.mock.calls.at(-1)[0].change);
        expect(sent).toEqual({ erase: 't-dov', name: 'dov  test', seen: expect.any(String), location: app(el).location, words: {} });
        expect(app(el).saved).toMatchObject({ token: 'erase-1', ok: true, said: "Erased a person's details." });
        expect(app(el).data.teachers.find((t) => t.id === 't-dov')).toMatchObject({ name: 'Former teacher', erased: true });
        expect(app(el).undoable).toBeNull();
    });

    test('TEACH-669 a refusal comes back in the door\'s words, with nothing erased', async () => {
        wire(memoryDoor(records(), { start: NOW, me: 'u1', users: { u1: 'Dana' } }));
        const el = mount('c-kvell-salesforce-app', KvellSalesforceApp, {});
        await settle();
        app(el).dispatchEvent(new CustomEvent('save', { detail: { change: { type: 'erase', teacherId: 't-ana', name: 'Ana Example', token: 'erase-2' } } }));
        await settle();
        expect(app(el).saved).toMatchObject({ token: 'erase-2', ok: false, error: 'Ana Example is still active. Make them inactive first. Nothing was erased.' });
        expect(app(el).data.teachers.find((t) => t.id === 't-ana').name).toBe('Ana Example');
    });
});
