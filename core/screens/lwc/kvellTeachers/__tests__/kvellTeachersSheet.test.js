// Teachers, a teacher's card, their week and the usual-rooms board on a department's sheet (docs/protocol/kinds.md):
// the roles it offers, who is called in, and its words. Every name is invented.
import { createElement } from 'lwc';
import KvellTeachers from 'c/kvellTeachers';
import KvellTeacherWeek from 'c/kvellTeacherWeek';
import { sheetOf } from 'c/kvellKinds';
import { wordsFor } from 'c/kvellWords';
import { boardOf } from 'c/kvellPlacing';
import { smallCenter, MONDAY } from 'kvell-test/testCenters';
import { flush, mount, resetPage, withCard } from 'kvell-test/testSupport';
import { STRANGE, saidOn, leftOn } from '../../../../../scripts/lib/strangeSheet';

jest.mock('c/kvellKinds', () => {
    const kinds = jest.requireActual('c/kvellKinds');
    return { ...kinds, sheetOf: jest.fn(kinds.sheetOf) };
});
const { sheetOf: first } = jest.requireActual('c/kvellKinds');

const FIRST = '2027-01-04';

/** The small center under made-up names, with a substitute and an admin, and Ana qualified as lead. */
function center(words) {
    const base = smallCenter();
    return {
        ...base,
        words,
        ageGroups: base.ageGroups.map((g, i) => ({ ...g, name: `Glim ${i}` })),
        rooms: base.rooms.map((r, i) => ({ ...r, name: `Nook ${i}` })),
        teachers: [
            ...base.teachers.map((t) => (t.id === 't-ben' ? { ...t, qualifiedLead: true, employeeNumber: '12' } : { ...t, role: t.role === 'lead' ? 'assistant' : t.role, name: t.id === 't-cara' ? 'Cara Made' : t.name })),
            { id: 't-sam', name: 'Sam Example', role: 'substitute', active: true },
            { id: 't-ori', name: 'Ori Example', role: 'admin', active: true }
        ]
    };
}

let el;
async function render(words, from = '') {
    el = createElement('c-kvell-teachers', { is: KvellTeachers });
    el.data = center(words);
    el.today = MONDAY;
    el.from = from;
    document.body.appendChild(el);
    await flush();
    return el;
}
const $ = (s) => withCard(el).$(s);
const $$ = (s) => withCard(el).$$(s);
const groups = () => $$('.group').map((g) => [g.dataset.group, g.querySelector('h3').textContent.replace(/\s+/g, ' ').trim()]);
const factsOf = (id) => $(`.kv-row[data-id="${id}"] .kv-row-what span`).textContent;
async function press(s) {
    $(s).click();
    await flush();
}
const roleChoices = () => $$('[data-field="role"] option').map((o) => o.textContent);

afterEach(() => {
    resetPage();
    sheetOf.mockImplementation(first);
});

describe('KIND-3 on the first sheet they read as they did before there were sheets', () => {
    test('KIND-3 the list\'s groups and lines, and the new school year\'s two sentences', async () => {
        await render({}, FIRST);
        expect(groups().map(([key]) => key)).toEqual(['placed', 'unplaced', 'substitutes', 'admins']);
        expect(groups().map(([, title]) => title.replace(/[ ·]*\d+$/, ''))).toEqual(['Placed in rooms', 'Not placed in rooms', 'Substitutes', 'Admins']);
        expect(factsOf('t-ben')).toBe('Nook 0 · Assistant, qualified as lead');
        expect($('[data-new-year]').textContent).toBe("For the new school year, from Mon, Jan 4, 2027: teachers show as they will be then, and a change to a usual schedule starts that day. Today's coverage stays as it is.");
        await press('.kv-row[data-id="t-ben"]');
        expect($('[id^="active-hint"]').textContent).toBe("Unticked, nothing changes until Mon, Jan 4, 2027, the new school year's first day: their usual schedule ends the day before and they are inactive from then. Past days are kept.");
    });

    test('KIND-3 the card\'s roles, its "Qualified as lead" and an ID number emptied', async () => {
        await render({});
        await press('.kv-row[data-id="t-ben"]');
        await press('[data-fold="role"]');
        expect(roleChoices()).toEqual(['Lead', 'Assistant', 'Float', 'Substitute', 'Admin']);
        expect($('[data-field="qualifiedLead"]').parentNode.textContent.trim()).toBe('Qualified as lead');
        const number = $('[data-field="employeeNumber"]');
        number.value = ' ';
        number.dispatchEvent(new CustomEvent('change'));
        await flush();
        expect(number.closest('label').querySelector('.kv-error').textContent).toBe('Every teacher needs an ID number.');
    });

    test('KIND-3 the line under a name on their week', async () => {
        expect(await weekKind({})).toBe('Assistant · qualified as lead');
    });

    test('KIND-3 the board\'s roles', () => {
        expect([...boardOf(center({}), MONDAY).cards.values()].map((c) => c.role).sort()).toEqual(['Admin', 'Assistant', 'Assistant', 'Assistant', 'Float', 'Substitute']);
    });
});

/** The line under a name on their week: the role, and "qualified as lead" where there is one. */
async function weekKind(words) {
    const week = mount('c-kvell-teacher-week', KvellTeacherWeek, { data: center(words), today: MONDAY, teacherId: 't-ben' });
    await flush();
    return week.barSaid.kind;
}

describe('KIND-12 Teachers on another sheet', () => {
    beforeEach(() => sheetOf.mockReturnValue(STRANGE));

    test('KIND-12 KIND-6 only those called in on the sheet are grouped apart; its words head the list', async () => {
        await render(wordsFor({}, STRANGE), FIRST);
        expect(groups().map(([key, title]) => [key, title.replace(/[ ·]*\d+$/, '')])).toEqual([['placed', 'Placed in plims'], ['unplaced', 'Not placed in plims'], ['substitutes', 'Spare zorps']]);
        expect($$('.group[data-group="unplaced"] .kv-row b').map((b) => b.textContent)).toContain('Ori Example');
        // A role the sheet hasn't keeps Kvell's word, and no "qualified as lead" is said where there is none.
        expect(factsOf('t-ben')).toBe('Nook 0 · Under-zorp');
        expect($('[data-new-year]').textContent).toBe("For the new year, from Mon, Jan 4, 2027: zorpim show as they will be then, and a change to a wonted twirl starts that day. Today's coverage stays as it is.");
        await press('.kv-row[data-id="t-ben"]');
        expect($('[id^="active-hint"]').textContent).toBe("Unticked, nothing changes until Mon, Jan 4, 2027, the new year's first day: their wonted twirl ends the day before and they are inactive from then. Past days are kept.");
    });

    test('KIND-11 KIND-12 a sheet that calls in another role groups that one apart', async () => {
        const sheet = { ...STRANGE, roles: STRANGE.roles.map((r) => ({ ...r, calledIn: r.value === 'float' })) };
        sheetOf.mockReturnValue(sheet);
        await render(wordsFor({}, sheet));
        expect(groups().map(([key]) => key)).toEqual(['placed', 'unplaced', 'floats']);
    });

    test('KIND-12 a teacher\'s week says nothing of "qualified as lead" where there is none', async () => {
        expect(await weekKind(wordsFor({}, STRANGE))).toBe('Under-zorp');
    });

    test('KIND-12 the card offers the sheet\'s roles, has no "Qualified as lead", and a new one is an assistant', async () => {
        await render(wordsFor({}, STRANGE));
        await press('.kv-row[data-id="t-ben"]');
        await press('[data-fold="role"]');
        expect(roleChoices()).toEqual(['Under-zorp', 'Drifter', 'Spare zorp']);
        expect($('[data-field="qualifiedLead"]')).toBeNull();
        const number = $('[data-field="employeeNumber"]');
        number.value = ' ';
        number.dispatchEvent(new CustomEvent('change'));
        await flush();
        expect(number.closest('label').querySelector('.kv-error').textContent).toBe('Every zorp needs an ID number.');
        await press('.kv-row[data-id="t-sam"]');
        expect(leftOn(saidOn(el))).toEqual([]);
        el.barAction('add');
        await flush();
        expect($('[data-field="role"]').value).toBe('assistant');
    });

    test('KIND-12 a stored role the sheet lacks is still listed on the card, and stays chosen', async () => {
        await render(wordsFor({}, STRANGE));
        await press('.kv-row[data-id="t-ori"]');
        await press('[data-fold="role"]');
        expect(roleChoices()).toEqual(['Admin', 'Under-zorp', 'Drifter', 'Spare zorp']);
        expect($('[data-field="role"]').value).toBe('admin');
    });

    test('KIND-12 a new teacher on a sheet with no assistant has its first role', async () => {
        const sheet = { ...STRANGE, roles: STRANGE.roles.filter((r) => r.value !== 'assistant') };
        sheetOf.mockReturnValue(sheet);
        await render(wordsFor({}, sheet));
        el.barAction('add');
        await flush();
        expect($('[data-field="role"]').value).toBe('float');
        expect(roleChoices()).toEqual(['Drifter', 'Spare zorp']);
    });
});
