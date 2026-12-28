// Switch hours on a department's sheet (docs/protocol/kinds.md). Every name is invented.
import KvellShiftSwitch from 'c/kvellShiftSwitch';
import { wordsFor } from 'c/kvellWords';
import { smallCenter, MONDAY } from 'kvell-test/testCenters';
import { flush, clearPage, mount } from 'kvell-test/testSupport';
import { STRANGE, leftOn } from '../../../../../scripts/lib/strangeSheet';

async function help(words) {
    const el = mount('c-kvell-shift-switch', KvellShiftSwitch, { data: { ...smallCenter(), words, dayChanges: [] }, date: MONDAY, today: '2026-12-06', corner: false });
    el.openSwitch();
    await flush();
    return el.shadowRoot.querySelector('.switch-help').textContent;
}

afterEach(() => clearPage());

test('KIND-3 on the first sheet the help reads as it did before there were sheets', async () => {
    expect(await help({})).toBe("Each person starts with the next one's usual hours. Change the times to switch only some hours. Each keeps their own room, and their break moves with their hours.");
});

test('KIND-6 on another sheet it says its word for a room', async () => {
    const said = await help(wordsFor({}, STRANGE));
    expect(said).toBe("Each person starts with the next one's usual hours. Change the times to switch only some hours. Each keeps their own plim, and their break moves with their hours.");
    expect(leftOn([said])).toEqual([]);
});
