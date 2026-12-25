// The card where someone may work in several departments (D320): their first and last day, and the way to their other card. Invented names only.
import { createElement } from 'lwc';
import KvellTeacherCard from 'c/kvellTeacherCard';
import { NOBODY_YET } from 'c/kvellPersonDesk';
import { smallCenter, MONDAY } from 'kvell-test/testCenters';
import { flush, resetPage, listen, changes } from 'kvell-test/testSupport';

const DEPARTMENTS = { here: 'early', all: [{ id: 'early', name: 'Early childhood' }, { id: 'camp', name: 'Camp' }] };
const SEVERAL = { departments: DEPARTMENTS, severalDepartments: true };
const center = (more = {}, teacher = {}) => {
    const base = smallCenter();
    return { ...base, teachers: base.teachers.map((t) => (t.id === 't-ana' ? { ...t, ...teacher } : t)), ...more };
};
async function render(data, more = {}) {
    const el = createElement('c-kvell-teacher-card', { is: KvellTeacherCard });
    Object.assign(el, { data, today: MONDAY, focusBack: () => null, ...more });
    const save = listen(el, 'save');
    document.body.appendChild(el);
    el.open('t-ana');
    await flush();
    return { el, save };
}
const $ = (el, selector) => el.shadowRoot.querySelector(selector);
const heads = (el) => [...el.shadowRoot.querySelectorAll('.kv-fold-head')].map((h) => h.textContent);
/** A date typed and left, as the date field gives it. */
async function write(el, field, value) {
    const box = $(el, `[data-field="${field}"]`);
    box.value = value;
    box.dispatchEvent(new CustomEvent('change'));
    await flush();
}

afterEach(() => resetPage());

describe('SHOW-850 where it is there', () => {
    test('SHOW-850 anywhere else the card is as it was', async () => {
        const { el } = await render(center(), { person: NOBODY_YET, compares: true });
        expect([heads(el), $(el, '[data-field="firstDay"]'), $(el, '[data-field="lastDay"]')]).toEqual([['Week', 'Schedule', 'Contact', 'Role'], null, null]);
    });

    test('SHOW-850 SHOW-854 where the center has several departments and only one opens, the two days are there and nothing of another card', async () => {
        const { el } = await render(center({ severalDepartments: true }), { person: NOBODY_YET, compares: true });
        expect([heads(el), Boolean($(el, '[data-field="firstDay"]')), Boolean($(el, '[data-field="lastDay"]'))]).toEqual([['Week', 'Schedule', 'Contact', 'Role'], true, true]);
    });

    test('SHOW-851 the section is after Role, folded, asks nothing until opened, is never printed, and isn\'t on a card whose page can\'t compare two', async () => {
        const { el } = await render(center(SEVERAL), { person: NOBODY_YET, compares: true });
        const asked = listen(el, 'personwork');
        expect(heads(el)).toEqual(['Week', 'Schedule', 'Contact', 'Role', 'Also works in another department']);
        const section = $(el, '[data-fold-section="also"]');
        expect([section.classList.contains('kv-screen-only'), section.querySelector('.kv-fold-body').hidden, $(el, 'c-kvell-also-works')]).toEqual([true, true, null]);
        expect(asked).not.toHaveBeenCalled();
        $(el, '[data-fold="also"]').click();
        await flush();
        expect([section.querySelector('.kv-fold-body').hidden, asked.mock.calls.map((c) => c[0].detail)]).toEqual([false, [{ do: 'jobs', job: 't-ana' }]]);

        const elsewhere = await render(center(SEVERAL), { person: NOBODY_YET });
        expect(heads(elsewhere.el)).not.toContain('Also works in another department');
    });

    test('SHOW-851 a teacher being added has none yet, but has a first and a last day', async () => {
        const { el } = await render(center(SEVERAL), { person: NOBODY_YET, compares: true });
        el.add();
        await flush();
        expect([heads(el).includes('Also works in another department'), Boolean($(el, '[data-field="firstDay"]'))]).toEqual([false, true]);
    });
});

describe('SHOW-854 first and last day', () => {
    test('SHOW-854 each is read as held, the last day the day before the one they are inactive from', async () => {
        const { el } = await render(center(SEVERAL, { firstDay: '2026-09-01', inactiveFrom: '2027-06-19' }));
        expect([$(el, '[data-field="firstDay"]').value, $(el, '[data-field="lastDay"]').value]).toEqual(['2026-09-01', '2027-06-18']);
    });

    test('SHOW-854 each is written only when changed; a last day leaves Active and their usual week as they are', async () => {
        const { el, save } = await render(center(SEVERAL));
        await write(el, 'lastDay', '2027-06-18');
        const [change] = changes(save);
        expect(change).toMatchObject({ type: 'saveRecord', kind: 'teacher', record: { id: 't-ana', active: true, inactiveFrom: '2027-06-19' } });
        expect(change.record).not.toHaveProperty('firstDay');
    });

    test('SHOW-854 a first day is written, or taken away', async () => {
        const { el, save } = await render(center(SEVERAL, { firstDay: '2026-09-01' }));
        await write(el, 'firstDay', '');
        expect(changes(save)[0].record).toMatchObject({ firstDay: null });
        expect(changes(save)[0].record).not.toHaveProperty('inactiveFrom');
    });

    test('SHOW-854 what isn\'t a date, and a last day before the first, are refused under the box and not sent', async () => {
        const { el, save } = await render(center(SEVERAL, { firstDay: '2026-09-01' }));
        await write(el, 'lastDay', 'soon');
        expect($(el, '[data-field="lastDay"]').error).toBe('Write a date, such as Sep 1, or leave it blank.');
        await write(el, 'lastDay', '2026-08-31');
        expect($(el, '[data-field="lastDay"]').error).toBe('The first day must be on or before the last day.');
        expect(save).not.toHaveBeenCalled();
    });

    test('SHOW-854 the same day is both their first and last', async () => {
        const { el, save } = await render(center(SEVERAL, { firstDay: '2027-01-04' }));
        await write(el, 'lastDay', '2027-01-04');
        expect(changes(save)[0].record).toMatchObject({ inactiveFrom: '2027-01-05' });
    });
});

describe('SHOW-854 the open card after a save, whose records come while it still waits', () => {
    /** The records as the save left them, then its answer, in the order the page hears them. */
    async function answered(el, save, teacher) {
        el.data = center(SEVERAL, teacher);
        el.saved = { token: changes(save).at(-1).token, ok: true, error: null };
        await flush();
    }
    const tick = async (el, on) => {
        const box = $(el, '[data-field="active"]');
        box.checked = on;
        box.dispatchEvent(new CustomEvent('change'));
        await flush();
    };

    test('SHOW-854 Active ticked again takes the last day away, and the same day typed again is sent', async () => {
        const { el, save } = await render(center(SEVERAL, { inactiveFrom: '2027-06-19' }));
        await tick(el, false);
        await answered(el, save, { active: false, inactiveFrom: '2027-06-19' });
        await tick(el, true);
        await answered(el, save, {});
        expect($(el, '[data-field="lastDay"]').value).toBe('');
        await write(el, 'lastDay', '2027-06-18');
        expect(changes(save).at(-1).record).toMatchObject({ inactiveFrom: '2027-06-19' });
        await answered(el, save, { inactiveFrom: '2027-06-19' });
        await write(el, 'firstDay', '2027-01-04');
        expect(changes(save).at(-1).record).toMatchObject({ firstDay: '2027-01-04' });
    });

    test('SHOW-854 a last day already past leaves Active unticked', async () => {
        const { el, save } = await render(center(SEVERAL));
        await write(el, 'lastDay', '2026-12-04');
        await answered(el, save, { inactiveFrom: '2026-12-05' });
        expect($(el, '[data-field="active"]').checked).toBe(false);
    });

    test.each([['while another is open', true], ['once theirs is open again', false]])('SHOW-854 a last day already past, another teacher opened and theirs again before the answer: Active is unticked, its records read %s', async (_, isAway) => {
        const { el, save } = await render(center(SEVERAL));
        await write(el, 'lastDay', '2026-12-04');
        const { token } = changes(save).at(-1);
        const read = () => (el.data = center(SEVERAL, { inactiveFrom: '2026-12-05' }));
        el.open('t-ben');
        await flush();
        if (isAway) read();
        await flush();
        el.open('t-ana');
        await flush();
        if (!isAway) read();
        el.saved = { token, ok: true, error: null };
        await flush();
        expect([$(el, '[data-field="active"]').checked, $(el, '[data-field="lastDay"]').value]).toEqual([false, '2026-12-04']);
    });

    test('SHOW-854 a card closed while its save waited leaves nothing for the next: a day saved there stays, though its records weren\'t read again', async () => {
        const { el, save } = await render(center(SEVERAL));
        await write(el, 'lastDay', '2027-06-18');
        const { token } = changes(save).at(-1);
        el.data = center(SEVERAL, { inactiveFrom: '2027-06-19' });
        el.open('t-ben');
        await flush();
        el.saved = { token, ok: true, error: null };
        await flush();
        await write(el, 'lastDay', '2027-05-01');
        el.saved = { token: changes(save).at(-1).token, ok: true, error: null };
        await flush();
        expect($(el, '[data-field="lastDay"]').value).toBe('2027-05-01');
    });

    test('SHOW-854 nor does a teacher added', async () => {
        const { el, save } = await render(center(SEVERAL));
        el.add();
        await flush();
        const name = $(el, '[data-field="name"]');
        name.value = 'Ada Example';
        name.dispatchEvent(new CustomEvent('input'));
        $(el, '[data-action="create"]').click();
        await flush();
        const added = changes(save).at(-1);
        expect(added.record).toMatchObject({ name: 'Ada Example' });
        const data = center(SEVERAL);
        el.data = { ...data, teachers: [...data.teachers, { id: 't-ada', name: 'Ada Example', role: 'lead', active: true }] };
        el.saved = { token: added.token, ok: true, error: null, id: 't-ada' };
        await flush();
        await write(el, 'lastDay', '2027-05-01');
        const day = changes(save).at(-1);
        expect(day.record).toMatchObject({ id: 't-ada', inactiveFrom: '2027-05-02' });
        el.saved = { token: day.token, ok: true, error: null };
        await flush();
        expect($(el, '[data-field="lastDay"]').value).toBe('2027-05-01');
    });

    test('SHOW-854 what was typed while it waited stays', async () => {
        const { el, save } = await render(center(SEVERAL));
        await write(el, 'lastDay', '2027-06-18');
        await write(el, 'firstDay', '2027-01-04');
        await answered(el, save, { inactiveFrom: '2027-06-19' });
        expect([$(el, '[data-field="firstDay"]').value, changes(save).at(-1).record.firstDay]).toEqual(['2027-01-04', '2027-01-04']);
    });
});

describe('DATA-82 erasing them', () => {
    test('TEACH-669 DATA-82 on a card from any screen, their jobs elsewhere are asked for, named, and sent with the erasure', async () => {
        const jobs = [{ id: 't-ana', location: 'early' }, { id: 'c-ana', location: 'camp' }].map((j) => ({ ...j, by: null, at: '2026-12-01T15:00:00.000Z', number: '' }));
        const none = { requests: [], meetings: [], dayChanges: [], usualBlocks: [], covers: [], canErase: true };
        const { el, save } = await render(center({ ...SEVERAL, ...none }, { active: false }), { person: NOBODY_YET });
        const asked = listen(el, 'personwork');
        $(el, '[data-fold="erase"]').click();
        await flush();
        const section = $(el, 'c-kvell-erase-person');
        $(section, '[data-action="erase"]').click();
        expect(asked.mock.calls.map((c) => c[0].detail)).toEqual([{ do: 'jobs', job: 't-ana' }]);
        el.person = { ...NOBODY_YET, job: 't-ana', jobs };
        await flush();
        expect($(section, '[data-part="elsewhere"]').textContent).toBe('They also work in Camp. Erasing takes their details away there too.');
        const name = $(section, '[data-field="erase-name"]');
        name.value = 'Ana Example';
        name.dispatchEvent(new CustomEvent('input'));
        await flush();
        $(section, '[data-action="erase-yes"]').click();
        expect(changes(save)).toEqual([expect.objectContaining({ type: 'erase', teacherId: 't-ana', jobs: ['t-ana', 'c-ana'] })]);
    });
});

describe('DATA-72 the ID number of someone with several jobs', () => {
    test('DATA-72 where it can\'t be changed here, the door\'s words are under its box, with no reason', async () => {
        const { el, save } = await render(center(SEVERAL));
        const number = $(el, '[data-field="employeeNumber"]');
        number.value = '12';
        number.dispatchEvent(new CustomEvent('change'));
        await flush();
        el.saved = { token: changes(save).at(-1).token, ok: false, error: "This ID number can't be changed here. Nothing was saved." };
        await flush();
        expect(number.closest('label').querySelector('.kv-error').textContent).toBe("This ID number can't be changed here. Nothing was saved.");
    });
});
