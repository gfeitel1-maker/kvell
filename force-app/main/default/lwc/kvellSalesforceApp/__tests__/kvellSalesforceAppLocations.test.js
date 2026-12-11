// Several locations in one Salesforce (D119, D126): the switch, and that nothing of one ever shows
// at, or saves to, another. Salesforce is the in-memory door over three invented locations.
import KvellSalesforceApp from 'c/kvellSalesforceApp';
import loadCenter from '@salesforce/apex/KvellController.loadCenter';
import applyChange from '@salesforce/apex/KvellController.applyChange';
import changesSince from '@salesforce/apex/KvellController.changesSince';
import loadHistory from '@salesforce/apex/KvellController.loadHistory';
import { memoryDoor } from 'kvell-test/memoryDoor';
import { recordsOfLocations } from 'kvell-test/previewCenter';
import { exampleLocations } from 'kvell-test/centers/locations';
import { tellFrame } from 'c/kvellAutosave';
import { flushTask, resetPage, mount } from 'kvell-test/testSupport';

jest.mock('@salesforce/apex/KvellController.loadCenter', () => ({ default: jest.fn() }), { virtual: true });
jest.mock('@salesforce/apex/KvellController.applyChange', () => ({ default: jest.fn() }), { virtual: true });
jest.mock('@salesforce/apex/KvellController.changesSince', () => ({ default: jest.fn() }), { virtual: true });
jest.mock('@salesforce/apex/KvellController.loadHistory', () => ({ default: jest.fn() }), { virtual: true });
jest.mock('@salesforce/apex/KvellController.sendMessages', () => ({ default: jest.fn() }), { virtual: true });

const NOW = Date.UTC(2026, 11, 7, 14, 0);
const DAY = '2026-12-07';
const settle = async (turns = 14) => {
    for (let i = 0; i < turns; i++) await flushTask();
};

let door;
beforeEach(() => {
    jest.spyOn(Date, 'now').mockReturnValue(NOW);
    window.localStorage.clear();
    door = memoryDoor(recordsOfLocations(exampleLocations(DAY)), { start: NOW, me: 'u1', users: { u1: 'Dana', u2: 'Jordan' } });
    loadCenter.mockImplementation(async ({ fromDate, toDate, locationId }) => door.load(fromDate, toDate, locationId));
    applyChange.mockImplementation(async ({ change }) => door.apply(change));
    changesSince.mockImplementation(async () => ({ now: door.now(), me: 'u1', entries: [] }));
});

afterEach(() => {
    resetPage();
    jest.restoreAllMocks();
    for (const f of [loadCenter, applyChange, changesSince, loadHistory]) f.mockReset();
    window.localStorage.clear();
});

const opened = async () => {
    const el = mount('c-kvell-salesforce-app', KvellSalesforceApp, {});
    await settle();
    return el;
};
const app = (el) => el.shadowRoot.querySelector('c-kvell-app');
const inApp = (el, selector) => app(el).shadowRoot.querySelector(selector);
const picker = (el) => inApp(el, '[data-action="location"]');
const choose = async (el, id, turns) => {
    picker(el).click();
    await settle(1);
    choice(el, id).click();
    await settle(turns);
};
const choices = (el) => [...app(el).shadowRoot.querySelectorAll('.location-list button')];
const choice = (el, id) => choices(el).find((b) => b.dataset.id === id);
const pickerName = (el) => picker(el).textContent.trim();
/** The locations the list offers. */
const offered = async (el) => {
    picker(el).click();
    await settle(1);
    const names = choices(el).map((b) => b.textContent);
    picker(el).click();
    await settle(1);
    return names;
};
const heard = (el) => inApp(el, '[data-note="location"]').textContent;
const save = (el, change) => app(el).dispatchEvent(new CustomEvent('save', { detail: { change } }));
const childCount = (id, n, token) => ({ type: 'saveRecord', kind: 'room', record: { id, childCount: n }, token });
const roomAt = (id) => door.records.rooms.find((r) => r.Id === id);
const sent = () => applyChange.mock.calls.map((c) => JSON.parse(c[0].change));
/** A promise settled by hand: an answer still in flight. */
const held = () => {
    const out = {};
    out.promise = new Promise((resolve, reject) => Object.assign(out, { resolve, reject }));
    return out;
};
const openScreen = async (el, key) => {
    inApp(el, 'c-kvell-nav').dispatchEvent(new CustomEvent('navigate', { detail: { screen: key } }));
    await settle(2);
};
const setup = (el) => inApp(el, 'c-kvell-setup').shadowRoot;
const type = async (input, value) => {
    input.value = value;
    input.dispatchEvent(new CustomEvent('input'));
    input.dispatchEvent(new CustomEvent('change'));
    await settle(1);
};

describe('several locations', () => {
    test('SHOW-136 DATA-39 the location shown and the way to another, on every screen; its records are its own', async () => {
        const el = await opened();
        expect([picker(el).getAttribute('aria-label'), pickerName(el), await offered(el)])
            .toEqual(['Location: Birch Example', 'Birch Example', ['Birch Example', 'Maple Example', 'Willow Example']]);
        expect(app(el).data.center.name).toBe('Birch Example');
        for (const list of ['rooms', 'teachers', 'usualBlocks', 'absences']) expect(app(el).data[list].every((r) => r.id.startsWith('birch-'))).toBe(true);
        for (const screen of ['day', 'calendar', 'rooms', 'teachers', 'leave', 'tosend', 'history', 'setup', 'home']) {
            await openScreen(el, screen);
            expect([screen, pickerName(el)]).toEqual([screen, 'Birch Example']);
        }
        await choose(el, 'maple');
        expect([pickerName(el), app(el).data.center.name, app(el).data.center.openTime]).toEqual(['Maple Example', 'Maple Example', '06:30']);
        expect(app(el).data.teachers.length).toBeGreaterThan(0);
        for (const list of ['rooms', 'teachers', 'usualBlocks']) expect(app(el).data[list].every((r) => r.id.startsWith('maple-'))).toBe(true);
        // Focus is on the new screen's title; the last screen isn't carried over.
        expect([inApp(el, '.title').textContent, app(el).shadowRoot.activeElement?.className]).toEqual(['Today', 'title kv-focus']);
    });

    test('SHOW-136 one location: no name, no switch, nothing remembered', async () => {
        door = memoryDoor(recordsOfLocations(exampleLocations(DAY).slice(0, 1)), { start: NOW, me: 'u1' });
        const el = await opened();
        expect(app(el).data.center.name).toBe('Birch Example');
        expect(picker(el)).toBeNull();
        expect(window.localStorage.length).toBe(0);
    });

    test('SHOW-136 the word is the center\'s own', async () => {
        door.records.centers[0] = { ...door.records.centers[0], Words__c: '{"location":"campus"}' };
        const el = await opened();
        expect(picker(el).getAttribute('aria-label')).toBe('Campus: Birch Example');
    });

    test('SHOW-137 HIST-22 switching mid-save: the save finishes at its own location first, then the other loads', async () => {
        const el = await opened();
        const answer = held();
        applyChange.mockImplementationOnce(({ change }) => answer.promise.then(() => door.apply(change)));
        save(el, childCount('birch-room-01', 5, 'a'));
        save(el, childCount('birch-room-02', 7, 'b'));
        await settle(2);
        loadCenter.mockClear();
        await choose(el, 'maple');
        expect(loadCenter).not.toHaveBeenCalled(); // still finishing
        expect(inApp(el, '.loading').textContent).toBe('Loading…');
        expect(inApp(el, 'c-kvell-home')).toBeNull();
        answer.resolve();
        await settle(30);
        expect([roomAt('birch-room-01').Child_Count__c, roomAt('birch-room-02').Child_Count__c]).toEqual([5, 7]);
        expect(sent().map((c) => c.location)).toEqual(sent().map(() => 'birch'));
        expect(app(el).data.center.name).toBe('Maple Example');
        expect(app(el).saved).toBeUndefined();
        // A change here is Maple's.
        save(el, childCount('maple-room-01', 3));
        await settle();
        expect(sent().at(-1).location).toBe('maple');
        expect(door.history.at(-1).location).toBe('maple');
    });

    test('SHOW-137 what a screen holds goes with it: a change finished as it goes is saved at its location, one that can\'t be waits there', async () => {
        const el = await opened();
        await openScreen(el, 'setup');
        await type(setup(el).querySelector('[data-field="name"]'), 'Birch Renamed');
        await type(setup(el).querySelector('[data-field="name"]'), ''); // can't be saved
        await choose(el, 'maple');
        expect(door.records.centers.map((c) => c.Name).sort()).toEqual(['Birch Renamed', 'Maple Example', 'Willow Example']);
        await openScreen(el, 'setup');
        expect(setup(el).querySelector('[data-field="name"]').value).toBe('Maple Example');
        expect(setup(el).querySelector('.unsaved')).toBeNull();
        await choose(el, 'birch');
        await openScreen(el, 'setup');
        expect(setup(el).querySelector('[data-field="name"]').value).toBe('');
        expect(door.records.centers.map((c) => c.Name).sort()).toEqual(['Birch Renamed', 'Maple Example', 'Willow Example']);
    });

    test('SHOW-137 a save refused on the way is said at the next location, naming the one it was at', async () => {
        const el = await opened();
        picker(el).click();
        await settle(1);
        applyChange.mockResolvedValueOnce({ ok: false, kind: 'refused', message: 'Salesforce said no.' });
        save(el, childCount('birch-room-01', 5, 'a'));
        choice(el, 'maple').click();
        await settle(30);
        expect(app(el).data.center.name).toBe('Maple Example');
        expect(inApp(el, '[data-note="frame"]').textContent).toBe('Birch Example: Salesforce said no.');
        expect(el.shadowRoot.querySelector('[role="alert"]')).toBeNull();
    });

    test('SHOW-137 a late answer for the last location never shows at the next: records, a look for changes, History', async () => {
        const el = await opened();
        const late = { load: held(), look: held(), history: held() };
        loadCenter.mockImplementationOnce(() => late.load.promise);
        app(el).dispatchEvent(new CustomEvent('needdata', { detail: { date: '2027-03-01' } }));
        loadHistory.mockImplementationOnce(() => late.history.promise);
        app(el).dispatchEvent(new CustomEvent('needhistory', { detail: { day: DAY } }));
        await settle(1);
        const looks = changesSince.mock.calls.length;
        await choose(el, 'maple');
        changesSince.mockImplementationOnce(() => late.look.promise);
        window.dispatchEvent(new Event('focus'));
        await settle(1);
        expect(changesSince.mock.calls.length).toBe(looks + 1);
        expect(changesSince.mock.calls.at(-1)[0].locationId).toBe('maple');
        await choose(el, 'willow');
        const before = loadCenter.mock.calls.length;
        late.load.resolve(door.load('2027-02-22', '2027-04-01', 'birch'));
        late.look.resolve({ now: door.now(), me: 'u1', entries: [{ id: 'x1', label: 'Added a cover', area: 'Covers', action: 'Added', byId: 'u2', by: 'Jordan' }] });
        late.history.resolve({ entries: [{ id: 'x1', label: 'At Birch' }], more: false, me: 'u1' });
        await settle();
        expect(app(el).data.center.name).toBe('Willow Example');
        expect(app(el).data.teachers).toEqual([]);
        expect(app(el).history).toBeNull();
        expect(inApp(el, '[data-note="frame"]').textContent).toBe('');
        expect(loadCenter.mock.calls.length).toBe(before);
    });

    test('SHOW-137 HIST-22 a frame that has gone can save nothing: a late event of the last location\'s is dropped', async () => {
        const el = await opened();
        const gone = app(el);
        await choose(el, 'maple');
        expect(app(el)).not.toBe(gone);
        const before = [applyChange.mock.calls.length, loadCenter.mock.calls.length];
        for (const [name, detail] of [
            ['save', { change: childCount('birch-room-01', 1, 'late') }], ['needdata', { date: '2027-03-01' }], ['needhistory', { day: DAY }],
            ['switchlocation', { id: 'willow' }], ['addlocation', { name: 'Late Example', token: 't' }]
        ]) gone.dispatchEvent(new CustomEvent(name, { detail }));
        await settle();
        expect([applyChange.mock.calls.length, loadCenter.mock.calls.length]).toEqual(before);
        expect(app(el).data.center.name).toBe('Maple Example');
        expect(app(el).saved).toBeUndefined();
    });

    test('HIST-23 SHOW-137 Undo starts again at each location: it never takes back another\'s change', async () => {
        const el = await opened();
        save(el, childCount('birch-room-01', 5));
        await settle();
        expect(app(el).undoable.label).toContain('Infants');
        await choose(el, 'maple');
        expect(app(el).undoable).toBeNull();
        const calls = applyChange.mock.calls.length;
        inApp(el, '[data-action="undo"]').click();
        save(el, { type: 'undo', token: 'undo-9' });
        await settle();
        expect(applyChange.mock.calls.length).toBe(calls);
        expect(roomAt('birch-room-01').Child_Count__c).toBe(5);
        // Nor back at Birch: what this tab did there before is no longer offered.
        await choose(el, 'birch');
        expect(app(el).undoable).toBeNull();
    });

    test('SHOW-137 an import still saving says so and stays; chosen again, the location changes', async () => {
        const el = await opened();
        await openScreen(el, 'setup');
        Object.defineProperty(inApp(el, 'c-kvell-setup'), 'isStillSaving', { value: () => true });
        await choose(el, 'maple');
        expect([app(el).data.center.name, pickerName(el)]).toEqual(['Birch Example', 'Birch Example']);
        expect(inApp(el, '.leave-status').textContent).toContain('choose Maple Example again');
        await choose(el, 'maple');
        expect(app(el).data.center.name).toBe('Maple Example');
    });

    test('SHOW-137 closed with something typed, Kvell opened again at another location: it never shows or saves there, and waits at its own', async () => {
        const el = await opened();
        await choose(el, 'maple');
        await openScreen(el, 'setup');
        await type(setup(el).querySelector('[data-field="name"]'), ''); // can't be saved
        document.body.removeChild(el);
        window.localStorage.setItem('kvell.location', 'birch'); // another tab's doing
        const again = await opened();
        await openScreen(again, 'setup');
        expect([app(again).location, setup(again).querySelector('[data-field="name"]').value]).toEqual(['birch', 'Birch Example']);
        expect(setup(again).querySelector('.unsaved')).toBeNull();
        expect(applyChange).not.toHaveBeenCalled();
        await choose(again, 'maple');
        await openScreen(again, 'setup');
        expect(setup(again).querySelector('[data-field="name"]').value).toBe('');
    });

    test('SHOW-137 a closed Kvell\'s late records never move the drafts of the one now open', async () => {
        const el = await opened();
        const late = held();
        loadCenter.mockImplementationOnce(() => late.promise);
        app(el).dispatchEvent(new CustomEvent('needdata', { detail: { date: '2027-03-01' } }));
        document.body.removeChild(el);
        window.localStorage.setItem('kvell.location', 'maple');
        const again = await opened();
        late.resolve(door.load('2027-02-22', '2027-04-01', 'birch'));
        await settle();
        await openScreen(again, 'setup');
        await type(setup(again).querySelector('[data-field="name"]'), '');
        await choose(again, 'birch');
        await openScreen(again, 'setup');
        expect(setup(again).querySelector('[data-field="name"]').value).toBe('Birch Example');
        expect(window.localStorage.getItem('kvell.location')).toBe('birch');
    });

    test('SHOW-137 every refusal on the way is said, though a later change saves, with what a screen left to say', async () => {
        const el = await opened();
        picker(el).click();
        await settle(1);
        applyChange.mockResolvedValueOnce({ ok: false, kind: 'refused', message: 'Salesforce said no.' });
        save(el, childCount('birch-room-01', 5, 'a'));
        save(el, childCount('birch-room-02', 7, 'b'));
        choice(el, 'maple').click();
        tellFrame('Not sent: choose who to tell.');
        await settle(40);
        expect(roomAt('birch-room-02').Child_Count__c).toBe(7);
        const note = inApp(el, '[data-note="frame"]').textContent;
        expect(note).toContain('Birch Example: Salesforce said no.');
        expect(note).toContain('Not sent: choose who to tell.');
    });

    test('SHOW-139 a button with the location\'s name opens the list, the one shown chosen in it; Escape, a click elsewhere or tabbing away closes it', async () => {
        const el = await opened();
        const open = async () => {
            picker(el).focus();
            picker(el).click();
            await settle(1);
            expect([picker(el).getAttribute('aria-expanded'), choices(el).length]).toEqual(['true', 3]);
        };
        const closed = () => expect([picker(el).getAttribute('aria-expanded'), choices(el).length, app(el).location]).toEqual(['false', 0, 'birch']);
        closed();
        await open();
        expect(choices(el).map((b) => [b.getAttribute('aria-current'), b.classList.contains('kv-selected')])).toEqual([['true', true], [null, false], [null, false]]);
        choice(el, 'maple').focus();
        choice(el, 'maple').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true }));
        await settle(1);
        closed();
        expect(app(el).shadowRoot.activeElement).toBe(picker(el));
        await open();
        inApp(el, '.title').click();
        await settle(1);
        closed();
        await open();
        inApp(el, '.title').focus(); // to another control
        await settle(1);
        closed();
        await open();
        choice(el, 'birch').click(); // the one shown
        await settle(1);
        closed();
        expect(app(el).shadowRoot.activeElement).toBe(picker(el));
    });

    test('SHOW-139 the location now shown is said to a screen reader only, once its records are there; opening Kvell says nothing', async () => {
        const el = await opened();
        expect(heard(el)).toBe('');
        const answer = held();
        loadCenter.mockImplementationOnce(({ fromDate, toDate, locationId }) => answer.promise.then(() => door.load(fromDate, toDate, locationId)));
        await choose(el, 'maple');
        const status = inApp(el, '[data-note="location"]');
        expect([status.textContent, status.getAttribute('role'), status.className]).toEqual(['', 'status', 'sr']);
        answer.resolve();
        await settle();
        expect(inApp(el, '[data-note="location"]')).toBe(status);
        expect([heard(el), inApp(el, '[data-note="frame"]').textContent]).toEqual(['Now showing Maple Example.', '']);
    });

    test('SHOW-136 SHOW-137 on a phone too: the one shown and the way to another', async () => {
        window.matchMedia = jest.fn(() => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} }));
        try {
            const el = await opened();
            expect(inApp(el, '.menu-button')).not.toBeNull();
            for (const screen of ['rooms', 'setup', 'home']) {
                await openScreen(el, screen);
                expect([screen, pickerName(el)]).toEqual([screen, 'Birch Example']);
            }
            await choose(el, 'maple');
            expect([pickerName(el), app(el).data.center.name]).toEqual(['Maple Example', 'Maple Example']);
        } finally {
            delete window.matchMedia;
        }
    });

    test('SHOW-138 this browser opens on the location last shown; one it can\'t open gives the first', async () => {
        const el = await opened();
        await choose(el, 'maple');
        resetPage();
        const again = await opened();
        expect(app(again).data.center.name).toBe('Maple Example');
        resetPage();
        window.localStorage.setItem('kvell.location', 'long-gone');
        const other = await opened();
        expect([app(other).data.center.name, pickerName(other)]).toEqual(['Birch Example', 'Birch Example']);
    });

    test('SHOW-138 a browser that keeps nothing breaks nothing', async () => {
        jest.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
            throw new Error('blocked');
        });
        jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
            throw new Error('blocked');
        });
        const el = await opened();
        expect(app(el).data.center.name).toBe('Birch Example');
        await choose(el, 'maple');
        expect(app(el).data.center.name).toBe('Maple Example');
        expect(el.shadowRoot.querySelector('[role="alert"]')).toBeNull();
    });

    test('DATA-39 a location that can\'t be opened any more: the one answered instead starts afresh', async () => {
        const el = await opened();
        await choose(el, 'maple');
        save(el, childCount('maple-room-01', 3));
        await settle();
        door.records.centers = door.records.centers.filter((c) => c.Id !== 'maple');
        app(el).dispatchEvent(new CustomEvent('needdata', { detail: { date: '2027-03-01' } }));
        await settle();
        expect([app(el).data.center.name, app(el).location, app(el).undoable]).toEqual(['Birch Example', 'birch', null]);
        expect(inApp(el, '[data-note="frame"]').textContent).toBe("Maple Example can't be opened any more.");
    });

    test('DATA-39 SHOW-137 a location gone mid-save: its screens go first, and no message is drafted from another\'s records', async () => {
        const el = await opened();
        await choose(el, 'maple');
        const teacher = app(el).data.teachers[0];
        const answer = held();
        applyChange.mockImplementationOnce(async ({ change }) => {
            await answer.promise;
            const out = door.apply(change);
            door.records.centers = door.records.centers.filter((c) => c.Id !== 'maple');
            return out;
        });
        save(el, { type: 'saveRecord', kind: 'absence', record: { teacherId: teacher.id, date: DAY, start: '09:00', end: '11:00', reason: 'Sick' }, token: 'a' });
        await settle(2);
        answer.resolve();
        // Its frame is told to leave, so what its screens send as they go still goes.
        for (let i = 0; i < 20 && !app(el).leaving; i++) await Promise.resolve();
        expect([app(el).leaving, app(el).data.center.name]).toEqual([true, 'Maple Example']);
        save(el, childCount('maple-room-01', 3));
        await settle(60);
        expect(app(el).data.center.name).toBe('Birch Example');
        expect(sent().map((c) => c.location)).toEqual(sent().map(() => 'maple'));
        expect(sent().some((c) => JSON.stringify(c).includes('maple-room-01'))).toBe(true);
        expect(sent().some((c) => JSON.stringify(c).includes('Kvell_Message__c'))).toBe(false);
        const note = inApp(el, '[data-note="frame"]').textContent;
        expect(note).toContain("Maple Example can't be opened any more.");
        expect(note).toContain("couldn't read the records again");
    });
});

describe('SETUP-98 adding a location', () => {
    const start = async (el) => {
        await openScreen(el, 'setup');
        setup(el).querySelector('[data-action="open-location"]').click();
        await settle(1);
    };
    const add = async (el, name) => {
        const input = setup(el).querySelector('.new-location');
        input.value = name;
        input.dispatchEvent(new CustomEvent('input'));
        setup(el).querySelector('[data-action="add-location"]').click();
        await settle();
    };
    const error = (el) => setup(el).querySelector('#location-error, [id^="location-error"]')?.textContent;

    test('its name, then it is shown, on its first setup, with the last one\'s hours and time zone to start from', async () => {
        const el = await opened();
        await choose(el, 'maple');
        await start(el);
        expect(setup(el).querySelector('[data-action="add-location"]').textContent).toBe('Add a location');
        await add(el, ' ');
        expect(error(el)).toBe('Give the location a name.');
        await add(el, 'birch example');
        expect(error(el)).toBe('There is already a location called birch example.');
        expect(applyChange).not.toHaveBeenCalled();
        await add(el, ' Cedar Example ');
        expect(pickerName(el)).toBe('Cedar Example');
        expect(app(el).data.center).toMatchObject({ name: 'Cedar Example', openTime: '06:30', closeTime: '18:30', timeZone: 'America/Los_Angeles' });
        expect(app(el).data.rooms).toEqual([]);
        expect(inApp(el, 'c-kvell-first-run')).not.toBeNull();
        expect(door.history.at(-1)).toMatchObject({ label: 'Added Cedar Example', area: 'Setup', location: app(el).location });
        expect(app(el).undoable).toBeNull(); // HIST-23: never offered to Undo
    });

    test('refused: said, and the admin stays where they were with the name still there', async () => {
        const el = await opened();
        await start(el);
        applyChange.mockResolvedValueOnce({ ok: false, kind: 'refused', message: 'You can\'t do that here.' });
        await add(el, 'Cedar Example');
        expect(el.shadowRoot.querySelector('[role="alert"]').textContent).toBe('You can\'t do that here.');
        expect(setup(el).querySelector('[role="status"]').textContent).toBe('Cedar Example wasn\'t added.');
        expect([pickerName(el), setup(el).querySelector('.new-location').value]).toEqual(['Birch Example', 'Cedar Example']);
    });

    test('pressed twice, it is sent once', async () => {
        const el = await opened();
        await start(el);
        const input = setup(el).querySelector('.new-location');
        input.value = 'Cedar Example';
        input.dispatchEvent(new CustomEvent('input'));
        const button = setup(el).querySelector('[data-action="add-location"]');
        button.click();
        button.click();
        await settle();
        expect(applyChange).toHaveBeenCalledTimes(1);
        expect(door.records.centers.filter((c) => c.Name === 'Cedar Example')).toHaveLength(1);
    });

    test('SHOW-134 an outcome that can\'t be told is said so, never as not added; made all the same, it shows in the list and adding it again is refused', async () => {
        const el = await opened();
        await start(el);
        applyChange.mockImplementationOnce(async ({ change }) => {
            door.apply(change);
            throw { body: { message: 'The request timed out.' } };
        });
        await add(el, 'Cedar Example');
        expect(el.shadowRoot.querySelector('[role="alert"]').textContent).toBe("Kvell can't tell whether that saved; check it, then Try again.");
        expect(setup(el).querySelector('[role="status"]').textContent).toContain("Kvell can't tell whether Cedar Example was added.");
        expect([pickerName(el), setup(el).querySelector('.new-location').value]).toEqual(['Birch Example', 'Cedar Example']);
        expect(await offered(el)).toContain('Cedar Example');
        setup(el).querySelector('[data-action="add-location"]').click();
        await settle();
        expect(error(el)).toBe('There is already a location called Cedar Example.');
        expect(applyChange).toHaveBeenCalledTimes(1);
    });

    test('SHOW-134 after one that can\'t be told, the next waits until the locations are read again, so a retry makes no twin', async () => {
        const el = await opened();
        await start(el);
        applyChange.mockImplementationOnce(async ({ change }) => {
            door.apply(change);
            throw { body: { message: 'The request timed out.' } };
        });
        const offline = async () => {
            throw { body: { message: 'Failed to fetch' } };
        };
        loadCenter.mockImplementationOnce(offline);
        await add(el, 'Cedar Example');
        loadCenter.mockImplementationOnce(offline);
        await add(el, 'Cedar Example');
        expect(el.shadowRoot.querySelector('[role="alert"]').textContent).toBe("Kvell couldn't read the locations again, so nothing was added. Try again.");
        await add(el, 'Cedar Example');
        expect(el.shadowRoot.querySelector('[role="alert"]').textContent).toBe('There is already a location called Cedar Example.');
        expect(applyChange).toHaveBeenCalledTimes(1);
        // Another name goes ahead.
        await add(el, 'Oak Example');
        expect(door.records.centers.map((c) => c.Name).filter((n) => /Cedar|Oak/.test(n)).sort()).toEqual(['Cedar Example', 'Oak Example']);
        expect(app(el).data.center.name).toBe('Oak Example');
    });

    test('refused after Cancel: the one sent is still named', async () => {
        const el = await opened();
        await start(el);
        const answer = held();
        applyChange.mockImplementationOnce(() => answer.promise);
        await add(el, 'Cedar Example');
        setup(el).querySelector('[data-action="cancel-location"]').click();
        answer.resolve({ ok: false, kind: 'refused', message: 'Salesforce said no.' });
        await settle();
        expect(setup(el).querySelector('[role="status"]').textContent).toBe('Cedar Example wasn\'t added.');
    });

    test('SHOW-137 still being added when another is chosen: the one chosen is shown, and changes elsewhere are still looked for', async () => {
        const el = await opened();
        await start(el);
        const answer = held();
        applyChange.mockImplementationOnce(({ change }) => answer.promise.then(() => door.apply(change)));
        await add(el, 'Cedar Example');
        save(el, childCount('birch-room-01', 5));
        await choose(el, 'maple');
        answer.resolve();
        await settle(40);
        expect(app(el).data.center.name).toBe('Maple Example');
        expect(await offered(el)).toContain('Cedar Example');
        changesSince.mockClear();
        window.dispatchEvent(new Event('focus'));
        await settle(2);
        expect(changesSince).toHaveBeenCalledTimes(1);
    });

    test('SETUP-99 renamed to another location\'s name: refused in words, nothing sent', async () => {
        const el = await opened();
        await choose(el, 'maple');
        await openScreen(el, 'setup');
        await type(setup(el).querySelector('[data-field="name"]'), ' birch EXAMPLE ');
        expect(setup(el).querySelector('#name-error, [id^="name-error"]').textContent).toBe('There is already a location called birch EXAMPLE.');
        expect(applyChange).not.toHaveBeenCalled();
        await type(setup(el).querySelector('[data-field="name"]'), 'MAPLE example');
        await settle();
        expect(door.records.centers.map((c) => c.Name)).toContain('MAPLE example');
    });

    test('the only location too: adding one is the one thing it sees of locations; Escape closes it', async () => {
        door = memoryDoor(recordsOfLocations(exampleLocations(DAY).slice(0, 1)), { start: NOW, me: 'u1' });
        const el = await opened();
        await start(el);
        setup(el).querySelector('.new-location').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        await settle(1);
        expect(setup(el).querySelector('.new-location')).toBeNull();
        await start(el);
        await add(el, 'Cedar Example');
        expect(await offered(el)).toEqual(['Birch Example', 'Cedar Example']);
        await choose(el, 'birch');
        expect(app(el).data.rooms.length).toBeGreaterThan(0);
    });

    test('a center not set up yet isn\'t offered another', async () => {
        door = memoryDoor({}, { start: NOW, me: 'u1' });
        const el = await opened();
        await openScreen(el, 'setup');
        expect(setup(el).querySelector('[data-action="open-location"]')).toBeNull();
    });
});
