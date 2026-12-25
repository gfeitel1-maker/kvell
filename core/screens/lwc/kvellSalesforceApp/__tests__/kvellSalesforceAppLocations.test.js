// Several locations in one Salesforce (D119, D126): the switch, and that nothing of one ever shows
// at, or saves to, another. Salesforce is the in-memory door over three invented locations.
import KvellSalesforceApp from 'c/kvellSalesforceApp';
import loadCenter from '@salesforce/apex/KvellController.loadCenter';
import applyChange from '@salesforce/apex/KvellController.applyChange';
import changesSince from '@salesforce/apex/KvellController.changesSince';
import whoCanOpen from '@salesforce/apex/KvellAccess.whoCanOpen';
import loadHistory from '@salesforce/apex/KvellController.loadHistory';
import { memoryDoor } from 'kvell-door/memoryDoor';
import { recordsOfLocations } from 'kvell-test/previewCenter';
import { exampleLocations } from 'kvell-test/centers/locations';
import { tellFrame } from 'c/kvellAutosave';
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
    for (const f of [loadCenter, applyChange, changesSince, loadHistory, whoCanOpen]) f.mockReset();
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
/** A location being set up shows only the first setup (SETUP-180), with its own choice of location. */
const firstSetup = (el) => inApp(el, 'c-kvell-first-setup')?.shadowRoot ?? null;
const choose = async (el, id, turns) => {
    if (firstSetup(el)) {
        const select = firstSetup(el).querySelector('.top-location select');
        select.value = id;
        select.dispatchEvent(new CustomEvent('change'));
        await settle(turns);
        return;
    }
    picker(el).click();
    await settle(1);
    choice(el, id).click();
    await settle(turns);
};
const choices = (el) => [...app(el).shadowRoot.querySelectorAll('.kv-location-list button[data-id]')];
const choice = (el, id) => choices(el).find((b) => b.dataset.id === id);
const pickerName = (el) => {
    const select = firstSetup(el)?.querySelector('.top-location select');
    return select ? select.selectedOptions[0].textContent.trim() : picker(el).textContent.trim();
};
/** The locations the list offers. */
const offered = async (el) => {
    const select = firstSetup(el)?.querySelector('.top-location select');
    if (select) return [...select.options].map((o) => o.textContent);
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
        // Focus is on the new screen's title, Today, where Kvell opens (SHOW-638); the last screen isn't carried over.
        expect([inApp(el, '.title').textContent, app(el).shadowRoot.activeElement?.className]).toEqual(['This week', 'title kv-focus']);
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
        // Willow is being set up: the first setup, nothing of the last location's (SETUP-180).
        expect([Boolean(firstSetup(el)), inApp(el, '[data-note="frame"]')]).toEqual([true, null]);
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
        // No Undo offered in the saved line here (SHOW-291); Ctrl+Z, and an undo sent anyway, take back nothing.
        expect(inApp(el, '[data-action="undo"]')).toBeNull();
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, cancelable: true }));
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
        expect(inApp(el, '.leave-status').textContent).toContain('Choosing Maple Example again will stop it partway.');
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

    test('SHOW-139 a button with the location\'s name opens the list, the one shown chosen in it; Escape, a press elsewhere or tabbing away closes it', async () => {
        const el = await opened();
        const open = async () => {
            press(picker(el));
            picker(el).click(); // which Safari gives no focus (as here), so the list takes it itself
            await settle(1);
            expect(app(el).shadowRoot.activeElement).toBe(picker(el));
            expect([picker(el).getAttribute('aria-expanded'), choices(el).length]).toEqual(['true', 3]);
        };
        const press = (at) => at.dispatchEvent(new CustomEvent('pointerdown', { bubbles: true, composed: true }));
        const closed = () => expect([picker(el).getAttribute('aria-expanded'), choices(el).length, app(el).location]).toEqual(['false', 0, 'birch']);
        closed();
        await open();
        expect(choices(el).map((b) => [b.getAttribute('aria-current'), b.classList.contains('kv-selected')])).toEqual([['true', true], [null, false], [null, false]]);
        choice(el, 'maple').focus();
        choice(el, 'maple').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true }));
        await settle(1);
        closed();
        expect(app(el).shadowRoot.activeElement).toBe(picker(el));
        // A mouse in Safari: nothing in the list has been given focus, and Escape is heard all the same.
        await open();
        app(el).shadowRoot.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true }));
        await settle(1);
        closed();
        // Safari gives a press on a choice's focus to the list's wrapper, and the list stays for the click.
        await open();
        press(choice(el, 'maple'));
        inApp(el, '.kv-location').focus();
        await settle(1);
        expect([choices(el).length, app(el).shadowRoot.activeElement]).toEqual([3, inApp(el, '.kv-location')]);
        press(inApp(el, '.title')); // a tap on nothing, which iOS may send no click for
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
        expect(inApp(el, '[data-note="frame"]').textContent).toBe("Maple Example is no longer available.");
    });

    test('SHOW-137 a refusal still said where a read finds the location gone goes along to the one shown instead', async () => {
        const el = await opened();
        await choose(el, 'maple');
        applyChange.mockResolvedValueOnce({ ok: false, kind: 'refused', message: 'Name is too long.' });
        save(el, childCount('maple-room-01', 3));
        await settle();
        door.records.centers = door.records.centers.filter((c) => c.Id !== 'maple');
        app(el).dispatchEvent(new CustomEvent('needdata', { detail: { date: '2027-03-01' } }));
        await settle();
        expect(app(el).data.center.name).toBe('Birch Example');
        expect(inApp(el, '[data-note="frame"]').textContent).toBe('Maple Example is no longer available. Maple Example: Name is too long.');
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
        expect(note).toContain("Maple Example is no longer available.");
        expect(note).toContain('Your change is saved, but no messages were drafted.');
    });
});

/** Every location kept to the people chosen; Dana, signed in, isn't an overseer and was chosen at these. */
const onlyChosen = (...ids) => {
    door = memoryDoor(recordsOfLocations(exampleLocations(DAY)), { start: NOW, me: 'u1', users: { u1: 'Dana', u2: 'Jordan' }, overseers: ['u2'] });
    for (const c of door.records.centers) c.Only_People_Chosen__c = true;
    for (const id of ids) letIn(id);
};
const letIn = (id) => door.apply({ seen: door.now(), location: id, steps: [{ op: 'whoOpens', o: 'Kvell_Center__c', id, add: 'u1' }] }, { by: 'u2' });
const letOut = (id) => door.apply({ seen: door.now(), location: id, steps: [{ op: 'whoOpens', o: 'Kvell_Center__c', id, remove: 'u1' }] }, { by: 'u2' });
const alertSaid = (el) => el.shadowRoot.querySelector('[role="alert"]')?.textContent;
const look = async () => {
    window.dispatchEvent(new Event('focus'));
    await settle(30);
};
const NONE = "You don't have access to Kvell. Please ask whoever manages it at your center.";

describe('none to open', () => {
    test('ACCESS-47 opening with none to open says so, with nothing to set up or add', async () => {
        onlyChosen();
        const el = await opened();
        expect([alertSaid(el), app(el)]).toEqual([NONE, null]);
        expect(el.shadowRoot.querySelectorAll('button')).toHaveLength(1);
        letIn('maple');
        el.shadowRoot.querySelector('button').click(); // Try again
        await settle();
        expect([alertSaid(el), app(el).data.center.name]).toEqual([undefined, 'Maple Example']);
    });

    test('ACCESS-47 losing the last one leaves what is shown, refuses every save and never shows the first setup', async () => {
        onlyChosen('birch');
        const el = await opened();
        const { data } = app(el);
        await openScreen(el, 'setup');
        letOut('birch');
        save(el, childCount('birch-room-01', 5, 'a'));
        await settle(30);
        const shut = "Birch Example is no longer available. Changes can't be saved.";
        expect([alertSaid(el), app(el).data, app(el).saved]).toEqual([shut, data, { token: 'a', ok: false, error: shut, said: null }]);
        applyChange.mockClear();
        save(el, childCount('birch-room-01', 6, 'b'));
        app(el).dispatchEvent(new CustomEvent('addlocation', { detail: { name: 'Ours', token: 'c' } }));
        await settle(30);
        expect(applyChange).not.toHaveBeenCalled();
        expect([app(el).saved.ok, app(el).saved.error, alertSaid(el)]).toEqual([false, shut, shut]);
        await openScreen(el, 'home');
        expect([inApp(el, 'c-kvell-home') !== null, firstSetup(el)]).toEqual([true, null]);
        expect(door.records.centers).toHaveLength(3);
        expect(roomAt('birch-room-01').Child_Count__c).not.toBe(5);
    });

    test('ACCESS-47 let back in, the next look finds it: saving works again, and what was typed is still there', async () => {
        onlyChosen('birch');
        const el = await opened();
        await openScreen(el, 'setup');
        const box = () => setup(el).querySelector('[data-field="name"]');
        letOut('birch');
        // Found by the look's own reload, after another admin's change: nothing is said of that change.
        changesSince.mockResolvedValueOnce({ now: door.now(), me: 'u1', entries: [{ id: 'e1', by: 'Jordan', byId: 'u2', label: 'Changed a room' }] });
        await look();
        const shut = "Birch Example is no longer available. Changes can't be saved.";
        expect([alertSaid(el), inApp(el, '[data-note="frame"]')?.textContent ?? '']).toEqual([shut, '']);
        await type(box(), 'Birch Renamed');
        await settle(20);
        expect([box().value, sent().length]).toEqual(['Birch Renamed', 0]);
        // Still out, and a load that fails: said the same.
        await look();
        loadCenter.mockRejectedValueOnce({ body: { message: 'Salesforce is busy.' } });
        await look();
        expect(alertSaid(el)).toBe(shut);
        letIn('birch');
        await look();
        expect([alertSaid(el), app(el).location, box().value]).toEqual([undefined, 'birch', 'Birch Renamed']);
        box().dispatchEvent(new CustomEvent('change'));
        setup(el).querySelector('[data-action="try-again"], [data-action="save"]')?.click();
        await settle(20);
        expect(door.records.centers.find((c) => c.Id === 'birch').Name).toBe('Birch Renamed');
    });

    test('ACCESS-47 SHOW-137 lost during a switch: what was refused is said, what was typed waits, and it is there once let back in', async () => {
        onlyChosen('birch', 'maple');
        const el = await opened();
        await openScreen(el, 'setup');
        letOut('birch');
        letOut('maple');
        type(setup(el).querySelector('[data-field="name"]'), 'Birch Renamed'); // its save still going
        app(el).dispatchEvent(new CustomEvent('switchlocation', { detail: { id: 'maple' } }));
        await settle(40);
        expect(app(el)).toBeNull();
        expect(alertSaid(el)).toContain(NONE);
        expect(alertSaid(el)).toMatch(/Birch Example: .*is no longer available/);
        letIn('birch');
        el.shadowRoot.querySelector('button').click(); // Try again
        await settle(20);
        await openScreen(el, 'setup');
        expect([app(el).location, setup(el).querySelector('[data-field="name"]').value]).toEqual(['birch', 'Birch Renamed']);
    });

    test('ACCESS-47 a new center left being set up in another tab makes no location, whether another is there to open or not', () => {
        onlyChosen();
        const first = { seen: door.now(), steps: [{ op: 'create', o: 'Kvell_Center__c', fields: { Name: 'Ours' } }] };
        expect(door.apply(first).message).toBe(`${NONE} Nothing was saved.`);
        letIn('birch');
        expect(door.apply(first).message).toMatch(/^That didn't go through\. Please reload the page and try again\./);
        expect(door.apply({ ...first, location: 'maple' }).ok).toBe(false);
        expect(door.apply({ ...first, location: 'birch' }).ok).toBe(true);
    });

    test('SHOW-137 a save refused on the way to one that can\'t be opened is said all the same', async () => {
        onlyChosen('birch', 'maple');
        const el = await opened();
        picker(el).click();
        await settle(1);
        letOut('maple');
        letIn('willow');
        applyChange.mockResolvedValueOnce({ ok: false, kind: 'refused', message: 'Salesforce said no.' });
        save(el, childCount('birch-room-01', 5, 'a'));
        choice(el, 'maple').click();
        await settle(40);
        const note = inApp(el, '[data-note="frame"]').textContent;
        expect(note).toContain("Maple Example is no longer available.");
        expect(note).toContain('Birch Example: Salesforce said no.');
    });
});

describe('all locations', () => {
    const all = async (el) => {
        picker(el).click();
        await settle(1);
        inApp(el, '[data-action="all-locations"]').click();
        await settle(30);
    };
    const lines = (el) => [...inApp(el, 'c-kvell-overview').shadowRoot.querySelectorAll('.row')];
    const line = (el, id) => lines(el).find((b) => b.dataset.id === id);
    const counts = (b) => Object.fromEntries([...b.querySelectorAll('[data-count]')].map((c) => [c.dataset.count, c.textContent]));

    test('SHOW-140 last in the list: a line for each, and choosing one shows it on Today; the one shown too', async () => {
        const el = await opened();
        await openScreen(el, 'rooms');
        await all(el);
        expect([inApp(el, '.title').textContent, app(el).shadowRoot.activeElement?.className]).toEqual(['All locations', 'title kv-focus']);
        expect(lines(el).map((b) => b.querySelector('.name').textContent)).toEqual(['Birch Example', 'Maple Example', 'Willow Example']);
        expect([...inApp(el, 'c-kvell-overview').shadowRoot.querySelectorAll('input, select, textarea')]).toEqual([]);
        line(el, 'birch').click();
        await settle(2);
        expect([inApp(el, '.title').textContent, pickerName(el)]).toEqual(['This week', 'Birch Example']);
        await all(el);
        line(el, 'maple').click();
        await settle();
        expect([inApp(el, '.title').textContent, app(el).data.center.name]).toEqual(['This week', 'Maple Example']);
        await all(el);
        picker(el).click();
        await settle(1);
        expect(inApp(el, '[data-action="all-locations"]').getAttribute('aria-current')).toBe('true');
        choice(el, 'maple').click(); // the one shown, from the list
        await settle(2);
        expect(inApp(el, '.title').textContent).toBe('This week');
    });

    test('SHOW-141 each line\'s counts are the ones its own screens show, with no name and no reason', async () => {
        // Something of everything, at each of two.
        for (const id of ['birch', 'maple']) {
            const at = door.records.teachers.filter((t) => t.Center__c === id);
            door.records.absences.push(...at.slice(0, 2).map((t, i) => ({ Id: `${id}-away-${i}`, Teacher__c: t.Id, Date__c: DAY, Reason__c: 'Private reason' })));
            door.records.requests.push({ Id: `${id}-req`, Center__c: id, Teacher__c: at[0].Id, Status__c: 'New', Source__c: 'Paste', Start_Date__c: DAY });
            door.records.messages.push({ Id: `${id}-m1`, Teacher__c: at[0].Id, Date__c: DAY, Status__c: 'Draft', Body__c: 'Hi' });
        }
        door.records.messages.push({ Id: 'maple-m2', Teacher__c: door.records.teachers.find((t) => t.Center__c === 'maple').Id, Date__c: DAY, Status__c: 'Failed', Sent_At__c: new Date(NOW).toISOString() });
        const el = await opened();
        await all(el);
        const seen = Object.fromEntries(lines(el).map((b) => [b.dataset.id, counts(b)]));
        expect(seen.birch.requests).not.toBe('0 new requests');
        expect(seen.maple.send).toMatch(/to send, 1 failed$/);
        for (const b of lines(el)) {
            const said = b.textContent;
            for (const t of door.records.teachers) expect(said).not.toContain(t.Name);
            expect(said).not.toContain('Private reason');
        }
        const badge = (key) => inApp(el, 'c-kvell-nav').items.find((i) => i.key === key).badgeWords ?? '';
        // Willow is being set up, so it shows only the first setup (SETUP-180): its line is checked against the others'.
        for (const id of ['birch', 'maple']) {
            if (app(el).location !== id) await choose(el, id, 30);
            const own = seen[id];
            expect([id, own.cover]).toEqual([id, badge('day') ? badge('day').replace(/^, | today$/g, '') : own.cover.replace(/^[1-9]/, '0')]);
            expect([id, parseInt(own.requests, 10)]).toEqual([id, parseInt(badge('leave').replace(', ', '') || '0', 10)]);
            expect([id, own.send]).toEqual([id, (badge('tosend') || ', 0 to send').slice(2)]);
            await openScreen(el, 'home');
            // With everyone out today, This week's Time off count of who is out (SHOW-632, D256) counts them as this line does.
            const marks = Number(inApp(el, 'c-kvell-home').shadowRoot.querySelector('[data-count="timeOff"] .kv-figure').textContent);
            expect([id, marks]).toEqual([id, parseInt(own.out, 10)]);
        }
    });

    test('SHOW-141 a line counts the teachers absent today, as This week\'s round-up does, not the week\'s marks', async () => {
        // One more out today and another out on Wednesday, at each of two (their records hold some out today already).
        for (const id of ['birch', 'maple']) {
            const at = door.records.teachers.filter((t) => t.Center__c === id);
            door.records.absences.push({ Id: `${id}-today`, Teacher__c: at[0].Id, Date__c: DAY },
                { Id: `${id}-later`, Teacher__c: at[1].Id, Date__c: '2026-12-09' });
        }
        const el = await opened();
        await all(el);
        const seen = Object.fromEntries(lines(el).map((b) => [b.dataset.id, counts(b)]));
        for (const id of ['birch', 'maple']) {
            if (app(el).location !== id) await choose(el, id, 30);
            await openScreen(el, 'home');
            const home = inApp(el, 'c-kvell-home').shadowRoot;
            const marks = Number(home.querySelector('[data-count="timeOff"] .kv-figure').textContent);
            // Today's absent (the line, as the round-up counts them) are listed too; Wednesday's is the one more (D256).
            home.querySelector('[data-count="timeOff"]').click();
            await Promise.resolve();
            const later = door.records.absences.find((a) => a.Id === `${id}-later`).Teacher__c;
            const marked = home.querySelector(`.out-name[data-teacher-id="${later}"]`);
            home.querySelector('[data-panel="sheet"] [data-action="close"]').click();
            await Promise.resolve();
            expect([id, marked !== null, marks - parseInt(seen[id].out, 10)]).toEqual([id, true, 1]);
        }
    });

    test('SHOW-141 read one at a time; one that can\'t be read says so and the rest go on; nothing read becomes any location\'s', async () => {
        const el = await opened();
        const { data } = app(el);
        const answers = [];
        loadCenter.mockImplementation(({ fromDate, toDate, locationId }) => {
            const a = held();
            answers.push({ id: locationId, ...a, go: () => a.resolve(door.load(fromDate, toDate, locationId)) });
            return a.promise;
        });
        loadCenter.mockClear();
        await all(el);
        // The one shown isn't read: its line is what its own screens hold.
        expect(answers.map((a) => a.id)).toEqual(['maple']);
        answers[0].reject(new Error('no'));
        await settle();
        expect(answers.map((a) => a.id)).toEqual(['maple', 'willow']);
        expect(lines(el).map((b) => b.querySelector('.note')?.textContent ?? 'counts')).toEqual(['counts', "Couldn't load", 'Loading…']);
        answers[1].resolve(door.load(null, null, 'birch')); // another answers: never shown as that one's
        await settle();
        expect(line(el, 'willow').querySelector('.note').textContent).toBe("Couldn't load");
        expect([app(el).data, app(el).location, alertSaid(el)]).toEqual([data, 'birch', undefined]);
        // A save is still the shown location's.
        loadCenter.mockImplementation(async ({ fromDate, toDate, locationId }) => door.load(fromDate, toDate, locationId));
        save(el, childCount('birch-room-01', 5, 'a'));
        await settle();
        expect(sent().at(-1).location).toBe('birch');
        // Read again after two minutes, still on screen; not once it has gone.
        Date.now.mockReturnValue(NOW + 121000);
        window.dispatchEvent(new Event('focus'));
        await settle(40);
        expect(lines(el).filter((b) => b.querySelector('.note'))).toEqual([]);
        await openScreen(el, 'home');
        loadCenter.mockClear();
        Date.now.mockReturnValue(NOW + 999000);
        window.dispatchEvent(new Event('focus'));
        await settle();
        expect(loadCenter).not.toHaveBeenCalled();
    });

    /** loadCenter answered by hand: [{ id, go() }], as each is asked for. */
    const byHand = () => {
        const asked = [];
        loadCenter.mockClear();
        loadCenter.mockImplementation(({ fromDate, toDate, locationId }) => {
            const a = held();
            asked.push({ id: locationId, go: () => a.resolve(door.load(fromDate, toDate, locationId)) });
            return a.promise;
        });
        return asked;
    };
    const answerAll = async (asked) => {
        for (let i = 0; i < asked.length; i++) {
            asked[i].go();
            await settle(4);
        }
    };
    const later = async (ms) => {
        Date.now.mockReturnValue(Date.now() + ms);
        window.dispatchEvent(new Event('focus'));
        await settle();
    };
    const said = (el) => lines(el).map((b) => b.querySelector('.note')?.textContent ?? 'counts');

    test('SHOW-141 read again, each line keeps what it said until its new answer; never again while still reading, and two minutes from when it ended', async () => {
        const el = await opened();
        const asked = byHand();
        await all(el);
        await later(119000); // slow
        await answerAll(asked);
        expect([asked.length, said(el)]).toEqual([2, ['counts', 'counts', 'counts']]);
        await later(119000);
        expect(asked).toHaveLength(2); // well over two minutes from its beginning, not from its end
        await later(2000);
        expect([asked.length, said(el)]).toEqual([3, ['counts', 'counts', 'counts']]);
        await later(500000);
        expect(asked).toHaveLength(3); // still reading
    });

    test('SHOW-141 one that never answers is given up on, so the rest are read', async () => {
        const el = await opened();
        const limits = [];
        const real = window.setTimeout;
        jest.spyOn(window, 'setTimeout').mockImplementation((f, ms, ...rest) => (ms === 30000 ? limits.push(f) : real(f, ms, ...rest)));
        const asked = byHand();
        await all(el);
        expect([asked.map((a) => a.id), limits.length]).toEqual([['maple'], 1]);
        limits[0]();
        await settle();
        expect([asked.map((a) => a.id), said(el)]).toEqual([['maple', 'willow'], ['counts', "Couldn't load", 'Loading…']]);
        asked[0].go(); // too late to be shown
        asked[1].go();
        await settle();
        expect(said(el)).toEqual(['counts', "Couldn't load", 'counts']);
    });

    test('SHOW-141 the shown location\'s line is always what its own screens say, though they change after it was read', async () => {
        const el = await opened();
        await all(el);
        const before = counts(line(el, 'birch')).requests;
        const asked = byHand();
        door.records.requests.push({ Id: 'birch-req', Center__c: 'birch', Teacher__c: null, Status__c: 'New', Source__c: 'Paste', Start_Date__c: DAY });
        changesSince.mockResolvedValueOnce({ now: door.now(), me: 'u1', entries: [{ id: 'e-other', by: 'Jordan', byId: 'u2', label: 'Added a request' }] });
        await later(20000);
        await answerAll(asked);
        const badge = inApp(el, 'c-kvell-nav').items.find((i) => i.key === 'leave').badgeWords;
        expect(parseInt(counts(line(el, 'birch')).requests, 10)).toBe(parseInt(before, 10) + 1);
        expect(badge).toContain(String(parseInt(before, 10) + 1));
        expect(asked.map((a) => a.id)).toEqual(['birch']); // the look's own load, no reading of them all
    });

    test('SHOW-140 SHOW-141 the list is what the last answer names: one added while it is read joins it, one taken away goes', async () => {
        onlyChosen('birch', 'maple', 'willow');
        const el = await opened();
        const asked = byHand();
        await all(el);
        letOut('willow');
        door.records.centers.push({ ...door.records.centers[0], Id: 'cedar', Name: 'Cedar Example', Only_People_Chosen__c: false });
        await answerAll(asked);
        expect(asked.map((a) => a.id)).toEqual(['maple', 'cedar']);
        expect(lines(el).map((b) => b.querySelector('.name').textContent)).toEqual(['Birch Example', 'Cedar Example', 'Maple Example']);
    });

    /** Let out of both, which Kvell finds when its records are next read. */
    const loseAll = async (el) => {
        letOut('birch');
        letOut('maple');
        changesSince.mockResolvedValueOnce({ now: door.now(), me: 'u1', entries: [{ id: 'e-out', by: 'Jordan', byId: 'u2', label: 'Changed a room' }] });
        await look();
        expect(alertSaid(el)).toMatch(/is no longer available/);
    };

    test('SHOW-141 ACCESS-47 opened while none can be opened, it is read as soon as the admin is let back in', async () => {
        onlyChosen('birch', 'maple');
        const el = await opened();
        await loseAll(el);
        app(el).dispatchEvent(new CustomEvent('shown', { detail: { screen: 'locations' } }));
        await settle();
        expect(app(el).overview).toBeNull();
        letIn('birch');
        letIn('maple');
        await look();
        expect(app(el).overview.map((r) => [r.id, Boolean(r.counts)])).toEqual([['birch', true], ['maple', true]]);
    });

    test('SHOW-141 ACCESS-47 lines that couldn\'t be read while none can be opened are read again as soon as the admin is let back in', async () => {
        onlyChosen('birch', 'maple');
        const el = await opened();
        await all(el);
        await loseAll(el);
        await later(121000); // read again meanwhile, and refused
        expect(app(el).overview.find((r) => r.id === 'maple').failed).toBe(true);
        letIn('birch');
        letIn('maple');
        await look();
        expect(app(el).overview.map((r) => [r.id, Boolean(r.counts)])).toEqual([['birch', true], ['maple', true]]);
    });

    test('SHOW-141 closing Kvell stops the reading', async () => {
        const el = await opened();
        const asked = byHand();
        await all(el);
        el.remove();
        await answerAll(asked);
        expect(asked).toHaveLength(1);
    });

    test('SHOW-141 leaving it stops the reading', async () => {
        const el = await opened();
        const answer = held();
        loadCenter.mockClear();
        loadCenter.mockImplementationOnce(({ fromDate, toDate, locationId }) => answer.promise.then(() => door.load(fromDate, toDate, locationId)));
        await all(el);
        await openScreen(el, 'home');
        answer.resolve();
        await settle();
        expect([loadCenter.mock.calls.length, app(el).overview]).toEqual([1, null]);
    });

    test('SHOW-141 on a month\'s last evening it reads each over the same dates its own screens open with', async () => {
        Date.now.mockReturnValue(Date.UTC(2027, 0, 1, 5, 30)); // still December 31 in Los Angeles
        const el = await opened();
        loadCenter.mockClear();
        await all(el);
        const dates = () => loadCenter.mock.calls.map(([c]) => c).filter((c) => c.locationId === 'maple').map((c) => [c.fromDate, c.toDate]);
        const read = dates();
        expect(read).toHaveLength(2);
        loadCenter.mockClear();
        await choose(el, 'maple', 30);
        expect(dates()).toEqual(read);
    });
});

describe('who can open this location', () => {
    beforeEach(() => whoCanOpen.mockImplementation(async ({ locationId }) => door.whoCanOpen(locationId)));
    const start = async (el) => {
        await openScreen(el, 'setup');
        // D226: Setup's sections are tabs in the frame's top bar.
        const section = inApp(el, '[role="tab"][data-section="whoOpens"]');
        section?.click();
        await settle(4);
        return section;
    };
    const who = (el) => setup(el).querySelector('c-kvell-who-opens').shadowRoot;
    const people = (el) => [...who(el).querySelectorAll('input[type="checkbox"]')].map((i) => [i.dataset.id, i.checked, i.disabled]);
    const pick = async (el, input, checked) => {
        input.checked = checked;
        input.dispatchEvent(new CustomEvent('change'));
        await settle(30);
    };

    test('SETUP-100 SETUP-101 HIST-24 an overseer chooses, each choice saved at once, at the location shown, in its history and not Undo\'s', async () => {
        door = memoryDoor(recordsOfLocations(exampleLocations(DAY)), { start: NOW, me: 'u1', users: { u1: 'Dana', u2: 'Jordan', u3: 'Casey Example' } });
        const el = await opened();
        expect((await start(el)).textContent).toContain('Who can open this location');
        expect([...who(el).querySelectorAll('input')].map((i) => [i.value, i.checked])).toEqual([['everyone', true], ['chosen', false]]);
        expect([...who(el).querySelectorAll('li')].map((l) => l.textContent)).toEqual(['Casey Example', 'DanaKvell overseer', 'Jordan']);
        await pick(el, who(el).querySelector('[value="chosen"]'), true);
        expect(who(el).querySelector('[role="status"]').textContent).toBe('Saved.');
        expect(people(el)).toEqual([['u3', false, false], ['u1', true, true], ['u2', false, false]]);
        await pick(el, who(el).querySelector('[data-id="u3"]'), true);
        expect(people(el)[0]).toEqual(['u3', true, false]);
        await pick(el, who(el).querySelector('[data-id="u3"]'), false);
        expect(people(el)[0]).toEqual(['u3', false, false]);
        expect(door.history.map((h) => [h.location, h.label])).toEqual([
            ['birch', 'Let only the people chosen open Birch Example'], ['birch', 'Let Casey Example open Birch Example'], ['birch', 'Stopped letting Casey Example open Birch Example']
        ]);
        expect(app(el).undoable).toBeNull();
        expect(door.apply({ undo: door.history[0].id, location: 'birch' }).message).toBe("That can't be undone here. You can change it in Setup.");
        expect(door.records.centers.filter((c) => c.Only_People_Chosen__c).map((c) => c.Id).sort()).toEqual(['birch', 'willow']);
    });

    test('SETUP-101 ACCESS-43 a refusal is said, and the choice goes back', async () => {
        const el = await opened();
        await start(el);
        applyChange.mockResolvedValueOnce({ ok: false, kind: 'refused', message: 'Only a Kvell overseer can change who can open this location. Nothing was saved.' });
        await pick(el, who(el).querySelector('[value="chosen"]'), true);
        expect(who(el).querySelector('[role="alert"]').textContent).toMatch(/^Only a Kvell overseer/);
        expect([...who(el).querySelectorAll('input')].map((i) => i.checked)).toEqual([true, false]);
        expect(who(el).querySelector('[role="status"]').textContent).toBe('');
    });

    test('SETUP-100 ACCESS-46 anyone else only reads it', async () => {
        onlyChosen('birch', 'maple');
        const el = await opened();
        await start(el);
        expect(who(el).querySelectorAll('input')).toHaveLength(0);
        expect(who(el).querySelector('.who').textContent).toBe('Only the people chosen');
        expect([...who(el).querySelectorAll('li')].map((l) => l.textContent)).toEqual(['Dana', 'JordanKvell overseer']);
    });

    test('SETUP-102 opening a limited one to every Kvell admin takes a press of its button in the shared question box; Keep, or choosing back, leaves it (SHOW-181)', async () => {
        const el = await opened();
        await start(el);
        await pick(el, who(el).querySelector('[value="chosen"]'), true);
        applyChange.mockClear();
        const button = (name) => who(el).querySelector(`[data-action="${name}"]`);
        const marked = () => [...who(el).querySelectorAll('input[type="radio"]')].map((i) => i.checked);
        await pick(el, who(el).querySelector('[value="everyone"]'), true); // as an arrow key does
        expect([applyChange.mock.calls.length, button('open-to-everyone').textContent, marked()]).toEqual([0, 'Open to every Kvell admin', [true, false]]);
        expect(who(el).textContent).toContain("They'll be able to see and change everything here, including absence reasons.");
        await pick(el, who(el).querySelector('[value="chosen"]'), true); // and back
        expect([applyChange.mock.calls.length, button('open-to-everyone'), marked()]).toEqual([0, null, [false, true]]);
        await pick(el, who(el).querySelector('[value="everyone"]'), true);
        button('keep-limited').click();
        await settle(4);
        expect([applyChange.mock.calls.length, button('open-to-everyone'), marked()]).toEqual([0, null, [false, true]]);
        expect(who(el).activeElement.value).toBe('chosen');
        await pick(el, who(el).querySelector('[value="everyone"]'), true);
        button('open-to-everyone').click();
        await settle(30);
        expect([applyChange.mock.calls.length, button('open-to-everyone'), marked()]).toEqual([1, null, [true, false]]);
        expect(who(el).activeElement.value).toBe('everyone');
        expect(door.records.centers.find((c) => c.Id === 'birch').Only_People_Chosen__c).toBe(false);
    });

    test('SETUP-100 ACCESS-43 HIST-24 the owner can be put out, the overseer doing so becoming it; someone chosen who is a Kvell admin no longer can be taken off', async () => {
        const left = [];
        door = memoryDoor(recordsOfLocations(exampleLocations(DAY)), { start: NOW, me: 'u1', users: { u1: 'Dana', u2: 'Jordan', u3: 'Casey Example' }, left });
        Object.assign(door.records.centers.find((c) => c.Id === 'birch'), { Only_People_Chosen__c: true, OwnerId: 'u2' });
        door.apply({ seen: door.now(), location: 'birch', steps: [{ op: 'whoOpens', o: 'Kvell_Center__c', id: 'birch', add: 'u3' }] });
        left.push('u3');
        const el = await opened();
        await start(el);
        expect(people(el)).toEqual([['u3', true, false], ['u1', true, true], ['u2', true, false]]);
        expect([...who(el).querySelectorAll('.people label')].map((l) => l.textContent)).toEqual(['Casey ExampleNo longer a Kvell admin', 'DanaKvell overseer', 'JordanOwner']);
        await pick(el, who(el).querySelector('[data-id="u2"]'), false);
        expect([people(el).at(-1), door.records.centers.find((c) => c.Id === 'birch').OwnerId]).toEqual([['u2', false, false], 'u1']);
        expect(door.history.at(-1).label).toBe('Stopped letting Jordan open Birch Example, and took over as its owner');
        await pick(el, who(el).querySelector('[data-id="u3"]'), false);
        expect(people(el).map(([id]) => id)).toEqual(['u1', 'u2']);
        expect(door.history.at(-1).label).toBe('Stopped letting Casey Example open Birch Example');
    });

    // Rust-plan follow-up 13: a change saved and the list then not read again kept the list as it was
    // before, so "Saved." stood beside a box showing the change undone.
    test('SETUP-101 a change saved whose list can\'t be read again says so, never "Saved." beside the list as it was before', async () => {
        door = memoryDoor(recordsOfLocations(exampleLocations(DAY)), { start: NOW, me: 'u1', users: { u1: 'Dana', u2: 'Jordan', u3: 'Casey Example' } });
        const el = await opened();
        await start(el);
        await pick(el, who(el).querySelector('[value="chosen"]'), true);
        whoCanOpen.mockRejectedValueOnce(new Error('The connection dropped.'));
        await pick(el, who(el).querySelector('[data-id="u3"]'), true);
        expect(door.history.at(-1).label).toBe('Let Casey Example open Birch Example');
        const boxes = people(el).filter(([id]) => id === 'u3');
        expect([who(el).querySelector('[role="status"]').textContent, boxes.map(([, checked]) => checked)]).not.toEqual(['Saved.', [false]]);
        expect(who(el).querySelector('[role="alert"]').textContent).toBe("Who can open it couldn't be read again. Open this section again to see it.");
        expect([who(el).querySelector('[role="status"]').textContent, people(el)]).toEqual(['Saved.', []]);
        // Opened again, the list is read, the change in it.
        inApp(el, '[role="tab"][data-section="words"]').click();
        await settle(4);
        await start(el);
        expect(people(el).find(([id]) => id === 'u3')).toEqual(['u3', true, false]);
        expect(who(el).querySelector('[role="alert"]')).toBe(null);
    });

    test('SETUP-101 after a change saved, any later read that fails says the list is out of date, until one is read; opened again, "Loading…" first', async () => {
        door = memoryDoor(recordsOfLocations(exampleLocations(DAY)), { start: NOW, me: 'u1', users: { u1: 'Dana', u2: 'Jordan', u3: 'Casey Example' } });
        const el = await opened();
        await start(el);
        await pick(el, who(el).querySelector('[value="chosen"]'), true);
        whoCanOpen.mockRejectedValueOnce(new Error('The connection dropped.'));
        await pick(el, who(el).querySelector('[data-id="u3"]'), true);
        const UNREAD = "Who can open it couldn't be read again. Open this section again to see it.";
        expect(who(el).querySelector('[role="alert"]').textContent).toBe(UNREAD);
        // Another read (as the 20-second look or a reopening asks), failing too: still out of date, never the plain words.
        const late = held();
        whoCanOpen.mockImplementationOnce(() => late.promise);
        app(el).dispatchEvent(new CustomEvent('needaccess'));
        await settle(2);
        expect([who(el).querySelector('[role="alert"]') === null, who(el).textContent.includes('Loading')]).toEqual([true, true]);
        late.reject(new Error('The connection dropped.'));
        await settle(4);
        expect(who(el).querySelector('[role="alert"]').textContent).toBe(UNREAD);
        // A read that works brings the list, the change in it; a failure after that is said plainly.
        app(el).dispatchEvent(new CustomEvent('needaccess'));
        await settle(4);
        expect(people(el).find(([id]) => id === 'u3')).toEqual(['u3', true, false]);
        whoCanOpen.mockRejectedValueOnce(new Error('The connection dropped.'));
        app(el).dispatchEvent(new CustomEvent('needaccess'));
        await settle(4);
        expect(who(el).querySelector('[role="alert"]').textContent).not.toBe(UNREAD);
    });

    test('SETUP-101 a read asked before a change saved, answered after it, never makes the list current: the save\'s own read failing still says so', async () => {
        door = memoryDoor(recordsOfLocations(exampleLocations(DAY)), { start: NOW, me: 'u1', users: { u1: 'Dana', u2: 'Jordan', u3: 'Casey Example' } });
        const el = await opened();
        await start(el);
        await pick(el, who(el).querySelector('[value="chosen"]'), true);
        // A read in flight (the 20-second look), holding the list from before the change.
        const early = held();
        const before = { everyone: false, canChange: true, more: false, people: [{ id: 'u3', name: 'Casey Example', opens: false, how: null }] };
        whoCanOpen.mockImplementationOnce(() => early.promise);
        app(el).dispatchEvent(new CustomEvent('needaccess'));
        await settle(2);
        // The change saves; its own read fails, after the early one lands.
        const own = held();
        whoCanOpen.mockImplementationOnce(() => own.promise);
        const box = who(el).querySelector('[data-id="u3"]');
        box.checked = true;
        box.dispatchEvent(new CustomEvent('change'));
        await settle(4);
        early.resolve(before);
        await settle(4);
        own.reject(new Error('The connection dropped.'));
        await settle(6);
        expect(who(el).querySelector('[role="alert"]')?.textContent).toBe("Who can open it couldn't be read again. Open this section again to see it.");
    });

    test('SETUP-101 of two answers about who can open it, the one asked for last stands, whichever lands last', async () => {
        const el = await opened();
        const answers = [];
        whoCanOpen.mockImplementation(() => {
            const a = held();
            answers.push(a);
            return a.promise;
        });
        await start(el);
        app(el).dispatchEvent(new CustomEvent('needaccess'));
        const people1 = (name) => ({ everyone: false, canChange: false, more: false, people: [{ id: 'x', name, opens: true, how: 'chosen' }] });
        answers[1].resolve(people1('Newer'));
        await settle(4);
        answers[0].resolve(people1('Older'));
        await settle(4);
        expect(who(el).querySelector('li').textContent).toBe('Newer');
    });

    test('SETUP-100 the only location, limited: it is there, and stays while it is open once every Kvell admin may open it', async () => {
        door = memoryDoor(recordsOfLocations(exampleLocations(DAY).slice(0, 1)), { start: NOW, me: 'u1', users: { u1: 'Dana', u2: 'Jordan' } });
        door.records.centers[0].Only_People_Chosen__c = true;
        const el = await opened();
        expect((await start(el)).textContent).toContain('Who can open this location');
        await pick(el, who(el).querySelector('[value="everyone"]'), true);
        who(el).querySelector('[data-action="open-to-everyone"]').click();
        await settle(30);
        expect(who(el).querySelector('[role="status"]').textContent).toBe('Saved.');
        expect(inApp(el, '[role="tab"][data-section="whoOpens"]')).not.toBeNull();
        inApp(el, '[role="tab"][data-section="words"]').click();
        await settle(4);
        expect(inApp(el, '[role="tab"][data-section="whoOpens"]')).toBeNull();
    });

    test('SETUP-100 with one location, every Kvell admin\'s, there is none of it', async () => {
        door = memoryDoor(recordsOfLocations(exampleLocations(DAY).slice(0, 1)), { start: NOW, me: 'u1' });
        const el = await opened();
        expect(await start(el)).toBeNull();
        expect(whoCanOpen).not.toHaveBeenCalled();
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

    // Rust-plan follow-up 17: checked on save, counted as Salesforce counts (an emoji counts as two).
    test('SHOW-178 SETUP-98 a name over 80 characters is refused in words and nothing is added; 40 emoji are taken', async () => {
        const el = await opened();
        await choose(el, 'maple');
        await start(el);
        const added = jest.fn();
        app(el).addEventListener('addlocation', added);
        await add(el, '\u{1F331}'.repeat(41));
        expect([error(el), added.mock.calls.length]).toEqual(['Use 80 characters or fewer.', 0]);
        await add(el, '\u{1F331}'.repeat(40));
        expect(added.mock.calls.map((c) => c[0].detail.name)).toEqual(['\u{1F331}'.repeat(40)]);
    });

    test('SETUP-180 its name, then it is shown on the first setup, with the last one\'s hours and time zone to start from', async () => {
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
        expect(app(el).data.center).toMatchObject({ name: 'Cedar Example', openTime: '06:30', closeTime: '18:30', timeZone: 'America/Los_Angeles', setupDone: ['center', 'started'] });
        expect(app(el).data.rooms).toEqual([]);
        expect([inApp(el, '.title'), Boolean(firstSetup(el))]).toEqual([null, true]);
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
        expect(el.shadowRoot.querySelector('[role="alert"]').textContent).toBe("That may not have saved. Please check before trying again.");
        expect(setup(el).querySelector('[role="status"]').textContent).toContain('Cedar Example may not have been added.');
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
        expect(el.shadowRoot.querySelector('[role="alert"]').textContent).toBe("Nothing was added. Please try again. Kvell didn't answer. Check the internet connection, then reload the page.");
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
        // Only the first setup shows (SETUP-180), and it offers no other location.
        expect([Boolean(firstSetup(el)), inApp(el, 'c-kvell-setup'), firstSetup(el).querySelector('[data-action="open-location"]')]).toEqual([true, null, null]);
    });
});

describe('SETUP-103 ACCESS-48 removing an empty location', () => {
    const tool = (el) => (firstSetup(el) ?? setup(el)).querySelector('c-kvell-remove-location').shadowRoot;
    const press = async (el, action, rounds = 30) => {
        tool(el).querySelector(`[data-action="${action}"]`).click();
        await settle(rounds);
    };
    /** Cedar Example, just added, with Setup's center section open on it. */
    const onCedar = async () => {
        const el = await opened();
        await openScreen(el, 'setup');
        setup(el).querySelector('[data-action="open-location"]').click();
        await settle(1);
        const input = setup(el).querySelector('.new-location');
        input.value = 'Cedar Example';
        input.dispatchEvent(new CustomEvent('input'));
        setup(el).querySelector('[data-action="add-location"]').click();
        await settle(30);
        // Cedar is empty, so the first setup takes Kvell's place there (SETUP-180).
        expect([pickerName(el), Boolean(firstSetup(el))]).toEqual(['Cedar Example', true]);
        applyChange.mockClear();
        return el;
    };
    const there = (name) => door.records.centers.some((c) => c.Name === name);

    test('asked first, then removed and another shown, saying so; the rest untouched', async () => {
        const el = await onCedar();
        const rooms = door.records.rooms.length;
        await press(el, 'remove-location', 1);
        expect(applyChange).not.toHaveBeenCalled();
        const yes = tool(el).querySelector('[data-action="remove-location-yes"]');
        yes.click();
        yes.click(); // pressed twice, sent once
        await settle(30);
        expect(applyChange).toHaveBeenCalledTimes(1);
        expect(there('Cedar Example')).toBe(false);
        expect(door.records.rooms).toHaveLength(rooms);
        expect(pickerName(el)).not.toBe('Cedar Example');
        expect(inApp(el, '[data-note="frame"]').textContent).toBe('Cedar Example was removed.');
        expect(await offered(el)).not.toContain('Cedar Example');
    });

    test('refused: said, and the location stays on screen', async () => {
        const el = await onCedar();
        applyChange.mockResolvedValueOnce({ ok: false, kind: 'refused', message: 'Salesforce said no.' });
        await press(el, 'remove-location', 1);
        await press(el, 'remove-location-yes');
        expect(el.shadowRoot.querySelector('[role="alert"]').textContent).toBe('Salesforce said no.');
        expect(pickerName(el)).toBe('Cedar Example');
        expect(tool(el).querySelector('.kv-ask')).toBeNull();
        await press(el, 'remove-location', 1); // and can be asked again
        await press(el, 'remove-location-yes');
        expect(there('Cedar Example')).toBe(false);
    });

    test('offered in the first setup, for that one, and in no set-up location\'s Setup', async () => {
        const el = await onCedar();
        expect(tool(el).querySelector('button').textContent).toBe('Remove this location');
        await choose(el, 'maple');
        await openScreen(el, 'setup');
        expect(setup(el).querySelector('c-kvell-remove-location').shadowRoot.querySelector('button')).toBeNull();
    });

    test('HIST-3 removed by someone else meanwhile: refused, and another is shown', async () => {
        const el = await onCedar();
        door.records.centers.splice(door.records.centers.findIndex((c) => c.Name === 'Cedar Example'), 1);
        await press(el, 'remove-location', 1);
        await press(el, 'remove-location-yes');
        expect(pickerName(el)).not.toBe('Cedar Example');
    });

    test('not told whether it went: gone, another is shown; still there, it is said and stays', async () => {
        const el = await onCedar();
        const lost = { body: { message: 'The request timed out.' } };
        applyChange.mockImplementationOnce(async () => {
            throw lost;
        });
        await press(el, 'remove-location', 1);
        await press(el, 'remove-location-yes');
        expect(el.shadowRoot.querySelector('[role="alert"]').textContent).toContain('That may not have saved');
        expect(pickerName(el)).toBe('Cedar Example');
        applyChange.mockImplementationOnce(async ({ change }) => {
            door.apply(change);
            throw lost;
        });
        await press(el, 'remove-location', 1);
        await press(el, 'remove-location-yes');
        expect(pickerName(el)).not.toBe('Cedar Example');
        expect(inApp(el, '[data-note="frame"]').textContent).toContain("Cedar Example is no longer available.");
    });
});

describe('DATA-43 a new school year belongs to one location', () => {
    test('DATA-43 SHOW-137 a first day chosen at one location is not carried to another', async () => {
        const el = await opened();
        app(el).dispatchEvent(new CustomEvent('newyear', { detail: { from: '2027-09-01' } }));
        await settle();
        expect(loadCenter.mock.calls.at(-1)[0].firstDay).toBe('2027-09-01');
        await choose(el, 'maple');
        expect(loadCenter.mock.calls.at(-1)[0]).toMatchObject({ locationId: 'maple' });
        expect(loadCenter.mock.calls.at(-1)[0].firstDay).toBeUndefined();
    });
});
