// "Erase this person" on a department's sheet (docs/protocol/kinds.md). Every name is invented.
import KvellErasePerson, { inTheWay, nameLeft } from 'c/kvellErasePerson';
import { wordsFor } from 'c/kvellWords';
import { smallCenter, MONDAY } from 'kvell-test/testCenters';
import { flush, clearPage, mount } from 'kvell-test/testSupport';
import { STRANGE, leftOn } from '../../../../../scripts/lib/strangeSheet';

const erin = { id: 't-erin', name: 'Erin Leftwood', role: 'assistant', active: false };
const block = (id) => ({ id, teacherId: 't-erin', kind: 'onShift', weekday: 1, start: '07:00', end: '08:00' });

async function said(words) {
    const data = { ...smallCenter(), words, teachers: [erin], requests: [], meetings: [], dayChanges: [], canErase: true };
    const el = mount('c-kvell-erase-person', KvellErasePerson, { data, teacherId: 't-erin', today: MONDAY });
    el.shadowRoot.querySelector('[data-action="erase"]').click();
    await flush();
    const stays = el.shadowRoot.querySelector('[data-part="stays"]').textContent;
    const same = { id: 'x', name: 'Erin Leftwood' };
    return [
        stays,
        ...inTheWay({ ...data, usualBlocks: [block('b1')] }, erin, MONDAY),
        ...inTheWay({ ...data, usualBlocks: [block('b1'), block('b2')] }, erin, MONDAY),
        nameLeft({ ...data, teachers: [erin, same], rooms: [same], programs: [], ageGroups: [same] }, erin)
    ];
}

afterEach(() => clearPage());

test('KIND-3 on the first sheet the erasure reads as it did before there were sheets', async () => {
    expect(await said({})).toEqual([
        'Their schedule, covers and time out dates stay, so past weeks and ratios still add up, shown as "Former teacher".',
        'Erin Leftwood still has a usual schedule block. Take those off first.',
        'Erin Leftwood still has 2 usual schedule blocks. Take those off first.',
        "Another teacher, a room and an age group here have the same name, so it will be left in other people's messages and notes."
    ]);
});

test('KIND-6 on another sheet it says its words; the stored name "Former teacher" stays', async () => {
    const got = await said(wordsFor({}, STRANGE));
    expect(got).toEqual([
        'Their schedule, covers and time out dates stay, so past weeks and snarks still add up, shown as "Former teacher".',
        'Erin Leftwood still has a wonted twirl block. Take those off first.',
        'Erin Leftwood still has 2 wonted twirl blocks. Take those off first.',
        "Another zorp, a plim and a quib here have the same name, so it will be left in other people's messages and notes."
    ]);
    expect(leftOn(got.map((t) => t.replace('Former teacher', '')))).toEqual([]);
});
