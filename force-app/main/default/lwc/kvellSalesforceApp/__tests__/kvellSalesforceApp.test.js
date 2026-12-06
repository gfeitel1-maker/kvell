import { createElement } from 'lwc';
import KvellSalesforceApp from 'c/kvellSalesforceApp';
import loadCenter from '@salesforce/apex/KvellController.loadCenter';
import addCover from '@salesforce/apex/KvellController.addCover';
import sendMessages from '@salesforce/apex/KvellController.sendMessages';
import { createRecord, updateRecord, deleteRecord } from 'lightning/uiRecordApi';

jest.mock('@salesforce/apex/KvellController.loadCenter', () => ({ default: jest.fn() }), { virtual: true });
jest.mock('@salesforce/apex/KvellController.addCover', () => ({ default: jest.fn() }), { virtual: true });
jest.mock('@salesforce/apex/KvellController.sendMessages', () => ({ default: jest.fn() }), { virtual: true });
jest.mock('lightning/uiRecordApi', () => ({ createRecord: jest.fn(), updateRecord: jest.fn(), deleteRecord: jest.fn() }), { virtual: true });

// The record service's real refusal: a generic wrapper in `message`, the rule's own words in `output`.
const WRAPPER = 'An error occurred while trying to update the record. Please try again.';
const refusal = (output) => ({ body: { message: WRAPPER, statusCode: 400, output: { errors: [], fieldErrors: {}, ...output } } });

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
    createRecord.mockImplementation(({ apiName }) => Promise.resolve({ id: `new-${apiName}` }));
    updateRecord.mockResolvedValue({});
    deleteRecord.mockResolvedValue();
});

afterEach(() => {
    while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
    jest.restoreAllMocks();
    loadCenter.mockReset();
    addCover.mockReset();
    sendMessages.mockReset();
    createRecord.mockReset();
    updateRecord.mockReset();
    deleteRecord.mockReset();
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

    test("ACT-1 on a month's last evening, when UTC is already on the 1st, the center's whole month is loaded too", async () => {
        Date.now.mockReturnValue(Date.UTC(2026, 11, 1, 1, 0)); // Monday 30 November, 8 PM in New York
        const el = render();
        await flush();
        expect(loadCenter.mock.calls.map((c) => c[0])).toEqual([
            { fromDate: '2026-11-24', toDate: '2027-01-01' },
            { fromDate: '2026-11-01', toDate: '2026-12-31' }
        ]);
        expect(app(el).today).toBe('2026-11-30');
        expect(app(el).data.range).toEqual({ from: '2026-11-01', to: '2026-12-31' });
    });

    test("ACT-1 a screen's own dates asked for during the first load are kept, not replaced by today's month", async () => {
        Date.now.mockReturnValue(Date.UTC(2026, 11, 1, 1, 0));
        let finishFirst;
        loadCenter.mockReturnValueOnce(new Promise((resolve) => (finishFirst = resolve)));
        const el = render();
        app(el).dispatchEvent(new CustomEvent('needdata', { detail: { date: '2027-02-01' } }));
        await flush();
        finishFirst(RECORDS);
        await flush();
        expect(loadCenter).toHaveBeenCalledTimes(2);
        expect(app(el).data.range).toEqual({ from: '2027-01-25', to: '2027-03-04' });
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

    test('ACT-17 after midnight, today moves on when a screen is chosen or asks for records, loading what it needs', async () => {
        const el = render();
        await flush();
        expect(app(el).today).toBe('2026-12-07');
        expect(loadCenter).toHaveBeenCalledTimes(1);
        // Nothing changes while it is still the same day.
        app(el).dispatchEvent(new CustomEvent('shown', { detail: { screen: 'home' } }));
        await flush();
        expect(app(el).today).toBe('2026-12-07');
        // 1 AM Tuesday in New York: choosing a screen moves today on; its month and 31 days after are held.
        Date.now.mockReturnValue(Date.UTC(2026, 11, 8, 6, 0));
        app(el).dispatchEvent(new CustomEvent('shown', { detail: { screen: 'calendar' } }));
        await flush();
        expect(app(el).today).toBe('2026-12-08');
        expect(loadCenter).toHaveBeenCalledTimes(1);
        // 1 AM Wednesday: a screen asking for records moves today on, and the 31st day after it isn't held yet.
        Date.now.mockReturnValue(Date.UTC(2026, 11, 9, 6, 0));
        app(el).dispatchEvent(new CustomEvent('needdata', { detail: { date: '2026-12-10' } }));
        await flush();
        expect(app(el).today).toBe('2026-12-09');
        expect(loadCenter).toHaveBeenCalledTimes(2);
        expect(loadCenter).toHaveBeenLastCalledWith({ fromDate: '2026-12-01', toDate: '2027-01-09' });
    });

    test('ACT-17 SHOW-16 left open on the home overnight, Grid the next morning opens the new today', async () => {
        const el = render();
        await flush();
        expect(app(el).today).toBe('2026-12-07');
        // 7 AM Tuesday in New York: the admin chooses Grid from the list of screens.
        Date.now.mockReturnValue(Date.UTC(2026, 11, 8, 12, 0));
        app(el).shadowRoot.querySelector('c-kvell-nav').dispatchEvent(new CustomEvent('navigate', { detail: { screen: 'day' } }));
        await flush();
        expect(app(el).today).toBe('2026-12-08');
        expect(app(el).shadowRoot.querySelector('.date').textContent).toBe('Tuesday, December 8, 2026');
        expect(app(el).shadowRoot.querySelector('c-kvell-daily-view').plan.date).toBe('2026-12-08');
    });

    test("ACT-17 with a time zone that isn't real, today still moves on (by UTC) and the warning isn't said twice", async () => {
        loadCenter.mockResolvedValue({ ...RECORDS, centers: [{ ...RECORDS.centers[0], Time_Zone__c: 'Eastern' }] });
        const el = render();
        await flush();
        expect(app(el).today).toBe('2026-12-08');
        Date.now.mockReturnValue(Date.UTC(2026, 11, 9, 1, 0));
        app(el).dispatchEvent(new CustomEvent('shown', { detail: { screen: 'home' } }));
        await flush();
        expect(app(el).today).toBe('2026-12-09');
        expect(el.shadowRoot.querySelectorAll('[role="alert"]')).toHaveLength(1);
    });

    test('ACT-17 before anything is loaded, choosing a screen does nothing', () => {
        loadCenter.mockReturnValue(new Promise(() => {}));
        const el = render();
        app(el).dispatchEvent(new CustomEvent('shown', { detail: { screen: 'home' } }));
        expect(app(el).today).toBeUndefined();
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
        addCover.mockRejectedValueOnce(refusal({ errors: [{ message: 'Room is required.' }] }));
        save();
        await flush();
        expect(el.shadowRoot.querySelector('[role="alert"]').textContent).toBe('Room is required.');
        // A field's rule, in the record service's shape: the rule's words win over the wrapper.
        addCover.mockRejectedValueOnce(refusal({ fieldErrors: { Start_Time__c: [{ message: 'Use a 5-minute mark.' }], End_Time__c: [{ message: 'Use a 15-minute mark.' }] } }));
        save();
        await flush();
        expect(el.shadowRoot.querySelector('[role="alert"]').textContent).toBe('Use a 5-minute mark.');
        // Only the wrapper: it is shown rather than nothing.
        addCover.mockRejectedValueOnce(refusal({}));
        save();
        await flush();
        expect(el.shadowRoot.querySelector('[role="alert"]').textContent).toBe(WRAPPER);
    });

    test('ACT-12 a record saved on any screen goes through Salesforce\'s record service, links included, then reloads', async () => {
        loadCenter.mockResolvedValue({ ...RECORDS, roomAgeGroups: [{ Id: 'x1', Room__c: 'r1', Age_Group__c: 'g1' }] });
        const el = render();
        await flush();
        const save = (change) => app(el).dispatchEvent(new CustomEvent('save', { detail: { change } }));
        save({ type: 'saveRecord', kind: 'room', record: { id: 'r1', name: 'Toddlers One', ageGroupIds: ['g2'] } });
        await flush();
        expect(updateRecord).toHaveBeenCalledWith({ fields: { Id: 'r1', Name: 'Toddlers One' } });
        expect(createRecord).toHaveBeenCalledWith({ apiName: 'Kvell_Room_Age_Group__c', fields: { Room__c: 'r1', Age_Group__c: 'g2', Unique_Key__c: 'r1:g2' } });
        expect(deleteRecord).toHaveBeenCalledWith('x1');
        // The links Salesforce holds are read just before they change, then the reload.
        expect(loadCenter).toHaveBeenCalledTimes(3);
        expect(loadCenter).toHaveBeenLastCalledWith({ fromDate: '2026-12-01', toDate: '2027-01-08' });
        save({ type: 'saveRecord', kind: 'specialDay', record: { label: 'Trip', date: '2026-12-09', closed: true, roomIds: ['r1'] } });
        await flush();
        expect(createRecord).toHaveBeenCalledWith({ apiName: 'Kvell_Special_Day__c', fields: { Name: 'Trip', Date__c: '2026-12-09', Closed__c: true } });
        expect(createRecord).toHaveBeenCalledWith({ apiName: 'Kvell_Special_Day_Room__c', fields: { Special_Day__c: 'new-Kvell_Special_Day__c', Room__c: 'r1', Unique_Key__c: 'new-Kvell_Special_Day__c:r1' } });
        save({ type: 'saveRecord', kind: 'teacher', record: { name: 'New Teacher', role: 'assistant', active: true } });
        await flush();
        expect(createRecord).toHaveBeenLastCalledWith({ apiName: 'Kvell_Teacher__c', fields: { Name: 'New Teacher', Role__c: 'Assistant', Active__c: true } });
        save({ type: 'removeRecord', kind: 'absence', id: 'a9' });
        await flush();
        expect(deleteRecord).toHaveBeenLastCalledWith('a9');
        expect(loadCenter).toHaveBeenCalledTimes(6);
    });

    test('ACT-18 a cover removed goes through the record service with its token, answered after the reload, refused in Salesforce\'s own words', async () => {
        const el = render();
        await flush();
        const save = (change) => app(el).dispatchEvent(new CustomEvent('save', { detail: { change } }));
        save({ type: 'removeRecord', kind: 'cover', id: 'v9', token: 'cover-1' });
        await flush();
        expect(deleteRecord).toHaveBeenLastCalledWith('v9');
        expect(loadCenter).toHaveBeenCalledTimes(2);
        expect(app(el).saved).toEqual({ token: 'cover-1', ok: true, error: null });
        deleteRecord.mockRejectedValue(refusal({ errors: [{ message: 'insufficient access rights on object id' }] }));
        save({ type: 'removeRecord', kind: 'cover', id: 'v9', token: 'cover-2' });
        await flush();
        expect(app(el).saved).toEqual({ token: 'cover-2', ok: false, error: 'insufficient access rights on object id' });
        expect(loadCenter).toHaveBeenCalledTimes(3);
    });

    test('ACT-12 a refused save is shown in Salesforce\'s own words, and the records reload so every screen sees what Salesforce holds', async () => {
        const el = render();
        await flush();
        updateRecord.mockRejectedValue(refusal({ fieldErrors: { Child_Count__c: [{ message: 'Child count must be zero or more.' }] } }));
        app(el).dispatchEvent(new CustomEvent('save', { detail: { change: { type: 'saveRecord', kind: 'room', record: { id: 'r1', childCount: -1 } } } }));
        await flush();
        // The refusal stays on screen after the reload that follows it.
        expect(el.shadowRoot.querySelector('[role="alert"]').textContent).toBe('Child count must be zero or more.');
        expect(loadCenter).toHaveBeenCalledTimes(2);
        expect(loadCenter).toHaveBeenLastCalledWith({ fromDate: '2026-12-01', toDate: '2027-01-08' });
    });

    describe('ACT-12 a new special day whose rooms are refused is taken away again, so it never reads as the whole center closed', () => {
        const trip = { type: 'saveRecord', kind: 'specialDay', record: { label: 'Trip', date: '2026-12-09', closed: true, roomIds: ['r1', 'r2'] } };
        const roomRefused = (failOn) => {
            let n = 0;
            createRecord.mockImplementation(({ apiName }) => {
                if (apiName !== 'Kvell_Special_Day_Room__c') return Promise.resolve({ id: 'sd1' });
                n += 1;
                return n === failOn ? Promise.reject(refusal({ errors: [{ message: 'Insufficient access to the room.' }] })) : Promise.resolve({ id: `l${n}` });
            });
        };

        test('a room link refused: the new day is removed, the refusal shown, and the reload holds no half-made day', async () => {
            const el = render();
            await flush();
            roomRefused(2);
            app(el).dispatchEvent(new CustomEvent('save', { detail: { change: { ...trip, token: 'sd-1' } } }));
            await flush();
            expect(createRecord.mock.calls.map((c) => c[0].apiName)).toEqual(['Kvell_Special_Day__c', 'Kvell_Special_Day_Room__c', 'Kvell_Special_Day_Room__c']);
            expect(deleteRecord).toHaveBeenCalledWith('sd1');
            expect(createRecord.mock.invocationCallOrder.at(-1)).toBeLessThan(deleteRecord.mock.invocationCallOrder[0]);
            expect(el.shadowRoot.querySelector('[role="alert"]').textContent).toBe('Insufficient access to the room.');
            expect(app(el).saved).toEqual({ token: 'sd-1', ok: false, error: 'Insufficient access to the room.' });
            expect(loadCenter).toHaveBeenCalledTimes(2);
            expect(app(el).data.center.specialDays).toEqual([]);
        });

        test('every room linked: the day stays, nothing is removed', async () => {
            const el = render();
            await flush();
            roomRefused(0);
            app(el).dispatchEvent(new CustomEvent('save', { detail: { change: { ...trip, token: 'sd-2' } } }));
            await flush();
            expect(createRecord).toHaveBeenCalledTimes(3);
            expect(deleteRecord).not.toHaveBeenCalled();
            expect(app(el).saved).toEqual({ token: 'sd-2', ok: true, error: null });
        });

        test('removing the day refused too: both are said, the room refusal and that the new day is still there to check in Setup', async () => {
            const el = render();
            await flush();
            roomRefused(1);
            deleteRecord.mockRejectedValueOnce(new Error('Insufficient access to delete.'));
            app(el).dispatchEvent(new CustomEvent('save', { detail: { change: { ...trip, token: 'sd-3' } } }));
            await flush();
            expect(deleteRecord).toHaveBeenCalledWith('sd1');
            const words = "Insufficient access to the room. The new special day couldn't be removed, so check it in Setup.";
            expect(el.shadowRoot.querySelector('[role="alert"]').textContent).toBe(words);
            expect(app(el).saved).toEqual({ token: 'sd-3', ok: false, error: words });
        });

        test('an existing special day whose new room is refused is kept as it was, not removed', async () => {
            loadCenter.mockResolvedValue({ ...RECORDS, specialDays: [{ Id: 'sd1', Name: 'Trip', Date__c: '2026-12-09', Closed__c: true }], specialDayRooms: [{ Id: 'l0', Special_Day__c: 'sd1', Room__c: 'r1' }] });
            const el = render();
            await flush();
            roomRefused(1);
            app(el).dispatchEvent(new CustomEvent('save', { detail: { change: { ...trip, record: { ...trip.record, id: 'sd1' } } } }));
            await flush();
            expect(updateRecord).toHaveBeenCalledWith({ fields: expect.objectContaining({ Id: 'sd1' }) });
            expect(createRecord).toHaveBeenCalledWith({ apiName: 'Kvell_Special_Day_Room__c', fields: { Special_Day__c: 'sd1', Room__c: 'r2', Unique_Key__c: 'sd1:r2' } });
            expect(deleteRecord).not.toHaveBeenCalled();
            expect(el.shadowRoot.querySelector('[role="alert"]').textContent).toBe('Insufficient access to the room.');
        });
    });

    describe('DATA-8 a link Salesforce refuses as a copy was just made by another admin: done, not an error', () => {
        const DUPLICATE = { errorCode: 'DUPLICATE_VALUE', message: 'duplicate value found: Unique_Key__c duplicates value on record with id: l9' };
        const room = { type: 'saveRecord', kind: 'room', record: { id: 'r1', ageGroupIds: ['g2', 'g3'] }, token: 'room-1' };

        test.each([
            ['among the record\'s errors', refusal({ errors: [DUPLICATE] })],
            ['among the field\'s errors', refusal({ fieldErrors: { Unique_Key__c: [DUPLICATE] } })],
            ['as a list', { body: [DUPLICATE] }]
        ])('refused %s: no error, the other links still made, the old one removed, and the records reload', async (how, error) => {
            loadCenter.mockResolvedValue({ ...RECORDS, roomAgeGroups: [{ Id: 'x1', Room__c: 'r1', Age_Group__c: 'g1' }] });
            const el = render();
            await flush();
            createRecord.mockRejectedValueOnce(error);
            app(el).dispatchEvent(new CustomEvent('save', { detail: { change: room } }));
            await flush();
            expect(createRecord.mock.calls.map((c) => c[0].fields.Unique_Key__c)).toEqual(['r1:g2', 'r1:g3']);
            expect(deleteRecord).toHaveBeenCalledWith('x1');
            expect(el.shadowRoot.querySelector('[role="alert"]')).toBeNull();
            expect(app(el).saved).toEqual({ token: 'room-1', ok: true, error: null });
            expect(loadCenter).toHaveBeenCalledTimes(3); // the first load, the links read fresh, the reload
        });

        test('any other refusal of a link is still shown, and nothing more is changed', async () => {
            loadCenter.mockResolvedValue({ ...RECORDS, roomAgeGroups: [{ Id: 'x1', Room__c: 'r1', Age_Group__c: 'g1' }] });
            const el = render();
            await flush();
            createRecord.mockRejectedValueOnce(refusal({ errors: [{ errorCode: 'INSUFFICIENT_ACCESS', message: 'Insufficient access to the age group.' }] }));
            app(el).dispatchEvent(new CustomEvent('save', { detail: { change: room } }));
            await flush();
            expect(createRecord).toHaveBeenCalledTimes(1);
            expect(deleteRecord).not.toHaveBeenCalled();
            expect(app(el).saved).toEqual({ token: 'room-1', ok: false, error: 'Insufficient access to the age group.' });
        });
    });

    test('ACT-12 a refused save before anything has loaded still reloads, around today', async () => {
        loadCenter.mockRejectedValueOnce(new Error('Offline'));
        const el = render();
        await flush();
        deleteRecord.mockRejectedValueOnce(new Error('Already removed'));
        app(el).dispatchEvent(new CustomEvent('save', { detail: { change: { type: 'removeRecord', kind: 'absence', id: 'a1' } } }));
        await flush();
        expect(loadCenter).toHaveBeenLastCalledWith({ fromDate: '2026-12-01', toDate: '2027-01-08' });
        expect(el.shadowRoot.querySelector('[role="alert"]').textContent).toBe('Already removed');
    });

    describe('TEACH-9 TEACH-11 a usual schedule changed in one action is one save, in order, with one reload', () => {
        const created = { type: 'saveRecord', kind: 'usualBlock', record: { teacherId: 't1', kind: 'break', roomId: null, weekday: 2, start: '10:00', end: '10:15', effectiveFrom: '2026-12-07' } };
        const ended = { type: 'saveRecord', kind: 'usualBlock', record: { id: 'u1', effectiveUntil: '2026-12-06' } };
        const removed = { type: 'removeRecord', kind: 'usualBlock', id: 'u2' };

        test('the new block, then the old one ended, then a block removed, then one reload', async () => {
            const el = render();
            await flush();
            app(el).dispatchEvent(new CustomEvent('save', { detail: { change: { type: 'saveRecords', changes: [created, ended, removed] } } }));
            await flush();
            expect(createRecord.mock.calls[0][0].apiName).toBe('Kvell_Usual_Block__c');
            expect(updateRecord.mock.calls[0][0].fields).toMatchObject({ Id: 'u1' });
            expect(deleteRecord).toHaveBeenCalledWith('u2');
            expect(createRecord.mock.invocationCallOrder[0]).toBeLessThan(updateRecord.mock.invocationCallOrder[0]);
            expect(updateRecord.mock.invocationCallOrder[0]).toBeLessThan(deleteRecord.mock.invocationCallOrder[0]);
            expect(loadCenter).toHaveBeenCalledTimes(2);
        });

        test('the new block refused: the old one is not ended or removed, so the old schedule stands', async () => {
            const el = render();
            await flush();
            createRecord.mockRejectedValueOnce({ body: { message: 'Insufficient access to create blocks.' } });
            app(el).dispatchEvent(new CustomEvent('save', { detail: { change: { type: 'saveRecords', changes: [created, ended, removed] } } }));
            await flush();
            expect([updateRecord.mock.calls.length, deleteRecord.mock.calls.length, loadCenter.mock.calls.length]).toEqual([0, 0, 2]);
            expect(el.shadowRoot.querySelector('[role="alert"]').textContent).toBe('Insufficient access to create blocks.');
        });
    });

    describe('LEAVE-11 an Accept is saved in order, the request only after every absence, then reloaded once', () => {
        const absence = (date) => ({ type: 'saveRecord', kind: 'absence', record: { teacherId: 't1', date, start: null, end: null, reason: 'Sick' } });
        const request = { type: 'saveRecord', kind: 'request', record: { id: 'q1', status: 'accepted', checked: true } };

        test('every absence, then the request, then one reload', async () => {
            const el = render();
            await flush();
            app(el).dispatchEvent(new CustomEvent('save', { detail: { change: { type: 'saveRecords', changes: [absence('2026-12-09'), absence('2026-12-10'), request] } } }));
            await flush();
            expect(createRecord.mock.calls.map((c) => c[0].fields.Date__c)).toEqual(['2026-12-09', '2026-12-10']);
            expect(updateRecord).toHaveBeenCalledWith({ fields: { Id: 'q1', Status__c: 'Accepted', Checked__c: true } });
            expect(createRecord.mock.invocationCallOrder.at(-1)).toBeLessThan(updateRecord.mock.invocationCallOrder[0]);
            expect(loadCenter).toHaveBeenCalledTimes(2);
            expect(el.shadowRoot.querySelector('[role="alert"]')).toBeNull();
        });

        test('an absence refused stops there: the request is not marked accepted, the records reload, and the refusal is shown', async () => {
            const el = render();
            await flush();
            createRecord
                .mockImplementationOnce(() => Promise.resolve({ id: 'a1' }))
                .mockImplementationOnce(() => Promise.reject({ body: { message: 'Insufficient access to create absences.' } }));
            app(el).dispatchEvent(new CustomEvent('save', { detail: { change: { type: 'saveRecords', changes: [absence('2026-12-09'), absence('2026-12-10'), absence('2026-12-11'), request] } } }));
            await flush();
            expect(createRecord).toHaveBeenCalledTimes(2);
            expect(updateRecord).not.toHaveBeenCalled();
            expect(loadCenter).toHaveBeenCalledTimes(2);
            expect(el.shadowRoot.querySelector('[role="alert"]').textContent).toBe('Insufficient access to create absences.');
        });

        test('a change with a token is answered for that token once it and its reload are done', async () => {
            const el = render();
            await flush();
            app(el).dispatchEvent(new CustomEvent('save', { detail: { change: { type: 'saveRecords', changes: [absence('2026-12-09'), request], token: 'accept-1' } } }));
            await flush();
            expect(app(el).saved).toEqual({ token: 'accept-1', ok: true, error: null });
            createRecord.mockRejectedValueOnce({ body: { message: 'Insufficient access to create absences.' } });
            app(el).dispatchEvent(new CustomEvent('save', { detail: { change: { type: 'saveRecords', changes: [absence('2026-12-10'), request], token: 'accept-2' } } }));
            await flush();
            expect(app(el).saved).toEqual({ token: 'accept-2', ok: false, error: 'Insufficient access to create absences.' });
            // A change without a token is not answered.
            app(el).dispatchEvent(new CustomEvent('save', { detail: { change: request } }));
            await flush();
            expect(app(el).saved.token).toBe('accept-2');
        });

        test('a save failing and its reload failing too (no network) is still answered, so the screen never waits for ever', async () => {
            const el = render();
            await flush();
            createRecord.mockRejectedValueOnce(new Error('Failed to fetch'));
            loadCenter.mockRejectedValueOnce(new Error('Failed to fetch'));
            app(el).dispatchEvent(new CustomEvent('save', { detail: { change: { type: 'saveRecords', changes: [absence('2026-12-09'), request], token: 'accept-1' } } }));
            await flush();
            expect(app(el).saved).toEqual({ token: 'accept-1', ok: false, error: 'Failed to fetch' });
            expect(el.shadowRoot.querySelector('[role="alert"]').textContent).toBe('Failed to fetch');
        });

        test('ACT-13 a load asked for during a save\'s reload is waited for: the answer and the next change come only once records read after the save are held', async () => {
            const el = render();
            await flush();
            const finish = [];
            loadCenter.mockImplementation(() => new Promise((resolve) => finish.push(resolve)));
            const withAbsence = { ...RECORDS, absences: [{ Id: 'a1', Teacher__c: 't1', Date__c: '2026-12-09' }] };
            app(el).dispatchEvent(new CustomEvent('save', { detail: { change: { type: 'saveRecords', changes: [absence('2026-12-09'), request], token: 'accept-1' } } }));
            const next = { type: 'saveRecord', kind: 'room', record: { id: 'r1', ageGroupIds: ['g1'] } };
            app(el).dispatchEvent(new CustomEvent('save', { detail: { change: next } }));
            await flush();
            expect(finish).toHaveLength(1); // the Accept's own reload
            app(el).dispatchEvent(new CustomEvent('needdata', { detail: { date: '2027-02-01' } }));
            finish[0](RECORDS);
            await flush();
            // The Accept's reload was overtaken, so nothing is answered and the next change waits.
            expect(app(el).saved).toBeUndefined();
            expect(updateRecord).toHaveBeenCalledTimes(1);
            app(el).dispatchEvent(new CustomEvent('needdata', { detail: { date: '2027-06-01' } }));
            finish[1](RECORDS);
            await flush();
            expect(app(el).saved).toBeUndefined();
            finish[2](withAbsence);
            await flush();
            expect(app(el).saved).toEqual({ token: 'accept-1', ok: true, error: null });
            expect(app(el).data.absences.map((a) => a.id)).toEqual(['a1']);
            // Only now does the next change run; its links are read fresh before they change.
            expect(updateRecord).toHaveBeenLastCalledWith({ fields: { Id: 'r1' } });
            expect(finish).toHaveLength(4);
            finish[3](RECORDS);
            await flush();
            expect(createRecord).toHaveBeenLastCalledWith({ apiName: 'Kvell_Room_Age_Group__c', fields: { Room__c: 'r1', Age_Group__c: 'g1', Unique_Key__c: 'r1:g1' } });
        });

        test('saves run one at a time: a save sent just before an Accept reloads before the Accept starts', async () => {
            const el = render();
            await flush();
            const order = [];
            let finishFirstReload;
            updateRecord.mockImplementation(({ fields }) => {
                order.push(`update ${fields.Id}`);
                return Promise.resolve({});
            });
            createRecord.mockImplementation(({ fields }) => {
                order.push(`create ${fields.Date__c}`);
                return Promise.resolve({ id: 'a1' });
            });
            loadCenter.mockImplementationOnce(() => {
                order.push('reload');
                return new Promise((resolve) => (finishFirstReload = () => resolve(RECORDS)));
            });
            loadCenter.mockImplementation(() => {
                order.push('reload');
                return Promise.resolve(RECORDS);
            });
            const check = { type: 'saveRecord', kind: 'request', record: { id: 'q1', checked: true } };
            app(el).dispatchEvent(new CustomEvent('save', { detail: { change: check } }));
            app(el).dispatchEvent(new CustomEvent('save', { detail: { change: { type: 'saveRecords', changes: [absence('2026-12-09'), request], token: 'accept-1' } } }));
            await flush();
            // The Accept waits while the first save's reload is still under way.
            expect(order).toEqual(['update q1', 'reload']);
            expect(app(el).saved).toBeUndefined();
            finishFirstReload();
            await flush();
            expect(order).toEqual(['update q1', 'reload', 'create 2026-12-09', 'update q1', 'reload']);
            expect(app(el).saved).toEqual({ token: 'accept-1', ok: true, error: null });
        });
    });

    test('LEAVE-22 a date held but a last day that is not loads around the date, so both are held', async () => {
        const el = render();
        await flush();
        app(el).dispatchEvent(new CustomEvent('needdata', { detail: { date: '2026-12-28', to: '2027-01-20' } }));
        await flush();
        expect(loadCenter).toHaveBeenLastCalledWith({ fromDate: '2026-12-01', toDate: '2027-01-28' });
        app(el).dispatchEvent(new CustomEvent('needdata', { detail: { date: '2026-12-28', to: '2027-01-25' } }));
        await flush();
        expect(loadCenter).toHaveBeenCalledTimes(2);
    });

    test('SHOW-22 a date held but a first day that is not loads around the date, so today\'s week and month are held again', async () => {
        const el = render();
        await flush();
        // Held: Dec 1 to Jan 8. Dec 1 to Jan 7 is held, so nothing loads.
        app(el).dispatchEvent(new CustomEvent('needdata', { detail: { date: '2026-12-07', from: '2026-12-01', to: '2027-01-07' } }));
        await flush();
        expect(loadCenter).toHaveBeenCalledTimes(1);
        app(el).dispatchEvent(new CustomEvent('needdata', { detail: { date: '2027-01-02', to: '2027-02-02' } }));
        await flush();
        expect(loadCenter).toHaveBeenLastCalledWith({ fromDate: '2026-12-26', toDate: '2027-02-02' });
        // Dec 26 to Feb 2 holds Dec 28 itself, but not the start of its month: load around Dec 28.
        app(el).dispatchEvent(new CustomEvent('needdata', { detail: { date: '2026-12-28', from: '2026-12-01', to: '2027-01-28' } }));
        await flush();
        expect(loadCenter).toHaveBeenLastCalledWith({ fromDate: '2026-12-01', toDate: '2027-01-28' });
    });

    describe('saves meeting loads that fail or are under way', () => {
        const save = (el, change) => app(el).dispatchEvent(new CustomEvent('save', { detail: { change } }));
        const need = (el, detail) => app(el).dispatchEvent(new CustomEvent('needdata', { detail }));
        const alertText = (el) => el.shadowRoot.querySelector('[role="alert"]')?.textContent;
        const settle = async () => {
            for (let i = 0; i < 5; i++) await flush();
        };

        test("ACT-13 SHOW-22 a save made while a screen's load is under way reloads the dates that load asked for, so they still arrive", async () => {
            const el = render();
            await settle();
            let finishLater;
            loadCenter.mockReturnValueOnce(new Promise((resolve) => (finishLater = resolve)));
            need(el, { date: '2027-02-15' });
            await flush();
            save(el, { type: 'saveRecord', kind: 'teacher', record: { id: 't1', mobile: '555-0100' } });
            await settle();
            finishLater(RECORDS);
            await settle();
            expect(loadCenter).toHaveBeenLastCalledWith({ fromDate: '2027-02-01', toDate: '2027-03-18' });
            const range = app(el).data.range;
            expect('2027-02-15' >= range.from && '2027-02-15' <= range.to).toBe(true);
        });

        test('ACT-12 DATA-6 links are worked out from what Salesforce holds now, so a failed reload never makes a link twice', async () => {
            const el = render();
            await settle();
            let holds = [];
            loadCenter.mockImplementation(() => Promise.resolve({ ...RECORDS, roomAgeGroups: holds }));
            // The links read before they change, then the reload and its one retry both fail.
            loadCenter
                .mockImplementationOnce(() => Promise.resolve({ ...RECORDS, roomAgeGroups: holds }))
                .mockImplementationOnce(() => Promise.reject({ body: { message: 'Network unavailable' } }))
                .mockImplementationOnce(() => Promise.reject({ body: { message: 'Network unavailable' } }));
            save(el, { type: 'saveRecord', kind: 'room', record: { id: 'r1', ageGroupIds: ['g1'] } });
            await settle();
            expect(createRecord.mock.calls.map((c) => c[0].fields.Age_Group__c)).toEqual(['g1']);
            expect(app(el).data.rooms[0].ageGroupIds).toEqual([]); // what is on screen is out of date
            holds = [{ Id: 'l1', Room__c: 'r1', Age_Group__c: 'g1' }];
            createRecord.mockClear();
            save(el, { type: 'saveRecord', kind: 'room', record: { id: 'r1', ageGroupIds: ['g1', 'g2'] } });
            await settle();
            expect(createRecord.mock.calls.map((c) => c[0].fields.Age_Group__c)).toEqual(['g2']);
        });

        test('ACT-12 DATA-6 a room saved when nothing could be loaded still finds the links Salesforce holds', async () => {
            loadCenter.mockRejectedValueOnce({ body: { message: 'Network unavailable' } });
            const el = render();
            await settle();
            loadCenter.mockResolvedValue({ ...RECORDS, roomAgeGroups: [{ Id: 'l1', Room__c: 'r1', Age_Group__c: 'g1' }] });
            save(el, { type: 'saveRecord', kind: 'room', record: { id: 'r1', ageGroupIds: ['g1'] } });
            await settle();
            expect(createRecord).not.toHaveBeenCalled();
            expect(loadCenter.mock.calls[1][0]).toEqual({ fromDate: '2026-12-01', toDate: '2027-01-08' });
        });

        test("ACT-12 an existing special day's rooms are read around its own date, even beyond the dates held", async () => {
            const el = render();
            await settle();
            const day = { Id: 'sd1', Name: 'Trip', Date__c: '2027-04-09', Closed__c: true };
            loadCenter.mockResolvedValue({ ...RECORDS, specialDays: [day], specialDayRooms: [{ Id: 'l0', Special_Day__c: 'sd1', Room__c: 'r1' }] });
            save(el, { type: 'saveRecord', kind: 'specialDay', record: { id: 'sd1', date: '2027-04-09', roomIds: ['r1'] } });
            await settle();
            expect(loadCenter.mock.calls[1][0]).toEqual({ fromDate: '2027-04-01', toDate: '2027-05-10' });
            expect(createRecord).not.toHaveBeenCalled();
            // With no date given, the date held for that day is used.
            save(el, { type: 'saveRecord', kind: 'specialDay', record: { id: 'sd1', roomIds: [] } });
            await settle();
            expect(loadCenter.mock.calls[3][0]).toEqual({ fromDate: '2027-04-01', toDate: '2027-05-10' });
            expect(deleteRecord).toHaveBeenCalledWith('l0');
        });

        test('ACT-7 ACT-12 a refusal sent as a list, as words alone, or with field words alone is shown in its own words', async () => {
            const el = render();
            await settle();
            deleteRecord.mockRejectedValueOnce({ status: 404, body: [{ errorCode: 'ENTITY_IS_DELETED', message: 'entity is deleted' }] });
            save(el, { type: 'removeRecord', kind: 'absence', id: 'a1' });
            await settle();
            expect(alertText(el)).toBe('entity is deleted');
            updateRecord.mockRejectedValueOnce('Name: data value too large');
            save(el, { type: 'saveRecord', kind: 'teacher', record: { id: 't1', name: 'x' } });
            await settle();
            expect(alertText(el)).toBe('Name: data value too large');
            updateRecord.mockRejectedValueOnce({ body: { fieldErrors: { Name: 'Name is too long' } } });
            save(el, { type: 'saveRecord', kind: 'teacher', record: { id: 't1', name: 'x' } });
            await settle();
            expect(alertText(el)).toBe('Name is too long');
        });

        test('ACT-8 ACT-13 when a newer load fails after a save, the records are loaded once more before the save is answered', async () => {
            const el = render();
            await settle();
            const after = { ...RECORDS, roomAgeGroups: [{ Id: 'l1', Room__c: 'r1', Age_Group__c: 'g1' }] };
            let finishReload;
            let failOther;
            loadCenter
                .mockResolvedValueOnce(RECORDS) // the links read before they change
                .mockReturnValueOnce(new Promise((resolve) => (finishReload = resolve)))
                .mockReturnValueOnce(new Promise((resolve, reject) => (failOther = reject)))
                .mockResolvedValue(after);
            save(el, { type: 'saveRecord', kind: 'room', record: { id: 'r1', ageGroupIds: ['g1'] }, token: 'tok1' });
            await settle();
            need(el, { date: '2027-02-15' });
            await flush();
            finishReload(after);
            await settle();
            expect(app(el).saved).toBeUndefined();
            failOther({ body: { message: 'Network unavailable' } });
            await settle();
            expect(loadCenter).toHaveBeenLastCalledWith({ fromDate: '2027-02-01', toDate: '2027-03-18' });
            expect(app(el).saved).toEqual({ token: 'tok1', ok: true, error: null });
            expect(app(el).data.rooms[0].ageGroupIds).toEqual(['g1']);
            expect(alertText(el)).toBeUndefined();
        });

        test("ACT-14 when nothing could be loaded as Kvell opened, Try again loads today's records again", async () => {
            loadCenter.mockRejectedValueOnce({ body: { message: 'Network unavailable' } });
            const el = render();
            await settle();
            expect(alertText(el)).toBe('Network unavailable');
            const again = el.shadowRoot.querySelector('.again button');
            expect(again.textContent).toBe('Try again');
            again.click();
            await settle();
            expect(loadCenter).toHaveBeenCalledTimes(2);
            expect(app(el).data.rooms[0].id).toBe('r1');
            expect(alertText(el)).toBeUndefined();
            expect(el.shadowRoot.querySelector('.again')).toBeNull();
        });

        test('ACT-1 SHOW-22 a center ahead of UTC opens with the 31st day after its today held', async () => {
            Date.now.mockReturnValue(Date.UTC(2026, 11, 31, 13, 0)); // 2 AM on 1 January in Auckland
            loadCenter.mockResolvedValue({ ...RECORDS, centers: [{ ...RECORDS.centers[0], Time_Zone__c: 'Pacific/Auckland' }] });
            const el = render();
            await settle();
            expect(app(el).today).toBe('2027-01-01');
            const r = app(el).data.range;
            expect(r.from <= '2027-01-01' && r.to >= '2027-02-01').toBe(true);
        });
    });
});

describe('R18 MSG-1 MSG-12 messages to teachers in Salesforce', () => {
    const COVER = { teacherId: 't1', roomId: 'r1', date: '2026-12-07', start: '09:00', end: '10:00' };
    const covered = { ...RECORDS, covers: [{ Id: 'v1', Teacher__c: 't1', Room__c: 'r1', Date__c: '2026-12-07', Start_Time__c: '09:00:00.000Z', End_Time__c: '10:00:00.000Z' }] };

    test('a saved cover drafts its teacher\'s message through the record service, then the records load again; nothing is sent', async () => {
        let held = RECORDS;
        loadCenter.mockImplementation(() => Promise.resolve(held));
        addCover.mockImplementation(() => {
            held = covered;
            return Promise.resolve('v1');
        });
        const el = render();
        await flush();
        app(el).dispatchEvent(new CustomEvent('save', { detail: { change: { type: 'addCover', cover: COVER, token: 'k1' } } }));
        await flush();
        await flush();
        const drafts = createRecord.mock.calls.map((c) => c[0]).filter((r) => r.apiName === 'Kvell_Message__c');
        expect(drafts).toHaveLength(1);
        expect(drafts[0].fields).toMatchObject({ Teacher__c: 't1', Date__c: '2026-12-07', Status__c: 'Draft', Kind__c: 'New', Channel__c: 'Copy', Edited__c: false });
        expect(drafts[0].fields.Body__c).toContain('now covering Toddlers 1, instead of not on the plan');
        expect(loadCenter).toHaveBeenCalledTimes(3); // opening, after the cover, after the draft
        expect(sendMessages).not.toHaveBeenCalled();
        expect(app(el).saved).toEqual({ token: 'k1', ok: true, error: null });
    });

    test('a draft that can\'t be saved is said, after the change itself, which still counts as saved', async () => {
        let held = RECORDS;
        loadCenter.mockImplementation(() => Promise.resolve(held));
        addCover.mockImplementation(() => {
            held = covered;
            return Promise.resolve('v1');
        });
        createRecord.mockRejectedValue(refusal({ errors: [{ message: 'Insufficient access' }] }));
        const el = render();
        await flush();
        app(el).dispatchEvent(new CustomEvent('save', { detail: { change: { type: 'addCover', cover: COVER, token: 'k2' } } }));
        await flush();
        await flush();
        expect(el.shadowRoot.querySelector('.error').textContent).toBe("The change is saved, but a message to a teacher couldn't be drafted: Insufficient access.");
        expect(app(el).saved).toEqual({ token: 'k2', ok: true, error: null });
    });

    test('a refused change and its own drafting problem are both said', async () => {
        let held = RECORDS;
        loadCenter.mockImplementation(() => Promise.resolve(held));
        updateRecord.mockRejectedValue(refusal({ errors: [{ message: 'Not this one' }] }));
        createRecord.mockRejectedValue(refusal({ errors: [{ message: 'No drafts' }] }));
        const el = render();
        await flush();
        // The usual block is refused, yet the records now hold a cover (saved by someone else): what really changed is told.
        updateRecord.mockImplementation(() => {
            held = covered;
            return Promise.reject(refusal({ errors: [{ message: 'Not this one' }] }));
        });
        app(el).dispatchEvent(new CustomEvent('save', { detail: { change: { type: 'saveRecord', kind: 'cover', record: { id: 'v1', ...COVER }, token: 'k3' } } }));
        await flush();
        await flush();
        expect(el.shadowRoot.querySelector('.error').textContent).toBe("Not this one The change is saved, but a message to a teacher couldn't be drafted: No drafts.");
    });

    test('Send asks Kvell\'s Apex to send those messages, then loads again and answers the token; a refusal is said', async () => {
        sendMessages.mockResolvedValue([]);
        const el = render();
        await flush();
        app(el).dispatchEvent(new CustomEvent('save', { detail: { change: { type: 'sendMessages', ids: ['m1', 'm2'], token: 's1' } } }));
        await flush();
        expect(sendMessages).toHaveBeenCalledWith({ messageIds: ['m1', 'm2'] });
        expect(loadCenter).toHaveBeenCalledTimes(2);
        expect(app(el).saved).toEqual({ token: 's1', ok: true, error: null });
        sendMessages.mockRejectedValue({ body: { message: "You don't have access to Kvell." } });
        app(el).dispatchEvent(new CustomEvent('save', { detail: { change: { type: 'sendMessages', ids: ['m1'], token: 's2' } } }));
        await flush();
        expect(app(el).saved).toEqual({ token: 's2', ok: false, error: "You don't have access to Kvell." });
        expect(createRecord).not.toHaveBeenCalled();
    });
});

