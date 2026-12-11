/* global document */
// The same action through a screen and through the connector leaves the same changes at Kvell's
// door: the same change, history label and drafted messages (Shoresh review item 4). Both save
// through one module (kvellSave) but through different adapters (Aura, REST), so the doors' JSON is
// compared end to end, each over the same in-memory door. Every name here is invented.
import { createElement } from 'lwc';
import KvellSalesforceApp from 'c/kvellSalesforceApp';
import KvellLeave from 'c/kvellLeave';
import loadCenter from '@salesforce/apex/KvellController.loadCenter';
import applyChange from '@salesforce/apex/KvellController.applyChange';
import changesSince from '@salesforce/apex/KvellController.changesSince';
import { toCenterData } from 'c/kvellRecords';
import { KvellSession, windowAround } from '../session.js';
import { callTool, acceptChange } from '../tools.js';
import { memoryDoor } from 'kvell-test/memoryDoor';
import { fakeOrg, centerRecords, NOW, SEEN } from './fakeOrg';

jest.mock('@salesforce/apex/KvellController.loadCenter', () => ({ default: jest.fn() }), { virtual: true });
jest.mock('@salesforce/apex/KvellController.applyChange', () => ({ default: jest.fn() }), { virtual: true });
jest.mock('@salesforce/apex/KvellController.changesSince', () => ({ default: jest.fn() }), { virtual: true });
jest.mock('@salesforce/apex/KvellController.loadHistory', () => ({ default: jest.fn() }), { virtual: true });
jest.mock('@salesforce/apex/KvellController.sendMessages', () => ({ default: jest.fn() }), { virtual: true });

const settle = async () => {
    for (let i = 0; i < 12; i++) await new Promise((resolve) => setTimeout(resolve, 0));
};
const withoutGroup = ({ group, ...rest }) => (expect(group).toMatch(/^g\d+-\d+$/), rest);

/** The screens, with Salesforce stood in for by the in-memory door over the records the connector reads. */
async function screen(records) {
    const door = memoryDoor(records, { start: NOW, me: 'u1' });
    loadCenter.mockImplementation(async ({ fromDate, toDate }) => door.load(fromDate, toDate));
    changesSince.mockResolvedValue({ now: SEEN, me: 'u1', entries: [] });
    applyChange.mockImplementation(async ({ change }) => door.apply(change));
    const el = createElement('c-kvell-salesforce-app', { is: KvellSalesforceApp });
    document.body.appendChild(el);
    await settle();
    return {
        save: async (change) => {
            el.shadowRoot.querySelector('c-kvell-app').dispatchEvent(new CustomEvent('save', { detail: { change } }));
            await settle();
        },
        // The location each carries is the connector's own to name (API-26).
        doors: () => applyChange.mock.calls.map((c) => {
            const { location, ...change } = withoutGroup(JSON.parse(c[0].change));
            expect(location).toBe('c1');
            return change;
        })
    };
}

async function connector(records) {
    const org = fakeOrg(records);
    const session = new KvellSession(org.api, { now: () => NOW });
    return { call: (name, args) => callTool(session, name, args), doors: () => org.posts().map((b) => withoutGroup(b.change)), org };
}

beforeEach(() => {
    jest.spyOn(Date, 'now').mockReturnValue(NOW);
});
afterEach(() => {
    while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
    jest.restoreAllMocks();
    loadCenter.mockReset();
    applyChange.mockReset();
    changesSince.mockReset();
});

describe('API-8 an action through the connector leaves exactly what the same screen action leaves', () => {
    test('Assign cover, then Remove: the same changes, labels, times read and drafted messages at the door', async () => {
        const s = await screen(centerRecords());
        await s.save({ type: 'addCover', cover: { teacherId: 't-cara', roomId: 'r1', date: '2026-12-07', start: '13:00', end: '15:00' } });
        await s.save({ type: 'removeRecord', kind: 'cover', id: 'new-1' });
        const c = await connector(centerRecords());
        await c.call('assign_cover', { teacher: 'Cara Float', room: 'Toddlers 1', date: '2026-12-07', start: '13:00', end: '15:00' });
        await c.call('remove_cover', { teacher: 'Cara Float', room: 'Toddlers 1', date: '2026-12-07' });
        expect(s.doors()).toHaveLength(4);
        expect(c.doors()).toEqual(s.doors());
        expect(c.doors()[1].steps[0].fields.Body__c).toContain('Cara');
        expect(c.doors()[3].steps[0].fields.Status__c).toBe('Discarded');
    });

    test('Accept on Time off: the same absences and request, with the screen\'s reason and checks', async () => {
        const records = centerRecords();
        records.specialDays.push({ Id: 's1', Name: 'Closed', Date__c: '2026-12-16', Closed__c: true });
        records.absences.push({ Id: 'a-7', Teacher__c: 't-dov', Date__c: '2026-12-17' });
        records.requests.push({ Id: 'q-10', Teacher__c: 't-ben', Source__c: 'Paste', Kind__c: 'Other', Status__c: 'New', Start_Date__c: '2026-12-08', Start_Time__c: '09:00:00.000Z', End_Time__c: '11:00:00.000Z' });
        const range = windowAround('2026-12-07');
        const data = { ...toCenterData(records), range };
        for (const id of ['q-1', 'q-2', 'q-10']) {
            const el = createElement('c-kvell-leave', { is: KvellLeave });
            el.data = data;
            el.today = '2026-12-07';
            const sent = jest.fn();
            el.addEventListener('save', sent);
            document.body.appendChild(el);
            await settle();
            el.shadowRoot.querySelector(`.kv-row[data-id="${id}"]`).click();
            await settle();
            el.shadowRoot.querySelector('[data-action="accept"]').click();
            await settle();
            const fromScreen = sent.mock.calls.at(-1)[0].detail.change;
            const request = data.requests.find((r) => r.id === id);
            expect([id, acceptChange(data, request).change.changes]).toEqual([id, fromScreen.changes]);
            document.body.removeChild(el);
        }
    });
});
