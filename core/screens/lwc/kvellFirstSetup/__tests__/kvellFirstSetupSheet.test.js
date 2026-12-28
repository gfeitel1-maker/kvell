// The first setup on a department's sheet (docs/protocol/kinds.md), with a made-up one: its words, its roles, who is
// called in and its steps. The other tests of the first setup are all on the first sheet.
import KvellFirstSetup from 'c/kvellFirstSetup';
import { forgetHeldImports } from 'c/kvellImport';
import { sheetOf } from 'c/kvellKinds';
import { wordsFor } from 'c/kvellWords';
import { MONDAY } from 'kvell-test/testCenters';
import { flush, mount, clearPage, listen } from 'kvell-test/testSupport';
import { cardsOf, needsWeek } from '../setupCards';
import { STRANGE, saidOn, leftOn } from '../../../../../scripts/lib/strangeSheet';

jest.mock('c/kvellKinds', () => {
    const kinds = jest.requireActual('c/kvellKinds');
    return { ...kinds, sheetOf: jest.fn(kinds.sheetOf) };
});
const { sheetOf: first } = jest.requireActual('c/kvellKinds');

const center = { id: 'ctr', name: 'Example Place', openTime: '07:00', closeTime: '18:00', openWeekdays: [1, 2, 3, 4, 5], timeZone: 'America/New_York', setupDone: ['center'], specialDays: [], absenceReasons: [], channels: [] };
const data = () => ({
    center: { ...center },
    words: wordsFor({}, STRANGE),
    ageGroups: [{ id: 'g1', name: 'Glim', childrenPerTeacher: 4 }],
    rooms: [{ id: 'r1', name: 'Nook', active: true, childCount: 8, ageGroupIds: ['g1'] }, { id: 'r2', name: 'Cove', active: true, childCount: 6, ageGroupIds: [] }],
    teachers: [{ id: 't1', name: 'Ana Example', role: 'assistant', active: true }, { id: 't2', name: 'Sam Example', role: 'substitute', active: true }],
    usualBlocks: [],
    absences: [],
    covers: [],
    messages: []
});

let el;
const $ = (s) => el.shadowRoot.querySelector(s);
const $$ = (s) => [...el.shadowRoot.querySelectorAll(s)];
const open = async (card) => {
    if ($(`[data-card="${card}"]`).getAttribute('aria-current') !== 'true') $(`[data-card="${card}"]`).click();
    await flush();
};
const type = async (form, field, value) => {
    const input = $(`[data-form="${form}"] [data-field="${field}"]`) ?? $(`.add-row [data-field="${field}"]`);
    input.value = value;
    input.dispatchEvent(new CustomEvent('change'));
    await flush();
};

beforeEach(() => {
    window.matchMedia = jest.fn(() => ({ matches: true }));
    sheetOf.mockReturnValue(STRANGE);
    el = mount('c-kvell-first-setup', KvellFirstSetup, { data: data(), today: MONDAY });
});
afterEach(() => {
    clearPage();
    forgetHeldImports();
    delete window.matchMedia;
    sheetOf.mockImplementation(first);
});

describe('KIND-10 the first setup on another sheet', () => {
    test('KIND-6 the rooms, in the sheet\'s words', async () => {
        await open('rooms');
        expect($('[data-action="add-room"]').textContent).toBe('Add a plim');
        expect($$('.add-row label > span:first-child').map((s) => s.textContent)).toEqual(['Name', 'Moppiti', 'Quib']);
        expect($('[data-room="r1"] .kv-row-what span').textContent).toBe('8 moppiti');
        const choose = $('[data-room="r2"] select');
        choose.value = '__new';
        choose.dispatchEvent(new CustomEvent('change'));
        await flush();
        expect($$('[data-room="r2"] input').map((i) => i.getAttribute('aria-label'))).toEqual(["New quib's name", 'Moppiti per zorp']);
        $('[data-room="r2"] button').click();
        await flush();
        expect($('[data-status]').textContent).toBe('Name the quib and how many moppiti each zorp can have.');
        await type('room', 'group', '__new');
        $('[data-action="add-room"]').click();
        await flush();
        expect($$('.add-row .kv-error').map((e) => e.textContent)).toEqual(['Name the plim.', 'Write how many moppiti, a whole number.', 'Name the new quib and how many moppiti each zorp can have.']);
        expect(leftOn(saidOn(el))).toEqual([]);
    });

    test('KIND-6 an age group refused is let go of, whatever the sheet calls one', async () => {
        const saves = listen(el, 'save');
        await open('rooms');
        for (const [field, value] of [['name', 'Loft'], ['children', '5'], ['group', '__new']]) await type('room', field, value);
        await type('room', 'newName', 'Gloom');
        await type('room', 'newRatio', '5');
        $('[data-action="add-room"]').click();
        await flush();
        el.saved = { token: saves.mock.calls[0][0].detail.change.token, ok: false, error: 'No.' };
        await flush();
        expect($('[data-status]').textContent).toContain("The quib wasn't saved");
    });

    test('KIND-10 the roles are the sheet\'s, an assistant first chosen where it has one', async () => {
        await open('teachers');
        expect($$('.add-row select option').map((o) => [o.value, o.textContent])).toEqual([['assistant', 'Under-zorp'], ['float', 'Drifter'], ['substitute', 'Spare zorp']]);
        expect($('.add-row select').value).toBe('assistant');
        expect($('[data-action="add-teacher"]').textContent).toBe('Add a zorp');
        expect($('ul.people').getAttribute('aria-label')).toBe('Zorpim');
        expect(leftOn(saidOn(el))).toEqual([]);
    });

    test('KIND-10 who is called in, and so needs no usual week, is the sheet\'s to say', async () => {
        const mine = { ...STRANGE, roles: STRANGE.roles.map((r) => ({ ...r, calledIn: r.value === 'float' })) };
        expect(['assistant', 'float', 'substitute', 'admin'].map((role) => needsWeek({ role }, mine))).toEqual([true, false, true, true]);
        expect(['lead', 'assistant', 'float', 'substitute', 'admin'].map((role) => needsWeek({ role }, first()))).toEqual([true, true, true, false, false]);
        await open('schedules');
        expect($$('.place-row').map((r) => r.dataset.teacher)).toEqual(['t1']);
        expect(leftOn(saidOn(el))).toEqual([]);
    });

    test('KIND-10 the cards are the sheet\'s first steps', () => {
        const steps = () => cardsOf(data(), MONDAY).map((c) => c.key);
        expect(steps()).toEqual(['center', 'rooms', 'teachers', 'schedules']);
        sheetOf.mockReturnValue({ ...STRANGE, steps: ['center', 'teachers'] });
        expect(steps()).toEqual(['center', 'teachers']);
    });

    test.each([[1, 'the card is done'], [2, 'the two cards are done'], [3, 'the three cards are done'], [4, 'the four cards are done']])('KIND-10 Coverage counts the cards it waits for (first steps: %i)', async (many, waits) => {
        clearPage();
        sheetOf.mockReturnValue({ ...STRANGE, steps: STRANGE.steps.slice(0, many) });
        // A center with no time zone isn't done, so Coverage waits even when the center's card is the only one.
        el = mount('c-kvell-first-setup', KvellFirstSetup, { data: { ...data(), center: { ...center, timeZone: '' } }, today: MONDAY });
        await flush();
        expect($$('.setup-card')).toHaveLength(many);
        expect($('.coverage-card .kv-label').textContent).toBe(`Opens once ${waits}`);
        expect($('.coverage-card').getAttribute('aria-label')).toBe(`Coverage, opens once ${waits}`);
    });

    test('KIND-6 with no zorps yet, the schedules ask for some', async () => {
        clearPage();
        el = mount('c-kvell-first-setup', KvellFirstSetup, { data: { ...data(), teachers: [] }, today: MONDAY });
        await open('schedules');
        expect($('.card-panel .kv-empty').textContent).toBe('Add zorpim first.');
        expect(leftOn(saidOn(el))).toEqual([]);
    });
});
