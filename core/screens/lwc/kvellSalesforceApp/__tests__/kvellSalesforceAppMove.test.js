// The move to People and access through the frame (docs/engineering/access-move.md): offered only where the load says so, its calls KvellMove's;
// and, in a center moved over, People and access while one person runs everything. Salesforce is the in-memory door; every name is invented.
import KvellSalesforceApp from 'c/kvellSalesforceApp';
import loadCenter from '@salesforce/apex/KvellController.loadCenter';
import changesSince from '@salesforce/apex/KvellController.changesSince';
import peoplePage from '@salesforce/apex/KvellPeople.page';
import movePage from '@salesforce/apex/KvellMove.page';
import moveChange from '@salesforce/apex/KvellMove.change';
import { recordsOfLocations } from 'kvell-test/previewCenter';
import { moveCenter } from 'kvell-test/centers/move';
import { memoryDoor } from 'kvell-door/memoryDoor';
import { emptyExampleCenter } from 'kvell-test/centers/empty';
import { flushTask, resetPage, mount } from 'kvell-test/testSupport';

jest.mock('@salesforce/apex/KvellController.loadCenter', () => ({ default: jest.fn() }), { virtual: true });
jest.mock('@salesforce/apex/KvellController.changesSince', () => ({ default: jest.fn() }), { virtual: true });
jest.mock('@salesforce/apex/KvellController.loadHistory', () => ({ default: jest.fn(async () => ({ entries: [] })) }), { virtual: true });
jest.mock('@salesforce/apex/KvellAccess.whoCanOpen', () => ({ default: jest.fn(async () => ({ people: [], canChange: true, limited: false })) }), { virtual: true });
jest.mock('@salesforce/apex/KvellPeople.page', () => ({ default: jest.fn() }), { virtual: true });
jest.mock('@salesforce/apex/KvellMove.page', () => ({ default: jest.fn() }), { virtual: true });
jest.mock('@salesforce/apex/KvellMove.change', () => ({ default: jest.fn() }), { virtual: true });

const DAY = '2026-12-07';
const NOW = Date.parse('2026-12-07T17:00:00Z');
const settle = async (turns = 40) => {
    for (let i = 0; i < turns; i++) await flushTask();
};
const app = (el) => el.shadowRoot.querySelector('c-kvell-app');
const inside = (el, tag) => app(el).shadowRoot.querySelector(tag);
const nav = (el) => inside(el, 'c-kvell-nav');
const listed = (el) => nav(el).items.map((i) => i.key);
const go = async (el, screen) => {
    nav(el).dispatchEvent(new CustomEvent('navigate', { detail: { screen } }));
    await settle();
};
const inSetup = (el, action) => inside(el, 'c-kvell-setup').shadowRoot.querySelector(`[data-action=${action}]`);

/** Kvell opened over a door, with `says` over what its load answers. */
async function open(key, says = () => ({}), { empty = false } = {}) {
    const center = moveCenter(key, DAY, NOW);
    const data = empty ? [{ id: 'maple', data: emptyExampleCenter() }] : center.data;
    const door = memoryDoor(recordsOfLocations(data), { start: NOW, me: center.me, users: center.users, overseers: [center.me], ...(center.access ? { saved: { access: center.access }, emails: center.emails } : {}) });
    loadCenter.mockImplementation(async ({ fromDate, toDate, locationId }) => ({ ...door.load(fromDate, toDate, locationId), ...says() }));
    changesSince.mockImplementation(async () => ({ now: door.now(), me: center.me, entries: [] }));
    peoplePage.mockImplementation(async () => door.accessPage());
    movePage.mockImplementation(async () => center.move.calls.page());
    moveChange.mockImplementation(async ({ change }) => center.move.calls.change(JSON.parse(change)));
    const el = mount('c-kvell-salesforce-app', KvellSalesforceApp, {});
    await settle();
    return { el, door };
}

beforeEach(() => jest.spyOn(Date, 'now').mockReturnValue(NOW));
afterEach(() => {
    resetPage();
    jest.clearAllMocks();
    jest.restoreAllMocks();
});

describe('where no move is open', () => {
    test.each([['not said', {}], ['said to be none', { move: false }], ['said some other way', { move: 'yes' }]])('%s: no line in Setup, no page by asking for it, and no call', async (_, says) => {
        const { el } = await open('move', () => says);
        await go(el, 'setup');
        expect(inSetup(el, 'open-move')).toBeNull();
        expect(inSetup(el, 'let-someone')).toBeNull();
        inside(el, 'c-kvell-setup').dispatchEvent(new CustomEvent('navigate', { detail: { screen: 'move' } }));
        await settle();
        expect(inside(el, 'c-kvell-move')).toBeNull();
        expect(movePage).not.toHaveBeenCalled();
        expect(moveChange).not.toHaveBeenCalled();
    });

    test('a new center still being set up offers none either', async () => {
        const { el } = await open('move', () => ({}), { empty: true });
        [...inside(el, 'c-kvell-first-setup').shadowRoot.querySelectorAll('button')].find((b) => /^Start by hand/.test(b.textContent)).click();
        await settle();
        expect(inside(el, 'c-kvell-first-setup').shadowRoot.querySelector('[data-action=open-move]')).toBeNull();
    });
});

describe('while a move is open', () => {
    test("Setup's quiet line opens its page, which sits within Setup, is in no list, and leads back there", async () => {
        const { el } = await open('move', () => ({ move: true }));
        expect(listed(el)).not.toContain('move');
        await go(el, 'setup');
        expect(inSetup(el, 'open-move').textContent).toBe('Move to People and access');
        inSetup(el, 'open-move').click();
        await settle();
        expect(inside(el, 'c-kvell-move').shadowRoot.querySelector('[data-title]').textContent).toBe('Nothing has changed yet.');
        expect(app(el).shadowRoot.textContent).toContain('Signed in: Dana Example, who runs the Salesforce account');
        expect(nav(el).items.filter((i) => i.current).map((i) => i.key)).toEqual(['setup']);
        app(el).shadowRoot.querySelector('[data-action=back]').click();
        await settle();
        expect(inside(el, 'c-kvell-setup')).not.toBeNull();
    });

    test('an answer goes to KvellMove as JSON, and is there when the page is opened again', async () => {
        const { el } = await open('move', () => ({ move: true }));
        await go(el, 'setup');
        inSetup(el, 'open-move').click();
        await settle();
        const yes = () => inside(el, 'c-kvell-move').shadowRoot.querySelector('input[data-set="super morgan"][data-option=yes]');
        yes().checked = true;
        yes().dispatchEvent(new CustomEvent('change'));
        await settle();
        expect(JSON.parse(moveChange.mock.calls[0][0].change)).toMatchObject({ do: 'answer', draft: 1 });
        await go(el, 'home');
        await go(el, 'setup');
        inSetup(el, 'open-move').click();
        await settle();
        expect(yes().checked).toBe(true);
    });

    test("an answer that couldn't be kept is still there after another location was looked at", async () => {
        const { el } = await open('move', () => ({ move: true }));
        const show = async () => {
            await go(el, 'setup');
            inSetup(el, 'open-move').click();
            await settle();
        };
        await show();
        moveChange.mockResolvedValue({ ok: false, kind: 'problem', message: "That didn't work." });
        const yes = () => inside(el, 'c-kvell-move').shadowRoot.querySelector('input[data-set="super morgan"][data-option=yes]');
        yes().checked = true;
        yes().dispatchEvent(new CustomEvent('change'));
        await settle();
        const other = app(el).locations.find((l) => l.id !== app(el).location).id;
        app(el).dispatchEvent(new CustomEvent('switchlocation', { detail: { id: other } }));
        await settle();
        expect(loadCenter.mock.calls.at(-1)[0].locationId).toBe(other);
        await show();
        expect(yes().checked).toBe(true);
    });

    test("a connection lost on Cloudflare, in its own words, leaves the page as it was", async () => {
        const { el } = await open('move', () => ({ move: true }));
        await go(el, 'setup');
        inSetup(el, 'open-move').click();
        await settle();
        const { call } = jest.requireActual('../../../../../cloudflare/apex.ts');
        const real = globalThis.fetch;
        globalThis.fetch = async () => {
            throw new TypeError('Load failed');
        };
        for (const asked of [movePage, moveChange]) asked.mockImplementation(() => call('movePage'));
        const root = () => inside(el, 'c-kvell-move').shadowRoot;
        const yes = root().querySelector('input[data-set="super morgan"][data-option=yes]');
        yes.checked = true;
        yes.dispatchEvent(new CustomEvent('change'));
        await settle();
        globalThis.fetch = real;
        expect(root().querySelector('[data-error]').textContent).toMatch(/^Kvell didn't answer/);
        expect(root().querySelectorAll('[data-question]').length).toBeGreaterThan(0);
    });

    test('once moved over the records are read again, so People and access is in the list, and the page stays to say what is left', async () => {
        let isMoved = false;
        const { el } = await open('move-ready', () => ({ move: true, ...(isMoved ? { peopleAndAccess: 'all' } : {}) }));
        await go(el, 'setup');
        inSetup(el, 'open-move').click();
        await settle();
        isMoved = true;
        const loads = loadCenter.mock.calls.length;
        inside(el, 'c-kvell-move').shadowRoot.querySelector('[data-action=yes]').click();
        await settle();
        expect(loadCenter.mock.calls.length).toBe(loads + 1);
        expect(inside(el, 'c-kvell-move').shadowRoot.querySelector('[data-title]').textContent).toBe('This center is moved over.');
        expect(listed(el)).toContain('people');
    });

    test('a move that ends while its page is open leaves no way to it', async () => {
        const { el } = await open('move', () => ({ move: true }));
        await go(el, 'setup');
        inSetup(el, 'open-move').click();
        await settle();
        app(el).data = { ...app(el).data, move: undefined };
        await settle();
        expect(inside(el, 'c-kvell-move')).toBeNull();
        expect(inside(el, 'c-kvell-home')).not.toBeNull();
    });

    test('whoever runs the account and opens no location has the page by itself, before the move and after it', async () => {
        const nothing = { location: null, locations: [], records: undefined, noneToOpen: true, move: true };
        const { el } = await open('move-ready', () => nothing);
        const page = () => el.shadowRoot.querySelector('c-kvell-move').shadowRoot;
        expect(app(el)).toBeNull();
        expect(el.shadowRoot.querySelector('.error')).toBeNull();
        expect(page().querySelector('h1').textContent).toBe('Move to People and access');
        page().querySelector('[data-action=yes]').click();
        await settle();
        expect(page().querySelector('[data-title]').textContent).toBe('This center is moved over.');
    });

    test('a new center still being set up offers it beside its own steps', async () => {
        const { el } = await open('move', () => ({ move: true }), { empty: true });
        const setup = inside(el, 'c-kvell-first-setup').shadowRoot;
        [...setup.querySelectorAll('button')].find((b) => /^Start by hand/.test(b.textContent)).click();
        await settle();
        setup.querySelector('[data-action=open-move]').click();
        await settle();
        expect(inside(el, 'c-kvell-move')).not.toBeNull();
    });
});

describe('a center one person runs', () => {
    test("has no People and access in the list; Setup's quiet line opens it, within Setup", async () => {
        const { el } = await open('one-admin');
        expect(app(el).data.peopleAndAccess).toBe('one');
        expect(listed(el)).not.toContain('people');
        await go(el, 'setup');
        expect(inSetup(el, 'open-move')).toBeNull();
        expect(inSetup(el, 'let-someone').textContent).toBe('Let someone else use Kvell');
        expect(app(el).shadowRoot.querySelector('[data-section=whoOpens]')).toBeNull();
        inSetup(el, 'let-someone').click();
        await settle();
        expect(inside(el, 'c-kvell-people').shadowRoot.querySelector('section')).not.toBeNull();
        expect(nav(el).items.filter((i) => i.current).map((i) => i.key)).toEqual(['setup']);
        app(el).shadowRoot.querySelector('[data-action=back]').click();
        await settle();
        expect(inside(el, 'c-kvell-setup')).not.toBeNull();
    });

    test.each([['all'], ['ask']])('with more than one (%s) it is in the list, and the line is gone', async (may) => {
        const { el } = await open('one-admin', () => ({ peopleAndAccess: may }));
        expect(listed(el)).toContain('people');
        await go(el, 'setup');
        expect(inSetup(el, 'let-someone')).toBeNull();
    });

    test("never in a center not moved over, though one person is all there is", async () => {
        const { el } = await open('move-ordinary');
        expect(app(el).data).not.toHaveProperty('peopleAndAccess');
        await go(el, 'setup');
        expect(inSetup(el, 'let-someone')).toBeNull();
    });
});
