import { createElement } from 'lwc';
import KvellSalesforceApp from 'c/kvellSalesforceApp';
import loadCenter from '@salesforce/apex/KvellController.loadCenter';
import addCover from '@salesforce/apex/KvellController.addCover';

jest.mock('@salesforce/apex/KvellController.loadCenter', () => ({ default: jest.fn() }), { virtual: true });
jest.mock('@salesforce/apex/KvellController.addCover', () => ({ default: jest.fn() }), { virtual: true });

// Made-up records, shaped as the Apex loader returns them.
const RECORDS = {
    centers: [{ Id: 'c1', Open_Time__c: '07:00:00.000Z', Close_Time__c: '18:00:00.000Z', Open_Weekdays__c: 'Monday;Tuesday;Wednesday;Thursday;Friday', Time_Zone__c: 'America/New_York' }],
    rooms: [{ Id: 'r1', Name: 'Toddlers 1', Active__c: true, Child_Count__c: 8 }],
    teachers: [{ Id: 't1', Name: 'Ana Example', Role__c: 'Lead', Active__c: true }]
};
const NOW = Date.UTC(2026, 11, 7, 15, 0); // a Monday afternoon in New York
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

function render() {
    const el = createElement('c-kvell-salesforce-app', { is: KvellSalesforceApp });
    document.body.appendChild(el);
    return el;
}
const app = (el) => el.shadowRoot.querySelector('c-kvell-app');

beforeEach(() => {
    jest.spyOn(Date, 'now').mockReturnValue(NOW);
    loadCenter.mockResolvedValue(RECORDS);
    addCover.mockResolvedValue('v1');
});

afterEach(() => {
    while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
    jest.restoreAllMocks();
    loadCenter.mockReset();
    addCover.mockReset();
});

describe('Kvell in Salesforce', () => {
    test("loads a week before to five weeks after today, as the rules input, on the center's today", async () => {
        const el = render();
        await flush();
        expect(loadCenter).toHaveBeenCalledWith({ fromDate: '2026-11-30', toDate: '2027-01-11' });
        expect(app(el).data.rooms[0]).toMatchObject({ id: 'r1', name: 'Toddlers 1' });
        expect(app(el).today).toBe('2026-12-07');
    });

    test('loads again only when a date outside what it holds is chosen', async () => {
        const el = render();
        await flush();
        app(el).dispatchEvent(new CustomEvent('needdata', { detail: { date: '2026-12-08' } }));
        await flush();
        expect(loadCenter).toHaveBeenCalledTimes(1);
        app(el).dispatchEvent(new CustomEvent('needdata', { detail: { date: '2027-02-01' } }));
        await flush();
        expect(loadCenter).toHaveBeenLastCalledWith({ fromDate: '2027-01-25', toDate: '2027-03-08' });
    });

    test('saves a chosen cover, then reloads so the grid shows it', async () => {
        const el = render();
        await flush();
        const cover = { teacherId: 't1', roomId: 'r1', date: '2026-12-07', start: '09:00', end: '10:00' };
        app(el).dispatchEvent(new CustomEvent('save', { detail: { change: { type: 'addCover', cover } } }));
        await flush();
        expect(addCover).toHaveBeenCalledWith({ teacherId: 't1', roomId: 'r1', coverDate: '2026-12-07', startTime: '09:00', endTime: '10:00' });
        expect(loadCenter).toHaveBeenCalledTimes(2);
        app(el).dispatchEvent(new CustomEvent('save', { detail: { change: { type: 'somethingElse' } } }));
        await flush();
        expect(addCover).toHaveBeenCalledTimes(1);
    });

    test('a refusal from Salesforce is shown in its own words', async () => {
        loadCenter.mockRejectedValueOnce({ body: { message: 'Choose a date range of up to two months.' } });
        const el = render();
        await flush();
        expect(el.shadowRoot.querySelector('[role="alert"]').textContent).toBe('Choose a date range of up to two months.');
        addCover.mockRejectedValueOnce(new Error('Insufficient access'));
        app(el).dispatchEvent(new CustomEvent('save', { detail: { change: { type: 'addCover', cover: {} } } }));
        await flush();
        expect(el.shadowRoot.querySelector('[role="alert"]').textContent).toBe('Insufficient access');
        addCover.mockRejectedValueOnce(undefined);
        app(el).dispatchEvent(new CustomEvent('save', { detail: { change: { type: 'addCover', cover: {} } } }));
        await flush();
        expect(el.shadowRoot.querySelector('[role="alert"]').textContent).toBe('Something went wrong. Please try again.');
    });
});
