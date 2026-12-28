// The hours spreadsheet on a department's sheet (docs/protocol/kinds.md).
import { hoursSheets } from 'c/kvellHours';

const hours = { reasons: [], period: { from: '2026-12-07', to: '2026-12-13' }, days: [], totals: [], anyAway: false, breaksInTotals: false };
const heads = (...person) => hoursSheets(hours, 'now', ...person).map((sheet) => sheet.columns[0].header);

test('KIND-3 on the first sheet, named or not, the person\'s column reads as it did', () => {
    expect([heads(), heads('Teacher')]).toEqual([['Teacher', 'Teacher'], ['Teacher', 'Teacher']]);
});

test('KIND-6 the person\'s column takes the word it is given', () => {
    expect(heads('Zorp')).toEqual(['Zorp', 'Zorp']);
});
