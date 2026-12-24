import KvellPeopleErase from 'c/kvellPeopleErase';
import { settle, clearPage, mount, listen } from 'kvell-test/testSupport';

const render = (props = {}) => mount('c-kvell-people-erase', KvellPeopleErase, { today: '2026-12-22', ...props });
const $ = (el, s) => el.shadowRoot.querySelector(s);
const says = (el) => $(el, '[data-says]').textContent;
const type = async (el, field, value) => {
    $(el, `[data-field=${field}]`).value = value;
    $(el, `[data-field=${field}]`).dispatchEvent(new CustomEvent('input'));
    await settle();
};
const press = async (el) => {
    $(el, '[data-action=find]').click();
    await settle();
};
/** What the door said of the name, as the desk hands it on. */
const answer = async (el, found) => {
    el.found = { now: 'then', ...found };
    await settle();
};

afterEach(clearPage);

describe('finding someone to erase', () => {
    test('nothing is looked for without a name, nor twice at once; Enter looks too', async () => {
        const el = render();
        const find = listen(el, 'find');
        await press(el);
        await type(el, 'name', '  ');
        await press(el);
        expect(find).not.toHaveBeenCalled();
        await type(el, 'name', 'Ana Example');
        $(el, '[data-field=name]').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
        expect(find.mock.calls.map(([e]) => e.detail)).toEqual([{ name: 'Ana Example', number: null }]);
        el.finding = true;
        await settle();
        expect(says(el)).toBe('Looking…');
        await press(el);
        expect(find).toHaveBeenCalledTimes(1);
    });

    test('the ID number is asked for only where several have the name, and says no more than that it matches or doesn\'t', async () => {
        const el = render();
        const find = listen(el, 'find');
        await type(el, 'name', 'Ana Example');
        await press(el);
        await answer(el, { found: 'none' });
        expect(says(el)).toBe('Nobody has that whole name.');
        expect($(el, '[data-field=number]')).toBeNull();
        await answer(el, { found: 'several' });
        expect(says(el)).toContain('More than one person has that name. Type their ID number too.');
        await type(el, 'number', '99');
        expect(says(el)).toBe('');
        await press(el);
        expect(find.mock.calls.at(-1)[0].detail).toEqual({ name: 'Ana Example', number: '99' });
        await answer(el, { found: 'otherNumber' });
        expect(says(el)).toBe('Someone has that name, but not that ID number.');
        expect($(el, 'c-kvell-erase-person')).toBeNull();
        await type(el, 'name', 'Kim Example');
        expect($(el, '[data-field=number]')).toBeNull();
        await press(el);
        expect(find.mock.calls.at(-1)[0].detail).toEqual({ name: 'Kim Example', number: null });
    });

    test('nothing can be typed over someone while they are erased, so what the door says of it stays on screen', async () => {
        const el = render();
        await type(el, 'name', 'Ana Example');
        await press(el);
        await answer(el, { found: 'several' });
        await type(el, 'number', '7');
        await press(el);
        await answer(el, { found: 'one', id: 't1', name: 'Ana Example' });
        const locked = () => ['name', 'number'].map((field) => $(el, `[data-field=${field}]`).readOnly);
        expect(locked()).toEqual([false, false]);
        el.sending = true;
        await settle();
        expect(locked()).toEqual([true, true]);
        el.sending = false;
        await settle();
        expect(locked()).toEqual([false, false]);
    });

    test('one person found is handed to the warning, until another name is typed; a problem is said', async () => {
        const el = render();
        await type(el, 'name', 'ana example');
        await press(el);
        await answer(el, { found: 'one', id: 't1', name: 'Ana Example' });
        const person = $(el, 'c-kvell-erase-person');
        expect([person.teacherId, person.data.teachers[0].name, person.today]).toEqual(['t1', 'Ana Example', '2026-12-22']);
        await type(el, 'name', 'ana exampl');
        expect($(el, 'c-kvell-erase-person')).toBeNull();
        el.problem = 'Not now.';
        await settle();
        expect($(el, '[data-problem]').textContent).toBe('Not now.');
    });
});
