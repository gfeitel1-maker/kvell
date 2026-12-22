// The Kvell file in Salesforce (docs/protocol/file.md): the frame saves and opens one, whatever is shown.
// Salesforce is the in-memory door over three invented locations.
import KvellSalesforceApp from 'c/kvellSalesforceApp';
import loadCenter from '@salesforce/apex/KvellController.loadCenter';
import applyChange from '@salesforce/apex/KvellController.applyChange';
import changesSince from '@salesforce/apex/KvellController.changesSince';
import readPart from '@salesforce/apex/KvellFile.readPart';
import soFar from '@salesforce/apex/KvellFile.soFar';
import { memoryDoor } from 'kvell-door/memoryDoor';
import { recordsOfLocations } from 'kvell-test/previewCenter';
import { exampleLocations } from 'kvell-test/centers/locations';
import { flushTask, resetPage, mount } from 'kvell-test/testSupport';

jest.mock('@salesforce/apex/KvellController.loadCenter', () => ({ default: jest.fn() }), { virtual: true });
jest.mock('@salesforce/apex/KvellController.applyChange', () => ({ default: jest.fn() }), { virtual: true });
jest.mock('@salesforce/apex/KvellController.changesSince', () => ({ default: jest.fn() }), { virtual: true });
jest.mock('@salesforce/apex/KvellAccess.whoCanOpen', () => ({ default: jest.fn() }), { virtual: true });
jest.mock('@salesforce/apex/KvellController.loadHistory', () => ({ default: jest.fn() }), { virtual: true });
jest.mock('@salesforce/apex/KvellController.sendMessages', () => ({ default: jest.fn() }), { virtual: true });
jest.mock('@salesforce/apex/KvellFile.readPart', () => ({ default: jest.fn() }), { virtual: true });
jest.mock('@salesforce/apex/KvellFile.soFar', () => ({ default: jest.fn() }), { virtual: true });

const NOW = Date.UTC(2026, 11, 7, 14, 0);
const settle = async (turns = 60) => {
    for (let i = 0; i < turns; i++) await flushTask();
};
let door;
beforeEach(() => {
    jest.spyOn(Date, 'now').mockReturnValue(NOW);
    jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    window.localStorage.clear();
    door = memoryDoor(recordsOfLocations(exampleLocations('2026-12-07')), { start: NOW, me: 'u1', users: { u1: 'Dana' } });
    loadCenter.mockImplementation(async ({ fromDate, toDate, locationId }) => door.load(fromDate, toDate, locationId));
    applyChange.mockImplementation(async ({ change }) => door.apply(change));
    changesSince.mockImplementation(async () => ({ now: door.now(), me: 'u1', entries: [] }));
    readPart.mockImplementation(async ({ locationId, kind, afterId }) => door.file.part(locationId, kind, afterId));
    soFar.mockImplementation(async ({ fileGroup }) => door.file.soFar(fileGroup));
});
afterEach(() => {
    resetPage();
    jest.restoreAllMocks();
    window.localStorage.clear();
});
const app = (el) => el.shadowRoot.querySelector('c-kvell-app');
const opened = async () => {
    const el = mount('c-kvell-salesforce-app', KvellSalesforceApp, {});
    await settle();
    return el;
};
// Opening a file beside the location it came from makes its teachers new ID numbers, and says so (FILE-21).
const renumbered = / is already held here, so /;
const ask = async (el, detail) => {
    app(el).dispatchEvent(new CustomEvent('kvellfile', { detail }));
    await settle();
};

describe('the Kvell file in Salesforce', () => {
    test('FILE-1 FILE-5 FILE-9 one is saved, opened as a new location in the list, and gone to', async () => {
        const el = await opened();
        await ask(el, { do: 'save', id: 'd'.repeat(32) });
        const { file } = app(el).fileWork;
        expect(file).toMatchObject({ location: 'Birch Example', savedAt: new Date(NOW).toISOString() });
        await ask(el, { do: 'open', file, name: 'Moved Example' });
        const work = app(el).fileWork;
        expect(work).toMatchObject({ did: 'open', name: 'Moved Example' });
        expect(work.report.problems.filter((p) => !renumbered.test(p))).toEqual([]);
        expect(app(el).locations.map((l) => l.name)).toContain('Moved Example');
        expect(app(el).data.center.name).toBe('Birch Example');
        await ask(el, { do: 'go', location: work.location });
        expect([app(el).data.center.name, app(el).fileWork]).toEqual(['Moved Example', null]);
        await ask(el, { do: 'open', file: { ...file, id: 'e'.repeat(32) }, name: 'Maple Example' });
        expect(app(el).fileWork.error).toBe('There is already a location called Maple Example.');
    });

    test('FILE-10 one opened from a file is removed, over as many calls as it takes, and another shown', async () => {
        const el = await opened();
        await ask(el, { do: 'save', id: 'd'.repeat(32) });
        await ask(el, { do: 'open', file: app(el).fileWork.file, name: 'Moved Example' });
        await ask(el, { do: 'go', location: app(el).fileWork.location });
        const tries = jest.fn();
        applyChange.mockImplementation(async ({ change }) => {
            tries(JSON.parse(change).steps[0].op);
            return tries.mock.calls.length < 3 ? { ok: true, ids: {}, more: true } : door.apply(change);
        });
        app(el).dispatchEvent(new CustomEvent('removelocation', { detail: { token: 'x' } }));
        await settle();
        expect(tries.mock.calls.map((c) => c[0])).toEqual(['removeLocation', 'removeLocation', 'removeLocation']);
        expect([door.records.centers.map((c) => c.Name).includes('Moved Example'), app(el).data.center.name]).toEqual([false, 'Birch Example']);
    });

    test('FILE-9 pressed twice while something is still saving, it is asked once', async () => {
        const el = await opened();
        await ask(el, { do: 'save', id: 'd'.repeat(32) });
        const { file } = app(el).fileWork;
        let answer;
        applyChange.mockImplementationOnce(({ change }) => new Promise((resolve) => (answer = () => resolve(door.apply(change)))));
        const room = app(el).data.rooms[0];
        app(el).dispatchEvent(new CustomEvent('save', { detail: { change: { type: 'saveRecord', kind: 'room', record: { id: room.id, childCount: 5 } } } }));
        await ask(el, { do: 'open', file, name: 'Moved Example' });
        await ask(el, { do: 'open', file, name: 'Moved Example' });
        answer();
        await settle();
        expect(door.records.centers.filter((c) => c.Name === 'Moved Example')).toHaveLength(1);
    });

    test('FILE-8 what is in already is read in pages', async () => {
        const el = await opened();
        await ask(el, { do: 'save', id: 'd'.repeat(32) });
        const { file } = app(el).fileWork;
        await ask(el, { do: 'open', file, name: 'Moved Example' });
        const all = await door.file.soFar(`file:${file.id}`);
        const refs = Object.entries(all.refs);
        soFar.mockImplementation(async ({ afterId }) => ({ ...all, refs: Object.fromEntries(afterId ? refs.slice(3) : refs.slice(0, 3)), next: afterId ? null : 'more' }));
        const rooms = door.records.rooms.length;
        await ask(el, { do: 'open', file, name: 'Moved Example' });
        expect([app(el).fileWork.report.problems.filter((p) => !renumbered.test(p)), door.records.rooms.length]).toEqual([[], rooms]);
        readPart.mockRejectedValue(new Error('Failed to fetch'));
        await ask(el, { do: 'save', id: 'f'.repeat(32) });
        expect(app(el).fileWork.error).toBe('The connection was lost. Please try again.');
    });

    test('FILE-9 one at a time, and a call that fails is said in words', async () => {
        const el = await opened();
        let fail;
        readPart.mockImplementation(() => new Promise((resolve, reject) => (fail = reject)));
        await ask(el, { do: 'save', id: 'd'.repeat(32) });
        const calls = readPart.mock.calls.length;
        await ask(el, { do: 'save', id: 'e'.repeat(32) });
        expect([app(el).fileWork.doing, readPart.mock.calls.length]).toEqual(['save', calls]);
        fail({ body: { message: 'No access.' } });
        await settle();
        expect(app(el).fileWork).toEqual({ did: 'save', error: 'No access.' });
    });
});
