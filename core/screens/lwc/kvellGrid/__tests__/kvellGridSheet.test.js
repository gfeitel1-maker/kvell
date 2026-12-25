// Coverage's words on a department's sheet (docs/protocol/kinds.md). Every name is invented.
import { coverageColumn, fineWords, needUnknownWords, programLine } from 'c/kvellGrid';
import { wordsFor } from 'c/kvellWords';
import { STRANGE, leftOn } from '../../../../../scripts/lib/strangeSheet';

const range = { start: 420, end: 1080 };
const hours = { open: '07:00', close: '18:00' };
const nobody = { kind: 'room', roomId: 'r', hours, required: [{ need: 0 }], staffing: [{ start: '07:00', end: '18:00', need: 0, have: 0 }], under: [], noLead: [] };
const under = { ...nobody, required: [{ need: 1 }], staffing: [{ start: '07:00', end: '18:00', need: 1, have: 0 }] };
const column = (planned, words) => coverageColumn({ planned, roomName: 'Nook', range, words });
const club = (words, childCount) => ({ words, ageGroups: [{ id: 'g', name: 'Glim' }], programs: [{ id: 'p', name: 'Club', ageGroupId: 'g', childCount }] });
const said = (words) => [
    column(nobody, words).segments[0].ariaLabel,
    column(under, words).segments[0].ariaLabel,
    fineWords({ by: 'Dana', until: '11:15' }, words),
    needUnknownWords({ needUnknown: 'badCount' }, words).why,
    needUnknownWords({ needUnknown: 'badCount' }, words).fix,
    needUnknownWords({ needUnknown: 'unclearNeed' }, words).fix,
    programLine(club(words, 1), 'p'),
    programLine(club(words, 12), 'p')
];

test('KIND-3 on the first sheet Coverage reads as it did before there were sheets', () => {
    expect(said({})).toEqual([
        'Nook, 7:00 AM to 6:00 PM: no children, nobody needed.',
        'Nook, 7:00 AM to 6:00 PM: 0 teachers, needs 1, 1 under. Open the room.',
        'Marked fine by Dana until 11:15 AM: fewer children',
        "the child count can't be worked out",
        'the child count needs fixing',
        'enter a number of staff, or an age group and its number of children',
        'Club · Glim, 1 child',
        'Club · Glim, 12 children'
    ]);
});

test('KIND-6 on another sheet Coverage says its words', () => {
    const got = said(wordsFor({}, STRANGE));
    expect(got).toEqual([
        'Nook, 7:00 AM to 6:00 PM: no moppiti, nobody needed.',
        'Nook, 7:00 AM to 6:00 PM: 0 zorpim, needs 1, 1 under. Open the plim.',
        'Marked fine by Dana until 11:15 AM: fewer moppiti',
        "the moppit count can't be worked out",
        'the moppit count needs fixing',
        'enter a number of staff, or a quib and its number of moppiti',
        'Club · Glim, 1 moppit',
        'Club · Glim, 12 moppiti'
    ]);
    expect(leftOn(got)).toEqual([]);
});
