// What the frame says is wrong (SHOW-134): a refusal, until the next change of any kind begins or another location is chosen, and what a
// read says of itself, until the next read that works, neither ever written into the other. The last tests read the frame's own code: they
// catch an Apex method, an event from the screens or a kind of work not listed here. They don't catch a new way to a listed Apex method that
// comes by none of these. Salesforce is the in-memory door over three invented locations.
import fs from 'fs';
import path from 'path';
import KvellSalesforceApp from 'c/kvellSalesforceApp';
import loadCenter from '@salesforce/apex/KvellController.loadCenter';
import applyChange from '@salesforce/apex/KvellController.applyChange';
import changesSince from '@salesforce/apex/KvellController.changesSince';
import loadHistory from '@salesforce/apex/KvellController.loadHistory';
import sendMessages from '@salesforce/apex/KvellController.sendMessages';
import whoCanOpen from '@salesforce/apex/KvellAccess.whoCanOpen';
import peoplePage from '@salesforce/apex/KvellPeople.page';
import peopleOlder from '@salesforce/apex/KvellPeople.older';
import peopleChange from '@salesforce/apex/KvellPeople.change';
import peopleFinish from '@salesforce/apex/KvellPeople.finish';
import peopleFindToErase from '@salesforce/apex/KvellPeople.findToErase';
import personJobs from '@salesforce/apex/KvellOnePerson.jobsOf';
import personChange from '@salesforce/apex/KvellOnePerson.save';
import movePage from '@salesforce/apex/KvellMove.page';
import moveChange from '@salesforce/apex/KvellMove.change';
import readLink from '@salesforce/apex/KvellFormLink.readLink';
import replaceLink from '@salesforce/apex/KvellFormLink.replaceLink';
import readPart from '@salesforce/apex/KvellFile.readPart';
import soFar from '@salesforce/apex/KvellFile.soFar';
import { memoryDoor } from 'kvell-door/memoryDoor';
import { recordsOfLocations } from 'kvell-test/previewCenter';
import { exampleLocations } from 'kvell-test/centers/locations';
import { flushTask, resetPage, mount } from 'kvell-test/testSupport';

jest.mock('@salesforce/apex/KvellController.loadCenter', () => ({ default: jest.fn() }), { virtual: true });
jest.mock('@salesforce/apex/KvellController.applyChange', () => ({ default: jest.fn() }), { virtual: true });
jest.mock('@salesforce/apex/KvellController.changesSince', () => ({ default: jest.fn() }), { virtual: true });
jest.mock('@salesforce/apex/KvellController.loadHistory', () => ({ default: jest.fn() }), { virtual: true });
jest.mock('@salesforce/apex/KvellController.sendMessages', () => ({ default: jest.fn() }), { virtual: true });
jest.mock('@salesforce/apex/KvellAccess.whoCanOpen', () => ({ default: jest.fn() }), { virtual: true });
jest.mock('@salesforce/apex/KvellPeople.page', () => ({ default: jest.fn() }), { virtual: true });
jest.mock('@salesforce/apex/KvellPeople.older', () => ({ default: jest.fn() }), { virtual: true });
jest.mock('@salesforce/apex/KvellPeople.change', () => ({ default: jest.fn() }), { virtual: true });
jest.mock('@salesforce/apex/KvellPeople.finish', () => ({ default: jest.fn() }), { virtual: true });
jest.mock('@salesforce/apex/KvellPeople.findToErase', () => ({ default: jest.fn() }), { virtual: true });
jest.mock('@salesforce/apex/KvellOnePerson.jobsOf', () => ({ default: jest.fn() }), { virtual: true });
jest.mock('@salesforce/apex/KvellOnePerson.save', () => ({ default: jest.fn() }), { virtual: true });
jest.mock('@salesforce/apex/KvellMove.page', () => ({ default: jest.fn() }), { virtual: true });
jest.mock('@salesforce/apex/KvellMove.change', () => ({ default: jest.fn() }), { virtual: true });
jest.mock('@salesforce/apex/KvellFormLink.readLink', () => ({ default: jest.fn() }), { virtual: true });
jest.mock('@salesforce/apex/KvellFormLink.replaceLink', () => ({ default: jest.fn() }), { virtual: true });
jest.mock('@salesforce/apex/KvellFile.readPart', () => ({ default: jest.fn() }), { virtual: true });
jest.mock('@salesforce/apex/KvellFile.soFar', () => ({ default: jest.fn() }), { virtual: true });

const NOW = Date.UTC(2026, 11, 7, 14, 0);
const DAY = '2026-12-07';
const settle = async (turns = 30) => {
    for (let i = 0; i < turns; i++) await flushTask();
};
// Calls that only read, and those a change goes out by: the last tests hold these lists to the frame's own imports.
const READS = { loadCenter, changesSince, loadHistory, whoCanOpen, peoplePage, peopleOlder, peopleFindToErase, personJobs, movePage, readLink, readPart, soFar };
const SENDS = { applyChange, sendMessages, peopleChange, peopleFinish, personChange, moveChange, replaceLink };

let door;
beforeEach(() => {
    jest.spyOn(Date, 'now').mockReturnValue(NOW);
    window.localStorage.clear();
    door = memoryDoor(recordsOfLocations(exampleLocations(DAY)), { start: NOW, me: 'u1', users: { u1: 'Dana', u2: 'Jordan' } });
    for (const call of Object.values({ ...READS, ...SENDS })) call.mockImplementation(async () => ({ ok: true }));
    loadCenter.mockImplementation(async ({ fromDate, toDate, locationId }) => door.load(fromDate, toDate, locationId));
    applyChange.mockImplementation(async ({ change }) => door.apply(change));
    changesSince.mockImplementation(async () => ({ now: door.now(), me: 'u1', entries: [] }));
    movePage.mockImplementation(async () => ({ ok: true, stage: 'draft', draft: 1, mark: 'm', answers: {}, people: [], opens: [], locations: [] }));
});
afterEach(() => {
    resetPage();
    jest.restoreAllMocks();
    for (const call of Object.values({ ...READS, ...SENDS })) call.mockReset();
    window.localStorage.clear();
});

const app = (el) => el.shadowRoot.querySelector('c-kvell-app');
const alertSaid = (el) => el.shadowRoot.querySelector('[role="alert"]')?.textContent;
const noteSaid = (el) => app(el).shadowRoot.querySelector('[data-note="frame"]')?.textContent;
const tell = async (el, name, detail) => {
    app(el).dispatchEvent(new CustomEvent(name, { detail }));
    await settle();
};
const opened = async () => {
    const el = mount('c-kvell-salesforce-app', KvellSalesforceApp, {});
    await settle();
    return el;
};
const childCount = (n) => ({ change: { type: 'saveRecord', kind: 'room', record: { id: 'birch-room-01', childCount: n } } });
const REFUSED = 'Name is too long.';
const refusal = async () => ({ ok: false, kind: 'refused', message: REFUSED });
/** Kvell opened on Birch Example, with a change just refused there. */
async function refused() {
    const el = await opened();
    applyChange.mockImplementationOnce(refusal);
    await tell(el, 'save', childCount(3));
    expect(alertSaid(el)).toBe(REFUSED);
    return el;
}
/** Another admin's change, found by the look every 20 seconds, so the records are read again. */
async function look() {
    changesSince.mockResolvedValueOnce({ now: door.now(), me: 'u1', entries: [{ id: `x${Math.random()}`, by: 'Jordan', byId: 'u2', area: 'Rooms', action: 'Changed' }] });
    window.dispatchEvent(new Event('focus'));
    await settle();
}
const unread = () => loadCenter.mockRejectedValueOnce({ body: { message: 'Salesforce is busy.' } });

/** Every way a change is asked for: the event, its detail, and the call it goes out by (none where it waits for something first). */
const CHANGES = [
    ['save', childCount(4), 'applyChange'],
    ['save', { change: { type: 'sendMessages', ids: ['m1'] } }, 'sendMessages'],
    ['addlocation', { name: 'Cedar Example', token: 'a' }, 'applyChange'],
    ['removelocation', { token: 'r' }, 'applyChange'],
    ['kvellfile', { do: 'open', name: 'Moved Example', file: null }, null],
    ['peoplework', { do: 'change', token: 1, change: { do: 'seen' } }, 'peopleChange'],
    ['peoplework', { do: 'finish', token: 1 }, 'peopleFinish'],
    ['peoplework', { do: 'erase', token: 1, change: { erase: 't1' } }, 'applyChange'],
    ['personwork', { do: 'join', job: 't1', other: 't2', keep: 't1' }, 'personChange'],
    ['personwork', { do: 'apart', job: 't1' }, 'personChange'],
    ['movework', { do: 'answer', edit: { q: 'name', name: 'Example' } }, null],
    ['movework', { do: 'keepAnswers' }, null],
    ['movework', { do: 'look' }, 'moveChange'],
    ['movework', { do: 'add', email: 'a@example.invalid' }, 'moveChange'],
    ['movework', { do: 'yes' }, 'moveChange'],
    ['movework', { do: 'goOn' }, 'moveChange'],
    ['movework', { do: 'sayLooked' }, 'moveChange'],
    ['needformlink', { make: 'new' }, 'replaceLink']
];
/** What only reads, goes to what is already there, or is asked by a screen itself (`ifNone`, by Setup). */
const ONLY_READS = [
    ['needdata', { date: '2027-03-01' }],
    ['newyear', { from: '2027-09-01' }],
    ['needaccess', {}],
    ['needhistory', { day: DAY }],
    ['needformlink', {}],
    ['needformlink', { make: 'ifNone' }],
    ['shown', { screen: 'locations' }],
    ['peoplework', { do: 'read' }],
    ['peoplework', { do: 'older' }],
    ['peoplework', { do: 'find', name: 'Ana Example', number: null }],
    ['personwork', { do: 'jobs', job: 't1' }],
    ['personwork', { do: 'cards', job: 't1', location: 'maple' }],
    ['personwork', { do: 'compare', job: 't1', other: 't2' }],
    ['movework', { do: 'open' }],
    ['movework', { do: 'read' }],
    ['movework', { do: 'close' }],
    ['kvellfile', { do: 'save', id: 'd'.repeat(32) }]
];
const LOCATION_CHOSEN = [['switchlocation', { id: 'maple' }], ['kvellfile', { do: 'go', location: 'maple' }]];
const named = (rows) => rows.map(([event, detail, ...more]) => [`${event} ${detail.do ?? detail.change?.type ?? detail.make ?? ''}`.trim(), event, detail, ...more]);

describe('SHOW-134 a refusal is said until the next change of any kind begins, or another location is chosen', () => {
    test.each(named(CHANGES))('SHOW-134 %s begins: it goes, before its own answer', async (_, event, detail, by) => {
        const el = await refused();
        const went = by && SENDS[by];
        if (went) {
            went.mockClear();
            went.mockImplementation(() => new Promise(() => {}));
        }
        await tell(el, event, detail);
        if (went) expect(went).toHaveBeenCalledTimes(1);
        expect(alertSaid(el) ?? '').not.toContain(REFUSED);
    });

    test.each(named(ONLY_READS))('SHOW-134 %s is no change of theirs: it stays', async (_, event, detail) => {
        const el = await refused();
        await tell(el, event, detail);
        expect(alertSaid(el)).toBe(REFUSED);
    });

    test.each(named(LOCATION_CHOSEN))('SHOW-137 %s: it goes with the location it was at', async (_, event, detail) => {
        const el = await refused();
        await tell(el, event, detail);
        expect([app(el).data.center.name, alertSaid(el), noteSaid(el) ?? '']).toEqual(['Maple Example', undefined, '']);
    });

    test('FORM-29 SHOW-134 the form\'s link made by itself, as there was none, takes no refusal away', async () => {
        const el = await refused();
        readLink.mockResolvedValue({ state: 'none' });
        await tell(el, 'needformlink', { make: 'ifNone' });
        expect(replaceLink).toHaveBeenCalledTimes(1);
        expect(alertSaid(el)).toBe(REFUSED);
    });

    test.each([['a save', 'save', childCount(4)], ['a location added', 'addlocation', { name: 'Cedar Example', token: 'a' }], ['one removed', 'removelocation', { token: 'r' }], ['a file opened', 'kvellfile', { do: 'open', name: 'Moved Example', file: null }]])('ACCESS-47 SHOW-134 where nothing more can be saved, %s begins too: an older refusal goes', async (_, event, detail) => {
        const el = await refused();
        loadCenter.mockImplementation(async () => ({ noneToOpen: true, locations: [], records: {} }));
        await tell(el, 'needdata', { date: '2027-03-01' });
        const shut = "Birch Example is no longer available. Changes can't be saved.";
        expect(alertSaid(el)).toBe(`${REFUSED} ${shut}`);
        await tell(el, event, detail);
        expect(alertSaid(el)).toBe(shut);
    });

    test('SHOW-134 the same refusal again is a new alert, so a screen reader reads it again', async () => {
        const el = await refused();
        const first = el.shadowRoot.querySelector('[role="alert"]');
        applyChange.mockImplementationOnce(refusal);
        await tell(el, 'save', childCount(3));
        expect([alertSaid(el), el.shadowRoot.querySelector('[role="alert"]') === first]).toEqual([REFUSED, false]);
    });

    test('SHOW-134 two refused while neither had begun after the other are both said', async () => {
        const el = await opened();
        let answer;
        applyChange.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
        await tell(el, 'save', childCount(3));
        peopleChange.mockResolvedValueOnce({ ok: false, kind: 'refused', message: 'Not yours to decide.' });
        await tell(el, 'peoplework', { do: 'change', token: 1, change: { do: 'seen' }, isThere: () => false });
        expect(alertSaid(el)).toBe('Not yours to decide.');
        answer({ ok: false, kind: 'refused', message: REFUSED });
        await settle();
        expect(alertSaid(el)).toBe(`Not yours to decide. ${REFUSED}`);
    });

    test('ACCESS-47 once nothing more can be saved, that is all that is said, not what was refused before', async () => {
        const el = await opened();
        let answer;
        applyChange.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
        await tell(el, 'save', childCount(3));
        peopleChange.mockResolvedValueOnce({ ok: false, kind: 'refused', message: 'Not yours to decide.' });
        await tell(el, 'peoplework', { do: 'change', token: 1, change: { do: 'seen' }, isThere: () => false });
        expect(alertSaid(el)).toBe('Not yours to decide.');
        loadCenter.mockImplementation(async () => ({ noneToOpen: true, locations: [], records: {} }));
        answer({ ok: false, kind: 'refused', message: REFUSED });
        await settle();
        expect(alertSaid(el)).toBe("Birch Example is no longer available. Changes can't be saved.");
    });

    test('SHOW-137 the location Kvell opened on can\'t be opened any more: what was refused there is said where Kvell goes, naming it', async () => {
        const el = await refused();
        door.records.centers = door.records.centers.filter((c) => c.Id !== 'birch');
        await tell(el, 'needdata', { date: '2027-03-01' });
        expect(app(el).data.center.name).not.toBe('Birch Example');
        expect(noteSaid(el)).toBe(`Birch Example is no longer available. Birch Example: ${REFUSED}`);
    });
});

describe('SHOW-134 what a read says of itself goes with the next read that works, and is never kept as a refusal', () => {
    test('SHOW-134 the reads right after a refused change fail: said after it, and gone once one works', async () => {
        const el = await opened();
        applyChange.mockImplementationOnce(refusal);
        unread();
        unread();
        await tell(el, 'save', childCount(3));
        expect(alertSaid(el)).toBe(`${REFUSED} Salesforce is busy.`);
        await look();
        expect(alertSaid(el)).toBe(REFUSED);
    });

    test('SHOW-134 a change refused and the read after it failing for one reason: said once', async () => {
        const el = await opened();
        const ended = { body: { message: 'Your sign-in has ended. Reload the page to sign in again.' } };
        applyChange.mockRejectedValueOnce(ended);
        loadCenter.mockRejectedValueOnce(ended).mockRejectedValueOnce(ended);
        await tell(el, 'save', childCount(3));
        expect(alertSaid(el)).toBe(ended.body.message);
    });

    const NO_ANSWER = "Kvell didn't answer. Check the internet connection.";
    const lost = () => [['Chrome', new TypeError('Failed to fetch')], ['Safari', new TypeError('Load failed')], ['Firefox', new TypeError('NetworkError when attempting to fetch resource.')], ['Salesforce', { body: { message: 'Disconnected or Canceled' } }], ['Cloudflare', { body: { message: NO_ANSWER } }]];
    test.each(lost())('SHOW-134 the connection lost, as %s words it: whether it saved can\'t be told, and the read says so in Kvell\'s words', async (_, error) => {
        const el = await opened();
        applyChange.mockRejectedValueOnce(error);
        loadCenter.mockRejectedValueOnce(error).mockRejectedValueOnce(error);
        await tell(el, 'save', childCount(3));
        expect(alertSaid(el)).toBe(`That may not have saved. Please check before trying again. ${NO_ANSWER}`);
    });

    test.each(lost())('SHOW-134 the connection lost, as %s words it: every read says it in Kvell\'s words', async (_, error) => {
        const el = await opened();
        for (const read of [whoCanOpen, loadHistory, readLink, peoplePage, peopleFindToErase, personJobs, movePage]) read.mockRejectedValue(error);
        await tell(el, 'needaccess', {});
        await tell(el, 'needhistory', { day: DAY });
        await tell(el, 'needformlink', {});
        await tell(el, 'peoplework', { do: 'read' });
        await tell(el, 'peoplework', { do: 'find', name: 'Ana Example', number: null });
        await tell(el, 'personwork', { do: 'jobs', job: 't1' });
        await tell(el, 'movework', { do: 'open' });
        const { access, history, formLink, people, person, move } = app(el);
        expect([access.error, history.error, formLink.error, people.error, people.findError, person.error, move.error]).toEqual(Array(7).fill(NO_ANSWER));
        loadCenter.mockRejectedValueOnce(error);
        await tell(el, 'needdata', { date: '2027-03-01' });
        expect(alertSaid(el)).toBe(NO_ANSWER);
    });

    test('SHOW-134 a message that couldn\'t be drafted is said with what the read says, which goes when it is put right', async () => {
        const zone = (id) => door.records.centers.find((c) => c.Id === 'birch').Time_Zone__c = id;
        const right = door.records.centers.find((c) => c.Id === 'birch').Time_Zone__c;
        const el = await opened();
        zone('Nowhere/Example');
        const { data } = app(el);
        const teacherId = data.teachers[0].id;
        applyChange.mockImplementationOnce(async ({ change }) => door.apply(change)).mockRejectedValueOnce({ body: { message: 'No drafts' } });
        await tell(el, 'save', { change: { type: 'addCover', cover: { teacherId, roomId: 'birch-room-01', date: DAY, start: '15:00', end: '16:00' } } });
        expect(alertSaid(el)).toMatch(/No drafts\. .*time zone isn't recognized/);
        zone(right);
        await look();
        expect(alertSaid(el)).toMatch(/No drafts\.$/);
    });
});

describe('the frame\'s own code: no Apex method, event or kind of work is left out of the lists above', () => {
    const read = (file) => fs.readFileSync(path.resolve(__dirname, '../..', file), 'utf8');
    const listed = [...CHANGES, ...ONLY_READS, ...LOCATION_CHOSEN];

    test('SHOW-134 every Apex method it calls only reads, or is one a change here goes out by', () => {
        const imported = [...read('kvellSalesforceApp/kvellSalesforceApp.ts').matchAll(/^import (\w+) from '@salesforce\/apex\//gm)].map((m) => m[1]);
        expect(imported.length).toBeGreaterThan(10);
        expect(imported.filter((name) => !READS[name] && !SENDS[name])).toEqual([]);
        expect(Object.keys(SENDS).filter((name) => !CHANGES.some(([, , by]) => by === name))).toEqual([]);
    });

    test('SHOW-134 every event it hears from the screens is here', () => {
        const heard = [...read('kvellSalesforceApp/kvellSalesforceApp.html').split('<c-kvell-app')[1].matchAll(/\son(\w+)=/g)].map((m) => m[1]);
        expect(heard.length).toBeGreaterThan(10);
        expect(heard.filter((event) => !listed.some(([name]) => name === event))).toEqual([]);
    });

    test.each([['peoplework', 'kvellPeopleDesk/kvellPeopleDesk.ts', /export type PeopleWork = .*/], ['personwork', 'kvellPersonDesk/kvellPersonDesk.ts', /export type PersonWork = [^;]*/], ['movework', 'kvellMoveDesk/kvellMoveDesk.ts', /export type MoveWork = .*/]])('SHOW-134 every kind of %s is here', (event, file, type) => {
        // Each kind starts its own part of the type; a change's own `do` is not one.
        const kinds = [...type.exec(read(file))[0].matchAll(/[=|]\s*\{ do: ((?:'\w+'(?: \| )?)+)/g)].flatMap((m) => m[1].match(/\w+/g));
        expect(kinds.length).toBeGreaterThan(3);
        expect(kinds.filter((kind) => !listed.some(([name, detail]) => name === event && detail.do === kind))).toEqual([]);
    });
});
