// The room's pop-up on a department's sheet (docs/protocol/kinds.md). Every name is invented.
import KvellRoomPopup, { factText } from 'c/kvellRoomPopup';
import { wordsFor } from 'c/kvellWords';
import { placesById } from 'c/coveragePlaces';
import { planDay } from 'kvell-test/testRules';
import { smallCenter, MONDAY } from 'kvell-test/testCenters';
import { flushTask as flush, clearPage, mount } from 'kvell-test/testSupport';
import { STRANGE, leftOn } from '../../../../../scripts/lib/strangeSheet';

// A made-up sheet has no "lead", so a center's own word for one stands in.
const OTHER = { ...wordsFor({}, STRANGE), lead: 'captain' };

/** Dov, Pre-K's only teacher, out 9:00 to 10:00; `spare`: Toddlers has one more than it needs. */
function center(words, spare) {
    const base = smallCenter();
    return {
        ...base,
        words,
        // The lead check asks only where no one is to spare: Nook's lead can't be spared while it does.
        center: { ...base.center, leadRequired: !spare },
        rooms: base.rooms.map((r) => (r.id === 'r-tod' ? { ...r, name: 'Nook', childCount: spare ? 4 : r.childCount } : { ...r, name: 'Cove' })),
        absences: [{ id: 'ab1', teacherId: 't-dov', date: MONDAY, start: '09:00', end: '10:00', reason: 'Dentist' }]
    };
}

const $ = (el, s) => el.shadowRoot.querySelector(s);
const texts = (el, s) => [...el.shadowRoot.querySelectorAll(s)].map((n) => n.textContent.trim().replace(/\s+/g, ' '));

async function popup(words, spare, noLead) {
    const data = center(words, spare);
    const day = planDay(data, MONDAY);
    // `noLead`: the day with a stretch of Cove's that has no lead but isn't all short.
    const plan = noLead ? { ...day, rooms: day.rooms.map((r) => (r.roomId === 'r-pre' ? { ...r, noLead: [{ start: '09:00', end: '11:00' }] } : r)) } : day;
    const el = mount('c-kvell-room-popup', KvellRoomPopup, { data, words, date: MONDAY, plan, request: { roomId: 'r-pre', start: '09:00', end: '10:00' }, rooms: [...placesById(data).values()], teachers: data.teachers });
    await flush();
    return el;
}

/** What placing Ana (Nook's lead) here would do. */
async function placing(words, spare) {
    const el = await popup(words, spare);
    const box = $(el, 'input.search');
    box.value = 'ana';
    box.dispatchEvent(new CustomEvent('input'));
    await flush();
    $(el, 'button.card[data-teacher-id="t-ana"]').click();
    await flush();
    return texts(el, '.preview-line').slice(1);
}

async function said(words) {
    const el = await popup(words, false, true);
    const rows = texts(el, '.gap-label');
    const offer = $(el, '[data-action="mark-fine"]').textContent;
    $(el, '[data-action="mark-fine"]').click();
    await flush();
    const form = [$(el, '.fine-words').textContent, $(el, '[data-fine-field="note"] ~ .kv-label').textContent];
    clearPage();
    const here = factText({ fact: { kind: 'here' }, can: true, whole: true }, () => '', words, new Set());
    const only = factText({ fact: { kind: 'onlyLead', roomId: 'r' }, can: false, whole: false }, () => 'Nook', words, new Set());
    const without = await placing(words);
    clearPage();
    const spare = await placing(words, true);
    return [...rows, offer, ...form, here, only, ...without, ...spare];
}

afterEach(() => clearPage());

test('KIND-3 on the first sheet the pop-up reads as it did before there were sheets', async () => {
    expect(await said({})).toEqual([
        'Short',
        'No lead',
        "It's fine: fewer children",
        'Mark Cove fine: fewer children',
        "For example, a field trip. Please leave out children's names.",
        'Already in this room',
        "Nook's only lead",
        'Nook goes 1 short 9:00 AM to 10:00 AM',
        'Nook has no lead 9:00 AM to 10:00 AM',
        'Nook keeps its ratio'
    ]);
});

test('KIND-6 on another sheet the pop-up says its words', async () => {
    const got = await said(OTHER);
    expect(got).toEqual([
        'Short',
        'No captain',
        "It's fine: fewer moppiti",
        'Mark Cove fine: fewer moppiti',
        "For example, a field trip. Please leave out moppiti's names.",
        'Already in this plim',
        "Nook's only captain",
        'Nook goes 1 short 9:00 AM to 10:00 AM',
        'Nook has no captain 9:00 AM to 10:00 AM',
        'Nook keeps its snark'
    ]);
    expect(leftOn(got)).toEqual([]);
});
