import KvellPeopleAsk from 'c/kvellPeopleAsk';
import { settle, clearPage, mount, listen } from 'kvell-test/testSupport';

const CHOICES = [{ id: 'lee', name: 'Lee Example', standing: 'user' }, { id: 'riley', name: 'Riley Example', standing: 'new' }, { id: 'sam', name: 'Sam Example', standing: 'removed' }];
const PLACES = [{ id: 'camp', name: 'Camp', positions: [{ id: 'p1', label: 'In charge of Camp' }] }, { id: 'swim', name: 'Swim', positions: [] }];

const render = (props = {}) => mount('c-kvell-people-ask', KvellPeopleAsk, { choices: CHOICES, already: CHOICES.slice(0, 1), places: PLACES.slice(0, 1), today: '2026-12-22', askLabel: 'Ask a super admin', ...props });
const $ = (el, s) => el.shadowRoot.querySelector(s);
const pick = async (el, field, id) => {
    $(el, `[data-field=${field}]`).dispatchEvent(new CustomEvent('pick', { detail: { id } }));
    await settle();
};
const choose = async (el, name, value) => {
    $(el, `input[name=${name}][value=${value}]`).click();
    await settle();
};
const focused = (el) => el.shadowRoot.activeElement;
const date = async (el, field, value) => {
    const box = $(el, `[data-field=${field}]`);
    box.value = value;
    box.dispatchEvent(new CustomEvent('change'));
    await settle();
};
const press = async (el, action = 'ask') => {
    $(el, `[data-action=${action}]`).click();
    await settle();
    await new Promise((r) => requestAnimationFrame(r));
};

afterEach(clearPage);

describe('asking for someone to get in', () => {
    test('says what is missing, beside each, and asks nothing', async () => {
        const el = render();
        const asked = listen(el, 'ask');
        await date(el, 'from', '');
        await press(el);
        expect(asked).not.toHaveBeenCalled();
        expect($(el, '[data-field=user]').error).toBe('Choose someone from the list.');
        expect($(el, '.kv-error').textContent).toBe('Choose what they get.');
        for (const x of [$(el, 'input[name=gets]'), $(el, 'input[name=gets]').closest('fieldset')]) expect(x.getAttribute('aria-describedby')).toBe($(el, '.kv-error').id);
        expect($(el, '[data-field=from]').error).toBe('Choose the first day.');
    });

    test('what each choice opens is said beside them', () => {
        expect($(render(), '[data-opens]').textContent).toBe('Both can open Camp and plan in it. Someone in charge can also ask for others to get in.');
    });

    test('a last day before the first is said beside it, and asks nothing', async () => {
        const el = render();
        const asked = listen(el, 'ask');
        await pick(el, 'user', 'lee');
        await choose(el, 'gets', 'letIn');
        await date(el, 'from', '2026-12-24');
        await date(el, 'to', '2026-12-01');
        await press(el);
        expect(asked).not.toHaveBeenCalled();
        expect($(el, '[data-field=to]').error).toBe('The last day is before the first day.');
        await date(el, 'from', '2026-11-30');
        expect($(el, '[data-field=to]').error).toBeUndefined();
        await press(el);
        expect(asked).toHaveBeenCalledTimes(1);
    });

    test('its calendars say which day they choose', () => {
        const el = render();
        expect(['from', 'to'].map((f) => $(el, `[data-field=${f}]`).calendarName)).toEqual(['the first day', 'the last day']);
    });

    test('what was filled in can be taken and given to another', async () => {
        const el = render();
        await pick(el, 'user', 'riley');
        await choose(el, 'who', 'new');
        await choose(el, 'gets', 'letIn');
        await date(el, 'from', '2027-01-04');
        const { answers } = el;
        const again = render({ answers });
        expect(again.answers).toEqual(answers);
        const asked = listen(again, 'ask');
        await press(again);
        expect(asked.mock.calls[0][0].detail.change).toMatchObject({ user: 'riley', sameAs: null, want: 'letIn', from: '2027-01-04' });
    });

    test('someone here, in charge of the department, from the center\'s today with no end', async () => {
        const el = render();
        const asked = listen(el, 'ask');
        await pick(el, 'user', 'lee');
        await choose(el, 'gets', 'p1');
        await press(el);
        expect(asked.mock.calls[0][0].detail.change).toEqual({ do: 'ask', want: 'hold', position: 'p1', user: 'lee', from: '2026-12-22', to: null });
    });

    test('someone new is never guessed about: new, or whose other sign-in it is, is said first', async () => {
        const el = render();
        const asked = listen(el, 'ask');
        await pick(el, 'user', 'riley');
        await choose(el, 'gets', 'letIn');
        await date(el, 'to', '2027-06-30');
        await press(el);
        expect(asked).not.toHaveBeenCalled();
        expect(el.shadowRoot.textContent).toContain('Choose whether this is someone new or someone already here.');
        // Tied to its choices, so it is said where focus lands.
        const first = $(el, 'input[name=who]');
        expect([focused(el), first.getAttribute('aria-invalid')]).toEqual([first, 'true']);
        for (const x of [first, first.closest('fieldset')]) expect(x.getAttribute('aria-describedby')).toBe($(el, '.kv-error').id);
        await choose(el, 'who', 'new');
        await press(el);
        expect(asked.mock.calls[0][0].detail.change).toEqual({ do: 'ask', want: 'letIn', part: 'camp', user: 'riley', sameAs: null, from: '2026-12-22', to: '2027-06-30' });
        await choose(el, 'who', 'same');
        await press(el);
        expect($(el, '[data-field=sameAs]').error).toBe('Choose who they are from the list.');
        await pick(el, 'sameAs', 'lee');
        await press(el);
        expect(asked.mock.calls[1][0].detail.change).toMatchObject({ user: 'riley', sameAs: 'lee' });
    });

    test('another person chosen forgets who the last one was said to be; someone removed says so', async () => {
        const el = render();
        await pick(el, 'user', 'riley');
        await choose(el, 'who', 'same');
        $(el, '[data-field=user]').dispatchEvent(new CustomEvent('type', { detail: { search: 'Sam', id: '' } }));
        await settle();
        expect($(el, 'input[name=who]')).toBeNull();
        await pick(el, 'user', 'sam');
        expect(el.shadowRoot.textContent).toContain('They were removed before.');
        await pick(el, 'user', 'riley');
        expect($(el, 'input[name=who][value=same]').checked).toBe(false);
    });

    test('with several departments, one is chosen; a position of the last one isn\'t kept', async () => {
        const el = render({ places: PLACES });
        await choose(el, 'gets', 'p1');
        const box = $(el, 'select');
        box.value = 'swim';
        box.dispatchEvent(new CustomEvent('change'));
        await settle();
        expect($(el, 'input[name=gets][value=p1]')).toBeNull();
        expect($(el, 'input[name=gets][value=letIn]').checked).toBe(false);
        expect(el.shadowRoot.textContent).toContain('It has no position to be in charge of it.');
        const asked = listen(el, 'ask');
        await pick(el, 'user', 'lee');
        await choose(el, 'gets', 'letIn');
        await press(el);
        expect(asked.mock.calls[0][0].detail.change).toMatchObject({ want: 'letIn', part: 'swim' });
    });

    test('for a super admin, only who; what the door said is shown, and what was filled in stays', async () => {
        const el = render({ forSuper: true, canCancel: true });
        const asked = listen(el, 'ask');
        const cancelled = listen(el, 'cancel');
        expect($(el, '[data-field=from]')).toBeNull();
        await pick(el, 'user', 'lee');
        await press(el);
        expect(asked.mock.calls[0][0].detail.change).toEqual({ do: 'ask', want: 'super', user: 'lee' });
        el.problem = 'That is asked for already. Nothing was saved.';
        await settle();
        expect($(el, '[role=alert]').textContent).toBe('That is asked for already. Nothing was saved.');
        expect($(el, '[data-field=user]').chosen).toBe('lee');
        el.sending = true;
        await settle();
        expect($(el, '[data-action=ask]').getAttribute('aria-disabled')).toBe('true');
        expect($(el, '[data-action=ask]').disabled).toBe(false); // turned off, it would drop focus
        await press(el);
        await press(el, 'cancel');
        expect([asked.mock.calls.length, cancelled.mock.calls.length]).toEqual([1, 0]);
        el.sending = false;
        await settle();
        await press(el, 'cancel');
        expect(cancelled).toHaveBeenCalledTimes(1);
    });
});
