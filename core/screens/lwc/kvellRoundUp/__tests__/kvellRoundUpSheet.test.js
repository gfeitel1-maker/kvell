// Today's setup list on a department's sheet (docs/protocol/kinds.md). Every name is invented.
import { roundUp } from 'c/kvellRoundUp';
import { wordsFor } from 'c/kvellWords';
import { smallCenter, MONDAY } from 'kvell-test/testCenters';
import { STRANGE, leftOn } from '../../../../../scripts/lib/strangeSheet';

function said(words) {
    const data = { ...smallCenter(), words, ageGroups: [{ id: 'g', name: 'Glim', childrenPerTeacher: 0 }] };
    const found = [];
    JSON.stringify(roundUp({ data, today: MONDAY }), (key, value) => (key === 'detail' && /must be 1 or more/.test(value) && found.push(value), value));
    return found;
}

test('KIND-3 on the first sheet a ratio that can\'t be used reads as it did before there were sheets', () => {
    expect(said({})).toEqual(['Children per teacher must be 1 or more']);
});

test('KIND-6 on another sheet it says its words', () => {
    const got = said(wordsFor({}, STRANGE));
    expect(got).toEqual(['Moppiti per zorp must be 1 or more']);
    expect(leftOn(got)).toEqual([]);
});
