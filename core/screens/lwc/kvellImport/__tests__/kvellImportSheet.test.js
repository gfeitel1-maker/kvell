// The import on a department's sheet (docs/protocol/kinds.md), with a made-up one: the template's columns and example
// rows, the roles a file may name and what a review says. The other tests of the import are all on the first sheet.
import { sheetOf } from 'c/kvellKinds';
import { wordsFor } from 'c/kvellWords';
import KvellImport from 'c/kvellImport';
import { MONDAY, NEXT_MONDAY } from 'kvell-test/testCenters';
import { clearPage, mount } from 'kvell-test/testSupport';
import { planImport, templateSheets } from '../importPlan';
import { STRANGE, leftOn } from '../../../../../scripts/lib/strangeSheet';

jest.mock('c/kvellKinds', () => {
    const kinds = jest.requireActual('c/kvellKinds');
    return { ...kinds, sheetOf: jest.fn(kinds.sheetOf) };
});
const { sheetOf: first } = jest.requireActual('c/kvellKinds');

const WORDS = wordsFor({}, STRANGE);
/** Each sheet as it is written: its name, its column names and its rows, a time said as its hours. */
const written = (sheets) => sheets.map((s) => [s.name, s.columns.map((c) => c.header), ...s.rows.map((r) => r.map((c) => c?.time ?? c))]);
/** A filled template read back, its example marks taken off so the rows count. */
const filled = (sheets) => sheets.map((s) => ({ name: s.name, rows: [s.columns.map((c) => c.header), ...s.rows.map((r) => r.map((c) => (c?.time ?? (typeof c === 'string' ? c.replace(' (example)', '') : c))))] }));
const plan = (sheets, data = {}, words = WORDS) => planImport({ files: [{ fileName: 'made-up.xlsx', sheets }], data, today: MONDAY, words });
const saidBy = (p) => [...p.sections.flatMap((s) => [s.title, ...[...s.adds, ...s.changes, ...s.same, ...s.problems].map((l) => l.text)]), ...p.questions.flatMap((q) => [q.text, ...q.choices.map((c) => c.label)])];

beforeEach(() => sheetOf.mockReturnValue(STRANGE));
afterEach(() => sheetOf.mockImplementation(first));

describe('KIND-3 the template on the first sheet', () => {
    test('KIND-3 is cell for cell what it was before there were sheets', () => {
        expect(written(templateSheets({}, first()))).toEqual([
            ['Age groups', ['Age group', 'Children per teacher', 'Children per teacher at nap'], ['Toddlers (example)', 4, 8]],
            ['Rooms', ['Room', 'Age groups', 'Children', 'Nap starts', 'Nap ends', 'Order on screens', 'Active'], ['Toddlers 1 (example)', 'Toddlers (example)', 8, '12:30', '14:30', 1, 'yes']],
            ['Teachers', ['Name', 'Role', 'Qualified as lead', 'Email', 'Mobile', 'Active'], ['Ana Example (example)', 'lead', 'yes', 'ana@example.org', '555-0100', 'yes'], ['Sam Example (example)', 'substitute', 'no', 'sam@example.org', '555-0101', 'yes']],
            ['Usual week', ['Teacher', 'Days', 'What', 'Room', 'Starts', 'Ends', 'Repeats', 'Dates', 'Weeks'], ['Ana Example (example)', 'Monday to Friday', 'room', 'Toddlers 1 (example)', '07:30', '15:30', 'Every week', '', '']]
        ]);
    });
});

describe('KIND-10 the import on another sheet', () => {
    test('KIND-10 the template has its example names and roles, and no nap or lead columns', () => {
        const sheets = templateSheets(WORDS, STRANGE);
        expect(written(sheets)).toEqual([
            ['Quibs', ['Quib', 'Moppiti per zorp'], ['Glimmers (example)', 4]],
            ['Plims', ['Plim', 'Quibs', 'Moppiti', 'Order on screens', 'Active'], ['Glimmers 1 (example)', 'Glimmers (example)', 8, 1, 'yes']],
            ['Zorpim', ['Name', 'Role', 'Email', 'Mobile', 'Active'], ['Ana Example (example)', 'under-zorp', 'ana@example.org', '555-0100', 'yes'], ['Sam Example (example)', 'spare zorp', 'sam@example.org', '555-0101', 'yes']],
            ['Usual week', ['Zorp', 'Days', 'What', 'Plim', 'Starts', 'Ends', 'Repeats', 'Dates', 'Weeks'], ['Ana Example (example)', 'Monday to Friday', 'plim', 'Glimmers 1 (example)', '07:30', '15:30', 'Every week', '', '']]
        ]);
    });

    test('KIND-10 the template filled in is read back whole, in the sheet\'s words', () => {
        const p = plan(filled(templateSheets(WORDS, STRANGE)));
        expect([p.counts.problems, p.unanswered, p.unread]).toEqual([0, 0, []]);
        expect(p.steps.teachers.map((s) => s.record.role)).toEqual(['assistant', 'substitute']);
        expect(p.steps.rooms.map((s) => [s.record.childCount, s.record.napStart])).toEqual([[8, null]]);
        expect(leftOn(saidBy(p))).toEqual([]);
    });

    test('KIND-10 a role is read by the sheet\'s names; one it hasn\'t is asked, offering the sheet\'s', () => {
        const p = plan([{ name: 'Zorpim', rows: [['Name', 'Role', 'Qualified as lead'], ['Ana Example', 'Drifter', 'yes'], ['Ben Sample', 'spare', ''], ['Cara Test', 'head teacher', '']] }]);
        expect(p.steps.teachers.map((s) => [s.record.role, s.record.qualifiedLead])).toEqual([['float', undefined], ['substitute', undefined]]);
        expect(p.questions[0].choices.map((c) => c.label)).toEqual(['Under-zorp', 'Drifter', 'Spare zorp']);
        // Its lead column is not the sheet's, so it is named as not read.
        expect(p.unread[0].columns).toEqual(['Qualified as lead']);
    });

    test('KIND-10 only someone called in may be on a roster in no place without a word', () => {
        const rows = [['Name', 'Role', 'Plim'], ['Ana Example', 'under-zorp', ''], ['Sam Example', 'spare zorp', '']];
        const p = plan([{ name: 'Roster', rows }]);
        expect(p.sections[0].problems.map((l) => l.text)).toEqual(['Row 2: no plim, so Ana Example isn\'t placed.']);
    });

    test('KIND-6 refusals and questions are in the sheet\'s words', () => {
        const p = plan([
            { name: 'Quibs', rows: [['Quib', 'Moppiti per zorp'], ['Glim', 'x'], ['Gloom', '']] },
            { name: 'Plims', rows: [['Plim', 'Moppiti'], ['Nook', 'x'], ['Cove', '']] }
        ]);
        expect(p.sections.flatMap((s) => s.problems.map((l) => l.text))).toEqual([
            'Row 2: "x" isn\'t a number of moppiti per zorp. Write a whole number from 1 to 999, such as 4 or 1:4.',
            'Row 3: "Gloom" has no moppiti per zorp, so it can\'t be added.',
            'Row 2: "x" isn\'t a number of moppiti. Write a whole number from 0 to 9999.',
            'Row 3: "Cove" has no number of moppiti, so it can\'t be added.'
        ]);
        const q = plan([{ name: 'Roster', rows: [['Name', 'Role', 'Plim'], ['Ana Example', 'drifter', 'Loft']] }]);
        expect(q.questions[0].text).toBe('"Loft" isn\'t one of your plims. What is it?');
    });
});

describe('KIND-6 the import\'s own screen on another sheet', () => {
    afterEach(clearPage);

    test('KIND-6 a new season is said in the sheet\'s words', () => {
        const el = mount('c-kvell-import', KvellImport, { data: { center: {}, words: WORDS }, today: MONDAY, from: NEXT_MONDAY });
        const said = el.shadowRoot.querySelector('.new-year').textContent;
        expect(said).toBe('For the new gloaming: who is in which plim, and when, changes from Mon, Dec 14. Today\'s coverage stays as it is. Other details (a zorp\'s role, a plim\'s moppiti) change when you save.');
        expect(leftOn([...el.shadowRoot.querySelectorAll('p, span, button')].map((x) => x.textContent))).toEqual([]);
    });
});
