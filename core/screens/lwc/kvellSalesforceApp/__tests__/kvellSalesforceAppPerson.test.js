// One person in two departments, through the whole frame: the teacher's card finds the other card, joins the two and takes them apart
// (docs/engineering/access-one-person.md). Every call is answered by the host the other parts use, over the in-memory door; every name is invented.
import KvellSalesforceApp from 'c/kvellSalesforceApp';
import loadCenter from '@salesforce/apex/KvellController.loadCenter';
import applyChange from '@salesforce/apex/KvellController.applyChange';
import changesSince from '@salesforce/apex/KvellController.changesSince';
import personJobs from '@salesforce/apex/KvellOnePerson.jobsOf';
import personChange from '@salesforce/apex/KvellOnePerson.save';
import { kvellHost } from '../../../../door/host.ts';
import { recordsOfLocations } from 'kvell-test/previewCenter';
import { accessCenter } from 'kvell-test/centers/access';
import { memoryDoor } from 'kvell-door/memoryDoor';
import { flushTask, resetPage, mount } from 'kvell-test/testSupport';

jest.mock('@salesforce/apex/KvellController.loadCenter', () => ({ default: jest.fn() }), { virtual: true });
jest.mock('@salesforce/apex/KvellController.applyChange', () => ({ default: jest.fn() }), { virtual: true });
jest.mock('@salesforce/apex/KvellController.changesSince', () => ({ default: jest.fn() }), { virtual: true });
jest.mock('@salesforce/apex/KvellController.loadHistory', () => ({ default: jest.fn(async () => ({ entries: [] })) }), { virtual: true });
jest.mock('@salesforce/apex/KvellAccess.whoCanOpen', () => ({ default: jest.fn(async () => ({ people: [], canChange: true, limited: false })) }), { virtual: true });
jest.mock('@salesforce/apex/KvellOnePerson.jobsOf', () => ({ default: jest.fn() }), { virtual: true });
jest.mock('@salesforce/apex/KvellOnePerson.save', () => ({ default: jest.fn() }), { virtual: true });

const DAY = '2026-12-07';
const NOW = Date.parse('2026-12-07T17:00:00Z');
/** All that is written, shadow trees included. */
const deepText = (node) => (node.nodeType === 3 ? node.textContent : [...(node.shadowRoot?.childNodes ?? []), ...node.childNodes].map(deepText).join(''));
const settle = async (turns = 40) => {
    for (let i = 0; i < turns; i++) await flushTask();
};
const $ = (host, ...path) => path.reduce((e, selector) => e?.shadowRoot.querySelector(selector) ?? null, host);
const teachers = (el) => $(el, 'c-kvell-app', 'c-kvell-teachers');
const card = (el) => $(teachers(el), 'c-kvell-teacher-card');
const also = (el) => $(card(el), 'c-kvell-also-works');
const compare = (el) => $(teachers(el), 'c-kvell-one-person');
const press = async (host, selector) => {
    $(host, selector).click();
    await settle();
};

/** Kvell opened as `me` in one department, on Teachers, with this one's card. */
async function open(me, location, name, { moved = true, alter = () => {}, joined } = {}) {
    const kept = accessCenter(DAY, NOW);
    alter(kept);
    const door = memoryDoor(recordsOfLocations(kept.data), { start: NOW, me, users: kept.users, ...(moved ? { saved: { access: kept.access, ...(joined ? { joined } : {}) }, emails: kept.emails } : {}) });
    const host = kvellHost(door, { me });
    const by = { loadCenter, applyChange, changesSince };
    for (const [method, mock] of Object.entries(by)) mock.mockImplementation((params) => host.call(`KvellController.${method}`, params ?? {}));
    personJobs.mockImplementation((params) => host.call('KvellOnePerson.jobsOf', params));
    personChange.mockImplementation((params) => host.call('KvellOnePerson.save', params));
    const el = mount('c-kvell-salesforce-app', KvellSalesforceApp, {});
    await settle();
    $(el, 'c-kvell-app').dispatchEvent(new CustomEvent('switchlocation', { detail: { id: location } }));
    await settle();
    $(el, 'c-kvell-app', 'c-kvell-nav').dispatchEvent(new CustomEvent('navigate', { detail: { screen: 'teachers' } }));
    await settle();
    [...teachers(el).shadowRoot.querySelectorAll('button.kv-row')].find((b) => b.textContent.includes(name)).click();
    await settle();
    teachers(el).shadowRoot.querySelector('c-kvell-person-popup').shadowRoot.querySelector('[data-fact]').click();
    await settle();
    return { el, door };
}
/** The two cards side by side, of the open teacher and this one in Camp. */
async function toCompare(el, name) {
    await press(card(el), '[data-fold="also"]');
    const select = $(also(el), 'select');
    select.value = 'camp';
    select.dispatchEvent(new CustomEvent('change'));
    await settle();
    const picker = $(also(el), 'c-kvell-teacher-picker');
    const { id } = picker.options.find((o) => o.name === name);
    picker.dispatchEvent(new CustomEvent('pick', { detail: { id } }));
    await settle();
    await press(also(el), '[data-action="see-both"]');
    return id;
}

beforeEach(() => jest.spyOn(Date, 'now').mockReturnValue(NOW));
afterEach(() => {
    resetPage();
    jest.clearAllMocks();
    jest.restoreAllMocks();
});

describe('SHOW-850 to SHOW-853 one person in two departments, from the card', () => {
    test('SHOW-852 SHOW-853 found, compared, joined with the ID number chosen, then taken apart', async () => {
        const { el, door } = await open('sam', 'early', 'Jordan Lindenmoss');
        const other = await toCompare(el, 'Jordan Thimbleton');
        expect($(teachers(el), '.teachers').hidden).toBe(true);
        const number = door.records.teachers.find((t) => t.Id === other).Employee_Number__c;
        [...compare(el).shadowRoot.querySelectorAll('input')][1].dispatchEvent(new CustomEvent('change'));
        await settle();
        await press(compare(el), '[data-action="join"]');
        expect(compare(el)).toBeNull();
        expect($(also(el), '[data-also]').textContent).toMatch(/^Also works in CampOne person since Dec 7, 2026\. Joined by Sam Example\.$/);
        const mine = door.records.teachers.find((t) => t.Name === 'Jordan Lindenmoss');
        expect([mine.Employee_Number__c, door.state().joined.length]).toEqual([number, 2]);
        // SHOW-855: Camp's times were worked out without anyone opening Camp, so Early childhood is told of them already.
        expect(door.state().joined.map((r) => [Boolean(r.Taken), r.Redo])).toEqual([[true, undefined], [true, undefined]]);
        expect(door.load(DAY, '2026-12-11', 'early').notHere.map((n) => n.teacherId)).toContain(mine.Id);

        await press(also(el), '[data-action="two-people"]');
        await press(also(el), '[data-action="apart"]');
        expect([$(also(el), '[data-also]'), door.state().joined]).toEqual([null, []]);
        expect($(also(el), '[data-status]').textContent).toMatch(/^They are two people again\./);
    });

    /** Compared, the one ID number chosen, and "Yes, one person" pressed, with nothing waited for. */
    async function pressJoin(el) {
        await toCompare(el, 'Jordan Thimbleton');
        [...compare(el).shadowRoot.querySelectorAll('input')][1].dispatchEvent(new CustomEvent('change'));
        await settle();
        $(compare(el), '[data-action="join"]').click();
    }

    test('SHOW-855 another department chosen while the join is still being saved: both are told, the one left too', async () => {
        const { el, door } = await open('sam', 'early', 'Jordan Lindenmoss');
        await pressJoin(el);
        $(el, 'c-kvell-app').dispatchEvent(new CustomEvent('switchlocation', { detail: { id: 'camp' } }));
        await settle(150);
        expect(door.state().joined.map((r) => [Boolean(r.Taken), r.Redo])).toEqual([[true, undefined], [true, undefined]]);
    });

    /** Camp's next read, the one that tells it of the join, held back until the test says. */
    function holdCamp() {
        const real = loadCenter.getMockImplementation();
        let release;
        let gate = new Promise((resolve) => (release = resolve));
        loadCenter.mockImplementation(async (p) => {
            const held = p.locationId === 'camp' ? gate : null;
            if (held) gate = null;
            await held;
            return real(p);
        });
        return release;
    }

    test('SHOW-853 a change refused while the other department is still read after a join: its sentence outlasts the read', async () => {
        const { el } = await open('sam', 'early', 'Jordan Lindenmoss');
        await toCompare(el, 'Jordan Thimbleton');
        [...compare(el).shadowRoot.querySelectorAll('input')][1].dispatchEvent(new CustomEvent('change'));
        await settle();
        const release = holdCamp();
        await press(compare(el), '[data-action="join"]');
        applyChange.mockResolvedValueOnce({ ok: false, kind: 'refused', message: 'That room is full. Nothing was saved.' });
        $(el, 'c-kvell-app').dispatchEvent(new CustomEvent('save', { detail: { change: { type: 'saveRecord', kind: 'teacher', record: { id: 'early-jordan', name: 'Jordan Lindenmoss' }, token: 'other-1' } } }));
        await settle();
        const said = () => $(el, '[role="alert"]')?.textContent;
        expect(said()).toBe('That room is full. Nothing was saved.');
        const reads = loadCenter.mock.calls.length;
        release();
        await settle(150);
        expect(loadCenter.mock.calls.length).toBeGreaterThan(reads); // read again, once Camp's times were worked out
        expect(said()).toBe('That room is full. Nothing was saved.');
    });

    test('SHOW-853 the connection lost during a join, another screen shown: that it may not have saved outlasts the reads after it', async () => {
        const { el } = await open('sam', 'early', 'Jordan Lindenmoss');
        const real = personChange.getMockImplementation();
        await toCompare(el, 'Jordan Thimbleton');
        [...compare(el).shadowRoot.querySelectorAll('input')][1].dispatchEvent(new CustomEvent('change'));
        await settle();
        const release = holdCamp();
        let lose;
        const lost = new Promise((resolve) => (lose = resolve));
        personChange.mockImplementation(async (params) => {
            await real(params); // it saved all the same
            await lost;
            throw new Error('Failed to fetch');
        });
        await press(compare(el), '[data-action="join"]');
        $(el, 'c-kvell-app', 'c-kvell-nav').dispatchEvent(new CustomEvent('navigate', { detail: { screen: 'rooms' } }));
        await settle();
        lose();
        await settle();
        const said = () => $(el, '[role="alert"]')?.textContent;
        expect(said()).toBe('That may not have saved. Please check before trying again.');
        const reads = loadCenter.mock.calls.length;
        release();
        await settle(150);
        expect(loadCenter.mock.calls.length).toBeGreaterThan(reads);
        expect(said()).toBe('That may not have saved. Please check before trying again.');
    });

    test('SHOW-855 a department that never answers holds nothing up, and is given up after 30 seconds', async () => {
        const { el, door } = await open('sam', 'early', 'Jordan Lindenmoss');
        const real = loadCenter.getMockImplementation();
        await toCompare(el, 'Jordan Thimbleton');
        [...compare(el).shadowRoot.querySelectorAll('input')][1].dispatchEvent(new CustomEvent('change'));
        await settle();
        const wait = jest.spyOn(window, 'setTimeout');
        loadCenter.mockImplementation((p) => (p.locationId === 'camp' ? new Promise(() => {}) : real(p)));
        await press(compare(el), '[data-action="join"]');
        expect(compare(el)).toBeNull();
        expect($(also(el), '[data-also]').textContent).toMatch(/^Also works in Camp/);
        expect(door.state().joined).toHaveLength(2);
        expect(wait.mock.calls.filter(([, ms]) => ms === 30000)).toHaveLength(1);
    });

    test('SHOW-853 DATA-81 the details Salesforce can\'t tell of come through to the card, after what it says', async () => {
        const { el, door } = await open('sam', 'early', 'Jordan Lindenmoss');
        await toCompare(el, 'Jordan Thimbleton');
        [...compare(el).shadowRoot.querySelectorAll('input')][0].dispatchEvent(new CustomEvent('change'));
        await settle();
        await press(compare(el), '[data-action="join"]');
        const change = door.changePerson;
        door.changePerson = (...given) => ({ ...change(...given), said: 'Look at the name.', unsure: ['email', 'mobile'] }); // as KvellOnePerson answers past the history it reads
        await press(also(el), '[data-action="two-people"]');
        await press(also(el), '[data-action="apart"]');
        expect($(also(el), '[data-status]').textContent).toBe('They are two people again. Look at the name. Their email and mobile are the same on their cards too. If one belongs to the other person, change it.');
    });

    test('SHOW-852 Cancel goes back to the card with what was chosen still there, and nothing saved', async () => {
        const { el, door } = await open('sam', 'early', 'Jordan Lindenmoss');
        await toCompare(el, 'Jordan Thimbleton');
        await press(compare(el), '[data-action="cancel"]');
        expect([compare(el), $(teachers(el), '.teachers').hidden, $(also(el), 'c-kvell-teacher-picker').search]).toEqual([null, false, 'Jordan Thimbleton']);
        expect([personChange.mock.calls.length, door.state().joined ?? []]).toEqual([0, []]);
    });

    test('SHOW-853 changed by someone else since it was read, it is refused in the door\'s words and nothing is joined', async () => {
        const { el, door } = await open('sam', 'early', 'Jordan Lindenmoss');
        const other = await toCompare(el, 'Jordan Thimbleton');
        Date.now.mockReturnValue(NOW + 60000);
        door.apply({ label: 'x', seen: new Date(NOW + 60000).toISOString(), location: 'camp', steps: [{ op: 'update', o: 'Kvell_Teacher__c', id: other, fields: { Mobile__c: '555-0100' } }] }, { by: 'casey' });
        [...compare(el).shadowRoot.querySelectorAll('input')][0].dispatchEvent(new CustomEvent('change'));
        await settle();
        await press(compare(el), '[data-action="join"]');
        expect($(compare(el), '[role="alert"]').textContent).toBe("These two can't be joined here. Nothing was saved.");
        expect(door.state().joined ?? []).toEqual([]);
    });

    test.each([['who opens one department', 'casey', 'camp', 'Ari Kettlewren', {}, true], ['in a center not moved over', 'dana', 'early', 'Jordan Lindenmoss', { moved: false }, false]])('SHOW-850 someone %s sees nothing of another card, and nothing is asked', async (_, me, location, name, how, days) => {
        const { el } = await open(me, location, name, how);
        expect([$(card(el), '[data-fold="also"]'), Boolean($(card(el), '[data-field="firstDay"]')), Boolean($(card(el), '[data-field="lastDay"]'))]).toEqual([null, days, days]);
        expect(personJobs).not.toHaveBeenCalled();
    });

    test('SHOW-852 after Cancel, "See both cards" for someone else never shows the last two, and nothing can be said yes to while they are read', async () => {
        const { el } = await open('sam', 'early', 'Jordan Lindenmoss');
        await toCompare(el, 'Jordan Thimbleton');
        await press(compare(el), '[data-action="cancel"]');
        loadCenter.mockImplementation(() => new Promise(() => {}));
        const picker = $(also(el), 'c-kvell-teacher-picker');
        picker.dispatchEvent(new CustomEvent('pick', { detail: { id: picker.options.find((o) => o.name === 'Ari Kettlewren').id } }));
        await settle();
        await press(also(el), '[data-action="see-both"]');
        expect(compare(el) && $(compare(el), 'section')).toBeNull();
    });

    test('SHOW-853 refused after its card has gone, the refusal is said on the screen shown', async () => {
        const { el, door } = await open('sam', 'early', 'Jordan Lindenmoss');
        const other = await toCompare(el, 'Jordan Thimbleton');
        let release;
        const gate = new Promise((resolve) => (release = resolve));
        const real = personChange.getMockImplementation();
        personChange.mockImplementation(async (params) => {
            await gate;
            return real(params);
        });
        Date.now.mockReturnValue(NOW + 60000);
        door.apply({ label: 'x', seen: new Date(NOW + 60000).toISOString(), location: 'camp', steps: [{ op: 'update', o: 'Kvell_Teacher__c', id: other, fields: { Mobile__c: '555-0100' } }] }, { by: 'casey' });
        [...compare(el).shadowRoot.querySelectorAll('input')][0].dispatchEvent(new CustomEvent('change'));
        await settle();
        await press(compare(el), '[data-action="join"]');
        $(el, 'c-kvell-app', 'c-kvell-nav').dispatchEvent(new CustomEvent('navigate', { detail: { screen: 'rooms' } }));
        await settle();
        release();
        await settle();
        expect(deepText(el)).toContain("These two can't be joined here. Nothing was saved.");
    });

    test('SHOW-853 someone with a job in a department whoever asks can\'t open is shown as anyone is, and named nowhere', async () => {
        const { el, door } = await open('sam', 'early', 'Jordan Lindenmoss');
        const mine = door.records.teachers.find((t) => t.Name === 'Jordan Lindenmoss').Id;
        // Joined past Sam, as someone who opens every one would: with a job in Fitness, which Sam doesn't open.
        door.records.teachers.push({ ...door.records.teachers[0], Id: 'fit-1', Name: 'J Example', Center__c: 'fitness', Employee_Number__c: '900' });
        const row = (Job) => ({ Person: 'new-900', Job, By: 'alex', At: '2026-12-01T15:00:00.000Z', Number: '1' });
        const kept = memoryDoor(door.records, { start: NOW, me: 'sam', users: accessCenter(DAY, NOW).users, saved: { ...door.state(), joined: [row(mine), row('fit-1')] } });
        expect(kept.jobsOf(mine, { by: 'alex' }).jobs).toHaveLength(2);
        personJobs.mockImplementation(async ({ job }) => kept.jobsOf(job, { by: 'sam' }));
        await press(card(el), '[data-fold="also"]');
        expect($(also(el), '[data-also]')).toBeNull();
        expect(also(el).shadowRoot.textContent).not.toMatch(/Fitness|one person since/i);
    });
});

describe('TEACH-669 DATA-82 erasing someone with a job in another department too, from their card', () => {
    const joined = ['early-erin', 'camp-erin'].map((Job) => ({ Person: 'p1', Job, By: 'alex', At: '2026-12-01T15:00:00.000Z', Number: '70' }));
    /** Erin, inactive in Early childhood and as `more` in Camp, with Morgan, a super admin, let in to these. */
    const erin = (opens, more = {}) => ({ access, data }) => {
        for (const [id, own] of [['early', {}], ['camp', more]]) data.find((d) => d.id === id).data.teachers.push({ id: `${id}-erin`, name: 'Erin Example', role: 'lead', active: false, employeeNumber: '70', ...own });
        access.letIns = opens.map((Part) => ({ Id: `in-${Part}`, User: 'morgan', Part, From: '2026-11-01', To: null }));
    };
    const names = (door) => ['early-erin', 'camp-erin'].map((id) => door.records.teachers.find((t) => t.Id === id).Name);
    async function ask(section, name = 'Erin Example') {
        await press(section(), '[data-action="erase"]');
        const box = $(section(), '[data-field="erase-name"]');
        box.value = name;
        box.dispatchEvent(new CustomEvent('input'));
        await settle();
    }

    test.each([['Teachers', false], ['their week', true]])('from %s: the other is named, and both are erased', async (_, isWeek) => {
        const { el, door } = await open('morgan', 'early', 'Erin Example', { alter: erin(['early', 'camp']), joined });
        if (isWeek) {
            await press(card(el), '[data-fold="week"]');
            await press(card(el), '[data-action="week"]');
        }
        const where = () => (isWeek ? $(el, 'c-kvell-app', 'c-kvell-teacher-week', 'c-kvell-teacher-card') : card(el));
        expect(Boolean($(where(), '[data-fold="also"]'))).toBe(!isWeek);
        await press(where(), '[data-fold="erase"]');
        const section = () => $(where(), 'c-kvell-erase-person');
        await ask(section);
        expect($(section(), '[data-part="elsewhere"]').textContent).toBe('They also work in Camp. Erasing takes their details away there too.');
        await press(section(), '[data-action="erase-yes"]');
        expect(names(door)).toEqual(['Former teacher', 'Former teacher']);
    });

    test('from Rooms, their name on the board: asked once, the other named, and both sent', async () => {
        const { el, door } = await open('morgan', 'early', 'Erin Example', { alter: erin(['early', 'camp']), joined });
        $(el, 'c-kvell-app', 'c-kvell-nav').dispatchEvent(new CustomEvent('navigate', { detail: { screen: 'rooms' } }));
        await settle();
        const rooms = () => $(el, 'c-kvell-app', 'c-kvell-rooms');
        $(rooms(), 'c-kvell-usual-rooms').dispatchEvent(new CustomEvent('openteacher', { detail: { teacherId: 'early-erin' } }));
        await settle();
        const theirs = () => $(rooms(), 'c-kvell-teacher-card');
        expect($(theirs(), '[data-fold="also"]')).toBeNull();
        await press(theirs(), '[data-fold="erase"]');
        personJobs.mockClear();
        const section = () => $(theirs(), 'c-kvell-erase-person');
        await ask(section);
        expect(personJobs.mock.calls).toEqual([[{ job: 'early-erin' }]]);
        expect($(section(), '[data-part="elsewhere"]').textContent).toBe('They also work in Camp. Erasing takes their details away there too.');
        await press(section(), '[data-action="erase-yes"]');
        expect(JSON.parse(applyChange.mock.calls.at(-1)[0].change).jobs).toEqual(['early-erin', 'camp-erin']);
        expect(names(door)).toEqual(['Former teacher', 'Former teacher']);
    });

    test('refused for the other, and put right there: the next try goes through', async () => {
        const { el, door } = await open('morgan', 'early', 'Erin Example', { alter: erin(['early', 'camp'], { active: true }), joined });
        await press(card(el), '[data-fold="erase"]');
        const section = () => $(card(el), 'c-kvell-erase-person');
        await ask(section);
        await press(section(), '[data-action="erase-yes"]');
        expect($(section(), '[data-erase-status]').textContent).toBe('Erin Example is still active at Camp. Make them inactive there first. Nothing was erased.');
        personJobs.mockClear();
        expect(door.apply({ label: 'x', seen: door.now(), location: 'camp', steps: [{ op: 'update', o: 'Kvell_Teacher__c', id: 'camp-erin', fields: { Active__c: false } }] }, { by: 'casey' }).ok).toBe(true);
        await press(section(), '[data-action="erase-yes"]'); // as shown before it was put right
        expect($(section(), '[data-erase-status]').textContent).toBe('Something about this person changed since you opened it. Nothing was erased.');
        expect(personJobs).toHaveBeenCalled();
        await press(section(), '[data-action="erase-yes"]');
        expect(names(door)).toEqual(['Former teacher', 'Former teacher']);
    });

    test('whoever opens only one of them sees nothing of another, and is told what anyone is', async () => {
        const { el, door } = await open('morgan', 'early', 'Erin Example', { alter: erin(['early', 'after']), joined });
        await press(card(el), '[data-fold="erase"]');
        const section = () => $(card(el), 'c-kvell-erase-person');
        await ask(section);
        expect(section().shadowRoot.textContent).not.toMatch(/also work|Camp/);
        await press(section(), '[data-action="erase-yes"]');
        expect(names(door)).toEqual(['Former teacher', 'Former teacher']);
    });
});
