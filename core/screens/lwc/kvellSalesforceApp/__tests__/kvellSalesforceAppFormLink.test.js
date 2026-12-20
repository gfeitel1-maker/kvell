// The teacher form's link in Setup (FORM-29, D245, D269), through Salesforce's KvellFormLink: read for the
// location shown, made when the switch is just ticked and there is none, made new after a question, and
// said plainly where the form's page isn't online (FORM-26, FORM-27). Salesforce is the in-memory door over
// three invented locations, and KvellFormLink a stand-in keeping a made-up key per location.
import KvellSalesforceApp from 'c/kvellSalesforceApp';
import loadCenter from '@salesforce/apex/KvellController.loadCenter';
import applyChange from '@salesforce/apex/KvellController.applyChange';
import changesSince from '@salesforce/apex/KvellController.changesSince';
import readLink from '@salesforce/apex/KvellFormLink.readLink';
import replaceLink from '@salesforce/apex/KvellFormLink.replaceLink';
import { memoryDoor } from 'kvell-door/memoryDoor';
import { recordsOfLocations } from 'kvell-test/previewCenter';
import { exampleLocations } from 'kvell-test/centers/locations';
import { flushTask, resetPage, mount } from 'kvell-test/testSupport';
import { noSite, NEW_LINK_QUESTION } from 'c/kvellFormLink';

jest.mock('@salesforce/apex/KvellController.loadCenter', () => ({ default: jest.fn() }), { virtual: true });
jest.mock('@salesforce/apex/KvellController.applyChange', () => ({ default: jest.fn() }), { virtual: true });
jest.mock('@salesforce/apex/KvellController.changesSince', () => ({ default: jest.fn() }), { virtual: true });
jest.mock('@salesforce/apex/KvellFormLink.readLink', () => ({ default: jest.fn() }), { virtual: true });
jest.mock('@salesforce/apex/KvellFormLink.replaceLink', () => ({ default: jest.fn() }), { virtual: true });

const NOW = Date.UTC(2026, 11, 7, 14, 0);
const DAY = '2026-12-07';
const SITE = 'https://example-center.my.salesforce-sites.com/timeoff';
const settle = async (turns = 14) => {
    for (let i = 0; i < turns; i++) await flushTask();
};

let door;
let keys;
let site;
let made;
const answerOf = (locationId) => {
    const key = keys[locationId];
    const state = !site ? 'noSite' : key ? 'set' : 'none'; // as KvellFormLink.answer: no site said first
    return { location: locationId, state, link: state === 'set' ? `${site}?key=${key}` : null, message: null };
};
beforeEach(() => {
    jest.spyOn(Date, 'now').mockReturnValue(NOW);
    window.localStorage.clear();
    door = memoryDoor(recordsOfLocations(exampleLocations(DAY)), { start: NOW, me: 'u1', users: { u1: 'Dana' } });
    keys = {};
    site = SITE;
    made = 0;
    loadCenter.mockImplementation(async ({ fromDate, toDate, locationId }) => door.load(fromDate, toDate, locationId));
    applyChange.mockImplementation(async ({ change }) => door.apply(change));
    changesSince.mockImplementation(async () => ({ now: door.now(), me: 'u1', entries: [] }));
    readLink.mockImplementation(async ({ locationId }) => answerOf(locationId));
    replaceLink.mockImplementation(async ({ locationId }) => {
        keys[locationId] = `madeUpKey${++made}`.padEnd(43, 'x');
        return answerOf(locationId);
    });
});

afterEach(() => {
    resetPage();
    jest.restoreAllMocks();
    for (const f of [loadCenter, applyChange, changesSince, readLink, replaceLink]) f.mockReset();
    window.localStorage.clear();
});

const opened = async () => {
    const el = mount('c-kvell-salesforce-app', KvellSalesforceApp, {});
    await settle();
    return el;
};
const app = (el) => el.shadowRoot.querySelector('c-kvell-app');
const setup = (el) => app(el).shadowRoot.querySelector('c-kvell-setup').shadowRoot;
const block = (el) => setup(el).querySelector('c-kvell-form-link')?.shadowRoot ?? null;
const openSetup = async (el) => {
    app(el).shadowRoot.querySelector('c-kvell-nav').dispatchEvent(new CustomEvent('navigate', { detail: { screen: 'setup' } }));
    await settle();
};
const here = () => door.load(null, null, null).location;
const tick = async (el, on) => {
    const box = setup(el).querySelector('[data-field="formOn"]');
    box.checked = on;
    box.dispatchEvent(new CustomEvent('change'));
    await settle();
};
const press = async (root, action) => {
    root.querySelector(`[data-action="${action}"]`).click();
    await settle();
};

describe('the teacher form link in Setup', () => {
    test('FORM-29 FORM-26 FORM-27 with the form on, the link is read for the location shown, made, copied and made new after a question', async () => {
        Object.assign(navigator, { clipboard: { writeText: jest.fn(async () => {}) } });
        const el = await opened();
        await openSetup(el);
        expect(readLink).toHaveBeenCalledWith({ locationId: here() });
        expect(replaceLink).not.toHaveBeenCalled(); // opening Setup never makes one
        expect(block(el).textContent).toContain('This location has no form link yet.');
        await press(block(el), 'make-link');
        const first = `${SITE}?key=${keys[here()]}`;
        const box = block(el).querySelector('[data-field="form-link"]');
        expect([box.value, box.readOnly]).toEqual([first, true]);
        await press(block(el), 'copy-link');
        expect(navigator.clipboard.writeText).toHaveBeenCalledWith(first);
        expect(block(el).querySelector('[role="status"]').textContent).toBe('Copied.');
        // Make a new link asks first, in plain words; Keep changes nothing.
        await press(block(el), 'new-link');
        expect(block(el).querySelector('.kv-ask p').textContent).toBe(NEW_LINK_QUESTION);
        expect(block(el).activeElement?.dataset.action ?? block(el).querySelector(':focus')?.dataset.action).toBe('new-link-yes');
        await press(block(el), 'new-link-keep');
        expect([replaceLink.mock.calls.length, block(el).querySelector('.kv-ask')]).toEqual([1, null]);
        await press(block(el), 'new-link');
        await press(block(el), 'new-link-yes');
        const second = block(el).querySelector('[data-field="form-link"]').value;
        expect([replaceLink.mock.calls.length, second !== first, second]).toEqual([2, true, `${SITE}?key=${keys[here()]}`]);
        expect(block(el).querySelector('[role="status"]').textContent).toBe('A new link was made. The old one no longer works.');
    });

    test('FORM-29 FORM-24 ticked after being off, a link is made at once where there is none; unticked, none shows and the key stays', async () => {
        door.records.centers.forEach((c) => (c.Form_Off__c = true));
        const el = await opened();
        await openSetup(el);
        expect(block(el)).toBe(null);
        expect(readLink).not.toHaveBeenCalled();
        await tick(el, true);
        expect(replaceLink).toHaveBeenCalledTimes(1);
        const link = block(el).querySelector('[data-field="form-link"]').value;
        expect(link).toBe(`${SITE}?key=${keys[here()]}`);
        // Unticked: no link shown, and nothing made or removed; ticked again, the same link.
        await tick(el, false);
        expect(block(el)).toBe(null);
        await tick(el, true);
        expect(replaceLink).toHaveBeenCalledTimes(1);
        expect(block(el).querySelector('[data-field="form-link"]').value).toBe(link);
    });

    test('FORM-29 where the form\'s page isn\'t online, the switch shows with a plain line naming the center\'s own step, and no link', async () => {
        site = null;
        keys[door.load(null, null, null).location] = 'aKeyAlreadyMadeForThisLocation_0123456789';
        const el = await opened();
        await openSetup(el);
        expect(setup(el).querySelector('[data-field="formOn"]').checked).toBe(true);
        expect(block(el).querySelector('[data-note="no-site"]').textContent).toBe(noSite());
        expect(noSite()).toMatch(/Salesforce Site, whose terms your center accepts.*deploy-to-org/);
        expect(noSite({ center: 'co-op' })).toMatch(/your co-op's own step: a Salesforce Site, whose terms your co-op accepts/);
        expect(block(el).querySelector('[data-field="form-link"]')).toBe(null);
        expect(block(el).textContent).not.toContain('aKeyAlreadyMade');
    });

    test('FORM-29 FORM-26 with no page online and no key, the Site line shows, and ticking the switch makes nothing', async () => {
        site = null;
        door.records.centers.forEach((c) => (c.Form_Off__c = true));
        const el = await opened();
        await openSetup(el);
        await tick(el, true);
        expect(block(el).querySelector('[data-note="no-site"]').textContent).toBe(noSite());
        expect([block(el).querySelector('[data-action="make-link"]'), block(el).textContent.includes('no form link yet')]).toEqual([null, false]);
        expect(replaceLink).not.toHaveBeenCalled();
    });

    test('FORM-29 FORM-26 a refusal is said in its own words; a failed new link says so and keeps the link', async () => {
        readLink.mockRejectedValueOnce({ body: { message: "That location isn't available. Please reload the page." } });
        const el = await opened();
        await openSetup(el);
        expect(block(el).querySelector('[role="alert"]').textContent).toBe("That location isn't available. Please reload the page.");
        // A replacing that failed is answered with the link as it still is, and a message (FORM-27).
        keys[here()] = 'aKeyAlreadyMadeForThisLocation_0123456789';
        readLink.mockImplementation(async ({ locationId }) => answerOf(locationId));
        replaceLink.mockImplementationOnce(async ({ locationId }) => ({ ...answerOf(locationId), message: "The form link wasn't replaced. Please try again. For support: K7Q-4MX." }));
        await tick(el, false);
        await tick(el, true);
        await press(block(el), 'new-link');
        await press(block(el), 'new-link-yes');
        expect(block(el).querySelector('[role="alert"]').textContent).toContain("wasn't replaced");
        expect(block(el).querySelector('[data-field="form-link"]').value).toBe(`${SITE}?key=aKeyAlreadyMadeForThisLocation_0123456789`);
    });

    test('FORM-29 an answer for a location no longer shown changes nothing', async () => {
        let late;
        readLink.mockImplementationOnce(() => new Promise((resolve) => (late = resolve)));
        const el = await opened();
        const first = here();
        await openSetup(el);
        expect(block(el).textContent).toContain("Getting the form's link…");
        const other = door.load(null, null, null).locations.find((l) => l.id !== first).id;
        app(el).dispatchEvent(new CustomEvent('switchlocation', { detail: { id: other } }));
        await settle(30);
        late({ location: first, state: 'set', link: `${SITE}?key=theFirstLocationsKeyMadeUp_0123456789abc`, message: null });
        await settle();
        const now = app(el).formLink;
        expect(now?.link ?? null).not.toBe(`${SITE}?key=theFirstLocationsKeyMadeUp_0123456789abc`);
    });
});
