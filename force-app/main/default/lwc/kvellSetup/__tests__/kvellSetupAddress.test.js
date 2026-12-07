import { createElement } from 'lwc';
import KvellSetup from 'c/kvellSetup';
import { toRecordFields, toCenterData } from 'c/kvellRecords';
import { forgetKept } from 'c/kvellDraft';
import { forgetOrphans } from 'c/kvellAutosave';
import { smallCenter, MONDAY } from '../../../../../../preview/testCenters';

// Every name and address here is invented.
function center(extra = {}) {
    const data = smallCenter();
    data.center = { ...data.center, id: 'ctr', name: 'Maple Street', timeZone: 'America/New_York', absenceReasons: [], specialDays: [], ...extra };
    return data;
}

function render(data = center()) {
    const el = createElement('c-kvell-setup', { is: KvellSetup });
    el.data = data;
    el.today = MONDAY;
    document.body.appendChild(el);
    return el;
}

const flush = () => Promise.resolve();
const $ = (el, selector) => el.shadowRoot.querySelector(selector);
const saves = (el) => {
    const handler = jest.fn();
    el.addEventListener('save', handler);
    return () => handler.mock.calls.map((c) => c[0].detail.change);
};
async function type(el, value) {
    const input = $(el, 'input[data-field="kvellEmail"]');
    input.value = value;
    input.dispatchEvent(new CustomEvent('input'));
    await flush();
}
/** The texts a field's aria-describedby points at, in order (ids are made unique when rendered). */
const described = (el, input) => (input.getAttribute('aria-describedby') ?? '').split(' ').filter(Boolean).map((id) => $(el, `[id="${id}"]`).textContent);
/** The box left: its change is finished and saved when it can be (SHOW-134). */
async function save(el) {
    $(el, 'input[data-field="kvellEmail"]').dispatchEvent(new CustomEvent('change'));
    await flush();
}

afterEach(() => {
    while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
    forgetKept();
    forgetOrphans();
});

describe('ACCESS-36 Kvell\'s email address is kept on the center, typed in Setup', () => {
    test('ACCESS-36 a plain field in The center, labelled, reading "Not set up yet." with help on what it is for and no Salesforce steps (D101), saved with the center and counted saved once the records hold it', async () => {
        const data = center();
        data.words = { teacher: 'educator' };
        const el = render(data);
        const sent = saves(el);
        const input = $(el, 'input[data-field="kvellEmail"]');
        expect(input.closest('.kv-field').querySelector('label').textContent).toBe("Kvell's email address");
        expect([input.placeholder, input.value]).toEqual(['Not set up yet.', '']);
        expect(described(el, input)).toEqual(["Where admins will forward an educator's email so it arrives on Time off as a request."]);
        expect(el.shadowRoot.textContent).not.toMatch(/Email Services|Kvell_Requests|apex\.salesforce\.com/);
        expect(input.getAttribute('aria-required')).toBeNull();
        await type(el, '  kvell@requests.example.invalid ');
        await save(el);
        expect(sent()[0].record).toMatchObject({ id: 'ctr', kvellEmail: 'kvell@requests.example.invalid' });
        el.data = center({ kvellEmail: 'kvell@requests.example.invalid' });
        el.saved = { token: sent()[0].token, ok: true };
        await flush();
        expect($(el, '.kv-status').textContent).toBe('Saved.');
        expect($(el, 'input[data-field="kvellEmail"]').value).toBe('kvell@requests.example.invalid');
        expect(described(el, $(el, 'input[data-field="kvellEmail"]'))[0]).toMatch(/^Where admins forward an? /);
    });

    test('ACCESS-36 something that isn\'t an address is refused in words, tied to the field; clearing a saved one sends it blank', async () => {
        const el = render(center({ kvellEmail: 'kvell@requests.example.invalid' }));
        const sent = saves(el);
        await type(el, 'kvell at requests');
        await save(el);
        expect(sent()).toEqual([]);
        const input = $(el, 'input[data-field="kvellEmail"]');
        expect([input.getAttribute('aria-invalid'), described(el, input)[1]]).toEqual([
            'true', "That email address doesn't look right: it needs an @ and a domain, like name@example.org."
        ]);
        // The same shape a teacher's address must have (TEACH-6): no doubled dots, a top-level domain of letters.
        for (const shapeless of ['kvell..requests@example.org', 'kvell@requests.example.1']) {
            await type(el, shapeless);
            await save(el);
            expect(described(el, $(el, 'input[data-field="kvellEmail"]'))[1]).toBe("That email address doesn't look right: it needs an @ and a domain, like name@example.org.");
        }
        await type(el, `${'k'.repeat(250)}@a.invalid`);
        await save(el);
        expect(described(el, $(el, 'input[data-field="kvellEmail"]'))[1]).toBe('Keep the email address to 255 characters.');
        await type(el, '');
        expect(described(el, $(el, 'input[data-field="kvellEmail"]'))).toHaveLength(1);
        await save(el);
        expect(sent()[0].record.kvellEmail).toBe('');
    });

    test('ACCESS-36 an address already held is left alone, so one saved under an older check never blocks the center', async () => {
        const el = render(center({ kvellEmail: 'kvell@requests.example.org.' }));
        const sent = saves(el);
        const name = $(el, 'input[data-field="name"]');
        name.value = 'Maple Street East';
        name.dispatchEvent(new CustomEvent('input'));
        name.dispatchEvent(new CustomEvent('change'));
        await flush();
        expect(sent().map((c) => c.record?.name)).toEqual(['Maple Street East']);
        // Changed to something that isn't an address, it is refused as before.
        await type(el, 'kvell at requests');
        await save(el);
        expect(sent()).toHaveLength(1);
    });

    test('ACCESS-36 it is read from and written to the center\'s Kvell_Email__c, a blank one clearing it', () => {
        expect(toCenterData({ centers: [{ Id: 'c1', Kvell_Email__c: 'kvell@requests.example.invalid' }] }).center.kvellEmail).toBe('kvell@requests.example.invalid');
        expect(toRecordFields('center', { id: 'c1', kvellEmail: 'kvell@requests.example.invalid' }).fields).toEqual({ Id: 'c1', Kvell_Email__c: 'kvell@requests.example.invalid' });
        expect(toRecordFields('center', { id: 'c1', kvellEmail: '' }).fields).toEqual({ Id: 'c1', Kvell_Email__c: null });
        expect(toRecordFields('message', { id: 'm1', editedBy: 'u1' }).fields).toEqual({ Id: 'm1', Edited_By__c: 'u1' });
    });
});
