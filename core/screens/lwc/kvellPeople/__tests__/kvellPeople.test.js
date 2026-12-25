/**
 * People and access over the made-up center whose access Kvell keeps (core/preview/centers/access.js), its page and every answer the
 * in-memory door's own, through c/kvellPeopleDesk as every part does it. Every name is invented.
 */
import fs from 'fs';
import path from 'path';
import KvellPeople from 'c/kvellPeople';
import { peopleDesk } from 'c/kvellPeopleDesk';
import { rulesReady } from 'c/kvellRules';
import { accessCenter, accessPerson } from 'kvell-test/centers/access';
import { previewCenter } from 'kvell-test/previewCenter';
import { flushTask, clearPage, mount, listen } from 'kvell-test/testSupport';

const DAY = '2026-12-07';
const NOW = Date.parse('2026-12-07T17:00:00Z');
const settle = async () => {
    for (let i = 0; i < 4; i++) await flushTask();
};

/** The screen as `me`, over a door of its own; `calls`, any of the door's calls to answer otherwise; `alter`, the access records first. */
async function render(me, { calls = {}, alter = () => {}, held = {}, key, joined, ...props } = {}) {
    const kept = accessCenter(DAY, NOW, key);
    alter(kept.access, kept.data);
    const center = previewCenter(kept.data, { me, users: kept.users, today: DAY, at: NOW, access: kept.access, joined, emails: kept.emails });
    held.center = center; // for a call that answers over the door's own
    const el = mount('c-kvell-people', KvellPeople, props);
    const asked = [];
    const desk = peopleDesk({ ...center.people, ...calls }, (people) => (el.people = people), { of: (e) => e.message, isUnknown: () => false, unknown: '' });
    const work = (e) => {
        asked.push(e.detail);
        return desk(e.detail);
    };
    el.addEventListener('peoplework', work);
    await desk({ do: 'read' }); // what it asked as it was placed, before anyone listened
    await settle();
    return { el, center, asked };
}
const $ = (el, s) => el.shadowRoot.querySelector(s);
const text = (el, s) => $(el, s)?.textContent ?? null;
const card = (el, title) => [...el.shadowRoot.querySelectorAll('section')].find((x) => x.querySelector('h2').textContent === title);
const cards = (el) => [...el.shadowRoot.querySelectorAll('h2')].map((h) => h.textContent);
const press = async (el, s) => {
    $(el, s).click();
    await settle();
};
const focused = (el) => el.shadowRoot.activeElement;

beforeAll(() => rulesReady());
afterEach(clearPage);

test('who a key opens the made-up center as', () => {
    expect(['access', 'access-casey', 'access-nobody', 'demo', null, 'access-constructor'].map(accessPerson)).toEqual(['morgan', 'casey', null, null, null, null]);
    expect(['access-named', 'access-named-riley', 'access-named-nobody'].map(accessPerson)).toEqual(['morgan', 'riley', null]);
});

describe('for a super admin', () => {
    test('ACCESS-64 everything, requests first', async () => {
        const { el } = await render('morgan');
        expect(cards(el)).toEqual(['Waiting for a yes', 'Who is in charge', 'Let in by hand', 'Super admins', 'Made a super admin by one person alone', 'Everyone who signs in', "Erase a person's details", "Outside Kvell's walls", 'Access record']);
        expect(card(el, 'Waiting for a yes').querySelectorAll('[data-action=look]')).toHaveLength(3);
        expect(card(el, 'Who is in charge').querySelectorAll('.kv-tag_problem')).toHaveLength(3);
        expect($(el, 'h1')).toBeNull();
    });

    describe('what was done from the account', () => {
        const seen = (el) => press(el, '[data-action=seen]');

        test('ACCESS-77 it is said at the top until one super admin says they have seen it, and then only in the record', async () => {
            const { el, asked, center } = await render('morgan', { key: 'access-named' });
            expect(cards(el)[0]).toBe('Done by whoever runs your Salesforce account');
            expect([...$(el, '[data-to-see]').querySelectorAll('b')].map((b) => b.textContent)).toEqual(['Riley Example made a super admin from the account', expect.stringMatching(/^Someone who runs the \w+ account tried to name a new super admin$/)]);
            await seen(el);
            expect(asked.at(-1).change).toEqual({ do: 'seen', to: 8 });
            expect($(el, '[data-to-see]')).toBeNull();
            expect(text(el, '[data-said]')).toBe('Seen. It stays in the access record.');
            expect(focused(el)).toBe($(el, '[data-said]'));
            expect($(el, '[data-entry]').textContent).toContain('Morgan Example said they have seen it');
            expect(center.door.accessPage({ by: 'dana' }).toSee).toEqual([]);
            clearPage();
            expect($((await render('morgan')).el, '[data-to-see]')).toBeNull();
        });

        test('whoever it is about is told that another super admin has to, and has no button', async () => {
            const { el } = await render('riley', { key: 'access-named' });
            expect($(el, '[data-action=seen]')).toBeNull();
            expect(text(el, '[data-about-you]')).toMatch(/^Some of this is about you, so another super admin has to say they have seen it\./);
        });

        test('it isn\'t over a decision, and is there again after', async () => {
            const { el } = await render('morgan', { key: 'access-named' });
            await press(el, '[data-action=look]');
            expect($(el, '[data-to-see]')).toBeNull();
            await press(el, '[data-action=back]');
            expect($(el, '[data-to-see]')).not.toBeNull();
        });

        test('the door\'s own refusal is said in its words, and one that came late says which it was', async () => {
            const { el, center } = await render('morgan', { key: 'access-named', calls: { change: async () => ({ ok: false, kind: 'refused', why: 'aboutYou', message: 'Some of this is about you. Nothing was saved.' }) } });
            await seen(el);
            expect(text(el, '[data-problem]')).toBe('Some of this is about you. Nothing was saved.');
            expect(focused(el)).toBe($(el, '[data-problem]'));
            expect(center.door.changeAccess({ do: 'seen', to: 8 }, { by: 'riley' }).message).toBe('Some of this is about you, so another super admin has to say they have seen it. If the other super admins have left, remove them first. Nothing was saved.');
            clearPage();

            const late = await render('morgan', { key: 'access-named' });
            late.center.door.triedToName();
            await seen(late.el);
            expect(text(late.el, '[data-problem]')).toBe('Something more was done from the account since you opened this. Please look at it again. Nothing was saved.');
            expect($(late.el, '[data-to-see]').querySelectorAll('li')).toHaveLength(3);
            late.center.door.changeAccess({ do: 'seen', to: 9 }, { by: 'dana' });
            await seen(late.el);
            expect(text(late.el, '[data-problem]')).toBe('Another super admin has seen it already. Nothing was saved.');
            expect($(late.el, '[data-to-see]')).toBeNull();
        });
    });

    describe("while the center's move isn't finished", () => {
        const unfinished = async (moveLeft) => {
            const held = {};
            const finish = jest.fn(async () => ({ ok: true }));
            const made = await render('morgan', { calls: { page: async () => ({ ...await held.center.people.page(), salesforce: { from: 0, sharesAt: new Date(NOW).toISOString(), moveLeft } }), finish }, held });
            return { ...made, finish };
        };

        test('it says so at the top, with what is left, and puts right what Kvell can', async () => {
            const { el, finish } = await unfinished([{ What: 'location', Location: 'camp' }]);
            expect(cards(el)[0]).toBe("The move isn't finished in Salesforce");
            expect(text(el, '[data-unfinished]')).toContain('Camp still has its old owner or shares in Salesforce');
            await press(el, '[data-action=finish-move]');
            expect(finish).toHaveBeenCalledWith(null);
        });

        test('what only a person can do is looked at again instead; with nothing left it is gone', async () => {
            const { el, finish } = await unfinished([{ What: 'oldPermission', User: 'lee', Group: 'Office Staff' }]);
            expect($(el, '[data-action=finish-move]')).toBeNull();
            await press(el, '[data-action=check-move]');
            expect(finish).not.toHaveBeenCalled();
            clearPage();
            expect($((await unfinished([])).el, '[data-unfinished]')).toBeNull();
        });
    });

    describe('erasing the details of someone in a department she doesn\'t open', () => {
        const inSeniors = (...teachers) => (access, data) => data.find((d) => d.id === 'seniors').data.teachers.push(...teachers.map((t, i) => ({ id: `gone-${i}`, active: false, employeeNumber: `7${i}`, ...t })));
        const inside = (el, s) => $(el, '[data-erase]').shadowRoot.querySelector(s);
        const asks = (el, s) => inside(el, 'c-kvell-erase-person').shadowRoot.querySelector(s);
        const type = async (box, value) => {
            box.value = value;
            box.dispatchEvent(new CustomEvent('input'));
            await settle();
        };
        const find = async (el, name) => {
            await type(inside(el, '[data-field=name]'), name);
            inside(el, '[data-action=find]').click();
            await settle();
        };
        const erase = async (el, name) => {
            asks(el, '[data-action=erase]').click();
            await settle();
            await type(asks(el, '[data-field=erase-name]'), name);
            asks(el, '[data-action=erase-yes]').click();
            await settle();
        };

        test('found by a whole name, warned of, and erased once the name is typed; a removed sign-in of that name is offered to take out', async () => {
            const { el, center, asked } = await render('morgan', { alter: inSeniors({ name: 'Chris Example' }) });
            await find(el, 'chris  example');
            expect(inside(el, '[data-says]').textContent).toBe('One person is called Chris Example.');
            expect($(el, '[data-erase]').shadowRoot.textContent).not.toContain('Seniors');
            await erase(el, 'Chris Example');
            const { change } = asked.at(-1);
            expect(change).toEqual({ erase: 'gone-0', name: 'Chris Example', seen: expect.stringMatching(/^2026-12-07T/), elsewhere: true });
            expect(text(el, '[data-said]')).toBe("Erased a person's details. Someone with this name was removed from Kvell. If it is the same person, take their name out there too.");
            expect(focused(el)).toBe($(el, '[data-said]'));
            expect(center.door.findToErase('Chris Example').found).toBe('none');
            expect($(el, '[data-action=erase-name][data-id=chris]')).not.toBeNull();
            expect(inside(el, '[data-field=name]').value).toBe('');
            expect(inside(el, 'c-kvell-erase-person')).toBeNull();
        });

        test('why it can\'t be done yet is the door\'s to say, beside the button, and nothing is erased', async () => {
            const { el, center } = await render('morgan', { alter: inSeniors({ name: 'Pat Example', active: true }) });
            await find(el, 'Pat Example');
            await erase(el, 'Pat Example');
            expect(asks(el, '[data-erase-status]').textContent).toBe("This person can't be erased yet. Their department has to make them inactive and clear what is still planned. Nothing was erased.");
            expect(center.door.findToErase('Pat Example').found).toBe('one');
        });

        test('nobody else\'s name can be typed until the door has answered, so its answer is always said', async () => {
            let refuse;
            const { el } = await render('morgan', { alter: inSeniors({ name: 'Pat Example' }), calls: { erase: () => new Promise((done) => (refuse = () => done({ ok: false, kind: 'refused', message: 'Not yet. Nothing was erased.' }))) } });
            await find(el, 'Pat Example');
            await erase(el, 'Pat Example');
            expect(asks(el, '[data-erase-status]').textContent).toBe('Erasing…');
            expect(inside(el, '[data-field=name]').readOnly).toBe(true);
            refuse();
            await settle();
            expect(asks(el, '[data-erase-status]').textContent).toBe('Not yet. Nothing was erased.');
            expect(inside(el, '[data-field=name]').readOnly).toBe(false);
        });

        test('someone who changed since they were found is to be found again', async () => {
            const { el } = await render('morgan', { alter: inSeniors({ name: 'Pat Example' }), calls: { erase: async () => ({ ok: false, kind: 'changed', message: 'Please find them again. Nothing was erased.' }) } });
            await find(el, 'Pat Example');
            await erase(el, 'Pat Example');
            expect(text(el, '[data-problem]')).toBe('Please find them again. Nothing was erased.');
            expect(inside(el, 'c-kvell-erase-person')).toBeNull();
            expect(inside(el, '[data-field=name]').value).toBe('Pat Example');
        });

        describe('with a job in another department too', () => {
            const row = (Job) => ({ Person: 'p1', Job, By: 'alex', At: '2026-12-01T15:00:00.000Z', Number: '70' });
            const joined = [row('gone-0'), row('camp-pat')];
            /** Pat, inactive in Seniors and in Camp, with Morgan let in to these. */
            const inBoth = (opens, more = {}) => (access, data) => {
                inSeniors({ name: 'Pat Example', employeeNumber: '70' })(access, data);
                data.find((d) => d.id === 'camp').data.teachers.push({ id: 'camp-pat', name: 'Pat Example', active: false, employeeNumber: '70', ...more });
                access.letIns = opens.map((Part) => ({ Id: `in-${Part}`, User: 'morgan', Part, From: '2026-11-01', To: null }));
            };
            const warning = (el) => asks(el, '[data-part=elsewhere]')?.textContent ?? null;

            test('DATA-82 whoever opens both is told of both by name, and erases both', async () => {
                const { el, center, asked } = await render('morgan', { alter: inBoth(['camp', 'seniors']), joined });
                await find(el, 'Pat Example');
                asks(el, '[data-action=erase]').click();
                await settle();
                expect(warning(el)).toMatch(/^They work in (Camp and Seniors|Seniors and Camp)\. Erasing takes their details away in both\.$/);
                await type(asks(el, '[data-field=erase-name]'), 'Pat Example');
                asks(el, '[data-action=erase-yes]').click();
                await settle();
                expect([...asked.at(-1).change.jobs].sort()).toEqual(['camp-pat', 'gone-0']);
                expect(text(el, '[data-said]')).toMatch(/^Erased a person's details\./);
                expect(center.door.records.teachers.filter((t) => ['camp-pat', 'gone-0'].includes(t.Id)).map((t) => t.Name)).toEqual(['Former teacher', 'Former teacher']);
            });

            test('DATA-82 whoever opens only one of them sees nothing of another, and sends nothing of it', async () => {
                const { el, asked } = await render('morgan', { alter: inBoth(['camp']), joined });
                await find(el, 'Pat Example');
                await erase(el, 'Pat Example');
                expect(asked.at(-1).change).not.toHaveProperty('jobs');
                expect(text(el, '[data-said]')).toMatch(/^Erased a person's details\./);
            });

            test('DATA-82 refused, they are looked for again beside what was said, so the next try is on what is so now', async () => {
                const { el, center, asked } = await render('morgan', { alter: inBoth(['camp', 'seniors'], { active: true }), joined });
                await find(el, 'Pat Example');
                await erase(el, 'Pat Example');
                expect(asks(el, '[data-erase-status]').textContent).toMatch(/Nothing was erased\.$/);
                const first = asked.at(-1).change.seen;
                const seen = center.door.now();
                expect(center.door.apply({ label: 'x', seen, location: 'camp', steps: [{ op: 'update', o: 'Kvell_Teacher__c', id: 'camp-pat', fields: { Active__c: false } }] }, { by: 'casey' }).ok).toBe(true);
                asks(el, '[data-action=erase-yes]').click();
                await settle();
                expect(asked.at(-1).change.seen > first).toBe(true);
                // Put right after they were looked for again, so once more, as the door says.
                expect(text(el, '[data-problem]')).toMatch(/find them again/);
                await find(el, 'Pat Example');
                await erase(el, 'Pat Example');
                expect(center.door.findToErase('Pat Example').found).toBe('none');
            });
        });

        test.each([['taking the focus that was on it', null], ['leaving the focus of someone who has gone on elsewhere', (el) => $(el, '[data-action=remove]')], ['leaving the focus in the box to find another', (el) => inside(el, '[data-field=name]')]])('refused, it is said at once and nothing more can be sent until they are looked for again; not found then, it is said above, %s', async (_, elsewhere) => {
            let answer;
            const held = {};
            const { el, asked } = await render('morgan', { alter: inSeniors({ name: 'Pat Example' }), held, calls: { erase: async () => ({ ok: false, kind: 'refused', message: 'Not yet. Nothing was erased.' }), find: (...given) => (answer ? new Promise((resolve) => (answer = resolve)) : held.center.people.find(...given)) } });
            await find(el, 'Pat Example');
            answer = true; // from now on, only when the test says
            await erase(el, 'Pat Example');
            expect(asks(el, '[data-erase-status]').textContent).toBe('Not yet. Nothing was erased.');
            expect(asks(el, '[data-action=erase-yes]').disabled).toBe(true);
            const sent = asked.length;
            const isOn = (at) => (at.getRootNode().activeElement ?? null) === at;
            elsewhere?.(el).focus();
            answer({ ok: true, now: 'later', found: 'none' });
            await settle();
            expect([text(el, '[data-problem]'), asked.length]).toEqual(['Not yet. Nothing was erased.', sent]);
            expect(isOn(elsewhere?.(el) ?? $(el, '[data-problem]'))).toBe(true);
        });

        test('it isn\'t there for someone in charge of a department', async () => {
            const { el } = await render('casey');
            expect($(el, '[data-erase]')).toBeNull();
        });
    });

    test('a request is decided on a card of its own; approved, it says so, opens, and is in the record', async () => {
        const { el, center } = await render('morgan');
        await press(el, '[data-action=look][data-id=ask-jordan]');
        expect(cards(el)).toEqual(['Jordan Example: let in to Camp']);
        expect(focused(el)).toBe($(el, '[data-title]'));
        expect(el.shadowRoot.textContent).toContain('Open Camp and plan in it');
        await press(el, '[data-action=approve]');
        expect(text(el, '[data-said]')).toBe('Approved. Jordan Example: let in to Camp.');
        expect(focused(el)).toBe($(el, '[data-said]'));
        expect($(el, '[data-request=ask-jordan]')).toBeNull();
        expect(card(el, 'Let in by hand').textContent).toContain('Camp, from Dec 8');
        expect(card(el, 'Access record').querySelector('li').textContent).toContain('Morgan Example approved, Casey Example asked');
        expect(center.door.accessPage().requests.map((r) => r.Id)).toEqual(['ask-riley', 'ask-dana']);
    });

    test('refused, or left with Escape\'s own way back, nothing opens', async () => {
        const { el } = await render('morgan');
        await press(el, '[data-action=look][data-id=ask-jordan]');
        await press(el, '[data-action=back]');
        expect(focused(el)).toBe($(el, '[data-action=look][data-id=ask-jordan]'));
        await press(el, '[data-action=look][data-id=ask-jordan]');
        await press(el, '[data-action=refuse]');
        expect(text(el, '[data-said]')).toBe('Refused. Jordan Example: let in to Camp.');
        expect(card(el, 'Let in by hand').querySelectorAll('li')).toHaveLength(2);
    });

    test('what changed since it was looked at is said in the door\'s words, over the request as it is now, to look at again', async () => {
        const { el, center } = await render('morgan');
        await press(el, '[data-action=look][data-id=ask-riley]');
        // Meanwhile someone new is let in, who may be the same person.
        const quinn = center.door.changeAccess({ do: 'ask', want: 'letIn', part: 'camp', user: 'quinn', sameAs: null, from: DAY }, { by: 'casey' });
        const shown = center.door.accessPage().requests.find((r) => r.Id === quinn.id).shows;
        expect(center.door.changeAccess({ do: 'decide', request: quinn.id, yes: true, sameAs: null, shows: shown })).toMatchObject({ ok: true });
        await press(el, '[data-action=approve]');
        expect(text(el, '[data-problem]')).toBe(center.door.changeAccess({ do: 'decide', request: 'ask-riley', yes: true, sameAs: null, shows: { ...shown, users: 0 } }).message);
        expect(cards(el)).toEqual(['Riley Example: in charge of After school']);
        expect(el.shadowRoot.textContent).toContain('It has 11 sign-ins');
        await press(el, '[data-action=approve]');
        expect(text(el, '[data-said]')).toBe('Approved. Riley Example: in charge of After school.');
        expect($(el, '[data-problem]')).toBeNull();
    });

    test('a request decided by someone else meanwhile: the door\'s words over the lists', async () => {
        const { el, center } = await render('morgan');
        await press(el, '[data-action=look][data-id=ask-jordan]');
        center.door.changeAccess({ do: 'decide', request: 'ask-jordan', yes: false }, { by: 'dana' });
        await press(el, '[data-action=refuse]');
        // Read again already, so nobody is told to reload the page; and it says which request.
        expect(text(el, '[data-problem]')).toBe("Jordan Example: let in to Camp. That request isn't there any more. Nothing was saved.");
        expect(focused(el)).toBe($(el, '[data-problem]'));
        expect(cards(el)[0]).toBe('Waiting for a yes');
    });

    test('removing says what it does first, then what is left; Keep and Escape keep them', async () => {
        const { el, center } = await render('morgan');
        await press(el, '[data-action=remove][data-id=jordan]');
        expect(cards(el)).toEqual(['Remove Jordan Example?']);
        expect(el.shadowRoot.textContent).toContain('Takes Jordan out of charge of Early childhood. Lee Example stays.');
        await press(el, '[data-action=keep]');
        expect(focused(el)).toBe($(el, '[data-action=remove][data-id=jordan]'));
        await press(el, '[data-action=remove][data-id=jordan]');
        $(el, '.kv-ask').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        await settle();
        expect(cards(el)).toHaveLength(9);
        await press(el, '[data-action=remove][data-id=jordan]');
        await press(el, '[data-action=take-yes]');
        expect(cards(el)[0]).toBe('Jordan Example is removed');
        expect(el.shadowRoot.textContent).toContain("Jordan's Salesforce account is still there.");
        expect($(el, '[data-person=jordan]')).toBeNull();
        expect(center.door.accessPage().people.find((p) => p.id === 'jordan').standing).toBe('removed');
        await press(el, '[data-action=done]');
        expect(cards(el)[0]).toBe('Waiting for a yes');
        expect(focused(el)?.textContent).toBe('Waiting for a yes'); // nothing is said, so the first card's title
    });

    test('the name of someone removed is taken out: what it does first, then said without it, and it is nowhere on the page', async () => {
        const { el, center, asked } = await render('morgan');
        const button = '[data-action=erase-name][data-id=chris]';
        expect(card(el, 'Everyone who signs in').textContent).toContain('Chris Example');
        expect($(el, button).getAttribute('aria-label')).toBe('Take their name out: Chris Example');
        await press(el, button);
        expect(cards(el)).toEqual(["Take Chris Example's name out?"]);
        expect(focused(el)?.textContent).toBe("Take Chris Example's name out?");
        await press(el, '[data-action=keep]');
        expect(focused(el)).toBe($(el, button));
        expect(asked.some((w) => w.do === 'change')).toBe(false);
        await press(el, button);
        await press(el, '[data-action=take-yes]');
        expect(asked.find((w) => w.do === 'change').change).toEqual({ do: 'eraseName', user: 'chris' });
        expect(text(el, '[data-said]')).toBe('Taken out. Kvell now says "an erased person" in place of their name.');
        expect(focused(el)).toBe($(el, '[data-said]'));
        expect(el.shadowRoot.textContent).not.toContain('Chris');
        expect($(el, button)).toBeNull();
        const newest = card(el, 'Access record').querySelector('li');
        expect(newest.textContent).toContain('An erased person');
        expect(newest.textContent).toContain('Morgan Example took their name out');
        expect(center.door.accessPage().people.find((p) => p.id === 'chris')).toMatchObject({ name: null, standing: 'removed', erased: true });
    });

    test('a name Kvell came to know again is offered to be taken out again, and says why', async () => {
        const kept = accessCenter(DAY, NOW);
        const own = previewCenter(kept.data, { me: 'morgan', users: kept.users, today: DAY, at: NOW, access: kept.access });
        const page = async () => {
            const given = await own.people.page();
            return { ...given, people: given.people.map((p) => (p.id === 'chris' ? { ...p, erased: true } : p)) };
        };
        const { el } = await render('morgan', { calls: { page } });
        expect(text(el, '[data-removed=chris]')).toContain('Kvell knows their name again, as they can sign in.');
        await press(el, '[data-action=erase-name][data-id=chris]');
        expect(cards(el)).toEqual(['Take their name out again?']);
        expect(text(el, '[data-action=take-yes]')).toBe('Take it out again');
    });

    test('a name taken out by someone else meanwhile isn\'t sent again, and is said to be gone', async () => {
        const { el, center } = await render('morgan');
        await press(el, '[data-action=erase-name][data-id=chris]');
        center.door.changeAccess({ do: 'eraseName', user: 'chris' });
        const { record } = center.door.accessPage();
        await press(el, '[data-action=take-yes]');
        expect(center.door.accessPage().record).toEqual(record);
        expect(text(el, '[data-problem]')).toContain("isn't there any more. Nothing was saved.");
        expect(el.shadowRoot.textContent).not.toContain('Chris');
    });

    test('ACCESS-60 leaving one super admin waits for a yes to the door\'s own warning', async () => {
        const { el, center } = await render('morgan');
        await press(el, '[data-action=remove][data-id=dana]');
        await press(el, '[data-action=take-yes]');
        expect(text(el, '[data-warned]')).toBe(center.door.changeAccess({ do: 'remove', user: 'dana' }).message);
        expect(center.door.accessPage().people.find((p) => p.id === 'dana').standing).toBe('user');
        expect(focused(el)).toBe($(el, '[data-action=take-yes]'));
        await press(el, '[data-action=take-yes]');
        expect(cards(el)[0]).toBe('Dana Example is removed');
        // The only one now: they may ask for any department, and decide it alone.
        await press(el, '[data-action=done]');
        expect(cards(el)).toContain('Ask for someone to get in');
        $(el, '[data-ask=place]').dispatchEvent(new CustomEvent('ask', { detail: { change: { do: 'ask', want: 'letIn', part: 'seniors', user: 'lee', from: DAY, to: null } } }));
        await settle();
        const own = [...el.shadowRoot.querySelectorAll('[data-request]')].find((r) => r.textContent.includes('Lee Example'));
        own.querySelector('[data-action=look]').click();
        await settle();
        expect(el.shadowRoot.textContent).toContain('you decide alone');
        await press(el, '[data-action=approve]');
        expect(text(el, '[data-said]')).toContain('You decided it alone');
        expect(card(el, 'Access record').querySelector('li .kv-tag').textContent).toBe('one super admin');
    });

    test('one let-in ended: what it does first, then said, in the record, and nothing else of theirs goes', async () => {
        const { el, center, asked } = await render('morgan');
        const end = '[data-action=end][data-id=in-jordan]';
        expect($(el, end).getAttribute('aria-label')).toMatch(/^End letting Jordan Example in to After school/);
        await press(el, end);
        expect(cards(el)).toEqual(['Stop letting Jordan Example in to After school?']);
        expect(focused(el)).toBe($(el, '[data-title]'));
        await press(el, '[data-action=keep]');
        expect(focused(el)).toBe($(el, end));
        expect(asked.filter((w) => w.do === 'change')).toHaveLength(0);
        await press(el, end);
        expect(text(el, '[data-action=take-yes]')).toBe('End it');
        await press(el, '[data-action=take-yes]');
        expect(asked.find((w) => w.do === 'change').change).toEqual({ do: 'end', letIn: 'in-jordan' });
        expect(text(el, '[data-said]')).toBe('Ended. Jordan Example is no longer let in to After school.');
        expect(focused(el)).toBe($(el, '[data-said]'));
        expect($(el, end)).toBeNull();
        expect(card(el, 'Access record').querySelector('li').textContent).toContain('Jordan Example no longer let in to After school');
        expect(center.door.accessPage().positions.find((p) => p.Id === 'early-lead').Holders.map((h) => h.User)).toEqual(['jordan', 'lee']);
    });

    test('one of two in charge ended: each has a button of their own, and the other stays', async () => {
        const { el, center } = await render('morgan');
        const end = (user) => `[data-action=end][data-position=early-lead][data-user=${user}]`;
        expect($(el, end('jordan')).getAttribute('aria-label')).toBe('End Jordan Example being in charge of Early childhood');
        await press(el, end('lee'));
        $(el, '.kv-ask').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        await settle();
        expect(focused(el)).toBe($(el, end('lee')));
        await press(el, end('lee'));
        await press(el, '[data-action=take-yes]');
        expect(text(el, '[data-said]')).toBe('Ended. Lee Example is no longer in charge of Early childhood.');
        expect(center.door.accessPage().positions.find((p) => p.Id === 'early-lead').Holders.map((h) => h.User)).toEqual(['jordan']);
        expect($(el, end('lee'))).toBeNull();
    });

    test('an end that would do something else by now isn\'t sent, and one already done is said to be gone', async () => {
        const { el, center, asked } = await render('morgan');
        await press(el, '[data-action=end][data-user=jordan]');
        center.door.changeAccess({ do: 'end', position: 'early-lead', user: 'lee' }, { by: 'dana' });
        await press(el, '[data-action=take-yes]');
        expect(text(el, '[data-problem]')).toMatch(/^Something changed since you opened this\./);
        expect(el.shadowRoot.textContent).toContain('Nobody else is in charge there, so it will be empty.');
        center.door.changeAccess({ do: 'end', position: 'early-lead', user: 'jordan' }, { by: 'dana' });
        await press(el, '[data-action=take-yes]');
        expect(text(el, '[data-problem]')).toBe("That isn't there any more. Nothing was saved.");
        expect(cards(el)[0]).toBe('Waiting for a yes');
        expect(focused(el)).toBe($(el, '[data-problem]'));
        expect(asked.at(-1).change).toEqual({ do: 'end', position: 'early-lead', user: 'jordan' });
        expect(center.door.accessPage().record.filter((e) => e.What === 'ended' && e.By === 'morgan')).toHaveLength(0);
    });

    test('stepping down is one\'s own alone, waits for a yes to the warning, and then says so', async () => {
        const { el, center } = await render('morgan');
        expect(el.shadowRoot.querySelectorAll('[data-action=step-down]')).toHaveLength(1);
        expect($(el, '[data-action=step-down]').closest('li').textContent).toContain('Morgan Example (you)');
        await press(el, '[data-action=step-down]');
        expect(cards(el)).toEqual(['Step down as a super admin?']);
        expect(el.shadowRoot.textContent).toContain('You stay let in to Camp.');
        await press(el, '[data-action=back]');
        expect(focused(el)).toBe($(el, '[data-action=step-down]'));
        await press(el, '[data-action=step-down]');
        await press(el, '[data-action=take-yes]');
        expect(text(el, '[data-warned]')).toMatch(/one super admin/);
        expect(center.door.accessPage().ok).toBe(true);
        expect(text(el, '[data-action=take-yes]')).toBe('Step down all the same');
        await press(el, '[data-action=take-yes]');
        expect(text(el, '[data-said]')).toBe('You are no longer a super admin.');
        expect(center.door.accessPage().ok).toBe(false);
        expect(center.door.accessPage({ by: 'dana' }).users.find((u) => u.Id === 'morgan').Super).toBe(false);
    });

    test('stepping down isn\'t sent once the other super admin has gone, and a refused end is said over its card', async () => {
        const { el, center } = await render('morgan');
        await press(el, '[data-action=step-down]');
        center.door.changeAccess({ do: 'stepDown', sure: true }, { by: 'dana' });
        await press(el, '[data-action=take-yes]');
        expect(text(el, '[data-problem]')).toBe("You can't step down as things are now. Nothing was saved.");
        expect(center.door.accessPage().ok).toBe(true);
        const refusing = await render('morgan', { calls: { change: async () => ({ ok: false, kind: 'refused', why: 'notAllowed', message: 'Not now. Nothing was saved.' }) } });
        await press(refusing.el, '[data-action=end][data-id=in-jordan]');
        await press(refusing.el, '[data-action=take-yes]');
        expect(text(refusing.el, '[data-problem]')).toBe('Not now. Nothing was saved.');
        expect(cards(refusing.el)).toEqual(['Stop letting Jordan Example in to After school?']);
        expect(focused(refusing.el)).toBe($(refusing.el, '[data-title]'));
    });

    test('stepped down, its own page being refused is no trouble to say', async () => {
        const { el } = await render('morgan');
        const alerts = [];
        const look = new MutationObserver(() => alerts.push(text(el, '[data-error]')));
        look.observe(el.shadowRoot, { childList: true, subtree: true });
        await press(el, '[data-action=step-down]');
        await press(el, '[data-action=take-yes]');
        await press(el, '[data-action=take-yes]');
        look.disconnect();
        expect(text(el, '[data-said]')).toBe('You are no longer a super admin.');
        expect(alerts.filter(Boolean)).toEqual([]);
    });

    test('the only super admin has no way to step down, and is told why', async () => {
        const { el } = await render('morgan', { alter: (access) => (access.users.find((u) => u.Id === 'dana').Super = false) });
        expect($(el, '[data-action=step-down]')).toBeNull();
        expect(card(el, 'Super admins').textContent).toContain("You are the only super admin, so you can't step down.");
    });

    test('another super admin is asked for, not made', async () => {
        const { el } = await render('morgan');
        await press(el, '[data-action=add-super]');
        const form = $(el, '[data-ask=super]');
        expect(form.choices.map((c) => c.id)).not.toContain('dana');
        form.dispatchEvent(new CustomEvent('ask', { detail: { change: { do: 'ask', want: 'super', user: 'lee' } } }));
        await settle();
        expect(text(el, '[data-said]')).toMatch(/^Asked\./);
        expect(card(el, 'Super admins').querySelectorAll('li')).toHaveLength(2);
        const mine = [...el.shadowRoot.querySelectorAll('[data-request]')].find((r) => r.textContent.includes('Lee Example'));
        expect(mine.textContent).toContain('Another super admin decides');
        mine.querySelector('[data-action=withdraw]').click();
        await settle();
        expect(text(el, '[data-said]')).toBe('Withdrawn. Lee Example: made a super admin.');
        await press(el, '[data-action=add-super]');
        $(el, '[data-ask=super]').dispatchEvent(new CustomEvent('ask', { detail: { change: { do: 'ask', want: 'super', user: 'dana' } } }));
        await settle();
        expect($(el, '[data-ask=super]').problem).toMatch(/Nothing was saved/);
        $(el, '[data-ask=super]').dispatchEvent(new CustomEvent('cancel'));
        await settle();
        expect(focused(el)).toBe($(el, '[data-action=add-super]'));
    });

    test('someone who opens no department has this screen alone: its own title, and a way to look again', async () => {
        const { el, center } = await render('dana', { alone: true });
        expect(center.peopleAlone()).toBe(true);
        expect(text(el, 'h1')).toBe('People and access');
        expect(el.shadowRoot.textContent).toContain('Signed in: Dana Example, super admin');
        const looked = listen(el, 'lookagain');
        await press(el, '[data-action=look-again]');
        expect(looked).toHaveBeenCalledTimes(1);
        const own = $(el, '[data-request=ask-dana]');
        expect(own.textContent).toContain('Another super admin decides');
        expect(own.querySelector('button')).toBeNull();
        expect($(el, '[data-person=dana] button')).toBeNull();
    });

    test('the record is shown some at a time, and older entries are asked of the door once those held are shown', async () => {
        const many = Array.from({ length: 30 }, (_, i) => ({ At: new Date(NOW - i * 1000).toISOString(), By: 'dana', What: 'steppedDown' }));
        const { el, asked, center } = await render('morgan', { alter: (access) => (access.record = many) });
        const entries = () => el.shadowRoot.querySelectorAll('[data-entry]').length;
        expect(entries()).toBe(25);
        await press(el, '[data-action=older]');
        expect(entries()).toBe(30);
        expect($(el, '[data-action=older]')).toBeNull();
        expect(focused(el)).toBe(el.shadowRoot.querySelectorAll('[data-entry]')[25]);
        expect(asked.at(-1)).toEqual({ do: 'older' });
        expect(center.door.accessPage().record).toHaveLength(30);
    });
});

test('nothing a list opens over is cut off by its card', () => {
    const css = fs.readFileSync(path.join(__dirname, '..', 'kvellPeople.css'), 'utf8');
    expect(css).not.toMatch(/overflow(-[xy])?:\s*(hidden|clip|auto|scroll)/);
});

describe('while the door is asked, and when it can\'t be', () => {
    const kept = () => accessCenter(DAY, NOW);
    /** The door's calls, each failing or waiting as `now` says. */
    async function over(me, now) {
        const own = kept();
        const real = previewCenter(own.data, { me, users: own.users, today: DAY, at: NOW, access: own.access, emails: own.emails });
        const calls = Object.fromEntries(['page', 'change'].map((name) => [name, async (given) => {
            await now.wait;
            if (now.fails?.includes(name)) throw new Error(now.words?.[name] ?? 'Something went wrong. Please try again.');
            return real.people[name](given);
        }]));
        return { ...(await render(me, { calls })), door: real.door };
    }
    const askFor = async (el, form, change) => {
        $(el, `[data-ask=${form}]`).dispatchEvent(new CustomEvent('ask', { detail: { change } }));
        await settle();
    };

    test('the button pressed keeps focus, does nothing twice, and "Saving…" is said', async () => {
        const now = {};
        const { el, asked } = await over('morgan', now);
        await press(el, '[data-action=look][data-id=ask-jordan]');
        let go;
        now.wait = new Promise((resolve) => (go = resolve));
        const approve = $(el, '[data-action=approve]');
        approve.focus();
        await press(el, '[data-action=approve]');
        await press(el, '[data-action=approve]');
        expect(asked.filter((w) => w.do === 'change')).toHaveLength(1);
        expect([focused(el), approve.disabled, approve.getAttribute('aria-disabled')]).toEqual([approve, false, 'true']);
        expect(text(el, '[data-said]')).toBe('Saving…');
        go();
        await settle();
        expect(text(el, '[data-said]')).toMatch(/^Approved\./);
    });

    test('no other card opens and none is left until the door answers, so what it says is said of what was sent', async () => {
        const now = {};
        const { el, asked } = await over('morgan', now);
        let go;
        const wait = () => (now.wait = new Promise((resolve) => (go = resolve)));
        await press(el, '[data-action=remove][data-id=dana]');
        wait();
        await press(el, '[data-action=take-yes]');
        expect($(el, '[data-action=back]').getAttribute('aria-disabled')).toBe('true');
        await press(el, '[data-action=back]');
        expect(cards(el)).toEqual(['Remove Dana Example?']);
        go();
        await settle();
        expect(text(el, '[data-warned]')).toMatch(/one super admin/);
        expect(cards(el)).toEqual(['Remove Dana Example?']); // whom it warns of
        await press(el, '[data-action=back]');
        // Asking, from the lists: neither a request nor a removal opens over it.
        await press(el, '[data-action=add-super]');
        wait();
        await askFor(el, 'super', { do: 'ask', want: 'super', user: 'lee' });
        for (const action of ['look', 'remove', 'end', 'step-down']) {
            expect($(el, `[data-action=${action}]`).getAttribute('aria-disabled')).toBe('true');
            await press(el, `[data-action=${action}]`);
            expect(cards(el)[0]).toBe('Waiting for a yes');
        }
        go();
        await settle();
        expect(text(el, '[data-said]')).toMatch(/^Asked\./);
        expect(asked.filter((w) => w.do === 'change')).toHaveLength(2);
    });

    test('a removal whose list isn\'t so any more isn\'t sent: it is shown again, to look at', async () => {
        const { el, door } = await over('morgan', {});
        await press(el, '[data-action=remove][data-id=lee]');
        expect(el.shadowRoot.textContent).toContain('Takes Lee out of charge of Early childhood. Jordan Example stays.');
        expect(door.changeAccess({ do: 'remove', user: 'jordan' }, { by: 'dana' })).toMatchObject({ ok: true });
        await press(el, '[data-action=take-yes]');
        expect(door.accessPage().people.find((p) => p.id === 'lee').standing).toBe('user');
        expect(text(el, '[data-problem]')).toMatch(/^Something changed since you opened this\./);
        expect(focused(el)).toBe($(el, '[data-title]'));
        expect(el.shadowRoot.textContent).toContain('Nobody else is in charge there, so it will be empty.');
        await press(el, '[data-action=take-yes]');
        expect(cards(el)[0]).toBe('Lee Example is removed');
    });

    test('one\'s own let-in ended and the page then lost says so, each time it is tried; stepped down, once it is tried again', async () => {
        for (const steps of [['end'], ['step-down', 'take-yes']]) {
            const now = {};
            const { el, door } = await over('morgan', now);
            for (const action of steps) await press(el, action === 'end' ? '[data-action=end][data-id=in-morgan]' : `[data-action=${action}]`);
            // Saved, then every reading of the page fails.
            const change = door.changeAccess;
            door.changeAccess = (...given) => {
                now.fails = ['page'];
                now.words = { page: 'The connection was lost.' };
                return change(...given);
            };
            await press(el, '[data-action=take-yes]');
            expect(text(el, '[data-said]')).toMatch(/no longer/);
            expect(text(el, '[data-error]')).toBe(steps[0] === 'end' ? 'The connection was lost.' : null);
            await press(el, '[data-action=read]');
            expect(text(el, '[data-error]')).toBe('The connection was lost.');
        }
    });

    test('decided with both calls lost: focus is on what is said, then on the request once it is there again', async () => {
        const now = {};
        const { el } = await over('morgan', now);
        await press(el, '[data-action=look][data-id=ask-jordan]');
        now.fails = ['page', 'change'];
        await press(el, '[data-action=approve]');
        expect(focused(el)?.dataset.problem).toBe('');
        now.fails = [];
        await press(el, '[data-action=read]');
        expect(focused(el)?.textContent).toBe('Jordan Example: let in to Camp');
    });

    test('a page that can\'t be read is tried again once at a time, and what is wrong is focused while it lasts', async () => {
        const now = { fails: ['page'], words: { page: 'No connection.' } };
        const { el, asked } = await over('morgan', now);
        expect(cards(el)).toEqual([]);
        await press(el, '[data-action=read]');
        expect(focused(el)).toBe($(el, '[data-error]'));
        now.fails = [];
        let go;
        now.wait = new Promise((resolve) => (go = resolve));
        const before = asked.length;
        const again = $(el, '[data-action=read]');
        again.click();
        again.click();
        await settle();
        expect(asked).toHaveLength(before + 1);
        go();
        await settle();
        expect(focused(el)).toBe($(el, '[data-title]'));
    });

    test('asked with both calls lost: what became of the ask is said once, and what was filled in is back with the page', async () => {
        for (const [me, form, change] of [['casey', 'place', { do: 'ask', want: 'letIn', part: 'camp', user: 'lee', from: DAY, to: null }], ['morgan', 'super', { do: 'ask', want: 'super', user: 'lee' }]]) {
            const now = {};
            const { el } = await over(me, now);
            if (form === 'super') await press(el, '[data-action=add-super]');
            $(el, `[data-ask=${form}]`).answers = { user: 'lee', userText: 'Lee Example', got: 'letIn' };
            Object.assign(now, { fails: ['page', 'change'], words: { change: 'That may not have saved.' } });
            await askFor(el, form, change);
            expect(cards(el)).toEqual([]);
            expect([...el.shadowRoot.querySelectorAll('[role=alert]')].map((x) => x.textContent)).toEqual(['That may not have saved.']);
            expect(focused(el)).toBe($(el, '[data-problem]'));
            now.fails = [];
            await press(el, '[data-action=read]');
            expect($(el, '[data-problem]')).toBeNull();
            expect($(el, `[data-ask=${form}]`).answers).toMatchObject({ user: 'lee', userText: 'Lee Example', got: 'letIn' });
            expect(focused(el)).toBe($(el, '[data-title]'));
            await askFor(el, form, change);
            expect(text(el, '[data-said]')).toMatch(/^Asked\./);
            if (form === 'super') await press(el, '[data-action=add-super]');
            expect($(el, `[data-ask=${form}]`).answers.user).toBe(''); // asked: a form afresh
        }
    });
});

describe('what only Salesforce\'s page says', () => {
    const inSalesforce = (more) => async (page) => ({ ...(await page()), salesforce: { from: 0, sharesAt: new Date().toISOString(), left: {}, ...more } });
    async function over(more, calls = {}) {
        const kept = accessCenter(DAY, NOW);
        const own = previewCenter(kept.data, { me: 'morgan', users: kept.users, today: DAY, at: NOW, access: kept.access });
        const finish = jest.fn(async () => ({ ok: true }));
        return { finish, ...(await render('morgan', { calls: { page: () => inSalesforce(more)(own.people.page), finish, ...calls } })) };
    }

    test('someone removed with something left has it said, with a way to try again; it says it began, not that it is done', async () => {
        const { el, finish } = await over({ left: { chris: { sets: true, shares: false, group: false, reads: [], on: true } } });
        expect(text(el, '[data-left=chris]')).toContain("Still has Kvell's permission in Salesforce.");
        await press(el, '[data-action=finish]');
        expect(finish).toHaveBeenCalledWith('chris');
        expect(text(el, '[data-said]')).toMatch(/^Kvell has started\./);
    });

    test('its own check gone late is said, with a way to check now', async () => {
        const { el, finish } = await over({ sharesAt: null });
        expect(card(el, "Outside Kvell's walls").textContent).toContain('over 3 hours');
        await press(el, '[data-action=finish-all]');
        expect(finish).toHaveBeenCalledWith(null);
    });

    test('while that check is being started nothing else is: not a second one, nor a card, nor a search', async () => {
        let go;
        const finish = jest.fn(() => new Promise((resolve) => (go = () => resolve({ ok: true }))));
        const { el, asked } = await over({ sharesAt: null }, { finish });
        await press(el, '[data-action=finish-all]');
        await press(el, '[data-action=finish-all]');
        await press(el, '[data-action=remove][data-id=dana]');
        const erase = $(el, '[data-erase]');
        erase.dispatchEvent(new CustomEvent('find', { detail: { name: 'Chris Example', number: null } }));
        await settle();
        expect(finish).toHaveBeenCalledTimes(1);
        expect(asked.map((w) => w.do)).toEqual(['finish']);
        expect(cards(el)).toContain('Everyone who signs in');
        go();
        await settle();
        expect(text(el, '[data-said]')).toMatch(/^Kvell has started\./);
    });

    test('entries older than those held are counted, and brought once asked for, with the focus on the first of them; asked for once', async () => {
        const entry = (What, more = {}) => ({ At: '2026-12-05T14:00:00Z', By: 'dana', What, ...more });
        const older = jest.fn(async () => ({ from: 0, record: [entry('approved', { Want: 'super', User: 'sam', Alone: true }), entry('steppedDown')] }));
        const page = inSalesforce({ from: 2 });
        const kept = accessCenter(DAY, NOW);
        const own = previewCenter(kept.data, { me: 'morgan', users: kept.users, today: DAY, at: NOW, access: kept.access });
        const { el } = await render('morgan', { calls: { older, page: async () => ({ ...(await page(own.people.page)), record: [entry('steppedDown')], pointOut: [0], toSee: [1, 2] }) } });
        expect(card(el, 'Made a super admin by one person alone').textContent).toContain('1 more is in the older entries of the access record below.');
        expect($(el, '[data-to-see]').textContent).toContain('1 more is in the older entries');
        $(el, '[data-action=older]').focus();
        await press(el, '[data-action=older]');
        expect(older).toHaveBeenCalledWith(2);
        expect(el.shadowRoot.querySelectorAll('[data-entry]')).toHaveLength(3);
        expect(focused(el)).toBe(el.shadowRoot.querySelectorAll('[data-entry]')[1]);
        expect(el.shadowRoot.textContent).not.toContain('in the older entries');
    });

    test('older entries that can\'t be brought say so, and none that come leave the focus on the record; asked for once', async () => {
        const now = { fails: true };
        const older = jest.fn(async () => {
            await now.wait;
            if (now.fails) throw new Error('No connection.');
            return { from: 0, record: [] };
        });
        const { el } = await over({ from: 40 }, { older });
        let go;
        now.wait = new Promise((resolve) => (go = resolve));
        await press(el, '[data-action=older]');
        expect($(el, '[data-action=older]').getAttribute('aria-disabled')).toBe('true');
        await press(el, '[data-action=older]');
        expect(older).toHaveBeenCalledTimes(1);
        go();
        await settle();
        expect(card(el, 'Access record').querySelector('[role=alert]').textContent).toBe('No connection.');
        now.fails = false;
        await press(el, '[data-action=older]');
        expect($(el, '[data-action=older]')).toBeNull();
        expect(focused(el)).toBe($(el, '[data-record-title]'));
    });
});

describe('for someone in charge of a department', () => {
    test('who can open it and which way, asking, and what they asked for; nothing of any other', async () => {
        const { el } = await render('casey');
        expect(cards(el)).toEqual(['Waiting for a yes', 'Who can open Camp', 'Ask for someone to get in']);
        const rows = [...card(el, 'Who can open Camp').querySelectorAll('li')].map((li) => [li.querySelector('b').textContent, li.querySelector('span span').textContent]);
        expect(rows).toEqual([['Casey Example (you)', 'In charge of Camp'], ['Alex Example', 'Through a position above'], ['Sam Example', 'Through a position above'], ['Morgan Example', 'Let in by hand']]);
        const all = el.shadowRoot.textContent;
        expect($(el, '[data-action=end], [data-action=step-down], [data-action=remove]')).toBeNull();
        expect(all).not.toContain('step down');
        for (const other of ['After school', 'Fitness', 'Maple Community Center', 'Early childhood']) expect(all).not.toContain(other);
        expect($(el, '[data-action=look]')).toBeNull();
        expect(text(el, '[data-request=ask-jordan]')).toContain('You asked on Dec 7');
        expect($(el, '[data-ask=place]').places).toEqual([{ id: 'camp', name: 'Camp', positions: [{ id: 'camp-lead', label: 'In charge of Camp' }] }]);
    });

    test('in charge of several: who is in charge of each, then who can open each', async () => {
        const { el } = await render('sam');
        const own = ['Children and youth', 'Early childhood', 'After school', 'Camp'];
        expect($(el, '[data-action=end]')).toBeNull();
        expect(cards(el)).toEqual(['Waiting for a yes', 'Who is in charge here', ...own.map((name) => `Who can open ${name}`), 'Ask for someone to get in']);
        expect(card(el, 'Who can open Children and youth').querySelector('li').textContent).toBe('Sam Example (you)In charge of Children and youth');
        for (const other of ['Maple Community Center', 'Fitness', 'Executive Director']) expect(el.shadowRoot.textContent).not.toContain(other);
    });

    test('a super admin has no such card', async () => {
        const { el } = await render('morgan');
        expect(el.shadowRoot.querySelector('[data-openers]')).toBeNull();
    });

    test('asked, it waits and the form is empty again; refused, the door says why and what was filled in stays', async () => {
        const { el } = await render('casey');
        const form = $(el, '[data-ask=place]');
        const ask = async (change) => {
            $(el, '[data-ask=place]').dispatchEvent(new CustomEvent('ask', { detail: { change } }));
            await settle();
        };
        await ask({ do: 'ask', want: 'letIn', part: 'fitness', user: 'lee', from: DAY, to: null });
        expect($(el, '[data-ask=place]')).toBe(form);
        expect(form.problem).toMatch(/Nothing was saved/);
        await ask({ do: 'ask', want: 'letIn', part: 'camp', user: 'lee', from: DAY, to: null });
        expect(text(el, '[data-said]')).toBe('Asked. It is under Waiting for a yes, and nothing opens until then.');
        expect($(el, '[data-ask=place]')).not.toBe(form);
        expect(el.shadowRoot.querySelectorAll('[data-request]')).toHaveLength(2);
    });
});

test('a page that can\'t be read says why, with Try again, and shows nothing it held', async () => {
    let fails = true;
    const kept = accessCenter(DAY, NOW);
    const own = previewCenter(kept.data, { me: 'morgan', users: kept.users, today: DAY, at: NOW, access: kept.access });
    const { el } = await render('morgan', { calls: { page: () => (fails ? Promise.reject(new Error('Not just now.')) : own.people.page()) } });
    expect(text(el, '[data-error]')).toBe('Not just now.');
    expect(cards(el)).toEqual([]);
    fails = false;
    await press(el, '[data-action=read]');
    expect($(el, '[data-error]')).toBeNull();
    expect(cards(el)).toHaveLength(9);
});
