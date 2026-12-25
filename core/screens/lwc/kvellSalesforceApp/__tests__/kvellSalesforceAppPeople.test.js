// People and access through the frame: whether it is offered comes with the records, as the door says, and its calls are
// KvellPeople's. Salesforce is the in-memory door over the made-up center whose access Kvell keeps; every name is invented.
import KvellSalesforceApp from 'c/kvellSalesforceApp';
import loadCenter from '@salesforce/apex/KvellController.loadCenter';
import applyChange from '@salesforce/apex/KvellController.applyChange';
import changesSince from '@salesforce/apex/KvellController.changesSince';
import whoCanOpen from '@salesforce/apex/KvellAccess.whoCanOpen';
import peoplePage from '@salesforce/apex/KvellPeople.page';
import peopleOlder from '@salesforce/apex/KvellPeople.older';
import peopleChange from '@salesforce/apex/KvellPeople.change';
import peopleFinish from '@salesforce/apex/KvellPeople.finish';
import peopleFindToErase from '@salesforce/apex/KvellPeople.findToErase';
import personJobs from '@salesforce/apex/KvellOnePerson.jobsOf';
import { recordsOfLocations } from 'kvell-test/previewCenter';
import { accessCenter } from 'kvell-test/centers/access';
import { memoryDoor } from 'kvell-door/memoryDoor';
import { flushTask, resetPage, mount } from 'kvell-test/testSupport';

jest.mock('@salesforce/apex/KvellController.loadCenter', () => ({ default: jest.fn() }), { virtual: true });
jest.mock('@salesforce/apex/KvellController.applyChange', () => ({ default: jest.fn() }), { virtual: true });
jest.mock('@salesforce/apex/KvellController.changesSince', () => ({ default: jest.fn() }), { virtual: true });
jest.mock('@salesforce/apex/KvellController.loadHistory', () => ({ default: jest.fn() }), { virtual: true });
jest.mock('@salesforce/apex/KvellAccess.whoCanOpen', () => ({ default: jest.fn() }), { virtual: true });
jest.mock('@salesforce/apex/KvellPeople.page', () => ({ default: jest.fn() }), { virtual: true });
jest.mock('@salesforce/apex/KvellPeople.older', () => ({ default: jest.fn() }), { virtual: true });
jest.mock('@salesforce/apex/KvellPeople.change', () => ({ default: jest.fn() }), { virtual: true });
jest.mock('@salesforce/apex/KvellPeople.finish', () => ({ default: jest.fn() }), { virtual: true });
jest.mock('@salesforce/apex/KvellPeople.findToErase', () => ({ default: jest.fn() }), { virtual: true });
jest.mock('@salesforce/apex/KvellOnePerson.jobsOf', () => ({ default: jest.fn() }), { virtual: true });

const DAY = '2026-12-07';
const NOW = Date.parse('2026-12-07T17:00:00Z');
const settle = async (turns = 40) => {
    for (let i = 0; i < turns; i++) await flushTask();
};
const app = (el) => el.shadowRoot.querySelector('c-kvell-app');
const nav = (el) => app(el).shadowRoot.querySelector('c-kvell-nav');
const people = (frame) => frame.shadowRoot.querySelector('c-kvell-people');
const listed = (el) => nav(el).items.map((i) => i.key);
const go = async (el, screen) => {
    nav(el).dispatchEvent(new CustomEvent('navigate', { detail: { screen } }));
    await settle();
};

/**
 * Kvell opened as `me`, over a door of its own; `moved: false`, the same center with its access not moved over; `alter`, the access
 * records first; `only`, these locations alone (one just added opens on the first setup, with no list of screens).
 */
async function open(me, { moved = true, alter = () => {}, only = null } = {}) {
    const kept = accessCenter(DAY, NOW);
    alter(kept.access);
    const door = memoryDoor(recordsOfLocations(kept.data.filter((d) => !only || only.includes(d.id))), { start: NOW, me, users: kept.users, overseers: ['dana'], ...(moved ? { saved: { access: kept.access }, emails: kept.emails } : {}) });
    loadCenter.mockImplementation(async ({ fromDate, toDate, locationId }) => door.load(fromDate, toDate, locationId));
    changesSince.mockImplementation(async () => ({ now: door.now(), me, entries: [] }));
    peoplePage.mockImplementation(async () => {
        const page = door.accessPage();
        if (!page.ok) throw { body: { message: page.message } };
        return page;
    });
    peopleChange.mockImplementation(async ({ change }) => door.changeAccess(JSON.parse(change)));
    const el = mount('c-kvell-salesforce-app', KvellSalesforceApp, {});
    await settle();
    return { el, door };
}

beforeEach(() => {
    jest.spyOn(Date, 'now').mockReturnValue(NOW);
});
afterEach(() => {
    resetPage();
    jest.clearAllMocks();
    jest.restoreAllMocks();
});

describe('a center whose access hasn\'t moved over', () => {
    test('has no People and access in its list, none by asking for it, and no new call; Setup\'s Who can open is as it was', async () => {
        const { el } = await open('dana', { moved: false, only: ['camp', 'early'] });
        expect(app(el).data).not.toHaveProperty('peopleAndAccess');
        expect(listed(el)).not.toContain('people');
        await go(el, 'people');
        expect(people(app(el))).toBeNull();
        whoCanOpen.mockResolvedValue({ people: [], canChange: true, limited: false });
        app(el).shadowRoot.querySelector('c-kvell-nav').dispatchEvent(new CustomEvent('navigate', { detail: { screen: 'setup' } }));
        await settle();
        app(el).shadowRoot.querySelector('[data-section=whoOpens]').click();
        await settle();
        const setup = app(el).shadowRoot.querySelector('c-kvell-setup').shadowRoot;
        expect(setup.querySelector('c-kvell-who-opens')).not.toBeNull();
        expect(setup.querySelector('[data-action=open-people]')).toBeNull();
        expect(whoCanOpen).toHaveBeenCalled();
        for (const call of [peoplePage, peopleOlder, peopleChange, peopleFinish, peopleFindToErase]) expect(call).not.toHaveBeenCalled();
    });
});

describe('a center whose access Kvell keeps', () => {
    test('someone only let in has no People and access, and Setup says whom to ask', async () => {
        const { el } = await open('jordan', { alter: (access) => {
            access.positions.find((p) => p.Id === 'early-lead').Holders = [];
            access.letIns.find((l) => l.Id === 'in-jordan').Part = 'camp';
        }, only: ['camp', 'early'] });
        expect(app(el).data.peopleAndAccess).toBe('none');
        expect(listed(el)).not.toContain('people');
        await go(el, 'setup');
        app(el).shadowRoot.querySelector('[data-section=whoOpens]').click();
        await settle();
        const setup = app(el).shadowRoot.querySelector('c-kvell-setup').shadowRoot;
        expect(setup.textContent).toContain('Whoever is in charge of this location, or a super admin, can tell you who opens it');
        expect(setup.querySelector('[data-action=open-people]')).toBeNull();
        expect(whoCanOpen).not.toHaveBeenCalled();
    });

    test('a super admin finds it after Setup; its page is read as it opens, who is signed in beside the title', async () => {
        const { el } = await open('morgan');
        expect(listed(el).slice(-2)).toEqual(['setup', 'people']);
        expect(peoplePage).not.toHaveBeenCalled();
        await go(el, 'people');
        expect(peoplePage).toHaveBeenCalledTimes(1);
        expect(people(app(el)).shadowRoot.querySelectorAll('[data-action=look]')).toHaveLength(3);
        expect(app(el).shadowRoot.querySelector('[data-bar-kind]').textContent).toBe('Signed in: Morgan Example, super admin');
    });

    test('a decision goes to KvellPeople.change just as shown, and the records are read again after it', async () => {
        const { el, door } = await open('morgan');
        await go(el, 'people');
        const shows = door.accessPage().requests.find((r) => r.Id === 'ask-jordan').shows;
        const screen = people(app(el)).shadowRoot;
        screen.querySelector('[data-action=look][data-id=ask-jordan]').click();
        await settle();
        const loads = loadCenter.mock.calls.length;
        screen.querySelector('[data-action=approve]').click();
        await settle();
        expect(JSON.parse(peopleChange.mock.calls[0][0].change)).toEqual({ do: 'decide', request: 'ask-jordan', yes: true, shows });
        expect(screen.querySelector('[data-said]').textContent).toMatch(/^Approved\./);
        expect(loadCenter.mock.calls.length).toBe(loads + 1);
    });

    test('a change Salesforce never answered says it may not have saved, over the page as it is now', async () => {
        const { el } = await open('morgan');
        await go(el, 'people');
        peopleChange.mockRejectedValue({ body: { message: 'Failed to fetch' } });
        const screen = people(app(el)).shadowRoot;
        screen.querySelector('[data-action=look][data-id=ask-jordan]').click();
        await settle();
        screen.querySelector('[data-action=refuse]').click();
        await settle();
        expect(screen.querySelector('[data-problem]').textContent).toBe('That may not have saved. Please check before trying again.');
        expect(screen.querySelector('[data-said]').textContent).toBe('');
        expect(peoplePage).toHaveBeenCalledTimes(2);
    });

    test('refused after another location was chosen: said there, never lost', async () => {
        const { el, door } = await open('alex', { alter: (access) => access.users.find((u) => u.Id === 'alex').Super = true, only: ['camp', 'early'] });
        await go(el, 'people');
        const screen = people(app(el)).shadowRoot;
        screen.querySelector('[data-action=look][data-id=ask-jordan]').click();
        await settle();
        let answer;
        peopleChange.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
        screen.querySelector('[data-action=approve]').click();
        await settle();
        const here = el.shadowRoot.querySelector('c-kvell-app').location;
        const other = ['camp', 'early'].find((id) => id !== here);
        app(el).dispatchEvent(new CustomEvent('switchlocation', { detail: { id: other } }));
        await settle();
        expect(app(el).location).toBe(here); // waited for, as any save is
        answer({ ok: false, kind: 'changed', why: 'shown', message: 'Something changed since you opened this. Please look at it again. Nothing was saved.' });
        await settle();
        expect(app(el).location).toBe(other);
        expect(app(el).notice.text).toContain('Something changed since you opened this.');
        expect(door.accessPage().requests.map((r) => r.Id)).toContain('ask-jordan');
    });

    test('not saved after its screen was left, for another screen or another location: said there, and that nothing was saved', async () => {
        const warned = { ok: false, kind: 'warn', message: 'This leaves one super admin.' };
        for (const to of ['day', 'location']) {
            const { el } = await open('alex', { alter: (access) => access.users.find((u) => u.Id === 'alex').Super = true, only: ['camp', 'early'] });
            await go(el, 'people');
            const screen = people(app(el)).shadowRoot;
            screen.querySelector('[data-action=remove][data-id=lee]').click();
            await settle();
            let answer;
            peopleChange.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
            screen.querySelector('[data-action=take-yes]').click();
            await settle();
            const other = ['camp', 'early'].find((id) => id !== app(el).location);
            if (to === 'day') await go(el, 'day');
            else app(el).dispatchEvent(new CustomEvent('switchlocation', { detail: { id: other } }));
            await settle();
            answer(warned);
            await settle();
            const said = to === 'day' ? el.shadowRoot.querySelector('[role=alert]').textContent : app(el).notice.text;
            expect(said).toContain('This leaves one super admin. Nothing was saved.');
            resetPage();
        }
    });

    test('a department not set up yet opens on its first setup, with a way to People and access and back', async () => {
        const { el } = await open('sam', { only: ['after'] });
        const setup = () => app(el).shadowRoot.querySelector('c-kvell-first-setup');
        const button = setup().shadowRoot.querySelector('[data-action=open-people]');
        expect(button.textContent).toBe('People and access');
        button.click();
        await settle();
        expect(setup()).toBeNull();
        expect(people(app(el)).shadowRoot.querySelector('h2')).not.toBeNull();
        await go(el, 'day');
        expect(setup()).not.toBeNull();
    });

    test('the first setup offers it to nobody it isn\'t for, and in no center not moved over', async () => {
        for (const [me, more] of [['sam', { moved: false }], ['jordan', {}]]) {
            const alter = (access) => access.positions.find((p) => p.Id === 'early-lead').Holders = [];
            const { el } = await open(me, { only: ['after'], alter, ...more });
            const setup = app(el).shadowRoot.querySelector('c-kvell-first-setup');
            expect(setup).not.toBeNull();
            expect(setup.shadowRoot.querySelector('[data-action=open-people]')).toBeNull();
            el.remove();
        }
    });

    test('older entries and what a removal left are KvellPeople.older and finish', async () => {
        const { el } = await open('morgan');
        const page = peoplePage.getMockImplementation();
        peoplePage.mockImplementation(async () => ({ ...(await page()), salesforce: { from: 40, sharesAt: null, left: {} } }));
        peopleOlder.mockResolvedValue({ ok: true, from: 0, record: [] });
        peopleFinish.mockResolvedValue({ ok: true });
        await go(el, 'people');
        const screen = people(app(el)).shadowRoot;
        screen.querySelector('[data-action=older]').click();
        await settle();
        expect(peopleOlder).toHaveBeenCalledWith({ before: 40 });
        screen.querySelector('[data-action=finish-all]').click();
        await settle();
        expect(peopleFinish).toHaveBeenCalledWith({ user: null });
    });

    test('someone is found to erase by KvellPeople.findToErase, erased by the one door with no location, and the records are read again', async () => {
        const { el } = await open('morgan');
        const now = '2026-12-07T17:00:00.000Z';
        peopleFindToErase.mockResolvedValue({ ok: true, now, found: 'one', id: 'gone-1', name: 'Pat Example' });
        personJobs.mockRejectedValue(new Error('No answer.')); // Morgan opens Camp alone, so it isn't asked (DATA-82)
        applyChange.mockResolvedValue({ ok: true, entryId: 'e1', ids: {}, said: "Erased a person's details." });
        await go(el, 'people');
        const screen = people(app(el));
        const work = (detail) => screen.dispatchEvent(new CustomEvent('peoplework', { detail }));
        work({ do: 'find', name: 'Pat Example', number: '41' });
        await settle();
        expect(peopleFindToErase).toHaveBeenCalledWith({ name: 'Pat Example', idNumber: '41' });
        expect(screen.people.found.id).toBe('gone-1');
        expect(personJobs).not.toHaveBeenCalled();
        const change = { erase: 'gone-1', name: 'Pat Example', seen: now, elsewhere: true };
        const loads = loadCenter.mock.calls.length;
        work({ do: 'erase', token: 1, change });
        await settle();
        expect(applyChange.mock.calls.map(([sent]) => JSON.parse(sent.change))).toEqual([change]);
        expect(loadCenter.mock.calls.length).toBeGreaterThan(loads);
        expect(people(app(el)).people.answer).toMatchObject({ token: 1, ok: true, said: "Erased a person's details." });
        // Refused as changed, the records are read again too: what Morgan opens may be what changed.
        applyChange.mockResolvedValueOnce({ ok: false, kind: 'changed', message: 'Find them again.' });
        const before = loadCenter.mock.calls.length;
        work({ do: 'erase', token: 2, change: { erase: 'gone-1' } });
        await settle();
        expect(loadCenter.mock.calls.length).toBe(before + 1);
    });

    test('stepping down that takes the screen with it is still said: on the start page, or where nothing opens at all', async () => {
        for (const me of ['morgan', 'dana']) {
            const { el } = await open(me);
            if (me === 'morgan') await go(el, 'people');
            const screen = people(me === 'morgan' ? app(el) : el).shadowRoot;
            screen.querySelector('[data-action=step-down]').click();
            await settle();
            for (let i = 0; i < 2; i++) { // the second, to the door's warning
                screen.querySelector('[data-action=take-yes]').click();
                await settle();
            }
            if (me === 'morgan') {
                expect(people(app(el))).toBeNull();
                expect(app(el).notice.text).toBe('You are no longer a super admin.');
            } else {
                expect(people(el)).toBeNull();
                expect(el.shadowRoot.querySelector('[role=alert]').textContent).toMatch(/^You are no longer a super admin\. You don't have access to Kvell\./);
            }
            el.remove();
        }
    });

    /** "End" on Morgan's own let-in to Camp, and yes to it. */
    const endOwn = async (screen) => {
        screen.querySelector('[data-action=end][data-id=in-morgan]').click();
        await settle();
        screen.querySelector('[data-action=take-yes]').click();
        await settle();
    };

    test('one\'s own last let-in ended: this screen alone, saying so, never that someone took it away; stepping down from there says so too', async () => {
        const { el } = await open('morgan');
        await go(el, 'people');
        await endOwn(people(app(el)).shadowRoot);
        expect(app(el)).toBeNull();
        const alone = people(el).shadowRoot;
        expect(alone.querySelector('h1')).not.toBeNull();
        expect(alone.querySelector('[data-said]').textContent).toBe('Ended. You are no longer let in to Camp.');
        expect(alone.activeElement).toBe(alone.querySelector('[data-said]'));
        expect(el.shadowRoot.querySelector('[role=alert]')).toBeNull();
        for (const action of ['step-down', 'take-yes', 'take-yes']) {
            alone.querySelector(`[data-action=${action}]`).click();
            await settle();
        }
        expect(people(el)).toBeNull();
        expect(el.shadowRoot.querySelector('[role=alert]').textContent).toMatch(/^You are no longer a super admin\. You don't have access/);
    });

    test('one\'s own let-in to the location shown ended, with another to go to: said there', async () => {
        const { el } = await open('morgan', { alter: (access) => access.letIns.push({ Id: 'in-too', User: 'morgan', Part: 'early', From: '2026-01-01', To: null }) });
        if (app(el).location !== 'camp') {
            app(el).dispatchEvent(new CustomEvent('switchlocation', { detail: { id: 'camp' } }));
            await settle();
        }
        await go(el, 'people');
        await endOwn(people(app(el)).shadowRoot);
        await settle();
        expect(app(el).location).toBe('early');
        expect(app(el).notice.text).toBe('Ended. You are no longer let in to Camp.');
        expect(el.shadowRoot.querySelector('[role=alert]')).toBeNull();
    });

    test('taken away by someone else, what is on screen stays, as ever', async () => {
        const { el, door } = await open('morgan');
        await go(el, 'people');
        door.changeAccess({ do: 'end', letIn: 'in-morgan' }, { by: 'dana' });
        const screen = people(app(el)).shadowRoot;
        screen.querySelector('[data-action=look][data-id=ask-jordan]').click();
        await settle();
        screen.querySelector('[data-action=refuse]').click();
        await settle();
        expect(app(el)).not.toBeNull();
        expect(el.shadowRoot.querySelector('[role=alert]').textContent).toContain('Camp is no longer available.');
        // Stepping down then opens and closes no location, so what is held stays held.
        for (const action of ['step-down', 'take-yes', 'take-yes']) {
            people(app(el)).shadowRoot.querySelector(`[data-action=${action}]`).click();
            await settle();
        }
        expect(app(el).data.center).toBeDefined();
        expect(el.shadowRoot.querySelector('[role=alert]').textContent).toBe("Camp is no longer available. Changes can't be saved.");
        expect(people(app(el))).toBeNull();
        expect(app(el).notice.text).toBe('You are no longer a super admin.');
    });

    test('one\'s own ended, never read again until it was given back: taken away later by someone else, that is what is said', async () => {
        const { el, door } = await open('morgan');
        await go(el, 'people');
        const read = loadCenter.getMockImplementation();
        loadCenter.mockRejectedValue({ body: { message: 'The connection was lost.' } });
        await endOwn(people(app(el)).shadowRoot);
        const change = async (as, more) => {
            const asked = door.changeAccess(as, { by: 'casey' });
            const { shows } = door.accessPage({ by: 'dana' }).requests.find((r) => r.Id === asked.id);
            expect(door.changeAccess({ do: 'decide', request: asked.id, yes: true, shows, ...more }, { by: 'dana' })).toMatchObject({ ok: true });
        };
        await change({ do: 'ask', want: 'letIn', part: 'camp', user: 'morgan', from: DAY });
        loadCenter.mockImplementation(read);
        const again = async () => {
            app(el).dispatchEvent(new CustomEvent('newyear', { detail: { from: app(el).data.center ? `2027-08-${10 + loadCenter.mock.calls.length}` : '' } }));
            await settle();
        };
        await again();
        const back = door.accessPage({ by: 'dana' }).letIns.find((l) => l.User === 'morgan');
        expect(door.changeAccess({ do: 'end', letIn: back.Id }, { by: 'dana' })).toMatchObject({ ok: true });
        await again();
        expect(app(el)).not.toBeNull();
        expect(el.shadowRoot.querySelector('[role=alert]').textContent).toBe("Camp is no longer available. Changes can't be saved.");
        // Looked at again, the screens are handed nothing new, so what is typed on them stays.
        const held = app(el).data;
        await again();
        expect(app(el).data).toBe(held);
    });

    test('two of one\'s own ended, the second while the first is read again: still said to be one\'s own', async () => {
        const { el } = await open('morgan', { alter: (access) => access.letIns.push({ Id: 'in-late', User: 'morgan', Part: 'fitness', From: '2027-01-04', To: null }) });
        await go(el, 'people');
        const read = loadCenter.getMockImplementation();
        const waiting = [];
        loadCenter.mockImplementation((given) => new Promise((resolve) => waiting.push(() => resolve(read(given)))));
        const { shadowRoot } = people(app(el));
        await endOwn(shadowRoot);
        shadowRoot.querySelector('[data-action=end][data-id=in-late]').click();
        await settle();
        shadowRoot.querySelector('[data-action=take-yes]').click();
        await settle();
        while (waiting.length) {
            waiting.shift()();
            await settle();
        }
        expect(app(el)).toBeNull();
        expect(people(el).shadowRoot.querySelector('[data-said]').textContent).toBe('Ended. You are no longer let in to Fitness.');
    });

    test('one\'s own ended while a newer read takes the first one\'s place: still said to be one\'s own', async () => {
        const { el } = await open('morgan');
        await go(el, 'people');
        const read = loadCenter.getMockImplementation();
        const waiting = [];
        loadCenter.mockImplementation((given) => new Promise((resolve) => waiting.push(() => resolve(read(given)))));
        await endOwn(people(app(el)).shadowRoot);
        app(el).dispatchEvent(new CustomEvent('newyear', { detail: { from: '2027-08-30' } }));
        await settle();
        expect(waiting).toHaveLength(2);
        for (const answer of waiting) {
            answer();
            await settle();
        }
        expect(app(el)).toBeNull();
        expect(people(el).shadowRoot.querySelector('[data-said]').textContent).toBe('Ended. You are no longer let in to Camp.');
    });

    test('Setup\'s Who can open points to it, and asks nothing', async () => {
        const { el } = await open('casey');
        await go(el, 'setup');
        app(el).shadowRoot.querySelector('[data-section=whoOpens]').click();
        await settle();
        const setup = app(el).shadowRoot.querySelector('c-kvell-setup').shadowRoot;
        expect(setup.querySelector('c-kvell-who-opens')).toBeNull();
        expect(whoCanOpen).not.toHaveBeenCalled();
        setup.querySelector('[data-action=open-people]').click();
        await settle();
        expect(people(app(el))).not.toBeNull();
    });

    test('a super admin who opens no department has People and access alone, never the first setup or "no access"; let in, Kvell opens', async () => {
        const { el, door } = await open('dana');
        expect(app(el)).toBeNull();
        expect(el.shadowRoot.querySelector('.error')).toBeNull();
        expect(people(el).shadowRoot.querySelector('h1').textContent).toBe('People and access');
        const shows = door.accessPage({ by: 'morgan' }).requests.find((r) => r.Id === 'ask-dana').shows;
        expect(door.changeAccess({ do: 'decide', request: 'ask-dana', yes: true, shows }, { by: 'morgan' })).toMatchObject({ ok: true });
        // It begins tomorrow: nothing opens yet, and it still says so.
        people(el).shadowRoot.querySelector('[data-action=look-again]').click();
        await settle();
        expect(people(el)).not.toBeNull();
        const now = door.changeAccess({ do: 'ask', want: 'letIn', part: 'camp', user: 'dana', from: DAY }, { by: 'casey' });
        const seen = door.accessPage({ by: 'morgan' }).requests.find((r) => r.Id === now.id).shows;
        door.changeAccess({ do: 'decide', request: now.id, yes: true, shows: seen }, { by: 'morgan' });
        people(el).shadowRoot.querySelector('[data-action=look-again]').click();
        await settle();
        expect(people(el)).toBeNull();
        expect(listed(el)).toContain('people');
    });

    test('no longer theirs while it is open: the start page, and it is gone from the list', async () => {
        const { el } = await open('morgan');
        await go(el, 'people');
        app(el).data = { ...app(el).data, peopleAndAccess: 'none' };
        await settle();
        expect(people(app(el))).toBeNull();
        expect(app(el).shadowRoot.querySelector('c-kvell-home')).not.toBeNull();
        expect(listed(el)).not.toContain('people');
    });
});
