// "Also works in another department" on its own, over what is held of a person's jobs (docs/engineering/access-one-person.md). Invented names only.
import { createElement } from 'lwc';
import KvellAlsoWorks from 'c/kvellAlsoWorks';
import { NOBODY_YET } from 'c/kvellPersonDesk';
import { smallCenter, MONDAY } from 'kvell-test/testCenters';
import { flush, resetPage, listen } from 'kvell-test/testSupport';

const ALL = [{ id: 'early', name: 'Early childhood' }, { id: 'camp', name: 'Camp' }, { id: 'pre', name: 'Preschool' }];
const data = (number = '7') => {
    const base = smallCenter();
    return { ...base, center: { ...base.center, timeZone: 'America/New_York' }, teachers: base.teachers.map((t) => (t.id === 't-ana' ? { ...t, employeeNumber: number } : t)), departments: { here: 'early', all: ALL } };
};
const job = (id, location, more = {}) => ({ id, location, by: 'Sam Example', at: '2027-03-08T15:00:00.000Z', number: '7', ...more });
const other = (teachers, more = {}) => ({ location: 'camp', reading: false, error: '', data: { teachers }, today: MONDAY, now: '', ...more });
const held = (more = {}) => ({ ...NOBODY_YET, job: 't-ana', jobs: [], ...more });

async function render(person = held(), records = data()) {
    const el = createElement('c-kvell-also-works', { is: KvellAlsoWorks });
    Object.assign(el, { data: records, today: MONDAY, teacherId: 't-ana', person });
    const asked = listen(el, 'personwork');
    document.body.appendChild(el);
    await flush();
    return { el, asked: () => asked.mock.calls.map((c) => c[0].detail) };
}
const $ = (el, selector) => el.shadowRoot.querySelector(selector);
const text = (el) => el.shadowRoot.textContent.replace(/\s+/g, ' ').trim();
const press = async (el, action) => {
    $(el, `[data-action="${action}"]`).click();
    await flush();
};
const choose = async (el, id) => {
    $(el, 'select').value = id;
    $(el, 'select').dispatchEvent(new CustomEvent('change'));
    await flush();
};
const picker = (el) => $(el, 'c-kvell-teacher-picker');

afterEach(() => resetPage());

describe('SHOW-851 finding their card in another department', () => {
    test('SHOW-851 opened, it asks for their jobs, and again when the records are new', async () => {
        const { el, asked } = await render(held({ jobs: null, reading: true }));
        expect(asked()).toEqual([{ do: 'jobs', job: 't-ana' }]);
        expect(text(el)).toBe('Loading…');
        el.data = data();
        expect(asked()).toHaveLength(2);
    });

    test('SHOW-851 the department first, of those opened and without a job of theirs, then everyone there who hasn\'t left, by name, with nobody pointed out', async () => {
        const { el, asked } = await render();
        expect([...$(el, 'select').querySelectorAll('option')].map((o) => o.textContent)).toEqual(['Choose a department', 'Camp', 'Preschool']);
        expect(picker(el)).toBeNull();
        await choose(el, 'camp');
        expect(asked().at(-1)).toEqual({ do: 'cards', job: 't-ana', location: 'camp' });
        const who = [
            { id: 'c1', name: 'Zoe Example' }, { id: 'c2', name: 'Ana Example' }, { id: 'c3', name: 'Bo Example', active: false }, { id: 'c4', name: 'Former teacher', erased: true },
            { id: 'c5', name: 'Cal Example', inactiveFrom: '2026-01-01' }, { id: 'c6', name: 'Dee Example', firstDay: '2027-06-01' }
        ];
        el.person = held({ other: other(who) });
        await flush();
        expect(picker(el).options).toEqual([{ id: 'c2', name: 'Ana Example' }, { id: 'c6', name: 'Dee Example' }, { id: 'c1', name: 'Zoe Example' }]);
        // Alike to the letter, and nothing is said of it nor chosen.
        expect([picker(el).chosen, $(el, '[data-action="see-both"]').disabled, picker(el).label]).toEqual(['', true, 'Person in Camp']);
        expect(text(el)).toBe('Only when both cards are the same person.DepartmentChoose a departmentCampPreschoolSee both cards');
        picker(el).dispatchEvent(new CustomEvent('pick', { detail: { id: 'c2' } }));
        await flush();
        await press(el, 'see-both');
        expect(asked().at(-1)).toEqual({ do: 'compare', job: 't-ana', other: 'c2' });
    });

    test('SHOW-851 what couldn\'t be read is said, and what is held of someone else is not', async () => {
        const { el } = await render(held({ error: 'No answer.' }));
        expect($(el, '[role="alert"]').textContent).toBe('No answer.');
        el.person = { ...held({ jobs: [job('t-ana', 'early'), job('c1', 'camp')] }), job: 't-ben' };
        await flush();
        expect(text(el)).toBe('');
    });
});

describe('SHOW-853 someone with a job elsewhere', () => {
    const two = [job('t-ana', 'early'), job('c1', 'camp', { number: '4471' })];

    test('SHOW-853 which department, since when and who joined them; the department taken is not offered again', async () => {
        const { el } = await render(held({ jobs: two }));
        expect($(el, '[data-also="c1"]').textContent).toBe('Also works in CampOne person since Mar 8, 2027. Joined by Sam Example.');
        expect([...$(el, 'select').querySelectorAll('option')].map((o) => o.value)).toEqual(['', 'pre']);
        el.person = held({ jobs: two.map((j) => ({ ...j, by: null })) });
        await flush();
        expect($(el, '[data-also="c1"]').textContent).toBe('Also works in CampOne person since Mar 8, 2027.');
    });

    test('SHOW-853 "They are two people" asks first, with what changes; Keep and Escape leave them; "Take apart" asks the door', async () => {
        const { el, asked } = await render(held({ jobs: two }));
        await press(el, 'two-people');
        expect($(el, '.kv-ask p').textContent).toBe('Are these two people? Early childhood and Camp no longer see “Not available” because of each other, on days since Mar 8 too. Time out stays where it was entered. Their ID number in Camp goes back to 4471, unless someone else has it by now.');
        expect(el.shadowRoot.activeElement.dataset.action).toBe('apart');
        expect($(el, 'select')).toBeNull();
        await press(el, 'keep');
        expect(el.shadowRoot.activeElement.dataset.action).toBe('two-people');
        await press(el, 'two-people');
        $(el, '.kv-ask').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        await flush();
        expect($(el, '.kv-ask')).toBeNull();
        await press(el, 'two-people');
        await press(el, 'apart');
        expect(asked().at(-1)).toEqual({ do: 'apart', job: 't-ana', isThere: expect.any(Function) });
    });

    test('SHOW-853 the ID number that goes back is this card\'s own when that is the one that was changed', async () => {
        const { el } = await render(held({ jobs: [job('t-ana', 'early', { number: '12' }), job('c1', 'camp', { number: '7' })] }));
        await press(el, 'two-people');
        expect($(el, '.kv-ask p').textContent).toContain('Their ID number in Early childhood goes back to 12, unless someone else has it by now.');
    });

    test('SHOW-853 of three jobs this card\'s is the one taken out, and the question says so', async () => {
        const { el } = await render(held({ jobs: [...two, job('p1', 'pre', { at: '2027-04-02T15:00:00.000Z' })] }));
        await press(el, 'two-people');
        expect($(el, '.kv-ask p').textContent).toMatch(/^Is the card in Early childhood someone else's\? Camp and Preschool stay one person\. Early childhood no longer sees “Not available” because of them, nor they because of Early childhood, on days since Mar 8 too\./);
    });

    test('SHOW-853 what the door answers is said in its words, and takes the focus', async () => {
        const { el } = await render(held({ jobs: two }));
        await press(el, 'two-people');
        el.person = held({ jobs: two, answer: { did: 'apart', ok: false, message: "This can't be taken apart here. Nothing was saved." } });
        await flush();
        expect([$(el, '[role="alert"]').textContent, $(el, '.kv-ask'), el.shadowRoot.activeElement]).toEqual(["This can't be taken apart here. Nothing was saved.", null, $(el, '[data-refused]')]);
        el.person = held({ answer: { did: 'apart', ok: true, said: 'Their mobile stays on both cards.' } });
        await flush();
        expect([$(el, '[role="status"]').textContent, el.shadowRoot.activeElement]).toEqual(['They are two people again. Their mobile stays on both cards.', $(el, '[data-status]')]);
    });

    // As for `said`, the words are the same however many jobs they had: this card's was taken out, and the others are one other person.
    test.each([
        ['one', { unsure: ['email'] }, 'Their email is the same on their cards. If it belongs to the other person, change it.'],
        ['two', { unsure: ['email', 'mobile'] }, 'Their email and mobile are the same on their cards. If one belongs to the other person, change it.'],
        ['three', { unsure: ['name', 'email', 'mobile'] }, 'Their name, email and mobile are the same on their cards. If one belongs to the other person, change it.'],
        ['one, after what it says', { said: 'Look at the name.', unsure: ['mobile'] }, 'Look at the name. Their mobile is the same on their cards too. If it belongs to the other person, change it.'],
        ['two, after what it says', { said: 'Look at the name.', unsure: ['email', 'mobile'] }, 'Look at the name. Their email and mobile are the same on their cards too. If one belongs to the other person, change it.']
    ])('SHOW-853 DATA-81 the details the door can\'t tell of are said to be the same on their cards, and no more: %s', async (_, answer, words) => {
        const { el } = await render(held({ answer: { did: 'apart', ok: true, ...answer } }));
        expect($(el, '[role="status"]').textContent).toBe(`They are two people again. ${words}`);
    });
});

describe('SHOW-852 back from the two cards', () => {
    test('SHOW-852 focus goes to "See both cards", not to the Department list above it', async () => {
        const { el } = await render();
        await choose(el, 'camp');
        el.person = held({ other: other([{ id: 'c1', name: 'Zoe Example' }]) });
        await flush();
        picker(el).dispatchEvent(new CustomEvent('pick', { detail: { id: 'c1' } }));
        await flush();
        el.focus();
        expect(el.shadowRoot.activeElement?.dataset.action).toBe('see-both');
    });
});
