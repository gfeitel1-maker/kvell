// The Kvell file on a department's sheet (docs/protocol/kinds.md), with a made-up one: a file holds and opens the
// center's own words alone, and what it says about records is in the words the center sees.
import { saveFile, readFile, openFile, LISTS } from 'c/kvellFile';
import { sheetOf } from 'c/kvellKinds';
import { memoryDoor } from 'kvell-door/memoryDoor';
import { recordsOf } from 'kvell-test/asRecords';
import { programCenter } from 'kvell-test/testCenters';
import { STRANGE } from '../../../../../scripts/lib/strangeSheet';

jest.mock('c/kvellKinds', () => {
    const kinds = jest.requireActual('c/kvellKinds');
    return { ...kinds, sheetOf: jest.fn(kinds.sheetOf) };
});
const { sheetOf: first } = jest.requireActual('c/kvellKinds');
afterEach(() => sheetOf.mockImplementation(first));

const AT = { id: 'b'.repeat(32), savedAt: '2026-12-11T15:00:00.000Z' };
const adapterOf = (door) => ({ ...door.file, apply: async (change) => door.apply(change) });

async function saved(words) {
    const data = programCenter({ words });
    data.center = { ...data.center, name: 'Example Place', timeZone: 'America/New_York' };
    const door = memoryDoor(recordsOf(data), { me: 'u1', users: { u1: 'Dana' } });
    return saveFile(adapterOf(door), door.records.centers[0].Id, AT);
}

test('KIND-4 FILE-1 a file is the same, letter for letter, whatever the sheet says, and holds only what the center typed', async () => {
    for (const words of [{}, { room: 'bunk' }, { teacher: 'counselor', rooms: 'huts' }]) {
        sheetOf.mockImplementation(first);
        const plain = JSON.stringify(await saved(words));
        sheetOf.mockReturnValue(STRANGE);
        const strange = await saved(words);
        expect(JSON.stringify(strange)).toBe(plain);
        expect(strange.records.words).toEqual(words);
    }
});

test('KIND-4 opened, a file stores only the center\'s own words, and what arrived is found the same', async () => {
    sheetOf.mockReturnValue(STRANGE);
    for (const words of [{}, { room: 'bunk' }]) {
        const file = readFile(JSON.stringify(await saved(words)));
        const door = memoryDoor({}, { me: 'u1' });
        const answer = await openFile(adapterOf(door), file, { name: 'Moved Example' });
        expect([answer.ok, answer.report.problems]).toEqual([true, []]);
        expect(JSON.parse(door.records.centers[0].Words__c ?? '{}')).toEqual(words);
    }
});

test('KIND-3 FILE-6 a problem line is in the file\'s own words, then its sheet\'s; on the first sheet with none typed, as it always was', async () => {
    const problems = async (words) => {
        const file = readFile(JSON.stringify(await saved(words)));
        const door = memoryDoor({}, { me: 'u1' });
        const adapter = adapterOf(door);
        const lost = { ...adapter, part: async (l, list, after) => {
            const got = await adapter.part(l, list, after);
            if (list === 'usualBlocks') got.records.splice(0, 1);
            if (list === 'centers') got.records[0].Time_Zone__c = 'America/Chicago';
            return got;
        } };
        const { report } = await openFile(lost, file, { name: 'Moved Example' });
        return report.problems.map((p) => p.replace(/ for .* didn't/, " didn't"));
    };
    expect(await problems({})).toEqual(["The center's details aren't the same.", "A usual schedule block didn't arrive."]);
    expect(await problems({ usualSchedule: 'own week', center: 'co-op' })).toEqual(["The co-op's details aren't the same.", "An own week block didn't arrive."]);
    sheetOf.mockReturnValue(STRANGE);
    expect(await problems({})).toEqual(["The plimworks's details aren't the same.", "A wonted twirl block didn't arrive."]);
});

test('KIND-3 what each record of a file is called, with no word typed, is as it always was', () => {
    expect(Object.fromEntries(LISTS.map(({ list, named }) => [list, named({})]))).toEqual({
        ageGroups: 'An age group', rooms: 'A room', teachers: 'A teacher', requests: 'A time-off request', usualBlocks: 'A usual schedule block', absences: 'An absence',
        programs: 'A special program', programDays: "A special program's day", covers: 'A cover', specialDays: 'A special day', overrides: 'A room marked fine', messages: 'A message',
        messageTemplates: 'Message wording', calendarEvents: 'An event of the school calendar', dayChanges: "A change to one day's break", meetings: 'Someone in a meeting'
    });
});
