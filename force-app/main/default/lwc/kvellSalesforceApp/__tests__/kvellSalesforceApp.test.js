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
const NOW = Date.UTC(2026, 11, 8, 3, 0); // Monday 10 PM in New York, already Tuesday in UTC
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
    test("ACT-1 ACT-3 loads a week before to five weeks after today, as the rules input, on the center's today", async () => {
        const el = render();
        await flush();
        // The first load centres on UTC's date (a day either way is inside the window); today is the center's.
        expect(loadCenter).toHaveBeenCalledWith({ fromDate: '2026-12-01', toDate: '2027-01-08' });
        expect(app(el).data.rooms[0]).toMatchObject({ id: 'r1', name: 'Toddlers 1' });
        expect(app(el).today).toBe('2026-12-07');
    });

    test('ACT-2 ACT-3 loads again only when a date outside what it holds is chosen', async () => {
        const el = render();
        await flush();
        app(el).dispatchEvent(new CustomEvent('needdata', { detail: { date: '2026-12-08' } }));
        await flush();
        expect(loadCenter).toHaveBeenCalledTimes(1);
        app(el).dispatchEvent(new CustomEvent('needdata', { detail: { date: '2027-02-01' } }));
        await flush();
        expect(loadCenter).toHaveBeenLastCalledWith({ fromDate: '2027-01-25', toDate: '2027-03-04' });
        // Late in a month the load starts on the 1st, so the home's month is whole; still under 62 days.
        app(el).dispatchEvent(new CustomEvent('needdata', { detail: { date: '2027-05-31' } }));
        await flush();
        expect(loadCenter).toHaveBeenLastCalledWith({ fromDate: '2027-05-01', toDate: '2027-07-01' });
    });

    test('ACT-6 ACT-8 saves a chosen cover, then reloads so the grid shows it', async () => {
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

    test('ACT-7 a refusal from Salesforce is shown in its own words', async () => {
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

describe('Kvell in Salesforce, the awkward moments', () => {
    test('the data says which dates it holds; a load already under way is not started twice', async () => {
        const el = render();
        await flush();
        expect(app(el).data.range).toEqual({ from: '2026-12-01', to: '2027-01-08' });
        let finish;
        loadCenter.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
        app(el).dispatchEvent(new CustomEvent('needdata', { detail: { date: '2027-02-01' } }));
        app(el).dispatchEvent(new CustomEvent('needdata', { detail: { date: '2027-02-02' } }));
        expect(loadCenter).toHaveBeenCalledTimes(2);
        finish(RECORDS);
        await flush();
        expect(app(el).data.range.from).toBe('2027-01-25');
    });

    test('ACT-4 a slow older load finishing last never replaces the newer one', async () => {
        const el = render();
        await flush();
        let finishOld;
        loadCenter.mockReturnValueOnce(new Promise((resolve) => (finishOld = resolve)));
        app(el).dispatchEvent(new CustomEvent('needdata', { detail: { date: '2027-02-01' } }));
        loadCenter.mockResolvedValueOnce({ ...RECORDS, rooms: [{ Id: 'r2', Name: 'Newer', Active__c: true, Child_Count__c: 4 }] });
        app(el).dispatchEvent(new CustomEvent('needdata', { detail: { date: '2027-06-01' } }));
        await flush();
        finishOld(RECORDS);
        await flush();
        expect(app(el).data.rooms[0].name).toBe('Newer');
        loadCenter.mockReturnValueOnce(new Promise((resolve, reject) => (finishOld = reject)));
        app(el).dispatchEvent(new CustomEvent('needdata', { detail: { date: '2027-09-01' } }));
        loadCenter.mockResolvedValueOnce(RECORDS);
        app(el).dispatchEvent(new CustomEvent('needdata', { detail: { date: '2028-01-01' } }));
        await flush();
        finishOld(new Error('late failure'));
        await flush();
        expect(el.shadowRoot.querySelector('[role="alert"]')).toBeNull();
    });

    test("a time zone that isn't real is shown, and today falls back to UTC's date", async () => {
        loadCenter.mockResolvedValue({ ...RECORDS, centers: [{ ...RECORDS.centers[0], Time_Zone__c: 'Eastern' }] });
        const el = render();
        await flush();
        expect(el.shadowRoot.querySelector('[role="alert"]').textContent).toContain('time zone "Eastern"');
        expect(app(el).today).toBe('2026-12-08');
    });

    test("ACT-7 a validation rule's or field's own words reach the admin", async () => {
        const el = render();
        await flush();
        const save = () => app(el).dispatchEvent(new CustomEvent('save', { detail: { change: { type: 'addCover', cover: {} } } }));
        addCover.mockRejectedValueOnce({ body: { pageErrors: [{ message: 'End Time must be after Start Time.' }] } });
        save();
        await flush();
        expect(el.shadowRoot.querySelector('[role="alert"]').textContent).toBe('End Time must be after Start Time.');
        addCover.mockRejectedValueOnce({ body: { fieldErrors: { Start_Time__c: [{ message: 'Use a 5-minute mark.' }] } } });
        save();
        await flush();
        expect(el.shadowRoot.querySelector('[role="alert"]').textContent).toBe('Use a 5-minute mark.');
        addCover.mockRejectedValueOnce({ body: { output: { errors: [{ message: 'Room is required.' }] } } });
        save();
        await flush();
        expect(el.shadowRoot.querySelector('[role="alert"]').textContent).toBe('Room is required.');
    });
});
