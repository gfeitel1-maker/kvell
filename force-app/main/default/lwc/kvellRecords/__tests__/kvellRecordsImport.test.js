import { importedFrom, rowWords } from 'c/kvellChangeWords';
import { toDoorSteps } from 'c/kvellRecords';
import { smallCenter } from 'kvell-test/testCenters';

const part = (row, sheet = 'Rooms', file = 'Roster.xlsx') => ({ type: 'saveRecord', kind: 'room', record: { name: `Room ${row}`, childCount: 8, ageGroupIds: ['tod'] }, from: { file, sheet, row } });
const change = (...changes) => ({ type: 'saveRecords', changes });

describe('IMPORT-15 where an imported change came from', () => {
    test('IMPORT-15 is said by sheet, file and rows, runs together', () => {
        expect(importedFrom(change(part(2), part(3), part(3), part(4), part(9)))).toBe('Rooms in Roster.xlsx, rows 2 to 4, 9');
        expect(importedFrom(change(part(5)))).toBe('Rooms in Roster.xlsx, row 5');
        expect(importedFrom(change(part(7), part(6)))).toBe('Rooms in Roster.xlsx, rows 6, 7');
        expect(importedFrom(change(part(2), part(2, 'Teachers', 'Staff.xlsx')))).toBe('Rooms in Roster.xlsx, row 2; Teachers in Staff.xlsx, row 2');
        // A .csv's one sheet is named after the file, so it is said once.
        expect(importedFrom(change(part(2, 'Rooms', 'Rooms.csv')))).toBe('Rooms.csv, row 2');
        expect(importedFrom({ type: 'saveRecord', kind: 'room', record: { name: 'Robins' } })).toBe('');
        expect(rowWords(undefined)).toBe('');
    });

    test('IMPORT-15 each step an imported row makes carries its file and row; no other change does', () => {
        const steps = toDoorSteps(change(part(5), { type: 'removeRecord', kind: 'usualBlock', id: 'b1', from: { file: 'Roster.xlsx', sheet: 'Usual week', row: 3 } }), smallCenter());
        expect(steps.map((s) => [s.op, s.from])).toEqual([
            ['create', 'Rooms in Roster.xlsx, row 5'],
            ['links', 'Rooms in Roster.xlsx, row 5'],
            ['delete', 'Usual week in Roster.xlsx, row 3']
        ]);
        expect(toDoorSteps({ type: 'saveRecord', kind: 'room', record: { name: 'Robins', childCount: 8 } }, smallCenter()).some((s) => 'from' in s)).toBe(false);
    });
});
