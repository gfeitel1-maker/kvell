import KvellSalesforceApp from 'c/kvellSalesforceApp';
import loadCenter from '@salesforce/apex/KvellController.loadCenter';
import applyChange from '@salesforce/apex/KvellController.applyChange';
import changesSince from '@salesforce/apex/KvellController.changesSince';
import loadHistory from '@salesforce/apex/KvellController.loadHistory';
import sendMessages from '@salesforce/apex/KvellController.sendMessages';
import { memoryDoor } from 'kvell-door/memoryDoor';
import { flushTask as flush, clearPage, mount } from 'kvell-test/testSupport';

jest.mock('@salesforce/apex/KvellController.loadCenter', () => ({ default: jest.fn() }), { virtual: true });
jest.mock('@salesforce/apex/KvellController.applyChange', () => ({ default: jest.fn() }), { virtual: true });
jest.mock('@salesforce/apex/KvellController.changesSince', () => ({ default: jest.fn() }), { virtual: true });
jest.mock('@salesforce/apex/KvellController.loadHistory', () => ({ default: jest.fn() }), { virtual: true });
jest.mock('@salesforce/apex/KvellController.sendMessages', () => ({ default: jest.fn() }), { virtual: true });
jest.mock('@salesforce/apex/KvellFile.readPart', () => ({ default: jest.fn() }), { virtual: true });
jest.mock('@salesforce/apex/KvellFile.soFar', () => ({ default: jest.fn() }), { virtual: true });

// Made-up records, shaped as the Apex loader returns them.
const RECORDS = {
    centers: [{ Id: 'c1', Open_Time__c: '07:00:00.000Z', Close_Time__c: '18:00:00.000Z', Open_Weekdays__c: 'Monday;Tuesday;Wednesday;Thursday;Friday', Time_Zone__c: 'America/New_York' }],
    rooms: [{ Id: 'r1', Name: 'Toddlers 1', Active__c: true, Child_Count__c: 8 }],
    teachers: [{ Id: 't1', Name: 'Ana Example', Role__c: 'Lead', Active__c: true }],
    // A teacher placed on a usual schedule, so the location is set up (SETUP-180); on a day it is closed.
    usualBlocks: [{ Id: 'u0', Teacher__c: 't1', Kind__c: 'Room', Room__c: 'r1', Weekday__c: 'Saturday', Start_Time__c: '07:00:00.000Z', End_Time__c: '08:00:00.000Z' }]
};
const NOW = Date.UTC(2026, 11, 8, 3, 0); // Monday 10 PM in New York, already Tuesday in UTC
const SEEN = '2026-12-08T03:00:00.000Z'; // Salesforce's clock, as the loader and changesSince give it
/** The loader's answer: Salesforce's time, read first, with the records (HIST-3). */
const loaded = (records) => ({ now: SEEN, me: 'u1', records });
// Its own settle (six of its flush), not testSupport's: the loader, each save and each reload is a turn of its own.
const settle = async () => {
    for (let i = 0; i < 6; i++) await flush();
};

function render() {
    return mount('c-kvell-salesforce-app', KvellSalesforceApp, {});
}
const app = (el) => el.shadowRoot.querySelector('c-kvell-app');
const save = (el, change) => app(el).dispatchEvent(new CustomEvent('save', { detail: { change } }));
const need = (el, detail) => app(el).dispatchEvent(new CustomEvent('needdata', { detail }));
const alertText = (el) => el.shadowRoot.querySelector('[role="alert"]')?.textContent;
/** Every change sent to Kvell's door, as the door reads it. */
const doorCalls = () => applyChange.mock.calls.map((c) => JSON.parse(c[0].change));

let entries = 0;
beforeEach(() => {
    entries = 0;
    jest.spyOn(Date, 'now').mockReturnValue(NOW);
    loadCenter.mockResolvedValue(loaded(RECORDS));
    changesSince.mockResolvedValue({ now: SEEN, me: 'u1', entries: [] });
    applyChange.mockImplementation(() => Promise.resolve({ ok: true, entryId: `e${++entries}`, ids: {} }));
});

afterEach(() => {
    clearPage();
    jest.restoreAllMocks();
    loadCenter.mockReset();
    applyChange.mockReset();
    changesSince.mockReset();
    loadHistory.mockReset();
    sendMessages.mockReset();
});

describe('Kvell in Salesforce', () => {
    test('DATA-43 SETUP-109 a new school year\'s first day chosen: the records are read again with its first month of covers, and every read after; cleared, no more', async () => {
        const el = render();
        await flush();
        app(el).dispatchEvent(new CustomEvent('newyear', { detail: { from: '2027-09-01' } }));
        await flush();
        expect(loadCenter).toHaveBeenLastCalledWith({ fromDate: '2026-12-01', toDate: '2027-01-08', firstDay: '2027-09-01' });
        const calls = loadCenter.mock.calls.length;
        app(el).dispatchEvent(new CustomEvent('newyear', { detail: { from: '2027-09-01' } }));
        await flush();
        expect(loadCenter.mock.calls.length).toBe(calls);
        app(el).dispatchEvent(new CustomEvent('newyear', { detail: { from: '' } }));
        await flush();
        expect(loadCenter.mock.calls.at(-1)[0].firstDay).toBeUndefined();
    });

    test("ACT-1 ACT-3 loads a week before to five weeks after today, as the rules input, on the center's today", async () => {
        const el = render();
        await flush();
        // The first load centres on UTC's date (a day either way is inside the window); today is the center's.
        expect(loadCenter).toHaveBeenCalledWith({ fromDate: '2026-12-01', toDate: '2027-01-08' });
        expect(app(el).data.rooms[0]).toMatchObject({ id: 'r1', name: 'Toddlers 1' });
        expect(app(el).today).toBe('2026-12-07');
    });

    test("SETUP-49 SHOW-22 MSG-37 opening the Calendar keeps today's records: a program taken off a coming day names its cover and drafts its teacher's message", async () => {
        const gym = {
            ...RECORDS,
            programs: [{ Id: 'p1', Name: 'Family Gym', Active__c: true, Place__c: 'Gym', Start_Time__c: '09:00:00.000Z', End_Time__c: '12:00:00.000Z', Staff_Needed__c: 1 }],
            programDays: [{ Id: 'pd1', Program__c: 'p1', Date__c: '2026-12-12' }],
            covers: [{ Id: 'cv1', Teacher__c: 't1', Program__c: 'p1', Date__c: '2026-12-12', Start_Time__c: '09:00:00.000Z', End_Time__c: '12:00:00.000Z' }]
        };
        // As Salesforce answers: covers only for the dates asked for; the program's days whatever their dates, until removed.
        let removed = false;
        loadCenter.mockImplementation(({ fromDate, toDate }) => Promise.resolve(loaded({
            ...gym,
            programDays: removed ? [] : gym.programDays,
            covers: removed ? [] : gym.covers.filter((c) => c.Date__c >= fromDate && c.Date__c <= toDate)
        })));
        applyChange.mockImplementation(() => {
            removed = true;
            return Promise.resolve({ ok: true, entryId: `e${++entries}`, ids: {} });
        });
        const el = render();
        await settle();
        app(el).shadowRoot.querySelector('c-kvell-nav').dispatchEvent(new CustomEvent('navigate', { detail: { screen: 'calendar' } }));
        await settle();
        const inYear = (selector) => app(el).shadowRoot.querySelector('c-kvell-school-year').shadowRoot.querySelector(selector);
        expect(app(el).data.range).toEqual({ from: '2026-12-01', to: '2027-01-08' });
        inYear('button.day[data-date="2026-12-12"]').click();
        await settle();
        inYear('[data-remove-placed="pd1"]').click();
        await settle();
        expect(inYear('.covers-note').textContent).toBe('1 cover will be removed too: Ana Example, Sat, Dec 12.');
        inYear('[data-confirm-placed="pd1"]').click();
        await settle();
        await settle();
        expect(doorCalls()).toHaveLength(2);
        expect(doorCalls()[1].steps).toMatchObject([{ op: 'create', o: 'Kvell_Message__c', fields: { Teacher__c: 't1', Date__c: '2026-12-12', Status__c: 'Draft' } }]);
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
        await flush();
        need(el, { date: '2027-02-01' });
        await flush();
        finishFirst(loaded(RECORDS));
        await flush();
        expect(loadCenter).toHaveBeenCalledTimes(2);
        expect(app(el).data.range).toEqual({ from: '2027-01-25', to: '2027-03-04' });
    });

    test('ACT-2 ACT-3 loads again only when a date outside what it holds is chosen', async () => {
        const el = render();
        await flush();
        need(el, { date: '2026-12-08' });
        await flush();
        expect(loadCenter).toHaveBeenCalledTimes(1);
        need(el, { date: '2027-02-01' });
        await flush();
        expect(loadCenter).toHaveBeenLastCalledWith({ fromDate: '2027-01-25', toDate: '2027-03-04' });
        // Late in a month the load starts on the 1st, so the home's month is whole; still under 62 days.
        need(el, { date: '2027-05-31' });
        await flush();
        expect(loadCenter).toHaveBeenLastCalledWith({ fromDate: '2027-05-01', toDate: '2027-07-01' });
    });

    test('HIST-3 Salesforce\'s time comes with the records, read in the one load, and every change carries it as what the admin saw', async () => {
        loadCenter.mockResolvedValue({ now: '2026-12-08T02:59:58.000Z', me: 'u1', records: RECORDS });
        const el = render();
        await flush();
        expect(changesSince).not.toHaveBeenCalled();
        save(el, { type: 'saveRecord', kind: 'room', record: { id: 'r1', childCount: 10 } });
        await settle();
        expect(doorCalls()[0].seen).toBe('2026-12-08T02:59:58.000Z');
    });

    test('HIST-1 ACT-6 ACT-8 a chosen cover goes through Kvell\'s door, then the records reload so the grid shows it', async () => {
        const el = render();
        await flush();
        const cover = { teacherId: 't1', roomId: 'r1', date: '2026-12-07', start: '09:00', end: '10:00' };
        save(el, { type: 'addCover', cover });
        await flush();
        expect(doorCalls()).toEqual([{
            label: 'Added a cover, Ana Example in Toddlers 1 on Mon, Dec 7, 9:00 AM to 10:00 AM',
            area: 'Covers', action: 'Added', group: expect.any(String), seen: SEEN, words: {},
            steps: [{ op: 'cover', ref: 'cover', teacherId: 't1', roomId: 'r1', date: '2026-12-07', start: '09:00', end: '10:00' }]
        }]);
        expect(loadCenter).toHaveBeenCalledTimes(2);
        save(el, { type: 'somethingElse' });
        await flush();
        expect(applyChange).toHaveBeenCalledTimes(1);
    });

    test('ACT-7 HIST-3 a refusal is shown in its own words, whichever way Salesforce sends it', async () => {
        loadCenter.mockRejectedValueOnce({ body: { message: 'Choose a date range of up to two months.' } });
        const el = render();
        await flush();
        expect(alertText(el)).toBe('Choose a date range of up to two months.');
        save(el, { type: 'addCover', cover: {} });
        await settle();
        expect(alertText(el)).toBe('Choose a staff member.');
        expect(applyChange).not.toHaveBeenCalled();
        const cover = { type: 'addCover', cover: { teacherId: 't1', roomId: 'r1', date: '2026-12-07', start: '09:00', end: '10:00' } };
        applyChange.mockResolvedValueOnce({ ok: false, kind: 'refused', message: 'End Time must be after Start Time.' });
        save(el, cover);
        await settle();
        expect(alertText(el)).toBe('End Time must be after Start Time.');
        applyChange.mockResolvedValueOnce({ ok: false, kind: 'changed', message: 'Jordan changed Toddlers 1 at 9:12 AM since you opened it. Nothing was saved.' });
        save(el, cover);
        await settle();
        expect(alertText(el)).toBe('Jordan changed Toddlers 1 at 9:12 AM since you opened it. Nothing was saved.');
        applyChange.mockRejectedValueOnce(new Error('Insufficient access'));
        save(el, cover);
        await settle();
        expect(alertText(el)).toBe('Insufficient access');
        // ACT-7 (D170): a record someone else removed, in plain words, never Salesforce's own phrase, in any shape.
        for (const body of [
            [{ errorCode: 'ENTITY_IS_DELETED', message: 'entity is deleted' }],
            { errorCode: 'ENTITY_IS_DELETED', message: 'entity is deleted' },
            { output: { errors: [{ errorCode: 'ENTITY_IS_DELETED', message: 'entity is deleted' }] } },
            { output: { fieldErrors: { Age_Group__c: [{ errorCode: 'ENTITY_IS_DELETED', message: 'entity is deleted' }] } } },
            { pageErrors: [{ statusCode: 'ENTITY_IS_DELETED', message: 'entity is deleted' }] },
            { fieldErrors: { Age_Group__c: [{ statusCode: 'ENTITY_IS_DELETED', message: 'entity is deleted' }] } }
        ]) {
            applyChange.mockRejectedValueOnce({ status: 404, body });
            save(el, cover);
            await settle();
            expect(alertText(el)).toBe('That was removed by someone else. Nothing was saved.');
        }
        applyChange.mockRejectedValueOnce('Name: data value too large');
        save(el, cover);
        await settle();
        expect(alertText(el)).toBe('Name: data value too large');
        applyChange.mockRejectedValueOnce({ body: { fieldErrors: { Name: 'Name is too long' } } });
        save(el, cover);
        await settle();
        expect(alertText(el)).toBe('Name is too long');
        applyChange.mockRejectedValueOnce({ body: { pageErrors: [{ message: 'Page words' }], output: { errors: [], fieldErrors: { Start_Time__c: [{ message: 'Use a 5-minute mark.' }] } } } });
        save(el, cover);
        await settle();
        expect(alertText(el)).toBe('Use a 5-minute mark.');
        // A call that failed with nothing said: whether it saved can't be told (SHOW-134).
        applyChange.mockRejectedValueOnce(undefined);
        save(el, cover);
        await settle();
        expect(alertText(el)).toBe("That may not have saved. Please check before trying again.");
    });

    test('HIST-10 a problem Kvell can\'t explain is said with its support code, word for word', async () => {
        const el = render();
        await flush();
        const said = 'Something went wrong, and nothing was saved. Please try again. For support: K7Q-4MX.';
        applyChange.mockResolvedValueOnce({ ok: false, kind: 'problem', message: said });
        save(el, { type: 'saveRecord', kind: 'room', record: { id: 'r1', childCount: 10 }, token: 'p1' });
        await settle();
        expect(alertText(el)).toBe(said);
        expect(app(el).saved).toEqual({ token: 'p1', ok: false, error: said, said: null });
    });
});

describe('Kvell in Salesforce, the awkward moments', () => {
    test('SHOW-134 MSG-42 a call that fails on its own is answered as an outcome that can\'t be told, never as a clear refusal', async () => {
        const el = render();
        await flush();
        applyChange.mockImplementationOnce(() => Promise.reject({ body: { message: 'Read timed out' } }));
        save(el, { type: 'saveRecord', kind: 'room', record: { id: 'r1', name: 'Toddlers', childCount: 8, active: true, ageGroupIds: [] }, token: 'slow-1' });
        await settle();
        expect(app(el).saved).toMatchObject({ token: 'slow-1', ok: false, error: "That may not have saved. Please check before trying again." });
        sendMessages.mockImplementationOnce(() => Promise.reject({ body: { message: 'Read timed out' } }));
        save(el, { type: 'sendMessages', ids: ['m1'], token: 'send-1' });
        await settle();
        expect(app(el).saved).toMatchObject({ token: 'send-1', ok: false, error: "That may not have been sent. Please check Sent before sending again." });
        // A governor limit rolls everything back: a clear refusal, in Salesforce's words.
        applyChange.mockImplementationOnce(() => Promise.reject({ body: { message: 'System.LimitException: Apex CPU time limit exceeded' } }));
        save(el, { type: 'saveRecord', kind: 'room', record: { id: 'r1', name: 'Toddlers', childCount: 8, active: true, ageGroupIds: [] }, token: 'limit-1' });
        await settle();
        expect(app(el).saved).toMatchObject({ token: 'limit-1', ok: false, error: 'System.LimitException: Apex CPU time limit exceeded' });
        // A clear refusal keeps Salesforce's own words.
        applyChange.mockImplementationOnce(() => Promise.resolve({ ok: false, kind: 'refused', message: 'Name is too long.' }));
        save(el, { type: 'saveRecord', kind: 'room', record: { id: 'r1', name: 'Toddlers', childCount: 8, active: true, ageGroupIds: [] }, token: 'no-1' });
        await settle();
        expect(app(el).saved).toMatchObject({ token: 'no-1', ok: false, error: 'Name is too long.' });
    });

    test('SHOW-134 every change sent with a token is answered: one Kvell doesn\'t know, and one asked about first', async () => {
        const el = render();
        await flush();
        save(el, { type: 'nonsense', token: 'odd-1' });
        await settle();
        expect(app(el).saved).toEqual({ token: 'odd-1', ok: false, error: "That change wasn't saved.", said: null });
        applyChange.mockImplementationOnce(() => Promise.resolve({ ok: false, kind: 'ask', message: 'This saves 6 records.' }));
        save(el, { type: 'saveRecord', kind: 'room', record: { id: 'r1', name: 'Toddlers', childCount: 8, active: true, ageGroupIds: [] }, token: 'ask-1' });
        await settle();
        expect(app(el).saved).toMatchObject({ token: 'ask-1', ok: false, error: 'This saves 6 records.' });
    });

    test('the data says which dates it holds; a load already under way is not started twice', async () => {
        const el = render();
        await flush();
        expect(app(el).data.range).toEqual({ from: '2026-12-01', to: '2027-01-08' });
        let finish;
        loadCenter.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
        need(el, { date: '2027-02-01' });
        need(el, { date: '2027-02-02' });
        await flush();
        expect(loadCenter).toHaveBeenCalledTimes(2);
        finish(loaded(RECORDS));
        await flush();
        expect(app(el).data.range.from).toBe('2027-01-25');
    });

    test('ACT-4 a slow older load finishing last never replaces the newer one', async () => {
        const el = render();
        await flush();
        let finishOld;
        loadCenter.mockReturnValueOnce(new Promise((resolve) => (finishOld = resolve)));
        need(el, { date: '2027-02-01' });
        await flush();
        loadCenter.mockResolvedValueOnce(loaded({ ...RECORDS, rooms: [{ Id: 'r2', Name: 'Newer', Active__c: true, Child_Count__c: 4 }] }));
        need(el, { date: '2027-06-01' });
        await flush();
        finishOld(loaded(RECORDS));
        await flush();
        expect(app(el).data.rooms[0].name).toBe('Newer');
        loadCenter.mockReturnValueOnce(new Promise((resolve, reject) => (finishOld = reject)));
        need(el, { date: '2027-09-01' });
        await flush();
        loadCenter.mockResolvedValueOnce(loaded(RECORDS));
        need(el, { date: '2028-01-01' });
        await flush();
        finishOld(new Error('late failure'));
        await flush();
        expect(el.shadowRoot.querySelector('[role="alert"]')).toBeNull();
    });

    test("a time zone that isn't real is shown, and today falls back to UTC's date", async () => {
        loadCenter.mockResolvedValue(loaded({ ...RECORDS, centers: [{ ...RECORDS.centers[0], Time_Zone__c: 'Eastern' }] }));
        const el = render();
        await flush();
        expect(alertText(el)).toBe("The center's time zone isn't recognized, so today's date may be wrong. Please correct it in Setup.");
        expect(app(el).today).toBe('2026-12-08');
    });

    test('ACT-17 after midnight, today moves on when a screen is chosen or asks for records, loading what it needs', async () => {
        const el = render();
        await flush();
        expect(app(el).today).toBe('2026-12-07');
        expect(loadCenter).toHaveBeenCalledTimes(1);
        app(el).dispatchEvent(new CustomEvent('shown', { detail: { screen: 'home' } }));
        await flush();
        expect(app(el).today).toBe('2026-12-07');
        Date.now.mockReturnValue(Date.UTC(2026, 11, 8, 6, 0));
        app(el).dispatchEvent(new CustomEvent('shown', { detail: { screen: 'calendar' } }));
        await flush();
        expect(app(el).today).toBe('2026-12-08');
        expect(loadCenter).toHaveBeenCalledTimes(1);
        Date.now.mockReturnValue(Date.UTC(2026, 11, 9, 6, 0));
        need(el, { date: '2026-12-10' });
        await flush();
        expect(app(el).today).toBe('2026-12-09');
        expect(loadCenter).toHaveBeenCalledTimes(2);
        expect(loadCenter).toHaveBeenLastCalledWith({ fromDate: '2026-12-01', toDate: '2027-01-09' });
    });

    test('ACT-17 SHOW-16 left open on the home overnight, Grid the next morning opens the new today', async () => {
        const el = render();
        await flush();
        Date.now.mockReturnValue(Date.UTC(2026, 11, 8, 12, 0));
        app(el).shadowRoot.querySelector('c-kvell-nav').dispatchEvent(new CustomEvent('navigate', { detail: { screen: 'day' } }));
        await flush();
        expect(app(el).today).toBe('2026-12-08');
        expect(app(el).shadowRoot.querySelector('[data-action="choose-date"]').textContent).toBe('Tue, Dec 8, 2026');
        expect(app(el).shadowRoot.querySelector('c-kvell-daily-view').plan.date).toBe('2026-12-08');
    });

    test("ACT-17 with a time zone that isn't real, today still moves on (by UTC) and the warning isn't said twice", async () => {
        loadCenter.mockResolvedValue(loaded({ ...RECORDS, centers: [{ ...RECORDS.centers[0], Time_Zone__c: 'Eastern' }] }));
        const el = render();
        await flush();
        Date.now.mockReturnValue(Date.UTC(2026, 11, 9, 1, 0));
        app(el).dispatchEvent(new CustomEvent('shown', { detail: { screen: 'home' } }));
        await flush();
        expect(app(el).today).toBe('2026-12-09');
        expect(el.shadowRoot.querySelectorAll('[role="alert"]')).toHaveLength(1);
    });

    test('ACT-17 before anything is loaded, choosing a screen does nothing', async () => {
        loadCenter.mockReturnValue(new Promise(() => {}));
        const el = render();
        await flush(); // the screens draw once the rules are ready (ACT-1); the records are still loading
        app(el).dispatchEvent(new CustomEvent('shown', { detail: { screen: 'home' } }));
        expect(app(el).today).toBeUndefined();
    });

    test('HIST-1 ACT-50 HIST-5 a record saved on any screen is one change through the door, links as wanted, then a reload', async () => {
        loadCenter.mockResolvedValue(loaded({ ...RECORDS, roomAgeGroups: [{ Id: 'x1', Room__c: 'r1', Age_Group__c: 'g1' }] }));
        const el = render();
        await flush();
        save(el, { type: 'saveRecord', kind: 'room', record: { id: 'r1', name: 'Toddlers One', ageGroupIds: ['g2'] } });
        await settle();
        expect(doorCalls()[0]).toMatchObject({
            label: 'Changed Toddlers One', area: 'Rooms', action: 'Changed',
            steps: [
                { op: 'update', o: 'Kvell_Room__c', id: 'r1', fields: { Name: 'Toddlers One' }, name: 'Toddlers One' },
                { op: 'links', kind: 'roomAgeGroups', parent: 'r1', wanted: ['g2'], name: 'Toddlers One' }
            ]
        });
        expect(loadCenter).toHaveBeenCalledTimes(2);
        expect(loadCenter).toHaveBeenLastCalledWith({ fromDate: '2026-12-01', toDate: '2027-01-08' });
        // A new special day and its rooms in one change: the rooms name the day the first step makes.
        save(el, { type: 'saveRecord', kind: 'specialDay', record: { label: 'Trip', date: '2026-12-09', closed: true, roomIds: ['r1'] } });
        await settle();
        expect(doorCalls()[1]).toMatchObject({
            label: 'Added a special day, Trip on Wed, Dec 9', area: 'Setup', action: 'Added',
            steps: [
                { op: 'create', o: 'Kvell_Special_Day__c', ref: 'r0', fields: { Name: 'Trip', Date__c: '2026-12-09', Closed__c: true } },
                { op: 'links', kind: 'specialDayRooms', parent: '@r0', wanted: ['r1'] }
            ]
        });
        save(el, { type: 'saveRecord', kind: 'teacher', record: { name: 'New Teacher', role: 'assistant', active: true } });
        save(el, { type: 'removeRecord', kind: 'absence', id: 'a9' });
        await settle();
        expect(doorCalls()[2].steps).toEqual([{ op: 'create', o: 'Kvell_Teacher__c', ref: 'r0', fields: { Name: 'New Teacher', Role__c: 'Assistant', Active__c: true }, name: 'New Teacher' }]);
        expect(doorCalls()[3]).toMatchObject({ area: 'Absences', action: 'Removed', steps: [{ op: 'delete', o: 'Kvell_Absence__c', id: 'a9' }] });
        expect(loadCenter).toHaveBeenCalledTimes(5);
    });

    test('ACT-18 a cover removed goes through the door with its token, answered after the reload, refused in its own words', async () => {
        const el = render();
        await flush();
        save(el, { type: 'removeRecord', kind: 'cover', id: 'v9', token: 'cover-1' });
        await settle();
        expect(doorCalls()[0].steps).toEqual([{ op: 'delete', o: 'Kvell_Cover__c', id: 'v9', name: "(no name)'s cover in (no name)" }]);
        expect(loadCenter).toHaveBeenCalledTimes(2);
        expect(app(el).saved).toEqual({ token: 'cover-1', ok: true, error: null, said: null });
        applyChange.mockResolvedValueOnce({ ok: false, kind: 'refused', message: 'insufficient access rights on object id' });
        save(el, { type: 'removeRecord', kind: 'cover', id: 'v9', token: 'cover-2' });
        await settle();
        expect(app(el).saved).toEqual({ token: 'cover-2', ok: false, error: 'insufficient access rights on object id', said: null });
        expect(loadCenter).toHaveBeenCalledTimes(3);
    });

    test('ACT-50 a refused save before anything has loaded still reloads, around today', async () => {
        loadCenter.mockRejectedValueOnce(new Error('Offline'));
        const el = render();
        await flush();
        applyChange.mockResolvedValueOnce({ ok: false, kind: 'refused', message: 'That didn\'t go through. Please reload the page and try again.' });
        save(el, { type: 'removeRecord', kind: 'absence', id: 'a1' });
        await settle();
        expect(doorCalls()[0].seen).toBeNull();
        expect(loadCenter).toHaveBeenLastCalledWith({ fromDate: '2026-12-01', toDate: '2027-01-08' });
        expect(alertText(el)).toBe('That didn\'t go through. Please reload the page and try again.');
    });

    describe('HIST-2 TEACH-9 TEACH-11 a usual schedule changed in one action is one change, all or nothing, with one reload', () => {
        const created = { type: 'saveRecord', kind: 'usualBlock', record: { teacherId: 't1', kind: 'break', roomId: null, weekday: 2, start: '10:00', end: '10:15', effectiveFrom: '2026-12-07' } };
        const ended = { type: 'saveRecord', kind: 'usualBlock', record: { id: 'u1', effectiveUntil: '2026-12-06' } };
        const removed = { type: 'removeRecord', kind: 'usualBlock', id: 'u2' };

        test('the new block, then the old one ended, then a block removed, as steps of one change, then one reload', async () => {
            const el = render();
            await flush();
            save(el, { type: 'saveRecords', changes: [created, ended, removed] });
            await settle();
            expect(applyChange).toHaveBeenCalledTimes(1);
            const change = doorCalls()[0];
            expect(change.steps.map((s) => [s.op, s.o, s.id])).toEqual([
                ['create', 'Kvell_Usual_Block__c', undefined],
                ['update', 'Kvell_Usual_Block__c', 'u1'],
                ['delete', 'Kvell_Usual_Block__c', 'u2']
            ]);
            expect(change).toMatchObject({ label: "Changed Ana Example's usual schedule", area: 'Schedules', action: 'Changed' });
            expect(loadCenter).toHaveBeenCalledTimes(2);
        });

        test('refused: nothing of it is saved (the door takes it all back), the refusal is shown and the records reload', async () => {
            const el = render();
            await flush();
            applyChange.mockResolvedValueOnce({ ok: false, kind: 'refused', message: 'End Time must be after Start Time.' });
            save(el, { type: 'saveRecords', changes: [created, ended, removed] });
            await settle();
            expect([applyChange.mock.calls.length, loadCenter.mock.calls.length]).toEqual([1, 2]);
            expect(alertText(el)).toBe('End Time must be after Start Time.');
        });
    });

    describe('LEAVE-11 an Accept is one change: every absence, then the request, then one reload', () => {
        const absence = (date) => ({ type: 'saveRecord', kind: 'absence', record: { teacherId: 't1', date, start: null, end: null, reason: 'Sick' } });
        const request = { type: 'saveRecord', kind: 'request', record: { id: 'q1', status: 'accepted', checked: true } };

        test('every absence, then the request, named as the Accept it is, never with the reason (D25)', async () => {
            loadCenter.mockResolvedValue(loaded({ ...RECORDS, requests: [{ Id: 'q1', Teacher__c: 't1', Status__c: 'New', Kind__c: 'Sick' }] }));
            const el = render();
            await flush();
            save(el, { type: 'saveRecords', changes: [absence('2026-12-09'), absence('2026-12-10'), request] });
            await settle();
            const change = doorCalls()[0];
            expect(change.steps.map((s) => s.fields.Date__c ?? s.fields.Status__c)).toEqual(['2026-12-09', '2026-12-10', 'Accepted']);
            expect(change.steps[2]).toMatchObject({ op: 'update', id: 'q1', fields: { Status__c: 'Accepted', Checked__c: true } });
            expect(change).toMatchObject({ label: "Accepted Ana Example's request, 2 absences recorded", area: 'Requests' });
            expect(change.label).not.toContain('Sick');
            expect(loadCenter).toHaveBeenCalledTimes(2);
            expect(el.shadowRoot.querySelector('[role="alert"]')).toBeNull();
        });

        test('a change with a token is answered for that token once it and its reload are done', async () => {
            const el = render();
            await flush();
            save(el, { type: 'saveRecords', changes: [absence('2026-12-09'), request], token: 'accept-1' });
            await settle();
            expect(app(el).saved).toEqual({ token: 'accept-1', ok: true, error: null, said: null });
            applyChange.mockResolvedValueOnce({ ok: false, kind: 'refused', message: 'Insufficient access to create absences.' });
            save(el, { type: 'saveRecords', changes: [absence('2026-12-10'), request], token: 'accept-2' });
            await settle();
            expect(app(el).saved).toEqual({ token: 'accept-2', ok: false, error: 'Insufficient access to create absences.', said: null });
            save(el, request);
            await settle();
            expect(app(el).saved.token).toBe('accept-2');
        });

        test('a save failing and its reload failing too (no network) is still answered, so the screen never waits for ever', async () => {
            const el = render();
            await flush();
            applyChange.mockRejectedValueOnce(new Error('Failed to fetch'));
            loadCenter.mockRejectedValueOnce(new Error('Failed to fetch'));
            save(el, { type: 'saveRecords', changes: [absence('2026-12-09'), request], token: 'accept-1' });
            await settle();
            // No network: whether it saved can't be told, said as such (SHOW-134).
            expect(app(el).saved).toEqual({ token: 'accept-1', ok: false, error: "That may not have saved. Please check before trying again.", said: null });
            expect(alertText(el)).toBe("That may not have saved. Please check before trying again.");
        });

        test("ACT-13 a load asked for during a save's reload is waited for: the answer and the next change come only once records read after the save are held", async () => {
            const el = render();
            await flush();
            const finish = [];
            loadCenter.mockImplementation(() => new Promise((resolve) => finish.push(resolve)));
            const withAbsence = { ...RECORDS, absences: [{ Id: 'a1', Teacher__c: 't1', Date__c: '2026-12-09' }] };
            save(el, { type: 'saveRecords', changes: [absence('2026-12-09'), request], token: 'accept-1' });
            save(el, { type: 'saveRecord', kind: 'room', record: { id: 'r1', childCount: 9 } });
            await flush();
            expect(finish).toHaveLength(1); // the Accept's own reload
            need(el, { date: '2027-02-01' });
            await flush();
            finish[0](loaded(RECORDS));
            await flush();
            expect(app(el).saved).toBeUndefined();
            expect(applyChange).toHaveBeenCalledTimes(1);
            need(el, { date: '2027-06-01' });
            await flush();
            finish[1](loaded(RECORDS));
            await flush();
            expect(app(el).saved).toBeUndefined();
            finish[2](loaded(withAbsence));
            await settle();
            expect(app(el).saved).toEqual({ token: 'accept-1', ok: true, error: null, said: null });
            expect(app(el).data.absences.map((a) => a.id)).toEqual(['a1']);
            // Only now does the next change go.
            expect(applyChange).toHaveBeenCalledTimes(2);
            expect(doorCalls()[1].steps[0]).toMatchObject({ op: 'update', id: 'r1' });
        });

        test('saves run one at a time: a save sent just before an Accept reloads before the Accept starts', async () => {
            const el = render();
            await flush();
            const order = [];
            let finishFirstReload;
            applyChange.mockImplementation(({ change }) => {
                order.push(`door ${JSON.parse(change).steps.length}`);
                return Promise.resolve({ ok: true, entryId: 'e', ids: {} });
            });
            loadCenter.mockImplementationOnce(() => {
                order.push('reload');
                return new Promise((resolve) => (finishFirstReload = () => resolve(loaded(RECORDS))));
            });
            loadCenter.mockImplementation(() => {
                order.push('reload');
                return Promise.resolve(loaded(RECORDS));
            });
            save(el, { type: 'saveRecord', kind: 'request', record: { id: 'q1', checked: true } });
            save(el, { type: 'saveRecords', changes: [absence('2026-12-09'), request], token: 'accept-1' });
            await settle();
            expect(order).toEqual(['door 1', 'reload']);
            expect(app(el).saved).toBeUndefined();
            finishFirstReload();
            await settle();
            expect(order).toEqual(['door 1', 'reload', 'door 2', 'reload']);
            expect(app(el).saved).toEqual({ token: 'accept-1', ok: true, error: null, said: null });
        });
    });

    test('LEAVE-22 a date held but a last day that is not loads around the date, so both are held', async () => {
        const el = render();
        await flush();
        need(el, { date: '2026-12-28', to: '2027-01-20' });
        await flush();
        expect(loadCenter).toHaveBeenLastCalledWith({ fromDate: '2026-12-01', toDate: '2027-01-28' });
        need(el, { date: '2026-12-28', to: '2027-01-25' });
        await flush();
        expect(loadCenter).toHaveBeenCalledTimes(2);
    });

    test("SHOW-22 a date held but a first day that is not loads around the date, so today's week and month are held again", async () => {
        const el = render();
        await flush();
        need(el, { date: '2026-12-07', from: '2026-12-01', to: '2027-01-07' });
        await flush();
        expect(loadCenter).toHaveBeenCalledTimes(1);
        need(el, { date: '2027-01-02', to: '2027-02-02' });
        await flush();
        expect(loadCenter).toHaveBeenLastCalledWith({ fromDate: '2026-12-26', toDate: '2027-02-02' });
        need(el, { date: '2026-12-28', from: '2026-12-01', to: '2027-01-28' });
        await flush();
        expect(loadCenter).toHaveBeenLastCalledWith({ fromDate: '2026-12-01', toDate: '2027-01-28' });
    });

    describe('saves meeting loads that fail or are under way', () => {
        test("ACT-13 SHOW-22 a save made while a screen's load is under way reloads the dates that load asked for, so they still arrive", async () => {
            const el = render();
            await settle();
            let finishLater;
            loadCenter.mockReturnValueOnce(new Promise((resolve) => (finishLater = resolve)));
            need(el, { date: '2027-02-15' });
            await flush();
            save(el, { type: 'saveRecord', kind: 'teacher', record: { id: 't1', mobile: '555-0100' } });
            await settle();
            finishLater(loaded(RECORDS));
            await settle();
            expect(loadCenter).toHaveBeenLastCalledWith({ fromDate: '2027-02-01', toDate: '2027-03-18' });
            const range = app(el).data.range;
            expect('2027-02-15' >= range.from && '2027-02-15' <= range.to).toBe(true);
        });

        test('ACT-8 ACT-13 when a newer load fails after a save, the records are loaded once more before the save is answered', async () => {
            const el = render();
            await settle();
            const after = { ...RECORDS, roomAgeGroups: [{ Id: 'l1', Room__c: 'r1', Age_Group__c: 'g1' }] };
            let finishReload;
            let failOther;
            loadCenter
                .mockReturnValueOnce(new Promise((resolve) => (finishReload = resolve)))
                .mockReturnValueOnce(new Promise((resolve, reject) => (failOther = reject)))
                .mockResolvedValue(loaded(after));
            save(el, { type: 'saveRecord', kind: 'room', record: { id: 'r1', ageGroupIds: ['g1'] }, token: 'tok1' });
            await settle();
            need(el, { date: '2027-02-15' });
            await flush();
            finishReload(loaded(after));
            await settle();
            expect(app(el).saved).toBeUndefined();
            failOther({ body: { message: 'Network unavailable' } });
            await settle();
            expect(loadCenter).toHaveBeenLastCalledWith({ fromDate: '2027-02-01', toDate: '2027-03-18' });
            expect(app(el).saved).toEqual({ token: 'tok1', ok: true, error: null, said: null });
            expect(app(el).data.rooms[0].ageGroupIds).toEqual(['g1']);
            expect(alertText(el)).toBeUndefined();
        });

        test("ACT-14 when nothing could be loaded as Kvell opened, Try again loads today's records again", async () => {
            loadCenter.mockRejectedValueOnce({ body: { message: 'Network unavailable' } });
            const el = render();
            await settle();
            expect(alertText(el)).toBe("Kvell didn't answer. Check the internet connection.");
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
            loadCenter.mockResolvedValue(loaded({ ...RECORDS, centers: [{ ...RECORDS.centers[0], Time_Zone__c: 'Pacific/Auckland' }] }));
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

    test('IMPORT-32 MSG-31 an import made during the first setup goes through the door but drafts nothing; the screens know who is signed in', async () => {
        const block = { teacherId: 't1', kind: 'room', roomId: 'r1', weekday: 1, start: '07:00', end: '12:00', effectiveFrom: '2026-12-07', effectiveUntil: null };
        const withBlock = { ...RECORDS, usualBlocks: [{ Id: 'u1', Teacher__c: 't1', Kind__c: 'Room', Room__c: 'r1', Weekday__c: 'Monday', Start_Time__c: '07:00:00.000Z', End_Time__c: '12:00:00.000Z', Effective_From__c: '2026-12-07' }] };
        let held = RECORDS;
        loadCenter.mockImplementation(() => Promise.resolve(loaded(held)));
        applyChange.mockImplementation(() => {
            held = withBlock;
            return Promise.resolve({ ok: true, entryId: `e${++entries}`, ids: {} });
        });
        const el = render();
        await flush();
        expect(app(el).data.me).toBeTruthy();
        save(el, { type: 'saveRecords', changes: [{ type: 'saveRecord', kind: 'usualBlock', record: block }], token: 'imp-1', firstSetup: true });
        await settle();
        expect(doorCalls()).toHaveLength(1);
        expect(doorCalls()[0].area).toBe('Schedules');
        expect(app(el).saved).toEqual({ token: 'imp-1', ok: true, error: null, said: null });
        expect(loadCenter).toHaveBeenCalledTimes(2); // opening, after the import's phase: no drafts to reload for
    });

    test("a saved cover drafts its teacher's message through the door as a change of its own, then the records load again; nothing is sent", async () => {
        let held = RECORDS;
        loadCenter.mockImplementation(() => Promise.resolve(loaded(held)));
        applyChange.mockImplementationOnce(() => {
            held = covered;
            return Promise.resolve({ ok: true, entryId: 'e1', ids: { cover: 'v1' } });
        });
        const el = render();
        await flush();
        save(el, { type: 'addCover', cover: COVER, token: 'k1' });
        await settle();
        const drafts = doorCalls()[1];
        expect(drafts).toMatchObject({ label: 'Drafted a message to Ana Example on Mon, Dec 7', area: 'Messages', action: 'Added', seen: SEEN });
        expect(drafts.steps).toHaveLength(1);
        expect(drafts.steps[0].fields).toMatchObject({ Teacher__c: 't1', Date__c: '2026-12-07', Status__c: 'Draft', Kind__c: 'New', Channel__c: 'Copy', Edited__c: false });
        expect(drafts.steps[0].fields.Body__c).toContain("now covering Toddlers 1 (you weren't on the plan then)");
        expect(loadCenter).toHaveBeenCalledTimes(3); // opening, after the cover, after the draft
        expect(sendMessages).not.toHaveBeenCalled();
        expect(app(el).saved).toEqual({ token: 'k1', ok: true, error: null, said: null });
    });

    test("a draft that can't be saved is said, after the change itself, which still counts as saved", async () => {
        let held = RECORDS;
        loadCenter.mockImplementation(() => Promise.resolve(loaded(held)));
        applyChange
            .mockImplementationOnce(() => {
                held = covered;
                return Promise.resolve({ ok: true, entryId: 'e1', ids: {} });
            })
            .mockResolvedValueOnce({ ok: false, kind: 'refused', message: 'Insufficient access' })
            .mockRejectedValueOnce({ body: { message: 'No network' } });
        const el = render();
        await flush();
        save(el, { type: 'addCover', cover: COVER, token: 'k2' });
        await settle();
        expect(el.shadowRoot.querySelector('.error').textContent).toBe("A message couldn't be drafted: Insufficient access.");
        expect(app(el).saved).toEqual({ token: 'k2', ok: true, error: null, said: null });
    });

    test("SHOW-134 a draft nobody can tell was saved is never called a failure", async () => {
        let held = RECORDS;
        loadCenter.mockImplementation(() => Promise.resolve(loaded(held)));
        applyChange
            .mockImplementationOnce(() => {
                held = covered;
                return Promise.resolve({ ok: true, entryId: 'e1', ids: {} });
            })
            .mockRejectedValueOnce({ body: { message: 'Read timed out' }, status: 0 });
        const el = render();
        await flush();
        save(el, { type: 'addCover', cover: COVER, token: 'k4' });
        await settle();
        expect(el.shadowRoot.querySelector('.error').textContent).toBe('A message may not have been drafted. Please check To send.');
    });

    test('a refused change and its own drafting problem are both said', async () => {
        let held = RECORDS;
        loadCenter.mockImplementation(() => Promise.resolve(loaded(held)));
        const el = render();
        await flush();
        // The change is refused, yet the records now hold a cover (saved by someone else): what really changed is told.
        applyChange
            .mockImplementationOnce(() => {
                held = covered;
                return Promise.resolve({ ok: false, kind: 'changed', message: 'Not this one.' });
            })
            .mockRejectedValueOnce({ body: { message: 'No drafts' } });
        save(el, { type: 'saveRecord', kind: 'cover', record: { id: 'v1', ...COVER }, token: 'k3' });
        await settle();
        expect(el.shadowRoot.querySelector('.error').textContent).toBe("Not this one. A message couldn't be drafted: No drafts.");
    });

    test("HIST-14 Send asks Kvell's Apex to send those messages with the words its history keeps, then loads again and answers the token; a refusal is said", async () => {
        sendMessages.mockResolvedValue([]);
        const el = render();
        await flush();
        save(el, { type: 'sendMessages', ids: ['m1', 'm2'], token: 's1' });
        await settle();
        expect(sendMessages).toHaveBeenCalledWith({ messageIds: ['m1', 'm2'], label: 'Sent 2 messages' });
        expect(loadCenter).toHaveBeenCalledTimes(2);
        expect(app(el).saved).toEqual({ token: 's1', ok: true, error: null, said: null });
        // A send is never offered to Undo.
        expect(app(el).undoable).toBeNull();
        sendMessages.mockRejectedValue({ body: { message: "You don't have access to Kvell." } });
        save(el, { type: 'sendMessages', ids: ['m1'], token: 's2' });
        await settle();
        expect(app(el).saved).toEqual({ token: 's2', ok: false, error: "You don't have access to Kvell.", said: null });
        expect(applyChange).not.toHaveBeenCalled();
    });
});

describe('R15 HIST-7 HIST-8 HIST-9 Undo in Salesforce', () => {
    const COVER = { teacherId: 't1', roomId: 'r1', date: '2026-12-07', start: '09:00', end: '10:00' };
    const coverRecord = { Id: 'v1', Teacher__c: 't1', Room__c: 'r1', Date__c: '2026-12-07', Start_Time__c: '09:00:00.000Z', End_Time__c: '10:00:00.000Z' };

    test("this tab's changes are undone one at a time, newest first, each said; then there is nothing to undo", async () => {
        const el = render();
        await flush();
        expect(app(el).undoable).toBeNull();
        save(el, { type: 'addCover', cover: COVER });
        await settle();
        save(el, { type: 'saveRecord', kind: 'room', record: { id: 'r1', childCount: 10 } });
        await settle();
        expect(app(el).undoable).toMatchObject({ label: 'Changed Toddlers 1' });
        applyChange.mockResolvedValueOnce({ ok: true, entryId: 'u1', said: 'Undone: changed Toddlers 1.', touched: [] });
        save(el, { type: 'undo', token: 'undo-1' });
        await settle();
        expect(doorCalls().at(-1)).toEqual({ undo: 'e2', words: {} });
        expect(app(el).saved).toEqual({ token: 'undo-1', ok: true, error: null, said: 'Undone: changed Toddlers 1.' });
        expect(app(el).undoable).toMatchObject({ label: 'Added a cover, Ana Example in Toddlers 1 on Mon, Dec 7, 9:00 AM to 10:00 AM' });
        // An undo's own answer is said by the frame beside Undo, never twice in the alert.
        expect(alertText(el)).toBeUndefined();
        applyChange.mockResolvedValueOnce({ ok: true, entryId: 'u2', said: 'Undone: added a cover.', touched: [] });
        save(el, { type: 'undo', token: 'undo-2' });
        await settle();
        expect(doorCalls().at(-1)).toEqual({ undo: 'e1', words: {} });
        expect(app(el).undoable).toBeNull();
        const calls = applyChange.mock.calls.length;
        save(el, { type: 'undo', token: 'undo-3' });
        await settle();
        expect(applyChange).toHaveBeenCalledTimes(calls);
        expect(app(el).saved).toEqual({ token: 'undo-3', ok: false, error: 'Nothing to undo.', said: null });
    });

    test('an undo refused because someone changed it since is said, and the next Undo goes to the change before; a problem keeps it', async () => {
        const el = render();
        await flush();
        save(el, { type: 'saveRecord', kind: 'room', record: { id: 'r1', childCount: 9 } });
        await settle();
        save(el, { type: 'saveRecord', kind: 'room', record: { id: 'r1', childCount: 10 } });
        await settle();
        applyChange.mockRejectedValueOnce(new Error('Failed to fetch'));
        save(el, { type: 'undo', token: 'u1' });
        await settle();
        expect(app(el).saved).toMatchObject({ token: 'u1', ok: false, error: "That may not have saved. Please check before trying again." });
        expect(doorCalls().at(-1).undo).toBe('e2');
        const said = 'Jordan changed Toddlers 1 at 9:20 AM after your change. Nothing was undone.';
        applyChange.mockResolvedValueOnce({ ok: false, kind: 'changed', message: said });
        save(el, { type: 'undo', token: 'u2' });
        await settle();
        expect(doorCalls().at(-1).undo).toBe('e2');
        expect(app(el).saved).toEqual({ token: 'u2', ok: false, error: said, said: null });
        save(el, { type: 'undo', token: 'u3' });
        await settle();
        expect(doorCalls().at(-1).undo).toBe('e1');
    });

    test("undoing a cover whose message was already sent leaves an Update draft, through Kvell's own drafting", async () => {
        const sent = { Id: 'm1', Teacher__c: 't1', Date__c: '2026-12-07', Status__c: 'Sent', Kind__c: 'New', Channel__c: 'Copy', Body__c: 'You are covering', Before__c: '[]' };
        let held = { ...RECORDS, covers: [coverRecord], messages: [sent] };
        loadCenter.mockImplementation(() => Promise.resolve(loaded(held)));
        const el = render();
        await flush();
        save(el, { type: 'saveRecord', kind: 'room', record: { id: 'r1', childCount: 9 } });
        await settle();
        applyChange.mockImplementationOnce(() => {
            held = { ...RECORDS, covers: [], messages: [sent] };
            return Promise.resolve({ ok: true, entryId: 'u1', said: 'Undone.', touched: [{ o: 'Kvell_Cover__c', id: 'v1', op: 'delete', before: {}, after: null }] });
        });
        save(el, { type: 'undo', token: 'undo-1' });
        await settle();
        const drafts = doorCalls().at(-1);
        expect(drafts.area).toBe('Messages');
        expect(drafts.steps[0].fields).toMatchObject({ Teacher__c: 't1', Date__c: '2026-12-07', Status__c: 'Draft', Kind__c: 'Update' });
    });
});

describe('HIST-11 D93 changes made elsewhere', () => {
    const elsewhere = [
        { id: 'x2', label: 'Added a cover', area: 'Covers', action: 'Added', by: 'Jordan', byId: 'u2' },
        { id: 'x1', label: 'Added a cover', area: 'Covers', action: 'Added', by: 'Jordan', byId: 'u2' }
    ];

    test('asked every 20 seconds and on focus while in view: changes this tab didn\'t make reload quietly and are said', async () => {
        const every = jest.spyOn(window, 'setInterval');
        const el = render();
        await settle();
        const look = every.mock.calls.find((c) => c[1] === 20000)[0];
        changesSince.mockResolvedValueOnce({ now: '2026-12-08T03:00:20.000Z', me: 'u1', entries: [] });
        look();
        await settle();
        expect(changesSince).toHaveBeenLastCalledWith({ since: SEEN });
        expect(loadCenter).toHaveBeenCalledTimes(1);
        expect(app(el).notice).toBeNull();
        changesSince.mockResolvedValueOnce({ now: '2026-12-08T03:00:40.000Z', me: 'u1', entries: elsewhere });
        window.dispatchEvent(new Event('focus'));
        await settle();
        expect(changesSince).toHaveBeenCalledWith({ since: '2026-12-08T03:00:20.000Z' });
        expect(loadCenter).toHaveBeenCalledTimes(2);
        expect(app(el).notice).toEqual({ text: 'Updated by Jordan: 2 covers added.' });
        // Told once: the same entries again (the same second) are not said again.
        changesSince.mockResolvedValueOnce({ now: '2026-12-08T03:01:00.000Z', me: 'u1', entries: elsewhere });
        look();
        await settle();
        expect(loadCenter).toHaveBeenCalledTimes(2);
    });

    test('SHOW-134 what was refused stays said through the reads nobody asked for, one that fails said after it, until the next change', async () => {
        const el = render();
        await settle();
        applyChange.mockResolvedValueOnce({ ok: false, kind: 'refused', message: 'Name is too long.' });
        save(el, { type: 'saveRecord', kind: 'room', record: { id: 'r1', childCount: 9 } });
        await settle();
        const look = async (id) => {
            changesSince.mockResolvedValueOnce({ now: '2026-12-08T03:00:40.000Z', me: 'u1', entries: [{ ...elsewhere[0], id }] });
            const reads = loadCenter.mock.calls.length;
            window.dispatchEvent(new Event('focus'));
            await settle();
            expect(loadCenter.mock.calls.length).toBe(reads + 1);
        };
        await look('x3');
        expect(alertText(el)).toBe('Name is too long.');
        loadCenter.mockRejectedValueOnce(new Error('The records could not be read.'));
        await look('x4');
        expect(alertText(el)).toBe('Name is too long. The records could not be read.');
        await look('x5');
        expect(alertText(el)).toBe('Name is too long.');
        save(el, { type: 'saveRecord', kind: 'room', record: { id: 'r1', childCount: 9 } });
        await settle();
        expect(alertText(el)).toBeUndefined();
    });

    test("this tab's own changes are never said as someone else's, and a failed look is quietly tried again", async () => {
        const every = jest.spyOn(window, 'setInterval');
        const el = render();
        await settle();
        save(el, { type: 'saveRecord', kind: 'room', record: { id: 'r1', childCount: 9 } });
        await settle();
        const look = every.mock.calls.find((c) => c[1] === 20000)[0];
        changesSince.mockResolvedValueOnce({ now: '2026-12-08T03:00:40.000Z', me: 'u1', entries: [{ id: 'e1', area: 'Rooms', action: 'Changed', by: 'Dana', byId: 'u1' }] });
        look();
        await settle();
        expect(app(el).notice).toBeNull();
        changesSince.mockRejectedValueOnce(new Error('Failed to fetch'));
        look();
        await settle();
        expect(alertText(el)).toBeUndefined();
        changesSince.mockResolvedValueOnce({ now: '2026-12-08T03:01:00.000Z', me: 'u1', entries: [{ id: 'z1', area: 'Absences', action: 'Added', by: 'Dana', byId: 'u1' }] });
        look();
        await settle();
        expect(app(el).notice).toEqual({ text: 'Updated from your other window: 1 absence recorded.' });
    });

    test('not asked while the tab is hidden, while a change is saving, or once Kvell is closed', async () => {
        const every = jest.spyOn(window, 'setInterval');
        const el = render();
        await settle();
        const look = every.mock.calls.find((c) => c[1] === 20000)[0];
        const asked = changesSince.mock.calls.length;
        const visibility = jest.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
        look();
        document.dispatchEvent(new Event('visibilitychange'));
        await settle();
        expect(changesSince).toHaveBeenCalledTimes(asked);
        visibility.mockReturnValue('visible');
        let finish;
        applyChange.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
        save(el, { type: 'saveRecord', kind: 'room', record: { id: 'r1', childCount: 9 } });
        await flush();
        look();
        await flush();
        expect(changesSince).toHaveBeenCalledTimes(asked);
        finish({ ok: true, entryId: 'e9', ids: {} });
        await settle();
        const afterSave = changesSince.mock.calls.length;
        document.body.removeChild(el);
        window.dispatchEvent(new Event('focus'));
        await settle();
        expect(changesSince).toHaveBeenCalledTimes(afterSave);
    });

    /** Salesforce stood in for by the in-memory door, which refuses a change over a record saved since it was read. */
    function overDoor() {
        const door = memoryDoor(JSON.parse(JSON.stringify(RECORDS)), { start: NOW, me: 'u1', users: { u1: 'Dana', u2: 'Jordan' } });
        loadCenter.mockImplementation(async ({ fromDate, toDate }) => door.load(fromDate, toDate));
        applyChange.mockImplementation(async ({ change }) => door.apply(change));
        changesSince.mockImplementation(async ({ since }) => {
            const from = Math.floor(Date.parse(since) / 1000) * 1000;
            return { now: door.now(), me: 'u1', entries: door.history.filter((e) => Date.parse(e.at) >= from).map((e) => ({ id: e.id, byId: e.byId })) };
        });
        return door;
    }

    test('D93 HIST-3 two quick saves of the admin\'s own to one record: both save, the second never refused over the first', async () => {
        const door = overDoor();
        const el = render();
        await settle();
        save(el, { type: 'saveRecord', kind: 'room', record: { id: 'r1', childCount: 9 }, token: 'one' });
        save(el, { type: 'saveRecord', kind: 'room', record: { id: 'r1', name: 'Toddlers 1 (east)' }, token: 'two' });
        await settle();
        expect(app(el).saved).toMatchObject({ token: 'two', ok: true });
        expect(alertText(el)).toBeUndefined();
        expect(door.records.rooms[0]).toMatchObject({ Child_Count__c: 9, Name: 'Toddlers 1 (east)' });
        const [first, second] = doorCalls().map((c) => c.seen);
        expect(first).toBe(SEEN);
        expect(second > SEEN).toBe(true); // moved on to the re-read after the tab's own first change
    });

    test('D93 HIST-3 the admin\'s save, then another admin\'s, then a second save worked out before both: refused, nothing overwritten', async () => {
        const door = overDoor();
        applyChange.mockImplementation(async ({ change }) => {
            const answer = door.apply(change);
            // Jordan saves the same room right after the first change.
            if (door.history.length === 1) door.apply({ label: 'Changed Toddlers 1', seen: door.now(), steps: [{ op: 'update', o: 'Kvell_Room__c', id: 'r1', fields: { Child_Count__c: 12 }, name: 'Toddlers 1' }] }, { by: 'u2' });
            return answer;
        });
        const el = render();
        await settle();
        save(el, { type: 'saveRecord', kind: 'room', record: { id: 'r1', childCount: 9 } });
        save(el, { type: 'saveRecord', kind: 'room', record: { id: 'r1', childCount: 10 }, token: 'two' });
        await settle();
        expect(app(el).saved).toMatchObject({ token: 'two', ok: false, error: expect.stringMatching(/^Jordan changed Toddlers 1 at \d+:\d\d [AP]M since you opened it\. Nothing was saved\.$/) });
        expect(doorCalls().map((c) => c.seen)).toEqual([SEEN, SEEN]);
        expect(door.records.rooms[0].Child_Count__c).toBe(12);
    });

    test('ACT-50 a change that can\'t be put together is said and answered, and the tab goes on looking for changes', async () => {
        const every = jest.spyOn(window, 'setInterval');
        const el = render();
        await settle();
        const look = every.mock.calls.find((c) => c[1] === 20000)[0];
        save(el, { type: 'saveRecord', kind: 'payroll', record: {}, token: 'odd-1' });
        await settle();
        expect(applyChange).not.toHaveBeenCalled();
        expect(alertText(el)).toBe('Not a kind Kvell saves: payroll');
        expect(app(el).saved).toEqual({ token: 'odd-1', ok: false, error: 'Not a kind Kvell saves: payroll', said: null });
        const asked = changesSince.mock.calls.length;
        look();
        await settle();
        expect(changesSince).toHaveBeenCalledTimes(asked + 1);
    });

    test('ACT-50 a refusal with no words of its own is still said as a refusal, never as saved', async () => {
        const el = render();
        await settle();
        applyChange.mockResolvedValueOnce({ ok: false });
        save(el, { type: 'saveRecord', kind: 'room', record: { id: 'r1', childCount: 9 }, token: 'quiet-1' });
        await settle();
        expect(app(el).saved).toEqual({ token: 'quiet-1', ok: false, error: 'Something went wrong. Please try again.', said: null });
        expect(alertText(el)).toBe('Something went wrong. Please try again.');
    });
});

describe('R16 HIST-12 History, in Setup, in Salesforce', () => {
    const askHistory = (el, detail) => app(el).dispatchEvent(new CustomEvent('needhistory', { detail }));

    test("a day's history is read from Salesforce and handed to the screen; a failure is said; an answer for another day is dropped", async () => {
        const el = render();
        await flush();
        loadHistory.mockResolvedValueOnce({ entries: [{ id: 'h1', label: 'Added a cover' }], more: true, me: 'u1' });
        askHistory(el, { day: '2026-12-07', area: null });
        await Promise.resolve();
        expect(app(el).history).toMatchObject({ day: '2026-12-07', loading: true });
        await settle();
        expect(loadHistory).toHaveBeenCalledWith({ day: '2026-12-07', area: null });
        expect(app(el).history).toEqual({ day: '2026-12-07', area: null, entries: [{ id: 'h1', label: 'Added a cover' }], more: true, me: 'u1', loading: false });
        loadHistory.mockRejectedValueOnce({ body: { message: 'Choose a day.' } });
        askHistory(el, { day: '2026-12-06', area: 'Covers' });
        await settle();
        expect(app(el).history).toMatchObject({ day: '2026-12-06', area: 'Covers', loading: false, error: 'Choose a day.' });
        let finish;
        loadHistory.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
        askHistory(el, { day: '2026-12-05' });
        loadHistory.mockResolvedValueOnce({ entries: [], more: false, me: 'u1' });
        askHistory(el, { day: '2026-12-04' });
        await settle();
        finish({ entries: [{ id: 'old' }], more: false });
        await settle();
        expect(app(el).history).toMatchObject({ day: '2026-12-04', entries: [] });
    });
});
