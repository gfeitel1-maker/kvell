// DATA-83, KIND-8, KIND-9, FILE-23: a room's need lines and a location's department sheet, read, written back, put into
// history's words and carried in a Kvell file. Salesforce is the in-memory door over invented centers; "zorps" is a made-up sheet.
import { saveFile, readFile, openFile } from 'c/kvellFile';
import { toCenterData, toRecordFields } from 'c/kvellRecords';
import { describeChange } from 'c/kvellChangeWords';
import { memoryDoor, SHEETS } from 'kvell-door/memoryDoor';
import { recordsOf } from 'kvell-test/asRecords';
import { programCenter } from 'kvell-test/testCenters';

const AT = { id: 'a'.repeat(32), savedAt: '2026-12-11T15:00:00.000Z' };
const adapterOf = (door) => ({ ...door.file, apply: async (change) => door.apply(change) });
const LINES = [{ name: 'Swim', weekdays: [2, 4], start: '10:00', end: '10:45', childrenPerPerson: 6 }, { atLeast: 2 }];
const UNKNOWN_IN_FILE = 'That file has a department sheet this Kvell doesn\'t know. Please update this Kvell first.';

/** A door over one center whose first room's `Needs__c` is `needs`. */
function doorWith(needs) {
    const data = programCenter();
    data.center = { ...data.center, name: 'Example Center', timeZone: 'America/New_York' };
    const records = recordsOf(data);
    if (needs !== undefined) records.rooms[0].Needs__c = needs;
    return memoryDoor(records, { me: 'u1', users: { u1: 'Dana' } });
}

/** Saved from the door and opened as a second location; answers the file and what the new location's room holds. */
async function carried(needs) {
    const door = doorWith(needs);
    const from = door.records.centers[0].Id;
    const file = readFile(JSON.stringify(await saveFile(adapterOf(door), from, AT)));
    const opened = await openFile(adapterOf(door), file, { name: 'Second Example', from });
    const room = door.records.rooms.find((r) => r.Center__c === opened.location && r.Name === door.records.rooms[0].Name);
    return { file, room, report: opened.report };
}

const differences = (report) => report.problems.filter((p) => !/ is already held here, so /.test(p));
const read = (Needs__c) => toCenterData({ rooms: [{ Id: 'r1', Name: 'Plim 1', ...(Needs__c === undefined ? {} : { Needs__c }) }] }).rooms[0];

describe('DATA-83 a room\'s need lines', () => {
    test('DATA-83 are read into needs, and blank or an empty list is left out', () => {
        expect(read(JSON.stringify(LINES)).needs).toEqual(LINES);
        for (const blank of [undefined, null, '', '  ', '[]']) expect([blank, 'needs' in read(blank)]).toEqual([blank, false]);
    });

    test('DATA-83 R65 text that isn\'t a list is given to the rules as it is, and written back as it was', () => {
        for (const text of ['not lines', '{"atLeast":2}', 'null', '2', '[{']) {
            const { needs } = read(text);
            expect(needs).toBe(text);
            expect(toRecordFields('room', { needs }).fields).toEqual({ Needs__c: text });
        }
    });

    test('DATA-83 are written as JSON text, and none as blank', () => {
        expect(toRecordFields('room', { needs: LINES }).fields).toEqual({ Needs__c: JSON.stringify(LINES) });
        for (const needs of [[], null, '']) expect(toRecordFields('room', { needs }).fields).toEqual({ Needs__c: null });
    });

    test('DATA-83 HIST-6 a change to them alone is named as what the room needs', () => {
        const data = { rooms: [{ id: 'r1', name: 'Plim 1' }] };
        const change = { type: 'saveRecord', kind: 'room', record: { id: 'r1', needs: LINES } };
        expect(describeChange(change, data).label).toBe('Changed what Plim 1 needs');
    });

    test('FILE-23 DATA-83 a Kvell file carries them to the location it opens as', async () => {
        const { file, room, report } = await carried(JSON.stringify(LINES));
        expect(file.records.rooms[0].needs).toEqual(LINES);
        expect(JSON.parse(room.Needs__c)).toEqual(LINES);
        expect(differences(report)).toEqual([]);
    });

    test('FILE-23 DATA-83 text that couldn\'t be read is carried as it is', async () => {
        const { room, report } = await carried('not lines');
        expect(room.Needs__c).toBe('not lines');
        expect(differences(report)).toEqual([]);
    });

    test('FILE-23 a file from before has no need lines and no sheet, and opens with none', async () => {
        const { file, room, report } = await carried(undefined);
        expect(JSON.stringify(file)).not.toMatch(/"needs"|"sheet"/);
        expect(room.Needs__c ?? null).toBeNull();
        expect(differences(report)).toEqual([]);
    });

    test('FILE-4 need lines that are neither a list nor text, or too long, are a damaged file', async () => {
        const { file } = await carried(JSON.stringify(LINES));
        for (const needs of [{ atLeast: 2 }, 2, 'x'.repeat(32769)]) {
            file.records.rooms[0].needs = needs;
            expect(() => readFile(JSON.stringify(file))).toThrow('That Kvell file is damaged. Please save a new one.');
        }
    });
});

describe('KIND-8 KIND-9 a location\'s department sheet', () => {
    afterEach(() => SHEETS.clear());

    test('KIND-8 is read from its record only when it names one, and written back', () => {
        expect('sheet' in toCenterData({ centers: [{ Id: 'c', Sheet__c: null }] }).center).toBe(false);
        expect(toRecordFields('center', { sheet: '' }).fields).toEqual({ Sheet__c: null });
    });

    test('KIND-9 a location holding a sheet Kvell doesn\'t know is refused in words, never read as early childhood', () => {
        expect(() => toCenterData({ centers: [{ Id: 'c', Sheet__c: 'zorps' }] })).toThrow('Kvell doesn\'t know this department sheet');
    });

    test('FILE-23 KIND-9 a file naming a sheet Kvell doesn\'t know isn\'t opened', async () => {
        const { file } = await carried(undefined);
        file.records.center.sheet = 'zorps';
        expect(() => readFile(JSON.stringify(file))).toThrow(UNKNOWN_IN_FILE);
    });

    test('KIND-8 an empty location may be given a sheet Kvell knows, and keeps it once it has a room', () => {
        SHEETS.add('zorps');
        const door = memoryDoor({}, { me: 'u1', users: { u1: 'Dana' } });
        const save = (step) => door.apply({ label: 'x', area: 'Setup', action: 'Changed', seen: door.now(), steps: [step] });
        const added = save({ op: 'create', o: 'Kvell_Center__c', ref: 'c', fields: { Name: 'Cedar', Sheet__c: '' } });
        const id = added.ids.c;
        const sheet = (name) => ({ op: 'update', o: 'Kvell_Center__c', id, fields: { Sheet__c: name } });
        door.wait(1000);
        expect(save(sheet('zorps')).ok).toBe(true);
        door.wait(1000);
        expect(save({ op: 'create', o: 'Kvell_Room__c', fields: { Name: 'Plim 1', Child_Count__c: 4 } }).ok).toBe(true);
        door.wait(1000);
        expect(save(sheet(''))).toEqual({ ok: false, kind: 'refused', message: 'This location has rooms or teachers, so its department sheet can\'t be changed. Nothing was saved.' });
        expect(door.records.centers[0].Sheet__c).toBe('zorps');
    });
});
