// Rooms on a department's sheet (docs/protocol/kinds.md), with a made-up one: its words, and no nap where it has none.
// The other tests of Rooms are all on the first sheet.
import { createElement } from 'lwc';
import KvellRooms from 'c/kvellRooms';
import { checkRoom, checkAgeGroup, childText, napText } from 'c/kvellRoomFacts';
import { sheetOf } from 'c/kvellKinds';
import { wordsFor } from 'c/kvellWords';
import { smallCenter, MONDAY } from 'kvell-test/testCenters';
import { flush, resetPage, watchBar } from 'kvell-test/testSupport';
import { STRANGE, saidOn, leftOn } from '../../../../../scripts/lib/strangeSheet';

jest.mock('c/kvellKinds', () => {
    const kinds = jest.requireActual('c/kvellKinds');
    return { ...kinds, sheetOf: jest.fn(kinds.sheetOf) };
});
const { sheetOf: first } = jest.requireActual('c/kvellKinds');

const WORDS = wordsFor({}, STRANGE);
/** Made-up records under made-up names, with no nap, as a sheet with none keeps them. */
function strange() {
    const d = smallCenter();
    return {
        ...d,
        words: WORDS,
        ageGroups: d.ageGroups.map((g, i) => ({ ...g, name: `Glim ${i}`, napChildrenPerTeacher: null })),
        rooms: d.rooms.map((r, i) => ({ ...r, name: `Nook ${i}`, napStart: null, napEnd: null })),
        usualBlocks: [],
        teachers: []
    };
}

let el;
async function rooms(data) {
    el = watchBar(createElement('c-kvell-rooms', { is: KvellRooms }));
    el.data = data;
    el.today = MONDAY;
    document.body.appendChild(el);
    await flush();
    for (const head of el.shadowRoot.querySelectorAll('[data-action="fold"][aria-expanded="false"]')) head.click();
    await flush();
}
const $ = (s) => el.shadowRoot.querySelector(s);
const press = async (s) => {
    $(s).click();
    await flush();
};

beforeEach(() => sheetOf.mockReturnValue(STRANGE));
afterEach(() => {
    resetPage();
    sheetOf.mockImplementation(first);
});

describe('KIND-10 Rooms on a sheet with no nap', () => {
    test('KIND-10 a room has no nap boxes and says nothing of a nap; its count is in the sheet\'s words', async () => {
        await rooms(strange());
        await press('[data-list="rooms"] button[data-id="r-tod"]');
        expect([$('[data-field="napStart"]'), $('[data-field="napEnd"]')]).toEqual([null, null]);
        expect($('label[for^="field-childCount"]').textContent).toBe('Moppit count (required)');
        expect($('[id^="hint-childCount"]').textContent).toBe('The most moppiti in the plim.');
        expect($('[data-list="rooms"] button[data-id="r-tod"] .kv-row-what span').textContent).toBe('8 moppiti');
        expect(leftOn(saidOn(el))).toEqual([]);
    });

    test('KIND-10 an age group has no nap ratio, on its row or in its editor', async () => {
        await rooms(strange());
        await press('[data-list="ageGroups"] button[data-id="tod"]');
        expect($('[data-field="napChildrenPerTeacher"]')).toBeNull();
        expect($('[data-list="ageGroups"] button[data-id="tod"] .kv-row-what span').textContent).toBe('1 to 4 · used by 1 plim');
        expect(leftOn(saidOn(el))).toEqual([]);
    });

    test('KIND-6 a refusal of a count or a ratio is in the sheet\'s words, and there is no nap to say', () => {
        const room = { name: 'Nook', displayOrder: '', childCount: '', napStart: '', napEnd: '', ageGroupIds: [] };
        expect(checkRoom(room, WORDS).errors).toEqual({ childCount: 'Enter the moppit count (0 or more).' });
        expect(checkRoom({ ...room, childCount: 'x' }, WORDS).errors).toEqual({ childCount: 'Moppit count must be a whole number from 0 to 9999.' });
        expect(checkAgeGroup({ name: 'Glim', childrenPerTeacher: '' }, WORDS).errors).toEqual({ childrenPerTeacher: 'Enter moppiti per zorp (1 or more).' });
        expect(checkAgeGroup({ name: 'Glim', childrenPerTeacher: '0' }, WORDS).errors).toEqual({ childrenPerTeacher: 'Moppiti per zorp must be a whole number from 1 to 999.' });
        expect([childText(1, WORDS), childText(2, WORDS), childText(null, WORDS), napText({}, WORDS, STRANGE)]).toEqual(['1 moppit', '2 moppiti', 'Moppit count not set', '']);
    });

    test('KIND-3 on the first sheet they read as they did before there were sheets', () => {
        const room = { name: 'Nook', displayOrder: '', childCount: '', napStart: '', napEnd: '', ageGroupIds: [] };
        expect(checkRoom(room, {}).errors).toEqual({ childCount: 'Enter the child count (0 or more).' });
        expect(checkRoom({ ...room, childCount: 'x' }, {}).errors).toEqual({ childCount: 'Child count must be a whole number from 0 to 9999.' });
        expect(checkAgeGroup({ name: 'Twos', childrenPerTeacher: '', napChildrenPerTeacher: '0' }, {}).errors).toEqual({
            childrenPerTeacher: 'Enter children per teacher (1 or more).',
            napChildrenPerTeacher: 'Nap children per teacher must be a whole number from 1 to 999, or blank.'
        });
        expect(checkAgeGroup({ name: 'Twos', childrenPerTeacher: '0' }, {}).errors).toEqual({ childrenPerTeacher: 'Children per teacher must be a whole number from 1 to 999.' });
        expect([childText(1), childText(2), childText(null), napText({}, {}, first())]).toEqual(['1 child', '2 children', 'Child count not set', 'No nap']);
    });
});
